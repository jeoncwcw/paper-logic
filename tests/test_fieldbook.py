"""Regression checks for saved notes, handoffs and strict source bindings."""
import http.client
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parents[1]
SCRIPTS=ROOT/"skills/paper-logic/scripts"
sys.path.insert(0,str(SCRIPTS))
import discussion
import fieldbook
import live
import paper
import review
from fieldbook import Conflict, Notebook


def example(key):
    return json.loads((ROOT/"examples/demo"/(key+".json")).read_text(encoding="utf-8"))


class NotebookTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder=Path(folder.name).resolve()
        self.doc=example("source")
        self.report=self.folder/"my paper.html"
        self.book=Notebook(self.folder,self.doc,self.report)

    def op(self,**extra):
        return {"version":0,"action":"put","source":self.doc["source_id"],
                "item":{"kind":"note","id":"draft1","sid":"s12","text":"Research note",**extra}}

    def test_simultaneous_highlights_share_one_range(self):
        def add(key,ink,start):
            op=self.op(id=key,target=f"mark:{ink}:{start}:s13:10")
            return self.book.change(dict(op,locationOnly=True))
        add("first1","gold",2)
        with self.assertRaises(Conflict):
            add("second1","lilac",2)
        add("third1","sage",3)
        self.assertEqual([x["target"] for x in self.book.read()["items"]],
                         ["mark:gold:2:s13:10","mark:sage:3:s13:10"])

    def test_reimport_keeps_ink_without_hiding_distinct_readings(self):
        for key,target in (("words1","mark:gold:2:s13:10"),("pin01","pin:sage:8:s12:16")):
            self.book.change(self.op(id=key,target=target))
        self.book.add("s12","From a skill")
        backup=self.book.read()
        mark,pin,skill=backup["items"]
        skill["target"]="s12"  # A browser expands a missing target to its original sentence.
        mark["target"]="mark:sky:2:s13:10"
        pin["target"]="pin:lilac:8:s12:16"
        backup["items"].append(dict(mark,id="other-window"))
        preserved=self.book.restore(deepcopy(backup),merge=True)
        self.assertEqual([x["target"] for x in preserved["items"]],["mark:gold:2:s13:10","pin:sage:8:s12:16",""])
        backup["items"].append(dict(mark,id="also-keep",target="mark:sky:3:s13:10"))
        pin["text"]="Revised in the browser"
        combined=self.book.restore(deepcopy(backup),merge=True)
        self.assertEqual(len(combined["items"]),5)
        self.assertEqual(combined["items"][-2]["text"],pin["text"])
        self.assertEqual(self.book.restore(backup,merge=True),combined)

    def test_older_highlight_does_not_paint_over_annotated_version_on_import(self):
        self.book.highlight("s12","yellow","caused better retention.")
        backup=self.book.read()
        self.book.highlight("s12","purple","caused better retention.","Check selection bias.")
        before=self.book.read()
        self.assertEqual(self.book.restore(deepcopy(backup),merge=True),before)
        backup["items"][0]["text"]="A different quote"
        self.assertEqual(len(self.book.restore(backup,merge=True)["items"]),2)

    def test_highlight_requires_exact_words_and_keeps_independent_notes(self):
        data=deepcopy(self.doc)
        data["paragraphs"][4]["sentences"][1]["text"]="𝜃와 speed, speed gains."
        book=Notebook(self.folder,data)
        for quote in ("speed","missing","  ",""):
            with self.assertRaises(ValueError):
                book.highlight("s12","blue",quote)
        with self.assertRaises(ValueError):
            book.add("s12","Check","𝜃"*121)
        self.assertFalse(book.file.exists())
        first=book.highlight("s12","blue","speed gains")["item"]
        self.assertEqual(first["target"],"mark:sky:11:s12:22")
        updated=book.highlight("s12","purple","speed gains","Compare time.")["item"]
        self.assertEqual(updated["id"],first["id"])
        book.highlight("s12","green","speed gains")
        again=book.highlight("s12","green","speed gains")
        self.assertEqual(again["revision"],3)
        self.assertEqual(again["item"]["text"],"Compare time.")
        book.highlight("s12","blue","speed gains","Different reading.")
        with self.assertRaisesRegex(ValueError,"Several notes"):
            book.highlight("s12","blue","speed gains")
        self.assertEqual(len(book.read()["items"]),2)

    def test_repeated_tex_matches_use_raw_offsets(self):
        data=deepcopy(self.doc)
        text=r"Group 𝑥 in \Cref{sec:prior} used \textbf{retrieval practice ($n=24$)} or rereading ($n=24$)."
        data["paragraphs"][4]["sentences"][1]["text"]=text
        book=Notebook(self.folder,data)
        for i in (None,0,False,-1,3):
            with self.assertRaises(ValueError):
                book.highlight("s12","green","$n=24$",occurrence=i)
        for quote in ("n=24","$n=24","sec:prior","textbf"):
            with self.assertRaises(ValueError):
                book.highlight("s12","green",quote,occurrence=1)
        self.assertFalse(book.file.exists())
        right=book.highlight("s12","green","$n=24$",occurrence=2)["item"]
        offset=fieldbook.units(text[:text.rindex("$n=24$")])
        self.assertEqual(right["target"],f"mark:sage:{offset}:s12:{offset+6}:src")
        backup=book.read()
        change=book.highlight("s12","blue","$n=24$","Check allocation.",occurrence=2)["item"]
        self.assertEqual(right["id"],change["id"])
        left=book.highlight("s12","green","$n=24$",occurrence=1)["item"]
        self.assertNotEqual(right["id"],left["id"])
        self.assertEqual(len(book.restore(backup,merge=True)["items"]),2)
        md=book.export(book.read())
        self.assertIn("Blue highlight  /  Match 2 of 2",md)
        self.assertIn("Green highlight  /  Match 1 of 2",md)

    def test_legacy_spacing_and_source_positions_share_only_the_same_words(self):
        data=deepcopy(self.doc)
        text=r"𝑥 corner error falls to 299\,mm but rotation error rises."
        data["paragraphs"][4]["sentences"][1]["text"]=text
        book=Notebook(self.folder,data)
        start=fieldbook.units(text[:text.rindex("error")])-1
        legacy=f"mark:gold:{start}:s12:{start+5}"
        row=dict(kind="note",id="gold1",text="error",target=legacy,sid="s12")
        book.change(dict(source=book.source,action="put",version=0,item=row))
        old=book.read()
        self.assertIn("Match 2 of 2",book.export(old))
        modern=deepcopy(old)
        modern["items"][0].update(id="blue1",target=f"mark:sky:{start+1}:s12:{start+6}:src")
        self.assertEqual(book.restore(modern,merge=True),old)
        change=book.highlight("s12","blue","error",occurrence=2)["item"]
        self.assertEqual((change["id"],change["target"]),("gold1",legacy.replace("gold","sky")))
        book.highlight("s12","purple","error",occurrence=1)
        self.assertEqual(len(book.restore(old,merge=True)["items"]),2)

    def test_source_scoped_and_private(self):
        self.assertEqual(self.book.read()["items"],[])
        self.assertFalse(self.book.folder.exists())
        text="핵심 문장\n![](remote) <img src=bad> [label](url)"
        self.book.add("s12",text,"첫 문단")
        self.assertEqual(Notebook(self.folder,self.doc).read()["items"][0]["text"],text)
        out=self.book.markdown.read_text()
        self.assertIn("my%20paper.html#paragraph/p5/s12",out)
        self.assertIn("핵심 문장",out)
        self.assertNotIn("<img",out)
        self.assertNotIn("![](",out)
        if os.name!="nt":
            for f in (self.book.file,self.book.markdown,self.book.folder):
                self.assertEqual(f.stat().st_mode&0o077,0)
        other=Notebook(self.folder,{**self.doc,"source_id":"different"})
        self.assertEqual(other.read()["items"],[])
        with self.assertRaises(ValueError):
            other.change(self.op())
        with self.assertRaises(ValueError):
            Notebook(self.folder,{**self.doc,"source_id":"../../temp"})

    def test_critique_keeps_its_original_passage_after_moving_a_note(self):
        review=dict(key="issue:cause",sid="s13",kind="Revision",text="Consider prior knowledge before inferring causation.")
        saved=self.book.change(self.op(reviewer=review,excerpt="The comparison."))["item"]
        change=self.op(sid="s3",reviewer=review,excerpt="A new location.")
        change["version"]=saved["version"]
        self.book.change(change)
        self.assertEqual(self.book.read()["items"][0]["reviewer"],review)
        self.assertTrue(self.book.at_sentence(self.book.read()["items"][0],"s13"))
        rendered=self.book.markdown.read_text()
        self.assertIn("my%20paper.html#review/issue:cause/s13",rendered)
        self.assertIn("my%20paper.html#paragraph/p2/s3",rendered)
        self.assertIn("**Paper Logic / Revision**",rendered)
        for bad in (dict(key="issue:cause#s14"),dict(key="check:[]("),dict(sid="new"),dict(text="")):
            with self.assertRaises(ValueError):
                self.book.clean(self.op(reviewer={**review,**bad})["item"])

    def test_replay_and_concurrent_changes(self):
        req=self.op()
        old=self.book.change(req)
        self.assertEqual(self.book.change(req),old)
        update=self.op(text="Update",pinned=True)
        update["version"]=old["item"]["version"]
        rev=self.book.change(update)
        self.assertTrue(rev["item"]["pinned"])
        self.assertEqual(rev["item"]["created"],old["item"]["created"])
        self.assertGreater(rev["revision"],old["revision"])
        with self.assertRaises(Conflict):
            self.book.change(self.op(text="Other edit"))
        delete={**req,"action":"delete","id":"draft1"}
        with self.assertRaises(Conflict):
            self.book.change(delete)
        delete["version"]=rev["revision"]
        self.assertEqual(self.book.change(delete),self.book.change(delete))
        self.assertEqual(self.book.read()["items"],[])

    def test_retry_repairs_interrupted_markdown_after_put_and_delete(self):
        self.book.connect()
        visible=self.folder/"Notes.md"
        put=self.op(text="Saved before interruption")
        delete=dict(source=self.book.source,action="delete",id="draft1",version=1)
        write=fieldbook.atomic
        for req,failed,revision in ((put,self.book.markdown,1),(delete,visible,2)):
            def interrupt(path,text):
                if path==failed:
                    raise OSError("Interrupted export")
                write(path,text)
            with patch.object(fieldbook,"atomic",side_effect=interrupt),self.assertRaises(OSError):
                self.book.change(req)
            before=self.book.file.read_bytes()
            self.assertEqual(json.loads(before)["revision"],revision)
            self.assertEqual(self.book.change(req)["revision"],revision)
            self.assertEqual(self.book.file.read_bytes(),before)
            for path in (self.book.markdown,visible):
                self.assertEqual("Saved before interruption" in path.read_text(),req is put)
            with patch.object(fieldbook,"atomic",side_effect=AssertionError("Unchanged exports")):
                self.book.change(req)

    def test_reopen_repairs_export_and_preserves_personal_markdown(self):
        visible=self.folder/"Notes.md"
        visible.write_text("My own reading plan")
        self.book.change(self.op())
        self.book.markdown.write_text("Stale export")
        current=Notebook(self.folder,self.doc,self.report)
        self.assertEqual(Path(current.connect()["notes"]),current.markdown)
        self.assertIn("Research note",current.markdown.read_text())
        current.markdown.unlink()
        current.change(self.op())
        self.assertIn("Research note",current.markdown.read_text())
        self.assertEqual(visible.read_text(),"My own reading plan")

    def test_sentence_lookup_includes_whole_paragraph_and_partial_selection(self):
        source=self.folder/"source.json"
        source.write_text(json.dumps(self.doc))
        text=[self.book.sentences[k][3] for k in ("s11","s12","s13")]
        self.book.change(self.op(id="mark1",sid="s11",target=f"mark:gold:0:s13:{len(text[2])}",
                                 text=" ".join(text)))
        self.book.change(self.op(id="memo1",sid="s11",target="pin:plain:4:s13:8",
                                 excerpt=" ".join([text[0][4:],text[1],text[2][:8]])))
        self.book.change(self.op(id="memo2",sid="s12",target="pin:sky:5:s12:15",excerpt=text[1][5:15]))
        def matches(sid):
            data=subprocess.check_output([sys.executable,"-B",str(SCRIPTS/"paper.py"),"notes",
                                          str(source),"--json","--sentence",sid])
            return {x["id"] for x in json.loads(data)["items"]}
        self.assertEqual(matches("s10"),set())
        self.assertEqual(matches("s11"),{"mark1","memo1"})
        self.assertEqual(matches("S12"),{"mark1","memo1","memo2"})
        self.assertEqual(matches("s13"),{"mark1","memo1"})
        self.assertEqual(matches("s14"),set())
        self.assertEqual(self.book.markdown.read_text().count("through "),2)

    def test_annotation_order_and_malformed_targets(self):
        # Use nonsequential IDs across a paragraph boundary.
        self.doc["paragraphs"][3]["sentences"][-1]["id"]="s900"
        book=Notebook(self.folder,self.doc)
        row=book.clean(self.op(sid="s900",target="pin:plain:15:s12:4")["item"])
        self.assertTrue(book.at_sentence(row,"s11"))
        self.assertTrue(book.at_sentence(row,"s12"))
        self.assertFalse(book.at_sentence(row,"s13"))
        self.assertFalse(book.at_sentence(row,"s404"))
        self.assertFalse(book.at_sentence({**row,"sid":"s404"},"s11"))
        for target in ("pin:sky:0:s404:1","mark:gold:1:s9:4","mark:gold:2:s12:0",
                       "mark:sky:20:s900:2","pin:gold:-1:s12:5","pin:red:0:s12:3",
                       "mark:plain:1:s12:2:extra","mark:sky:1:s12:123456789"):
            with self.subTest(target=target):
                entry={**row,"target":target}
                self.assertIsNone(book.annotation(entry))
                self.assertTrue(book.at_sentence(entry,"s900"))
                self.assertFalse(book.at_sentence(entry,"s11"))
        self.assertFalse(book.at_sentence({**row,"kind":"review"},"s11"))
        self.assertTrue(book.at_sentence({**row,"kind":"answer"},"s11"))
        self.assertFalse(book.at_sentence({**row,"kind":"answer","target":"mark:sky:15:s12:4"},"s11"))
        self.assertTrue(book.at_sentence({**row,"compare":"s9"},"s9"))
        self.assertTrue(book.at_sentence({**row,"links":[{"sid":"s13"}]},"s13"))

    def test_competing_writes_remain_readable(self):
        def save(i):
            return Notebook(self.folder,self.doc).add("s12",str(i))["revision"]
        with ThreadPoolExecutor(max_workers=5) as pool:
            self.assertEqual(sorted(pool.map(save,range(22))),list(range(1,23)))
        self.assertEqual({x["text"] for x in self.book.read()["items"]},set(map(str,range(22))))
        self.assertEqual(list(self.book.folder.glob(".write-*")),[])

    def test_references_survive_new_session(self):
        link={"sid":"s13","relation":"qualifies","why":"Alternative explanation","quote":"prior knowledge"}
        saved=self.op(kind="answer",thread="thread1",question="Which condition?",
                      provider="codex",compare="s6",links=[link])
        self.book.change(saved)
        self.book.change(self.op(id="review1",kind="review",target="issue:selection"))
        item=Notebook(self.folder,self.doc).read()["items"][0]
        self.assertEqual(item["links"],[link])
        self.assertEqual(item["compare"],"s6")
        text=self.book.markdown.read_text()
        self.assertIn("Compared with",text)
        self.assertIn("Reviewed items",text)
        other=self.book.change(self.op(id="note2",links=[{**link,"quote":"Never written"}]))
        self.assertEqual(other["item"]["links"][0]["quote"],"")

    def test_unknown_and_malformed_entries(self):
        for delta in [{"kind":"answer"},{"sid":"s404"},{"text":""},{"text":"x"*24001},
                      {"text":"\x00"},{"id":".."},{"compare":"s404"},{"links":[{}]},
                      {"links":[{"sid":"s1","relation":"bogus"}]},{"title":2}]:
            with self.subTest(keys=list(delta)),self.assertRaises(ValueError):
                self.book.change(self.op(**delta))
        self.book.prepare()
        self.book.file.write_text("not a notebook")
        with self.assertRaises(ValueError):
            self.book.add("s1","Do not replace the file")
        self.assertEqual(self.book.file.read_text(),"not a notebook")

    @unittest.skipIf(os.name=="nt","Requires POSIX test symlinks")
    def test_refuse_redirected_writes(self):
        other=self.folder/"other"
        other.write_text("Private")
        self.book.prepare()
        self.book.markdown.symlink_to(other)
        with self.assertRaises(ValueError):
            self.book.change(self.op())
        self.assertFalse(self.book.file.exists())
        self.assertEqual(other.read_text(),"Private")
        self.book.markdown.unlink()
        self.book.file.symlink_to(other)
        with self.assertRaises(ValueError):
            self.book.read()

    def test_question_sources_and_summary_contract(self):
        r=example("review")
        review.validate(self.doc,r)
        targets=discussion.make_targets(self.doc,r)
        self.assertTrue({"overview:0","rest:p5"}<=targets.keys())
        for link in r["readingLinks"]:
            self.assertIn(link["to"],targets[link["from"]]["ids"])
        bad=deepcopy(r)
        bad["overview"]["path"][0]["sid"]="s999"
        with self.assertRaises(ValueError):
            review.validate(self.doc,bad)
        for delta in ({"to":"s999"},{"to":r["readingLinks"][0]["from"]},{"purpose":"made up"},{"why":""},{"question":False},{"question":"A"*181}):
            bad=deepcopy(r)
            bad["readingLinks"][0].update(delta)
            with self.assertRaises(ValueError):
                review.validate(self.doc,bad)
        # Review v3 files written before the guided overview must still open.
        del r["overview"]["takeaway"],r["overview"]["path"],r["readingLinks"]
        for flow in r["flow"]:
            flow.pop("rest",None)
        review.validate(self.doc,r)

    def test_notes_command_and_filters(self):
        self.report.write_text(paper.viewer(paper.bundle_data(self.doc,example("review"))))
        def cli(*args):
            return subprocess.check_output([sys.executable,"-B",str(SCRIPTS/"paper.py"),
                "notes",str(self.report),*args],encoding="utf-8")
        for i in range(2):
            cli("--add","Review "+str(i),"--sentence","s12","--title","Korean 한국어")
        saved=json.loads(cli("--add","Check the method","--sentence","S6","--json"))
        self.assertEqual([x["sid"] for x in saved["items"]],["s6"])
        self.assertEqual(len(json.loads(cli("--sentence","s12","--json"))["items"]),2)
        self.assertEqual(json.loads(cli("--sentence","s1","--json"))["items"],[])
        res=json.loads(cli("--sentence","s12","--recent","1","--json"))
        self.assertEqual(len(res["items"]),1)
        self.assertEqual(res["items"][0]["text"],"Review 1")
        self.assertEqual(len(json.loads(cli("--find","한국어","--json"))["items"]),2)
        self.assertEqual(json.loads(cli("--thread","absent","--json"))["items"],[])
        self.assertIn("Review 0",cli("--find","review 0"))
        self.assertNotIn("Korean 한국어",self.report.read_text())
        cli("--sentence","S12","--selection","caused better retention.","--highlight","green")
        cli("--sentence","s12","--selection","caused better retention.","--highlight","blue","--add","Check controls")
        rows=json.loads(cli("--highlights","--json"))["items"]
        self.assertEqual([(x["target"],x["text"]) for x in rows],[("pin:sky:46:s12:70","Check controls")])
        self.assertIn("Blue highlight",cli("--highlights"))
        self.assertEqual(json.loads(cli("--color","blue","--json"))["items"],rows)
        self.assertEqual(json.loads(cli("--color","yellow","--json"))["items"],[])


class LocalReaderTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.doc=example("source")
        self.bundle=paper.bundle_data(self.doc,example("review"))
        self.book=Notebook(folder.name,self.doc)
        self.session=live.Session(self.bundle,"host","",paper.viewer,notebook=self.book)
        server,url=live.make_server(self.session)
        self.url=urlsplit(url)
        self.origin="http://"+self.url.netloc
        worker=threading.Thread(target=server.serve_forever,kwargs={"poll_interval":.02},daemon=True)
        worker.start()
        self.addCleanup(worker.join,1)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def request(self,path,obj=None,**values):
        headers={"Content-Type":"application/json","Origin":self.origin,"X-Paper-Token":self.session.token,**values}
        body=None if obj is None else json.dumps(obj)
        conn=http.client.HTTPConnection(self.url.hostname,self.url.port,timeout=3)
        try:
            conn.request("POST" if body else "GET",path,body,headers)
            response=conn.getresponse()
            return response.status,json.loads(response.read())
        finally:
            conn.close()

    def test_only_an_existing_focused_tab_can_accept_a_position_once(self):
        def ping(key,**fields):
            return self.request("/presence",{"tab":key,"open":True,**fields})
        path="motion/_frame-camera-1-result"
        self.assertFalse(ping("mac:one",position=path)[1]["sent"])
        ping("web:one")
        ping("web:two")
        self.assertTrue(ping("mac:one",position=path)[1]["sent"])
        self.assertEqual(ping("web:new",focused=True),(200,{}))
        self.assertEqual(ping("web:one",focused=False),(200,{}))
        self.assertEqual(ping("web:two",focused=True),(200,{"position":path}))
        self.assertEqual(ping("web:one",focused=True),(200,{}))
        ping("mac:one",position="paragraph/p5/s12")
        ping("web:one",open=False)
        self.assertEqual(ping("web:one",focused=True),(200,{}))
        with patch.object(live.time,"monotonic",return_value=live.time.monotonic()+125):
            self.assertEqual(self.session.presence(dict(tab="web:two",open=True,focused=True)),{})
        for value in ("https://example.org","notes//other","paragraph/../s12","ask/s12","notes/a?key=b",123):
            self.assertEqual(ping("mac:one",position=value)[0],400)
        self.assertEqual(ping("web:one",position="notes")[0],400)
        self.assertEqual(self.book.read()["items"],[])

    def test_resume_requires_correct_path_origin_source_and_header(self):
        path=self.url.path+"/connect"
        source={"source":self.doc["source_id"]}
        headers={"X-Paper-Reconnect":"1","X-Paper-Token":"obsolete"}
        self.assertEqual(self.request(path,source)[0],403)
        self.assertEqual(self.request("/bad/connect",source,**headers)[0],403)
        self.assertEqual(self.request(path,source,Origin="https://example.org",**headers)[0],403)
        self.assertEqual(self.request(path,source,Host="example.org",**headers)[0],403)
        self.assertEqual(self.request(path,{"source":"another"},**headers)[0],412)
        status,data=self.request(path,source,**headers)
        self.assertEqual(status,200)
        self.assertEqual(data["token"],self.session.token)
        self.assertEqual(data["providers"],[])
        self.book.save_address(self.url.port,self.url.path)
        self.assertEqual(self.book.address(),{"port":self.url.port,"path":self.url.path})
        self.assertNotIn(self.session.token,(self.book.folder/"address.json").read_text())

    def test_only_notebook_in_host_mode(self):
        path="/notebook"
        update={"version":0,"source":self.doc["source_id"],"action":"put",
                "item":{"id":"noteA","text":"A test","kind":"note","sid":"s12"}}
        bad={"X-Paper-Token":"obsolete"}
        for request in (None,update):
            self.assertEqual(self.request(path,request,**bad)[0],403)
            self.assertEqual(self.request(path,request,Origin="null")[0],403)
        self.assertEqual(self.request(path,update)[0],200)
        self.assertEqual(len(self.request(path)[1]["items"]),1)
        update["item"]["text"]="Concurrent note"
        self.assertEqual(self.request(path,update)[0],409)
        self.assertEqual(self.request(path,{**update,"source":"foreign"})[0],400)
        with patch.object(live,"invoke") as invoke:
            self.assertEqual(self.request("/paragraph",{"pid":"p1"})[0],400)
            self.assertEqual(self.request("/discuss",{"agent":"codex"})[0],400)
            invoke.assert_not_called()

    def test_change_watch_requires_local_session_and_reads_only_on_disk_changes(self):
        path="/notebook/watch"
        self.assertEqual(self.request(path,Origin="null")[0],403)
        self.assertEqual(self.request(path,**{"X-Paper-Token":"invalid"})[0],403)
        for invalid in ("","-1","0.1","1"*17):
            self.assertEqual(self.request(path,**{"X-Paper-Revision":invalid})[0],400)
        watch=lambda revision:self.request(path,**{"X-Paper-Revision":str(revision)})
        last=self.session.last_use
        other=Notebook(self.book.base,self.doc)
        with patch.object(live,"invoke") as invoke,patch.object(self.book,"read",wraps=self.book.read) as read:
            other.add("s12","Independent skill note")
            for _ in range(3):
                self.assertEqual(watch(0),(200,{"revision":1}))
            self.assertEqual(read.call_count,1)
            other.add("s12","Second note")
            self.assertEqual(watch(1),(200,{"revision":2}))
            self.assertEqual(read.call_count,2)
            invoke.assert_not_called()
        self.assertEqual(last,self.session.last_use)

    def test_import_is_one_atomic_addition_and_preserves_times(self):
        path="/notebook/import"
        row=dict(kind="note",id="keep1",sid="s12",text="Remember this",created=500,updated=600)
        incoming=dict(source=self.book.source,revision=0,items=[row,dict(row,id="keep2")])
        self.assertEqual(self.request(path,incoming,Origin="null")[0],403)
        self.assertEqual(self.request(path,incoming,**{"X-Paper-Token":"obsolete"})[0],403)
        self.assertEqual(self.request(path,dict(incoming,source="different"))[0],400)
        for bad in (row,dict(row,id="keep2",sid="s500"),dict(row,id="keep2",updated=0)):
            self.assertEqual(self.request(path,dict(incoming,items=[row,bad]))[0],400)
            self.assertFalse(self.book.file.exists())
        status,snapshot=self.request(path,incoming)
        self.assertEqual(status,200)
        self.assertEqual([(x["version"],x["created"],x["updated"]) for x in snapshot["items"]],
                         [(1,500,600),(2,500,600)])
        self.assertEqual(self.request(path,incoming)[0],409)
        self.assertEqual(self.request(path,dict(incoming,revision=2))[0],400)
        self.assertEqual(self.book.read(),snapshot)
        self.book.markdown.unlink()
        self.assertEqual(self.request(path,dict(incoming,revision=2,items=[])),(200,snapshot))
        self.assertIn("Remember this",self.book.markdown.read_text())

    def test_bulk_import_larger_than_one_normal_request(self):
        text="r"*11000
        rows=[dict(kind="note",id="note"+str(n),sid="s1",text=text,created=1,updated=1) for n in range(20)]
        payload=dict(source=self.book.source,revision=0,items=rows)
        self.assertEqual(self.request("/notebook/import",payload)[0],200)
        self.assertEqual(len(self.book.read()["items"]),20)

    def test_handoff_checks_this_book_and_only_returns_status(self):
        item=dict(id="reply1",kind="answer",sid="s12",thread="local-1",provider="host",
                  text="Private answer",question="Private question",links=[{"sid":"s12","relation":"states"}])
        req=dict(thread=item["thread"],through=item["id"])
        self.book.change(dict(source=self.book.source,action="put",version=0,item=item))
        (self.book.base/"source.json").write_text(json.dumps(self.doc))
        with patch.dict(os.environ,PAPER_LOGIC_HOME=str(self.book.base)),patch.object(live,"invoke") as call:
            for changes in ({"Origin":"null"},{"X-Paper-Token":"wrong"},{"Host":"example.org"}):
                self.assertEqual(self.request("/handoff",req,**changes)[0],403)
            for bad in ({"thread":"local-2"},{"through":""},{"through":None},{"through":"no-answer"},
                        {"thread":"../elsewhere"},{"text":"arbitrary draft"},{"through":"reply2"}):
                self.assertEqual(self.request("/handoff",{**req,**bad})[0],400)
            with patch.object(live,"codex_handoff_available",return_value=True):
                self.assertEqual(self.request("/handoff",req),(200,{"ready":True}))
            with patch.object(live,"codex_handoff_available",return_value=False):
                self.assertEqual(self.request("/handoff",req),(200,{"ready":False,"reason":"skill"}))
            with patch("paper.conversation_book",return_value=Notebook(self.book.base/"other",self.doc)):
                self.assertEqual(self.request("/handoff",req)[0],400)
            call.assert_not_called()

    def test_only_confirmed_login_failures_block_codex(self):
        with patch.object(subprocess,"run",return_value=subprocess.CompletedProcess([],1,"","Not logged in")):
            self.assertEqual(live.cli_account("codex","mock"),"signedOut")
        with patch.object(subprocess,"run",side_effect=OSError):
            self.assertEqual(live.cli_account("codex","mock"),"unknown")
        with patch.object(subprocess,"run",return_value=subprocess.CompletedProcess([],1,"","unknown option")):
            self.assertEqual(live.cli_account("codex","mock"),"unknown")

    def test_explicit_provider_expiry(self):
        packet=json.dumps({"is_error":True,"result":"Your session has expired."})
        with patch.object(subprocess,"run",return_value=subprocess.CompletedProcess([],0,packet)),self.assertRaises(live.SignInRequired):
            live.invoke("claude","mock","question")
        with patch.object(subprocess,"run",side_effect=subprocess.CalledProcessError(1,"mock",output=packet)),self.assertRaises(live.SignInRequired):
            live.invoke("codex","mock","question")

    def test_sign_in_failure_is_actionable(self):
        problem=subprocess.CalledProcessError(1,"test",stderr="401 Unauthorized")
        with patch.object(subprocess,"run",side_effect=problem),self.assertRaises(live.SignInRequired):
            live.invoke("codex","mock","question")


if __name__=="__main__":
    unittest.main()
