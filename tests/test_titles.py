"""Title-only discovery, private library and single-reader launch tests."""
import concurrent.futures
import http.client
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.parse
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/"skills/paper-logic/scripts"), str(ROOT/"tools")]
import install
import library
import live
import paper
import pdf_source
from fieldbook import Notebook
from tex_source import source_id

DEMO = ROOT/"examples/demo"
TITLE = "Retrieval Practice and Delayed Recall"
TEX = ROOT/"examples/manuscript"


class Cases(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(prefix="paper-library-")
        self.addCleanup(work.cleanup)
        self.root = Path(work.name).resolve()
        self.work = self.root/"project"
        self.work.mkdir()
        self.env = patch.dict(os.environ, PAPER_LOGIC_HOME=str(self.root/"lib"))
        self.env.start()
        self.addCleanup(self.env.stop)
        where = Path.cwd()
        self.addCleanup(os.chdir,where)
        os.chdir(self.work)

    def report(self,folder):
        folder.mkdir(parents=True,exist_ok=True)
        for name in ("source.json","report.html"):
            shutil.copyfile(DEMO/name,folder/name)
        return folder/"report.html"

    def test_personal_install_separate_from_project(self):
        with patch.object(Path,"home",return_value=self.root):
            dests = install.install(None,"both",personal=True)
            self.assertEqual({d.relative_to(self.root).parts[0] for d in dests},{".agents",".claude"})
            for d in dests:
                self.assertTrue((d/"scripts/library.py").is_file() and (d/"references/by-title.md").is_file())
            with self.assertRaises(ValueError):
                install.install(None,"both",personal=True)
            with self.assertRaises(ValueError):
                install.install(self.work,"both",personal=True)

    def test_local_to_saved_across_projects(self):
        shutil.copytree(TEX,self.work,dirs_exist_ok=True)
        with patch("library.search",side_effect=AssertionError("Unexpected search")):
            data = library.resolve(TITLE,online=True)
            self.assertEqual((data["state"],data["paragraphs"],data["sentences"]),("review",6,14))
            self.assertEqual(library.read(Path(data["index"])),library.read(DEMO/"source.json"))
            target = Path(data["out"])
            shutil.copyfile(DEMO/"report.html",target/"report.html")
            self.assertEqual(library.resolve(TITLE.lower(),online=True)["state"],"ready")
            saved = library.resolve("Recall Test",source=target/"report.html")
            self.assertEqual(saved["state"],"ready")
            os.chdir(self.root)
            again = library.resolve("RECALL-test",online=True)
            self.assertEqual(again["report"],str(target/"report.html"))
            self.assertEqual(again["reviewed"],6)
            self.assertNotIn("sentences", (library.home()/"library.json").read_text())
            if os.name!="nt":
                self.assertEqual((library.home()/"library.json").stat().st_mode&0o077,0)

    def test_old_project_and_short_name(self):
        path=self.report(self.work/"private"/"study")
        with patch("library.fetch",side_effect=AssertionError("Unexpected lookup")):
            saved=library.resolve(TITLE,online=True)
            self.assertEqual(Path(saved["report"]).parent.parent,self.root/"lib"/"papers")
            self.assertEqual(paper.saved_report(Path(saved["report"])),paper.saved_report(path))
            self.assertEqual(library.match("Example4D","Example4D: Camera and object motion"),1)
            self.assertFalse(library.match("motion","Important motion results"))
            self.assertTrue(library.match("테스트 논문","테스트논문"))
            self.assertEqual(library.resolve("An unrelated draft")["state"],"missing")
            for q in ("../private/paper.tex", "https://example.org/private", "user@example.org"):
                with self.assertRaises(ValueError):
                    library.resolve(q,online=True)

    def test_distinct_copies_do_not_cross_notebooks(self):
        a=self.report(self.work/"private"/"a")
        b=self.report(self.work/"private"/"b")
        result=library.resolve(TITLE)
        self.assertEqual(result["state"],"choose")
        self.assertEqual({r["out"] for r in result["candidates"]},{str(p.parent) for p in (a,b)})
        doc=library.read(b.parent/"source.json")
        Notebook(a.parent,doc,a).add("s12","From A")
        Notebook(b.parent,doc,b).add("s12","From B")
        saved=library.resolve(TITLE,source=b)
        self.assertEqual([r["text"] for r in library.read(Path(saved["notebook"]))["items"]],["From B"])
        self.assertEqual(library.resolve(TITLE)["report"],saved["report"])
        index = a.parent/"source.json"
        doc = library.read(index)
        doc["paragraphs"][0]["sentences"][0]["text"]="Changed."
        index.write_text(json.dumps(doc))
        with self.assertRaisesRegex(ValueError,"differ"):
            library.resolve(TITLE,source=a)

    def test_edited_tex_is_a_new_reading(self):
        shutil.copytree(TEX,self.work,dirs_exist_ok=True)
        src = self.work/"main.tex"
        before=library.resolve(TITLE,source=src)
        src.write_text(src.read_text().replace("one course","two courses"))
        after=library.resolve(TITLE,source=src)
        self.assertNotEqual(before["out"],after["out"])
        self.assertTrue(Path(before["index"]).is_file())

    def test_public_lookup_version_and_reuse(self):
        atom = b"""<feed xmlns="http://www.w3.org/2005/Atom">
          <entry><id>http://arxiv.org/abs/1234.01010v2</id><title>Other Paper</title></entry>
          <entry><id>http://arxiv.org/abs/1234.01011v2</id><title>Study in Motion</title>
          <author><name>Example Writer</name></author><published>2023-09-30</published></entry></feed>"""
        def fake(url,limit):
            if "/api/query" in url:
                self.assertEqual(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["search_query"],['ti:"Study in Motion"'])
                return atom
            self.assertEqual(url,"https://arxiv.org/pdf/1234.01011v2")
            return b"%PDF-simulated"
        with patch("library.fetch",side_effect=fake) as net, \
             patch("pdf_source.blocks",return_value=[(1,"Study in\nMotion"),(1,"Abstract"),
                                                    (1,"A measured result was reported. The sample was small.")]):
            result=library.resolve("Study in Motion",online=True)
            self.assertEqual(result["publication"]["authors"],["Example Writer"])
            self.assertEqual(result["sentences"],2)
            for q in ("Study in Motion","arXiv:1234.01011","https://arxiv.org/abs/1234.01011v2"):
                again=library.resolve(q,online=True)
                self.assertEqual(result["index"],again["index"])
            self.assertEqual(net.call_count,2)

    def test_verified_transcript_keeps_preprint_identity_only_for_same_pdf(self):
        path=self.work/"main.pdf"
        path.write_bytes(b"%PDF-simulated")
        with patch("pdf_source.blocks",return_value=[(1,"The effect was small.")]):
            first=library.prepare("A short name",path,title="Full title",arxiv="1234.01011v2")
        folder=Path(first["out"])
        doc=library.read(Path(first["index"]))
        doc["warnings"]=[]
        doc["source_id"]=source_id(doc)
        self.assertNotEqual(doc["source_id"],first["source_id"])
        Path(first["index"]).write_text(json.dumps(doc))
        library.remember(folder,doc,"Full title")
        for name in ("A short name","1234.01011","arXiv:1234.01011v2"):
            result=library.resolve(name)
            self.assertEqual((result["source_id"],result["pdf"]),(doc["source_id"],str(path)))
        doc["files"][path.name]="another-edition"
        doc["source_id"]=source_id(doc)
        library.remember(folder,doc,"Full title")
        self.assertEqual(library.resolve("1234.01011")["state"],"missing")

    def test_ambiguous_title_and_near_match_need_resolution(self):
        rows=[dict(title="Model: An observation",arxiv="2501.12345v2"),
              dict(title="Model: A second study",arxiv="2501.12346v1")]
        with patch("library.search",return_value=rows),patch("library.fetch",side_effect=AssertionError("Unexpected PDF download")):
            self.assertEqual(library.resolve("Model",online=True)["state"],"choose")
            self.assertEqual(library.resolve("An observation",online=True)["state"],"search")
        with patch("library.search",side_effect=TimeoutError()):
            self.assertEqual(library.resolve("Study",online=True)["state"],"search")

    def test_public_pdf_mismatch(self):
        with patch("library.search",return_value=[dict(title="Short Test",arxiv="2501.12345v1")]), \
             patch("library.fetch",return_value=b"%PDF-1.7"), \
             patch("pdf_source.blocks",return_value=[(1,"Another study"),(1,"Abstract"),(1,"Short Test")]):
            self.assertEqual(library.resolve("Short Test",online=True)["state"],"verify")
            self.assertEqual(library.catalog(),{})
        with self.assertRaises(ValueError):
            library.ArxivOnly().redirect_request(None,None,None,None,None,"http://127.0.0.1/example")

    def test_short_pdf_title_not_an_abstract_mention(self):
        path=self.work/"main.pdf"
        path.write_bytes(b"%PDF-simulated")
        with patch("pdf_source.blocks",return_value=[(1,"An unrelated paper"),(1,"Abstract"),
                                                    (1,"This work extends Study in Motion."),(1,"Study in Motion")]):
            self.assertEqual(library.resolve("Study in Motion")["state"],"missing")
        with patch("pdf_source.blocks",return_value=[(1,"Map3D: A spatial\nmodel"),(1,"Abstract"),
                                                    (1,"We measured the effect.")]):
            found=library.resolve("Map3D")
            self.assertEqual((found["title"],found["source"]),("Map3D: A spatial model",str(path)))
            self.assertEqual(library.resolve("Map3D: A spatial model")["index"],found["index"])

    def test_column_order_and_page_anchors(self):
        data = []
        def block(page,x,y,width,lines):
            for level,word in [(3,""),*[(level,word) for line in lines for level,word in [(4,""),(5,line)]]]:
                data.append("\t".join(map(str,[level,page,0,0,0,0,x,y,width,10,0,word])))
        data.append("1\t1\t0\t0\t0\t0\t0\t0\t600\t790\t0\tpage")
        block(1,105,55,60,["Abstract"])
        block(1,320,60,220,["tion. Results were","measured in","one class [1]."])
        block(1,42,78,220,["We evaluated","the effect of","class composi-"])
        block(1,310,200,200,["1. Introduction"])
        block(1,310,225,220,["The other experiment used a larger"])
        data.append("1\t2\t0\t0\t0\t0\t0\t0\t600\t790\t0\tpage")
        block(2,45,55,220,["sample of schools."])
        block(2,45,135,200,["References"])
        block(2,45,159,220,["[1] Earlier work. A useful control."])
        path=self.work/"Paper.pdf"
        path.write_bytes(b"%PDF-test")
        with patch("pdf_source.poppler",return_value="\n".join(data)):
            doc=pdf_source.transcript(path,"Paper")
        self.assertEqual(source_id(doc),doc["source_id"])
        a,b=doc["paragraphs"]
        self.assertEqual(a["sentences"][0]["text"],"We evaluated the effect of class composition.")
        self.assertEqual(a["sentences"][1]["cites"],["1"])
        self.assertEqual(b["section"],"1. Introduction")
        self.assertEqual((b["sentences"][0]["line"],b["sentences"][0]["end"]),(1,2))
        self.assertEqual(b["sentences"][0]["text"],"The other experiment used a larger sample of schools.")

    def test_concurrent_managed_reader_presence_and_restart(self):
        path = self.report(self.work/"reader")
        def run(cmd):
            p=subprocess.run([sys.executable,"-B",paper.__file__,cmd,str(path)],capture_output=True,
                             text=True,check=True,timeout=32)
            if cmd=="start":
                return json.loads(p.stdout)
        self.addCleanup(run,"stop")
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            sessions=list(pool.map(run,["start"]*3))
        self.assertEqual(len(set(row["url"] for row in sessions)),1)
        self.assertEqual(sum(row["reused"] for row in sessions),2)
        first=sessions[0]
        doc = library.read(path.parent/"source.json")
        book = Notebook(path.parent,doc,path)
        def visibility(is_open):
            addr = urllib.parse.urlparse(first["url"])
            conn=http.client.HTTPConnection(addr.hostname,addr.port,timeout=5)
            self.addCleanup(conn.close)
            conn.request("GET",addr.path)
            source=conn.getresponse().read().decode()
            token=json.loads(source.split('id="bundle">')[1].split("</script>")[0])["live"]["token"]
            conn.request("POST","/presence",json.dumps({"tab":"one","open":is_open}),
                         {"X-Paper-Token":token,"Content-Type":"application/json","Origin":"http://"+addr.netloc})
            self.assertEqual(conn.getresponse().status,200)
            conn.close()
        self.assertFalse(first["active"])
        visibility(True)
        active=run("start")
        self.assertTrue(active["active"])
        with patch("webbrowser.open") as show:
            self.assertFalse(live.launch(book,active))
            show.assert_not_called()
            visibility(False)
            closed=run("start")
            self.assertFalse(closed["active"])
            self.assertTrue(live.launch(book,closed))
            self.assertFalse(live.launch(book,closed))
            self.assertEqual(show.call_count,1)
        run("stop")
        restarted=run("start")
        self.assertFalse(restarted["reused"])
        self.assertEqual(first["url"],restarted["url"])


if __name__=="__main__":
    unittest.main()
