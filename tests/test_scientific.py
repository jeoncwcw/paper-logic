"""Checks specific to the two teaching examples, independent of the general validator."""
from decimal import Decimal as D
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT/"skills/paper-logic/scripts"),str(ROOT/"macos")]
import generate
import paper
import review


def keyed(rows):
    return {x["id"]:x for x in rows}


def as_response(doc,r):
    """Turn the public reading into a deterministic CLI fixture, with no model calls."""
    nodes=keyed(r["nodes"])
    data=dict(r,**r["overview"],title=r["mapTitle"],paragraphs=[],ideas=[],
              evidence=[v for v in nodes.values() if v["basis"] not in ("claim","contribution")],
              edges=[dict(e,start=e["from"],end=e["to"]) for e in r["edges"]])
    for c in r["claims"]+r["contributions"]:
        node=nodes[c["id"]]
        data["ideas"].append(dict(c,at=node["at"],label=node["label"],verdict=c.get("verdict","contribution")))
    # All passages already have graph coverage. These hints add no new evidence.
    for p,f in zip(doc["paragraphs"],r["flow"]):
        lines=[dict(f["sentenceMap"][i],id=s["id"],main=s["id"] in f["main"],flag=s["id"] in f["flags"],
                    move=f["moves"][i],bridgeLabel=f["bridgeLabels"][i-1] if i else "",
                    bridge=f["bridges"][i-1] if i else "") for i,s in enumerate(p["sentences"])]
        data["paragraphs"].append(dict(f,label=f["point"],basis="method",kind="describes",
            status="supported",why=f["purpose"],lines=lines))
    return data


def project(row,schema):
    if schema["type"]=="object":
        return {k:project(row.get(k,[] if v["type"]=="array" else ""),v) for k,v in schema["properties"].items()}
    if schema["type"]=="array":
        return [project(v,schema["items"]) for v in row]
    if "enum" in schema and row not in schema["enum"]:
        raise AssertionError(f"Not in the provider schema: {row}")
    return row


