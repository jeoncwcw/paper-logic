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
import zipfile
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

    def test_explicit_update_preserves_previous_skill_and_personal_capability(self):
        with patch.object(Path,"home",return_value=self.root):
            self.assertFalse(live.codex_handoff_available())
            codex,claude=install.install(None,"both",personal=True)
            self.assertTrue(live.codex_handoff_available())
            (codex/"SKILL.md").write_text("---\nname: paper-logic\n---\nPersonal draft")
            (codex/"my-template.md").write_text("Private")
            self.assertFalse(live.codex_handoff_available())
            self.assertEqual(install.install(None,"both",personal=True,keep=True),[])
            self.assertEqual(install.install(None,"both",personal=True,update=True),[codex])
            self.assertTrue(live.codex_handoff_available())
            self.assertEqual(install.install(None,"both",personal=True,update=True),[])
            backups=list(codex.parents[1].glob(".paper-logic-*/previous"))
            self.assertEqual(len(backups),1)
            self.assertEqual((backups[0]/"my-template.md").read_text(),"Private")
            self.assertIn("Personal draft",(backups[0]/"SKILL.md").read_text())
            self.assertFalse((codex/"my-template.md").exists())
            self.assertFalse(list(claude.parents[1].glob(".paper-logic-*")))
            self.assertFalse((self.root/"lib").exists())

    def test_update_rolls_back_both_hosts_after_failed_rename(self):
        installed=install.install(self.work,"both")
        for folder in installed:
            (folder/"scripts/paper.py").write_text("old")
        rename=Path.rename
        def fail_late(src,dest):
            if src.name=="new" and dest==installed[-1]:
                raise OSError("Second host busy")
            return rename(src,dest)
        with patch.object(Path,"rename",fail_late),self.assertRaisesRegex(OSError,"Second host"):
            install.install(self.work,"both",update=True)
        for folder in installed:
            self.assertEqual((folder/"scripts/paper.py").read_text(),"old")
            self.assertFalse(list(folder.parents[1].glob(".paper-logic-*")))
        (installed[0]/"SKILL.md").write_text("Unrelated")
        with self.assertRaisesRegex(ValueError,"Unrecognized"):
            install.install(self.work,"both",update=True)
        self.assertEqual((installed[0]/"SKILL.md").read_text(),"Unrelated")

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

    def test_discovery_and_extraction_use_the_same_active_tex_title(self):
        shutil.copytree(TEX,self.work,dirs_exist_ok=True)
        src=self.work/"main.tex"
        src.write_text(src.read_text().replace(r"\title{"+TITLE+"}",r"""% \title{MoCA4D}
\begin{comment}\title{Old Manuscript}\end{comment}
\title[Short name]{Retrieval {Practice} \\ and Delayed Recall}"""))
        for name in ("MoCA4D","Old Manuscript","Short name"):
            self.assertEqual(library.resolve(name)["state"],"missing")
        with patch("library.search",side_effect=AssertionError("Unexpected search")):
            result=library.resolve(TITLE,online=True)
        self.assertEqual(result["state"],"review")
        self.assertEqual(result["title"],"Retrieval {Practice} and Delayed Recall")
        self.assertEqual(library.resolve("MoCA4D")["state"],"missing")

    def test_title_zip_selection_with_an_explicit_entry_point(self):
        path=self.work/"Overleaf project.zip"
        with zipfile.ZipFile(path,"w") as z:
            for name in ("Thesis","Supplement"):
                z.writestr(f"draft/{name}.tex",r"\title{"+name+r"}\begin{document}Text.\end{document}")
        def title(*args):
            return json.loads(subprocess.check_output([sys.executable,"-B",paper.__file__,"title",
                              "--source",path,*args,"--","Thesis"]))
        choice=title()
        self.assertEqual((choice["state"],choice["reason"]),("choose","zip"))
        self.assertEqual(choice["candidates"],["draft/Supplement.tex","draft/Thesis.tex"])
        self.assertFalse(list(library.inventory()))
        result=title("--main","draft/Thesis.tex")
        self.assertEqual(result["state"],"review")
        self.assertEqual(library.read(Path(result["index"]))["main"],"draft/Thesis.tex")
        self.assertEqual(library.resolve("Supplement")["state"],"missing")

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

    def test_excerpt_folder_and_legacy_alias_do_not_replace_the_full_paper(self):
        folder=self.work/"papers"/"MoCA4D"
        folder.mkdir(parents=True)
        shutil.copyfile(ROOT/"examples/moca4d/report.html",folder/"report.html")
        self.assertEqual(library.resolve("MoCA4D")["state"],"missing")
        saved=library.resolve("Inside MoCA4D")
        self.assertEqual(saved["state"],"ready")
        os.chdir(self.root)
        index=library.catalog()
        row=next(iter(index.values()))
        doc=library.read(Path(saved["out"])/"source.json")
        aliases=["MoCA4D",doc["edition"]["title"],doc["edition"]["arxiv"]]
        row["names"].extend(aliases)
        (library.home()/"library.json").write_text(json.dumps(index))
        for query in aliases:
            self.assertEqual(library.resolve(query)["state"],"missing")
        self.assertEqual(library.resolve("Inside MoCA4D")["report"],saved["report"])
        self.assertEqual(next(iter(library.catalog().values()))["names"],["Inside MoCA4D"])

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

    def test_public_results_are_metadata_until_an_edition_is_chosen(self):
        atom=b"""<feed xmlns="http://www.w3.org/2005/Atom">
          <entry><id>http://arxiv.org/abs/2301.12345v1</id><title>Motion in video</title></entry>
          <entry><id>http://arxiv.org/abs/2301.12345v2</id><title>Video motion</title>
          <author><name>A. Reader</name></author><published>2023-09-30</published></entry></feed>"""
        with patch("library.fetch",return_value=atom) as net,patch("library.time.sleep"):
            hits=library.discover("Video motion")
            self.assertEqual(hits[0],dict(title="Video motion",authors=["A. Reader"],year="2023",arxiv="2301.12345v2"))
            params=urllib.parse.parse_qs(urllib.parse.urlparse(net.call_args.args[0]).query)
            self.assertIn('ti:"video" AND ti:"motion"',params["search_query"][0])
            self.assertEqual(library.discover("https://arxiv.org/pdf/2301.12345v2.pdf?ref=private#page=4"),hits[:1])
            url=net.call_args.args[0]
            self.assertIn("id_list=2301.12345v2",url)
            self.assertNotIn("private",url)
            self.assertEqual(net.call_count,2)
            self.assertFalse((library.home()/"downloads").exists())

    def test_arxiv_links_errors_and_private_paths(self):
        for q in ("arXiv: 2301.12345v2","2301.12345v2","arxiv.org/abs/2301.12345v2/",
                  "https://arxiv.org/html/2301.12345v2#S1"):
            self.assertEqual(library.arxiv_id(q),"2301.12345v2")
        self.assertEqual(library.arxiv_id("https://arxiv.org/pdf/hep-th/9901001.pdf"),"hep-th/9901001")
        with patch("library.search",side_effect=AssertionError("Unexpected network request")):
            for q in (" ", "x"*501,"draft.pdf","~/Library/notes","me@example.org",
                      "https://example.org/abs/2301.12345","https://arxiv.org/abs/bad"):
                with self.subTest(q=q),self.assertRaises(ValueError):
                    library.discover(q)
        with patch("library.fetch",return_value=b"<feed/>") as fetch,patch("library.time.sleep"):
            self.assertEqual(library.discover("Nothing here"),[])
            for body in (b"Broken feed",b"<html/>",b"<feed><entry><id>http://arxiv.org/api/errors</id></entry></feed>"):
                fetch.return_value=body
                with self.assertRaisesRegex(ValueError,"Could not search"):
                    library.discover("Study")
            fetch.side_effect=urllib.error.HTTPError("",429,"Busy",{},None)
            with self.assertRaisesRegex(ValueError,"arXiv is busy"):
                library.discover("Study")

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

    def test_tex_reopen_preserves_earlier_reader_and_refuses_a_changed_project(self):
        shutil.copytree(TEX,self.work,dirs_exist_ok=True)
        main=self.work/"main.tex"
        bundle=paper.saved_report(DEMO/"report.html")
        doc=bundle["doc"]
        doc["warnings"].append("Earlier extraction")
        doc["source_id"]=bundle["review"]["source_id"]=bundle["meta"]["source_id"]=source_id(doc)
        folder=library.paper_folder(doc)
        saved=library.publish(bundle,folder/"source.json")
        Notebook(folder,doc,Path(saved["report"])).add("s5","Keep the earlier notebook.")
        moved=folder.with_name("Organized by topic")
        folder.rename(moved)
        archive=self.work/"New archive.zip"
        with zipfile.ZipFile(archive,"w") as z:
            for name in doc["files"]:
                z.write(self.work/name,name)
        for path in (main,archive):
            found=library.resolve("Alias",source=path,confirm="")
            self.assertEqual(found["report"],str(moved/"report.html"))
            self.assertEqual(found["source_id"],doc["source_id"])
            self.assertIn("Keep the earlier notebook.",Path(found["notes"]).read_text())
        with self.assertRaisesRegex(ValueError,"companion PDF"):
            library.prepare("Alias",main,pdf=archive)
        # A second user copy can have its own notebook.
        copy=moved.with_name("Separate copy")
        copy.mkdir()
        shutil.copyfile(moved/"report.html",copy/"report.html")
        choices=library.resolve("Alias",source=main)
        self.assertEqual({c["out"] for c in choices["candidates"]},{str(copy),str(moved)})
        current=paper.saved_report(DEMO/"report.html")
        canonical=library.paper_folder(current["doc"])
        latest=library.publish(current,canonical/"source.json")
        self.assertEqual(library.resolve("Alias",source=archive)["report"],latest["report"])
        self.assertIn("Keep the earlier notebook.",(moved/"Notes.md").read_text())
        # Even when all sentences match, a changed source file is a new edition.
        bib=self.work/"references.bib"
        bib.write_text(bib.read_text()+"\n% revised reference\n")
        fresh=library.resolve("Alias",source=main,confirm="")
        self.assertEqual(fresh["state"],"review")
        self.assertNotEqual(fresh["source_id"],doc["source_id"])
        self.assertFalse(fresh["out"])

    def test_pdf_copy_uses_existing_report_and_notes_even_without_an_extractor(self):
        original=self.work/"first.pdf"
        original.write_bytes(b"%PDF-test edition")
        bundle=paper.saved_report(DEMO/"report.html")
        doc=bundle["doc"]
        doc.update(main=original.name,files={original.name:pdf_source.digest(original)})
        for p in doc["paragraphs"]:
            p["file"]=original.name
        doc["source_id"]=bundle["review"]["source_id"]=source_id(doc)
        bundle["meta"]=None
        folder=library.paper_folder(doc)
        saved=library.publish(bundle,folder/"source.json")
        Notebook(folder,doc,Path(saved["report"])).add("s5","Leave this on the checked transcript.")
        renamed=self.work/"second.pdf"
        shutil.copyfile(original,renamed)
        # A stale matching catalog row with a damaged file must not hide the healthy reader.
        stale=folder.with_name("Damaged")
        stale.mkdir()
        (stale/"report.html").write_text("incomplete")
        (stale/"source.json").write_text(json.dumps(dict(doc,main=None,files=[])))
        library.remember(stale,doc)
        with patch.object(pdf_source,"transcript",side_effect=AssertionError("Unnecessary re-index")):
            again=library.resolve("Short name",source=renamed,confirm="")
        self.assertEqual(again["report"],saved["report"])
        self.assertEqual(library.read(Path(again["notebook"]))["items"][0]["sid"],"s5")
        (stale/"source.json").write_text("{")
        self.assertEqual(library.resolve("Short name",source=renamed,confirm="")["report"],saved["report"])
        # Two separately saved copies can have distinct notebooks. Do not merge them.
        duplicate=folder.with_name("Another reader")
        duplicate.mkdir()
        shutil.copyfile(folder/"report.html",duplicate/"report.html")
        choices=library.resolve("Short name",source=renamed,confirm="")
        self.assertEqual(choices["state"],"choose")
        self.assertEqual({x["out"] for x in choices["candidates"]},{str(folder),str(duplicate)})
        renamed.write_bytes(b"%PDF-revised")
        with patch.object(pdf_source,"blocks",return_value=[(1,"The effect changed.")]):
            revised=library.resolve("Short name",source=renamed,confirm="")
        self.assertEqual(revised["state"],"review")
        self.assertNotEqual(revised["source_id"],doc["source_id"])

    def test_references_cross_column_and_page_boundaries(self):
        path=self.work/"Paper.pdf"
        path.write_bytes(b"%PDF-test")
        rows=[(1,"Abstract"),(1,"Prior work [1–4] used two views. Studies [2, 4] compared several devices."),
              (2,"References"),(2,"[1] First record. [2] A work about obser-"),
              (2,"vations. [3] A study of moving"),(3,"objects. [4] A final paper.")]
        with patch.object(pdf_source,"blocks",return_value=rows):
            doc=pdf_source.transcript(path,"Article")
        self.assertEqual([s["cites"] for s in doc["paragraphs"][0]["sentences"]],[list("1234"),["2","4"]])
        self.assertEqual(doc["references"]["2"]["raw"],"[2] A work about observations.")
        self.assertEqual(doc["references"]["3"],dict(page=2,end=3,raw="[3] A study of moving objects."))
        self.assertEqual(list(pdf_source.citations("[1–5] [4-2] [1-999999999]",doc["references"])),[])

    def test_two_column_bands_and_running_margin(self):
        left,right=46,318
        rows=[(left,17,240,8,"Annual meeting 1"),
              (left,46,221,11,"A"),(right,46,242,10,"C"),(left,58,202,10,"B"),(right,58,197,10,"D"),
              (left,100,452,11,"Spanning table"),
              (left,138,199,10,"E"),(right,138,215,10,"G"),(left,150,214,10,"F"),(right,150,217,10,"H")]
        pages=[(1,612,792,rows),(2,612,792,[(left,17,240,8,"Annual meeting 2"),(left,70,370,11,"Closing remarks")])]
        first,last=pdf_source.reading_order(pages)
        self.assertEqual([r[-1] for r in first[2]],[*"ABCD","Spanning table",*"EFGH"])
        self.assertEqual([r[-1] for r in last[2]],["Closing remarks"])
        self.assertEqual(first[3],["Annual meeting 1"])

    def test_appendix_does_not_become_part_of_the_last_citation(self):
        path=self.work/"controls.pdf"
        path.write_bytes(b"%PDF-test")
        for heading in ("A Extended Results","Appendix A: Camera Controls","Supplementary Materials",
                        "A.1 Negative Controls","Appendix A","A. Additional Controls","Supplementary Experiments"):
            rows=[(1,"Abstract"),(1,"An earlier study used two lenses [1]."),(2,"References"),
                  (2,"[1] B. Author. Field performance in"),(3,"imaging. Example Journal, 2023."),
                  (3,heading),(3,"Removing the lens made no difference to the outcome [1].")]
            with self.subTest(heading=heading),patch.object(pdf_source,"blocks",return_value=rows):
                doc=pdf_source.transcript(path,"Controls")
                ref=doc["references"]["1"]
                self.assertEqual((ref["page"],ref["end"]),(2,3))
                self.assertEqual(ref["raw"],"[1] B. Author. Field performance in imaging. Example Journal, 2023.")
                self.assertEqual(doc["paragraphs"][-1]["section"],heading)
                self.assertEqual(doc["paragraphs"][-1]["sentences"][0]["cites"],["1"])

    def test_measurements_in_running_margins_are_preserved(self):
        pages=[(i,612,792,[(40,755,240,10,f"We observed {n} failures."),
                           (40,18,240,10,f"{i} Annual meeting"),
                           (300,770,12,9,str(i))]) for i,n in [(1,112),(2,131)]]
        ordered=list(pdf_source.reading_order(pages))
        self.assertEqual([b[-1] for _,_,rows,_ in ordered for b in rows],
                         ["We observed 112 failures.","We observed 131 failures."])
        self.assertTrue(all(len(omitted)==2 for _,_,_,omitted in ordered))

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
