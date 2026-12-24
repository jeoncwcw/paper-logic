"""Position-preserving, non-executing reader for typical UTF-8 LaTeX projects."""
import bisect
import hashlib
import json
import posixpath
import re
import zipfile
import zlib
from collections import Counter, defaultdict, deque
from pathlib import Path, PurePosixPath

MAX_BYTES = 16 * 1024 * 1024
FRAGMENT = "No document environment. This TeX file may be an excerpt."
SELECTIVE = r"Only sections enabled by \includeonly were included. Check the selection before reviewing this excerpt."
BRANCHES = "Some TeX conditions depend on the template. Both alternatives were left out. Use the compiled PDF for a full reading."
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
ABBRS = re.compile(r"\b(?:e\.g|i\.e|w\.r\.t|et al|vs|figs?|eqs?|secs?|refs?|vol|no|dr|mr|prof|approx|cf|resp|pp?)\.$", re.I)
MATH = re.compile(r"(?<!\\)\$(?:\\.|[^$\\])*?\$|\\\([\s\S]*?\\\)|\\(?:url|href|doi)\{[^{}]*\}")
DISPLAY = re.compile(r"\x02+[\x03.!?。？！]")
LABEL = re.compile(r"\\label\s*\{([^{}\s]+)\}")
REF = re.compile(r"\\(?:[cC]|eq|auto)?ref\*?\s*\{([^{}]+)\}")
AFTER_HEADING = re.compile(r"(?:\s*\\label\s*\{[^{}]+\})+")
CAPTION = re.compile(r"\\caption\*?\s*(?:\[[^\]]*\]\s*)?\{")
TABULAR = re.compile(r"\\begin\{tabular\}(?:\[[tbc]\])?\s*\{((?:[lcr|\s]|@\{\})+)\}([\s\S]*?)\\end\{tabular\}")
BIB = re.compile(r"\\(?:bibliography|addbibresource)(?:\[[^\]]*\])?\s*\{([^{}]+)\}")


def clean_path(name):
    """Resolve internal ../ segments, never escape the manuscript tree."""
    if not name or "\\" in name or name.startswith("/") or ":" in name or "\0" in name:
        raise ValueError("Invalid relative project path: " + name)
    n = posixpath.normpath(name)
    if n in (".", "..") or n.startswith("../"):
        raise ValueError("Path leaves the manuscript tree: " + name)
    return n


class ChooseMain(ValueError):
    def __init__(self, entries):
        super().__init__("Choose the ZIP's entry file with --main folder/paper.tex")
        self.entries=entries


def zip_entry(archive, files):
    """Try a bounded scan without adding unrelated files to the source ID."""
    choices=sorted(n for n in files if n.lower().endswith(".tex") and not n.startswith("__MACOSX/"))
    if not choices:
        raise ValueError("Choose a project ZIP containing a .tex file.")
    if len(choices)==1:
        return choices[0]
    roots=[]
    if len(choices)<=512 and sum(files[n].file_size for n in choices)<=MAX_BYTES:
        for name in choices:
            raw=archive.read(files[name]).decode("utf-8-sig",errors="replace")
            try:
                visible=visible_tex(raw)
            except ValueError:
                # A broken include or discarded draft need not be the entry.
                visible=raw
            if re.search(r"(?<!\\)\\begin\s*\{document\}",visible):
                roots.append(name)
    if not roots:
        roots=[n for n in choices if PurePosixPath(n).name=="main.tex"] or choices
    if len(roots)==1:
        return roots[0]
    if len(roots)>512:
        raise ValueError("Choose a smaller project ZIP or specify its entry file with --main.")
    raise ChooseMain(roots)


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
                self.entry=clean_path(main) if main else zip_entry(z,self.files)
            if self.entry not in self.files or not self.entry.lower().endswith(".tex") or self.entry.startswith("__MACOSX/"):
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


BRACES=re.compile(r"\\.|[{}]")


