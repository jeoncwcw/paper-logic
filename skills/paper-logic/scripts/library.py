"""Resolve a paper name locally, then optionally get a public arXiv preprint."""
import hashlib
import json
import os
import re
import secrets
import sys
import tempfile
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import pdf_source
from fieldbook import (ANNOTATION, COLORS, Notebook, atomic, excerpt_match, exhibit_names, identifier,
                       locked, quote, regular, scalar, source_mark)
from review import require
from tex_source import ChooseMain, excerpt_note, extract, missing_inputs, paper_title, source_id, visible_tex

ARXIV = re.compile(r"(?:\d{4}\.\d{4,5}|[A-Za-z][A-Za-z.-]*/\d{7})(?:v[1-9]\d*)?")
LIMIT = 100 * 1024 * 1024
PROFILE = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}")
ANALYSIS_DEFAULTS=dict(readingOrder=False,transitions=False,terms=False,readingLinks=False,checks=True)


def analysis_options(prefs):
    return {k:prefs.get(k,default) is True for k,default in ANALYSIS_DEFAULTS.items()}


def connected_preview():
    # This switch comes from the build or the local launcher, never the web view.
    return os.environ.get("PAPER_LOGIC_PREVIEW")=="1" and "PAPER_LOGIC_TRIAL" not in os.environ


def preview_root():
    base={"darwin":"Library/Application Support","win32":"AppData/Local"}.get(sys.platform,".local/share")
    return Path.home()/base/"Paper Logic Preview"/"Workspace"


def browser_command():
    if connected_preview():
        return "python3 tools/lab.py preview --browser"
    if "PAPER_LOGIC_TRIAL" not in os.environ:
        return "python3 reader.py"
    profile=Path(os.environ["PAPER_LOGIC_TRIAL"]).name
    if not PROFILE.fullmatch(profile):
        return ""
    return "python3 tools/lab.py trial"+(" --profile "+profile if profile!="default" else "")


def norm(text):
    return "".join(c for c in unicodedata.normalize("NFKC",text).casefold() if c.isalnum())


def match(query, title):
    """Do not turn an arbitrary substring or a single fuzzy result into an identity."""
    if norm(query) == norm(title):
        return 2
    prefix = re.split(r"\s*[:：—–]\s*|\s+-\s+",title,maxsplit=1)[0]
    return int(len(norm(query))>=3 and norm(query)==norm(prefix))


def settings():
    if connected_preview():
        root=preview_root()
        require(not root.parent.is_symlink() and not root.is_symlink(),"Choose a local Preview workspace.")
        return root/"settings.json"
    return (home() if os.environ.get("PAPER_LOGIC_HOME") else Path.home()/".paper-logic")/"settings.json"


def trial():
    """Both preview launchers use a separate, explicitly marked local directory."""
    if connected_preview():
        # Keep HOME for the user's own provider CLIs. No keys or profiles are copied.
        os.environ.pop("PAPER_LOGIC_HOME",None)
        return False
    if "PAPER_LOGIC_TRIAL" not in os.environ:
        return False
    base=Path(os.environ["PAPER_LOGIC_TRIAL"])
    marker=base/".paper-logic-trial"
    require(base.is_absolute() and base==base.resolve() and base.name and
            not marker.is_symlink() and marker.is_file() and marker.stat().st_size<128 and
            marker.read_text().strip()=="Paper Logic offline trial" and
            all((base/p).is_dir() and not (base/p).is_symlink() for p in ("Home","Papers")),
            "Open this preview beside its trial library. Run tools/lab.py to set it up.")
    os.environ.update(HOME=str(base/"Home"),USERPROFILE=str(base/"Home"),PAPER_LOGIC_HOME=str(base/"Papers"))
    return True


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


def check_preview_folder(path):
    if not connected_preview():
        return
    live=Path.home()/".paper-logic"/"settings.json"
    if live.is_file():
        raw=read(live).get("folder")
        if raw:
            released=Path(raw).resolve()
            require(not path.is_relative_to(released) and not released.is_relative_to(path),
                    "Choose a separate folder for Preview. Import a saved report to read a copy here.")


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
    path=Path(data["folder"])
    check_preview_folder(path)
    return path


def status(*,refresh=True,recent="",snapshot=None):
    folder = location()
    if folder is None:
        return dict(state="setup",suggested=str(default_folder()))
    if not folder.is_dir() or folder.resolve()!=folder:
        return dict(state="unavailable",folder=str(folder))
    override=bool(os.environ.get("PAPER_LOGIC_HOME"))
    installed=desktop_app()
    offered=not override and preferences().get("offered",False)
    info=dict(state="configured",folder=str(folder),override=override,
              app=str(installed) if installed else None)
    if refresh or snapshot is not None:
        store=home()
        with locked(store/".library.lock"):
            trash=[]
            books=list(inventory(trash=trash))
            try:
                groups=_read_collections(store/"collections.json")
            except ValueError:
                groups=None
            if snapshot is not None:
                snapshot.update(books=books,groups=groups,trash=trash)
            if refresh:
                offered=library_page(info,offered,recent,books,groups)
    info["offer_app"]=sys.platform=="darwin" and not (installed or offered or override)
    return info


def desktop_app():
    if sys.platform=="darwin" and "PAPER_LOGIC_TRIAL" not in os.environ:
        name="Paper Logic Preview" if connected_preview() else "Paper Logic"
        for base in (Path.home()/"Applications",Path("/Applications")):
            app=base/(name+".app")
            if (app/"Contents/MacOS"/name).is_file():
                return app


def offered():
    require(not os.environ.get("PAPER_LOGIC_HOME"), "Unset PAPER_LOGIC_HOME to change preferences.")
    save_preferences(offered=True)
    return status()


def default_folder():
    return preview_root()/"Papers" if connected_preview() else Path.home()/"Documents"/"Paper Logic"


def configure(path):
    require(not os.environ.get("PAPER_LOGIC_HOME"), "Unset PAPER_LOGIC_HOME to change the saved folder.")
    root = path.expanduser().absolute()
    check_preview_folder(root.resolve())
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


