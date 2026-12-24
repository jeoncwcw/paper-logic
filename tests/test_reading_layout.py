"""Publishing invariants shared by fresh PDF drafts and pre-existing readings."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_generate import native_pdf as native,paper

pdf=paper.pdf_source


class ReadingLayout(unittest.TestCase):
    def transcript(self,*blocks):
        with tempfile.TemporaryDirectory() as d,patch.object(pdf,"blocks",return_value=blocks):
            path=Path(d)/"study.pdf"
            path.write_bytes(b"Example edition")
            return pdf.transcript(path,"An unrelated study")

    def test_wrapped_abstract_and_sections(self):
        for separator in ("—"," – ",": ",". "," - "):
            with self.subTest(separator=separator):
                doc=self.transcript((1,"A. Smith and J. Doe, Department of Applied Biology"),
                    (1,"Abstract"+separator+"We predict where the seed will settle. Visualizations and"),
                    (1,"supplementary materials can be found on our project website:"),
                    (1,"https://example.org/tree."),(1,"* Equal contribution. Contact the authors for more details."),
                    (1,"I. INTRODUCTION"),(1,"This field uses seed dispersal to estimate transport."),
                    (2,"2.1 Trial Design"),(2,"A new observation uses a time-\nseries model to pre-\ndict locations."),
                    (2,"We use a time series to predict how fast seeds travel."),
                    (3,"Supplementary Materials"),(3,"The appendix reports the full set of error bars."))
                self.assertEqual(list(dict.fromkeys(p["section"] for p in doc["paragraphs"])),
                                 ["Abstract","I. INTRODUCTION","2.1 Trial Design","Supplementary Materials"])
                text=" ".join(s["text"] for p in doc["paragraphs"] for s in p["sentences"])
                self.assertIn("Visualizations and supplementary materials can be found",text)
                self.assertIn("https://example.org/tree",text)
                self.assertIn("time-series model to predict locations",text)
                self.assertNotIn("Smith",text)
                self.assertNotIn("Equal contribution",text)

    def test_no_abstract_retains_intro_and_real_supplement(self):
        doc=self.transcript((1,"1 Introduction"),(1,"The authors use separate controls to estimate the main effect."),
                            (1,"Results"),(2,"Measurements were taken at the same site."),
                            (3,"Appendix A"),(3,"We repeat the comparison using another sample."))
        self.assertEqual(pdf.reading_layout(doc),{})
        self.assertFalse(pdf.supplemental_heading("Supplementary experiments are available online"))
        self.assertFalse(pdf.numbered_heading("2. We show that two methods give the same result."))
        self.assertTrue(pdf.numbered_heading("IV. RESULTS"))

    def test_legacy_section_repair_requires_matching_edition_page_and_omission(self):
        updated=self.transcript((1,"Abstract"),(1,"An old column layout confused the parser."),
                  (2,"IV. DISCUSSION"),(2,"Some forces arise from more than one source."))
        old=deepcopy(updated)
        p=old["paragraphs"][-1]
        p["section"]="Introduction"
        old["omissions"]=["p. 2  IV. DISCUSSION"]
        pristine=deepcopy(old)
        anchors=pdf.recover_headings(old,updated)
        self.assertEqual(pdf.reading_layout(old,anchors)[p["id"]]["section"],"IV. DISCUSSION")
        self.assertEqual(old,pristine)
        for key,value in (("omissions",[]),("omissions",["p. 1  IV. DISCUSSION"]),("files",{"study.pdf":"other"}),
                          ("paragraphs",[*old["paragraphs"],p])):
            self.assertEqual(pdf.recover_headings(dict(old,**{key:value}),updated),{})
        self.assertNotIn("p2",pdf.reading_layout(old,{"p2":"II. MADE UP"}))
        self.assertEqual(pdf.reading_layout(dict(old,main="paper.tex"),anchors),{})

    def test_details_and_running_text_leave_sentence_keys_intact(self):
        def row(i,section,text):
            return dict(id=f"p{i}",section=section,sentences=[dict(id=f"s{i}",line=1,text=text)])
        section="supplementary material is available on the following webpage:"
        doc=dict(main="bio.PDF",paragraphs=[
            row(1,"Main text","F. Lee, M. Blake and V. Chao"),
            row(2,"Main text","Abstract—We use three field sites. Maps and"),
            row(3,section,"https://example.org/sites."),row(4,section,"† These authors contributed equally to the work."),
            row(5,"I. INTRODUCTION","The authors use a different measure here.")])
        pristine=deepcopy(doc)
        layout=pdf.reading_layout(doc)
        self.assertEqual(doc,pristine)
        self.assertEqual([k for k,v in layout.items() if v.get("credit")],["p1","p4"])
        self.assertEqual(layout["p2"],dict(prefix="Abstract—",section="Abstract"))
        self.assertEqual(layout["p3"],dict(before=section,join=True,section="Abstract"))
        self.assertNotIn("p5",layout)


class FigureBounds(unittest.TestCase):
    page={"width":480,"height":620}
    caption=(38,200,190,10,"Figure 1. A sample.")
    other=(255,110,180,10,"The right column contains ordinary text here.")

    def mask(self,*rects):
        pixels=bytearray(480*620)
        for x,y,w,h in rects:
            for j in range(y,y+h):
                pixels[j*480+x:j*480+x+w]=b"\1"*w
        return bytes(pixels)

    def test_column_gutter_and_prose(self):
        left=(40,82,161,97)
        right=(265,61,150,116)
        ink=self.mask(left,right)
        far=(255,200,180,10,"Figure 2. Detail.")
        for i,caption in enumerate((self.caption,far)):
            a,b,w,h=native.figure_box(self.page,[self.caption,far],i,ink,False)
            x,y,width,height=[left,right][i]
            self.assertTrue(a<=x and b<=y and a+w>=x+width and b+h>=y+height)
            self.assertTrue(a>=240 if i else a+w<=240)
        for unsafe in (b"",ink[:-1],self.mask(),self.mask((35,65,410,104))):
            self.assertIsNone(native.figure_box(self.page,[self.caption,self.other],0,unsafe,False))
        paragraph=(40,135,180,12,"In this paragraph we test another claim.")
        self.assertIsNone(native.figure_box(self.page,[self.caption,self.other,paragraph],0,ink,False))

    def test_single_column_table_and_figure(self):
        full=(32,200,412,10,"Figure 3. An overview.")
        ink=self.mask((51,48,377,140),(52,265,375,94),(52,410,375,160))
        figure=native.figure_box(self.page,[full],0,ink,False)
        self.assertEqual(figure,[48,45,383,146])
        title=(40,241,401,10,"Table III. Other sites.")
        a,b,w,h=native.figure_box(self.page,[full,title],1,ink,True)
        self.assertGreater(b,251)
        self.assertLess(b+h,410)
        self.assertLessEqual(b,265)
        self.assertGreaterEqual(b+h,359)

    def test_caption_wrap_does_not_consume_next_caption_or_column(self):
        lines=[self.caption,(38,212,185,10,"The rest of the caption."),
               (38,224,189,10,"Table 3. Another item."),self.other]
        self.assertEqual(native.caption_text(lines,0,"Figure","A sample.",None),"A sample. The rest of the caption.")
        lines[1]=(254,212,188,10,"This is the other column.")
        self.assertEqual(native.caption_text(lines,0,"Figure","A sample.",None),"A sample.")

    def test_reflow_never_substitutes_another_pdf_or_replaces_curated_crops(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"edition.pdf"
            path.write_bytes(b"Original source")
            with patch.object(pdf,"blocks",return_value=[(1,"Measurements were taken at five sites.")]):
                doc=pdf.transcript(path,"Test")
            original=dict(doc=doc,review={"exhibits":[dict(title="Figure 1",box=[10,20,45,45])]},figures=[{"index":0}])
            with patch.object(native,"HELPER",path),patch.object(pdf,"transcript",return_value=doc), \
                    patch.object(native,"exhibits",side_effect=AssertionError("Custom crop replaced")):
                updated=deepcopy(original)
                native.refresh_layout(updated,path)
                self.assertEqual(original,updated)
                path.write_bytes(b"Another edition")
                with self.assertRaisesRegex(ValueError,"original PDF"):
                    native.refresh_layout(updated,path)
                self.assertEqual(original,updated)
