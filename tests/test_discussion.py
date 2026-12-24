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

    def test_figure_question_keeps_the_clicked_citation(self):
        bundle=paper.saved_report(ROOT/"examples/moca4d/report.html")
        details=discussion.context(bundle,"figure:3:s43")
        self.assertEqual(details["passages"][0]["sid"],"s43")
        self.assertIn("Table S3",details["target"]["text"])
        data=details["target"]["table"]
        self.assertEqual(data["columns"][-2:],[ "Corner propagation (mm) ↓","Rotation (°) ↓"])
        self.assertEqual(data["rows"][0][-2:],["365.33 → 298.62","0.217 → 0.305"])
        self.assertNotIn("table",discussion.context(bundle,"s43")["target"])
        self.assertNotIn("table",discussion.context(bundle,"figure:0")["target"])
        self.assertNotIn("image",data)
        self.assertEqual(discussion.context(bundle,"figure:3")["target"]["primary"],"s39")
        self.assertNotIn("figure:3:s1",bundle["targets"])
        self.assertNotIn("cellSources",data)
        table=bundle["review"]["exhibits"][3]
        self.assertEqual(table["cellSources"][0],["s43","s44","s44"])
        self.assertEqual(table["cellSources"][4],["s46"]*3)
        for example in ([],[["s43"]]*8,[["s1"]*3]*8,[[]]*8,True):
            with self.subTest(example=example),self.assertRaisesRegex(ValueError,"Each table value"):
                table["cellSources"]=example
                validate(bundle["doc"],bundle["review"])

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

    def test_matching_formulas_are_complete_and_have_no_file_paths(self):
        doc=self.bundle["doc"]
        first=dict(after="s1",tex="x=1",key="eq:x")
        second=dict(after="s1",tex="y=1.7",key="eq:y",aliases=["eq:gap"])
        doc["displays"]=[dict(first,file="private.tex"),dict(after="s1",tex="z"*1500),second]
        row=discussion.context(self.bundle,"s1")["passages"][0]
        self.assertEqual(row["equations"],[first,second])
        self.assertEqual(row["equations_omitted"],1)
        data=live.prompt(self.bundle,0)
        self.assertIn("eq:gap",data)
        self.assertNotIn("private.tex",data)

    def test_only_an_explicit_citation_selection_adds_matching_bibliography_entries(self):
        doc=self.bundle["doc"]
        records={str(i):dict(raw="[%d] Printed record %d."%(i,i)) for i in range(1,13)}
        doc["references"]=records
        doc["paragraphs"][0]["sentences"][0]["cites"]=list(records)[:11]
        body=dict(agent="codex",target="s1",question="Which record?",compare="",selection="[1–4]",history=[])
        def selected(marker):
            prompt,_=discussion.prompt(self.bundle,{**body,"selection":marker})
            return json.loads(prompt.split("\nINPUT\n")[1])
        for marker in ["","A question","[12]","[7–12]","[1–9999999]"]:
            self.assertNotIn("bibliography",selected(marker))
        data=selected("[1–4]")
        self.assertNotIn("cited_titles",data["passages"][0])
        self.assertEqual(data["bibliography"]["entries"],[dict(label=k,entry=records[k]["raw"]) for k in "1234"])
        many=selected("[1-11]")["bibliography"]
        self.assertEqual((many["count"],len(many["entries"])),(11,8))
        for k in records:
            records[k]["title"]="Publication number "+k+"."
        self.assertIn("cited_titles",selected("")["passages"][0])
        one=selected("[4]")
        self.assertEqual(one["bibliography"]["entries"],[dict(label="4",entry="Publication number 4.")])
        self.assertNotIn("cited_titles",json.dumps(one))
        self.assertNotIn("Publication number 1.",json.dumps(one))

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

    def test_late_selection_stays_quotable_without_sending_the_whole_sentence(self):
        text="A long introduction, "*149+"only with a moving camera"+" before the next trial,"*100
        self.bundle["doc"]["paragraphs"][0]["sentences"][0]["text"]=text
        quote="only with a moving camera"
        req=request(target="s1",selection=quote)
        prompt,passages=discussion.prompt(self.bundle,req)
        row=passages[0]
        self.assertTrue(row["partial"])
        self.assertEqual(len(row["text"]),1600)
        self.assertIn(quote,row["text"])
        self.assertIn(row["text"],text)
        self.assertEqual(json.loads(prompt.split("\nINPUT\n")[1])["target"]["text"],row["text"])
        reply=discussion.checked_answer(dict(answer="This condition matters.",links=[
            dict(sid="s1",quote=quote,relation="qualifies",why="Restricts the observations.")]),passages)
        self.assertEqual(reply["links"][0]["quote"],quote)
        self.assertEqual(discussion.passage(text,"Absent selection"),text[:1600])
        self.assertEqual(discussion.passage(text,text[-25:],len(text)-25),text[-1600:])
        end=dict(target="s1",selection=text[-25:],at=len(text)-25)
        self.assertEqual(discussion.prompt(self.bundle,request(**end))[1][0]["text"],text[-1600:])
        for bad in (-1,False,None,0,10**28,[]):
            with self.assertRaises(ValueError):
                discussion.prompt(self.bundle,request(**dict(end,at=bad)))
        self.assertEqual(self.bundle["targets"]["group:p5:1"]["ids"][0],"s12")

    def test_repeated_formula_refers_to_one_group(self):
        quote="$n=24$"
        text="Unshared sentence. "*150+"Group 𝑥 studied ("+quote+") or reread ("+quote+")."
        self.bundle["doc"]["paragraphs"][0]["sentences"][0]["text"]=text
        for position,offset in enumerate((text.index(quote),text.rindex(quote)),1):
            msg,_=discussion.prompt(self.bundle,request(target="s1",selection=quote,at=offset))
            data=json.loads(msg.split("\nINPUT\n")[1])
            match=data["target"]["occurrence"]
            self.assertEqual((match["index"],match["total"]),(position,2))
            self.assertTrue(match["before"].endswith("studied (" if position==1 else "reread ("))
            self.assertIn(match["before"]+quote+match["after"],data["passages"][0]["text"])
        self.assertNotIn("occurrence",discussion.context(self.bundle,"s1",marker=quote)["target"])

    def test_skill_context_disambiguates_a_repeated_phrase(self):
        cmd=[sys.executable,"-B",paper.__file__,"context",ROOT/"examples/demo/report.html",
             "--target","s9","--selection","group","--occurrence"]
        proc=subprocess.run([*cmd,"2"],capture_output=True,text=True,check=True)
        data=json.loads(proc.stdout)
        self.assertEqual(data["reader_excerpt"],"group")
        self.assertTrue(data["target"]["occurrence"]["before"].endswith("rereading "))
        self.assertNotEqual(subprocess.run([*cmd,"3"],capture_output=True).returncode,0)
        for key,word,end in (("s9","",""),("s9","group","s10"),("summary:p5","group","")):
            with self.assertRaises(ValueError):
                discussion.context(self.bundle,key,marker=word,through=end,occurrence=1)

    def test_portable_context_command(self):
        res=subprocess.run([sys.executable,"-B",paper.__file__,"context",ROOT/"examples/demo/source.json",
                            ROOT/"examples/demo/review.json","--target","step:causal:1:1","--compare","s6"],
                           text=True,capture_output=True,check=True)
        self.assertEqual(json.loads(res.stdout),discussion.context(self.bundle,"step:causal:1:1","s6"))
        saved=subprocess.run([sys.executable,"-B",paper.__file__,"context",ROOT/"examples/demo/report.html",
                              "--target","step:causal:1:1","--compare","s6"],text=True,capture_output=True,check=True)
        self.assertEqual(saved.stdout,res.stdout)

    def test_saved_checks_are_distinct_from_quoted_manuscript(self):
        data=discussion.context(self.bundle,"claim:causal","s9")
        self.assertEqual(data["reviewer"]["verdict"],"open")
        self.assertIn("prior knowledge",data["reviewer"]["why"].lower())
        self.assertNotIn("claim",data["target"])
        self.assertIn("1.7",data["reviewer"]["checks"][1]["why"])
        self.assertFalse(any("verdict" in p for p in data["passages"]))
        sample=paper.saved_report(ROOT/"examples/moca4d/report.html")
        for key in ("claim:gain","term:gain:1","node:ratio","figure:5","figure:5:s7","s7","check:1"):
            ctx=discussion.context(sample,key)
            for mean in ("8.179","5.059","1.640","1.004"):
                self.assertIn(mean,json.dumps(ctx["reviewer"]))
            self.assertLessEqual(len(ctx["reviewer"]["checks"]),2)
        self.assertIn("6.381",discussion.context(sample,"node:paired")["reviewer"]["expression"])

    def test_demo_reply_points_to_exact_text(self):
        src=discussion.context(self.bundle,"s12","s6")
        self.assertEqual(discussion.checked_answer(example("reply"),src["passages"]),example("reply"))

    def test_cached_reader_reflects_new_model_on_reopen(self):
        with patch("live.cli_account",return_value="connected"),patch("live.codex_models.selected",return_value="first") as opt:
            session=live.Session(self.bundle,"codex","mock",paper.viewer,check_sign_in=True)
            before=session.page
            self.assertIn(b'"model":"first"',before.replace(b" ",b""))
            opt.return_value="second"
            self.assertIn(b'"model":"second"',session.page.replace(b" ",b""))
            self.assertIs(session.page,session.page)
            opt.side_effect=ValueError()
            self.assertNotIn(b'"model":"second"',session.page.replace(b" ",b""))

    def test_model_list_refreshes_across_settings_and_long_conversations(self):
        with patch("live.cli_account",return_value="connected"),patch("live.codex_models.selected",return_value="one") as selected, \
             patch("live.codex_models.catalog",return_value={"one":"First model"}) as catalog:
            session=live.Session(self.bundle,"codex","mock",paper.viewer,check_sign_in=True)
            self.assertEqual(session.model_options()["models"],{"one":"First model"})
            self.assertEqual(session.model_for("codex","one"),"one")
            catalog.assert_called_once()
            selected.return_value="two"
            catalog.return_value={"two":"Second model"}
            self.assertEqual(session.model_options(),dict(models={"two":"Second model"},model="two"))
            self.assertEqual(session.model_for("codex",None),"two")
            self.assertEqual(catalog.call_count,2)
            session.models_until=0
            catalog.return_value={"three":"Third model"}
            with self.assertRaisesRegex(ValueError,"unavailable"):
                session.model_for("codex","two")
            self.assertEqual(session.model_for("codex","three"),"three")
            self.assertEqual(catalog.call_count,3)

    def test_sign_in_hint_prevents_sending_before_login(self):
        with patch("live.cli_account",side_effect=["connected","signedOut","signedOut","connected"]),patch("live.invoke",return_value=reply()) as run:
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

    def test_intel_cli_warning_keeps_the_reader_available_until_the_cli_updates(self):
        with patch("live.cli_account",return_value="intelOnly") as status,patch("live.invoke",return_value=reply()) as run:
            session=live.Session(self.bundle,"codex","mock",paper.viewer,check_sign_in=True)
            self.assertIn(b'"intelOnly":["codex"]',session.page.replace(b" ",b""))
            for plan in (True,False):
                with self.assertRaisesRegex(live.CheckAccount,"intelOnly"):
                    session.discuss(request(),plan=plan)
                with self.assertRaisesRegex(live.CheckAccount,"intelOnly"):
                    session.analyze("p1",plan=plan)
                self.assertFalse(session.lock.locked())
            run.assert_not_called()
            status.return_value="connected"
            self.assertEqual(session.discuss(request(),plan=True),reply())
            run.assert_called_once()

    def test_plan_checked_again_before_sharing_a_passage(self):
        with patch("live.cli_account",return_value="connected") as status,patch("live.invoke",return_value=reply()) as run:
            session=live.Session(self.bundle,"codex","mock",paper.viewer,check_sign_in=True)
            for state in ("other","unknown"):
                status.return_value=state
                with self.assertRaises(live.CheckAccount):
                    session.discuss(request(),plan=True)
                with self.assertRaises(live.CheckAccount):
                    session.analyze("p1",plan=True)
                self.assertFalse(session.lock.locked())
            run.assert_not_called()
            self.assertIn(b'"unverified":["codex"]',session.page.replace(b" ",b""))
            self.assertEqual(session.discuss(request()),reply())  # Explicit CLI route
            status.return_value="connected"
            self.assertEqual(session.discuss(request(),plan=True),reply())
            self.assertEqual(run.call_count,2)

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

    def test_continuous_selection_is_separate_from_comparison(self):
        fields=dict(target="s11",selection="Across three sentences",through="s13",compare="s6")
        msg,passages=discussion.prompt(self.bundle,request(**fields))
        target=json.loads(msg.split("INPUT\n",1)[1])["target"]
        self.assertEqual((target["primary"],target["through"],target["compare"]),("s11","s13","s6"))
        self.assertEqual([p["sid"] for p in passages[:4]],["s11","s12","s13","s6"])
        fields.update(target="s1",through="s13",compare="s14")
        _,rows=discussion.prompt(self.bundle,request(**fields))
        self.assertEqual(len(rows),10)
        self.assertEqual([r["sid"] for r in rows[-2:]],["s13","s14"])
        for changes in (dict(through="s99"),dict(through="s1"),dict(target="s14"),
                        dict(through=["s2"]),dict(selection=""),dict(through="")):
            with self.assertRaises(ValueError):
                discussion.prompt(self.bundle,request(**{**fields,**changes}))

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
        def call(body,path="/discuss",**kwargs):
            c=http.client.HTTPConnection(loc.hostname,loc.port,timeout=4)
            headers={"Origin":"http://"+loc.netloc,"Content-Type":"application/json",
                     "X-Paper-Token":self.session.token,**kwargs}
            try:
                c.request("POST",path,json.dumps(body),headers)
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
                self.assertEqual(call(request(),"/discuss/preview",**h)[0],403)
            with patch.object(self.session,"model_for",side_effect=AssertionError("Preview looked up an account")):
                status,preview=call(request(),"/discuss/preview")
            self.assertEqual(status,200)
            self.assertEqual(preview,{"prompt":discussion.prompt(self.bundle,request())[0]})
            for data in ([],request(unknown="bad"),request(agent="other"),request(target="s000")):
                self.assertEqual(call(data)[0],400)
            self.session.models={"test-one":"Model one"}
            for model in ("not-listed","--other"):
                self.assertEqual(call(request(),**{"X-Paper-Model":model})[0],422)
            self.assertEqual(call(request(agent="claude"),**{"X-Paper-Model":"test-one"})[0],422)
            with self.session.lock:
                self.assertEqual(call(request())[0],409)
            with patch.object(self.session,"check_sign_in",True),patch("live.cli_account",return_value="other"):
                self.assertEqual(call(request(),**{"X-Paper-Account":"plan","X-Paper-Model":""})[0],402)
            invoked.assert_not_called()
            self.assertEqual(call(request()),(200,reply()))
            self.assertEqual(preview["prompt"],invoked.call_args.args[2])
            self.assertEqual(call(request(),**{"X-Paper-Model":"test-one"}),(200,dict(reply(),model="test-one")))
            self.assertEqual(invoked.call_args.kwargs["model"],"test-one")
        with patch("live.invoke",side_effect=subprocess.TimeoutExpired("mock",1)):
            self.assertEqual(call(request())[0],504)
        self.assertFalse(self.session.lock.locked())


if __name__=="__main__":
    unittest.main()
