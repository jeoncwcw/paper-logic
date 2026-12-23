"""Position-preserving, non-executing reader for typical UTF-8 LaTeX projects."""
import bisect
import hashlib
import json
import posixpath
import re
import zipfile
from pathlib import Path, PurePosixPath

MAX_BYTES = 16 * 1024 * 1024
CITE = re.compile(r"\\(?:[cC]ite\w*|[aA]utocite|[tT]extcite|[pP]arencite|[fF]ootcite)\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^{}]+)\}")
SKIP = re.compile(
    r"\\begin\{(figure\*?|table\*?|equation\*?|align\*?|gather\*?|multline\*?|displaymath|"
    r"tabular\*?|longtable|algorithm\*?|tikzpicture|lstlisting|verbatim\*?|minted|comment|strip|thebibliography)\}"
    r"[\s\S]*?\\end\{\1\}|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$"
)
EVENT = re.compile(
    r"\\(?P<section>chapter|(?:sub){0,2}section|(?:sub)?paragraph)\*?\s*(?:\[[^\]]*\]\s*)?\{|"
    r"\\(?P<include>input|include|subfile)\s*(?:\{(?P<path>[^{}]+)\}|[ \t]+(?P<bare>[^{}\s]+))|"
    r"\\(?P<boundary>begin|end)\s*\{(?P<env>document|abstract|itemize|enumerate|description|"
    r"theorem|lemma|proof|proposition|definition|remark|example|corollary|quote)\}|"
    r"\\(?:item|par|appendix)\b(?:\[[^\]]*\])?|\n[ \t\r]*\n(?:[ \t\r]*\n)*"
)
ABBRS = re.compile(r"\b(?:e\.g|i\.e|et al|vs|figs?|eqs?|sec|ref|vol|no|dr|mr|prof|approx|cf|resp|pp?)\.$", re.I)
MATH = re.compile(r"(?<!\\)\$(?:\\.|[^$\\])*?\$|\\\([\s\S]*?\\\)|\\(?:url|href|doi)\{[^{}]*\}")
BIB = re.compile(r"\\(?:bibliography|addbibresource)(?:\[[^\]]*\])?\s*\{([^{}]+)\}")


def clean_path(name):
    """Resolve internal ../ segments, never escape the manuscript tree."""
    if not name or "\\" in name or name.startswith("/") or ":" in name or "\0" in name:
        raise ValueError("Invalid relative project path: " + name)
    n = posixpath.normpath(name)
    if n in (".", "..") or n.startswith("../"):
        raise ValueError("Path leaves the manuscript tree: " + name)
    return n


class Project:
    def __init__(self, path, main=None, root=None):
        self.zip = None
        self.used = 0
        self.files = {}
        self.cache = {}
        path = Path(path).resolve(strict=True)
        if path.suffix.lower() == ".zip":
            if root:
                raise ValueError("--root is only for .tex files")
            # Never unpack, execute TeX, read absolute paths, or follow archive links.
            with zipfile.ZipFile(path) as z:
                if len(z.infolist()) > 15000:
                    raise ValueError("Too many archive members")
                for item in z.infolist():
                    if item.is_dir():
                        continue
                    key = clean_path(item.filename)
                    if key in self.files:
                        raise ValueError("Ambiguous archive path: " + key)
                    self.files[key] = item
            choices = [n for n in self.files if n.endswith(".tex") and not n.startswith("__MACOSX/")]
            mains = [n for n in choices if PurePosixPath(n).name == "main.tex"]
            if main:
                self.entry = clean_path(main)
            elif "main.tex" in mains:
                self.entry = "main.tex"
            elif len(mains) == 1 or len(choices) == 1:
                self.entry = (mains or choices)[0]
            else:
                raise ValueError("Specify the ZIP entry point with --main folder/paper.tex")
            if self.entry not in choices:
                raise ValueError("Missing .tex entry: " + self.entry)
            self.zip = zipfile.ZipFile(path)
        else:
            if main or path.suffix.lower() != ".tex":
                raise ValueError("Expected .tex or .zip. --main only applies to a ZIP")
            self.root = Path(root).resolve(strict=True) if root else path.parent
            self.entry = path.relative_to(self.root).as_posix()

    def resolve(self, current, name, ext):
        name = name.strip()
        if not name.lower().endswith(ext):
            name += ext
        bases = [posixpath.dirname(self.entry), posixpath.dirname(current)]
        for base in dict.fromkeys(bases):
            try:
                n = clean_path(posixpath.join(base, name))
            except ValueError:
                continue
            if self.zip:
                if n in self.files:
                    return n
            else:
                target = (self.root / n).resolve()
                if target.is_relative_to(self.root) and target.is_file():
                    return n
        raise FileNotFoundError(name)

    def read(self, name):
        if name not in self.cache:
            if self.zip:
                info = self.files[name]
                if info.file_size > MAX_BYTES - self.used:
                    raise ValueError("Project text too large")
                with self.zip.open(info) as handle:
                    data = handle.read(MAX_BYTES + 1)
            else:
                file = (self.root / name).resolve()
                if not file.is_relative_to(self.root) or not file.is_file():
                    raise ValueError("Invalid project source")
                with file.open("rb") as handle:
                    data = handle.read(MAX_BYTES + 1)
            self.used += len(data)
            if self.used > MAX_BYTES:
                raise ValueError("Project text exceeds 16 MiB")
            self.cache[name] = data.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
        return self.cache[name]


