"""Resolve a paper name locally, then optionally get a public arXiv preprint."""
import json
import os
import re
import sys
import tempfile
import time
import unicodedata
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import pdf_source
from fieldbook import Notebook, atomic, locked, quote, regular
from review import require
from tex_source import Project, Reader, source_id

ARXIV = re.compile(r"(?:\d{4}\.\d{4,5}|[A-Za-z][A-Za-z.-]*/\d{7})(?:v[1-9]\d*)?")
LIMIT = 100 * 1024 * 1024


def norm(text):
    return "".join(c for c in unicodedata.normalize("NFKC",text).casefold() if c.isalnum())


def match(query, title):
    """Do not turn an arbitrary substring or a single fuzzy result into an identity."""
    if norm(query) == norm(title):
        return 2
    prefix = re.split(r"\s*[:：—–]\s*|\s+-\s+",title,maxsplit=1)[0]
    return int(len(norm(query))>=3 and norm(query)==norm(prefix))


def settings():
    return Path.home()/".paper-logic"/"settings.json"


def preferences():
    data=read(settings()) if settings().exists() else {}
    require(isinstance(data,dict),"Invalid Paper Logic settings.")
    return data


def save_preferences(**changes):
    path=settings()
    require(not path.parent.is_symlink(),"Choose a private settings directory.")
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with locked(path.with_suffix(".lock")):
        atomic(path,json.dumps({**preferences(),**changes},ensure_ascii=False)+"\n")


def location():
    override = os.environ.get("PAPER_LOGIC_HOME")
    if override:
        root = Path(override).expanduser().absolute()
        require(not root.is_symlink(), "Choose a private library directory.")
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        return root.resolve()
    data = preferences()
    if "folder" not in data:
        return None
    require(isinstance(data.get("folder"),str)
            and Path(data["folder"]).is_absolute(), "Invalid saved library location.")
    return Path(data["folder"])


def status(*,refresh=True,recent=""):
    folder = location()
    if folder is None:
        return dict(state="setup",suggested=str(Path.home()/"Documents"/"Paper Logic"))
    if not folder.is_dir() or folder.resolve()!=folder:
        return dict(state="unavailable",folder=str(folder))
    override=bool(os.environ.get("PAPER_LOGIC_HOME"))
    installed=desktop_app()
    offered=not override and preferences().get("offered",False)
    info=dict(state="configured",folder=str(folder),override=override,
              app=str(installed) if installed else None)
    if refresh:
        with locked(home()/".library.lock"):
            offered=library_page(info,offered,recent)
    info["offer_app"]=sys.platform=="darwin" and not (installed or offered or override)
    return info


def desktop_app():
    if sys.platform=="darwin":
        for base in (Path.home()/"Applications",Path("/Applications")):
            app=base/"Paper Logic.app"
            if (app/"Contents/MacOS/Paper Logic").is_file():
                return app


def offered():
    require(not os.environ.get("PAPER_LOGIC_HOME"), "Unset PAPER_LOGIC_HOME to change preferences.")
    save_preferences(offered=True)
    return status()


def configure(path):
    require(not os.environ.get("PAPER_LOGIC_HOME"), "Unset PAPER_LOGIC_HOME to change the saved folder.")
    root = path.expanduser().absolute()
    require(not root.is_symlink() and root.resolve() not in (Path(root.anchor),Path.home().resolve()),
            "Choose a dedicated folder for papers and personal notes.")
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    root = root.resolve()
    for directory in (root/".paper-logic",root/"papers"):
        require(not directory.is_symlink(), "Choose a library without redirected directories.")
        directory.mkdir(mode=0o700,exist_ok=True)
    with tempfile.TemporaryFile(dir=root/"papers"), tempfile.TemporaryFile(dir=root/".paper-logic"):
        save_preferences(folder=str(root))
    return status()