def _valid_row(row):
    return (isinstance(row,dict) and _collection_id(row.get("source_id"))
            and isinstance(row.get("title"),str) and row["title"].strip()
            and isinstance(row.get("names"),list) and row["names"]
            and all(isinstance(s,str) for s in row["names"])
            and (not row.get("arxiv") or isinstance(row["arxiv"],str)))


def _collection_name(value):
    require(isinstance(value,str),"Enter a collection name.")
    name=unicodedata.normalize("NFC"," ".join(value.split()))
    require(0<len(name)<=80 and name.isprintable(),"Use a collection name of 1 to 80 visible characters.")
    return name


def _collection_id(value):
    return isinstance(value,str) and re.fullmatch("[a-f0-9]{16}",value)


def _validate_collections(rows):
    require(isinstance(rows,list),"Expected a list of collections.")
    ids,names=set(),set()
    for group in rows:
        require(isinstance(group,dict) and group.keys()=={"id","name","papers"}
                and _collection_id(group["id"]) and group["id"] not in ids,"Invalid collection.")
        ids.add(group["id"])
        name=_collection_name(group["name"])
        key=" ".join(unicodedata.normalize("NFKC",name).casefold().split())
        require(name==group["name"] and key not in names,"A collection with this name already exists.")
        names.add(key)
        papers=group["papers"]
        require(isinstance(papers,list) and all(map(_collection_id,papers))
                and len(set(papers))==len(papers),"Invalid collection membership.")


def _read_collections(path):
    def unique(fields):
        data=dict(fields)
        require(len(data)==len(fields),"Duplicate collection field.")
        return data
    try:
        regular(path)
        if not path.exists():
            return []
        require(path.stat().st_size<=4_000_000,"Oversized collection index.")
        data=json.loads(path.read_text(encoding="utf-8"),object_pairs_hook=unique)
        require(isinstance(data,dict) and data.keys()=={"format","collections"}
                and type(data["format"]) is int and data["format"]==1,"Unknown collection format.")
        _validate_collections(data["collections"])
        return data["collections"]
    except (OSError,ValueError,RecursionError):
        raise ValueError("Cannot read collections.json. The file was left unchanged. Your papers are still available.") from None


def collections():
    """Membership follows an edition across folder moves and library copies."""
    return _read_collections(home()/"collections.json")


def _verified(folder,sid):
    path=folder/"source.json"
    if not path.is_file():
        path=folder/"report.html"
    require(path.stat().st_size<=LIMIT,"Choose a paper up to 100 MiB.")
    doc=saved_source(folder)
    return isinstance(doc,dict) and doc.get("source_id")==sid==source_id(doc)


def _local_edition(root,sid):
    """Verify only the requested local edition. Catalog labels and paths are not proof of identity."""
    return any(row.get("source_id")==sid and folder.is_relative_to(root) and _verified(folder,sid)
               for folder,row in inventory())


def update_collection(req,*,refresh=True):
    """Edit only the membership index under the same lock as the library catalog."""
    fields={"create":{"name","source"},"rename":{"collection","name","originalName"},
            "delete":{"collection","originalName"},"add":{"collection","source"},"remove":{"collection","source"}}
    action=req.get("action") if isinstance(req,dict) else None
    require(isinstance(action,str) and action in fields and req.get("op","collection")=="collection"
            and req.keys()<=fields[action]|{"action","op"},"Choose a valid collection action.")
    store=home()
    path=store/"collections.json"
    with locked(store/".library.lock"):
        rows=_read_collections(path)
        if action=="create":
            group=dict(id=secrets.token_hex(8),name=_collection_name(req.get("name")),papers=[])
            rows.append(group)
        else:
            group=next((row for row in rows if row["id"]==req.get("collection")),None)
            require(group and req.get("originalName",group["name"])==group["name"],
                    "This collection changed. Refresh the library and try again.")
        if action=="rename":
            group["name"]=_collection_name(req.get("name"))
        elif action=="delete":
            rows.remove(group)
        elif action in ("add","remove") or "source" in req:
            sid=req.get("source")
            require(_collection_id(sid) and _local_edition(store.parent,sid),"Choose a paper in this library.")
            members=group["papers"]
            if action=="remove":
                if sid in members:
                    members.remove(sid)
            elif sid not in members:
                members.append(sid)
        _validate_collections(rows)
        text=json.dumps(dict(format=1,collections=rows),ensure_ascii=False,indent=2)+"\n"
        require(len(text.encode())<=4_000_000,"The collection index is full.")
        if not path.exists() or path.read_bytes()!=text.encode():
            atomic(path,text)
    if refresh:
        status()  # Refresh the managed Markdown index after releasing its lock.
    return rows


def parent_name(doc, name):
    """An excerpt's credit can name a different, longer publication."""
    edition=doc.get("edition")
    if not isinstance(edition,dict) or match(name,doc["title"]):
        return False
    title,ident=edition.get("title"),edition.get("arxiv")
    return bool(isinstance(title,str) and match(name,title) or
                isinstance(ident,str) and ARXIV.fullmatch(ident) and
                re.sub(r"v\d+$","",name)==re.sub(r"v\d+$","",ident))


def pdf_fingerprint(doc):
    if isinstance(doc,dict) and isinstance(doc.get("files"),dict):
        main=doc.get("main")
        if isinstance(main,str) and main.lower().endswith(".pdf"):
            return doc["files"].get(main)


def remember(folder, doc, alias="", **extra):
    store = home()
    with locked(store/".library.lock"):
        data = catalog()
        key = str(folder.resolve().relative_to(store.parent))
        old = data.get(key,{})
        if key in data and not _valid_row(old):
            return  # Recover from the reading itself. Preserve the damaged row for repair.
        # Correcting a PDF transcript changes the review ID but not its publication.
        main = doc.get("main","")
        digest = pdf_fingerprint(doc)
        same_pdf = digest and old.get("pdf_digest")==digest
        row = old.copy() if old.get("source_id")==doc["source_id"] or same_pdf else {}
        if digest:
            row["pdf_digest"] = digest
        arxiv = extra.get("arxiv",row.get("arxiv",""))
        names = {*row.get("names",[]), alias, doc["title"], arxiv, re.sub(r"v\d+$","",arxiv)}
        names = sorted(t for t in names if t and not parent_name(doc,t))
        row.update(title=doc["title"], names=names, source_id=doc["source_id"], **extra)
        if main:
            row["entry"]=main
        if row != old:
            data[key] = row
            atomic(store/"library.json",json.dumps(data, ensure_ascii=False, indent=2)+"\n")