def group_end(text, start):
    depth = 0
    for m in re.finditer(r"\\.|[{}]", text[start:]):
        if m[0] == "{":
            depth += 1
        if m[0] == "}":
            depth -= 1
            if not depth:
                return start + m.end()
    raise ValueError("Unclosed braced argument near " + text[start:start+50])


def compact(text):
    return " ".join(text.split())


def bib_records(text):
    """Only simple BibTeX fields are needed for a DOI lookup."""
    for entry in re.finditer(r"(?mi)^\s*@[a-z]+\s*\{\s*([^,{}\s]+)\s*,", text):
        start = text.index("{", entry.start())
        fields = text[entry.end():group_end(text, start)-1]
        result = {}
        for m in re.finditer(r'(?i)(?:^|,)\s*(title|doi|year)\s*=\s*', fields):
            offset = m.end()
            if fields[offset:offset+1] == "{":
                val = fields[offset+1:group_end(fields, offset)-1]
            elif fields[offset:offset+1] == '"':
                val = fields[offset+1:].split('"')[0]
            else:
                val = fields[offset:].split(",")[0]
            result[m[1].lower()] = compact(val.replace("{", "").replace("}", ""))
        yield entry[1], result


def sentence_spans(text):
    masked = MATH.sub(lambda m: "x" * len(m[0]), text)
    start = 0
    for m in re.finditer(r"""[.!?。？！]+[”’"')\]}]*(?=\s|$)|[。？！]""", masked):
        if ABBRS.search(masked[max(0, m.start()-14):m.end()]):
            continue
        yield start, m.end()
        start = m.end()
    if text[start:].strip():
        yield start, len(text)


def blank(match):
    return " " * len(match[0])


