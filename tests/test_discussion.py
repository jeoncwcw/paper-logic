"""Grounded chat, graphic embedding and paragraph group contract on fictional data."""
import base64
import http.client
import json
import re
import subprocess
import sys
import tempfile
import threading
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/paper-logic/scripts"))
import discussion
import live
import paper
from review import validate


def example(file):
    return json.loads((ROOT / "examples/demo" / (file+".json")).read_text(encoding="utf-8"))


def request(**extra):
    return dict({"target":"step:causal:1:1", "agent":"codex", "compare":"s6", "selection":"",
                 "question":"Why does this weaken the claim?", "history":[]}, **extra)


def reply(**extra):
    return {"answer":"The two groups may already have differed.",
            "links":[dict({"sid":"s13","quote":"prior knowledge","relation":"qualifies",
                           "why":"The authors identify a second explanation for the scores."}, **extra)]}


class ReviewInputTest(unittest.TestCase):
    def setUp(self):
        self.doc, self.review = example("source"), example("review")

    def test_groups_cover_the_paragraph(self):
        self.assertEqual(validate(self.doc,self.review),(6,6))
        row=self.review["flow"][0]
        group={"role":"Evidence","text":"The sample is small.","end":2}
        for bad in ([],[dict(group,end=1)], [dict(group,end=True)], [group,group], [dict(group,end=3)],
                    [dict(group,text="")],[dict(group,role="")],[dict(group,text="x"*221)]):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                row["structure"]=bad
                validate(self.doc,self.review)
        del row["structure"]
        del row["tldr"]
        validate(self.doc,self.review)
        self.assertEqual(paper.bundle_data(self.doc,self.review)["targets"]["summary:p1"]["text"],row["purpose"])

    def test_citation_must_be_named_at_the_source(self):
        prior=next(n for n in self.review["nodes"] if n["basis"]=="citation")
        self.assertIn(prior["cites"][0],self.doc["references"])
        for change in ({"cites":["other"]},{"cites":[]},{"cites":["karpicke2011"]*2},{"at":["s4"]}):
            with self.subTest(change=change),self.assertRaises(ValueError):
                altered=deepcopy(self.review)
                next(n for n in altered["nodes"] if n["basis"]=="citation").update(change)
                validate(self.doc,altered)

    def test_galleries_use_matching_labels(self):
        row={"title":"Figure 1 · Design","ref":"fig:design","after":"title","at":["s6"],"caption":"Design."}
        self.review["exhibits"]=[row]
        self.review["labels"]["fig:design"]="1"
        validate(self.doc,self.review)
        for change in ({"after":"s99"},{"caption":""},{"ref":"unknown"},{"page":1},{"box":[1,1,3,3]}):
            with self.subTest(change=change),self.assertRaises(ValueError):
                validate(self.doc,{**self.review,"exhibits":[{**row,**change}]})
        with self.assertRaises(ValueError):
            validate(self.doc,{**self.review,"exhibits":[row,row]})

    def test_source_graphic_is_explicit_and_keeps_review_index(self):
        self.review["exhibits"]=[
            {"title":"Table 1","page":1,"box":[1,1,10,10],"at":["s9"]},
            {"title":"Figure 1","ref":"fig:design","at":["s6"],"caption":"Study design."}]
        self.review["labels"]["fig:design"]="1"
        # A one-pixel PNG fixture. No image filename should be serialized.
        raw=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
        with tempfile.TemporaryDirectory() as tmp:
            img=Path(tmp)/"private name.png"
            img.write_bytes(raw)
            arg="fig:design="+str(img)
            self.assertEqual(paper.exhibits(self.review,None),[])
            bundle=paper.bundle_data(self.doc,self.review,graphics=[arg])
            g,=bundle["figures"]
            self.assertEqual((g["index"],g["width"],g["height"]),(1,1,1))
            self.assertEqual(bundle["targets"]["figure:1"]["ids"][0],"s6")
            self.assertNotIn(img.name,paper.viewer(bundle))
            report=Path(tmp)/"report.html"
            report.write_text(paper.viewer(bundle), encoding="utf-8")
            with patch("paper.rasterize", side_effect=AssertionError("Unexpected PDF access")):
                self.assertEqual(paper.saved_report(report),bundle)
            for change in ({"image":"not base64"},{"image":"cG5n"},{"index":0},{"format":"html"},{"at":["s12"]}):
                report.write_text(paper.viewer({**bundle,"figures":[{**g,**change}]}), encoding="utf-8")
                with self.subTest(change=change), self.assertRaises(ValueError):
                    paper.saved_report(report)
            for options in ([arg,arg],["other="+str(img)],["fig:design"]):
                with self.assertRaises(ValueError):
                    paper.exhibits(self.review,None,options)
            img.write_text("<script>document.write('invalid')</script>")
            with self.assertRaises(ValueError):
                paper.exhibits(self.review,None,[arg])

    def test_standalone_report_discards_foreign_code_and_prompts(self):
        bundle=paper.bundle_data(self.doc,self.review,example("crossref"))
        bundle["initialView"]="galaxy"
        altered={**bundle,"discussion":{"guide":"foreign-prompt"},"targets":{"s1":{"ids":["s999"]}},
                 "roles":{},"automatic":True,"token":"foreign-key"}
        with tempfile.TemporaryDirectory() as tmp:
            report=Path(tmp)/"report.html"
            report.write_text(paper.viewer(altered)+"<script>foreignScript()</script>",encoding="utf-8")
            loaded=paper.saved_report(report)
            self.assertEqual(loaded,bundle)
            restored=paper.viewer(loaded)
            for bad in ("foreignScript","foreign-prompt","foreign-key"):
                self.assertNotIn(bad,restored)

    def test_report_requires_standalone_data_and_current_source(self):
        data=paper.bundle_data(self.doc,self.review)
        page=paper.viewer(data)
        wrong={**data,"doc":dict(self.doc,source_id="stale")}
        for invalid in ("<html></html>",page+page,page[:page.index("</script>")],
                        paper.viewer({**data,"live":{"token":"old"}}),paper.viewer(wrong)):
            with tempfile.TemporaryDirectory() as tmp:
                report=Path(tmp)/"report.html"
                report.write_text(invalid,encoding="utf-8")
                with self.assertRaises(ValueError):
                    paper.saved_report(report)

    def test_open_command_restores_reader_without_automatic_inference(self):
        with patch("live.serve") as start,patch.object(sys,"argv",[paper.__file__,"open",
                str(ROOT/"examples/demo/report.html"),"--agent","claude","--start-in-3d"]):
            paper.main()
        expected=paper.bundle_data(self.doc,self.review,example("crossref"))
        expected["initialView"]="galaxy"
        start.assert_called_once()
        actual=start.call_args
        self.assertEqual(actual.args,(expected,"claude",paper.viewer))
        self.assertFalse(actual.kwargs["automatic"])
        self.assertEqual(actual.kwargs["notebook"].folder,ROOT/"examples/demo/.paper-logic"/self.doc["source_id"])