def paper_folder(doc,*,create=True):
    """Reserve one readable directory per manuscript. A revision keeps its own notes."""
    store = home()
    base = store.parent/"papers"
    require(not base.is_symlink(), "Invalid papers directory.")
    if create:
        base.mkdir(mode=0o700,exist_ok=True)
    title = doc.get("title") or "Paper"
    prefix = re.split(r"\s*[:：]\s*",title,maxsplit=1)[0]
    label = prefix if 3<=len(prefix)<=24 else title
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+'," ",label)
    name = " ".join(name.split())[:54].strip(" .") or "Paper"
    with locked(store/".library.lock"):
        data=catalog()
        for row in data.values():
            if isinstance(row,dict):
                available(row,doc["source_id"])
        for suffix in (""," "+doc["source_id"][:8]," "+doc["source_id"]):
            folder = base/(name+suffix)
            if folder.is_symlink():
                continue
            index = folder/"source.json"
            if not folder.exists():
                if not create:
                    continue
                folder.mkdir(mode=0o700)
                atomic(index,json.dumps(doc,ensure_ascii=False,indent=2)+"\n")
                return folder
            if index.is_file() and not index.is_symlink():
                existing = read(index)
                if existing.get("source_id")==doc["source_id"]==source_id(existing):
                    return folder
    if create:
        raise ValueError("Choose a distinct paper folder. Existing files were preserved.")


def summary(folder, doc, **extra):
    if extra.get("state")=="review":
        missing=missing_inputs(doc)
        if missing:
            extra.update(missing_inputs=missing[:20],missing_count=len(missing))
        if excerpt_note(doc):
            extra["source_note"]=excerpt_note(doc)
    return dict(out=str(folder), title=doc["title"], source_id=doc["source_id"],
                paragraphs=len(doc["paragraphs"]),
                sentences=sum(len(p["sentences"]) for p in doc["paragraphs"]), **extra)


def saved(folder, query, *, focus=True, filename="report.html", expected=None, keep_bundle=False):
    from paper import saved_report, write_bundle
    report = folder/filename
    regular(report)
    bundle = saved_report(report)
    doc = bundle["doc"]
    require(expected is None or expected==doc["source_id"],
            "This folder contains a different edition. Use Add paper to select its report.html. The original notes were left in place.")
    root=home().parent
    external=not folder.resolve().is_relative_to(root)
    # A renamed export is a single file. Its neighbors can belong to other
    # papers. Previews also import a single file and never read private notes.
    detached=filename!="report.html" or external and ("PAPER_LOGIC_TRIAL" in os.environ or connected_preview())
    if not detached and not external:
        row=catalog().get(str(folder.resolve().relative_to(root)))
        if isinstance(row,dict):
            available(row,doc["source_id"])
    if not detached and (folder/"source.json").exists():
        indexed = read(folder/"source.json")
        require(indexed.get("source_id")==doc["source_id"]==source_id(indexed),
                "Saved report and source.json differ. Check the manuscript version before resuming.")
    previous=None
    if external or detached:
        if not detached:
            previous=Notebook(folder,doc,report)
        folder=paper_folder(doc)
        report=folder/"report.html"
        # Rebuild from validated data. Never copy executable scripts or session credentials.
        with locked(folder/".import.lock"):
            if report.exists():
                return saved(folder,query,expected=doc["source_id"],keep_bundle=keep_bundle)
            if previous:
                previous.read()
            write_bundle(bundle,folder,archive=True)
    book=Notebook(folder,doc,report)
    extra=book.connect(previous)
    remember(folder,doc,query,mapOnly=bundle["review"].get("coverage")=="map",
             reviewed=len(bundle["review"]["flow"]),paragraphCount=len(doc["paragraphs"]),
             citationWarnings=sum(bool(x.get("citationWarning")) for x in bundle["review"]["checks"]),
             authorReview=bundle["review"].get("analysisOptions",{}).get("issues",bool(bundle["review"]["issues"])))
    if desktop_app():
        extra["document"]=document(folder,doc)
    if focus:
        status(recent=(doc["source_id"],folder))
    if keep_bundle:
        extra["_bundle"]=bundle
    images={f["index"] for f in bundle["figures"]}
    count=sum(e.get("pageImage",i) in images for i,e in enumerate(bundle["review"].get("exhibits",[])))
    return summary(folder, doc, state="ready", report=str(report),
                   reviewed=len(bundle["review"]["flow"]), figures=count,**extra)


def document(folder,doc,*,base=None):
    """The Finder shortcut contains only an edition ID. It cannot request a path or command."""
    if base is None:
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


def inventory(*,trash=None):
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
            if not _valid_row(row):
                if not report.is_file():
                    continue
                row=describe(folder)
                if not _valid_row(row):
                    continue
            elif not report.is_file() and not source.is_file():
                continue
            if row.get("trashed"):
                if trash is not None:
                    trash.append((folder,row))
                continue
            yield folder,row


def analysis_lock(sid):
    require(_collection_id(sid),"Select a saved edition.")
    return locked(home()/(".analysis-"+sid+".lock"),busy="This paper is being analyzed. Wait for it to finish or cancel it first.")


def available(row,sid):
    require(not (row.get("trashed") and row.get("source_id")==sid),
            "This paper is in Trash. Open Library and choose Trash to restore it.")


