"""Run the desktop engine offline. These tests never start a real provider."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"macos"))
import engine
import generate
import native_pdf
from engine import live,library,paper
from cli_runtime import intel_only
from tex_source import source_id

TEX=ROOT/"examples/manuscript/main.tex"


def reply(rows):
    # A deliberately small response with only one reported finding.
    claim="Students who chose retrieval scored higher."
    nodes=[("design","Students chose their method","method","s6"),
           ("means","Test scores differed","observation","s9")]
    return dict(title="Recall",question="Who scored higher?",summary=claim,takeaway=claim,
        ideas=[dict(id="result",label="Difference in scores",statement=claim,meaning=claim,why=claim,
                    at=["s10"],origin="stated",verdict="supported",terms=[
                        dict(phrase="scored higher",question="How much?",answer="1.7 points.",
                             node="means",why="The reported means differ.")])],
        evidence=[dict(id=k,label=l,note=l,basis=b,at=[s]) for k,l,b,s in nodes],
        edges=[dict(start=k,end="result",kind="supports" if k=="means" else "describes",
                    status="supported",why=l) for k,l,b,s in nodes],
        path=[dict(role=k,text=l,node=k,why=l) for k,l in
              [("design","Students chose."),("means","Compare scores."),("result",claim)]],
        issues=[],checks=[],paragraphs=[
            dict(id=p["id"],label="The comparison",topic="result",purpose="Describe the comparison.",
                 tldr=claim,rest="Further context.",coherence="single" if len(p["sentences"])==1 else "clear",
                 basis="method",kind="describes",status="supported",why="Background.",note="Same course.",
                 lines=[dict(id=k,main=i==0,flag=False,role="Context",label="A passage",move="Introduces the test.",
                             bridge="Adds detail." if i else "",bridgeLabel="Adds" if i else "")
                        for i,k in enumerate(p["sentences"])]) for p in rows])


class DesktopTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        env=patch.dict(os.environ,HOME=str(self.root),USERPROFILE=str(self.root),PAPER_LOGIC_HOME="")
        env.start()
        self.addCleanup(env.stop)
        library.configure(self.root/"Shelf")
        self.doc=library.read(ROOT/"examples/demo/source.json")
        for name in ("progress","start"):
            mock=patch.object(engine,name)
            setattr(self,name,mock.start())
            self.addCleanup(mock.stop)
        self.start.side_effect=lambda r,*_:r

    @patch.object(engine,"account",return_value="connected")
    def test_file_and_title_require_confirmation_and_reopen_free(self,account):
        with patch.object(live,"invoke",return_value=reply(generate.inputs(self.doc["paragraphs"]))) as invoke:
            draft=engine.dispatch(dict(op="read",file=str(TEX)))
            self.assertEqual((draft["state"],draft["steps"]),("confirm",2))  # Map plus one optional paragraph batch.
            self.assertFalse(invoke.called or account.called)
            self.assertFalse(draft["key"])
            self.assertEqual(engine.inventory()["items"],[])
            key=dict(op="read",agent="codex",file=str(TEX))
            self.assertEqual(engine.dispatch(dict(**key,analyze="wrong"))["state"],"confirm")
            account.return_value="signedOut"
            self.assertEqual(engine.dispatch(dict(**key,analyze=draft["id"]))["state"],"account")
            self.assertFalse(invoke.called)
            account.return_value="connected"
            saved=engine.dispatch(dict(**key,analyze=draft["id"]))
            self.assertEqual(saved["reviewed"],6)
            self.assertEqual(library.read(Path(saved["out"])/"review.json")["flow"][-1]["rest"],"")
            account.reset_mock()
            self.assertEqual(engine.dispatch(dict(op="read",title=draft["title"]))["report"],saved["report"])
            self.assertEqual(invoke.call_count,1)
            self.assertFalse(account.called)
            self.assertNotIn(str(self.root),invoke.call_args.args[2])
            self.assertEqual(len(engine.inventory()["items"]),1)

    def test_known_pdf_skips_even_the_native_title_pass(self):
        path=self.root/"A renamed PDF.pdf"
        path.write_bytes(b"%PDF-Example")
        bundle=paper.saved_report(ROOT/"examples/demo/report.html")
        doc=bundle["doc"]
        doc.update(main="printed.pdf",files={"printed.pdf":library.pdf_source.digest(path)})
        for row in doc["paragraphs"]:
            row["file"]=doc["main"]
        doc["source_id"]=bundle["review"]["source_id"]=source_id(doc)
        bundle["meta"]=None
        folder=library.paper_folder(doc)
        saved=library.publish(bundle,folder/"source.json")
        req=dict(op="read",file=str(path))
        with patch.object(native_pdf,"title",return_value="A different reading") as title, \
             patch.object(library.pdf_source,"blocks",return_value=[(1,"A different result.")]) as blocks:
            self.assertEqual(engine.dispatch(req)["report"],saved["report"])
            self.assertFalse(title.called or blocks.called)
            path.write_bytes(b"%PDF-Updated")
            draft=engine.dispatch(req)
            self.assertEqual((draft["title"],draft["state"]),("A different reading","confirm"))
            title.assert_called_once_with(path)
            self.assertEqual(len(engine.inventory()["items"]),1)

    @patch.object(engine,"account")
    def test_shortcuts_accept_only_existing_edition_ids(self,account):
        saved=engine.dispatch(dict(op="read",demo=True))
        link=Path(library.document(Path(saved["out"]),library.read(Path(saved["out"])/"source.json")))
        self.assertEqual(library.read(link),{"paperLogic":1,"source":saved["source_id"]})
        self.assertEqual(engine.select({"file":str(link)})["report"],saved["report"])
        link.write_text(json.dumps(dict(paperLogic=1,source="../outside",file=str(TEX))))
        with self.assertRaises(ValueError):
            engine.select({"file":str(link)})
        self.assertFalse(account.called)

    def test_highlight_counts_include_annotated_spans_in_library_and_copy(self):
        saved=engine.dispatch(dict(op="read",demo=True))
        bundle=paper.saved_report(Path(saved["report"]))
        book=library.Notebook(saved["out"],bundle["doc"])
        for i,style in enumerate(("mark:sky","pin:lilac","pin:plain"),1):
            sid=f"s{i}"
            book.change(dict(source=saved["source_id"],version=0,action="put",
                             item=dict(id=f"note{i}",kind="note",sid=sid,target=f"{style}:0:{sid}:3",
                                       text="The",excerpt="The")))
        item=engine.inventory()["items"][0]
        path=self.root/"Saved.paperlogic"
        path.write_text(json.dumps(dict(paperLogic=2,report=bundle,notebook=book.read())))
        preview=engine.select(dict(file=str(path)))
        for result in (item,preview):
            self.assertEqual((result["notes"],result["highlights"]),(2,2))
        self.assertEqual((preview["entries"],preview["annotated"],preview["reviews"]),(3,1,0))

    def test_focus_check_reads_notes_without_regenerating_files_or_checking_accounts(self):
        saved=engine.dispatch(dict(op="read",demo=True))
        with patch.object(library,"library_page",side_effect=AssertionError("memory write")), \
             patch.object(library,"document",side_effect=AssertionError("shortcut write")), \
             patch.object(engine,"account",side_effect=AssertionError("account read")):
            result=engine.dispatch(dict(op="library",observe=7))
        self.assertEqual((result["state"],result["observe"]),("observed",7))
        self.assertEqual(result["library"]["items"][0]["id"],saved["source_id"])

    def test_one_scan_and_no_guess_on_a_copied_reading(self):
        import shutil
        saved=engine.dispatch(dict(op="read",demo=True))
        original=Path(saved["out"])
        second=shutil.copytree(original,original.with_name("Second copy"))
        library.remember(second,library.read(second/"source.json"))
        with patch.object(library,"inventory",wraps=library.inventory) as scan:
            result=engine.inventory()
            self.assertEqual(scan.call_count,1)
        self.assertEqual(len(result["items"]),2)
        choices=engine.locate(source=saved["source_id"])
        self.assertEqual(choices["state"],"choose")
        self.assertEqual({c["out"] for c in choices["candidates"]},{str(original),str(second)})
        row=next(x for x in result["items"] if x["key"].endswith("Second copy"))
        with patch.object(paper,"saved_report",wraps=paper.saved_report) as load:
            exact=engine.locate(row["key"],row["id"])
            self.assertEqual(load.call_count,1)
        self.assertEqual(exact["report"],str(second/"report.html"))
        self.assertEqual(library.status()["resume"]["key"],row["key"])

    def test_replaced_edition_cannot_retarget_a_bookmark_or_remember_an_alias(self):
        saved=engine.dispatch(dict(op="read",demo=True))
        item=engine.inventory()["items"][0]
        directory=Path(saved["out"])
        alternate=ROOT/"examples/demo"
        for name in ("report.html","source.json"):
            (directory/name).write_bytes((alternate/name).read_bytes())
        root=library.home().parent
        before={p:p.read_bytes() for p in root.rglob("*") if p.is_file()}
        with self.assertRaisesRegex(ValueError,"Add paper"):
            engine.locate(item["key"],item["id"])
        self.assertEqual(before,{p:p.read_bytes() for p in root.rglob("*") if p.is_file()})
        engine.dispatch(dict(op="read",file=str(directory/"report.html")))
        self.assertEqual(engine.inventory()["items"][0]["id"],self.doc["source_id"])

    def test_retry_and_resume_multiple_batches(self):
        paragraphs=self.doc["paragraphs"]
        for i in range(7,23):
            paragraphs.append(dict(id=f"p{i}",section="Results",file="main.tex",
                sentences=[dict(id=f"s{100+i}",text="Sample.",line=i,end=i,cites=[])]))
        self.doc["source_id"]=source_id(self.doc)
        calls=[]
        def invoke(agent,exe,prompt,schema,**options):
            source=json.loads(prompt.split("\nINPUT\n")[-1])
            rows=source.get("source",source)["paragraphs"]
            calls.append(rows[0]["id"])
            if len(calls)==1:
                return {"ideas":[]}
            if len(calls)==4:
                raise subprocess.TimeoutExpired("test",3)
            return reply(rows)
        def run():
            return generate.generate(self.doc,self.root,"claude","mock",self.progress,invoke)
        with self.assertRaises(subprocess.TimeoutExpired):
            run()
        result=run()
        self.assertEqual(len(result["flow"]),len(paragraphs))
        self.assertEqual(calls,["p1","p1","p1","p11","p11","p21"])
        self.assertEqual(result,run())
        self.assertEqual(len(calls),6)

    def test_long_outline_never_splits_results_or_cites_unseen_sources(self):
        doc=self.doc
        for i in range(7,127):
            text="같은 조건에서 비교했다. "*90+"The effect did not persist at 20 mm."
            doc["paragraphs"].append(dict(id=f"p{i}",section="Study "+str(i//20),file="main.tex",
                sentences=[dict(id=f"s{i+100}",text=text,line=i,end=i,cites=[])]))
        doc["displays"]=[dict(after=f"s{i+100}",tex=r"\Delta x = 20") for i in range(7,127)]
        doc["source_id"]=source_id(doc)
        payload,batches,formulas,abridged=generate.plan(doc)
        self.assertTrue(abridged)
        self.assertLessEqual(len(generate.encoded(payload)),140000)
        rows=generate.inputs(doc["paragraphs"])
        self.assertEqual([p for b in batches for p in b],rows)
        visible=payload["paragraphs"]
        self.assertEqual({p["section"] for p in visible},{p["section"] for p in rows})
        self.assertTrue(all(p in rows for p in visible))
        self.assertEqual(visible[-1],rows[-1])
        shown={s for p in visible for s in p["sentences"]}
        self.assertEqual(payload["formulas"],[f for f in formulas if f["after"] in shown])
        hidden=next(s for p in rows for s in p["sentences"] if s not in shown)
        sent=[]
        def invoke(agent,exe,prompt,schema,**options):
            data=json.loads(prompt.split("\nINPUT\n")[-1])
            material=data.get("source",data)
            out=reply(material["paragraphs"])
            if "ideas" in material:
                sent.extend(material["formulas"])
            else:
                self.assertIn("samples complete paragraphs",prompt)
                if "issue" in data:
                    self.assertIn("supplied sentences",data["issue"])
                else:
                    out["readingLinks"]=[dict(**{"from":"s9","to":hidden},purpose="method",why="See method.")]
            return out
        review=generate.generate(doc,self.root,"codex","mock",self.progress,invoke)
        self.assertIn("selected paragraphs",review["scope"])
        self.assertEqual(sent,formulas)
        self.assertEqual(len(review["flow"]),len(rows))

    def test_equation_heavy_short_text_and_embedded_input_limit(self):
        self.doc["displays"]=[dict(after="s9",tex=f"x={i}") for i in range(102)]
        payload,batches,_,abridged=generate.plan(self.doc)
        self.assertEqual(len(payload["formulas"]),102)
        self.assertFalse(batches or abridged)
        self.doc["displays"][0]["tex"]="x"*145000
        with patch.object(live,"invoke") as provider:
            with self.assertRaisesRegex(ValueError,"Paragraph .*too large"):
                generate.generate(self.doc,self.root,"codex","mock",self.progress)
            provider.assert_not_called()

    def test_saved_stage_estimate_is_specific_to_the_current_model(self):
        key=generate.run_key("codex","one")
        scope=self.doc["source_id"]
        base=self.root/".analysis"/scope
        base.mkdir(parents=True)
        for prefix,num in ((key,1),(key,2),(key,4),("claude",1),("codex",2),("other",1)):
            (base/f"{prefix}-v1-{num}.json").write_text("{}")
        with patch.object(engine.codex_models,"options",return_value={"model":"one","models":{"one":"Model One"}}):
            self.assertEqual(engine.model_options()["runs"],{"one":key})
        self.assertEqual(engine.saved_stages(self.root,scope,4),{key:2,"claude":1})
        self.assertEqual(engine.saved_stages(self.root,scope,1),{key:1,"claude":1})

    def test_invalid_links_never_published(self):
        response=reply(generate.inputs(self.doc["paragraphs"]))
        response["evidence"][1]["at"]=["s9999"]
        with self.assertRaisesRegex(ValueError,"verify"):
            generate.generate(self.doc,self.root,"codex","mock",self.progress,lambda *a,**k:response)
        self.assertFalse(list(self.root.rglob("*.html")))
        self.assertFalse(list(self.root.rglob("codex*.json")))

    def test_new_requirement_reopens_dependent_claim_in_already_mapped_paragraph(self):
        for sid in ("s6","s4"):
            data=reply(generate.inputs(self.doc["paragraphs"]))
            data["evidence"][0]["at"]=[sid]
            idea=data["ideas"][0]
            idea.update(statement="Retrieval caused higher recall.",at=["s12"])
            idea["terms"][0]["phrase"]="caused"
            data["ideas"].append(dict(idea,id="advice",at=["s14"],statement="Practice caused a benefit."))
            data["edges"].append(dict(start="result",end="advice",kind="supports",status="supported",
                                      why="The advice assumes a causal benefit."))
            data["paragraphs"][2].update(label="Self-selection",basis="assumption",kind="requires",
                                         status="open",why="Baseline knowledge was never measured.")
            result=generate.assemble(self.doc,data,data["paragraphs"])
            self.assertIn("Baseline knowledge",result["overview"]["takeaway"])
            for item in result["claims"]:
                self.assertIn(["passage_p3","result"],item["links"])
                self.assertEqual(item["verdict"],"open")

    def test_link_selects_its_own_pair_of_passages(self):
        data=reply(generate.inputs(self.doc["paragraphs"]))
        data["evidence"][1]["at"]=["s9","s10"]
        data["ideas"][0]["at"]=["s11","s12"]
        data["path"][1]["sid"]="s9"
        data["path"][2]["sid"]="s11"
        data["ideas"][0]["terms"][0]["steps"]=[dict(node="means",sid="s9",why="Read the scores.")]
        data["edges"][1].update(fromSid="s10",toSid="s12")
        def assemble():
            return generate.assemble(self.doc,data,data["paragraphs"])
        result=assemble()
        context=paper.discussion.context(paper.bundle_data(self.doc,result),"edge:1")
        self.assertEqual([v["sid"] for v in context["passages"][:2]],["s10","s12"])
        link=context["review_connections"][0]
        self.assertEqual((link["from_sid"],link["to_sid"]),("s10","s12"))
        self.assertTrue(any(v["from"]=="s12" and v["to"]=="s10" for v in result["readingLinks"]))
        # A real sentence from another node must still be rejected.
        result["edges"][1]["fromSid"]="s6"
        with self.assertRaisesRegex(ValueError,"each end"):
            paper.bundle_data(self.doc,result)
        del data["edges"][1]["toSid"]
        with self.assertRaisesRegex(ValueError,"toSid"):
            assemble()

    def test_exact_anchors_calculations_and_unrelated_context(self):
        data=reply(generate.inputs(self.doc["paragraphs"]))
        data["evidence"][1].update(at=["s9","s10"],expression="8.1-6.4=1.7")
        data["ideas"][0]["at"]=["s11"]
        data["path"][1]["sid"]="s10"
        term=data["ideas"][0]["terms"][0]
        term["steps"]=[dict(node="means",sid=s,why="Read the comparison.") for s in ("s9","s10")]
        data["paragraphs"][0].update(topics=[],structure=[dict(end=2,role="Setup",text="Scope.")])
        data["readingLinks"]=[{"from":"s11","to":"s9","purpose":"observation","why":"Read the means."}]
        result=generate.assemble(self.doc,data,data["paragraphs"])
        self.assertEqual(result["overview"]["path"][1]["sid"],"s10")
        self.assertEqual(result["claims"][0]["terms"][0]["steps"],term["steps"])
        self.assertEqual(result["nodes"][1]["expression"],"8.1-6.4=1.7")
        self.assertEqual(result["readingLinks"][0],data["readingLinks"][0])
        self.assertEqual(result["flow"][0]["structure"],data["paragraphs"][0]["structure"])
        self.assertNotIn("passage_p1",[x["id"] for x in result["nodes"]])
        for sid in ("s3",None):
            data["path"][1]["sid"]=sid
            with self.assertRaisesRegex(ValueError,"exact sentence"):
                generate.assemble(self.doc,data,data["paragraphs"])

    def test_batches_recheck_bad_citations_and_reuse_only_matching_ideas(self):
        for i in range(7,14):
            self.doc["paragraphs"].append(dict(id=f"p{i}",section="End",file="main.tex",
                sentences=[dict(id=f"s{100+i}",text=f"End {i}.",line=i,end=i,cites=[])]))
        self.doc["displays"]=[dict(after="s110",tex="x=y",file="/private/secret.tex",key="eq:x",aliases=["eq:y"])]
        self.doc["source_id"]=source_id(self.doc)
        calls=[]
        def invoke(agent,exe,prompt,schema,**options):
            self.assertNotIn("secret.tex",prompt)
            package=json.loads(prompt.split("\nINPUT\n")[-1])
            part=package.get("source",package)
            key=part["paragraphs"][0]["id"] if "ideas" in part else "outline"
            calls.append(key)
            result=reply(part["paragraphs"])
            if key=="outline" and change:
                result["ideas"][0]["statement"]+=" Only this class was tested."
            if key=="p1":
                self.assertEqual(part["paragraphs"][1]["cites"]["s3"],["karpicke2011"])
                self.assertEqual(part["formulas"],[dict(after="s110",tex="x=y",key="eq:x",aliases=["eq:y"])])
                self.assertEqual(part["next_start"],"End 11.")
                if not change and len(calls)==2:
                    result["paragraphs"][2].update(basis="citation",cites=["unrelated"])
            if key=="p11":
                self.assertEqual(part["previous_end"],"End 10.")
                self.assertFalse(part["formulas"])
            return result
        def run():
            return generate.generate(self.doc,self.root,"codex","mock",self.progress,invoke)
        change=False
        result=run()
        self.assertEqual(calls,["outline","p1","p1","p11"])
        calls.clear()
        self.assertEqual(result,run())
        self.assertFalse(calls)
        for change in (False,True):
            next(self.root.rglob("codex-v1-1.json")).write_text("{}")
            run()
            self.assertEqual(calls,["outline","p1","p11"] if change else ["outline"])
            calls.clear()

    def test_discovery_is_explicit_and_does_not_start_analysis(self):
        row=dict(title="Test Paper",arxiv="2301.12345v2",year="2023")
        with patch.object(library,"search",return_value=[row]) as search, \
             patch.object(library,"fetch",side_effect=AssertionError("Unexpected PDF")), \
             patch.object(live,"invoke",side_effect=AssertionError("Unexpected provider")):
            request=dict(op="read",title="Test Paper",discover=True)
            with self.assertRaisesRegex(ValueError,"No saved reading"):
                engine.dispatch(request)
            search.assert_not_called()
            self.assertEqual(engine.dispatch(dict(request,public=True)),
                             dict(state="choose",reason="arxiv",candidates=[row]))
            search.assert_called_once()
            with patch.object(library,"trial",return_value=True),self.assertRaisesRegex(ValueError,"preview"):
                engine.dispatch(dict(request,public=True))
            search.assert_called_once()

    def test_public_lookup_requires_current_permission_after_a_settings_change(self):
        previous=library.preferences()
        state=engine.dispatch(dict(op="preference",provider="claude",publicLookup=False,folder="/untrusted"))
        self.assertEqual(state,dict(state="preference"))
        self.assertEqual(library.preferences(),dict(previous,provider="claude",publicLookup=False))
        with patch.object(library,"search",side_effect=AssertionError("Unexpected lookup")):
            with self.assertRaisesRegex(ValueError,"Public search is off"):
                engine.dispatch(dict(op="read",title="Private experiment",public=True))
            with self.assertRaisesRegex(ValueError,"Public search is off"):
                engine.dispatch(dict(op="read",title="Private experiment",public=True,discover=True))
            for value in (1,None,"false","true"):
                with self.assertRaises(ValueError):
                    engine.dispatch(dict(op="preference",publicLookup=value))
        self.assertFalse(engine.inventory()["publicLookup"])
        with patch.dict(os.environ,PAPER_LOGIC_HOME=str(self.root/"isolated")):
            engine.dispatch(dict(op="preference",publicLookup=True))
            self.assertEqual(library.preferences(),{"publicLookup":True})
        self.assertFalse(engine.inventory()["publicLookup"])

    def test_cli_catalog_saves_only_valid_visible_choices(self):
        models=engine.codex_models
        data=[dict(slug="one",display_name="Model One",visibility="list",instructions="Do not expose"),
              dict(slug="hidden",visibility="hide"),dict(slug="--option",visibility="list"),None]
        with patch.object(models.shutil,"which",return_value="mock"),patch.object(models.subprocess,"run") as run:
            run.return_value.stdout=json.dumps(dict(models=data))
            self.assertEqual(models.catalog(),{"one":"Model One"})
            self.assertEqual(engine.dispatch(dict(op="model",model="one"))["model"],"one")
            for value in ("hidden","--option","not-listed","../name"):
                self.assertIn("message",engine.dispatch(dict(op="model",model=value)))
                self.assertEqual(models.selected(),"one")
            run.side_effect=subprocess.TimeoutExpired("mock",1)
            self.assertEqual(models.options(),dict(model="one",models={}))
            self.assertEqual(models.options("")["model"],"")
            self.assertEqual(models.selected(),"")

    def test_codex_model_checkpoints_are_independent(self):
        with patch.object(live,"invoke",return_value=reply(generate.inputs(self.doc["paragraphs"]))) as invoke:
            for model in ("one","two","two","one","",""):
                generate.generate(self.doc,self.root,"codex","mock",self.progress,model=model)
            self.assertEqual([kw.get("model","") for _,kw in invoke.call_args_list],["one","two",""])

    @patch.object(engine,"account",return_value="connected")
    @patch.object(engine.codex_models,"catalog",return_value={"one":"Model One"})
    def test_confirmed_model_only(self,*_):
        draft=engine.dispatch(dict(op="read",file=str(TEX)))
        command=dict(op="read",agent="codex",file=str(TEX),analyze=draft["id"])
        with patch.object(live,"invoke",return_value=reply(generate.inputs(self.doc["paragraphs"]))) as invoke:
            with self.assertRaisesRegex(ValueError,"unavailable"):
                engine.dispatch(dict(command,model="other"))
            self.assertFalse(invoke.called)
            engine.dispatch(dict(command,model="one"))
            self.assertEqual(invoke.call_args.kwargs["model"],"one")

    def test_source_samples_and_partial_project_preserve_scope(self):
        broken=self.root/"bad.zip"
        broken.write_bytes(b"unfinished")
        with self.assertRaisesRegex(ValueError,"Export the full project"):
            engine.dispatch(dict(op="read",file=str(broken)))
        src=self.root/"example.tex"
        src.write_bytes(b"\xff")
        with self.assertRaisesRegex(ValueError,"UTF-8"):
            library.prepare("Example",src)
        src.write_text(r"\input{private-method}")
        with self.assertRaisesRegex(ValueError,"all the TeX files"):
            library.prepare("Example",src)
        src.write_text(r"\title{Excerpt}\begin{document}\input{private-method}"+"\n"+
                       "\n".join(r"\section{Sample "+str(i)+"}This is a test." for i in range(1,23))+
                       r"\input{private-method}\end{document}")
        draft=engine.dispatch(dict(op="read",file=str(src)))
        samples=draft["check"]["sections"]
        self.assertEqual((len(samples),samples[0][0],samples[-1][0]),(22,"Sample 1","Sample 22"))
        self.assertEqual(samples[9][1],["This is a test."])
        self.assertEqual(draft["check"]["origin"],"example.tex")
        self.assertEqual(draft["check"]["names"],["private-method"])
        self.assertEqual(list(library.inventory()),[])
        self.assertEqual(library.prepare("Excerpt",src)["missing_inputs"],["private-method"])
        self.doc["warnings"].append("main.tex:5 · unresolved include private-method")
        self.doc["source_id"]=source_id(self.doc)
        with patch.object(live,"invoke",return_value=reply(generate.inputs(self.doc["paragraphs"]))) as invoke:
            review=generate.generate(self.doc,self.root,"codex","mock",self.progress)
            request=invoke.call_args.args[2]
            self.assertIn("Limit conclusions to the excerpt",request)
            self.assertNotIn("private-method",request)
            bundle=paper.bundle_data(self.doc,review)
            self.assertIn("Partial text",live.prompt(bundle,0))
            self.assertEqual(paper.discussion.context(bundle,"s9")["coverage"],bundle["sourceNote"])

    def test_preview_and_plan_show_the_same_cited_values_without_paths(self):
        doc=self.doc
        table=dict(file="private-table.tex",line=12,at=["s9","s12"],title="Table “scores”",
                   caption="Scores out of ten.",ref="tab:scores",rows=[["Practice","Mean"],["Retrieval","8.1"]])
        doc["texExhibits"]=[table]
        doc["source_id"]=source_id(doc)
        check=engine.source_check(doc,"fiction.tex")
        self.assertEqual((check["tables"],check["captions"]),(1,1))
        payload=generate.plan(doc)[0]
        attached=[e for p in payload["paragraphs"] for e in p.get("exhibits",[])]
        self.assertEqual(len(attached),1)
        text=attached[0]["text"]
        self.assertIn("Retrieval | 8.1",text)
        self.assertIn(text,check["sections"][3][1][0])
        self.assertNotIn("private-table.tex",json.dumps(payload))
        with patch.object(live,"invoke",return_value=reply(payload["paragraphs"])):
            review=generate.generate(doc,self.root,"codex","mock",self.progress)
        bundle=paper.bundle_data(doc,review)
        data=paper.discussion.context(bundle,"figure:tex0:s12")
        self.assertIn(table["caption"],data["target"]["text"])
        self.assertEqual(data["target"]["table"]["rows"],table["rows"])
        self.assertEqual(data["target"]["primary"],"s12")
        self.assertNotIn("private-table.tex",json.dumps(data))
        self.assertNotIn("table",paper.discussion.context(bundle,"s9")["target"])
        table["rows"][0].append("Missing")
        doc["source_id"]=review["source_id"]=source_id(doc)
        with self.assertRaisesRegex(ValueError,"rectangular"):
            paper.bundle_data(doc,review)

    def test_analysis_retry_stops_if_account_changes(self):
        draft=engine.dispatch(dict(op="read",file=str(TEX)))
        command=dict(op="read",agent="codex",file=str(TEX),analyze=draft["id"])
        with patch.object(engine,"account",side_effect=["connected","other"]),patch.object(live,"invoke",return_value={}) as invoke:
            self.assertEqual(engine.dispatch(command),dict(state="account",agent="codex",connection="other"))
            invoke.assert_called_once()
        with patch.object(engine,"account",return_value="connected"),patch.object(live,"invoke",return_value=reply(generate.inputs(self.doc["paragraphs"]))) as invoke:
            self.assertEqual(engine.dispatch(command)["reviewed"],6)
            invoke.assert_called_once()

    def test_intel_provider_or_node_never_runs_on_apple_silicon(self):
        with tempfile.TemporaryDirectory() as tmp,patch("cli_runtime.sys.platform","darwin"),\
                patch("cli_runtime.os.uname",create=True) as machine,patch("subprocess.run") as run:
            machine.return_value.machine="arm64"
            exe=Path(tmp)/"claude"
            exe.write_bytes(b"\xcf\xfa\xed\xfe\x07\0\0\x01"+bytes(24))
            self.assertTrue(intel_only(exe))
            with patch("engine.shutil.which",return_value=str(exe)):
                self.assertEqual(engine.account("claude"),"intelOnly")
                self.assertEqual(engine.login("claude")["connection"],"intelOnly")
                self.assertEqual(engine.codex_models.catalog(),{})
                with self.assertRaisesRegex(live.CheckAccount,"intelOnly"):
                    live.invoke("claude",str(exe),"offline")
                script=Path(tmp)/"codex"
                script.write_bytes(b"#!/usr/bin/env node\n")
                self.assertEqual(live.cli_account("codex",str(script)),"intelOnly")
            machine.return_value.machine="x86_64"
            self.assertFalse(intel_only(exe))
            machine.return_value.machine="arm64"
            for stride,magic in [(20,0xbabe),(32,0xbabf)]:
                header=b"\xca\xfe"+magic.to_bytes(2,"big")
                intel=b"\x01\0\0\x07"+bytes(stride-4)
                arm=b"\x01\0\0\x0c"+bytes(stride-4)
                exe.write_bytes(header+b"\0\0\0\x01"+intel)
                self.assertTrue(intel_only(exe))
                exe.write_bytes(header+b"\0\0\0\x02"+intel+arm)
                self.assertFalse(intel_only(exe))
            for blob in (b"\xcf\xfa\xed\xfe\x0c\0\0\x01",b"\xca\xfe\xba\xbe",b"#!/bin/sh\n",b""):
                exe.write_bytes(blob)
                self.assertFalse(intel_only(exe))
            run.assert_not_called()

    def test_status_has_no_credentials(self):
        def check(provider,output,code=0,**env):
            mock=subprocess.CompletedProcess([],code,output,"")
            with patch.dict(os.environ,env,clear=True),patch("engine.shutil.which",return_value="local"),patch("engine.subprocess.run",return_value=mock):
                return engine.account(provider)
        self.assertEqual(check("codex","Logged in using ChatGPT"),"connected")
        self.assertEqual(check("codex","Logged in using ChatGPT",CODEX_API_KEY="fixture"),"other")
        self.assertEqual(check("codex",None),"unknown")
        self.assertEqual(check("codex","Logged in using API key"),"other")
        self.assertEqual(check("codex","Not logged in",1),"signedOut")
        self.assertEqual(check("claude",'{"loggedIn":true,"authMethod":"claude.ai"}'),"connected")
        for key in ("ANTHROPIC_API_KEY","ANTHROPIC_AUTH_TOKEN","CLAUDE_CODE_USE_VERTEX","CLAUDE_CODE_USE_BEDROCK","CLAUDE_CODE_USE_FOUNDRY"):
            self.assertEqual(check("claude",'{"loggedIn":true,"authMethod":"claude.ai"}',**{key:"1"}),"other")
        self.assertEqual(check("claude",'{"loggedIn":true,"authMethod":"claude.ai"}',1),"unknown")
        self.assertEqual(check("claude","[]"),"unknown")
        self.assertEqual(check("claude",'{"loggedIn":true,"authMethod":"api_key"}'),"other")
        self.assertEqual(check("claude",'{"loggedIn":false}'),"signedOut")
        self.assertEqual(check("claude","---"),"unknown")

    def test_changed_main_file_replaces_preview_without_sending(self):
        archive=self.root/"paper.zip"
        with zipfile.ZipFile(archive,"w") as z:
            for name,value in [("old",18),("submission",6)]:
                z.writestr(name+"/main.tex",r"\title{Same title}\begin{document}The task was fixed. "
                           +f"The error was {value} cm."+r"\end{document}")
        def read(entry,**kw):
            return engine.dispatch(dict(op="read",file=str(archive),main=entry+"/main.tex",**kw))
        with patch.object(live,"invoke") as invoke,patch.object(engine,"account") as status:
            previous=read("old")
            current=read("submission",analyze=previous["id"])
            self.assertEqual(current["state"],"confirm")
            self.assertNotEqual(current["id"],previous["id"])
            self.assertIn("submission/main.tex",current["check"]["origin"])
            self.assertIn("6 cm",current["check"]["sections"][0][1][0])
            self.assertEqual(list(library.inventory()),[])
            self.assertFalse(invoke.called or status.called)

    def test_one_page_two_distinct_exhibits_in_a_multi_root_zip(self):
        source=self.root/"study.zip"
        with zipfile.ZipFile(source,"w") as z:
            z.writestr("other.tex",r"\begin{document}Other manuscript.\end{document}")
            for path in TEX.parent.rglob("*"):
                if path.suffix not in (".tex",".bib"):
                    continue
                text=path.read_text()
                if path.name=="results.tex":
                    text=text.replace("rereading group.",r"rereading group (Table~\ref{tab:means}).")
                    text=text.replace("1.7 points.",r"1.7 points (\cref{fig:study,fig:alias}).")
                    text+=r"""
