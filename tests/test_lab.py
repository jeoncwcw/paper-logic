"""Preview mode must not reach a provider, another library or a neighboring notebook."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import json
import os
import plistlib
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import unittest
from urllib.parse import urlsplit
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT/"tools"),str(ROOT/"macos"),str(ROOT)]
import lab
import build_mac
import engine
import reader
from engine import library,live,paper,Notebook

DEMO=ROOT/"examples/demo/report.html"


class BrowserCheck(unittest.TestCase):
    def test_mac_desktop_keeps_sync_on_chrome_until_webkit_is_requested(self):
        with patch.object(lab.shutil,"which",return_value="node"),patch("builtins.print"), \
             patch.dict(os.environ,ENGINE="webkit"),patch.object(lab.subprocess,"run") as run:
            for platform,extra,peer in (("darwin",False,"chrome"),("darwin",True,"webkit"),("linux",False,"webkit")):
                run.reset_mock()
                with patch.object(lab.sys,"platform",platform):
                    lab.check(True,webkit=extra)
                calls=[(c.args[0][1],c.kwargs["env"]["ENGINE"]) for c in run.call_args_list if c.args[0][0]=="node"]
                self.assertEqual([e for script,e in calls if script=="tests/sync.cjs"],[peer])
                self.assertEqual({e for _,e in calls},{"chrome",peer})


class MacBuild(unittest.TestCase):
    def test_update_preserves_the_previous_app_and_restores_it_after_a_failed_swap(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            src=root/"Paper Logic.app"
            folder=root/"Applications"
            target=folder/src.name
            binary=Path("Contents/MacOS/Paper Logic")
            (src/binary).parent.mkdir(parents=True)
            (src/binary).write_text("new")
            (src/"Contents/Info.plist").write_bytes(plistlib.dumps(dict(build_mac.info(),PaperLogicLocalBuild=True)))
            shutil.copytree(src,target)
            (target/binary).write_text("old")
            def run(command,*args):
                if command.endswith("ditto"):
                    shutil.copytree(*args)
            with patch.object(build_mac,"run",run), patch.object(build_mac.subprocess,"check_output",return_value="") as ps:
                with self.assertRaises(FileExistsError):
                    build_mac.install(src,folder)
                ps.return_value=str(target/binary)+"\n"
                with self.assertRaisesRegex(ValueError,"quit Paper Logic"):
                    build_mac.install(src,folder,update=True)
                ps.return_value=""
                rename=Path.rename
                def fail(stage,dest):
                    if dest==target and stage.name==src.name:
                        raise OSError("simulated failure")
                    return rename(stage,dest)
                with patch.object(Path,"rename",fail),self.assertRaisesRegex(OSError,"simulated"):
                    build_mac.install(src,folder,update=True)
                self.assertEqual((target/binary).read_text(),"old")
                build_mac.install(src,folder,update=True)
                self.assertEqual((target/binary).read_text(),"new")
                backup,=folder.glob(".paper-logic-backup-*/previous")
                self.assertEqual((backup/binary).read_text(),"old")
                (target/"Contents/Info.plist").write_bytes(plistlib.dumps(build_mac.info(True)))
                with self.assertRaisesRegex(ValueError,"local build"):
                    build_mac.install(src,folder,update=True)

    def test_local_install_targets_hardware_even_from_translated_terminal(self):
        with patch.object(build_mac.os,"uname",create=True) as uname, patch.object(build_mac.subprocess,"check_output") as query:
            self.assertEqual(build_mac.architectures(False),("arm64","x86_64"))
            query.assert_not_called()
            uname.return_value.machine="x86_64"
            query.return_value=b"1\n"
            self.assertEqual(build_mac.architectures(True),("arm64",))
            query.return_value=b""
            self.assertEqual(build_mac.architectures(True),("x86_64",))
            uname.return_value.machine="arm64"
            self.assertEqual(build_mac.architectures(True),("arm64",))

    def test_preview_has_a_distinct_executable_and_cannot_register_readings(self):
        main,preview=build_mac.info(),build_mac.info(True)
        self.assertEqual(preview["CFBundleExecutable"],"Paper Logic Preview")
        self.assertNotEqual(preview["CFBundleIdentifier"],main["CFBundleIdentifier"])
        self.assertNotEqual(preview["CFBundleExecutable"],main["CFBundleExecutable"])
        self.assertNotIn("CFBundleDocumentTypes",preview)
        self.assertNotIn("UTExportedTypeDeclarations",preview)


class Trial(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory(prefix="paper-logic-trial-")
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.ordinary=self.root/"ordinary"
        self.ordinary.mkdir()
        self.env=patch.dict(os.environ,HOME=str(self.root),USERPROFILE=str(self.root),PAPER_LOGIC_HOME=str(self.ordinary))
        self.env.start()
        self.addCleanup(self.env.stop)
        os.environ.pop("PAPER_LOGIC_TRIAL",None)
        self.home=lab.trial_root()
        for target in (engine,"account"),(engine,"login"),(live,"invoke"),(library,"public"):
            guard=patch.object(*target,side_effect=AssertionError("Unexpected external request"))
            guard.start()
            self.addCleanup(guard.stop)

    def test_refresh_is_local_and_backed_up_and_leaves_custom_files_alone(self):
        folder=lab.preview(self.root/"Preview")/"papers"/"A paper"
        bundle=paper.saved_report(DEMO)
        paper.write_bundle(bundle,folder,archive=True)
        (folder/"Notes.md").write_text("Private draft")
        (folder/"report.md").write_text("Keep this edit")
        files=lambda:{f.name:f.read_bytes() for f in folder.iterdir() if f.is_file() and not f.name.startswith(".")}
        before=files()
        with self.assertRaisesRegex(ValueError,"Preview library"):
            lab.reflow(self.ordinary)
        with patch("builtins.print"):
            lab.reflow(folder)
        self.assertEqual(paper.saved_report(folder/"report.html"),bundle)
        self.assertEqual([f for f,v in files().items() if v!=before[f]],["report.html"])
        backup=next((self.home/"Backups").glob("*/report.html"))
        self.assertEqual(backup.read_bytes(),before["report.html"])
        (folder/"review.json").write_text("{}")
        changed=files()
        with self.assertRaisesRegex(ValueError,"local edits"):
            lab.reflow(folder)
        self.assertEqual(files(),changed)

    def test_cancel_before_read_and_during_copy(self):
        # Never depend on CPU speed or a large archive to exercise the cancellation window.
        with patch.object(reader.subprocess,"call",return_value=1):
            http,address=reader.server(self.root)
        self.addCleanup(http.server_close)
        thread=threading.Thread(target=http.serve_forever,args=(.02,),daemon=True)
        thread.start()
        self.addCleanup(thread.join,2)
        self.addCleanup(http.shutdown)
        url=urlsplit(address)
        def send(job,op,**values):
            connection=HTTPConnection(url.netloc,timeout=4)
            headers={"X-Paper-Logic":"1","Origin":"http://"+url.netloc,"X-Paper-Job":job}
            try:
                if op=="import":
                    headers.update({"X-Filename":"study.tex","X-Size":"4"})
                    body=b"Text"
                else:
                    body=json.dumps(dict(op=op,**values)).encode()
                connection.request("POST",url.path+("import" if op=="import" else "request"),body,headers)
                answer=connection.getresponse().read()
                return json.loads(answer) if answer else {}
            finally:
                connection.close()
        ticket=send("","import")["file"]
        start,release=threading.Event(),threading.Event()
        def slow_copy(*args,**kwargs):
            start.set()
            if not release.wait(3):
                raise ValueError("Cancel did not reach the server during staging.")
            return self.root/"study.tex"
        with patch.object(reader.subprocess,"Popen") as spawn, patch.object(reader,"stage",side_effect=slow_copy):
            send("early","cancel")
            self.assertEqual(send("early","read",file=ticket,analyze="a")["state"],"cancelled")
            self.assertFalse(start.is_set())
            with ThreadPoolExecutor(1) as pool:
                result=pool.submit(send,"new","read",file=ticket,analyze="b")
                try:
                    self.assertTrue(start.wait(2))
                    self.assertEqual(send("other","read",file=ticket)["state"],"error")
                    send("new","cancel")
                finally:
                    release.set()
                self.assertEqual(result.result()["state"],"cancelled")
            spawn.assert_not_called()

    def test_profile_isolation_and_resume(self):
        bundle=paper.saved_report(DEMO)
        base=lab.workspace("first")
        self.assertEqual(library.browser_command(),"python3 tools/lab.py trial --profile first")
        with patch.dict(os.environ,PAPER_LOGIC_TRIAL="/tmp/bad name"):
            self.assertEqual(library.browser_command(),"")
        self.assertEqual((library.location(),Path.home()),(base/"Papers",base/"Home"))
        self.assertIsNone(library.desktop_app())
        config=engine.dispatch(dict(op="library"))
        self.assertTrue(config["preview"])
        self.assertEqual(len(config["items"]),2)
        self.assertFalse(list(library.location().glob("*.paperlogic")))
        folder=library.paper_folder(bundle["doc"])
        book=Notebook(folder,bundle["doc"],folder/"report.html")
        book.add("s1","Only in this trial")
        before=book.file.read_bytes()
        library.update_collection(dict(action="create",source=book.source,name="Reading group"))
        with patch("builtins.print"):
            lab.notes(base)
        notes=base/"private/ux-notes.md"
        notes.write_text("Private observation")
        with patch("lab.trial_root",return_value=self.home):
            other=lab.workspace("second")
            self.assertNotEqual(base,other)
            self.assertFalse(library.collections())
            self.assertFalse(any((other/"Papers").rglob("notebook.json")))
            self.assertEqual(lab.workspace("first"),base)
            with patch("builtins.print"):
                lab.notes(base)
        self.assertEqual(library.collections()[0]["papers"],[book.source])
        self.assertEqual(before,book.file.read_bytes())
        self.assertEqual(notes.read_text(),"Private observation")
        self.assertEqual(list(self.ordinary.iterdir()),[])

    def test_open_a_new_library_tab_only_when_needed(self):
        lab.workspace("relaunch")
        state=dict(url="http://127.0.0.1:1234/",active=True,canReturn=True)
        with patch.object(reader,"current",return_value=state),patch("webbrowser.open",return_value=True) as opened, \
                patch.object(sys,"argv",["reader.py"]),patch("builtins.print"):
            reader.main()
            opened.assert_not_called()
            state["active"]=False
            reader.main()
            reader.main()
            opened.assert_called_once_with(state["url"],new=0)

    def test_native_handoff_resolves_only_the_chosen_copy(self):
        lab.workspace("opening")
        doc=paper.saved_report(DEMO)["doc"]
        first=library.paper_folder(doc)
        other=first.with_name("같은 글")
        other.mkdir()
        shutil.copyfile(first/"report.html",other/"report.html")
        for folder,text in ((first,"In my draft"),(other,"In my class")):
            book=Notebook(folder,doc,folder/"report.html")
            book.add("s1",text)
            tag=engine.reading_id(folder,doc["source_id"])
            with patch.object(reader,"for_mac",return_value="local") as browser:
                result=engine.dispatch(dict(op="browser",report=str(folder/"report.html"),id=doc["source_id"]))
                self.assertEqual(result,dict(state="browser",url="local",saved=tag))
                browser.assert_called_once_with()
            with patch.object(live,"start",return_value=dict(url="local",reused=True)):
                opened=engine.dispatch(dict(op="read",saved=tag))
            self.assertEqual(Path(opened["report"]),folder/"report.html")
            self.assertEqual(book.read()["items"][0]["text"],text)
        with self.assertRaisesRegex(ValueError,"saved paper"):
            engine.dispatch(dict(op="read",saved=tag,key="other"))
        with self.assertRaisesRegex(ValueError,"preview opens"):
            engine.dispatch(dict(op="read",saved=tag,public=True))
        other.rename(other.with_name("Moved"))
        with self.assertRaisesRegex(ValueError,"reading moved"):
            engine.dispatch(dict(op="read",saved=tag))

    def test_update_only_untouched_samples(self):
        lab.workspace("upgrade")
        book=paper.saved_report(DEMO)
        folder=library.paper_folder(book["doc"])
        report=folder/"report.html"
        ts=report.stat().st_mtime_ns
        lab.seed(DEMO)
        self.assertEqual(report.stat().st_mtime_ns,ts)
        original=report.read_bytes()
        with patch.object(live,"edition",return_value="next"),patch.object(paper,"viewer",return_value=original.decode()+"\n<!-- updated preview -->"):
            lab.seed(DEMO)
        self.assertIn(b"updated preview",report.read_bytes())
        (folder/"report.md").write_text("Edited locally")
        with patch("builtins.print"):
            lab.seed(DEMO)
        self.assertIn(b"updated preview",report.read_bytes())
        self.assertEqual((folder/"report.md").read_text(),"Edited locally")

    def test_refuse_unmarked_or_redirected_profile(self):
        for name in ("","/","..","../outside","one/two","a"*49):
            with self.assertRaises(ValueError):
                lab.workspace(name)
        folder=self.home/"wrong"
        folder.mkdir(parents=True)
        (folder/"keep").write_text("data")
        with self.assertRaises(ValueError):
            lab.workspace("wrong")
        self.assertEqual([p.name for p in folder.iterdir()],["keep"])
        if os.name!="nt":
            (self.home/"link").symlink_to(self.ordinary,target_is_directory=True)
            with self.assertRaises(ValueError):
                lab.workspace("link")
            (folder/".paper-logic-trial").write_text("Paper Logic offline trial\n")
            (folder/"Home").mkdir()
            (folder/"Papers").symlink_to(self.ordinary,target_is_directory=True)
            with self.assertRaises(ValueError):
                lab.workspace("wrong")
            self.assertEqual(list(self.ordinary.iterdir()),[])

    def test_engine_limits_and_edition(self):
        bundle=paper.saved_report(DEMO)
        stable=live.edition(bundle,"host")
        base=lab.workspace("offline")
        self.assertNotEqual(stable,live.edition(bundle,"host"))
        self.assertFalse(engine.dispatch({"op":"accounts"})["providers"])
        for action in ("login","model","preference","choose","useDefault"):
            with self.assertRaises(ValueError):
                engine.dispatch(dict(op=action,agent="codex",folder=str(self.ordinary)))
        for fields in ({"file":"paper.pdf"},{"public":True},{"arxiv":"2611.12345"},{"analyze":"test"}):
            with self.assertRaises(ValueError):
                engine.dispatch(dict(op="read",title="New",**fields))
        with self.assertRaises(ValueError):
            live.Session(bundle,"codex","unused",paper.viewer)
        with patch.object(live,"start",return_value=dict(url="local",reused=False)) as start,patch.object(engine,"progress"):
            result=engine.dispatch(dict(op="read",demo=True,agent="codex"))
        self.assertEqual(start.call_args.args[2],"host")
        self.assertTrue(Path(result["report"]).is_relative_to(base/"Papers"))

    def test_renamed_report_does_not_copy_neighbor_notes(self):
        base=lab.workspace("import")
        report=self.ordinary/"My reading.html"
        shutil.copyfile(DEMO,report)
        doc=paper.saved_report(report)["doc"]
        (self.ordinary/"source.json").write_text("unrelated")
        book=Notebook(self.ordinary,doc,report)
        book.add("s1","From private notes")
        before={p:p.read_bytes() for p in self.ordinary.rglob("*") if p.is_file()}
        # Use an otherwise empty trial library so this really exercises import.
        os.environ["PAPER_LOGIC_HOME"]=str(base/"Papers"/"blank")
        result=library.prepare("My reading",report)
        self.assertEqual(result["note_count"],0)
        self.assertTrue(Path(result["report"]).is_relative_to(base/"Papers"))
        self.assertEqual(before,{p:p.read_bytes() for p in self.ordinary.rglob("*") if p.is_file()})