def update_trash(req,*,refresh=True):
    """Change one copy's visibility. Resolve its key from inventory, never as an input path."""
    store=home()
    sid,key,action=req.get("id"),req.get("key"),req.get("action")
    require(req.keys()<={"op","action","key","id","folder"} and req.get("op","trash")=="trash"
            and req.get("folder",str(store.parent))==str(store.parent) and action in ("move","restore")
            and _collection_id(sid) and isinstance(key,str),"Choose a paper in this library.")
    with analysis_lock(sid),locked(store/".library.lock"):
        trash=[]
        active=list(inventory(trash=trash))
        papers=active if action=="move" else trash
        found=next(((d,row) for d,row in papers if str(d.relative_to(store.parent))==key and row["source_id"]==sid),None)
        require(found,"The library changed. Refresh it and choose the paper again.")
        folder,row=found
        require(_verified(folder,sid),"The saved edition changed. Check its source before trying again.")
        data=catalog()
        require(key not in data or data[key]==row,"Check the library index before changing this paper.")
        if action=="move":
            row["trashed"]=int(time.time()*1000)
        else:
            row.pop("trashed")
        data[key]=row
        atomic(store/"library.json",json.dumps(data,ensure_ascii=False,indent=2)+"\n")
    if refresh:
        status()


INK = re.compile(r"(?:mark|pin):("+"|".join(COLORS.values())+r"):")


def notebook_entries(folder,sid,*,conversations=False,anchors=False):
    """Read only the fields needed for library previews. Never follow a moved notebook."""
    require(_collection_id(sid),"Unknown edition.")
    file=folder/".paper-logic"/sid/"notebook.json"
    if not file.exists():
        return [],0
    require(file.resolve()==file and file.is_file() and file.stat().st_size<=32*1024*1024,"Check notebook.")
    records=read(file)
    require(records.get("source")==sid and records.get("format")==1 and isinstance(records["items"],list),
            "Check notebook.")
    rows=[]
    names=None
    for x in records["items"]:
        answer=conversations and x["kind"]=="answer"
        if not answer and x["kind"]!="note":
            continue
        require(type(x["updated"]) is int and 0<x["updated"]<=2**53-1
                and re.fullmatch("s[0-9]{1,60}",x["sid"]),"Check notebook.")
        row=dict(id=identifier(x["id"]),sid=x["sid"],updated=x["updated"])
        target=scalar(x.get("target",""),240)
        if anchors:
            row["_anchor"]=target
        if target.startswith("figure:"):
            row["exhibit"]=True
            if anchors:
                if names is None:
                    names=exhibit_names(folder,sid)
                row["label"]=names.get(":".join(target.split(":")[:2]),"")
        if answer:
            row.update(thread=identifier(x["thread"]),question=scalar(x["question"],2400,True),
                       answer=scalar(x["text"],2400,True),selection=scalar(x.get("excerpt",""),1200))
        else:
            text=scalar(x["text"],24000,True)
            mark=target.startswith("mark:")
            color=INK.match(target)
            row.update(title=scalar(x.get("title",""),240),color=color[1] if color else "",
                       text="" if mark else text,quote=text if mark else scalar(x.get("excerpt",""),1200))
            if "reviewer" in x:
                row["review"]=scalar(x["reviewer"]["text"],2000,True)
        rows.append(row)
    return rows,file.stat().st_mtime


NOTE_ERRORS=(OSError,ValueError,TypeError,KeyError,AttributeError,RecursionError)

_PUNCTUATION=str.maketrans("‘’“”‐‑–—−∘","''\"\"-----°")
_UNITS={r"^\circ":"°",r"^{\circ}":"°",r"\geq":"≥",r"\leq":"≤",r"\pm":"±",r"\times":"×",
        "$":"",r"\(":"",r"\)":"",r"\[":"",r"\]":""}
_TOKENS=re.compile(r"\^(?:\\circ(?![a-zA-Z])|\{\\circ\})|\\(?:(?:geq|leq|pm|times)(?![a-zA-Z])|[()\[\]])| ?[=≤≥±] ?|.")


def _search_key(s):
    return unicodedata.normalize("NFKC",s).translate(_PUNCTUATION).casefold().replace("i\u0307","i")


def _note_span(text,term):
    """Prefer source notation. Keep the raw span when matching a displayed unit."""
    folded=_search_key(text)
    pos=folded.find(term)
    if pos>=0:
        end=pos+len(term)
        if len(folded)==len(text):
            return pos,end
        width=0
        for index,c in enumerate(text):
            start=width
            width+=len(_search_key(c))
            if start<=pos<width:
                pos=index
            if width>=end:
                return pos,index+1
    if not re.search(r"[$\\=≤≥±]",text):
        return None
    # Only pay for an offset map for the math fallback.
    parts=[]
    offsets=[]
    term=re.sub(r" ?([=≤≥±]) ?",r"\1",term)
    for m in _TOKENS.finditer(text):
        raw=m[0]
        word=_search_key(_UNITS.get(raw,raw.strip() if len(raw)>1 else raw))
        parts.append(word)
        offsets.extend([m.span()]*len(word))
    at="".join(parts).find(term)
    if at>=0:
        return offsets[at][0],offsets[at+len(term)-1][1]


def _nearby(words,info):
    """A few words on either side of this occurrence, without partial TeX commands."""
    before,after=info["before"],info["after"].replace(r"\,","\u202f")
    left=re.search(r"(?:[\w-]+[ (,]+){0,3}$",before.rsplit(words,1)[-1])[0]
    right=re.match(r"[),.!?]*(?: +(?:\$[^$]+\$[.,]?|[\w-][^ \t\n{}$\\~]*)(?= |$)){0,5}",after.split(words,1)[0])[0]
    return ("…" if left!=before or len(before)==56 else "")+left+words+right+("…" if right!=after or len(after)==56 else "")


