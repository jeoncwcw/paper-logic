"""Offline tests. The public example is the only fixture."""
import contextlib
import io
import json
import re
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "skills/paper-logic/scripts"), str(ROOT / "tools")]
import paper
import install
import package
from review import validate
from tex_source import Project, Reader, source_id

DEMO = ROOT / "examples/demo"
TEX = ROOT / "examples/manuscript/main.tex"


def read(name):
    return json.loads((DEMO / (name+".json")).read_text(encoding="utf-8"))


def extract(path, main=None):
    return Reader(Project(path, main)).extract()


class PaperTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.doc, self.review = read("source"), read("review")

    def local(self, code):
        p = self.root / "main.tex"
        p.write_text(code, encoding="utf-8")
        return extract(p)

    def archive(self, files):
        path = self.root / "sample.zip"
        with zipfile.ZipFile(path, "w") as z:
            for key, val in files.items():
                z.writestr(key, val)
        return path

    def test_example(self):
        self.assertEqual(extract(TEX), self.doc)
        self.assertEqual(validate(self.doc, self.review), (6,6))
        self.assertEqual(sum(len(p["sentences"]) for p in self.doc["paragraphs"]), 14)
        self.assertEqual(self.doc["references"]["karpicke2011"]["doi"], "10.1126/science.1199327")
        self.assertEqual(self.doc["paragraphs"][1]["sentences"][0]["line"], 2)

    def test_punctuation_comments_math_and_lines(self):
        doc = self.local(r"""% An initial comment.
\begin{document}
한글 문장입니다. 값은 1.25입니다.
A value of $x=2.2$ is used, e.g. for 40\% of tests. % End.
See Fig. 2.
\end{document}
Ignore this.""")
        ss = doc["paragraphs"][0]["sentences"]
        self.assertEqual([s["line"] for s in ss], [3,3,4,5])
        self.assertIn(r"40\%", ss[2]["text"])
        self.assertEqual(ss[-1]["text"], "See Fig. 2.")

    def test_table_only_change_stales_the_review(self):
        tex = r"An observation. \begin{table}1.25\end{table}"
        a = self.local(tex)
        b = self.local(tex.replace("1.25","1.23"))
        self.assertEqual(a["paragraphs"],b["paragraphs"])
        self.assertNotEqual(a["source_id"],b["source_id"])

    def test_missing_and_escape_paths(self):
        sentinel = self.root / "outside.tex"
        sentinel.write_text("Outside.")
        inside = self.root / "inside"
        inside.mkdir()
        (inside / "alias.tex").symlink_to(sentinel)
        p = inside / "main.tex"
        p.write_text(r"Start. \input{../outside} \input{absent} \input{alias}")
        doc = extract(p)
        self.assertEqual(len(doc["warnings"]), 3)
        self.assertNotIn("Outside.",json.dumps(doc))

    def test_archive_traversal_and_cycle(self):
        with self.assertRaisesRegex(ValueError, "leaves"):
            extract(self.archive({"main.tex":"Text.", "../outside.tex":"No."}))
        with self.assertRaisesRegex(ValueError, "Cyclic"):
            extract(self.archive({"main.tex":r"Start. \input{child}", "child.tex":r"\input{main}"}))
        self.assertFalse((self.root / "outside.tex").exists())

    def test_archive_entry(self):
        z = self.archive({"my/paper.tex":r"Hi. \input{sections/intro}", "my/sections/intro.tex":"More."})
        with self.assertRaisesRegex(ValueError,"--main"):
            extract(z)
        self.assertEqual(extract(z, "my/paper.tex")["paragraphs"][1]["file"],"my/sections/intro.tex")
        self.assertFalse((self.root / "my").exists())

    def test_shifted_content(self):
        self.doc["paragraphs"][0]["sentences"][0]["text"] += " Changed."
        with self.assertRaisesRegex(ValueError,"Source mismatch"):
            validate(self.doc, self.review)
        self.doc["source_id"] = source_id(self.doc)
        with self.assertRaisesRegex(ValueError,"Source mismatch"):
            validate(self.doc, self.review)

    def test_broken_references(self):
        for key, value in [
                ("nodes",{"at":["s999"]}),("edges",{"to":"missing"}),("issues",{"level":"unfounded"}),
                ("flow",{"moves":[]}),("flow",{"bridges":[]}),("checks",{"url":"file:///not-a-source"}),
                ("threads",{"steps":[{"node":"means","sid":"s6","label":"x","why":"y"}]*2})]:
            with self.subTest(key=key,value=value):
                r = read("review")
                r[key][0].update(value)
                with self.assertRaises(ValueError):
                    validate(self.doc,r)

    def test_crop_guards(self):
        self.review["exhibits"] = [{"title":"A","page":1,"box":[100,40,20,-1],"at":["s1"]}]
        with self.assertRaisesRegex(ValueError, "crop box"):
            validate(self.doc, self.review)
        self.review["exhibits"][0]["box"] = [1,2,3,4]
        validate(self.doc,self.review)
        self.assertEqual(paper.exhibits(self.review, None), [])
        with patch("paper.subprocess.run", side_effect=FileNotFoundError):
            with self.assertRaisesRegex(ValueError, "pdftoppm"):
                paper.exhibits(self.review, self.root / "file.pdf")

    def test_report_embeds_text_as_data(self):
        bad = '</script><img src="https://invalid.example/test" onerror="bad()"> @@DATA@@'
        self.review["title"] = bad
        self.review["nodes"][1]["label"] = bad
        self.review["issues"][0]["rewrite"] = bad
        with contextlib.redirect_stdout(io.StringIO()), patch("paper.urllib.request.urlopen") as fetch:
            paper.render(self.doc,self.review,self.root,read("crossref"))
            fetch.assert_not_called()
        html = (self.root / "report.html").read_text(encoding="utf-8")
        self.assertEqual(html.count("</script>"), 2)
        self.assertNotIn(bad, html)
        self.assertIn("default-src 'none'",html)
        data = json.loads(re.search(r'id="bundle">(.+?)</script>',html,re.S)[1])
        self.assertEqual(data["review"]["title"], bad)
        self.assertNotIn("<img", (self.root / "diagram.mmd").read_text(encoding="utf-8"))

    def test_no_doi_no_network(self):
        with patch("paper.urllib.request.urlopen") as fetch:
            for doi in ("", "https://invalid.example/secret", "10.9999/paper?text=secret"):
                self.assertNotIn("doi", paper.lookup({"doi":doi}))
            fetch.assert_not_called()

    def test_bibliography_scope(self):
        with patch("paper.urllib.request.urlopen") as fetch:
            fetch.return_value.__enter__.return_value.read.return_value = json.dumps(
                {"message":{"DOI":"10.1111/demo","title":["An example"],"issued":{"date-parts":[[2023]]}}}).encode()
            result = paper.lookup({"doi":"10.1111/demo","title":"An Example","year":"2023","abstract":"Secret prose"})
            req=fetch.call_args[0][0]
            self.assertEqual(req.full_url, "https://api.crossref.org/works/10.1111/demo")
            self.assertIsNone(req.data)
            self.assertEqual(result["state"],"DOI and title match")
        with self.assertRaisesRegex(ValueError,"different manuscript"):
            paper.render(self.doc,self.review,self.root,{"source_id":"wrong"})

    def test_public_archives(self):
        skill, sample, starter = package.build(self.root)
        self.assertEqual(extract(sample), self.doc)
        with zipfile.ZipFile(skill) as z:
            self.assertEqual(set(z.namelist()), {"paper-logic/"+s for s in package.SKILL})
        with zipfile.ZipFile(starter) as z:
            self.assertEqual(len(z.namelist()), len(package.public_paths()))
            for path in z.namelist():
                self.assertNotIn("private", Path(path).parts)
                self.assertNotIn("__pycache__",path)
                self.assertFalse(path.endswith(".pdf"))
                self.assertNotIn(str(ROOT).encode(), z.read(path))

    def test_install_both_without_overwriting(self):
        paths=install.install(self.root,"both")
        self.assertEqual(len(paths),2)
        for path in paths:
            self.assertEqual((path/"SKILL.md").read_bytes(), (ROOT/"skills/paper-logic/SKILL.md").read_bytes())
        (paths[0]/"SKILL.md").write_text("Preserved.")
        with self.assertRaisesRegex(ValueError,"Existing skill"):
            install.install(self.root,"codex")
        self.assertEqual((paths[0]/"SKILL.md").read_text(),"Preserved.")


if __name__ == "__main__":
    unittest.main()
