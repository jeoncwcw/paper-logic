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
        self.folder=Path(folder.name)
        self.doc=example("source")
        self.report=self.folder/"my paper.html"
        self.book=Notebook(self.folder,self.doc,self.report)

    def op(self,**extra):
        return {"version":0,"action":"put","source":self.doc["source_id"],
                "item":{"kind":"note","id":"draft1","sid":"s12","text":"Research note",**extra}}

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

    def test_only_confirmed_login_failures_block_codex(self):
        with patch.object(subprocess,"run",return_value=subprocess.CompletedProcess([],1,"","Not logged in")):
            self.assertTrue(live.codex_signed_out("mock"))
        with patch.object(subprocess,"run",side_effect=OSError):
            self.assertFalse(live.codex_signed_out("mock"))
        with patch.object(subprocess,"run",return_value=subprocess.CompletedProcess([],1,"","unknown option")):
            self.assertFalse(live.codex_signed_out("mock"))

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