\begin{table}\caption{Means after one week.}\label{tab:means}\end{table}
\begin{figure}\caption{\label{fig:study}Recall scores by group.}\label{fig:alias}\end{figure}
"""
                z.writestr("draft/"+path.relative_to(TEX.parent).as_posix(),text)
        doc=library.read(Path(library.prepare("Study",source,main="draft/main.tex")["index"]))
        response=reply(generate.inputs(doc["paragraphs"]))
        bundle=paper.bundle_data(doc,generate.assemble(doc,response,response["paragraphs"]))
        pdf=source.with_suffix(".pdf")
        pdf.write_bytes(b"%PDF-Mock")
        page={"title":doc["title"],"pages":[{"width":650,"height":800,"lines":[
                [50,20,320,20,doc["title"]],[55,180,39,10,"Table 1."],[100,180,215,10,"Means after one week."],
                [320,606,180,11,"Figure 1. Recall scores"],[320,619,95,11,"by group."]]}]}
        png=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
        with patch.object(native_pdf,"HELPER",pdf),patch.object(native_pdf,"pages",return_value=page), \
             patch.object(native_pdf,"run",return_value=png) as raster:
            native_pdf.exhibits(bundle,pdf,source)
            raster.assert_called_once_with(pdf,"image","1")
        self.assertEqual(len(bundle["figures"]),1)
        review=bundle["review"]
        table,figure=review["exhibits"]
        self.assertEqual((table["at"],figure["at"],figure["pageImage"]),(["s9"],["s10"],0))
        self.assertEqual(figure["caption"],"Recall scores by group.")
        self.assertEqual(figure["aliases"],["fig:alias"])
        for i,sid in enumerate(["s9","s10"]):
            self.assertEqual(bundle["targets"]["figure:"+str(i)]["ids"][0],sid)
        path=self.root/"report.html"
        path.write_text(paper.viewer(bundle))
        self.assertEqual(paper.saved_report(path),bundle)
        for change in ({"pageImage":1},{"page":2},{"box":[3,4,1,1]},{"captionAt":[0,1.1]},
                       {"aliases":["tab:means"]},{"aliases":"fig:study"}):
            with self.assertRaises(ValueError):
                paper.validate(doc,dict(review,exhibits=[table,{**figure,**change}]))

        def fresh():
            return paper.bundle_data(doc,generate.assemble(doc,response,response["paragraphs"]))
        # A repeated caption must never route the reader to a guessed page.
        page["pages"].append(dict(page["pages"][0],lines=page["pages"][0]["lines"][-2:]))
        partial=fresh()
        with patch.object(native_pdf,"HELPER",pdf),patch.object(native_pdf,"pages",return_value=page), \
             patch.object(native_pdf,"run",return_value=png):
            native_pdf.exhibits(partial,pdf,source)
        self.assertEqual(partial["review"]["exhibits"],[table])
        self.assertIn("unique",partial["review"]["exhibitNote"])
        # A disappearing or malformed optional PDF cannot cost an already completed analysis.
        with patch.object(native_pdf,"HELPER",pdf),patch.object(native_pdf,"pages",side_effect=OSError) as read:
            changed=fresh()
            native_pdf.exhibits(changed,pdf,source,expected=())
            read.assert_not_called()
            self.assertIn("changed",changed["review"]["exhibitNote"])
            failed=fresh()
            native_pdf.exhibits(failed,pdf,source)
            self.assertFalse(failed["figures"])
            self.assertIn("verified",failed["review"]["exhibitNote"])
            path.write_text(paper.viewer(failed))
            self.assertEqual(paper.saved_report(path),failed)

    def test_matching_captions_and_revisions(self):
        tex=self.root/"figures.tex"
        tex.write_text(r"""\title{Experiment}
