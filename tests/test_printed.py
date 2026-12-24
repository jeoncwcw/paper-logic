"""Check edition binding, page geometry and private, offline manuscript delivery."""
from contextlib import closing
import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

from test_generate import ROOT,engine,library,live,paper
from printed_fixture import write_pdf

pages=live.pdf_pages


class OriginalEdition(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        env=patch.dict(os.environ,HOME=str(self.root),USERPROFILE=str(self.root),
                       PAPER_LOGIC_HOME="",PAPER_LOGIC_PREVIEW="1")
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("PAPER_LOGIC_TRIAL",None)
        library.trial()
        library.configure(self.root/"Preview")
        self.file=self.root/"Study.pdf"
        write_pdf(self.file)
        self.bundle=paper.saved_report(ROOT/"examples/demo/report.html")
        self.doc=self.bundle["doc"]
        self.doc.update(main=self.file.name,files={self.file.name:pages.digest(self.file)})
        for p in self.doc["paragraphs"]:
            p["file"]=self.file.name
        self.doc["source_id"]=self.bundle["review"]["source_id"]=engine.source_id(self.doc)
        self.bundle["meta"]=None
        self.folder=library.paper_folder(self.doc)
        # Tests which don't invoke a real renderer also run without Poppler.
        fake=patch.object(pages,"HELPER",self.root/"placeholder")
        fake.start();self.addCleanup(fake.stop)
        pages.HELPER.touch()

    def register(self):
        library.remember(self.folder,self.doc,pdf=str(self.file))

    def test_catalog_is_required_even_for_a_matching_title(self):
        self.assertIsNone(pages.source(self.folder,self.doc))
        self.register()
        self.assertEqual(pages.source(self.folder,self.doc).path,self.file)
        self.assertIsNone(pages.source(self.folder,dict(self.doc,source_id="0"*16)))
        self.assertIsNone(pages.source(self.root,self.doc))
        self.file.write_bytes(b"another paper")
        self.assertIsNone(pages.source(self.folder,self.doc))

    def test_private_copy_follows_the_edition_not_the_file_name(self):
        self.register()
        library.retain_pdf(self.file,self.doc)
        self.file.unlink()
        original=pages.source(self.folder,self.doc)
        self.assertEqual(original.path.parent,library.home()/"originals")
        self.assertEqual(pages.digest(original.path),library.pdf_fingerprint(self.doc))
        original.path.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            original.layout()
        self.assertIsNone(pages.source(self.folder,self.doc))
        write_pdf(self.file)
        self.assertEqual(pages.source(self.folder,self.doc).path,self.file)
        self.assertNotIn(str(self.root),paper.viewer(self.bundle))
        self.assertNotIn('function originalPaper',paper.viewer(self.bundle))

    def test_no_copy_before_confirmation_or_duplicate_of_library_download(self):
        with patch.object(paper.pdf_source,"transcript",return_value=self.doc):
            library.prepare("Example",self.file,title="Example",confirm="")
            self.assertFalse((library.home()/"originals").exists())
            library.prepare("Example",self.file,title="Example",confirm=self.doc["source_id"])
        self.assertIsNotNone(pages.source(self.folder,self.doc))
        path=library.home()/"download.pdf"
        write_pdf(path,True)
        d=dict(self.doc,files={self.doc["main"]:pages.digest(path)})
        library.retain_pdf(path,d)
        self.assertFalse((library.home()/"originals"/(pages.digest(path)+".pdf")).exists())

    def test_no_association_by_unverified_companion_name(self):
        d=dict(self.doc,main="paper.tex",files={"paper.tex":"1234567890abcdef"})
        library.remember(self.folder,d,pdf=str(self.file))
        self.assertIsNone(pages.source(self.folder,d))
        library.remember(self.folder,d,companion_digest=library.retain_pdf(self.file,d))
        self.assertIsNotNone(pages.source(self.folder,d))

    def test_reader_reuse_distinguishes_recovered_sources(self):
        book=engine.Notebook(self.folder,self.doc,self.folder/"report.html")
        saved=live.edition(self.bundle,"host")
        self.register()
        sess=live.Session(self.bundle,"host","",paper.viewer,notebook=book)
        self.assertNotEqual(sess.edition,saved)
        self.assertEqual(sess.edition,live.edition(self.bundle,"host",pdf=live.original(book,self.bundle)))
        self.file.write_bytes(b"a different version")
        self.assertIsNone(live.original(book,self.bundle))
        self.assertEqual(saved,live.edition(self.bundle,"host",pdf=live.original(book,self.bundle)))
        write_pdf(self.file)
        self.assertNotEqual(sess.edition,live.edition(self.bundle,"host",pdf=live.original(book,self.bundle)))

    def test_reselecting_tex_can_attach_one_compilation_without_reanalysis(self):
        tex=ROOT/"examples/manuscript/main.tex"
        bundle=paper.saved_report(ROOT/"examples/demo/report.html")
        doc=bundle["doc"]
        folder=library.paper_folder(doc)
        paper.write_bundle(bundle,folder,archive=True)
        library.remember(folder,doc)
        self.assertIsNone(pages.source(folder,doc))
        before=(folder/"report.html").read_bytes()
        result=library.prepare("",tex,pdf=self.file)
        self.assertEqual(Path(result["report"]),folder/"report.html")
        original=pages.source(folder,doc)
        self.assertIsNotNone(original)
        write_pdf(self.file,True)
        library.prepare("",tex,pdf=self.file)
        self.assertEqual(pages.source(folder,doc).stamp,original.stamp)
        self.assertEqual((folder/"report.html").read_bytes(),before)

    def test_local_page_requests_share_reader_authentication(self):
        self.register()
        book=engine.Notebook(self.folder,self.doc,self.folder/"report.html")
        book.prepare()
        sess=live.Session(self.bundle,"host","",paper.viewer,notebook=book)
        self.assertTrue(sess.options["original"])
        server,url=live.make_server(sess)
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        def get(path,**headers):
            with closing(http.client.HTTPConnection(*server.server_address,timeout=4)) as conn:
                conn.request("GET",path,headers=headers)
                response=conn.getresponse()
                return response.status,response.getheader("Content-Type"),response.read()
        token={"X-Paper-Token":sess.token}
        with patch.object(sess.pdf,"layout",return_value=[{"width":10}]), \
                patch.object(sess.pdf,"read",return_value=b"\x89PNG\r\n\x1a\ndataIEND1234") as read:
            self.assertEqual(get("/original")[0],403)
            self.assertEqual(get("/original/1/1280",Origin="https://example.org",**token)[0],403)
            self.assertFalse(read.called)
            self.assertEqual(json.loads(get("/original",**token)[2]),[{"width":10}])
            self.assertEqual(get("/original/1/1435",**token)[:2],(200,"image/png"))
            self.assertEqual(get("/original/1/5885/1100/2450/1980/1560",**token)[:2],(200,"image/png"))
            self.assertEqual(read.call_args.args[-4:],("1100","2450","1980","1560"))
            for invalid in ("255","5885","5885/5500/0/500/20","5885/0/0/4200/20","5885/0/0/60/0"):
                self.assertEqual(get("/original/1/"+invalid,**token)[0],503)
            self.assertEqual(get("/original/0/800",**token)[0],404)
            self.assertEqual(get("/original/../other",**token)[0],404)
            self.assertEqual(read.call_count,2)

    def test_order_keeps_physical_pages_and_splits_columns(self):
        lines=[[[x,y,180,10,str(x)+"/"+str(y)]] for y in (90,115,140) for x in (55,311)]
        rows=pages.ordered([dict(width=550,height=700,lines=lines),dict(width=550,height=700,lines=[])])
        self.assertEqual([x[0][0] for x in rows[0]["lines"]],[55,55,55,311,311,311])
        self.assertEqual(rows[1]["lines"],[])
        with self.assertRaises(ValueError):
            pages.ordered([dict(width=0,height=700,lines=lines)])

    def test_recovered_line_break_does_not_change_original_review(self):
        doc={"paragraphs":[dict(id="p1",sentences=[dict(id="s1",text="More examples and",end=2)]),
                           dict(id="p2",sentences=[dict(id="s2",text="https://example.org/demo.",line=2)])]}
        f=dict(id="p1",flags=["s1"],moves=["Incomplete sentence"],note="Missing.")
        view=paper.pdf_source.restored_flows(doc,{"flow":[f]},{"p2":{"join":True,"before":"data appear at"}})
        self.assertEqual(view["p1"]["flags"],[])
        self.assertEqual(view["p1"]["moves"],["More examples and data appear at https://example.org/demo."])
        self.assertEqual(f["flags"],["s1"])
        self.assertEqual(f["moves"],["Incomplete sentence"])

    @unittest.skipUnless(all(shutil.which(name) for name in ("pdfinfo","pdftotext","pdftoppm")),"Requires Poppler")
    def test_poppler_crop_and_rotation(self):
        with patch.object(pages,"HELPER",self.root/"missing"):
            self.check_crop_and_rotation()

    @unittest.skipUnless(sys.platform=="darwin" and shutil.which("clang"),"Requires Mac PDFKit")
    def test_pdfkit_crop_and_rotation(self):
        helper=self.root/"PaperPDF"
        subprocess.run(["clang","-fobjc-arc","-framework","PDFKit","-framework","Cocoa",
                        ROOT/"macos/PDF.m","-o",helper],check=True)
        with patch.object(pages,"HELPER",helper):
            self.check_crop_and_rotation()

    def check_crop_and_rotation(self):
        write_pdf(self.file,True)
        pdf=pages.Pages(self.file,pages.digest(self.file))
        layout=pdf.layout()
        self.assertEqual([(p["width"],p["height"]) for p in layout],[(580,760),(760,580)])
        self.assertEqual([row[0][4] for row in layout[1]["lines"]],['2','Mean','Retrieval','3','Prior','The'])
        for i,p in enumerate(layout):
            self.assertTrue(p["lines"])
            bitmap=pdf.image(i+1,1435)
            self.assertTrue(bitmap.startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertEqual(int.from_bytes(bitmap[16:20],"big"),1435)
            self.assertAlmostEqual(int.from_bytes(bitmap[20:24],"big"),1435*p["height"]/p["width"],delta=1)
            tile=pdf.image(i+1,5885,(130,100,1211,761))
            self.assertEqual((int.from_bytes(tile[16:20],"big"),int.from_bytes(tile[20:24],"big")),(1211,761))
            for line in p["lines"]:
                for x,y,w,h,_ in line:
                    self.assertTrue(0<=x<x+w<=p["width"] and 0<=y<y+h<=p["height"])
        self.assertAlmostEqual(layout[0]["lines"][0][0][0],56,delta=.25)
        with self.assertRaises(ValueError):
            pdf.image(1,9999)