def home():
    root = location()
    require(root is not None, "Select a library folder first with library --set FOLDER.")
    require(root.is_dir() and root.resolve()==root, "Reconnect the saved folder or select another library.")
    meta = root/".paper-logic"
    require(not meta.is_symlink(), "Invalid library directory.")
    meta.mkdir(mode=0o700,exist_ok=True)
    return meta


def read(path):
    regular(path)
    return json.loads(path.read_text(encoding="utf-8"))


def catalog():
    path = home()/"library.json"
    data = read(path) if path.exists() else {}
    require(isinstance(data,dict), "Invalid Paper Logic library.")
    return data


def remember(folder, doc, alias="", **extra):
    store = home()
    with locked(store/".library.lock"):
        data = catalog()
        key = str(folder.resolve().relative_to(store.parent))
        old = data.get(key,{})
        # Correcting a PDF transcript changes the review ID but not its publication.
        main = doc.get("main","")
        digest = doc.get("files",{}).get(main) if main.lower().endswith(".pdf") else None
        same_pdf = digest and old.get("pdf_digest")==digest
        row = old.copy() if old.get("source_id")==doc["source_id"] or same_pdf else {}
        if digest:
            row["pdf_digest"] = digest
        arxiv = extra.get("arxiv",row.get("arxiv",""))
        names = sorted(set(filter(None,[*row.get("names",[]), alias, doc["title"], arxiv,
                                        re.sub(r"v\d+$","",arxiv)])))
        row.update(title=doc["title"], names=names, source_id=doc["source_id"], **extra)
        if row != old:
            data[key] = row
            atomic(store/"library.json",json.dumps(data, ensure_ascii=False, indent=2)+"\n")


def paper_folder(doc):
    """Reserve one readable directory per manuscript. A revision keeps its own notes."""
    store = home()
    base = store.parent/"papers"
    require(not base.is_symlink(), "Invalid papers directory.")
    base.mkdir(mode=0o700,exist_ok=True)
    title = doc.get("title") or "Paper"
    prefix = re.split(r"\s*[:：]\s*",title,maxsplit=1)[0]
    label = prefix if 3<=len(prefix)<=24 else title
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+'," ",label)
    name = " ".join(name.split())[:54].strip(" .") or "Paper"
    with locked(store/".library.lock"):
        for suffix in (""," "+doc["source_id"][:8]," "+doc["source_id"]):
            folder = base/(name+suffix)
            if folder.is_symlink():
                continue
            index = folder/"source.json"
            if not folder.exists():
                folder.mkdir(mode=0o700)
                atomic(index,json.dumps(doc,ensure_ascii=False,indent=2)+"\n")
                return folder
            if index.is_file() and not index.is_symlink():
                existing = read(index)
                if existing.get("source_id")==doc["source_id"]==source_id(existing):
                    return folder
    raise ValueError("Choose a distinct paper folder. Existing files were preserved.")


def summary(folder, doc, **extra):
    return dict(out=str(folder), title=doc["title"], source_id=doc["source_id"],
                paragraphs=len(doc["paragraphs"]),
                sentences=sum(len(p["sentences"]) for p in doc["paragraphs"]), **extra)


def saved(folder, query, *, focus=True):
    from paper import saved_report, write_bundle
    report = folder/"report.html"
    regular(report)
    bundle = saved_report(report)
    doc = bundle["doc"]
    if (folder/"source.json").exists():
        indexed = read(folder/"source.json")
        require(indexed.get("source_id")==doc["source_id"]==source_id(indexed),
                "Saved report and source.json differ. Check the manuscript version before resuming.")
    root=home().parent
    previous=None
    if not folder.resolve().is_relative_to(root):
        previous=Notebook(folder,doc,report)
        folder=paper_folder(doc)
        report=folder/"report.html"
        # Rebuild from validated data. Never copy executable scripts or session credentials.
        with locked(folder/".import.lock"):
            if report.exists():
                return saved(folder,query)
            previous.read()
            write_bundle(bundle,folder,archive=True)
    book=Notebook(folder,doc,report)
    extra=book.connect(previous)
    remember(folder,doc,query)
    if desktop_app():
        extra["document"]=document(folder,doc)
    if focus:
        status(recent=doc["source_id"])
    return summary(folder, doc, state="ready", report=str(report),
                   reviewed=len(bundle["review"]["flow"]), figures=len(bundle["figures"]),**extra)