class Reader:
    def __init__(self, project):
        self.project = project
        self.section = "Main text"
        self.prev_section = "Main text"
        self.sections = {}
        self.out = {"version": 1, "main": project.entry, "title": "", "paragraphs": [],
                    "references": {}, "warnings": [], "omissions": []}
        self.bibs = set()
        self.sentences = 0
        self.expanded = 0

    def walk(self, name, stack=()):
        if name in stack or len(stack) > 35:
            raise ValueError("Cyclic or excessive LaTeX includes: " + name)
        raw = self.project.read(name)
        self.expanded += len(raw)
        if self.expanded > MAX_BYTES:
            raise ValueError("Excessive expanded source length")
        starts = [0] + [m.end() for m in re.finditer("\n", raw)]

        def line(at):
            return bisect.bisect_right(starts, at)

        equations = []
        anchors = []

        def skip(m):
            what = m[1] or "display math"
            if what in ("equation", "equation*", "displaymath", "display math",
                        "align", "align*", "gather", "gather*"):
                if m[1]:
                    tex = m[0].split("}",1)[1].rsplit(r"\end{",1)[0]
                else:
                    tex = m[0][2:-2]
                label = re.search(r"\\label\s*\{([^{}]+)\}",tex)
                tex = re.sub(r"\\label\s*\{[^{}]+\}", "", tex).strip()
                if what.startswith(("align","gather")):
                    env = "aligned" if what.startswith("align") else "gathered"
                    tex = r"\begin{"+env+"}"+tex+r"\end{"+env+"}"
                if tex:
                    equations.append((m.start(),{"file":name,"line":line(m.start()),"tex":tex,
                                                   "key":label[1] if label else ""}))
            self.out["omissions"].append(f"{name}:{line(m.start())} · {what}")
            return blank(m)
        # Keep byte-independent character offsets stable, even through multi-line blocks.
        text = re.sub(r"\\.|%[^\n]*(?:\n|$)", lambda m: m[0] if m[0].startswith("\\") else blank(m), raw)
        text = SKIP.sub(skip, text)
        if name == self.project.entry:
            title = re.search(r"\\title\s*\{", text)
            if title:
                self.out["title"] = compact(text[title.end():group_end(text, title.end()-1)-1].replace("\\\\", " "))
        for match in BIB.finditer(text):
            for bib in match[1].split(","):
                try:
                    self.bibs.add(self.project.resolve(name, bib, ".bib"))
                except FileNotFoundError:
                    self.out["warnings"].append(f"{name}:{line(match.start())} · missing bibliography {bib}")
        text = BIB.sub(blank, text)
        # Mask non-prose instructions without losing newline positions in later source spans.
        text = re.sub(r"(?m)^[ \t]*\\(?:setcounter|renewcommand|newcommand|setlength|addcontentsline|"
                      r"fontsize|vspace|addvspace|pagestyle|markboth|thispagestyle)\b[^\n]*", blank, text)
        text = re.sub(r"\\twocolumn\s*\[\{[\s\S]*?\}\s*\]", blank, text)
        text = re.sub(r"\\(?:raggedbottom|flushbottom|begingroup|endgroup|small|footnotesize)\b|\\addvspace\{[^}]*\}|"
                      r"\\begin\{minipage\}\{[^}]*\}|\\end\{minipage\}", blank, text)
        text = re.sub(r"\\(?:maketitle|tableofcontents|newpage|clearpage|centering|noindent|medskip|smallskip|bigskip)\b|\\(?:label|bibliographystyle)\s*\{[^{}]*\}", blank, text)
        body = re.search(r"\\begin\s*\{document\}", text)
        pos = body.end() if body else 0
        if body and not stack and re.search(r"\\(?:input|include)\b", text[:body.start()]):
            self.out["warnings"].append("Preamble includes are not expanded. Check macros and bibliography paths.")

        def add(a, b):
            part = text[a:b]
            if not re.search(r"\w", part):
                return
            para = {"id":"p"+str(len(self.out["paragraphs"])+1), "section": self.section,
                    "file": name, "sentences": []}
            for first, last in sentence_spans(part):
                span = part[first:last]
                if not span.strip():
                    continue
                self.sentences += 1
                offset = a + first + len(span) - len(span.lstrip())
                end = a + first + len(span.rstrip()) - 1
                anchors.append((offset, "s"+str(self.sentences)))
                cites = [k.strip() for c in CITE.finditer(span) for k in c[1].split(",") if k.strip()]
                para["sentences"].append({"id":"s"+str(self.sentences), "line":line(offset), "end":line(end),
                                          "text":compact(span), "cites":cites})
            if para["sentences"]:
                self.out["paragraphs"].append(para)

        while pos < len(text):
            m = EVENT.search(text, pos)
            if not m:
                add(pos, len(text))
                break
            add(pos, m.start())
            pos = m.end()
            if m[0] == "\\appendix":
                self.sections = {}
                self.section = "Supplement"
            elif m["section"]:
                pos = group_end(text, pos-1)
                heading = compact(text[m.end():pos-1])
                level = ("chapter","section","subsection","subsubsection","paragraph","subparagraph").index(m["section"])
                self.sections = {i:h for i,h in self.sections.items() if i < level}
                self.sections[level] = heading
                self.section = " › ".join(self.sections.values())
            elif m["include"]:
                inc = m["path"] or m["bare"]
                try:
                    sub = self.project.resolve(name, inc, ".tex")
                except FileNotFoundError:
                    self.out["warnings"].append(f"{name}:{line(m.start())} · unresolved include {inc}")
                else:
                    self.walk(sub, stack+(name,))
            elif m["env"] == "abstract":
                if m["boundary"] == "begin":
                    self.prev_section, self.section = self.section, "Abstract"
                else:
                    self.section = self.prev_section
            elif m["env"] == "document" and m["boundary"] == "end":
                break
        # Keep displays outside the prose index: they are referenced by the
        # preceding sentence, never treated as claims or sentence boundaries.
        starts_by_sentence = [pos for pos, sid in anchors]
        for pos, eq in equations:
            i = bisect.bisect_left(starts_by_sentence, pos)
            if not i:
                continue
            eq["after"] = anchors[i-1][1]
            self.out.setdefault("displays", []).append(eq)

    def extract(self):
        try:
            self.walk(self.project.entry)
            if not self.sentences:
                raise ValueError("No prose found. Inspect the entry file and include paths.")
            keys = {c for p in self.out["paragraphs"] for s in p["sentences"] for c in s["cites"]}
            for bib in sorted(self.bibs):
                try:
                    for key, record in bib_records(self.project.read(bib)):
                        if key in keys:
                            self.out["references"][key] = record
                except ValueError as e:
                    self.out["warnings"].append(f"{bib} · {e}")
            for key in sorted(keys - set(self.out["references"])):
                self.out["warnings"].append("Unresolved citation: " + key)
            # Table cells, figures' captions and displayed equations can change
            # a conclusion without changing any of the indexed sentences.
            self.out["files"] = {
                name: hashlib.sha256(content.encode("utf-8")).hexdigest()[:16]
                for name, content in sorted(self.project.cache.items())
            }
            self.out["source_id"] = source_id(self.out)
            return self.out
        finally:
            if self.project.zip:
                self.project.zip.close()


def source_id(doc):
    data = {k:v for k,v in doc.items() if k != "source_id"}
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