def group_end(text, start):
    depth = 0
    for m in BRACES.finditer(text,start):
        if m[0] == "{":
            depth += 1
        if m[0] == "}":
            depth -= 1
            if not depth:
                return m.end()
    raise ValueError("Unclosed braced argument near " + text[start:start+50])


def compact(text):
    return " ".join(text.split())


def table_rows(block):
    """Only a single rectangular tabular. Never flatten spans or guess column boundaries."""
    tables=TABULAR.findall(block)
    if len(tables)!=1 or block.count(r"\begin{tabular")!=1:
        return
    spec,data=tables[0]
    width=len(re.findall("[lcr]",spec))
    if not 2<=width<=12 or re.search(r"\\(?:begin|end|multi\w+|input|include\w*)\b",data):
        return
    data=re.sub(r"\\(?:toprule|bottomrule|midrule|hline)\b"," ",data)
    rows=[]
    for row in re.split(r"\\\\(?:\[[+-]?[\d.]+(?:pt|em|ex|mm)\])?",data):
        if not row.strip():
            continue
        cells=[compact(c) for c in re.split(r"(?<!\\)&",row)]
        if len(cells)!=width or len(rows)>=24 or any(len(c)>160 for c in cells):
            return
        for cell in cells:
            plain=MATH.sub("",cell)
            if (plain.count("{")!=plain.count("}") or re.search(r"(?<!\\)\$|\\(?!(?:textbf|emph|textit|textrm|textsc|underline)\{|[%&#_$])",plain)):
                return
        rows.append(cells)
    if len(rows)>=2:
        return rows


def exhibit_text(item):
    lines=[item["title"],item["caption"]]
    lines.extend(" | ".join(row) for row in item.get("rows",[]))
    return "\n".join(lines)


def tex_exhibit(block,kind):
    """Read only literal in-source evidence. Do not follow graphics or input paths."""
    captions=list(CAPTION.finditer(block))
    if len(captions)!=1 or len(LABEL.findall(block))!=1 or "\0" in block:
        return
    cap=captions[0]
    try:
        end=group_end(block,cap.end()-1)
    except ValueError:
        return
    tail=AFTER_HEADING.match(block,end)
    labels=LABEL.findall(block[cap.end():tail.end() if tail else end])
    if len(labels)!=1 or not re.fullmatch(r"[\w:.+-]{1,96}",labels[0]):
        return
    caption=compact(LABEL.sub("",block[cap.end():end-1]).replace("\x04",""))
    if not caption or len(caption)>800 or re.search(r"\\(?:input|include\w*|write\w*|import|open\w*)\b",caption):
        return
    ref=labels[0]
    name=re.sub(r"^(?:fig(?:ure)?|tab(?:le)?)[.:_-]+","",ref,flags=re.I)
    name=re.sub("[_-]+"," ",name).strip()
    if not name or name.isdecimal():
        name=ref
    item=dict(ref=ref,title=kind.title()+" “"+name+"”",caption=caption)
    if kind=="table":
        rows=table_rows(block.replace("\x04",""))
        if rows:
            item["rows"]=rows
            if len(exhibit_text(item).encode("utf-16-le"))>3800:
                del item["rows"]
    return item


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
    def protect(m):
        return "x"*len(m[0])
    masked = MATH.sub(protect,CITE.sub(protect,text))
    start = 0
    for m in re.finditer(r"""[.!?。？！]+[”’"')\]}]*(?=\s|$)|[。？！]""", masked):
        before=masked[max(0,m.start()-14):m.end()]
        initial=masked[start:m.end()].strip()
        if ABBRS.search(before) or (re.fullmatch(r"(?:[A-Z]\.\s*){1,3}",initial)
                                    and re.match(r"\s+[A-Z][a-z]",masked[m.end():m.end()+18])):
            continue
        yield start, m.end()
        start = m.end()
    if text[start:].strip():
        yield start, len(text)


