"""A new user, an existing notebook, two skill hosts, and a removable library."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
SCRIPTS=ROOT/"skills/paper-logic/scripts"
sys.path[:0]=[str(SCRIPTS),str(ROOT/"tools")]
from fieldbook import Notebook
import library
import paper
import install
from tex_source import source_id

DEMO=ROOT/"examples/demo"
TITLE="Retrieval Practice and Delayed Recall"


class LibraryTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        self.folder=self.root/"papers and notes"
        env=patch.dict(os.environ,HOME=str(self.root),USERPROFILE=str(self.root),PAPER_LOGIC_HOME="")
        env.start()
        self.addCleanup(env.stop)

    def test_first_use_and_disconnected_folder(self):
        with patch.object(library,"fetch",side_effect=AssertionError("Unexpected network")):
            self.assertEqual(library.resolve("New paper",online=True)["state"],"setup")
            self.assertFalse(library.settings().exists())
            library.configure(self.folder)
            self.assertEqual(library.home().parent,self.folder)
            moved=self.root/"moved"
            self.folder.rename(moved)
            self.assertEqual(library.resolve(TITLE,online=True)["state"],"unavailable")
            self.assertFalse(self.folder.exists())
            library.configure(moved)
            self.assertEqual(library.home().parent,moved)

    def test_installation_is_optional(self):
        with patch.object(sys,"platform","darwin"), patch.object(library,"desktop_app",return_value=None):
            self.assertTrue(library.configure(self.folder)["offer_app"])
            self.assertFalse(library.offered()["offer_app"])
            data=library.resolve(TITLE,source=DEMO/"report.html")
            self.assertTrue(Path(data["report"]).is_file())
            self.assertNotIn("document",data)
            self.assertFalse(list(self.folder.glob("*.app")))
            self.assertFalse(list(self.folder.glob("*.paperlogic")))
            self.assertFalse(library.configure(self.root/"second")["offer_app"])

    def test_install_prompts_only_for_personal_interactive_mac(self):
        with patch.object(sys,"platform","darwin"),patch.object(sys.stdin,"isatty",return_value=True), \
                patch("builtins.input",return_value="yes") as confirm:
            self.assertFalse(install.desktop(False,True))
            self.assertFalse(install.desktop(None,False))
            self.assertEqual(bool(install.desktop(True,True)),not Path("/Applications/Paper Logic.app").exists())
            confirm.assert_not_called()
            if not Path("/Applications/Paper Logic.app").exists():
                self.assertTrue(install.desktop(None,True))
                confirm.assert_called_once()
            (self.root/"Applications/Paper Logic.app").mkdir(parents=True)
            self.assertFalse(install.desktop(True,True))
            with self.assertRaisesRegex(ValueError,"Unrecognized"):
                install.desktop(True,True,update=True)
            with patch("build_mac.check_update") as valid:
                self.assertTrue(install.desktop(True,True,update=True))
                valid.assert_called_once_with(self.root/"Applications/Paper Logic.app")
                self.assertFalse(install.desktop(False,True,update=True))
        with patch.object(sys,"platform","linux"):
            self.assertFalse(install.desktop(None,True))
            with self.assertRaisesRegex(ValueError,"requires macOS"):
                install.desktop(True,True)

    def test_decline_once_before_first_run(self):
        if Path("/Applications/Paper Logic.app").exists():
            self.skipTest("An existing system app suppresses the prompt.")
        with patch.object(sys,"platform","darwin"),patch.object(sys.stdin,"isatty",return_value=True), \
                patch.object(sys,"argv",["install.py"]),patch("builtins.input",return_value="n") as prompt, \
                patch("builtins.print"):
            install.main()
            self.assertEqual(library.status()["state"],"setup")
            self.assertFalse(library.configure(self.folder)["offer_app"])
            install.main()
            prompt.assert_called_once()
            self.assertTrue(install.desktop(True,True))
            self.assertEqual(library.location(),self.folder)

    def test_skill_only_preserves_existing_library(self):
        if Path("/Applications/Paper Logic.app").exists():
            self.skipTest("An existing system app suppresses the prompt.")
        with patch.object(sys,"platform","darwin"),patch.object(sys,"argv",["install.py","--skill-only"]), \
                patch("builtins.print"),patch("builtins.input",side_effect=AssertionError("Unexpected prompt")):
            library.configure(self.folder)
            install.main()
            self.assertEqual(library.location(),self.folder)
            self.assertFalse(library.status()["offer_app"])

    def test_restore_moved_library_without_catalog(self):
        library.configure(self.folder)
        data=library.resolve(TITLE,source=DEMO/"report.html")
        p=Path(data["out"])
        book=Notebook(p,library.read(p/"source.json"))
        book.add("s1","What changed?")
        target=self.root/"copied"
        shutil.copytree(self.folder,target)
        (target/".paper-logic/library.json").unlink()
        library.configure(target)
        found=library.resolve(TITLE,projects=False)
        self.assertEqual(found["note_count"],1)
        self.assertIn("What changed?",Path(found["notes"]).read_text())
        self.assertTrue(Path(found["out"]).is_relative_to(target))

    def test_folder_memory_survives_a_move_and_forgets_stale_paths(self):
        with patch.object(sys,"platform","darwin"),patch.object(library,"desktop_app",return_value=None):
            page=Path(library.configure(self.folder)["memory"])
            self.assertEqual(page,self.folder/"Paper Logic.md")
            library.offered()
            custom="Next time, compare the two conditions. 다음에 확인해 볼 것.\n"
            with page.open("a",encoding="utf-8") as f:
                f.write(custom)
            original=library.resolve(TITLE,source=DEMO/"report.html")
            Notebook(original["out"],library.read(DEMO/"source.json")).add("s1","Private journal entry")
            before=page.read_text()
            self.assertIn("Notes and conversations",before)
            self.assertIn("Retrieval%20Practice",before)
            self.assertNotIn(str(self.root),before)
            self.assertNotIn("Private journal entry",before)
            other=self.root/"다른 폴더"
            self.folder.rename(other)
            library.settings().unlink()
            (other/".paper-logic/library.json").unlink()
            state=library.configure(other)
            self.assertFalse(state["offer_app"])
            self.assertEqual(state["resume"]["source_id"],original["source_id"])
            self.assertTrue(Path(state["resume"]["report"]).is_relative_to(other))
            self.assertEqual(Path(state["memory"]).read_text(),before)
            Path(state["resume"]["report"]).rename(other/"backup.html")
            self.assertNotIn("resume",library.status())
            self.assertTrue(Path(state["memory"]).read_text().endswith(custom))

    def test_folder_memory_does_not_replace_unrelated_files(self):
        self.folder.mkdir()
        existing=self.folder/"Paper Logic.md"
        existing.write_text("My own notes")
        (self.folder/"Paper Logic Library.md").symlink_to(existing)
        state=library.configure(self.folder)
        self.assertEqual(Path(state["memory"]),self.folder/".paper-logic/Library.md")
        self.assertEqual(existing.read_text(),"My own notes")

    def test_import_once_and_preserve_original(self):
        library.configure(self.folder)
        old=self.root/"old"
        old.mkdir()
        report=old/"report.html"
        shutil.copyfile(DEMO/"report.html",report)
        doc=library.read(DEMO/"source.json")
        src=Notebook(old,doc)
        src.add("s1","Original entry")
        before=src.file.read_bytes()
        imported=library.resolve(TITLE,source=report)
        new=Notebook(imported["out"],doc)
        self.assertEqual(new.read(),src.read())
        new.add("s2","After import")
        again=library.resolve(TITLE,source=report)
        self.assertEqual(again["note_count"],2)
        self.assertIn("After import",Path(again["notes"]).read_text())
        self.assertEqual(src.file.read_bytes(),before)
        revision={**doc,"warnings":["Changed edition"]}
        revision["source_id"]=source_id(revision)
        folder=library.paper_folder(revision)
        self.assertNotEqual(str(folder),imported["out"])
        self.assertFalse(Notebook(folder,revision).read()["items"])

    def test_shortcut_opens_only_its_existing_library_notebook(self):
        library.configure(self.folder)
        doc=library.read(DEMO/"source.json")
        shortcut=self.root/"Open.paperlogic"
        data=dict(paperLogic=1,source=doc["source_id"])
        shortcut.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError,"original library"):
            library.resolve(TITLE,source=shortcut)
        reading=library.resolve(TITLE,source=DEMO/"report.html")
        Notebook(reading["out"],doc).add("s2","Shared note")
        reopened=library.resolve(TITLE,source=shortcut)
        self.assertEqual((reopened["report"],reopened["note_count"]),(reading["report"],1))
        with self.assertRaisesRegex(ValueError,"shortcut"):
            library.resolve(TITLE,source=shortcut,confirm="old-confirmation")
        for fields in [dict(paperLogic=True),dict(path=str(self.root)),dict(source="different")]:
            shortcut.write_text(json.dumps({**data,**fields}))
            with self.assertRaises(ValueError):
                library.resolve(TITLE,source=shortcut)

    def test_reading_copy_inspect_confirm_merge_and_reimport(self):
        library.configure(self.folder)
        report=paper.saved_report(DEMO/"report.html")
        doc=report["doc"]
        incoming=Notebook(self.root,doc)
        def add(**item):
            incoming.change(dict(source=doc["source_id"],version=0,action="put",item=dict(sid="s12",**item)))
        add(id="response1",kind="answer",text="The design is observational.",thread="session1",provider="host",
            question="What is the control?",links=[dict(sid="s6",quote="",relation="states",why="Control.")])
        add(id="comment1",kind="note",text="Follow the evidence",answerId="response1")
        add(id="mark1",kind="note",text="caused better retention.",target="mark:sky:46:s12:70")
        transfer=dict(paperLogic=2,report=report,notebook=incoming.read())
        copy=self.root/"Copy.paperlogic"
        def write():
            copy.write_text(json.dumps(transfer))
        def open_copy(token=None):
            return library.resolve(TITLE,source=copy,confirm=token)
        write()
        first=open_copy()
        self.assertEqual((first["state"],first["entries"],first["answers"]),("readingCopy",3,1))
        self.assertFalse(list(library.inventory()))
        token=first["choices"][0]["token"]
        copy.write_text(copy.read_text()+"\n")
        with self.assertRaisesRegex(ValueError,"changed"):
            open_copy(token)
        self.assertFalse(list(library.inventory()))
        write()
        saved=open_copy(token)
        book=Notebook(saved["out"],doc)
        self.assertEqual(book.read()["items"],incoming.read()["items"])
        original=Path(saved["report"]).read_bytes()
        # The same IDs were edited independently. Fork the answer and carry its linked note.
        transfer["notebook"]["items"][0]["text"]="A second interpretation"
        write()
        again=open_copy()["choices"][0]["token"]
        for _ in range(2):
            self.assertEqual(open_copy(again)["out"],saved["out"])
        rows=book.read()["items"]
        self.assertEqual(len(rows),5)
        self.assertEqual(rows[-1]["answerId"],rows[-2]["id"])
        self.assertNotEqual(rows[-2]["thread"],"session1")
        self.assertEqual(rows[-2]["text"],"A second interpretation")
        self.assertEqual(Path(saved["report"]).read_bytes(),original)
        self.assertNotIn(b"Follow the evidence",original)
        transfer["notebook"]["source"]="wrong"
        write()
        with self.assertRaisesRegex(ValueError,"source mismatch"):
            open_copy()
        self.assertEqual(len(book.read()["items"]),5)

    def test_two_personal_hosts_share_the_same_folder_and_notes(self):
        a,b=install.install(None,"both",personal=True)
        def run(host,*args):
            return json.loads(subprocess.check_output([sys.executable,"-B",host/"scripts/paper.py",*args],
                                                       cwd=self.root,timeout=12))
        self.assertEqual(run(a,"library")["state"],"setup")
        run(a,"library","--set",self.folder)
        self.assertEqual(run(b,"library")["folder"],str(self.folder))
        saved=run(b,"title","--source",DEMO/"report.html","--",TITLE)
        self.assertEqual(run(a,"library")["resume"]["report"],saved["report"])
        run(a,"notes",TITLE,"--json","--sentence","s12","--add","Look for selection bias")
        self.assertEqual(run(b,"notes",TITLE,"--json")["items"][0]["text"],"Look for selection bias")
        self.assertEqual(run(a,"title","--",TITLE)["report"],saved["report"])

    def test_untitled_manuscript_has_a_stable_readable_title(self):
        library.configure(self.folder)
        tex=self.root/"Working draft.tex"
        tex.write_text("A short manuscript.")
        result=library.prepare("Working draft",tex)
        self.assertEqual(result["title"],"Working draft")
        self.assertEqual(library.resolve("Working draft")["source_id"],result["source_id"])

    def test_existing_user_markdown_is_kept(self):
        library.configure(self.folder)
        index=library.prepare(TITLE,ROOT/"examples/manuscript/main.tex")
        path=Path(index["out"])/"Notes.md"
        path.write_text("My own file")
        result=library.publish(paper.saved_report(DEMO/"report.html"),Path(index["index"]))
        self.assertNotEqual(result["notes"],str(path))
        self.assertEqual(path.read_text(),"My own file")
