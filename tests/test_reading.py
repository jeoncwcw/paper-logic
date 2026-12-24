"""Proof paths, paragraph links, portable rendering and optional local inference."""
import base64
import http.client
import json
import re
import struct
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/paper-logic"
sys.path.insert(0, str(SKILL / "scripts"))
import live
import paper
from review import validate
from tex_source import Project, Reader


def example(name="review"):
    return json.loads((ROOT / "examples/demo" / (name+".json")).read_text(encoding="utf-8"))


class ReviewTest(unittest.TestCase):
    def setUp(self):
        self.doc, self.r = example("source"), example()

    def test_paragraph_roles_are_local(self):
        for change in ({"main":["s3"]}, {"main":["s2","s1"]}, {"flags":["s3"]},
                       {"topics":["unknown"]}, {"coherence":"clear"}, {"purpose":" "},
                       {"bridges":[]}, {"bridgeLabels":[]}, {"bridgeLabels":[""]},
                       {"sentenceMap":[]}, {"sentenceMap":[{"role":"A","label":"x"}]*3},
                       {"sentenceMap":[{"role":" ","label":"x"}]*2}, {"sentenceMap":[None]*2},
                       {"sentenceMap":[{"role":"Test","label":"x"*81}]*2},
                       {"bridgeLabels":["Too long"*10]}, {"coherence":"gap","flags":[]}, {"main":[]}):
            with self.subTest(change=change):
                review = example()
                review["flow"][0].update(change)
                with self.assertRaises(ValueError):
                    validate(self.doc, review)

    def test_older_reviews_can_omit_sentence_and_transition_labels(self):
        for flow in self.r["flow"]:
            flow.pop("bridgeLabels",None)
            flow.pop("sentenceMap",None)
        validate(self.doc,self.r)
        self.assertIn(self.r["flow"][0]["bridges"][0],paper.markdown(self.doc,self.r,None))

    def test_each_sentence_is_linked_to_the_paragraph_point(self):
        bundle = paper.bundle_data(self.doc, self.r)
        report = paper.markdown(self.doc, self.r, None)
        for paragraph, flow in zip(self.doc["paragraphs"], self.r["flow"]):
            self.assertEqual(len(paragraph["sentences"]), len(flow["sentenceMap"]))
            for sentence, entry in zip(paragraph["sentences"], flow["sentenceMap"]):
                target = bundle["targets"]["move:"+sentence["id"]]
                self.assertIn(entry["label"], report)
                self.assertEqual(target["kind"], entry["role"])
                self.assertIn(flow["tldr"], target["text"])
                self.assertEqual(target["ids"][0], sentence["id"])
                self.assertTrue(set(flow["main"]) <= set(target["ids"]))

    def test_no_invented_topic_in_context(self):
        f = self.r["flow"][0]
        f.update(main=[], flags=[], topics=[], coherence="context")
        validate(self.doc, self.r)
        f.update(main=["s2"])
        with self.assertRaisesRegex(ValueError,"context"):
            validate(self.doc, self.r)

    def test_path_must_be_coherent(self):
        for path in ([], [["test","observed"]], [["means","diff"]],
                     [["diff","observed"],["diff","observed"]]):
            with self.subTest(path=path):
                r = example()
                r["claims"][0]["links"] = path
                with self.assertRaises(ValueError):
                    validate(self.doc,r)

    def test_inference_requires_premise(self):
        self.r["edges"] = [e for e in self.r["edges"] if e["to"] != "diff"]
        with self.assertRaisesRegex(ValueError,"premise"):
            validate(self.doc,self.r)

    def test_calculation_preserves_math_and_escapes_prose(self):
        diff = next(n for n in self.r["nodes"] if n["id"] == "diff")
        diff["note"] = r"Subtract $\bar{x}_B$ from $\bar{x}_A$ on a [common] scale."
        validate(self.doc, self.r)
        md = paper.markdown(self.doc, self.r, None)
        self.assertIn("Subtract $\x60\\bar{x}_B\x60$ from $\x60\\bar{x}_A\x60$ on a \\[common\\] scale.", md)
        self.assertIn("\x60\x60\x60math\n8.1 - 6.4 = 1.7\n\x60\x60\x60", md)
        for invalid in ("", 3, "x"*2049):
            with self.subTest(invalid=type(invalid)):
                diff["expression"] = invalid
                with self.assertRaises(ValueError):
                    validate(self.doc, self.r)

    def test_circular_proof(self):
        self.r["edges"].append({"from":"observed","to":"diff","kind":"implies","why":"Cycle"})
        with self.assertRaisesRegex(ValueError,"circular support"):
            validate(self.doc,self.r)

    def test_measurements_cannot_bootstrap_themselves(self):
        self.r["edges"].append({"from":"observed","to":"means","kind":"supports","why":"Circular."})
        with self.assertRaisesRegex(ValueError,"circular support"):
            validate(self.doc,self.r)

    def test_necessary_condition_alone_cannot_establish_a_result(self):
        next(e for e in self.r["edges"] if e["to"]=="diff")["kind"]="requires"
        with self.assertRaisesRegex(ValueError,"grounded premise"):
            validate(self.doc,self.r)
        validate(self.doc,self.r,archived=True)
        self.assertEqual(self.r["claims"][0]["verdict"],"open")

    def test_uncited_attribution_is_not_a_grounded_source(self):
        next(n for n in self.r["nodes"] if n["id"]=="means")["basis"]="citation"
        with self.assertRaisesRegex(ValueError,"grounded premise"):
            validate(self.doc,self.r)

    def test_hidden_support_does_not_certify_later_claims_on_reopen(self):
        # A saved reader shows a branch with no proof but the full graph
        # carries an alternative. A second load must give the same answer.
        for e in self.r["edges"]:
            if e["to"]=="observed":
                e["kind"]="describes"
            if e["to"]=="causal" and e["from"] in ("observed","same"):
                e["status"]="supported"
        self.r["edges"].append({"from":"means","to":"observed","kind":"supports","why":"Alternate proof."})
        a,b=self.r["claims"][:2]
        b["verdict"]="supported"
        for _ in range(2):
            validate(self.doc,self.r,archived=True)
            self.assertEqual((a["verdict"],b["verdict"]),("open","open"))
            self.assertIn("unverified",self.r["overview"]["takeaway"])

    def test_independent_complete_evidence_survives_one_broken_branch(self):
        self.r["edges"].extend([
            {"from":"unavailable","to":"diff","kind":"requires","status":"open","why":"An input is missing."},
            {"from":"means","to":"observed","kind":"supports","why":"The raw scores establish the order."}])
        self.r["claims"][0]["links"]=[["diff","observed"],["means","observed"],["test","means"]]
        validate(self.doc,self.r)

    def test_an_example_or_assumption_does_not_establish_a_claim(self):
        next(e for e in self.r["edges"] if e["from"]=="sign")["kind"]="supports"
        for kind in ("assumption", "example", "limit"):
            with self.subTest(kind=kind):
                next(n for n in self.r["nodes"] if n["id"]=="sign")["basis"] = kind
                self.r["claims"][0]["links"] = [["sign","observed"]]
                with self.assertRaisesRegex(ValueError,"supporting branch"):
                    validate(self.doc,self.r)

    def test_missing_premise_stays_open(self):
        next(e for e in self.r["edges"] if e["from"]=="unavailable")["status"]="supported"
        with self.assertRaisesRegex(ValueError,"marked open"):
            validate(self.doc,self.r)

    def test_observation_alone_does_not_resolve_a_required_premise(self):
        # Even if the positive link is overstated and the condition is omitted
        # from the visible tree, a recorded open requirement still matters.
        cause = next(c for c in self.r["claims"] if c["id"] == "causal")
        cause.update(verdict="supported", links=[["observed", "causal"]])
        next(e for e in self.r["edges"] if e["from"]=="observed"
             and e["to"]=="causal")["status"] = "supported"
        with self.assertRaisesRegex(ValueError, "unresolved requirement.*same"):
            validate(self.doc, self.r)

    def test_unresolved_input_propagates_through_a_calculation(self):
        self.r["claims"][0]["links"] = [["diff", "observed"], ["means", "diff"], ["test", "means"]]
        dependency = {"from":"unavailable", "to":"diff", "kind":"requires",
                      "status":"open", "why":"A required input is missing."}
        self.r["edges"].append(dependency)
        with self.assertRaisesRegex(ValueError, "supporting branch"):
            validate(self.doc, self.r)
        # A boundary on interpretation does not invalidate the arithmetic.
        dependency.update(kind="limits", why="The test does not measure transfer.")
        validate(self.doc, self.r)

    def test_an_open_claim_cannot_be_the_only_ground_for_a_later_claim(self):
        observed = self.r["claims"][0]
        observed.update(verdict="open")
        cause = next(c for c in self.r["claims"] if c["id"] == "causal")
        cause["verdict"] = "supported"
        for e in self.r["edges"]:
            if e["to"] == "causal" and e["from"] in ("same", "observed"):
                e["status"] = "supported"
        with self.assertRaisesRegex(ValueError, "supporting branch"):
            validate(self.doc, self.r)

    def test_older_reviews_remain_readable(self):
        for key in ("version","claims","mapTitle","overview","contributions"):
            self.r.pop(key,None)
        for n in self.r["nodes"]:
            for k in ("basis","locator"):
                n.pop(k,None)
        for f in self.r["flow"]:
            for k in ("flags","main","purpose","topics","coherence","bridges","bridgeLabels","sentenceMap"):
                f.pop(k,None)
        self.assertEqual(validate(self.doc,self.r),(6,6))
        self.assertIn("connect-src 'none'",paper.viewer(paper.bundle_data(self.doc,self.r)))
        self.assertIn("flowchart LR",paper.markdown(self.doc,self.r,None))

    def test_equation_is_linked_without_creating_a_sentence(self):
        with tempfile.TemporaryDirectory() as work:
            p = Path(work)/"main.tex"
            p.write_text(r"""\begin{document}
The definition follows.
\begin{equation}\label{eq:x}
x = y.
\end{equation}
The definition applies.
\end{document}""",encoding="utf-8")
            doc = Reader(Project(p)).extract()
            self.assertEqual(len(doc["displays"]),1)
            self.assertEqual(doc["displays"][0]["after"],"s1")
            self.assertEqual(doc["displays"][0]["key"],"eq:x")
            self.assertEqual(doc["displays"][0]["tex"],"x = y.")
            self.assertEqual(sum(len(p["sentences"]) for p in doc["paragraphs"]),2)

    def test_offline_viewer_has_no_session(self):
        page = paper.viewer(paper.bundle_data(self.doc,self.r))
        self.assertIn("connect-src 'none'",page)
        self.assertNotIn("connect-src 'self'",page)
        self.assertNotIn("https://cdn.",page)
        md = paper.markdown(self.doc,self.r,None)
        self.assertIn("## Main claims and evidence",md)
        self.assertIn("**Key sentence 2**",md)
        self.assertIn("**Check**",md)

    def test_contract_example_is_executable(self):
        contract = (SKILL / "references" / "contract.md").read_text(encoding="utf-8")
        example_json = contract.split("```json\n",1)[1].split("\n```",1)[0]
        r = json.loads(example_json)
        with tempfile.TemporaryDirectory() as work:
            p = Path(work)/"main.tex"
            p.write_text("The two groups averaged 8.1 and 6.4 points. "
                         "The practice method therefore caused better retention.",encoding="utf-8")
            doc = Reader(Project(p)).extract()
            r["source_id"] = doc["source_id"]
            self.assertEqual(validate(doc, r),(1,1))
            self.assertIn("Retention",paper.viewer(paper.bundle_data(doc,r)))

    def test_english_interface_and_review(self):
        html = paper.viewer(paper.bundle_data(self.doc,self.r,example("crossref")))
        self.assertIn('<html lang="en">',html)
        self.assertIn('Argument map',html)
        self.assertIn('Paragraph flow',html)
        self.assertIn('Connections in the paper',html)
        self.assertNotIn('ph-art-',html)
        self.assertNotRegex(json.dumps(self.r,ensure_ascii=False),r"[가-힣]")
        self.assertNotRegex(paper.markdown(self.doc,self.r,example("crossref")),r"[가-힣]")