def blank(match):
    return " " * len(match[0])


LITERAL=re.compile(r"\\begin\{(comment|verbatim\*?|Verbatim|lstlisting|minted|ack|acknowledg[e]?ments?)\}[\s\S]*?\\end\{\1\}"
                   r"|\\verb\*?(?![a-zA-Z])([^\s]).*?\2|\\.|%[^\n]*(?:\n|$)")
COMMAND=re.compile(
    r"\\newif\s*\\if(?P<switch>[A-Za-z@]+)|"
    r"\\(?P<end>endinput\b|end\s*\{document\})|"
    r"\\(?P<test>if(?!f\b|thenelse\b)[a-zA-Z@]*|else|fi)\b|"
    r"\\(?:(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s*(?:\{[^{}]*\}|\\\w+)"
    r"(?:\s*\[[^\]]*\]){0,2}|(?:[egx]?def)\s*\\[a-zA-Z@]+[^\n{}]*|"
    r"(?P<multi>setcounter|setlength|addcontentsline|fontsize|markboth|ifthenelse)|"
    r"(?:vspace|hspace|addvspace|pagestyle|thispagestyle|thanks|author|affiliation|address|email|"
    r"authorrunning|titlerunning|institute|date|todo|marginpar|hypersetup)\*?(?:\s*\[[^\]]*\])?)\s*\{|"
    r"\\(?P<toggle>[a-zA-Z@]+)(?:true|false)\b|(?P<escape>\\.)")


def mask_commands(text,warnings):
    """Keep literal true/false branches. Never interpret macros or template flags."""
    out=[]
    stack=[]
    switches=set()
    last=0
    visible=True
    for m in COMMAND.finditer(text):
        if m.start()<last or m["escape"] or (m["toggle"] and m["toggle"] not in switches):
            continue
        if m["end"]:
            if visible:
                end=m.start() if m["end"]=="endinput" else m.end()
                return "".join(out)+text[last:end]
            continue
        token=m["test"]
        if not token and not visible:
            continue
        out.append(text[last:m.start()] if visible else " "*(m.start()-last))
        last=m.end()
        uncertain=False
        if token in ("else","fi"):
            if not stack:
                raise ValueError("Unmatched TeX conditional. Choose the compiled PDF instead.")
            if token=="fi":
                visible,_=stack.pop()
            else:
                parent,choice=stack[-1]
                visible=parent and choice is False
        elif token:
            choice={"iftrue":True,"iffalse":False}.get(token)
            uncertain=visible and choice is None
            stack.append((visible,choice))
            visible=visible and choice is True
        elif m["switch"]:
            switches.add(m["switch"])
        elif not m["toggle"]:
            last=group_end(text,last-1)
            name=m["multi"]
            uncertain=name=="ifthenelse"
            for _ in range(2 if name in ("addcontentsline","ifthenelse") else 1 if name else 0):
                while last<len(text) and text[last].isspace():
                    last+=1
                if text[last:last+1]=="{":
                    last=group_end(text,last)
                elif uncertain:
                    raise ValueError("Complex TeX conditional. Choose the compiled PDF instead.")
        if uncertain and warnings is not None and BRANCHES not in warnings:
            warnings.append(BRANCHES)
        out.append(" "*(last-m.start()))
    if stack:
        raise ValueError(r"Unclosed TeX conditional. Check the matching \fi or choose the compiled PDF.")
    return "".join(out)+text[last:]


def visible_tex(raw, skip=blank, warnings=None):
    """Mask comments and non-prose blocks without shifting source positions."""
    if re.search(r"[\0-\x04]",raw):
        raise ValueError("This TeX file contains binary data. Select a UTF-8 manuscript.")
    def strip(m):
        if m[1]:
            return skip(m)
        if m[2]:
            return "\0"*len(m[0])  # inline code cannot introduce an include
        if not m[0].startswith("%"):
            return m[0]
        if (m.start() and raw[m.start()-1].isalnum()
                and raw[m.end():m.end()+1].isalnum()):
            return "\x04"*len(m[0])  # join a word split by a commented line ending
        if m[0].endswith("\n") and raw[raw.rfind("\n",0,m.start())+1:m.start()].strip():
            return " "*(len(m[0])-1)+"\n"
        return blank(m)
    return SKIP.sub(skip,mask_commands(LITERAL.sub(strip,raw),warnings))