def find_notes(query,offset=0,*,conversations=False,ink="",collection=""):
    """Private, on-demand search. Include saved Q&A only when explicitly selected."""
    from heapq import nsmallest
    def clean(s):
        return " ".join(unicodedata.normalize("NFC",s).split())
    require(ink in ("","all",*COLORS.values()),"Choose a highlight color.")
    require(not ink or conversations is not True,"Search conversations separately from highlights.")
    term=_search_key(clean(scalar(query,256,not ink)))
    require(type(offset) is int and offset>=0,"Choose a valid result offset.")
    members=None
    if collection!="":
        require(_collection_id(collection),"Choose a collection.")
        members=next((set(g["papers"]) for g in collections() if g["id"]==collection),None)
        require(members is not None,"Choose a current collection.")
    root=home().parent
    skipped=0
    total=0
    limit=30
    def results():
        nonlocal skipped,total
        for folder,paper in inventory():
            if members is not None and paper["source_id"] not in members:
                continue
            if not (folder/"report.html").is_file():
                continue
            try:
                notes,_=notebook_entries(folder,paper["source_id"],conversations=conversations is True,anchors=True)
            except NOTE_ERRORS:
                skipped+=1
                continue
            for row in notes:
                if ink and (not row.get("color") or ink not in ("all",row["color"])):
                    continue
                fields=("question","answer","selection","label") if "thread" in row else ("title","text","quote","review","label")
                if not term:
                    fields=("quote","text")
                for field in fields:
                    if not row.get(field):
                        continue
                    s=clean(row[field])
                    span=_note_span(s,term) if term else (0,0)
                    if not span:
                        continue
                    pos,finish=span
                    a,b=max(0,pos-70),min(len(s),finish+95 if term else 185)
                    total+=1
                    detail=(dict(kind="conversation",thread=row["thread"]) if "thread" in row else
                            dict(kind="note" if row["text"] else "highlight",color=row["color"]))
                    if row.get("exhibit"):
                        detail["exhibit"]=True
                        if row.get("label"):
                            detail["label"]=row["label"]
                    if row["_anchor"]:
                        detail["_anchor"]=(row["_anchor"],row.get("quote") or row.get("selection",""))
                    snippet=("…" if a else "")+s[a:b]+("…" if b<len(s) else "")
                    if field=="label" and row.get("quote"):
                        snippet=row["quote"][:185]
                    yield dict(**detail,source=paper["source_id"],key=str(folder.relative_to(root)),paper=paper["title"],
                               id=row["id"],sid=row["sid"],updated=row["updated"],field=field,match=s[pos:finish],
                               snippet=snippet)
                    break
    rows=nsmallest(offset+limit,results(),key=lambda x:(-x["updated"],x["key"],x["id"]))[offset:]
    # Match the labels in the reader. Resolve only the displayed page of
    # results. Never load a full illustrated report just for a position.
    locations={}
    for hit in rows:
        target,words=hit.pop("_anchor",("",""))
        key=hit["key"]
        if key not in locations:
            locations[key]={}
            try:
                path=root/key/"source.json"
                regular(path)
                if path.is_file() and path.stat().st_size<=LIMIT:
                    doc=read(path)
                    if doc["source_id"]==hit["source"]==source_id(doc):
                        wanted={r["sid"] for r in rows if r["key"]==key}
                        locations[key]={s["id"]:(p["id"],i,j,s["text"]) for i,p in enumerate(doc["paragraphs"],1)
                                        for j,s in enumerate(p["sentences"],1) if s["id"] in wanted}
            except NOTE_ERRORS:
                pass  # Older exports without a valid index keep the sentence ID.
        position=locations[key].get(hit["sid"])
        if position:
            hit["pid"],hit["paragraph"],hit["sentence"],text=position
            mark=source_mark(text,ANNOTATION.fullmatch(target),words)
            info=excerpt_match(text,mark,words) if mark and mark["last"]==hit["sid"] else None
            if info:
                hit["occurrence"]={k:info[k] for k in ("index","total")}
                # Only add nearby words when browsing colors. Text search
                # matches and displays the saved selection alone.
                if not term and len(words)<=90:
                    hit["snippet"]=_nearby(words,info)
                    hit["match"]=words
    return dict(matches=rows,total=total,offset=offset,limit=limit,skipped=skipped)