class ReaderGuideTest(unittest.TestCase):
    def setUp(self):
        self.doc, self.r = example("source"), example()

    def test_guide_and_readings_are_exported(self):
        self.assertEqual(self.r["version"],3)
        self.assertEqual(validate(self.doc,self.r),(6,6))
        text = paper.markdown(self.doc,self.r,None)
        self.assertIn(self.r["overview"]["question"],text)
        self.assertIn("## Contributions",text)
        for item in self.r["contributions"] + self.r["claims"]:
            self.assertIn(item["meaning"],text)
            for term in item["terms"]:
                self.assertIn(term["question"],text)
                self.assertIn(term["answer"],text)
                for step in term["steps"]:
                    self.assertIn(step["why"],text)
        page = paper.viewer(paper.bundle_data(self.doc,self.r))
        self.assertIn("function paperSpace(",page)
        self.assertIn("Trace in 3D",page)
        self.assertIn("Read explanation",page)

    def test_thesis_is_one_claim_and_findings_are_distinct(self):
        for values in ({"thesis":"comparison"}, {"thesis":"not_a_claim"},
                       {"question":" "}, {"findings":["causal"]}, {"findings":["use","use"]},
                       {"findings":["comparison"]}, {"illustration":{"kind":"camera-object"}}):
            with self.subTest(values=values):
                r = example()
                r["overview"].update(values)
                with self.assertRaises(ValueError):
                    validate(self.doc, r)

    def test_every_contribution_is_read_without_a_verdict(self):
        for values in ({"verdict":"supported"}, {"origin":"invented"}, {"id":"causal"},
                       {"related":["comparison"]}, {"related":["unknown"]}, {"terms":[]},
                       {"meaning":""}, {"links":[]}):
            with self.subTest(values=values):
                r = example()
                r["contributions"][0].update(values)
                with self.assertRaises(ValueError):
                    validate(self.doc,r)
        self.r["contributions"] = []
        with self.assertRaisesRegex(ValueError, "every contribution"):
            validate(self.doc, self.r)

    def test_phrase_must_be_a_unique_disjoint_span(self):
        item = self.r["claims"][0]
        item["terms"].append(dict(item["terms"][0]))
        with self.assertRaisesRegex(ValueError, "overlapping"):
            validate(self.doc, self.r)
        item["terms"].pop()
        for phrase in ("absent","e","Retrieval group"):
            with self.subTest(phrase=phrase):
                item["terms"][0]["phrase"] = phrase
                with self.assertRaisesRegex(ValueError, "occur once"):
                    validate(self.doc,self.r)

    def test_step_must_appear_on_the_selected_path(self):
        for fields in ({"node":"sample","sid":"s6"}, {"node":"test","sid":"s9"},
                       {"node":"absent"}, {"why":" "}, {"mapLabel":2}):
            with self.subTest(fields=fields):
                r = example()
                r["claims"][0]["terms"][0]["steps"][0].update(fields)
                with self.assertRaises(ValueError):
                    validate(self.doc,r)

    def test_a_description_is_not_evidence_of_effect(self):
        item = self.r["claims"][0]
        item["links"]=[["comparison","observed"]]
        self.r["edges"].append({"from":"comparison","to":"observed","kind":"supports",
                                "why":"A method was proposed."})
        with self.assertRaisesRegex(ValueError,"supporting branch"):
            validate(self.doc,self.r)
        for kind in ("describes","explains","illustrates","implements","evaluates"):
            with self.subTest(kind=kind):
                self.r["edges"][-1].update({"from":"means","kind":kind})
                item["links"]=[["means","observed"]]
                with self.assertRaisesRegex(ValueError,"supporting branch"):
                    validate(self.doc,self.r)

    def test_offline_artwork_and_controls_are_embedded_with_licenses(self):
        page = paper.viewer(paper.bundle_data(self.doc,self.r))
        self.assertIn("font-src data:",page)
        self.assertIn("Copyright (c) 2020-2021 Phosphor Icons",page)
        self.assertIn("Copyright (c) 2020 Microsoft Corporation",page)
        fonts = re.findall(r"data:font/woff2;base64,([a-zA-Z0-9+/=]+)",page)
        self.assertEqual(len(set(fonts)), 3)
        self.assertIn('font-family:"Geist"',page)
        self.assertIn("Copyright 2024 The Geist Project Authors",page)
        self.assertEqual(page.count("This Font Software is licensed under the SIL Open Font License"), 1)
        for font in fonts:
            self.assertEqual(base64.b64decode(font,validate=True)[:4],b"wOF2")
        logo = re.search(r"\.brand-art\{[^}]*data:image/png;base64,([a-zA-Z0-9+/=]+)",page)
        self.assertIsNotNone(logo)
        png = base64.b64decode(logo.group(1),validate=True)
        self.assertEqual(png[:8],b"\x89PNG\r\n\x1a\n")
        self.assertEqual(struct.unpack(">II",png[16:24]), (96,96))
        skeleton = (SKILL / "assets/viewer.html").read_text(encoding="utf-8")
        self.assertIn('class="brand-art" aria-hidden="true"',skeleton)
        self.assertNotIn("<symbol",skeleton)
        self.assertNotIn("<use ",skeleton)
        # The 2D branch connectors remain data paths, separate from UI icons.
        self.assertEqual(skeleton.count("<svg"),1)
        self.assertIn('id="wires"',skeleton)
        css = (SKILL / "assets/icons.css").read_text(encoding="utf-8")
        for icon in re.findall(r'class="ph ph-([a-z-]+)',skeleton):
            self.assertIn(".ph-"+icon+"::before",css)

    def test_start_in_3d_is_an_offline_view_preference(self):
        sample = ROOT / "examples/demo"
        with tempfile.TemporaryDirectory() as work:
            out = Path(work)
            command = [sys.executable, "-B", str(SKILL / "scripts/paper.py"), "render",
                       str(sample / "source.json"), str(sample / "review.json"), "-o", work]
            def read_bundle(*options):
                subprocess.run([*command,*options], check=True, stdout=subprocess.PIPE)
                page = (out / "report.html").read_text(encoding="utf-8")
                self.assertIn("connect-src 'none'", page)
                return json.loads(re.search(r'id="bundle">(.+?)</script>', page).group(1))
            regular = read_bundle()
            self.assertNotIn("initialView", regular)
            spatial = read_bundle("--start-in-3d")
            self.assertEqual(spatial.pop("initialView"), "galaxy")
            self.assertEqual(regular, spatial)
            self.assertEqual(spatial["review"], self.r)

    def test_galaxy_navigation_stays_local(self):
        page = paper.viewer(paper.bundle_data(self.doc,self.r))
        self.assertIn("prefers-reduced-motion",page)
        for control in ("Explore", "Auto rotate", "Reset view", "All questions", "Full map", "Read explanation"):
            self.assertIn(control,page)
        space = (SKILL / "assets/spatial.js").read_text(encoding="utf-8")
        self.assertNotIn("fetch(",space)
        self.assertNotIn("https://",space)
        self.assertIn("cancelAnimationFrame",space)
        self.assertIn("monitor.disconnect()",space)

    def test_saved_scene_links_only_resolve_against_the_review(self):
        js = (SKILL / "assets/viewer.js").read_text(encoding="utf-8")
        routes = js.split("function sceneFromLink()",1)[1].split("window.addEventListener",1)[0]
        self.assertIn("claimIndex.get(id)",routes)
        self.assertIn("termName(item,j)===part",routes)
        term_name = js.split("function termName(",1)[1].split("\n}",1)[0]
        self.assertIn("slug(item.terms[i].phrase)",term_name)
        self.assertIn("slug(t.phrase)===name",term_name)
        self.assertIn("'_q'+(i+1)",term_name)
        self.assertIn("t.steps.findIndex",routes)
        for call in ("fetch(", "innerHTML", "openPara(", "ensureReading("):
            self.assertNotIn(call,routes)
        cause = next(c for c in self.r["claims"] if c["id"]=="causal")
        term = next(t for t in cause["terms"] if t["phrase"]=="caused")
        self.assertIn("s13",{s["sid"] for s in term["steps"]})

    def test_version_two_needs_no_guided_readings(self):
        r = self.r
        r["version"] = 2
        r.pop("overview")
        r.pop("contributions")
        for c in r["claims"]:
            for name in ("origin","meaning","terms"):
                c.pop(name)
        r["nodes"] = [v for v in r["nodes"] if v["id"]!="comparison"]
        r["edges"] = [e for e in r["edges"] if "comparison" not in (e["to"],e["from"])]
        for f in r["flow"]:
            f["topics"] = [x for x in f["topics"] if x!="comparison"]
        self.assertEqual(validate(self.doc,r),(6,6))
        self.assertIn("## Main claims and evidence",paper.markdown(self.doc,r,None))
        self.assertIn("connect-src 'none'",paper.viewer(paper.bundle_data(self.doc,r)))


