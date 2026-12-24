"""Local response fixtures include one deliberately misplaced reference."""
import copy
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_generate import ROOT, engine, generate, library, live, paper, reply

DEFAULTS=dict(library.ANALYSIS_DEFAULTS,issues=False)


def sample():
    doc=library.read(ROOT/"examples/demo/source.json")
    doc["title"]="Citation check (practice paper)"
    doc["source_id"]=engine.source_id(doc)
    draft=reply(generate.inputs(doc["paragraphs"],doc["references"]))
    draft["title"]="Citation check"
    draft["summary"]="This practice paper contains one deliberately misplaced citation in its analysis. Select Evidence to compare the sentences."
    draft["question"]="Did the students who chose retrieval practice score higher after a week?"
    draft["takeaway"]="The retrieval group scored 1.7 points higher. The students chose how to study, so the difference alone does not show that retrieval caused the gain."
    draft["ideas"][0].update(meaning="After a week, students who chose retrieval averaged 8.1 out of 10. Students who reread averaged 6.4.",
                            why="The scores describe these two groups in one course. Starting knowledge might differ between the groups.")
    draft["ideas"][0].pop("terms")
    draft.pop("issues")
    for step,title,why in zip(draft["path"],["Students chose how to study","The two groups averaged 8.1 and 6.4","The observed gap is 1.7 points"],
                              ["Each student chose a method. This leaves room for differences in prior knowledge.",
                               "Both groups took the same ten-question recall test one week later.",
                               "Subtracting the two means gives a descriptive difference, not a causal estimate."]):
        step.update(text=title,why=why)
    draft["checks"]=[dict(claim="The recall scores differ by 1.7 points.",status="supported",
                          why="Subtracting 6.4 from 8.1 gives 1.7 on a ten-point scale.",at=["s10","s9"],cites=[])]
    flow=library.read(ROOT/"examples/demo/review.json")["flow"]
    paras=draft.pop("paragraphs")
    for row,reading in zip(paras,flow):
        row.update({k:reading.get(k,"") for k in ("purpose","tldr","rest","coherence","note")})
        row.update(label=reading["point"],why=reading["purpose"])
        for i,line in enumerate(row["lines"]):
            line.update(reading["sentenceMap"][i],main=line["id"] in reading["main"],flag=line["id"] in reading["flags"],move=reading["moves"][i])
            line.pop("bridge")
            line.pop("bridgeLabel")
    # Only the first sentence cites this reference. Preserve the question at
    # sentence two, and point back to the real source without moving its anchor.
    paras[1].update(basis="citation",cites=["karpicke2011"],label="Does the recall question cite the prior comparison?")
    paras[1]["lines"][2]["main"]=False
    return doc,draft,paras


def response(draft,rows,requests):
    by_id={x["id"]:x for x in rows}
    def invoke(agent,exe,prompt,schema,**kwargs):
        value=json.loads(prompt.split("\nINPUT\n")[-1])
        assert "issue" not in value, value.get("issue")
        if "ideas" in schema["properties"]:
            requests.append("map")
            return copy.deepcopy(draft)
        ids=[x["id"] for x in value["paragraphs"]]
        requests.append(ids)
        return dict(paragraphs=copy.deepcopy([by_id[i] for i in ids]))
    return invoke


class PreviewTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        stable=os.environ.get("PL_STABLE_CHECK")=="1"
        env=patch.dict(os.environ,HOME=str(self.root),USERPROFILE=str(self.root))
        env.start()
        self.addCleanup(env.stop)
        for key in ("PAPER_LOGIC_HOME","PAPER_LOGIC_PREVIEW","PAPER_LOGIC_TRIAL"):
            os.environ.pop(key,None)
        if not stable:
            os.environ["PAPER_LOGIC_PREVIEW"]="1"
        folder=self.root/"reading room"
        self.assertTrue(library.settings().is_relative_to(self.root))
        library.configure(folder)
        self.assertEqual(library.location(),folder)
        self.doc,self.draft,self.rows=sample()

    def test_open_checked_stages_without_a_provider_or_new_analysis(self):
        folder=library.paper_folder(self.doc)
        folder.mkdir(parents=True,exist_ok=True)
        (folder/"source.json").write_text(json.dumps(self.doc))
        library.remember(folder,self.doc)
        calls=[]
        generate.generate(self.doc,folder,"codex",None,lambda *args:None,
                          response(self.draft,self.rows,calls),options=DEFAULTS,model="older-model")
        sid=self.doc["source_id"]
        key=str(folder.relative_to(library.location()))
        run=generate.run_key("codex","older-model")
        request=dict(op="read",key=key,id=sid,restoreRun=run)
        root=folder/".analysis"/sid
        first=root/(run+"-v1-1.json")
        second=root/(run+"-v1-2.json")
        def restore():
            return generate.generate(self.doc,folder,None,None,lambda *args:None,
                                     options=dict.fromkeys(DEFAULTS,False),restore_run=run)
        with patch.object(live,"invoke",side_effect=AssertionError("Unexpected provider call")), \
             patch.object(engine,"account",side_effect=AssertionError("Unexpected sign-in")), \
             patch.object(engine,"progress"),patch.object(engine,"start",side_effect=lambda r,*args:r):
            self.assertEqual(len(restore()["flow"]),6)
            for args in (dict(restoreRun="../x"),dict(id="other"),dict(restoreRun="claude")):
                with self.assertRaises(ValueError):
                    engine.build({**request,**args})
            outline=first.read_bytes()
            first.write_text("{}")
            with self.assertRaisesRegex(ValueError,"could not be verified"):
                engine.build(request)
            self.assertFalse((folder/"report.html").exists())
            first.write_bytes(outline)
            second.write_text("broken checkpoint")
            result=engine.build(request)
            saved=paper.saved_report(Path(result["report"]))["review"]
            self.assertEqual((saved["coverage"],saved["flow"]),("map",[]))
            self.assertEqual(first.read_bytes(),outline)
            self.assertEqual(second.read_text(),"broken checkpoint")
            self.assertEqual(calls,["map",["p1","p2","p3","p4","p5","p6"]])

    def test_warn_keep_finish_and_reopen(self):
        calls=[]
        def run():
            return generate.generate(self.doc,self.root,"codex",None,lambda *a:None,
                                     response(self.draft,self.rows,calls),options=DEFAULTS)
        r=run()
        self.assertEqual(r,run())
        self.assertEqual(calls,["map",["p1","p2","p3","p4","p5","p6"]])
        self.assertEqual(r["flow"][-1]["id"],"p6")
        self.assertEqual(r["flow"][1]["main"],["s4"])
        node=next(n for n in r["nodes"] if n["id"]=="passage_p2")
        self.assertNotIn("cites",node)
        self.assertEqual(node["at"],["s4"])
        alert,=[c for c in r["checks"] if c.get("citationWarning")]
        self.assertEqual(alert["at"],["s4","s3"])
        self.assertEqual(alert["status"],"open")
        edge=next(e for e in r["edges"] if e["from"]==node["id"])
        self.assertEqual((edge["to"],edge["status"]),("result","open"))
        folder=library.paper_folder(self.doc)
        saved=library.publish(paper.bundle_data(self.doc,r),folder/"source.json")
        self.assertEqual(paper.saved_report(Path(saved["report"]))["review"],r)
