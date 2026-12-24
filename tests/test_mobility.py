"""Moving or copying a library must not redirect saves to a different notebook."""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from http.client import HTTPConnection

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"skills/paper-logic/scripts"))
import live
import paper
from fieldbook import Notebook


class MobilityTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home=Path(tmp.name).resolve()
        self.base=self.home/"library"/"papers"/"sample"
        for guard in (patch.dict(os.environ,HOME=str(self.home),USERPROFILE=str(self.home),PAPER_LOGIC_HOME=""),
                      patch.object(live,"invoke",side_effect=AssertionError("No provider expected"))):
            guard.start()
            self.addCleanup(guard.stop)
        self.bundle=paper.saved_report(ROOT/"examples/demo/report.html")
        self.doc=self.bundle["doc"]
        self.version=live.edition(self.bundle,"host")
        self.book=Notebook(self.base,self.doc)
        self.book.add("s1","Original note")  # The folder doesn't exist yet.

    def serve(self):
        session=live.Session(self.bundle,"host","",paper.viewer,notebook=self.book)
        self.token=session.token
        server,url=live.make_server(session)
        self.book.save_address(server.server_port,session.path)
        worker=threading.Thread(target=server.serve_forever,kwargs={"poll_interval":.02},daemon=True)
        worker.start()
        self.addCleanup(worker.join,1)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return url

    def test_copied_library_cannot_reuse_an_open_reader(self):
        original=self.serve()
        second=self.home/"other"
        shutil.copytree(self.base,second)
        copy=Notebook(second,self.doc)
        copy.add("s6","Only in the copy")
        self.assertIsNone(copy.address())
        self.assertIsNone(live.running(copy,self.version))
        self.assertEqual(live.running(self.book,self.version)["url"],original)
        self.assertEqual(len(self.book.read()["items"]),1)
        self.assertEqual(len(copy.read()["items"]),2)

    def test_legacy_bookmark_still_checks_the_live_folder(self):
        original=self.serve()
        hint=self.book.address()
        (self.book.folder/"address.json").write_text(json.dumps(hint))
        second=self.home/"other"
        shutil.copytree(self.base,second)
        self.assertEqual(live.running(self.book,self.version)["url"],original)
        self.assertIsNone(live.running(Notebook(second,self.doc),self.version))

    def test_moved_folder_with_live_reader_does_not_split_records(self):
        original=self.serve()
        moved=self.home/"renamed"
        self.base.rename(moved)
        current=Notebook(moved,self.doc)
        self.assertIsNone(live.running(current,self.version))
        url=urlsplit(original)
        headers={"Content-Type":"application/json","Origin":"http://"+url.netloc,"X-Paper-Token":self.token}
        body=json.dumps(dict(action="put",version=0,source=self.book.source,
                             item=dict(kind="note",id="sample1",sid="s12",text="Pending edit")))
        for verb in ("GET","POST"):
            connection=HTTPConnection(url.hostname,url.port,timeout=2)
            try:
                connection.request(verb,"/notebook",body if verb=="POST" else None,headers)
                with connection.getresponse() as res:
                    self.assertEqual(res.status,503)
            finally:
                connection.close()
        self.assertFalse(self.base.exists())
        current.add("s12","New location")
        moved.rename(self.base)
        self.assertEqual(live.running(self.book,self.version)["url"],original)
        self.assertEqual([x["text"] for x in self.book.read()["items"]],["Original note","New location"])

    def test_replacement_at_original_path_rejects_stale_writer(self):
        self.base.rename(self.home/"previous")
        replacement=Notebook(self.base,self.doc)
        replacement.add("s12","Different reading")
        before=replacement.file.read_bytes()
        with self.assertRaises(OSError):
            self.book.add("s6","Stale writer")
        self.assertEqual(replacement.file.read_bytes(),before)

    @unittest.skipIf(os.name=="nt","Requires local directory aliases")
    def test_directory_alias_and_reopened_report_reuse_one_session(self):
        original=self.serve()
        alias=self.home/"alias"
        alias.symlink_to(self.base,target_is_directory=True)
        for path in (self.base,alias):
            reopened=Notebook(path,self.doc)
            self.assertEqual(live.running(reopened,self.version)["url"],original)
            with patch.object(live.subprocess,"Popen",side_effect=AssertionError("Unexpected new process")):
                self.assertTrue(live.start(path/"report.html",self.bundle,"auto",reopened)["reused"])

    def test_explicit_provider_beats_an_earlier_session_and_checks_content_once(self):
        report=self.base/"report.html"
        def known(book,version,agent=None):
            return {"url":"simulated","active":True}
        with patch.object(live,"running",side_effect=known),patch.object(live.shutil,"which",return_value="installed"):
            for agent in live.AGENTS:
                result=live.start(report,self.bundle,"auto",self.book,preferred=agent)
                self.assertEqual(result["agent"],agent)
            with patch.object(live.shutil,"which",side_effect=lambda k:"mock" if k=="codex" else None):
                result=live.start(report,self.bundle,"auto",self.book,preferred="claude")
                self.assertEqual(result["agent"],"host")
        original=self.serve()
        with patch.object(live,"revision",wraps=live.revision) as scans:
            result=live.start(report,self.bundle,"auto",self.book)
            self.assertEqual(result["url"],original)
            self.assertEqual(scans.call_count,1)

    def test_managed_reader_restarts_and_stops_with_saved_address(self):
        for _ in range(2):
            reopened=Notebook(self.base,self.doc)
            previous=reopened.address()
            marker=reopened.folder/"address.json"
            if previous:
                marker.write_text(json.dumps(previous))  # Legacy bookmark without a physical location.
            worker=threading.Thread(target=live.serve,args=(self.bundle,"host",paper.viewer),
                                    kwargs=dict(notebook=reopened,managed=True),daemon=True)
            worker.start()
            try:
                until=time.monotonic()+4
                while time.monotonic()<until:
                    hint=reopened.address()
                    if hint and live.lease(reopened,hint["port"]).exists() and live.running(reopened,self.version):
                        break
                    time.sleep(.02)
                else:
                    self.fail("Reader did not start")
                if previous:
                    self.assertEqual(hint,previous)
                self.assertEqual(json.loads(marker.read_text())["location"],reopened.location())
            finally:
                live.stop(reopened)
                worker.join(3)
            self.assertFalse(worker.is_alive())
            self.assertEqual(len(reopened.read()["items"]),1)

    def test_provider_switch_uses_each_existing_origin_and_stops_all_three(self):
        agents=["host","codex","claude"]
        workers=[]
        with patch.object(live.shutil,"which",return_value="fixture"), \
             patch.object(live,"cli_account",return_value="connected"), \
             patch.object(live.subprocess,"Popen",side_effect=AssertionError("Unexpected process")):
            try:
                for agent in agents:
                    task=threading.Thread(target=live.serve,args=(self.bundle,agent,paper.viewer),
                                          kwargs=dict(notebook=self.book,managed=True),daemon=True)
                    workers.append(task)
                    task.start()
                    until=time.monotonic()+4
                    while not live.running(self.book,live.edition(self.bundle,agent),agent):
                        self.assertLess(time.monotonic(),until)
                        time.sleep(.02)
                addresses={a:self.book.address(a) for a in agents}
                self.assertEqual(len({a["port"] for a in addresses.values()}),3)
                for selected in agents+agents[::-1]:
                    for agent in (selected,"auto"):
                        run=live.start(self.base/"report.html",self.bundle,agent,self.book)
                        self.assertTrue(run["reused"])
                        self.assertEqual(run["agent"],selected)
                        self.assertEqual(urlsplit(run["url"]).port,addresses[selected]["port"])
                self.assertEqual(len(self.book.read()["items"]),1)
            finally:
                live.stop(self.book)
                for t in workers:
                    t.join(3)
            self.assertFalse(any(t.is_alive() for t in workers))
            self.assertFalse(list(self.book.folder.glob(".active-*")))