\begin{document}
See Figure~\ref{fig:plot} and Table~\ref{tab:main}.
\begin{strip}\captionof{figure}{\textbf{Individual scores by condition.}}\label{fig:plot}\end{strip}
\begin{table}\caption{Means after one week.}\label{tab:main}\label{tab:alias}
\caption{A second comparison.}\label{tab:other}\end{table}
\end{document}""")
        doc=library.read(Path(library.prepare("Test",tex)["index"]))
        labels=native_pdf.tex_labels(doc,tex)
        self.assertEqual(len(labels),3)
        self.assertEqual(labels[("Figure","individualscoresbycondition")],["fig:plot"])
        self.assertEqual(labels[("Table","meansafteroneweek")],["tab:main","tab:alias"])
        tex.write_text(tex.read_text().replace("one week","two weeks"))
        self.assertFalse(native_pdf.tex_labels(doc,tex))
        tex.write_text(tex.read_text().replace("tab:other","fig:plot"))
        doc=library.read(Path(library.prepare("Test",tex)["index"]))
        labels=native_pdf.tex_labels(doc,tex)
        self.assertEqual(labels[("Figure","individualscoresbycondition")],[])
        self.assertEqual(labels[("Table","asecondcomparison")],[])

    def test_native_lines_join_citations_and_skip_table_cells(self):
        data={"pages":[{"width":612,"lines":[[55,81,87,10,"Abstract"],
            [55,100,235,9,"One study [1, 2, 3, 4] reported a result."],
            [55,130,235,9,"Scores 1.22 2.33 3.44 4.43"],
            [55,155,235,9,"We recorded 1 327 900 measurements."],
            [55,180,100,10,"References"],[55,198,10,8,"[1]"],[70,198,180,8,"A. Example. One study."]]}]}
        pdf=self.root/"study.pdf"
        pdf.write_bytes(b"%PDF-Example")
        with patch("native_pdf.pages",return_value=data),patch("pdf_source.page_blocks",native_pdf.blocks):
            doc=native_pdf.pdf_source.transcript(pdf,"Study")
        self.assertEqual(len(doc["paragraphs"]),2)
        self.assertEqual(doc["paragraphs"][1]["sentences"][0]["text"],"We recorded 1 327 900 measurements.")
        self.assertEqual(doc["paragraphs"][0]["sentences"][0]["cites"],["1"])
        self.assertIn("One study.",doc["references"]["1"]["raw"])
        self.assertIn("Scores",doc["omissions"][-1])