def document(folder,doc):
    """The Finder shortcut contains only an edition ID. It cannot request a path or command."""
    base=home().parent
    if folder.parent!=base/"papers":
        return None
    path=base/(folder.name+".paperlogic")
    value=json.dumps({"paperLogic":1,"source":doc["source_id"]})+"\n"
    if path.is_symlink():
        return None
    if not path.exists():
        atomic(path,value)
    return str(path) if path.is_file() and path.stat().st_size<512 and path.read_text(encoding="utf-8",errors="replace")==value else None


def workspace():
    root = Path.cwd()
    yield root
    for p in sorted(root.iterdir()):
        if p.is_symlink() or not p.is_dir():
            continue
        if p.name.startswith("paper-logic-out") or p.name in ("papers","private","writing","manuscript"):
            yield p
            for child in sorted(p.iterdir()):
                if not child.name.startswith(".") and not child.is_symlink() and child.is_dir():
                    yield child


def inventory():
    """Recover a library copied to another Mac, including unregistered folders."""
    root=home().parent
    index=catalog()
    for base in (root,root/"papers"):
        if base.is_symlink() or not base.is_dir():
            continue
        for folder in (base,*sorted(base.iterdir())):
            if (folder==root/"papers" and base==root) or folder.is_symlink() or not folder.is_dir():
                continue
            if folder!=root and (folder.name.startswith(".") or folder.suffix==".app"):
                continue
            report=folder/"report.html"
            source=folder/"source.json"
            if report.is_symlink() or source.is_symlink():
                continue
            row=index.get(str(folder.relative_to(root)))
            if report.is_file():
                if not row:
                    row=describe(folder)
            elif not source.is_file() or not row:
                continue
            if row:
                yield folder,row


def library_page(info,offered,recent):
    """Only the two typed bookmarks in our header can influence a new session."""
    root=Path(info["folder"])
    header=r"<!-- Paper Logic library v1 app=(pending|done) recent=([a-f0-9]{16}|-) -->\n"
    end="<!-- End Paper Logic library -->"
    for name in ("Paper Logic.md","Paper Logic Library.md",".paper-logic/Library.md"):
        path=root/name
        if path.is_symlink() or (path.exists() and (not path.is_file() or path.stat().st_size>4_000_000)):
            continue
        old=path.read_bytes() if path.exists() else b""
        tail=b"\n\n## Personal notes\n\n"
        if path.exists():
            mark=re.match(header.encode(),old)
            if not mark or end.encode() not in old:
                continue
            offered=offered or mark[1]==b"done"
            recent=recent or mark[2].decode()
            tail=old.partition(end.encode())[2]
        break
    else:
        return offered
    done=offered or bool(info["app"])
    app="The Mac app is installed." if info["app"] else (
        "The Mac app is optional. Setup will not ask again." if done else "The Mac app is optional.")
    entries=[]
    for folder,row in inventory():
        sid=row.get("source_id")
        if not isinstance(sid,str) or not re.fullmatch(r"[a-f0-9]{16}",sid):
            continue
        title=" ".join(str(row["title"]).split())
        report=folder/"report.html"
        if not report.is_file():
            continue
        def link(label,target):
            url=urllib.parse.quote(target.relative_to(root).as_posix())
            return f"[{quote(label)}]({url})"
        parts=[link(title,report)]
        notes=folder/".paper-logic"/sid/"notes.md"
        visible=folder/"Notes.md"
        if visible.is_file() and not visible.is_symlink():
            marker=f"<!-- Paper Logic {sid} -->\n".encode()
            with visible.open("rb") as src:
                if src.read(len(marker))==marker:
                    notes=visible
        if notes.is_file() and notes.resolve()==notes:
            parts.append(link("Notes and conversations",notes))
        if sid==recent:
            info["resume"]=dict(title=title,source_id=sid,report=str(report))
        entries.append((sid!=recent,title.casefold()," / ".join(parts)))
    info["memory"]=str(path)
    last=info.get("resume",{}).get("source_id","-")
    lines=[f"<!-- Paper Logic library v1 app={'done' if done else 'pending'} recent={last} -->",
           "# Paper Logic",app+" Open a saved title in the app or either skill to continue with the same notebook.",
           "## Saved papers"]
    lines.extend("- "+("**Continue** / " if not other else "")+row for other,_,row in sorted(entries))
    if not entries:
        lines.append("Your first saved reading will appear here.")
    lines.extend(["Paper links open offline copies. Add your own text under Personal notes.",end])
    text="\n\n".join(lines).encode()+tail
    if old!=text:
        atomic(path,text.decode("utf-8"))
    return done


