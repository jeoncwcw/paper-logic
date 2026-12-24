"""Collection membership is local to a library. A paper and its notebook stay in one place."""
from concurrent.futures import ThreadPoolExecutor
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
from fieldbook import Notebook
from tex_source import source_id


class CollectionTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home=Path(tmp.name).resolve()
        for guard in (patch.dict(os.environ,HOME=str(self.home),USERPROFILE=str(self.home),PAPER_LOGIC_HOME=""),
                      patch.object(library,"desktop_app",return_value=None),
                      patch("urllib.request.urlopen",side_effect=AssertionError("Unexpected network"))):
            guard.start()
            self.addCleanup(guard.stop)
        self.root=self.home/"Papers"
        self.page=Path(library.configure(self.root)["memory"])
        self.index=library.home()/"collections.json"
        self.doc=library.read(DEMO/"source.json")
        self.sid=self.doc["source_id"]
        self.folder=library.paper_folder(self.doc)
        shutil.copyfile(DEMO/"report.html",self.folder/"report.html")
        library.remember(self.folder,self.doc)
        Notebook(self.folder,self.doc).add("s12","Private reading note")
        library.status(recent=self.sid)

    def edit(self,action,**fields):
        return library.update_collection(dict(op="collection",action=action,**fields))

    def cli(self,*args):
        return json.loads(subprocess.check_output([sys.executable,"-B",SCRIPTS/"paper.py","collection",*args],
                                                  cwd=self.home,timeout=10))

    def test_local_search_only_matches_explicitly_saved_entries(self):
        book=Notebook(self.folder,self.doc)
        def put(**fields):
            book.change(dict(action="put",source=self.sid,version=0,item=dict(sid="s12",**fields)))
        put(id="mark1",kind="note",text="Retrieval practice",target="mark:sky:0:s12:18")
        put(id="note1",kind="note",text="ß"*2000+"   효과\n  크기 12 mm"+" 읽기"*1000,
            title="COMPARISON",excerpt="Prior knowledge could also explain it.",target="pin:sage:0:s12:15",
            reviewer=dict(kind="Revision",key="issue:cause",sid="s12",text="Avoid unsupported causality."))
        self.assertEqual(library.find_notes("causality")["matches"][0]["field"],"review")
        put(id="turn1",kind="answer",provider="host",thread="thread1",question="Unfiled chat",
            text="Private reply",target="figure:3:s12",excerpt="Corner change −12.338 mm",
            links=[dict(sid="s12",relation="supports")])
        self.assertEqual(library.find_notes("-12.338")["total"],0)
        hit=library.find_notes("-12.338",conversations=True)["matches"][0]
        self.assertEqual((hit["field"],hit["exhibit"],hit["match"]),("selection",True,"−12.338"))
        self.assertEqual((hit["pid"],hit["paragraph"],hit["sentence"]),("p5",5,2))
        self.assertNotIn("Private reply",str(hit))
        self.assertEqual(library.find_notes("private reply")["total"],0)
        self.assertEqual(library.find_notes("unfiled chat")["total"],0)
        self.assertEqual(library.find_notes("private reply",conversations="true")["total"],0)
        for words,field,other in [("unfiled chat","question","Private reply"),("private reply","answer","Unfiled chat")]:
            data=library.find_notes(words,conversations=True)
            self.assertEqual(data["total"],1)
            hit=data["matches"][0]
            self.assertEqual((hit["kind"],hit["thread"],hit["id"],hit["field"]),("conversation","thread1","turn1",field))
            self.assertNotIn(other,json.dumps(data))
            out=subprocess.check_output([sys.executable,"-B",SCRIPTS/"paper.py","library","--find-note",words,
                                         "--include-conversations"],cwd=self.home,timeout=10)
            self.assertEqual(json.loads(out),data)
        self.assertEqual(library.find_notes("unfiled chat")["total"],0)
        mark=library.find_notes("PRACTICE")["matches"][0]
        self.assertEqual((mark["id"],mark["sid"],mark["kind"],mark["color"]),("mark1","s12","highlight","sky"))
        self.assertEqual(library.find_notes("prior")["matches"][0]["field"],"quote")
        self.assertEqual(library.find_notes("comparison")["matches"][0]["field"],"title")
        book.add("s12","Die Straße zur Bibliothek. Ｌｉｂｒａｒｙ")
        self.assertEqual(library.find_notes("STRASSE")["matches"][0]["match"],"Straße")
        self.assertEqual(library.find_notes("library")["matches"][0]["match"],"Ｌｉｂｒａｒｙ")
        before={p:p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
        import unicodedata
        term=unicodedata.normalize("NFD","효과 크기")
        answer=library.find_notes(term)
        snippet=answer["matches"][0]["snippet"]
        self.assertIn("효과 크기",snippet)
        self.assertTrue(snippet.startswith("…") and snippet.endswith("…") and len(snippet)<200)
        self.assertEqual(json.loads(subprocess.check_output([sys.executable,"-B",SCRIPTS/"paper.py","library",
                         "--find-note",term],cwd=self.home,timeout=10)),answer)
        for args in ((" ",),("a"*257,),("a",-1),("a",True)):
            with self.assertRaises(ValueError):
                library.find_notes(*args)
        self.assertEqual(before,{p:p.read_bytes() for p in self.root.rglob("*") if p.is_file()})

    def test_collection_highlights_read_anchors_and_respect_the_chosen_scope(self):
        paper=Notebook(self.folder,self.doc)
        note=paper.highlight("s12","green","caused better retention.","Check the control group.")["item"]
        paper.highlight("s11","blue","retrieval group")
        group=self.edit("create",name="Causal inference",source=self.sid)[0]["id"]
        empty=self.edit("create",name="기하")[-1]["id"]
        self.assertEqual(library.find_notes("",ink="all")["total"],2)
        self.assertEqual(library.find_notes("",ink="all",collection=empty)["total"],0)
        self.assertEqual(library.find_notes("Private",collection=empty)["total"],0)
        result=library.find_notes("",ink="sage",collection=group)
        self.assertEqual(result["total"],1)
        self.assertEqual(result["matches"][0]["snippet"],"caused better retention.")
        self.assertEqual(result["matches"][0]["match"],"")
        self.assertEqual(library.find_notes("control",ink="sage")["matches"][0]["field"],"text")
        self.assertEqual(library.find_notes("control",ink="sky")["total"],0)
        cmd=[sys.executable,"-B",SCRIPTS/"paper.py","library","--collection",group]
        self.assertEqual(json.loads(subprocess.check_output([*cmd,"--color","green"],cwd=self.home,timeout=10)),result)
        self.assertEqual(json.loads(subprocess.check_output([*cmd,"--highlights"],cwd=self.home,timeout=10))["total"],2)
        for fields in (dict(ink="purple"),dict(ink="all",conversations=True),dict(ink=True),
                       dict(collection="z"*16),dict(collection="1"*16),dict(collection=None)):
            with self.assertRaises(ValueError):
                library.find_notes("control",**fields)
        colors=(("yellow","gold"),("green","sage"),("blue","sky"),("purple","lilac"),
                ("orange","orange"),("rose","rose"),("teal","teal"),("slate","slate"))
        previous="sage"
        for name,ink in colors:
            with self.subTest(color=name):
                item=paper.highlight("s12",name,"caused better retention.")["item"]
                self.assertEqual((item["id"],item["text"],item["excerpt"]),
                                 (note["id"],note["text"],note["excerpt"]))
                self.assertEqual(library.find_notes("control",ink=previous,collection=group)["total"],0)
                result=library.find_notes("control",ink=ink,collection=group)
                self.assertEqual([(x["id"],x["color"]) for x in result["matches"]],[(note["id"],ink)])
                out=subprocess.check_output([*cmd,"--color",name,"--find-note","control"],cwd=self.home,timeout=10)
                self.assertEqual(json.loads(out),result)
                previous=ink

    def test_browsing_repeated_highlights_gives_context_without_widening_search(self):
        shutil.copyfile(DEMO/"source.json",self.folder/"source.json")
        book=Notebook(self.folder,self.doc)
        for i in (1,2):
            book.highlight("s9","blue","group","Check the cohort size.",occurrence=i)
        rows=library.find_notes("",ink="sky")["matches"]
        self.assertEqual(len(rows),2)
        for row in rows:
            hit=row["occurrence"]
            self.assertEqual(hit["total"],2)
            self.assertIn(("retrieval group","rereading group")[hit["index"]-1],row["snippet"])
            self.assertEqual(row["match"],"group")
            self.assertNotIn("_anchor",row)
        self.assertEqual(library.find_notes("rereading",ink="sky")["total"],0)
        self.assertEqual(library.find_notes("group",ink="sky")["matches"][0]["snippet"],"group")
        found=library.find_notes("cohort",ink="sky")["matches"]
        self.assertEqual({x["occurrence"]["index"] for x in found},{1,2})
        self.assertNotIn("rereading",str(found))
        (self.folder/"source.json").unlink()
        self.assertNotIn("_anchor",json.dumps(library.find_notes("",ink="sky")))

    def test_same_comment_on_two_tex_tables_uses_the_printed_table_numbers(self):
        doc=dict(self.doc,texExhibits=[dict(ref="tab:a",title="Scores"),dict(ref="tab:b",title="Costs")])
        doc["source_id"]=source_id(doc)
        folder=library.paper_folder(doc)
        shutil.copyfile(DEMO/"report.html",folder/"report.html")
        review=dict(source_id=doc["source_id"],exhibits=[
            dict(title="Table 1 — Scores",ref="tab:a"),dict(title="Table 2 · Costs",aliases=["tab:b"])])
        for name,data in (("source",doc),("review",review)):
            (folder/(name+".json")).write_text(json.dumps(data))
        library.remember(folder,doc)
        book=Notebook(folder,doc)
        for i,value in enumerate(("$92$","$195$")):
            item=dict(id=f"cell{i}",sid="s9",kind="note",target=f"figure:tex{i}:s9",
                      text="Check the baseline.",excerpt=value)
            book.change(dict(action="put",source=doc["source_id"],version=0,item=item))
        self.assertEqual({m["label"] for m in library.find_notes("baseline")["matches"]},{"Table 1","Table 2"})
        result=library.find_notes("table 2")
        self.assertEqual(result["total"],1)
        row=result["matches"][0]
        self.assertEqual((row["field"],row["label"],row["snippet"]),("label","Table 2","$195$"))
        self.assertIn("Table 2",book.markdown.read_text())
        (folder/"review.json").write_text(json.dumps(dict(review,source_id=self.sid)))
        self.assertEqual(library.find_notes("Table 2")["total"],0)
        self.assertEqual(library.find_notes("baseline")["total"],2)

    def test_search_pages_and_unreadable_or_redirected_notebook(self):
        book=Notebook(self.folder,self.doc)
        for i in range(31):
            book.add("s12","Recall study "+str(i))
        first=library.find_notes("recall")
        more=library.find_notes("recall",first["limit"])
        self.assertEqual((first["total"],len(more["matches"])),(31,1))
        self.assertEqual(len({r["id"] for r in first["matches"]+more["matches"]}),31)
        original=library.read(book.file)
        for changed in (dict(original,format=3),dict(original,source="0"*16),dict(original,items=[None])):
            book.file.write_text(json.dumps(changed))
            scan=library.find_notes("recall")
            self.assertEqual((scan["skipped"],scan["total"]),(1,0))
        book.file.write_text(json.dumps(original))
        copy=self.home/"other.json"
        book.file.rename(copy)
        book.file.symlink_to(copy)
        self.assertEqual(library.find_notes("recall")["matches"],[])

    def test_math_and_punctuation_match_the_text_in_the_reader(self):
        book=Notebook(self.folder,self.doc)
        book.add("s12",r'Straße, İstanbul. “Rotation-motion” $14.480^\circ$/s and $B = I$, $\geq0.05$ m/s.')
        for term,source in [('14.480°/s',r'14.480^\circ$/s'),('B=I','B = I'),('B = I','B = I'),
                            ('≥0.05 m/s',r'\geq0.05$ m/s'),('istanbul','İstanbul'),
                            ('"rotation‑motion"','“Rotation-motion”'),(r'\circ',r'\circ')]:
            result=library.find_notes(term)
            self.assertEqual(result["total"],1,term)
            self.assertEqual(result["matches"][0]["match"],source)

    def test_bookmark_identifies_the_selected_copy_after_moving_the_library(self):
        second=shutil.copytree(self.folder,self.folder.with_name("Another copy"))
        library.remember(second,self.doc)
        self.assertNotIn("resume",library.status(recent=self.sid))
        for folder in [second,self.folder]:
            library.saved(folder,"Read again")
            self.assertEqual(library.status()["resume"]["report"],str(folder/"report.html"))
            self.assertEqual(self.page.read_text().count("**Continue**"),1)
        other=self.root.rename(self.home/"Moved library")
        state=library.configure(other)
        self.assertEqual(state["resume"]["key"],str(self.folder.relative_to(self.root)))
        self.assertEqual(state["resume"]["report"],str(other/state["resume"]["key"]/"report.html"))

    def test_size_bound_on_generated_markdown_preserves_personal_tail_and_recent(self):
        tail=b"\nMy research log\r\n"+b"X"*4_000_000
        with self.page.open("ab") as stream:
            stream.write(tail)
        for _ in range(2):
            state=library.status()
            self.assertEqual(state["memory"],str(self.page))
            self.assertEqual(state["resume"]["source_id"],self.sid)
            self.assertTrue(self.page.read_bytes().endswith(tail))
        self.assertFalse((self.root/"Paper Logic Library.md").exists())

    def test_partial_catalog_damage_does_not_hide_readable_papers(self):
        index=library.home()/"library.json"
        key=str(self.folder.relative_to(self.root))
        for bad in ([],False,"broken",{"source_id":self.sid},{"title":"Wrong","names":[7],"source_id":self.sid}):
            text=json.dumps({key:bad})
            index.write_text(text)
            self.assertEqual(list(library.inventory())[0][1]["title"],self.doc["title"])
            self.assertEqual(library.find_notes("reading note")["total"],1)
            library.status()
            self.assertEqual(index.read_text(),text)

    def test_many_to_many_preserves_originals_and_user_markdown(self):
        original={p:p.read_bytes() for p in self.folder.rglob("*") if p.is_file()}
        tail=b"\r\nMy own lines\r\n## A second heading\r\n"
        self.page.write_bytes(self.page.read_bytes()+tail)
        first=self.edit("create",name="  Motion   cues ",source=self.sid)[0]
        self.assertEqual(first["name"],"Motion cues")
        self.assertRegex(first["id"],"^[a-f0-9]{16}$")
        second=self.edit("create",name="영상 [기하]")[-1]
        args=dict(collection=second["id"],source=self.sid)
        self.edit("add",**args)
        stamp=self.index.stat().st_mtime_ns
        data=self.edit("add",**args)
        self.assertEqual([row["papers"] for row in data],[[self.sid],[self.sid]])
        self.assertEqual(self.index.stat().st_mtime_ns,stamp)
        if os.name!="nt":
            self.assertEqual(self.index.stat().st_mode&0o777,0o600)
        text=self.page.read_text()
        self.assertIn(r"### 영상 \[기하\]",text)
        self.assertEqual(text.count("report.html)"),3)
        self.assertNotIn("Private reading note",text)
        self.assertNotIn(str(self.home),text)
        self.edit("remove",**args)
        self.assertEqual(self.edit("remove",**args)[0],first)
        self.edit("delete",collection=first["id"])
        self.assertEqual(library.collections(),[second])
        self.assertEqual(original,{p:p.read_bytes() for p in self.folder.rglob("*") if p.is_file()})
        self.assertEqual(library.status()["resume"]["source_id"],self.sid)
        self.assertTrue(self.page.read_bytes().endswith(tail))

    def test_names_duplicates_and_stale_edit(self):
        first=self.edit("create",name="Ｍotion 연구")[0]
        for name in ("motion    연구","\tMOTION 연구","motion 연구"," ","x"*81,"x\0x",False):
            with self.subTest(name=name),self.assertRaises(ValueError):
                self.edit("create",name=name)
        second=self.edit("create",name="C++")[-1]
        self.edit("create",name="C")
        with self.assertRaises(ValueError):
            self.edit("rename",collection=second["id"],name=first["name"])
        self.edit("rename",collection=first["id"],name="다른 주제",originalName=first["name"])
        with self.assertRaises(ValueError):
            self.edit("delete",collection=first["id"],originalName=first["name"])
        self.assertEqual(library.collections()[0]["name"],"다른 주제")

    def test_only_real_editions_in_this_library(self):
        for params in (dict(source="../report.html"),dict(source="deadbeefdeadbeef"),
                       dict(source=None),dict(file="/elsewhere"),dict(folder="other")):
            with self.subTest(params=params),self.assertRaises(ValueError):
                self.edit("create",name="Test",**params)
        changed={**self.doc,"title":"Different edition"}
        (self.folder/"source.json").write_text(json.dumps(changed))
        with self.assertRaises(ValueError):
            self.edit("create",name="Incorrect digest",source=self.sid)
        self.assertFalse(self.index.exists())

    def test_move_and_switch_library(self):
        groups=self.edit("create",name="Local",source=self.sid)
        moved=self.home/"다른 위치"
        self.root.rename(moved)
        library.configure(self.home/"new")
        self.assertEqual(library.collections(),[])
        with self.assertRaises(ValueError):
            self.edit("create",name="Foreign",source=self.sid)
        library.configure(moved)
        self.assertEqual(library.collections(),groups)
        self.assertIn("### Local",(moved/"Paper Logic.md").read_text())

    def test_malformed_index_never_overwritten_or_blocks_papers(self):
        group={"id":"a"*16,"name":"Test","papers":[self.sid]}
        for text in ("not JSON",'{"format":2,"collections":[]}','{"format":1,"collections":[],"personal":42}',
                     '{"format":1,"collections":["other data"],"collections":[]}',
                     json.dumps({"format":1,"collections":[group,group]}),
                     json.dumps({"format":1,"collections":[{**group,"papers":["../file"]}]})):
            self.index.write_text(text)
            with self.assertRaises(ValueError):
                library.collections()
            with self.assertRaises(ValueError):
                self.edit("create",name="New")
            self.assertEqual(library.status()["resume"]["source_id"],self.sid)
            self.assertEqual(self.index.read_text(),text)

    def test_recovered_standalone_paper_and_deferred_summary(self):
        (self.folder/"source.json").unlink()
        (library.home()/"library.json").unlink()
        before=self.page.read_bytes()
        result=library.update_collection(dict(action="create",name="Recovered",source=self.sid),refresh=False)
        self.assertEqual(result[0]["papers"],[self.sid])
        self.assertEqual(before,self.page.read_bytes())
        library.status()
        self.assertIn("### Recovered",self.page.read_text())

    @unittest.skipIf(os.name=="nt","POSIX links")
    def test_no_redirects(self):
        elsewhere=self.home/"personal.json"
        elsewhere.write_text('{"format":1,"collections":[]}')
        self.index.symlink_to(elsewhere)
        with self.assertRaises(ValueError):
            self.edit("create",name="New")
        self.assertTrue(self.index.is_symlink())
        self.assertEqual(elsewhere.read_text(),'{"format":1,"collections":[]}')
        self.index.unlink()
        external=self.home/"Elsewhere"
        self.folder.rename(external)
        self.folder.symlink_to(external)
        with self.assertRaises(ValueError):
            self.edit("create",name="New",source=self.sid)

    def test_concurrent_memberships_for_drafts(self):
        group=self.edit("create",name="Drafts")[0]
        ids=[]
        for i in range(8):
            doc={**self.doc,"title":"Draft "+str(i)}
            doc["source_id"]=source_id(doc)
            library.remember(library.paper_folder(doc),doc)
            ids.append(doc["source_id"])
        with ThreadPoolExecutor(max_workers=5) as pool:
            list(pool.map(lambda s:self.edit("add",collection=group["id"],source=s),ids*2))
        self.assertCountEqual(library.collections()[0]["papers"],ids)
        self.assertEqual(self.page.read_text().count("analysis pending"),len(ids))
        self.assertFalse(list(self.index.parent.glob(".write-*")))

    def test_skill_cli_across_sessions(self):
        first=self.cli("create","논문 읽기","--source",self.sid)["collections"][0]
        group=first["id"]
        listed=self.cli("list")
        self.assertEqual(listed["papers"],[dict(source_id=self.sid,title=self.doc["title"],ready=True)])
        self.assertEqual(listed["collections"],[first])
        self.assertEqual(self.cli("rename",group,"Topic","--original-name","논문 읽기")["collections"][0]["name"],"Topic")
        self.assertEqual(self.cli("remove",group,self.sid)["collections"][0]["papers"],[])
        self.assertEqual(self.cli("add",group,self.sid)["collections"][0]["papers"],[self.sid])
        self.assertEqual(self.cli("delete",group,"--original-name","Topic"),{"collections":[]})