def library_page(info,offered,recent,books,groups):
    """Only the typed bookmarks in our header can influence a new session."""
    from collections import Counter
    from hashlib import sha256
    root=Path(info["folder"])
    def copy_id(folder):
        return sha256(folder.relative_to(root).as_posix().encode()).hexdigest()[:16]
    copy=""
    if isinstance(recent,tuple):
        recent,folder=recent
        copy=copy_id(folder)
    header=(r"<!-- Paper Logic library v1 app=(pending|done) recent=([a-f0-9]{16}|-) -->\n"
            r"(?:<!-- Saved copy ([a-f0-9]{16}) -->\n)?")
    end="<!-- End Paper Logic library -->"
    for name in ("Paper Logic.md","Paper Logic Library.md",".paper-logic/Library.md"):
        path=root/name
        if path.is_symlink() or (path.exists() and (not path.is_file() or path.stat().st_size>32*1024*1024)):
            continue
        old=path.read_bytes() if path.exists() else b""
        tail=b"\n\n## Personal notes\n\n"
        if path.exists():
            mark=re.match(header.encode(),old)
            if not mark or end.encode() not in old:
                continue
            offered=offered or mark[1]==b"done"
            if not recent:
                recent,copy=mark[2].decode(),(mark[3] or b"").decode()
            tail=old.partition(end.encode())[2]
        break
    else:
        return offered
    done=offered or bool(info["app"])
    app="The Mac app is installed." if info["app"] else (
        "The Mac app is optional. Setup will not ask again." if done else "The Mac app is optional.")
    entries,by_source=[],{}
    copies=Counter(r["source_id"] for _,r in books)
    for folder,row in books:
        sid=row["source_id"]
        title=" ".join(row["title"].split())
        report=folder/"report.html"
        if not report.is_file():
            by_source.setdefault(sid,[]).append(quote(title)+" (analysis pending)")
            continue
        def link(label,target):
            url=urllib.parse.quote(target.relative_to(root).as_posix())
            return f"[{quote(label)}]({url})"
        key=str(folder.relative_to(root))
        parts=[link(title+(" / "+key if copies[sid]>1 else ""),report)]
        by_source.setdefault(sid,[]).append(parts[0])
        notes=folder/".paper-logic"/sid/"notes.md"
        visible=folder/"Notes.md"
        if visible.is_file() and not visible.is_symlink():
            marker=f"<!-- Paper Logic {sid} -->\n".encode()
            with visible.open("rb") as src:
                if src.read(len(marker))==marker:
                    notes=visible
        if notes.is_file() and notes.resolve()==notes:
            parts.append(link("Notes and conversations",notes))
        selected=sid==recent and (copy_id(folder)==copy if copy else copies[sid]==1)
        if selected:
            info["resume"]=dict(title=title,source_id=sid,report=str(report),key=key)
            copy=copy_id(folder)
        entries.append((not selected,title.casefold()," / ".join(parts)))
    info["memory"]=str(path)
    last=info.get("resume",{}).get("source_id","-")
    mark=f"<!-- Paper Logic library v1 app={'done' if done else 'pending'} recent={last} -->"
    if last!="-":
        mark+=f"\n<!-- Saved copy {copy} -->"
    lines=[mark,"# Paper Logic",app+" Open a saved title in the app or either skill to continue with the same notebook.",
           "## Saved papers"]
    # Keep the generated section small even with thousands of long titles
    # in many overlapping collections. The personal section stays byte-for-byte.
    budget=3_990_000
    for other,_,row in sorted(entries):
        line="- "+("**Continue** / " if not other else "")+row
        budget-=len(line.encode())+2
        if budget<0:
            lines.append(f"Open the library to see all {len(entries)} papers.")
            break
        lines.append(line)
    if not entries:
        lines.append("Your first saved reading will appear here.")
    if groups is None:
        lines.append("Collections could not be read. The saved papers above remain available.")
    if groups:
        lines.append("## Collections")
        links={sid:" / ".join(rows) for sid,rows in by_source.items()}
        for group in groups:
            section=["### "+quote(group["name"])]
            for sid in group["papers"]:
                line="- "+links.get(sid,"Edition unavailable")
                budget-=len(line.encode())+1
                if budget<0:
                    break
                section.append(line)
            budget-=len(section[0].encode())+22
            if budget<0:
                lines.append("Open the library to see all collections.")
                break
            lines.extend([section[0],"\n".join(section[1:]) or "No papers yet."])
    lines.extend(["Paper links open offline copies. Add your own text under Personal notes.",end])
    text="\n\n".join(lines).encode()+tail
    if old!=text and len(text)<=32*1024*1024:
        atomic(path,text.decode("utf-8"))
    return done


def saved_source(folder):
    path=folder/"source.json"
    if path.exists():
        return read(path)
    from paper import saved_report
    return saved_report(folder/"report.html")["doc"]


def describe(folder):
    try:
        doc=saved_source(folder)
        return dict(title=doc["title"],source_id=doc["source_id"],names=[doc["title"]],pdf_digest=pdf_fingerprint(doc))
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
                # Older versions could learn a folder name as an alias. Check
                # those secondary matches before reopening a partial reading.
                if not match(query,row["title"]) and parent_name(saved_source(folder),query):
                    continue
                hits.append(((score,(folder/"report.html").is_file()),folder,row))
        best=max((s for s,_,_ in hits),default=None)
        return [(f,r) for s,f,r in hits if s==best]
    trash=[]
    found=select(inventory(trash=trash))
    if found or not projects:
        return found
    hidden={d for d,_ in trash}
    return select((f,describe(f)) for f in workspace()
                  if f.resolve() not in hidden and (f/"report.html").is_file() and not (f/"report.html").is_symlink())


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
                    title = paper_title(visible_tex(p.read_text(encoding="utf-8")))
                    if title and len(title)<=1000:
                        score = max(score,match(query,title))
                except (OSError, ValueError):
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


def arxiv_id(query):
    """Parse the public identifier locally. Never send a pasted link's query or fragment."""
    value=re.sub(r"(?i)^arxiv:\s*", "",query)
    link=re.fullmatch(r"(?i)(?:https?://)?(?:www\.|export\.)?arxiv\.org/(?:abs|pdf|html)/([^?#]+)(?:[?#].*)?",value)
    if link:
        value=link[1].rstrip("/")
    value=value.removesuffix(".pdf")
    return value if ARXIV.fullmatch(value) else ""


def search(query, identifier="", *, keywords=False):
    phrase='ti:"'+query.replace('"'," ")+'"'
    if keywords and not identifier:
        words=list(dict.fromkeys(re.findall(r"[^\W_]+",query.casefold())))
        if 2<=len(words)<=8:
            phrase+=' OR ('+' AND '.join('ti:"'+word+'"' for word in words)+')'
    args = {"id_list":identifier} if identifier else {"search_query":phrase}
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
    feed=ET.fromstring(raw)
    require(feed.tag.split("}")[-1]=="feed","Unexpected arXiv response.")
    for row in feed.findall("{*}entry"):
        ident = row.findtext("{*}id","").split("/abs/")[-1]
        title = " ".join(row.findtext("{*}title","").split())
        require("/api/errors" not in ident,"arXiv could not process this search.")
        if ARXIV.fullmatch(ident) and title:
            authors = [x.findtext("{*}name","") for x in row.findall("{*}author")]
            rows.append(dict(arxiv=ident,title=title,year=row.findtext("{*}published","")[:4],authors=authors[:3]))
            if len(authors)>3:
                rows[-1]["moreAuthors"]=True
    return rows


def public_title(query):
    require(not re.search(r"(?:^[/~.]|://|[\\@]|\.(?:tex|pdf|zip|html?|paperlogic)(?:$|[?#])|^(?:arxiv:|arxiv\.org/))",query,re.I),
            "Enter a title or arXiv ID, or choose a local file.")


def discover(query):
    """List metadata first, even for an exact match. Download only the chosen edition."""
    query=" ".join(query.strip(' "“”').split())
    require(norm(query) and len(query)<=500,"Enter a title, keywords or an arXiv ID (up to 500 characters).")
    ident=arxiv_id(query)
    if not ident:
        public_title(query)
    try:
        rows=search(query,ident,keywords=True)
    except (OSError,ValueError,ET.ParseError) as exc:
        if isinstance(exc,urllib.error.HTTPError) and exc.code in (429,503):
            raise ValueError("arXiv is busy. Try again in a minute or choose a file.") from exc
        raise ValueError("Could not search arXiv. Check your connection and try again, or choose a file.") from exc
    if ident:
        return [r for r in rows if ident in (r["arxiv"],re.sub(r"v\d+$","",r["arxiv"]))]
    return sorted(rows,key=lambda r:match(query,r["title"]),reverse=True)


