"""Run the desktop engine offline. These tests never start a real provider."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"macos"))
import engine
import generate
import native_pdf
from engine import live,library,paper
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
            self.assertEqual((draft["state"],draft["steps"]),("confirm",1))
            self.assertFalse(invoke.called or account.called)
            key=dict(op="read",agent="codex",key=draft["key"],id=draft["id"])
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

    def test_invalid_links_never_published(self):
        response=reply(generate.inputs(self.doc["paragraphs"]))
        response["evidence"][1]["at"]=["s9999"]
        with self.assertRaisesRegex(ValueError,"verify"):
            generate.generate(self.doc,self.root,"codex","mock",self.progress,lambda *a,**k:response)
        self.assertFalse(list(self.root.rglob("*.html")))
        self.assertFalse(list(self.root.rglob("codex*.json")))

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
        command=dict(op="read",agent="codex",key=draft["key"],id=draft["id"],analyze=draft["id"])
        with patch.object(live,"invoke",return_value=reply(generate.inputs(self.doc["paragraphs"]))) as invoke:
            with self.assertRaisesRegex(ValueError,"unavailable"):
                engine.dispatch(dict(command,model="other"))
            self.assertFalse(invoke.called)
            engine.dispatch(dict(command,model="one"))
            self.assertEqual(invoke.call_args.kwargs["model"],"one")

    def test_status_has_no_credentials(self):
        def check(provider,output,code=0):
            mock=subprocess.CompletedProcess([],code,output,"")
            with patch("engine.shutil.which",return_value="local"),patch("engine.subprocess.run",return_value=mock):
                return engine.account(provider)
        self.assertEqual(check("codex","Logged in using ChatGPT"),"connected")
        self.assertEqual(check("codex","Logged in using API key"),"other")
        self.assertEqual(check("codex","Not logged in",1),"signedOut")
        self.assertEqual(check("claude",'{"loggedIn":true,"authMethod":"claude.ai"}'),"connected")
        self.assertEqual(check("claude",'{"loggedIn":true,"authMethod":"api_key"}'),"other")
        self.assertEqual(check("claude",'{"loggedIn":false}'),"signedOut")
        self.assertEqual(check("claude","---"),"unknown")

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

    def test_native_lines_join_citations_and_skip_table_cells(self):
        data={"pages":[{"width":612,"lines":[[55,81,87,10,"Abstract"],
            [55,100,235,9,"One study [1, 2, 3, 4] reported a result."],
            [55,130,235,9,"Scores 1.22 2.33 3.44 4.43"],
            [55,150,100,10,"References"],[55,168,10,8,"[1]"],[70,168,180,8,"A. Example. One study."]]}]}
        pdf=self.root/"study.pdf"
        pdf.write_bytes(b"%PDF-Example")
        with patch("native_pdf.pages",return_value=data),patch("pdf_source.page_blocks",native_pdf.blocks):
            doc=native_pdf.pdf_source.transcript(pdf,"Study")
        self.assertEqual(len(doc["paragraphs"]),1)
        self.assertEqual(doc["paragraphs"][0]["sentences"][0]["cites"],["1"])
        self.assertIn("One study.",doc["references"]["1"]["raw"])
        self.assertIn("Scores",doc["omissions"][-1])