def paper_title(text):
    title = re.search(r"(?<!\\)\\title\s*(?:\[[^\]]*\]\s*)?\{", text)
    if not title:
        return ""
    value=re.sub(r"\0+","[code]",text[title.end():group_end(text,title.end()-1)-1]).replace("\\\\"," ").replace("\x04","")
    return compact(re.sub(r"\\(?:textbf|emph|textit|textrm|textsc)\{([^{}]*)\}",r"\1",value))


def missing_inputs(doc):
    # Read existing indexes too, without changing their notebook identity.
    marker=" · unresolved include "
    return list(dict.fromkeys(w.partition(marker)[2] for w in doc.get("warnings",[]) if isinstance(w,str) and marker in w))


def equation_source(d):
    """The reference names travel with the math. Source file paths stay local."""
    return {k:d[k] for k in ("after","tex","key","aliases") if d.get(k)}


def excerpt_note(doc):
    return " ".join(w for w in (SELECTIVE,BRANCHES,FRAGMENT) if w in doc.get("warnings",[]))


def extract(path,main=None,root=None):
    """Return actionable file errors in the CLI, browser and Mac app."""
    try:
        return Reader(Project(path,main,root)).extract()
    except UnicodeDecodeError as error:
        raise ValueError("Save the TeX files as UTF-8 and choose the project again.") from error
    except (zipfile.BadZipFile,EOFError,zlib.error) as error:
        raise ValueError("Could not read this ZIP. Export the full project again or choose its PDF.") from error
    except RuntimeError as error:
        if Path(path).suffix.lower()!=".zip":
            raise
        raise ValueError("Use a standard, unencrypted project ZIP or choose the PDF.") from error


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
        self.only=None
        self.previous=None
        self.leading=[]
        self.labels=Counter()
        self.refs=defaultdict(list)
        self.headings=[]
        self.floats=[]

    def section_break(self):
        if self.leading:
            self.out["warnings"].append("A display had no sentence in its section. Check the compiled PDF.")
            self.leading.clear()
        self.previous=None

    def attach(self,eq):
        if self.previous:
            self.out.setdefault("displays",[]).append(dict(eq,after=self.previous))
        else:
            self.leading.append(eq)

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

        equations = deque()
        floats=[]

        def skip(m):
            what = m[1] or "display math"
            placeholder=blank(m)
            if m.re is SKIP:
                self.labels.update(LABEL.findall(m[0]))
                if what.rstrip("*") in ("figure","table"):
                    floats.append((m.start(),what.rstrip("*"),m[0]))
            if what in ("equation", "equation*", "displaymath", "display math",
                        "align", "align*", "gather", "gather*", "multline", "multline*"):
                if m[1]:
                    tex = m[0].split("}",1)[1].rsplit(r"\end{",1)[0]
                else:
                    tex = m[0][2:-2]
                tex=re.sub(r"\0+","[code]",tex).replace("\x04","")
                labels = re.findall(r"\\label\s*\{([^{}]+)\}",tex)
                tex = re.sub(r"\\label\s*\{[^{}]+\}", "", tex).strip()
                stop=tex[-1:] if tex and tex[-1] in ".!?。？！" else "\x03"
                if what.startswith(("align","gather","multline")):
                    env = "aligned" if what.startswith("align") else "gathered"
                    tex = r"\begin{"+env+"}"+tex+r"\end{"+env+"}"
                if tex:
                    eq=dict(file=name,line=line(m.start()),tex=tex,key=labels[0] if labels else "")
                    if len(labels)>1:
                        eq["aliases"]=labels[1:]
                    equations.append((m.start(),eq))
                    # A display in the middle of a sentence is neither a paragraph
                    # break nor a new sentence. Its final punctuation still counts.
                    placeholder="\x02"*(len(m[0])-1)+stop
            self.out["omissions"].append(f"{name}:{line(m.start())} · {what}")
            return placeholder
        text = visible_tex(raw, skip, self.out["warnings"])
        self.labels.update(LABEL.findall(text))
        if name == self.project.entry:
            self.out["title"] = paper_title(text)
            for allowed in re.findall(r"\\includeonly\s*\{([^{}]*)\}",text):
                self.only={posixpath.normpath(s.strip()).removesuffix(".tex") for s in allowed.split(",") if s.strip()}
        text=re.sub(r"\\includeonly\s*\{[^{}]*\}",blank,text)
        for title in re.finditer(r"\\title\s*(?:\[[^\]]*\]\s*)?\{",text):
            end=group_end(text,title.end()-1)
            text=text[:title.start()]+" "*(end-title.start())+text[end:]
        for match in BIB.finditer(text):
            for bib in match[1].split(","):
                try:
                    self.bibs.add(self.project.resolve(name, bib, ".bib"))
                except FileNotFoundError:
                    self.out["warnings"].append(f"{name}:{line(match.start())} · missing bibliography {bib}")
        text = BIB.sub(blank, text)
        # Mask non-prose instructions without losing newline positions in later source spans.
        text=re.sub(r"(\\begin\{(?:enumerate|itemize|description)\})\s*\[[^\]]*\]",
                    lambda m:m[1]+" "*(len(m[0])-len(m[1])),text)
        text=re.sub(r"\\twocolumn\s*\[\s*\\begin\{@twocolumnfalse\}|\\end\{@twocolumnfalse\}\s*\]",blank,text)
        for m in re.finditer(r"\\twocolumn\s*\[\s*\{",text):
            end=group_end(text,m.end()-1)
            close=re.compile(r"\s*\]").match(text,end)
            if close:
                text=text[:m.start()]+blank(m)+text[m.end():end-1]+" "*(close.end()-end+1)+text[close.end():]
        text = re.sub(r"\\(?:twocolumn|onecolumn|selectfont|and)\b",blank,text)
        text = re.sub(r"\\(?:raggedbottom|flushbottom|begingroup|endgroup|small|footnotesize)\b|"
                      r"\\begin\{minipage\}\{[^}]*\}|\\end\{minipage\}", blank, text)
        labeled=text
        text = re.sub(r"\\(?:maketitle|tableofcontents|newpage|clearpage|centering|noindent|medskip|smallskip|bigskip)\b|\\(?:label|bibliographystyle)\s*\{[^{}]*\}", blank, text)
        body = re.search(r"\\begin\s*\{document\}", text)
        if not stack:
            self.fragment = not body
        pos = body.end() if body else 0
        for start,kind,block in floats:
            if start>=pos and len(block)<100000:
                exhibit=tex_exhibit(block,kind)
                if exhibit:
                    self.floats.append(dict(exhibit,file=name,line=line(start)))
        while equations and equations[0][0]<pos:
            equations.popleft()
        if body and not stack and re.search(r"\\(?:input|include)\b", text[:body.start()]):
            self.out["warnings"].append("Preamble includes are not expanded. Check macros and bibliography paths.")

        def through(stop):
            while equations and equations[0][0]<stop:
                self.attach(equations.popleft()[1])

        def embedded(eq):
            self.attach(dict(eq,inline=True))
            return r"\["+eq["tex"]+r"\]"

        def add(a, b):
            part = text[a:b]
            if not re.search(r"[\w\0]", part):
                return
            para = {"id":"p"+str(len(self.out["paragraphs"])+1), "section": self.section,
                    "file": name, "sentences": []}
            for first, last in sentence_spans(part):
                span = part[first:last]
                prose=DISPLAY.sub(blank,span)
                if not prose.strip():
                    continue
                self.sentences += 1
                offset = a + first + len(prose) - len(prose.lstrip())
                end = a + first + len(span.rstrip()) - 1
                through(offset)
                self.previous="s"+str(self.sentences)
                prefix="".join(embedded(eq)+" " for eq in self.leading)
                self.leading.clear()
                span=span[offset-a-first:]
                for key in {k.strip() for m in REF.finditer(span) for k in m[1].split(",")}:
                    self.refs[key].append(self.previous)
                cites = [k.strip() for c in CITE.finditer(span) for k in c[1].split(",") if k.strip()]
                if "\0" in span:
                    span=re.sub(r"\0+",lambda m:raw[offset+m.start():offset+m.end()],span)
                span=prefix+DISPLAY.sub(lambda m:embedded(equations.popleft()[1]),span).replace("\x04","")
                para["sentences"].append({"id":"s"+str(self.sentences), "line":line(offset), "end":line(end),
                                          "text":compact(span), "cites":cites})
            if para["sentences"]:
                self.out["paragraphs"].append(para)

        while pos < len(text):
            m = EVENT.search(text, pos)
            if not m:
                add(pos, len(text))
                through(len(text))
                break
            add(pos, m.start())
            through(m.start())
            pos = m.end()
            if m["section"] or m["env"]=="abstract" or m[0]=="\\appendix":
                self.section_break()
            if m[0] == "\\appendix":
                self.sections = {}
                self.section = "Supplement"
            elif m["section"]:
                pos = group_end(text, pos-1)
                heading = compact(re.sub(r"\0+","[code]",DISPLAY.sub(blank,text[m.end():pos-1])).replace("\x04",""))
                level = ("chapter","section","subsection","subsubsection","paragraph","subparagraph").index(m["section"])
                self.sections = {i:h for i,h in self.sections.items() if i < level}
                self.sections[level] = heading
                self.section = " › ".join(self.sections.values())
                tail=AFTER_HEADING.match(labeled,pos)
                for key in LABEL.findall(labeled[m.end():tail.end() if tail else pos]):
                    self.headings.append((key,heading,self.section,self.sentences))
            elif m["include"]:
                inc = m["path"] or m["bare"]
                if m["include"]=="include" and self.only is not None and posixpath.normpath(inc.strip()).removesuffix(".tex") not in self.only:
                    if SELECTIVE not in self.out["warnings"]:
                        self.out["warnings"].append(SELECTIVE)
                    continue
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

    def extract(self):
        try:
            self.walk(self.project.entry)
            self.section_break()
            if not self.sentences:
                if missing_inputs(self.out):
                    raise ValueError("The main file refers to missing text. Choose a ZIP with all the TeX files or a compiled PDF.")
                raise ValueError("No prose found. Inspect the entry file and include paths.")
            if self.fragment and not missing_inputs(self.out):
                self.out["warnings"].append(FRAGMENT)
            for item in self.floats:
                key=item["ref"]
                if self.labels[key]==1 and self.refs.get(key):
                    self.out.setdefault("texExhibits",[]).append(dict(item,at=self.refs[key]))
            if "texExhibits" in self.out:
                self.out["texExhibits"].sort(key=lambda f:int(f["at"][0][1:]))
                del self.out["texExhibits"][48:]
            if self.headings:
                at=[(p["section"],s["id"]) for p in self.out["paragraphs"] for s in p["sentences"]]
                for key,name,section,i in self.headings:
                    if not name or key not in self.refs or self.labels[key]!=1 or i>=len(at):
                        continue
                    group,sid=at[i]
                    if group==section or group.startswith(section+" › "):
                        self.out.setdefault("sectionLabels",{})[key]=dict(name=name,sid=sid)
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