def reopen(hits,query):
    if len(hits)==1:
        folder,doc=hits[0]
        return saved(folder,query,expected=doc["source_id"])
    if hits:
        return dict(state="choose",candidates=[dict(title=d["title"],out=str(f),id=d["source_id"]) for f,d in hits])


def reopen_tex(doc,query):
    """Re-use a finished reading across moves or new optional index metadata."""
    # A title alone cannot distinguish versions. Keep the entire project file
    # map, all text, citations, positions and equations in the comparison.
    if not doc.get("files",{}).get(doc["main"]):
        return
    def content(index):
        return {k:v for k,v in index.items() if k not in ("source_id","warnings","texExhibits")}
    current=content(doc)
    exact,prior=[],[]
    for folder,row in inventory():
        if row["title"]!=doc["title"] or not (folder/"report.html").is_file():
            continue
        if row.get("pdf_digest") or row.get("entry",doc["main"])!=doc["main"]:
            continue
        try:
            index=saved_source(folder)
            if not isinstance(index,dict) or index.get("source_id")!=row["source_id"] or content(index)!=current:
                continue
            if source_id(index)!=row["source_id"]:
                continue
        except NOTE_ERRORS:
            continue
        dest=exact if doc["source_id"]==row["source_id"] else prior
        dest.append((folder,row))
    return reopen(exact or prior,query)


def retain_pdf(pdf,doc):
    """Keep a private local edition. Downloads and library imports already live here."""
    if not pdf or pdf.stat().st_size>LIMIT:
        return
    companion=None if pdf_fingerprint(doc) else pdf_source.digest(pdf)
    digest=companion or pdf_fingerprint(doc)
    if not _collection_id(digest) or pdf.is_relative_to(home()):
        return companion
    try:
        import shutil
        base=home()/"originals"
        require(not base.is_symlink(),"Invalid original PDF folder.")
        base.mkdir(mode=0o700,exist_ok=True)
        cached=base/(digest+".pdf")
        regular(cached)
        if not cached.exists():
            with tempfile.TemporaryDirectory(dir=base) as temp:
                tmp=Path(temp)/"copy.pdf"
                shutil.copyfile(pdf,tmp)
                tmp.chmod(0o600)
                if pdf_source.digest(tmp)==digest:
                    os.replace(tmp,cached)
    except (OSError,ValueError):
        pass  # A verified source file still works without a cache.
    return companion


def reopen_pdf(path,query):
    """Retain the original transcript and its anchors across renames and extractor updates."""
    hits=[]
    digest=None
    trash=[]
    for folder,row in inventory(trash=trash):
        if not row.get("pdf_digest") or not (folder/"report.html").is_file():
            continue
        if digest is None:
            digest=pdf_source.digest(path)
        if row["pdf_digest"]!=digest:
            continue
        record=describe(folder)
        if record and record["pdf_digest"]==digest and _valid_row(record):
            hits.append((folder,record))
    if not hits:
        for _,row in trash:
            if row.get("pdf_digest"):
                digest=digest or pdf_source.digest(path)
                if row["pdf_digest"]==digest:
                    available(row,row["source_id"])
    result=reopen(hits,query)
    if len(hits)==1 and result and result.get("report"):
        # Re-selecting the same edition repairs a missing original. Never
        # reassociate a different version by file name or title alone.
        folder=Path(result["report"]).parent
        doc=saved_source(folder)
        if pdf_fingerprint(doc)==digest:
            retain_pdf(path,doc)
            row=catalog().get(str(folder.relative_to(home().parent)),{})
            if not row.get("pdf") or not Path(row["pdf"]).is_file():
                remember(folder,doc,query,pdf=str(path))
    return result


def reading_copy(path,confirm=None):
    """Open an ID-only shortcut or inspect a private copy before importing it."""
    from paper import saved_data, saved_report, write_bundle
    regular(path)
    require(0<path.stat().st_size<=LIMIT,"Choose a reading copy up to 100 MiB.")
    raw=path.read_bytes()
    copy=json.loads(raw)
    require(isinstance(copy,dict) and type(copy.get("paperLogic")) is int,"Choose a Paper Logic file.")
    if copy["paperLogic"]==1:
        sid=copy.get("source")
        require(confirm is None and len(raw)<=512 and set(copy)=={"paperLogic","source"} and
                isinstance(sid,str) and re.fullmatch("[0-9a-f]{16}",sid),"Invalid Paper Logic shortcut.")
        trash=[]
        matches=[(f,row) for f,row in inventory(trash=trash) if row["source_id"]==sid and (f/"report.html").is_file()]
        if not matches:
            for _,row in trash:
                available(row,sid)
        require(matches,"This shortcut needs the original library. Export a reading copy there to bring the paper and notes here.")
        if len(matches)>1:
            return dict(state="choose",candidates=[dict(title=row["title"],out=str(f),id=sid) for f,row in matches])
        folder,row=matches[0]
        return saved(folder,row["title"],expected=sid)
    require(copy["paperLogic"]==2 and isinstance(copy.get("report"),dict)
            and isinstance(copy.get("notebook"),dict),"Choose a Paper Logic reading copy.")
    bundle=saved_data(copy["report"])
    doc=bundle["doc"]
    root=home().parent
    incoming=Notebook(root,doc).validated(copy["notebook"])
    rows=incoming["items"]
    require(len(json.dumps(incoming,ensure_ascii=False,indent=2).encode())<32*1024*1024 and
            all(max(x["created"],x["updated"])<=253402300799999 for x in rows),"Check the size and dates of this notebook.")
    targets={str(f.relative_to(root)):f for f,row in inventory()
             if row["source_id"]==doc["source_id"] and (f/"report.html").is_file()}
    # Consent applies only to the inspected bytes and this particular destination.
    digest=hashlib.sha256(raw).hexdigest()
    choices={hashlib.sha256(f"{digest}\n{root}\n{key}".encode()).hexdigest():key for key in targets or [""]}
    if confirm is None:
        notes=[x["target"] for x in rows if x["kind"]=="note"]
        marks=sum(t.startswith("mark:") for t in notes)
        annotated=sum(t.startswith("pin:") and bool(INK.match(t)) for t in notes)
        return dict(state="readingCopy",title=doc["title"],source_id=doc["source_id"],
                    entries=len(rows),answers=sum(x["kind"]=="answer" for x in rows),
                    notes=len(notes)-marks,highlights=marks+annotated,annotated=annotated,
                    reviews=sum(x["kind"]=="review" for x in rows),
                    choices=[dict(folder=key,token=token) for token,key in choices.items()])
    require(isinstance(confirm,str) and confirm in choices,"The file or destination changed. Open the reading copy again.")
    folder=targets.get(choices[confirm]) or paper_folder(doc)
    report=folder/"report.html"
    with locked(folder/".import.lock"):
        regular(report)
        if (folder/"source.json").exists():
            require(read(folder/"source.json")==doc,"This folder contains another edition. Its notes were left in place.")
        if report.exists():
            require(saved_report(report)["doc"]==doc,"The saved paper changed. Its notes were left in place.")
        else:
            require(not any((folder/name).exists() for name in ("review.json","report.md","diagram.mmd")),
                    "This folder already has a review. Finish that reading before importing a copy.")
            write_bundle(bundle,folder,archive=True)
        Notebook(folder,doc,report).restore(incoming,merge=True)
    return saved(folder,doc["title"],expected=doc["source_id"])