def describe(folder):
    try:
        path=folder/"source.json"
        if path.exists():
            doc=read(path)
        else:
            from paper import saved_report
            doc=saved_report(folder/"report.html")["doc"]
        return dict(title=doc["title"],source_id=doc["source_id"],names=[doc["title"],folder.name])
    except (OSError, ValueError, KeyError, TypeError):
        return None


def known(query,projects=True):
    def select(rows):
        hits=[]
        for folder,row in rows:
            if not row:
                continue
            score=max((match(query,t) for t in row["names"]),default=0)
            if score:
                hits.append(((score,(folder/"report.html").is_file()),folder,row))
        best=max((s for s,_,_ in hits),default=None)
        return [(f,r) for s,f,r in hits if s==best]
    found=select(inventory())
    if found or not projects:
        return found
    return select((f,describe(f)) for f in workspace()
                  if (f/"report.html").is_file() and not (f/"report.html").is_symlink())


def front_title(path, query):
    """Look for a title block, so a mention in the abstract is not a match."""
    if path.stat().st_size<=LIMIT:
        for i,(_,block) in enumerate(pdf_source.blocks(path,"-f","1","-l","1")):
            text = " ".join(block.split())
            if i>=8 or re.match(r"(?i)^(?:abstract|(?:1\.? )?introduction)(?:$|[.:—–])",text):
                break
            if len(text)<=500 and match(query,text):
                return text
    return ""


def local(query):
    """Only inspect plausible paper files near the current project, never the whole disk."""
    found, unnamed = [], []
    for folder in workspace():
        for p in sorted(folder.iterdir()):
            ext = p.suffix.lower()
            if p.is_symlink() or ext not in (".pdf",".tex",".zip") or not p.is_file():
                continue
            stem = re.sub(r"(?i)[-_ ](?:arxiv|camera[- ]ready|final|source)(?:[-_ ]source)?$", "", p.stem)
            score = match(query,stem)
            if ext==".tex" and p.stat().st_size<4_000_000:
                try:
                    title = re.search(r"\\title\s*\{(.{1,500}?)\}",p.read_text(encoding="utf-8"),re.S)
                    if title:
                        score = max(score,match(query,title[1]))
                except (OSError, UnicodeError):
                    pass
            if score:
                found.append((score, p))
            elif ext==".pdf" and (p.stem.lower() in ("main","paper","manuscript","article","submission")
                                 or ARXIV.fullmatch(p.stem)):
                unnamed.append(p)
    if not found and len(norm(query))>=3:
        for p in unnamed[:6]:
            try:
                title = front_title(p,query)
                if title:
                    found.append((match(query,title),p))
            except (ValueError,OSError):
                pass
    score = max((s for s,p in found),default=0)
    choices = [p for s,p in found if s==score]
    tex = [p for p in choices if p.suffix.lower()==".tex"]
    if len(tex)==1 and all(p.parent==tex[0].parent and p.suffix.lower() in (".pdf",".tex") for p in choices):
        return tex
    return choices


class ArxivOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u = urllib.parse.urlsplit(newurl)
        require(u.scheme=="https" and u.netloc in {"export.arxiv.org","arxiv.org"}, "Unexpected arXiv redirect.")
        return super().redirect_request(req,fp,code,msg,headers,newurl)


def fetch(url,limit):
    req = urllib.request.Request(url,headers={"User-Agent":"PaperLogic/3 (individual academic reader)"})
    with urllib.request.build_opener(ArxivOnly).open(req,timeout=30) as res:
        raw = res.read(limit+1)
    require(len(raw)<=limit, "arXiv response exceeds the local limit.")
    return raw


def search(query, identifier=""):
    args = {"id_list":identifier} if identifier else {"search_query":'ti:"'+query.replace('"'," ")+'"'}
    args.update(start=0,max_results=10)
    url = "https://export.arxiv.org/api/query?"+urllib.parse.urlencode(args)
    # Share the service's request interval between simultaneous host sessions.
    gate = home()/".arxiv"
    with locked(gate):
        delay = 3 - (time.time()-gate.stat().st_mtime)
        if gate.stat().st_size and delay>0:
            time.sleep(min(3,delay))
        gate.write_text("1",encoding="ascii")
        raw = fetch(url,2_000_000)
    require(b"<!DOCTYPE" not in raw, "Unexpected arXiv response.")
    rows = []
    for row in ET.fromstring(raw).findall("{*}entry"):
        ident = row.findtext("{*}id","").split("/abs/")[-1]
        title = " ".join(row.findtext("{*}title","").split())
        if ARXIV.fullmatch(ident) and title:
            authors = [x.findtext("{*}name","") for x in row.findall("{*}author")]
            rows.append(dict(arxiv=ident,title=title,year=row.findtext("{*}published","")[:4],authors=authors[:3]))
    return rows


def prepare(query, path, *, arxiv="", title="", pdf=None):
    path = path.expanduser().resolve(strict=True)
    ext = path.suffix.lower()
    if ext in (".html",".htm"):
        require(path.name=="report.html","Use a Paper Logic report.html.")
        return saved(path.parent,query)
    require(path.is_file() and ext in (".tex",".zip",".pdf"), "Choose a TeX, Overleaf ZIP or PDF source.")
    if ext==".pdf":
        require(path.stat().st_size<=LIMIT, "PDF exceeds 100 MiB.")
        doc = pdf_source.transcript(path,title or front_title(path,query) or query)
        pdf = path
    else:
        doc = Reader(Project(path)).extract()
        if not doc["title"]:
            doc["title"]=query or path.stem
            doc["source_id"]=source_id(doc)
        if not pdf and path.with_suffix(".pdf").is_file():
            pdf = path.with_suffix(".pdf")
    if pdf:
        pdf = pdf.expanduser().resolve(strict=True)
        require(pdf.suffix.lower()==".pdf" and pdf.is_file(), "Expected a companion PDF.")
    folder = paper_folder(doc)
    index = folder/"source.json"
    meta = dict(source=str(path),pdf=str(pdf) if pdf else None)
    if arxiv:
        meta["arxiv"] = arxiv
    remember(folder,doc,query,**meta)
    if (folder/"report.html").exists():
        return saved(folder,query)
    return summary(folder,doc,state="review", index=str(index), **meta)


