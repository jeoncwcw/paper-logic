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

    def test_two_column_abstract_and_inline_layout_preserve_real_lines(self):
        doc=self.local(r"""\title{Learning \textbf{Motion}\\ from a Video\thanks{Private contact}}
\begin{document}
\author{Private researcher\thanks{Private email}}
\twocolumn[{
\maketitle
\begin{abstract}
We recover shape. Motion reduces error. % technical comment

The camera turned.
% same paragraph
The subject moved.
\end{abstract}
}]
\section{Method}
\vspace{-3pt}\paragraph{Prior} The motion model is fixed.
\setlength{\tabcolsep}{3pt}\noindent We test model A. Results improve.
\end{document}""")
        self.assertEqual(doc["title"],"Learning Motion from a Video")
        self.assertNotIn("Private",json.dumps(doc))
        self.assertEqual([(p["section"],[s["line"] for s in p["sentences"]]) for p in doc["paragraphs"]],
                         [("Abstract",[7,7]),("Abstract",[9,11]),("Method › Prior",[15,16,16])])

    def test_disabled_prose_and_macro_bodies_never_open_a_dependency(self):
        (self.root/"secret.tex").write_text("Unpublished information.")
        doc=self.local(r"""\begin{document}
\newcommand{\exclude}[1]{First
  \input{secret} Other private text.}
\iffalse
  Omitted \iftrue true \else false \fi \input{secret}
  \bibliography{other}
\else
  Public passage. \iftrue Included. \else \input{secret}\fi
\fi
\begin{verbatim}\iffalse \input{secret}\end{verbatim}
\todo{Try \textbf{another} \input{secret}} Sentences continue.
\end{document}
\bibliography{ignored}""")
        self.assertEqual(list(doc["files"]),["main.tex"])
        self.assertEqual(doc["warnings"],[])
        self.assertEqual([(s["line"],s["text"]) for p in doc["paragraphs"] for s in p["sentences"]],
                         [(8,"Public passage."),(8,"Included."),(11,"Sentences continue.")])
        with self.assertRaisesRegex(ValueError,"conditional"):
            self.local(r"Visible. \iffalse \input{secret}")
        literal=self.local(r"Use \verb|\input{secret}. No split.| as an example. J. Smith agrees.")
        self.assertEqual(list(literal["files"]),["main.tex"])
        self.assertEqual(len(literal["paragraphs"][0]["sentences"]),2)

    def test_selective_project_never_reads_disabled_sections(self):
        archive=self.archive({"main.tex":r"""\includeonly{chapters/results}
\begin{document}
\include{other}
\include{chapters/results.tex}
\input{appendix}
\end{document}""","chapters/results.tex":"Result.\\endinput\n\\input{private}",
            "other.tex":"Blind draft.","private.tex":"Unrelated comments.","appendix.tex":"Supplement."})
        d=extract(archive)
        self.assertEqual(set(d["files"]),{"main.tex","chapters/results.tex","appendix.tex"})
        self.assertEqual([p["sentences"][0]["text"] for p in d["paragraphs"]],["Result.","Supplement."])
        self.assertIn("includeonly",paper.excerpt_note(d))

    def test_template_branches_are_excluded_and_explained(self):
        (self.root/"private.tex").write_text("Canary unpublished results.")
        doc=self.local(r"""\newif\ifrelease
\newcommand{\discard}{\end{document}\iffalse}
\begin{document}
\releasefalse
\ifrelease\input{private}\else \iftrue Draft. \fi \fi
\ificlrfinal Blind. \else \input{private}\fi
\ifthenelse{\equal{a}{b}}{\input{private}}{Draft.}
\begin{ack}Canary personal acknowledgments.\end{ack}
\iffalse \end{document} \fi
We test $a \iff b$.
\end{document}
\iffalse Unused notes. \todo{unfinished""")
        self.assertEqual(list(doc["files"]),["main.tex"])
        self.assertEqual([s["text"] for p in doc["paragraphs"] for s in p["sentences"]],[r"We test $a \iff b$."])
        self.assertIn("template",paper.excerpt_note(doc))
        self.assertNotIn("Canary",json.dumps(doc))

    def test_citations_with_abbreviated_postnotes_do_not_split_sentences(self):
        doc=self.local(r"""\begin{document}
We reuse the model \citep[see][Chap. 2]{cart}. The comparison is fair.
We train on two videos \citep[see][Tab. 3]{dog}. We report uncertainty.
\end{document}""")
        self.assertEqual([s["cites"] for s in doc["paragraphs"][0]["sentences"]],[["cart"],[],["dog"],[]])

    def test_input_equations_and_section_first_displays_keep_their_sources(self):
        d=extract(self.archive({"main.tex":r"""\begin{document}
\twocolumn[
\begin{@twocolumnfalse}
\begin{abstract}Camera motion is estimated.\end{abstract}
\end{@twocolumnfalse}]
\section{Background}
The previous method used regression.
\section{Loss}
\begin{multline}\label{eq:loss}L=x^2+\\y^2\end{multline}
We minimize two terms.
\input{equations/terms}
\section{Data}
\begin{enumerate}[leftmargin=*]\item Simulated motion.\end{enumerate}
\end{document}""","equations/terms.tex":r"""\begin{align}
L_x&=x^2\label{eq:x}\\L_y&=y^2\label{eq:y}
\end{align}"""}))
        self.assertEqual([p["section"] for p in d["paragraphs"]],["Abstract","Background","Loss","Data"])
        self.assertEqual([eq["after"] for eq in d["displays"]],["s3","s3"])
        first,second=d["displays"]
        self.assertIn("gathered",first["tex"])
        self.assertEqual((second["key"],second["aliases"],second["file"]),("eq:x",["eq:y"],"equations/terms.tex"))

    def test_table_only_change_stales_the_review(self):
        tex = r"An observation. \begin{table}1.25\end{table}"
        a = self.local(tex)
        b = self.local(tex.replace("1.25","1.23"))
        self.assertEqual(a["paragraphs"],b["paragraphs"])
        self.assertNotEqual(a["source_id"],b["source_id"])

    def test_mid_sentence_math_keeps_its_place_and_punctuation(self):
        doc=self.local(r"""\begin{document}
We minimize
\begin{equation}\label{eq:loss}
L=z^2,
\end{equation}
where $z$ is a residual. See \eqref{eq:loss}.

We measure an inter%
vention. We calculate \[x=y,\] where $x$ is known, and \[w=x-y.\] The terms cancel.
\end{document}""")
        self.assertEqual([[s["text"] for s in p["sentences"]] for p in doc["paragraphs"]],[
            [r"We minimize \[L=z^2,\] where $z$ is a residual.",r"See \eqref{eq:loss}."],
            ["We measure an intervention.",r"We calculate \[x=y,\] where $x$ is known, and \[w=x-y.\]","The terms cancel."]])
        self.assertEqual([(eq["after"],eq["line"],eq["inline"]) for eq in doc["displays"]],
                         [("s1",3,True),("s4",9,True),("s4",9,True)])

    def test_only_link_sections_with_one_exact_destination(self):
        d=extract(self.archive({"main.tex":r"""\begin{document}
See \Cref{sec:method,sec:loss}. Check \ref{empty} and \ref{reused}.
\section{Empty}\label{empty}
\section{Method}\label{sec:method}
\input{objective}
\section{Later}\label{reused} New material.
\section{Other}\label{reused} Final material.
\end{document}""","objective.tex":r"\subsection{Loss\label{sec:loss}} The two terms have equal weight."}))
        self.assertEqual(d["sectionLabels"],{"sec:method":dict(name="Method",sid="s3"),"sec:loss":dict(name="Loss",sid="s3")})

    def test_source_exhibits_are_cited_visible_unique_and_local(self):
        doc=self.local(r"""\begin{document}
See \cref{tab:scores,fig:design}. As Table~\ref{tab:scores} reports, the scores differ.
We also refer to \ref{dup}, \ref{absent} and \ref{tab:rows}.
\begin{figure}\includegraphics{private/path.png}
\caption[Short]{The two groups. \label{fig:design}}\end{figure}
\begin{table*}
\caption{Mean scores out of ten.}\label{tab:scores}
\begin{tabular}{@{}lrr@{}}\toprule Group & Score & Accuracy \\
\midrule A \& B & $8.1$ & \textbf{81\%} \\[2pt]
Control & 6.4 & 64\%\\ \bottomrule\end{tabular}\end{table*}
\begin{table}\caption{Spanning groups.}\label{tab:rows}
\begin{tabular}{ll}\multicolumn{2}{l}{Group}\\ A & B \end{tabular}\end{table}
\begin{figure}\caption{Uncited}\label{fig:other}\end{figure}
\begin{figure}\caption{First}\label{dup}\end{figure}
\begin{figure}\caption{Second}\label{dup}\end{figure}
\iffalse \begin{figure}\caption{Draft}\label{absent}\end{figure}\fi
\end{document}""")
        self.assertEqual(list(doc["files"]),["main.tex"])
        self.assertNotIn("private/path",json.dumps(doc))
        exhibits={f["ref"]:f for f in doc["texExhibits"]}
        self.assertEqual(set(exhibits),{"tab:scores","fig:design","tab:rows"})
        table=exhibits["tab:scores"]
        self.assertEqual(table["at"],["s1","s2"])
        self.assertEqual(table["rows"][1],[r"A \& B","$8.1$",r"\textbf{81\%}"])
        self.assertEqual(exhibits["fig:design"]["caption"],"The two groups.")
        self.assertNotIn("rows",exhibits["tab:rows"])

    def test_no_guessing_corrupt_table_cells(self):
        import tex_source
        for cells in (r"One & two \\ 1 & 2 & 3", r"One & two\\ \input{values}",
                      r"One & two\\ \multirow{2}{1}{A} & B", r"A & B \\ A & $8.1", r"A & B \\ A & \newvalue"):
            self.assertIsNone(tex_source.table_rows(r"\begin{tabular}{lr}"+cells+r"\end{tabular}"))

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

    def test_archive_infers_only_the_active_root_without_indexing_other_drafts(self):
        name="Project/cvpr 2027.tex"
        files={name:r"\documentclass{article}\begin{document}First. \input{body}\end{document}",
               "Project/body.tex":"Results.",
               "Project/old.tex":r"% \begin{document}",
               "Project/meta.tex":r"\begin{comment}\begin{document}\end{comment}",
               "__MACOSX/main.tex":r"\begin{document}"}
        z=self.archive(files)
        inferred=extract(z)
        self.assertEqual(inferred,extract(z,name))
        self.assertEqual(set(inferred["files"]),{name,"Project/body.tex"})
        files["Project/main.tex"]=r"\begin{document}Supplement.\end{document}"
        with self.assertRaisesRegex(ValueError,"--main"):
            extract(self.archive(files))
        self.assertEqual(extract(z,name),inferred)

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
        # The starter must also be able to run the whole offline test suite.
        suite={str(p.relative_to(ROOT).as_posix()) for p in (ROOT/"tests").iterdir()
               if p.suffix in (".py",".cjs") and not p.name.startswith(".")}
        self.assertEqual(suite-set(package.public_paths()),set())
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