class ScientificExamples(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.moca=paper.saved_report(ROOT/"examples/moca4d/report.html")
        cls.r=cls.moca["review"]
        cls.claims=keyed(cls.r["claims"])
        cls.nodes=keyed(cls.r["nodes"])
        cls.edges={(e["from"],e["to"]):e for e in cls.r["edges"]}

    def test_self_selection_is_observational(self):
        b=paper.saved_report(ROOT/"examples/demo/report.html")
        r=b["review"]
        nodes=keyed(r["nodes"])
        sentences={s["id"]:s["text"] for p in b["doc"]["paragraphs"] for s in p["sentences"]}
        self.assertIn("chose",sentences["s6"])
        self.assertIn("no unfamiliar",sentences["s8"])
        a,b=map(D,re.findall(r"\d+\.\d+",sentences["s9"]))
        self.assertEqual(a-b,D("1.7"))
        self.assertIn(str(a-b),nodes["diff"]["expression"])
        self.assertIn(str(a-b),sentences["s10"])
        self.assertEqual(nodes["means"]["basis"],"observation")
        self.assertEqual({c["id"]:c["verdict"] for c in r["claims"]},
                         {"observed":"supported","causal":"open","transfer":"open","use":"open"})
        self.assertTrue({"s6","s13"}<=set(keyed(r["issues"])["cause"]["at"]))

    def test_condition_comparator_and_source(self):
        self.assertEqual(self.claims["motion3d"]["verdict"],"partial")
        self.assertEqual(self.edges["missing","motion3d"]["status"],"open")
        self.assertEqual(self.edges["still","motion3d"]["kind"],"limits")
        self.assertIn("s46",self.nodes["still"]["at"])
        self.assertIn("s37",self.nodes["subset"]["at"])
        self.assertEqual(self.edges["rigid","geometry"]["kind"],"requires")
        self.assertRegex(self.claims["geometry"]["statement"].lower(),"rigid.*object motion.*camera motion")
        self.assertEqual(self.claims["moviWindow"]["verdict"],"open")
        protocol = self.edges["pairDesign","moviWindow"]
        self.assertEqual((protocol["kind"],protocol["fromSid"],protocol["toSid"]),("contrasts","s41","s8"))
        self.assertTrue({"s7","s52","s54"}<=set(self.nodes["all"]["at"]))
        self.assertRegex(self.claims["gain"]["statement"],"Kalman.*same observations")
        test=next(t for t in self.r["overview"]["path"] if t["node"]=="oneStep")
        self.assertEqual(test["sid"],"s44")
        self.assertRegex(test["text"],r"365.*299\s*mm\b")
        for table in ("3","S9"):
            anchor=next(f["at"] for f in self.moca["figures"] if f["title"].startswith("Table "+table+" "))
            self.assertFalse(set(anchor).isdisjoint(self.nodes["paired"]["at"]))

    def test_source_steps_explain_distinct_readings(self):
        for c in self.r["claims"]+self.r["contributions"]:
            for t in c["terms"]:
                names=[s.get("mapLabel") or self.nodes[s["node"]].get("mapLabel") or
                       self.nodes[s["node"]]["label"] for s in t["steps"]]
                self.assertEqual(len(names),len(set(names)),t["question"])
        steps={s["sid"]:s for t in self.claims["effect"]["terms"] for s in t["steps"]}
        self.assertRegex(steps["s35"]["mapLabel"],r"6\.768.*6\.381 m")
        self.assertIn("95%",steps["s57"]["mapLabel"])
        self.assertRegex(steps["s57"]["why"],r"−472\.71.*−307\.03 mm")

    def test_references_keep_the_metric_and_coordinate_frame(self):
        import copy
        r=copy.deepcopy(self.r)
        link=next(x for x in r["readingLinks"] if x["from"]=="s59" and x["to"]=="s44")
        self.assertEqual((link["purpose"],link["toNode"]),("experiment","rotation"))
        self.assertNotIn("s45",self.nodes["oneStep"]["at"])
        self.assertIn("camera frame",r["flow"][6]["moves"][1])
        link["toNode"]="trackRotation"
        with self.assertRaisesRegex(ValueError,"must cite"):
            review.validate(self.moca["doc"],r)

    def test_cell_comparisons_come_from_the_same_conditions(self):
        import copy
        r=copy.deepcopy(self.r)
        f=next(e for e in r["exhibits"] if e["title"].startswith("Table S6 "))
        pair=next(p for p in f["cellPairs"] if p["node"]=="all" and p["sid"]=="s54")
        self.assertEqual((pair["column"],pair["rows"],pair["values"]),("CME ↓ (m/s)",[12,14],["1.640","1.004"]))
        self.assertEqual([f["table"]["rows"][i-1][2] for i in pair["rows"]],["ADT","ADT"])
        cases=[dict(node="other"),dict(sid="s55"),dict(column="Dataset"),dict(column="CE ↓ (m)"),
               dict(values=["1.64","1.004"]),dict(rows=[12,12]),dict(rows=[0,14]),dict(rows=[True,14]),
               dict(rows=[11,14],values=["8.179","1.004"])]
        for change in cases:
            with self.subTest(change=change),self.assertRaisesRegex(ValueError,"cell comparison"):
                f["cellPairs"]=[{**pair,**change}]
                review.validate(self.moca["doc"],r)
        f["cellPairs"]=[pair,pair]
        with self.assertRaisesRegex(ValueError,"cell comparison"):
            review.validate(self.moca["doc"],r)
        f.pop("cellPairs")
        review.validate(self.moca["doc"],r)

    def test_units_and_precision(self):
        # Values transcribed from the included crops. Table S4 is a one-step
        # difference in degrees. S9 measures rotation motion in degrees per second.
        checks=self.r["checks"]
        joined=" ".join(c["why"] for c in checks if {"s44","s59"}<=set(c["at"]))
        self.assertIn("+"+str(D(".305")-D(".217"))+"° ",joined)
        self.assertIn("+"+str(D("12.788")-D("12.402"))+"°/s",joined)
        paired=next(c for c in checks if {"s35","s57","s60"}<=set(c["at"]))
        self.assertIn("−387.25 mm",paired["why"])
        self.assertLessEqual(abs(1000*(D("6.381")-D("6.768"))-D("-387.25")),D(1))
        # S6 publishes three decimals. Both ADT percentages are compatible.
        baseline,star,h=D("1.640"),D("1.004"),D(".0005")
        lo=100*(1-(star+h)/(baseline-h))
        hi=100*(1-(star-h)/(baseline+h))
        audit=next(c for c in checks if "last decimal" in c["claim"])
        self.assertLess(lo,D("38.75"))
        self.assertGreater(hi,D("38.75"))
        for x in (lo,hi):
            self.assertIn(f"{x:.2f}%",audit["why"])
        self.assertEqual(audit["status"],"open")

    def test_rich_reply_survives_multiple_batches(self):
        doc,r=self.moca["doc"],self.r
        data=as_response(doc,r)
        calls=[]
        def fixture(agent,exe,prompt,schema,**kwargs):
            inputs=json.loads(prompt.split("\nINPUT\n")[-1])
            self.assertNotIn("issue",inputs)
            ids={p["id"] for p in inputs["paragraphs"]}
            calls.append(ids)
            rows=[p for p in data["paragraphs"] if p["id"] in ids]
            return project(dict(data,paragraphs=rows),schema)
        with tempfile.TemporaryDirectory() as out:
            actual=generate.generate(doc,Path(out).resolve(),"codex","unused",lambda *_:None,fixture)
        self.assertGreater(len(calls),2)
        review.validate(doc,actual)
        def anchors(x):
            return ([(v["node"],v["sid"]) for v in x["overview"]["path"]],
                {(c["id"],t["phrase"],s["node"],s["sid"],s.get("mapLabel")) for c in x["claims"]+x["contributions"]
                 for t in c["terms"] for s in t["steps"]},
                [(f["id"],f["topics"],f.get("structure",[])) for f in x["flow"]],
                {v["id"]:v["expression"] for v in x["nodes"] if v.get("expression")},
                [(v["claim"],v.get("cites",[])) for v in x["checks"]])
        self.assertEqual(anchors(actual),anchors(r))
        links=lambda x:{(v["from"],v["to"],v.get("toNode"),v["purpose"],v["why"]) for v in x["readingLinks"]}
        self.assertTrue(links(r)<=links(actual))