def public(query, ident):
    try:
        rows = search(query,ident)
    except (OSError, ValueError, ET.ParseError) as err:
        return dict(state="search",reason="arXiv lookup failed. Verify the public title with the host search.",error=type(err).__name__)
    if ident:
        hits = [r for r in rows if ident in (r["arxiv"],re.sub(r"v\d+$","",r["arxiv"]))]
    else:
        hits = [r for r in rows if match(query,r["title"])==2]
        if not hits:
            hits = [r for r in rows if match(query,r["title"])==1]
    if len(hits)!=1:
        return dict(state="choose" if len(hits)>1 else "search", candidates=hits or rows)
    row = hits[0]
    name = row["arxiv"]
    folder = home()/"downloads"
    require(not folder.is_symlink(),"Invalid downloads directory.")
    folder.mkdir(mode=0o700,exist_ok=True)
    path = folder/(name.replace("/","-")+".pdf")
    regular(path)
    if not path.exists():
        data = fetch("https://arxiv.org/pdf/"+name,LIMIT)
        require(data.startswith(b"%PDF-"), "arXiv did not return a PDF.")
        with tempfile.NamedTemporaryFile(dir=folder,delete=False) as handle:
            handle.write(data)
        os.replace(handle.name,path)
    try:
        printed = front_title(path,row["title"])
    except (OSError,ValueError):
        printed = ""
    if norm(row["title"])!=norm(printed):
        return dict(state="verify", candidate=row, pdf=str(path),reason="Check title and authors visually before import.")
    return {**prepare(query,path,title=row["title"],arxiv=name), "publication":row}


def publish(bundle,index):
    """Commit a complete reading to the selected folder, then verify it as a fresh reader."""
    from paper import write_bundle
    doc=bundle["doc"]
    folder=index.resolve().parent
    if folder.parent!=home().parent/"papers" or index.name!="source.json":
        folder=paper_folder(doc)
    with locked(folder/".import.lock"):
        if (folder/"report.html").exists():
            from paper import saved_report
            regular(folder/"report.html")
            require(saved_report(folder/"report.html")["doc"]["source_id"]==doc["source_id"],
                    "A different edition occupies this folder. Import the revised manuscript separately.")
        write_bundle(bundle,folder,archive=True)
    return saved(folder,doc["title"])


def find_saved(query):
    return resolve(query,only_saved=True)


def resolve(query, *, source=None, pdf=None, online=False, arxiv=None, only_saved=False,projects=True):
    current=status(refresh=False)
    if current["state"]!="configured":
        return current
    query = " ".join(query.strip(" \t\r\n\"“”").split())
    require(norm(query) and len(query)<=500, "Supply a paper title or an arXiv ID.")
    if source:
        return prepare(query,source,pdf=pdf)
    require(pdf is None, "Use --pdf with a local --source.")
    ident = arxiv or re.sub(r"(?i)^(?:arxiv:\s*|https?://(?:www\.)?arxiv\.org/(?:abs|pdf)/)", "",query).removesuffix(".pdf")
    if arxiv:
        require(ARXIV.fullmatch(arxiv), "Invalid arXiv ID.")
    hits = known(ident if ARXIV.fullmatch(ident) else query,projects=projects)
    if arxiv:
        hits = [(d,r) for d,r in hits if arxiv in (r.get("arxiv"),re.sub(r"v\d+$","",r.get("arxiv","")))]
    if len(hits)>1:
        return dict(state="choose",candidates=[dict(title=r["title"],out=str(d)) for d,r in hits])
    if hits:
        folder,row = hits[0]
        if (folder/"report.html").is_file():
            return saved(folder,query,focus=not only_saved)
        doc = read(folder/"source.json")
        require(doc.get("source_id")==source_id(doc), "Check the edited source index before review.")
        return summary(folder, doc, state="review",index=str(folder/"source.json"),
                       source=row.get("source"),pdf=row.get("pdf"),arxiv=row.get("arxiv"))
    if only_saved:
        return dict(state="missing",reason="No saved reading for this title.")
    choices = [] if arxiv or not projects else local(query)
    if len(choices)==1:
        return prepare(query,choices[0])
    if choices:
        return dict(state="choose",candidates=[str(p) for p in choices])
    if not online:
        return dict(state="missing",reason="No local match.")
    if ARXIV.fullmatch(ident):
        return public(query,ident)
    require(not re.search(r"(?:^[/~.]|://|[\\@]|\.(?:tex|pdf|zip|html)$)",query,re.I),
            "Use a public title, an arXiv ID or an explicit local --source.")
    return public(query,"")