class DiscussionTest(unittest.TestCase):
    def setUp(self):
        self.bundle=paper.bundle_data(example("source"),example("review"))
        self.session=live.Session(self.bundle,"codex","/mock/codex",paper.viewer,providers={"claude":"/mock/claude"})

    def test_every_target_resolves_to_a_bounded_context(self):
        counts=set()
        for key,target in self.bundle["targets"].items():
            ctx=discussion.context(self.bundle,key)
            self.assertEqual(target["ids"],[p["sid"] for p in ctx["passages"]])
            self.assertEqual(len(set(target["ids"])),len(target["ids"]))
            self.assertLessEqual(len(target["ids"]),10)
            self.assertLessEqual(len(ctx["review_connections"]),8)
            if key.startswith("edge:"):
                self.assertEqual(ctx["review_connections"][0]["reason"],target["text"][:275])
            counts.add(key.split(":")[0])
        for k in ("claim","node","step","summary","move","group","bridge","issue","rewrite","edge","check"):
            self.assertIn(k,counts)
        self.assertEqual(self.bundle["targets"]["bridge:s12"]["ids"][:2],["s12","s13"])
        self.assertEqual(self.bundle["targets"]["group:p5:1"]["ids"][0],"s12")

    def test_portable_context_command(self):
        res=subprocess.run([sys.executable,"-B",paper.__file__,"context",ROOT/"examples/demo/source.json",
                            ROOT/"examples/demo/review.json","--target","step:causal:1:1","--compare","s6"],
                           text=True,capture_output=True,check=True)
        self.assertEqual(json.loads(res.stdout),discussion.context(self.bundle,"step:causal:1:1","s6"))
        saved=subprocess.run([sys.executable,"-B",paper.__file__,"context",ROOT/"examples/demo/report.html",
                              "--target","step:causal:1:1","--compare","s6"],text=True,capture_output=True,check=True)
        self.assertEqual(saved.stdout,res.stdout)

    def test_demo_reply_points_to_exact_text(self):
        src=discussion.context(self.bundle,"s12","s6")
        self.assertEqual(discussion.checked_answer(example("reply"),src["passages"]),example("reply"))

    def test_sign_in_hint_prevents_sending_before_login(self):
        with patch("live.claude_signed_out",side_effect=[True,True,False]),patch("live.invoke",return_value=reply()) as run:
            session=live.Session(self.bundle,"codex","/mock/codex",paper.viewer,
                                 providers={"claude":"/mock/claude"},check_sign_in=True)
            cfg=json.loads(re.search(r'id="bundle">(.+?)</script>',session.page.decode()).group(1))["live"]
            self.assertEqual(cfg["signedOut"],["claude"])
            with self.assertRaises(live.SignInRequired):
                session.discuss(request(agent="claude"))
            run.assert_not_called()
            self.assertFalse(session.lock.locked())
            self.assertEqual(session.discuss(request(agent="claude")),reply())
            run.assert_called_once()

    def test_shortened_or_nonconsecutive_live_analysis_is_rejected(self):
        for invalid in ({"structure":[]},{"tldr":""},{"structure":[{"role":"Setup","end":1,"text":"One group."}]}):
            row={k:v for k,v in self.bundle["review"]["flow"][0].items() if k in live.FIELDS}
            with patch("live.invoke",return_value={**row,**invalid}),self.assertRaises(ValueError):
                self.session.analyze("p1")
            self.assertNotIn("live:summary:p1",self.session.targets)
            self.assertNotIn("p1",self.session.cache)

    def test_history_excerpt_and_comparison(self):
        last={"target":"s6","question":"Which groups?","answer":"Two groups."}
        msg,passages=discussion.prompt(self.bundle,request(history=[last],selection="this alternative"))
        data=json.loads(msg.split("INPUT\n",1)[1])
        self.assertEqual([p["sid"] for p in passages[:2]],["s13","s6"])
        self.assertEqual(data["previous_turns"][0]["source"],"s6")
        self.assertEqual(data["reader_excerpt"],"this alternative")
        self.assertIn("claim",data["target"])
        self.assertNotIn("source_id",data)
        self.assertNotIn("main.tex",msg)
        self.assertNotIn(self.session.token,msg)
        self.assertNotIn("image",data)

    def test_reject_unseen_sources_and_drop_inexact_quotes(self):
        _,src=discussion.prompt(self.bundle,request())
        self.assertEqual(discussion.checked_answer(reply(),src),reply())
        self.assertEqual(discussion.checked_answer(reply(quote="paraphrase"),src)["links"][0]["quote"],"")
        for data in (reply(sid="s7"),reply(relation="confirms"),reply(extra="html"),reply(why=""),
                     {**reply(),"extra":"unexpected"},{**reply(),"links":[]},{**reply(),"links":reply()["links"]*5}):
            with self.subTest(data=data),self.assertRaises(ValueError):
                discussion.checked_answer(data,src)

    def test_invalid_client_data_never_invokes_a_cli(self):
        with patch("live.invoke") as run:
            for extra in ({"target":"unknown"},{"compare":"node:prior"},{"selection":"x"*601},
                          {"agent":"other"},{"history":[{}]},{"history":[],"prompt":"x"},
                          {"history":[{"target":"s1","question":"a","answer":"b"}]*5},
                          {"question":"x"*2401},{"target":[]},{"question":" "}):
                with self.subTest(extra=extra),self.assertRaises(ValueError):
                    self.session.discuss(request(**extra))
                self.assertFalse(self.session.lock.locked())
            run.assert_not_called()

    def test_provider_invocation_uses_fixed_arguments_and_structured_output(self):
        for agent in ("codex","claude"):
            with self.subTest(agent=agent), patch("live.subprocess.run") as run:
                raw=reply() if agent=="codex" else {"structured_output":reply(),"result":"ignored"}
                run.return_value.stdout=json.dumps(raw)
                self.assertEqual(self.session.discuss(request(agent=agent)),reply())
                args,kw=run.call_args
                self.assertEqual(args[0][0],"/mock/"+agent)
                self.assertIn("--output-schema" if agent=="codex" else "--json-schema",args[0])
                self.assertNotIn(kw["input"],args[0])
                self.assertNotIn("shell",kw)
                self.assertFalse(Path(kw["cwd"]).exists())

    def test_session_refresh_gets_independent_discussion_targets(self):
        row={k:v for k,v in self.bundle["review"]["flow"][0].items() if k in live.FIELDS}
        row["tldr"]="New reading for this session."
        with patch("live.invoke",return_value=row):
            fresh=self.session.analyze("p1")
        self.assertEqual(fresh["targets"]["live:summary:p1"]["text"],row["tldr"])
        self.assertNotIn("live:summary:p1",self.bundle["targets"])
        self.assertNotEqual(self.bundle["targets"]["summary:p1"]["text"],row["tldr"])
        with patch("live.invoke",return_value=reply(sid="s2",quote="retention")) as run:
            self.session.discuss(request(target="live:summary:p1"))
            self.assertIn(row["tldr"],run.call_args.args[2])

    def test_loopback_endpoint_scopes_and_error_recovery(self):
        httpd,url=live.make_server(self.session)
        self.addCleanup(httpd.server_close)
        thread=threading.Thread(target=httpd.serve_forever,kwargs={"poll_interval":.01},daemon=True)
        thread.start()
        self.addCleanup(httpd.shutdown)
        loc=urlsplit(url)
        def call(body,**kwargs):
            c=http.client.HTTPConnection(loc.hostname,loc.port,timeout=4)
            headers={"Origin":"http://"+loc.netloc,"Content-Type":"application/json",
                     "X-Paper-Token":self.session.token,**kwargs}
            try:
                c.request("POST","/discuss",json.dumps(body),headers)
                res=c.getresponse()
                return res.status,json.loads(res.read())
            finally:
                c.close()
        cfg=json.loads(re.search(r'id="bundle">(.+?)</script>', self.session.page.decode()).group(1))["live"]
        self.assertFalse(cfg["automatic"])
        self.assertEqual(set(cfg["providers"]),{"codex","claude"})
        self.assertNotIn(b"/mock/",self.session.page)
        with patch("live.invoke",return_value=reply()) as invoked:
            for h in ({"Origin":"null"},{"Host":"example.org"},{"X-Paper-Token":"incorrect"}):
                self.assertEqual(call(request(),**h)[0],403)
            for data in ([],request(unknown="bad"),request(agent="other"),request(target="s000")):
                self.assertEqual(call(data)[0],400)
            self.session.models={"test-one":"Model one"}
            for model in ("not-listed","--other"):
                self.assertEqual(call(request(),**{"X-Paper-Model":model})[0],422)
            self.assertEqual(call(request(agent="claude"),**{"X-Paper-Model":"test-one"})[0],422)
            with self.session.lock:
                self.assertEqual(call(request())[0],409)
            invoked.assert_not_called()
            self.assertEqual(call(request()),(200,reply()))
            self.assertEqual(call(request(),**{"X-Paper-Model":"test-one"}),(200,dict(reply(),model="test-one")))
            self.assertEqual(invoked.call_args.kwargs["model"],"test-one")
        with patch("live.invoke",side_effect=subprocess.TimeoutExpired("mock",1)):
            self.assertEqual(call(request())[0],504)
        self.assertFalse(self.session.lock.locked())


if __name__=="__main__":
    unittest.main()