def prepare(query, path, *, arxiv="", title="", pdf=None, main=None, confirm=None, title_reader=None):
    path = path.expanduser().resolve(strict=True)
    ext = path.suffix.lower()
    require(main is None or ext==".zip" and isinstance(main,str) and main.strip(),"Use --main with a ZIP source.")
    if ext in (".html",".htm"):
        return saved(path.parent,query,filename=path.name)
    if ext==".paperlogic":
        return reading_copy(path,confirm)
    require(path.is_file() and ext in (".tex",".zip",".pdf"), "Choose a TeX, Overleaf ZIP or PDF source.")
    if ext==".pdf":
        require(path.stat().st_size<=LIMIT, "PDF exceeds 100 MiB.")
        known_pdf=reopen_pdf(path,query)
        if known_pdf:
            return known_pdf
        if title_reader:
            title=title_reader(path)
        doc = pdf_source.transcript(path,title or front_title(path,query) or query)
        pdf = path
    else:
        try:
            doc = extract(path,main)
        except ChooseMain as error:
            return dict(state="choose",reason="zip",file=str(path),candidates=error.entries)
        if not doc["title"]:
            doc["title"]=query or path.stem
            doc["source_id"]=source_id(doc)
        if not pdf and path.with_suffix(".pdf").is_file():
            pdf = path.with_suffix(".pdf")
    if pdf:
        pdf = pdf.expanduser().resolve(strict=True)
        require(pdf.suffix.lower()==".pdf" and pdf.is_file(), "Expected a companion PDF.")
    if ext!=".pdf" and not confirm:
        previous=reopen_tex(doc,query)
        if previous:
            if pdf and previous.get("report"):
                folder=Path(previous["report"]).parent
                saved_doc=saved_source(folder)
                old=catalog().get(str(folder.relative_to(home().parent)),{}).get("companion_digest")
                # Re-selecting a verified project can restore a missing PDF.
                # A different compilation never replaces an existing one.
                if saved_doc and (not old or old==pdf_source.digest(pdf)):
                    digest=retain_pdf(pdf,saved_doc)
                    if digest:
                        remember(folder,saved_doc,query,pdf=str(pdf),companion_digest=digest)
            return previous
    # The library inspects an import before accepting it. Re-read on Analyze
    # and show a new preview if the underlying manuscript has changed.
    folder=paper_folder(doc,create=confirm is None or confirm==doc["source_id"])
    meta = dict(source=str(path),pdf=str(pdf) if pdf else None)
    if arxiv:
        meta["arxiv"] = arxiv
    if confirm is not None and confirm!=doc["source_id"]:
        if folder and (folder/"report.html").exists():
            return saved(folder,query,expected=doc["source_id"])
        return dict(state="review",source_id=doc["source_id"],title=doc["title"],_draft=doc,
                    out=str(folder) if folder else None,**meta)
    index = folder/"source.json"
    companion=retain_pdf(pdf,doc)
    remember(folder,doc,query,companion_digest=companion,**meta)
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
        row=catalog().get(str(folder.relative_to(home().parent)))
        if isinstance(row,dict):
            available(row,doc["source_id"])
        if (folder/"report.html").exists():
            from paper import saved_report
            regular(folder/"report.html")
            require(saved_report(folder/"report.html")["doc"]["source_id"]==doc["source_id"],
                    "A different edition occupies this folder. Import the revised manuscript separately.")
        write_bundle(bundle,folder,archive=True)
    return saved(folder,doc["title"])


def find_saved(query):
    return resolve(query,only_saved=True)


def resolve(query, *, source=None, pdf=None, main=None, online=False, arxiv=None, only_saved=False,projects=True,confirm=None):
    current=status(refresh=False)
    if current["state"]!="configured":
        return current
    query = " ".join(query.strip(" \t\r\n\"“”").split())
    require(norm(query) and len(query)<=500, "Supply a paper title or an arXiv ID.")
    if source:
        return prepare(query,source,pdf=pdf,main=main,confirm=confirm)
    require(main is None,"Use --main with --source and a project ZIP.")
    require(pdf is None, "Use --pdf with a local --source.")
    ident = arxiv or arxiv_id(query)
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
            return saved(folder,query,focus=not only_saved,expected=row["source_id"])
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
    public_title(query)
    return public(query,"")
