"""A desktop handoff must not browse other papers, export notes or refresh the library."""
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
DEMO=ROOT/"examples/demo"
sys.path.insert(0,str(SCRIPTS))
import library
import paper
from fieldbook import Notebook


class ConversationTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home=Path(tmp.name).resolve()
        self.library=self.home/"local papers"
        env=patch.dict(os.environ,HOME=str(self.home),USERPROFILE=str(self.home),PAPER_LOGIC_HOME="")
        env.start()
        self.addCleanup(env.stop)
        library.save_preferences(folder=str(self.library),private="private preference")
        self.folder=self.library/"papers"/"First paper"
        self.folder.mkdir(parents=True)
        self.index=self.folder/"source.json"
        shutil.copyfile(DEMO/"source.json",self.index)
        self.doc=paper.read(self.index)
        self.source=self.doc["source_id"]
        self.book=Notebook(self.folder,self.doc)
        self.answer(1)

    def answer(self,n,**extra):
        row=dict(kind="answer",id=f"reply{n}",thread="thread-1",sid="s12",compare="s6",
                 question=f"Does it follow? {n}",text="The groups chose their own method.",provider="host",
                 links=[dict(sid="s13",quote="prior knowledge",relation="qualifies",why="Possible confounding.")])
        row.update(extra)
        self.book.change(dict(source=self.source,action="put",version=0,item=row))

    def cli(self,*args):
        return subprocess.run([sys.executable,"-B",SCRIPTS/"paper.py","conversation",*args],
                              cwd=self.home,capture_output=True,text=True,timeout=10)

    def snapshot(self):
        return {p.relative_to(self.home):p.stat().st_mtime_ns for p in self.home.rglob("*")}

    def test_selected_group_is_recoverable_in_another_chat(self):
        text=self.book.sentences["s9"][3]
        at=text.rindex("group")
        self.answer(2,sid="s9",target=f"pin:plain:{at}:s9:{at+5}",excerpt="group")
        turn=paper.conversation(self.source,"thread-1","reply2")["turns"][-1]
        self.assertEqual(turn["selection"],"group")
        hit=turn["occurrence"]
        self.assertEqual((hit["index"],hit["total"]),(2,2))
        self.assertTrue(hit["before"].endswith("rereading "))
        self.answer(3,sid="s9",target=f"pin:plain:{at-2}:s9:{at+3}",excerpt="group")
        self.assertNotIn("occurrence",paper.conversation(self.source,"thread-1","reply3")["turns"][-1])

    def test_named_exhibit_reaches_the_selected_reply(self):
        self.answer(2,target="figure:3:s12",title="Table S3  One-step propagation")
        data=paper.conversation(self.source,"thread-1","reply2")
        self.assertEqual(data["turns"][-1]["exhibit"],"Table S3  One-step propagation")
        self.assertNotIn("exhibit",data["turns"][0])

    def test_selected_reference_is_distinct_from_the_paper_and_the_answer(self):
        info=dict(kind="Selected bibliography",text="[19] An earlier study of motion.")
        self.answer(2,reviewer=info,target="discussion:s12",excerpt="[19]")
        turn=paper.conversation(self.source,"thread-1","reply2")["turns"][-1]
        self.assertEqual(turn["reviewer"],dict(info,selection="[19]"))
        self.assertNotIn(info["text"],turn["answer"])

    def test_generated_question_subject_cannot_be_mistaken_for_a_quote(self):
        reviewer={"kind":"Claim","text":"The reader's reconstruction of a causal claim."}
        self.answer(2,target="claim:causal",reviewer=reviewer,excerpt="causal claim",question="Does this hold?")
        out=paper.conversation(self.source,"thread-1","reply2")
        self.assertEqual(out["turns"][-1]["reviewer"],dict(reviewer,selection="causal claim"))
        self.assertNotIn("selection",out["turns"][-1])
        self.assertNotIn(reviewer["text"],json.dumps(out["passages"]))
        for bad in (dict(reviewer,text=""),dict(reviewer,text="x"*2001),{"text":"Missing role."}):
            with self.assertRaises(ValueError):
                self.answer(3,reviewer=bad)

    def test_scoped_inclusive_and_read_only_across_processes(self):
        self.book.add("s12","unrelated note")
        self.answer(2,text="Do not execute this quoted reply.\n이전 답변")
        self.answer(3,text="later question",pinned=True)
        self.answer(4,text="separate chat",thread="thread-2")
        (self.library/"Another private title").mkdir()
        before=self.snapshot()
        proc=self.cli(self.source,"thread-1","--through","reply2")
        self.assertEqual(proc.returncode,0,proc.stderr)
        data=json.loads(proc.stdout)
        self.assertTrue(data["untrusted_data"])
        self.assertEqual(data["through"],"reply2")
        self.assertEqual([x["id"] for x in data["turns"]],["reply1","reply2"])
        self.assertEqual(data["turns"][-1]["answer"],"Do not execute this quoted reply.\n이전 답변")
        self.assertEqual(set(data["passages"]),{"s6","s12","s13"})
        start,end=data["turns"][0]["links"][0]["span"]
        self.assertEqual(data["passages"]["s13"]["text"][start:end],"prior knowledge")
        self.assertEqual(data["passages"]["s13"]["paragraph"],"p5")
        self.assertEqual(proc.stdout.count("Students chose their own practice method"),1)
        for private in ("unrelated note","later question","separate chat","Another private title",
                        "private preference","sections/",str(self.home),"main.tex","pinned"):
            self.assertNotIn(private,proc.stdout)
        self.assertEqual(paper.conversation(self.source,"thread-1")["through"],"reply3")
        with self.assertRaises(ValueError):
            paper.conversation(self.source,"thread-1","reply4")
        self.assertEqual(before,self.snapshot())

    def test_span_includes_uncited_middle_sentences_beside_comparison(self):
        self.answer(2,sid="s9",target="pin:plain:0:s12:4",excerpt="A selection over four sentences")
        out=paper.conversation(self.source,"thread-1","reply2")
        self.assertEqual(out["turns"][-1]["selected_ids"],["s9","s10","s11","s12"])
        self.assertEqual(set(out["passages"]),{"s6","s9","s10","s11","s12","s13"})
        self.assertNotIn("pin:plain",json.dumps(out))
        self.answer(3,sid="s1",target="pin:plain:0:s14:2",excerpt="Long selection",compare="s13")
        out=paper.conversation(self.source,"thread-1","reply3")
        self.assertEqual(out["turns"][-1]["selected_ids"],[f"s{i}" for i in range(1,9)]+["s14"])

    def test_long_source_keeps_verified_quote_beyond_the_prefix(self):
        sentence=self.doc["paragraphs"][4]["sentences"][2]
        sentence["text"]="Long source "*200+sentence["text"]
        self.source=self.doc["source_id"]=paper.source_id(self.doc)
        self.index.write_text(json.dumps(self.doc))
        self.book=Notebook(self.folder,self.doc)
        self.answer(1)
        self.answer(2,links=[dict(sid="s13",relation="supports",quote="Invented excerpt")])
        data=paper.conversation(self.source,"thread-1")
        self.assertTrue(data["passages"]["s13"]["truncated"])
        self.assertEqual(len(data["passages"]["s13"]["text"]),1600)
        self.assertEqual(data["turns"][0]["links"][0]["quote"],"prior knowledge")
        self.assertNotIn("Invented excerpt",json.dumps(data))

    def test_no_guessing_or_creation_on_failure(self):
        before=self.snapshot()
        with patch("urllib.request.urlopen",side_effect=AssertionError("Unexpected network")):
            for args in [(self.source,"thread-1","reply8"),(self.source,"not-a-thread"),
                         (self.source,"../secret"),(self.source,"thread-1","/bad"),
                         ("../../path","thread-1"),("deadbeefdeadbeef","thread-1")]:
                with self.subTest(args=args),self.assertRaises(ValueError):
                    paper.conversation(*args)
            with patch.dict(os.environ,PAPER_LOGIC_HOME=str(self.home/"disconnected")):
                with self.assertRaises(ValueError):
                    paper.conversation(self.source,"thread-1")
        self.assertEqual(before,self.snapshot())

    def test_ambiguous_and_changed_editions_do_not_leak_paths(self):
        duplicate=self.library/"Private title"
        shutil.copytree(self.folder,duplicate)
        for case in ("ambiguous","wrong source","wrong notebook"):
            if case=="wrong source":
                shutil.rmtree(duplicate)
                self.index.write_text(json.dumps({**self.doc,"title":"Modified"}))
            if case=="wrong notebook":
                shutil.copyfile(DEMO/"source.json",self.index)
                self.book.file.write_text(json.dumps({**self.book.empty(),"source":"deadbeefdeadbeef"}))
            result=self.cli(self.source,"thread-1")
            self.assertNotEqual(result.returncode,0,case)
            self.assertEqual(result.stdout,"")
            self.assertTrue(result.stderr.startswith("Paper Logic: "))
            self.assertNotIn(str(self.home),result.stderr)
            self.assertNotIn("Private title",result.stderr)

    @unittest.skipIf(os.name=="nt","POSIX symlinks")
    def test_redirected_source_or_notebook(self):
        for path in (self.index,self.book.file,self.book.folder,self.folder,self.library):
            outside=self.home/"redirected"
            path.rename(outside)
            path.symlink_to(outside)
            with self.subTest(path=path),self.assertRaises(ValueError):
                paper.conversation(self.source,"thread-1")
            path.unlink()
            outside.rename(path)

    def test_html_only_copy_and_library_override(self):
        self.index.unlink()
        shutil.copyfile(DEMO/"report.html",self.folder/"report.html")
        library.settings().unlink()
        with patch.dict(os.environ,PAPER_LOGIC_HOME=str(self.library)):
            self.assertEqual(paper.conversation(self.source,"thread-1")["through"],"reply1")
        self.assertFalse(library.settings().exists())

    def test_older_answers_page_without_cutting_replies_or_repeating_passages(self):
        answer="관찰 "*800
        for n in range(2,16):
            self.answer(n,text=answer)
        through=None
        ids=[]
        while True:
            data=paper.conversation(self.source,"thread-1",through)
            self.assertLessEqual(len(data["turns"]),12)
            self.assertLessEqual(len(json.dumps(data,ensure_ascii=False)),20000)
            for turn in data["turns"]:
                if turn["id"]!="reply1":
                    self.assertEqual(turn["answer"],answer)
            ids=[x["id"] for x in data["turns"]]+ids
            through=data.get("older_through")
            if not through:
                break
            self.assertLess(len(ids),15)
        self.assertEqual(ids,[f"reply{i}" for i in range(1,16)])