class LocalReviewTest(unittest.TestCase):
    def setUp(self):
        doc, review = example("source"), example()
        self.bundle = paper.bundle_data(doc,review)
        self.reply = {k:v for k,v in review["flow"][0].items() if k in live.FIELDS}
        self.session = live.Session(self.bundle,"codex","/mock/codex",paper.viewer)

    def test_only_requested_text_and_bounded_neighbors(self):
        msg = live.prompt(self.bundle,0)
        data = json.loads(msg.split("\nINPUT\n",1)[1])
        self.assertEqual([s["id"] for s in data["target"]],["s1","s2"])
        self.assertEqual(data["previous_end"],"")
        self.assertTrue(data["next_start"])
        self.assertNotIn(self.bundle["doc"]["paragraphs"][-1]["sentences"][-1]["text"],msg)
        self.assertNotIn("main.tex",msg)
        self.assertNotIn("source_id",msg)
        self.assertNotIn("file",data)
        self.assertEqual([c["id"] for c in data["contributions"]],["comparison"])
        self.assertIn("causal", {c["id"] for c in data["claims"]})
        self.assertEqual(set(data["contributions"][0]), {"id","statement"})
        self.assertIn("comparison", self.session.claims)

    def test_cli_arguments_and_cache(self):
        for name in ("codex","claude"):
            with self.subTest(agent=name), patch("live.subprocess.run") as run:
                run.return_value.stdout = json.dumps(self.reply)
                session = live.Session(self.bundle,name,"/mock/"+name,paper.viewer)
                self.assertEqual(session.analyze("p1")["id"],"p1")
                self.assertEqual(session.analyze("p1")["main"],["s2"])
                run.assert_called_once()
                args, kw = run.call_args
                self.assertNotIn("shell",kw)
                self.assertTrue(kw["check"])
                self.assertIn("INPUT",kw["input"])
                self.assertNotIn(kw["input"],args[0])
                self.assertFalse(Path(kw["cwd"]).exists())
                if name=="codex":
                    self.assertIn("read-only",args[0])
                    self.assertIn("--output-schema",args[0])
                    self.assertIn("--ephemeral",args[0])
                else:
                    self.assertEqual(args[0][args[0].index("--tools")+1],"")
                    self.assertIn("--no-session-persistence",args[0])

    def test_explicit_model_cache_and_anchors(self):
        with patch("live.subprocess.run") as run:
            run.return_value.stdout=json.dumps(self.reply)
            for model in ("one","two","one"):
                result=self.session.analyze("p1",model)
                self.assertIn(f"live:{model}:summary:p1",result["targets"])
            self.assertEqual(run.call_count,2)
            for (args,_),name in zip(run.call_args_list,("one","two")):
                self.assertEqual(args[0][-3:],["--model",name,"-"])
            for agent,model in (("codex","--help"),("claude","one")):
                with self.assertRaises(ValueError):
                    live.invoke(agent,"/mock","test",model=model)
            self.assertEqual(run.call_count,2)

    def test_malformed_replies_do_not_overwrite(self):
        for change in ({"main":["s99"]},{"page":"99"},{"point":None},{"bridges":[]},{"flags":[]},
                       {"topics":["unseen"]},{"note":""},{"moves":[]},{"sentenceMap":[{}]},{"bridgeLabels":["x","y"]},{"extra":"bad"}):
            with self.subTest(change=change),patch("live.invoke",return_value={**self.reply,**change}):
                with self.assertRaises(ValueError):
                    self.session.analyze("p1")
                self.assertNotIn("p1",self.session.cache)
                self.assertEqual(self.bundle["review"],example())

    def test_cli_failure_releases_lock(self):
        with patch("live.invoke",side_effect=subprocess.TimeoutExpired("mock",1)):
            with self.assertRaises(subprocess.TimeoutExpired):
                self.session.analyze("p1")
        self.assertFalse(self.session.lock.locked())
        self.assertEqual(self.session.cache,{})

    def test_server_is_scoped_to_its_local_session(self):
        httpd, url = live.make_server(self.session)
        self.addCleanup(httpd.server_close)
        thread = threading.Thread(target=httpd.serve_forever,kwargs={"poll_interval":0.015},daemon=True)
        thread.start()
        self.addCleanup(httpd.shutdown)
        loc = urlsplit(url)
        self.assertEqual(loc.hostname,"127.0.0.1")
        def request(method,path,body=None,**extra):
            c = http.client.HTTPConnection(loc.hostname,loc.port,timeout=4)
            h = {"Origin":"http://"+loc.netloc, "X-Paper-Token":self.session.token,
                 "Content-Type":"application/json", **extra}
            try:
                c.request(method,path,body,headers=h)
                res=c.getresponse()
                return res.status,res.read()
            finally:
                c.close()
        with patch("live.invoke",return_value=self.reply.copy()) as invoked:
            self.assertEqual(request("GET","/")[0],404)
            self.assertEqual(request("GET",loc.path,Host="example.com")[0],404)
            code,html = request("GET",loc.path)
            self.assertEqual(code,200)
            self.assertIn(b"connect-src 'self'",html)
            self.assertIn(self.session.token.encode(),html)
            pid=json.dumps({"pid":"p1"})
            for headers in ({"Origin":"null"},{"Host":"example.com"},{"X-Paper-Token":"wrong"}):
                self.assertEqual(request("POST","/paragraph",pid,**headers)[0],403)
            for body in ("", "abc", "[]", pid*30, '{"pid":"p99"}','{"pid":"p1","cmd":"x"}'):
                self.assertEqual(request("POST","/paragraph",body)[0],400)
            with self.session.lock:
                self.assertEqual(request("POST","/paragraph",pid)[0],409)
            invoked.assert_not_called()
            for i in range(2):
                status,body=request("POST","/paragraph",pid)
                self.assertEqual(status,200)
                self.assertEqual(json.loads(body)["id"],"p1")
            invoked.assert_called_once()


if __name__ == "__main__":
    unittest.main()
