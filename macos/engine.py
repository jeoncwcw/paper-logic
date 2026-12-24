"""One JSON request per task. Only the bundled library window can start these operations."""
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time
import urllib.error

HERE=Path(__file__).resolve().parent
BASE=HERE.parent
SKILL=(BASE if (BASE/"paper-logic").is_dir() else BASE/"skills")/"paper-logic"
sys.path[:0]=[str(HERE),str(SKILL/"scripts")]

import codex_models
import generate
import library
import live
import paper
from fieldbook import Notebook
from review import require
from tex_source import exhibit_text, excerpt_note, missing_inputs, source_id


def emit(**fields):
    try:
        print(json.dumps(fields,ensure_ascii=False,separators=(",",":")),flush=True)
    except BrokenPipeError:
        # The library may close while the background account check finishes.
        with open(os.devnull,"w") as sink:
            os.dup2(sink.fileno(),sys.stdout.fileno())
        raise SystemExit(0) from None


def progress(step,count,label,**detail):
    emit(event="progress",step=step,count=count,label=label,**detail)


def providers_path():
    home=Path.home()
    options=[home/".local/bin",Path("/opt/homebrew/bin"),Path("/usr/local/bin"),
             Path("/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin"),
             home/"Applications/ChatGPT.app/Contents/Resources/codex-cli/bin",
             Path("/Applications/Codex.app/Contents/Resources")]
    desktop=home/"Library/Application Support/Claude/claude-code"
    if desktop.is_dir():
        options.extend(x.parent for x in sorted(desktop.glob("*/*/claude.app/Contents/MacOS/claude"),
                                                key=lambda p:p.stat().st_mtime,reverse=True)[:1])
    paths=[*(str(x) for x in options if x.is_dir()),"/usr/bin","/bin","/usr/sbin","/sbin"]
    if "--browser" in sys.argv:
        paths=[p for p in os.get_exec_path() if os.path.isabs(p)]+paths
    os.environ["PATH"]=os.pathsep.join(dict.fromkeys(paths))


def account(agent):
    require(agent in live.AGENTS,"Choose Codex or Claude Code.")
    executable=shutil.which(agent)
    return live.cli_account(agent,executable) if executable else "missing"


def login(agent):
    require(agent in live.AGENTS,"Choose an installed CLI.")
    exe=shutil.which(agent)
    require(exe,"Install the provider's CLI first.")
    if live.intel_only(exe):
        return dict(state="account",agent=agent,connection="intelOnly")
    cmd=["login"] if agent=="codex" else ["auth","login"]
    # Only the unmodified provider CLI handles sign-in. No web view or credential capture.
    subprocess.run([exe,*cmd],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=300)
    return dict(state="account",agent=agent,connection=account(agent))


def inventory(*,passive=False):
    snapshot={}
    result=library.status(snapshot=snapshot,refresh=not passive)
    result["libraryTools"]="PAPER_LOGIC_TRIAL" not in os.environ
    if library.connected_preview():
        result["connectedPreview"]=True
    if result["state"]!="configured":
        return result
    items=[]
    result["preview"]="PAPER_LOGIC_TRIAL" in os.environ
    if not result["preview"] and not passive:
        prefs=library.preferences()
        result["analysisOptions"]=library.analysis_options(prefs)
        for field in ("publicLookup","provider","fullAnalysis"):
            if field in prefs:
                result[field]=prefs[field]
    shortcuts=not (passive or result["preview"]) and ("--browser" not in sys.argv or library.desktop_app())
    root=Path(result["folder"])
    result["trash"]=[dict(id=row["source_id"],key=str(folder.relative_to(root)),title=row["title"],
                           trashed=row["trashed"]) for folder,row in snapshot["trash"]]
    for folder,row in snapshot["books"]:
        sid=row["source_id"]
        report=folder/"report.html"
        ready=report.is_file()
        notes=highlights=0
        latest=None
        modified=(report if ready else folder/"source.json").stat().st_mtime
        try:
            rows,stamp=library.notebook_entries(folder,sid)
            modified=max(modified,stamp)
            # A comment on a colored passage is both a note and a highlight.
            highlights=sum(not x["text"] or bool(x["color"]) for x in rows)
            notes=sum(bool(x["text"]) for x in rows)
            if rows:
                latest=max(rows,key=lambda x:x["updated"])
                for name,limit in (("title",120),("quote",220),("text",260)):
                    latest[name]=latest[name][:limit]
        except library.NOTE_ERRORS:
            notes=None
        if ready and shortcuts:
            library.document(folder,row,base=root)
        items.append(dict(id=sid,key=str(folder.relative_to(root)),title=row["title"],
                          origin=source_name(row.get("source"),row.get("entry")),started=not ready and checkpoint(folder,sid),
                          mapOnly=ready and row.get("mapOnly") is True,reviewed=row.get("reviewed",0),
                          paragraphs=row.get("paragraphCount",0),authorReview=row.get("authorReview",False),
                          warnings=row.get("citationWarnings",0),
                          arxiv=row.get("arxiv"),notes=notes,highlights=highlights,latest=latest,
                          modified=int(modified*1000),ready=ready))
    result["items"]=sorted(items,key=lambda x:-x["modified"])
    if not items:
        try:
            art=paper.saved_report(BASE/"examples/moca4d/report.html")["figures"][0]
            mime="jpeg" if art.get("format")=="jpeg" else "png"
            result["sampleImage"]="data:image/"+mime+";base64,"+art["image"]
        except (ValueError,OSError,KeyError,IndexError):
            pass
    result["collections"]=snapshot["groups"] or []
    if snapshot["groups"] is None:
        result["collectionError"]="Could not read collections. Your papers are still available."
    return result


def reading_id(folder,source):
    """Address the exact saved copy without putting a private filename in browser history."""
    return hashlib.sha256((str(folder.resolve())+"\0"+source).encode()).hexdigest()[:32]


def locate(key=None,source=None,*,extend=False):
    root=library.home().parent
    matches=[(d,r) for d,r in library.inventory() if
             (key is None or str(d.relative_to(root))==key) and (source is None or r["source_id"]==source)]
    if not key and len(matches)>1:
        return dict(state="choose",candidates=[dict(title=r["title"],out=str(d),id=r["source_id"]) for d,r in matches])
    require(len(matches)==1,"Choose the matching paper in this library.")
    folder,row=matches[0]
    ready=(folder/"report.html").is_file()
    if extend:
        require(ready and row.get("mapOnly") and source==row["source_id"],
                "Choose a saved argument map to continue the paragraph analysis.")
    if ready and not extend:
        return library.saved(folder,row["title"],expected=row["source_id"],keep_bundle=True)
    return dict(state="review",out=str(folder),index=str(folder/"source.json"),
                source=row.get("source"),pdf=row.get("pdf"),arxiv=row.get("arxiv"),
                source_id=row["source_id"],title=row["title"])


def start(result,agent="auto",view=""):
    report=Path(result["report"])
    bundle=result.pop("_bundle",None) or paper.saved_report(report)
    book=Notebook(report.parent,bundle["doc"],report)
    run=live.start(report,bundle,"host" if "PAPER_LOGIC_TRIAL" in os.environ else "auto",book,preferred=agent)
    fragment=layout=""
    if isinstance(view,str) and re.fullmatch(r"(pdf|logic)/(?:s[0-9]{1,60})?",view):
        layout,view=view.split("/",1)
    token=r"[a-zA-Z0-9][a-zA-Z0-9_-]{3,95}"
    if isinstance(view,str) and re.fullmatch(rf"review|notes(?:/{token})?|conversations/{token}/{token}",view):
        fragment=view
    elif isinstance(view,str) and re.fullmatch(r"s[0-9]{1,60}(?:/note/[a-zA-Z0-9][a-zA-Z0-9_-]{3,95})?",view):
        sid=view.split("/")[0]
        if sid in book.sentences:
            fragment="paragraph/"+book.sentences[sid][0]+"/"+view
    if layout:
        fragment=layout+"/"+fragment
    return dict(state="reader",url=run["url"],fragment=fragment,title=result["title"],report=str(report),
                id=result["source_id"],key=str(report.parent.relative_to(library.home().parent)),reused=run["reused"])


def select(request):
    if "saved" in request:
        require(set(request)=={"op","saved"},"Choose a saved paper.")
        for folder,row in library.inventory():
            if (folder/"report.html").is_file() and reading_id(folder,row["source_id"])==request["saved"]:
                return library.saved(folder,row["title"],expected=row["source_id"],keep_bundle=True)
        raise ValueError("This reading moved. Choose the paper in your library.")
    if request.get("demo"):
        return library.resolve("Inside MoCA4D",source=BASE/"examples/moca4d/report.html")
    if request.get("key"):
        return locate(request["key"],request.get("id"),extend=request.get("extend") is True)
    title=request.get("title","").strip()
    if request.get("file"):
        path=Path(request["file"]).resolve(strict=True)
        ext=path.suffix.lower()
        if ext==".paperlogic":
            return library.reading_copy(path,request.get("importCopy"))
        if "PAPER_LOGIC_TRIAL" in os.environ:
            require(ext==".html","Choose a Paper Logic HTML report.")
        if ext==".html":
            title=paper.saved_report(path)["doc"]["title"]
        if ext==".pdf" and request.get("arxiv"):
            ident=request["arxiv"]
            require(library.ARXIV.fullmatch(ident) and path==library.home()/"downloads"/(ident.replace("/","-")+".pdf"),
                    "Choose the downloaded arXiv PDF again.")
            return library.prepare(title,path,title=title,arxiv=ident,confirm=request.get("analyze") or "")
        if ext==".pdf" and not title:
            import native_pdf
            return library.prepare("",path,title_reader=native_pdf.title,main=request.get("main"),
                                   confirm=request.get("analyze") or "")
        main=request.get("main")
        try:
            return library.resolve(title or path.stem,source=path,main=main,confirm=request.get("analyze") or "")
        except ValueError as error:
            if ext!=".zip" or not main or request.get("analyze"):
                raise
            choices=library.resolve(path.stem,source=path,confirm="")
            if choices.get("reason")!="zip":
                raise
            return dict(choices,failed=main,message=str(error)[:240])
    require(title,"Enter a paper title or choose a file.")
    if request.get("public") is True:
        require(library.preferences().get("publicLookup",True) is True,
                "Public search is off. Open Settings to allow searches on arXiv.")
        if request.get("discover") is True:
            return dict(state="choose",reason="arxiv",candidates=library.discover(title))
    result=library.resolve(title,online=request.get("public") is True,arxiv=request.get("arxiv") or None,projects=False)
    if result.get("error"):
        raise ValueError("Could not reach arXiv. Try again or choose a local PDF.")
    return result


def source_name(source,entry):
    name=Path(source).name if source else ""
    if name.lower().endswith(".zip") and entry:
        return name+" / "+entry
    return name or Path(entry or "").name


def checkpoint(folder,sid):
    # A lock directory or a cancelled first call is not a completed stage.
    return bool(folder and any((folder/".analysis"/sid).glob("*-v1-1.json")))


def saved_stages(folder,sid,total):
    if not folder:
        return {}
    base=folder/".analysis"/sid
    counts={}
    if base.is_dir() and base.resolve()==base:
        for path in base.glob("*-v1-1.json"):
            key=path.name.removesuffix("-v1-1.json")
            if re.fullmatch(r"claude|codex(?:-[a-f0-9]{16})?",key):
                for step in range(1,total+1):
                    file=base/f"{key}-v1-{step}.json"
                    if file.is_symlink() or not file.is_file():
                        break
                    counts[key]=step
    return counts


def model_options(model=None):
    choices=codex_models.options(model)
    return dict(**choices,runs={k:generate.run_key("codex",k) for k in choices["models"]})


def source_check(doc,source):
    """Offer the full indexed text on this device before any provider request."""
    sections=[]
    layout=paper.pdf_source.reading_layout(doc)
    credits=[]
    attached={}
    for eq in doc.get("displays",[]):
        if not eq.get("inline"):
            attached.setdefault(eq["after"],[]).append(eq["tex"])
    exhibits=doc.get("texExhibits",[])
    for f in exhibits:
        attached.setdefault(f["at"][0],[]).append(exhibit_text(f))
    for n,p in enumerate(doc["paragraphs"],1):
        item=layout.get(p["id"],{})
        if item.get("credit"):
            credits.append(n)
        section=item.get("section",p["section"])
        if not sections or sections[-1][0]!=section:
            sections.append([section,[]])
        text=" ".join(s["text"]+"".join("\n"+tex+"\n" for tex in attached.get(s["id"],[]))
                      for s in p["sentences"])
        if item.get("prefix"):
            text=text[len(item["prefix"]):] or text
        if item.get("before"):
            text=item["before"]+" "+text
        sections[-1][1].append(text)
    missing=missing_inputs(doc)
    return dict(sections=sections,credits=credits,origin=source_name(source,doc["main"]),fragment=bool(excerpt_note(doc)),excerpt=excerpt_note(doc),
                starts=[p["sentences"][0]["id"] for p in doc["paragraphs"]],
                pages=[p["sentences"][0]["line"] for p in doc["paragraphs"]] if doc["main"].lower().endswith(".pdf") else [],
                captions=len(exhibits),tables=sum("rows" in f for f in exhibits),
                missing=len(missing),names=[name[:90] for name in missing[:4]],
                unresolved=sum(s.startswith("Unresolved citation:") for s in doc.get("warnings",[])))


def build(request):
    cfg=library.status(refresh=False)
    if cfg["state"]!="configured":
        return cfg
    progress(0,1,"Searching arXiv…" if request.get("discover") else
             "Checking the selected arXiv paper…" if request.get("public") else "Looking for a saved reading")
    result=select(request)
    if result["state"]=="readingCopy":
        return result
    if result["state"]=="ready":
        return start(result,request.get("agent"),request.get("view",""))
    if result.get("reason")=="zip":
        result["archive"]=Path(result["file"]).name
        return result
    if result["state"] in ("choose","search"):
        choices=[]
        for r in result.get("candidates",[]):
            if isinstance(r,str):
                choices.append(dict(title=Path(r).name,file=r))
            elif "out" in r:
                f=Path(r["out"])
                if f.is_relative_to(Path(cfg["folder"])):
                    key=str(f.relative_to(cfg["folder"]))
                    choices.append(dict(title=r["title"],id=r.get("id"),key=key,detail="Library root" if key=="." else key))
                else:
                    choices.append(dict(title=r["title"],detail=f.name,file=str(f/"report.html")))
            elif r.get("arxiv"):
                choices.append(r)
        return dict(state="choose",candidates=choices,reason=result.get("reason"))
    if result["state"]=="verify":
        return dict(state="verify",title=result["candidate"]["title"],arxiv=result["candidate"]["arxiv"],file=result["pdf"])
    require(result["state"]=="review","No saved reading. Choose a PDF, LaTeX file or Overleaf ZIP.")
    require("PAPER_LOGIC_TRIAL" not in os.environ,"Choose a saved Paper Logic HTML report.")
    out=Path(result["out"]) if result.get("out") else None
    doc=result.get("_draft") or library.read(Path(result["index"]))
    require(doc["source_id"]==source_id(doc)==result["source_id"],"The paper changed. Choose the correct edition.")
    if "restoreRun" in request:
        # Earlier releases kept the map private until every paragraph passed.
        # Restore only the exact chosen edition. No login or model request.
        run=request["restoreRun"]
        sid=doc["source_id"]
        require(out and request.get("key")==str(out.relative_to(cfg["folder"])) and
                request.get("id")==sid and not request.get("extend") and not request.get("analyze") and
                isinstance(run,str) and run in saved_stages(out,sid,1),"Choose a saved analysis in this library.")
        with library.analysis_lock(sid):
            library.available(library.catalog().get(request["key"]) or {},sid)
            require(not (out/"report.html").exists(),"The reading is already available. Open it from your library.")
            options=dict.fromkeys([*library.ANALYSIS_DEFAULTS,"issues"],False)
            revision=None
            if result.get("pdf"):
                import native_pdf
                revision=native_pdf.stamp(result["pdf"])
            review=generate.generate(doc,out,None,None,
                lambda i,n,label:progress(i,n,"Checking saved analysis on this device"),
                options=options,restore_run=run)
            return finish_reading(doc,review,result,request.get("agent","auto"),revision)
    if request.get("analyze")!=result["source_id"]:
        payload,batches,_,abridged=generate.plan(doc,separate=True)
        saved=saved_stages(out,result["source_id"],1+len(batches))
        return dict(state="confirm",id=result["source_id"],title=result["title"],
                    key=str(out.relative_to(cfg["folder"])) if out else None,arxiv=result.get("arxiv"),
                    extend=request.get("extend") is True,
                    paragraphs=len(doc["paragraphs"]),steps=1+len(batches),pdf=doc["main"].lower().endswith(".pdf"),
                    sample=len(payload["paragraphs"]) if abridged else None,
                    check=source_check(doc,result.get("source")),resume=bool(saved),savedStages=saved)
    agent=request.get("agent","")
    require(agent in live.AGENTS,"Choose a provider before starting an analysis.")
    # A long paper can span a login change. Check at each actual send,
    # including retries, without touching an account for saved stages.
    def analyze(*args,**options):
        current=account(agent)
        if current!="connected":
            raise live.CheckAccount(current)
        return live.invoke(*args,**options)
    model=request.get("model",codex_models.selected()) if agent=="codex" else ""
    if model!="":
        codex_models.check(model,codex_models.catalog())
    if request.get("depth") in ("map","full"):
        try:
            with library.analysis_lock(doc["source_id"]):
                row=library.catalog().get(str(out.relative_to(library.home().parent)))
                if isinstance(row,dict):
                    library.available(row,doc["source_id"])
                return analyze_reading(request,result,doc,out,agent,model,analyze)
        except live.CheckAccount as error:
            return dict(state="account",agent=agent,connection=str(error))
    def report(step,count,label):
        progress(step,count,label,title=doc["title"],origin=source_name(result.get("source"),doc["main"]),model=model)
    if result.get("pdf"):
        import native_pdf
        revision=native_pdf.stamp(result["pdf"])
    try:
        result_review=generate.generate(doc,out,agent,shutil.which(agent),report,analyze,model=model)
    except live.CheckAccount as error:
        return dict(state="account",agent=agent,connection=str(error))
    report(1,1,"Verifying source links and saving the reader")
    return finish_reading(doc,result_review,result,agent,revision if result.get("pdf") else None)


def finish_reading(doc,result_review,result,agent,revision):
    bundle=paper.bundle_data(doc,result_review)
    if result.get("pdf"):
        import native_pdf
        native_pdf.exhibits(bundle,Path(result["pdf"]),result.get("source"),expected=revision)
    saved=library.publish(bundle,Path(result["index"]))
    if "--browser" not in sys.argv:
        library.document(Path(saved["out"]),doc)
    return start(saved,agent)


def analyze_reading(req,result,doc,out,agent,model,analyze):
    """Publish the verified map first. Each subsequent save is independently readable."""
    options=req.get("options")
    require(isinstance(options,dict) and set(options)==set(library.ANALYSIS_DEFAULTS)|{"issues"}
            and all(type(v) is bool for v in options.values()),"Review your analysis settings.")
    map_only=req["depth"]=="map"
    require(not req.get("extend") or not map_only,"Choose full analysis to continue a map.")
    sid=doc["source_id"]
    key=str(out.relative_to(library.home().parent))
    check=source_check(doc,result.get("source"))
    start_ms=lambda:int(time.time()*1000)
    state=dict(analysis=True,id=sid,key=key,title=doc["title"],origin=check["origin"],agent=agent,model=model,
               started=start_ms(),completed=0,resumed=0,reviewed=0,paragraphs=len(doc["paragraphs"]),available=False)
    existing=out/"report.html"
    previous=None
    if existing.is_file():
        previous=paper.saved_report(existing)
        require(previous["doc"]["source_id"]==sid and previous["review"].get("coverage")=="map",
                "The saved reading changed. Reopen it from the library.")
        prior=previous["review"]
        state.update(available=True,reviewed=len(prior["flow"]),
                     warnings=sum(bool(x.get("citationWarning")) for x in prior["checks"]))
        if (out/".analysis"/sid/(generate.run_key(agent,model)+"-v1-1.json")).is_file():
            # Resuming a saved map should not request a new overview simply
            # because defaults for future manuscripts have changed.
            prior_options=prior.get("analysisOptions",{})
            options={**options,**{k:prior_options.get(k,bool(prior[k])) for k in ("issues","checks","readingLinks")},
                     "terms":prior_options.get("terms",any(x.get("terms") for x in prior["claims"]))}
    state["authorReview"]=options["issues"]
    rows={}
    positions={p["id"]:i for i,p in enumerate(doc["paragraphs"],1)}
    by_sentence={s["id"]:positions[p["id"]] for p in doc["paragraphs"] for s in p["sentences"]}
    data=None
    _,_,_,abridged=generate.plan(doc,separate=True)
    revision=None
    if result.get("pdf"):
        import native_pdf
        revision=native_pdf.stamp(result["pdf"])

    def report(step,total,label):
        nonlocal check
        state["phaseStarted"]=start_ms()
        progress(step,total,label,**state,**({"manuscript":check} if check else {}))
        check=None

    def publish(review):
        nonlocal previous
        bundle=paper.bundle_data(doc,review)
        if previous and previous["figures"]:
            for name in ("exhibits","labels","exhibitNote","pdfHeadings"):
                if name in previous["review"]:
                    review[name]=previous["review"][name]
            if "pdfHeadings" in review:
                bundle["readingLayout"]=paper.pdf_source.reading_layout(doc,review["pdfHeadings"])
            bundle["figures"]=previous["figures"]
            paper.validate(doc,review)
            bundle["targets"]=paper.discussion.make_targets(doc,review)
        elif result.get("pdf"):
            native_pdf.exhibits(bundle,Path(result["pdf"]),result.get("source"),expected=revision)
        library.publish(bundle,Path(result["index"]))
        previous=bundle
        state["overview"]["takeaway"]=review["overview"].get("takeaway",review["summary"])
        state.update(available=True,reviewed=len(review["flow"]),
                     warnings=sum(bool(x.get("citationWarning")) for x in review["checks"]))

    def saved(number,total,part,reused):
        nonlocal data
        if number==1:
            data=part
            state.update(overview=dict(takeaway=(previous["review"]["overview"].get("takeaway") if previous else None) or part["takeaway"],
                         evidence=[dict(text=x["label"],p=by_sentence[x["at"][0]]) for x in part["evidence"]],
                         ideas=[dict(text=x["statement"],p=by_sentence[x["at"][0]]) for x in part["ideas"]]))
        else:
            rows.update({p["id"]:p for p in part["paragraphs"]})
            state["readings"]=[dict(p=positions[k],text=row["tldr"]) for k,row in rows.items()]
        if not part.get("partial"):
            state["completed"]=number
            state["resumed"]+=int(reused)
        if number<total or part.get("partial"):
            if not previous or len(rows)>state["reviewed"]:
                selected=sorted(rows.values(),key=lambda r:positions[r["id"]])
                publish(generate.assemble(doc,data,selected,abridged,map_only=True,options=options))

    review=generate.generate(doc,out,agent,shutil.which(agent),report,analyze,model=model,options=options,
                             map_only=map_only,saved=saved)
    report(state["completed"],state["completed"],"Saving the argument map" if map_only else "Saving the full reading")
    publish(review)
    return dict(state="analysisReady",mapOnly=map_only,**state)


def printed(req):
    """Read the confirmed library edition while generation runs in its own process."""
    import base64
    import pdf_pages
    result=dict(state="printed",token=req.get("token"))
    try:
        key=req.get("key")
        require("PAPER_LOGIC_TRIAL" not in os.environ and isinstance(key,str) and len(Path(key).parts)==2
                and Path(key).parent==Path("papers"),"Choose a library paper.")
        folder=library.home().parent/key
        require(folder.resolve()==folder and not (folder/"source.json").is_symlink(),"Paper moved.")
        doc=library.read(folder/"source.json")
        require(doc["source_id"]==req["id"],"The edition changed.")
        pdf=pdf_pages.source(folder,doc)
        if pdf:
            if req.get("page") is None:
                result["layout"]=pdf.layout()
            else:
                image=pdf.image(req["page"],req["width"],req.get("clip",()))
                result["png"]=base64.b64encode(image).decode("ascii")
    except (KeyError,TypeError,OSError,ValueError,RuntimeError,subprocess.SubprocessError):
        pass  # In particular, a page failure cannot interrupt the main job.
    return result


def dispatch(req):
    action=req.get("op")
    trial=library.trial()
    if action=="browser" and "--browser" not in sys.argv:
        # Available only to the app menu. Never give a paper permission to
        # discover other papers or to launch library operations.
        sys.path.insert(0,str(BASE))
        import reader
        address=reader.for_mac()
        return dict(state="browser",url=address or "",saved=reading_id(Path(req["report"]).parent,req["id"]))
    if trial:
        if action=="accounts":
            return dict(state="accounts",providers={})
        require(action in ("read","collection","library","findNotes"),"This action is unavailable in the offline preview.")
        if action=="read":
            require(not any(req.get(k) for k in ("public","arxiv","analyze")) and
                    (not req.get("file") or Path(req["file"]).suffix.lower() in (".html",".paperlogic")),
                    "The preview opens saved HTML reports and .paperlogic reading copies.")
    if action=="printed":
        return printed(req)
    if action=="findNotes":
        result=dict(state="noteMatches",token=req.get("token"))
        try:
            result.update(library.find_notes(req.get("query"),req.get("offset",0),
                                             ink=req.get("ink",""),collection=req.get("collection",""),
                                             conversations=req.get("conversations") is True))
        except library.NOTE_ERRORS:
            result["message"]="Could not search notes. Check your library folder and try again."
        return result
    if action in ("collection","trash"):
        handler=library.update_trash if action=="trash" else library.update_collection
        handler(req,refresh=False)
        return inventory()
    if action=="library":
        if type(req.get("observe")) is int:
            # A background refresh must never replace a pending import, start
            # an account check, or regenerate the library's files.
            result=dict(state="observed",observe=req["observe"])
            try:
                result["library"]=inventory(passive=True)
            except library.NOTE_ERRORS:
                pass
            return result
        return inventory()
    if action=="preference":
        changes={k:req[k] for k in ("publicLookup","provider","fullAnalysis",*library.ANALYSIS_DEFAULTS) if k in req}
        require(changes and all(type(v) is bool for k,v in changes.items() if k!="provider") and
                changes.get("provider","codex") in ("codex","claude"),"Choose a valid library preference.")
        try:
            library.save_preferences(**changes)
            return dict(state="preference")
        except (OSError,ValueError):
            return dict(state="preference",message="Could not save your settings. Check the settings folder before restarting.")
    if action=="accounts":
        providers={key:account(key) for key in live.AGENTS}
        return dict(state="accounts",providers=providers,
                    **(model_options() if providers["codex"]=="connected" else {}))
    if action=="model":
        try:
            return dict(state="model",**model_options(req["model"]))
        except (OSError,ValueError):
            return dict(state="model",message="Could not save this Codex model. Check the available models again.")
    if action=="login":
        return login(req["agent"])
    if action=="choose":
        path=Path(req["folder"]).expanduser()
        require(path.is_absolute(),"Enter the full path to a folder.")
        require(not path.is_file(),"This path points to a file. Choose a folder for your library.")
        library.configure(path)
        return inventory()
    if action=="useDefault":
        require(library.status()["state"]=="setup","The folder has already been selected.")
        library.configure(library.default_folder())
        return inventory()
    if action=="read":
        return build(req)
    if action=="visit":
        # A concurrent visit is always read-only with respect to analysis.
        require(req.get("key") and req.get("id"),"Select a saved reading.")
        result=locate(req["key"],req["id"])
        require(result["state"]=="ready","This reading is not saved yet.")
        return start(result,req.get("agent"),req.get("view",""))
    raise ValueError("Unknown library action.")


def main():
    os.umask(0o077)
    if "PAPER_LOGIC_TRIAL" not in os.environ:
        providers_path()
    import native_pdf
    native_pdf.setup(Path(sys.argv[2]) if sys.argv[1:2]==["--browser"] else None)
    if native_pdf.HELPER.is_file():
        live.pdf_pages.HELPER=native_pdf.HELPER
    # An app cancellation may terminate this job and its own CLI subprocess, never an existing reader.
    if os.name=="posix" and os.getpgrp()!=os.getpid():
        os.setpgrp()
    def cancel(*_):
        signal.signal(signal.SIGTERM,signal.SIG_IGN)
        os.killpg(os.getpgrp(),signal.SIGTERM)
        raise SystemExit(130)
    if os.name=="posix":
        signal.signal(signal.SIGTERM,cancel)
    req={}
    try:
        req=json.load(sys.stdin)
        answer=dispatch(req)
    except live.SignInRequired:
        answer=dict(state="error",message="Sign in to the provider CLI again, then retry this paper.")
    except subprocess.TimeoutExpired:
        answer=dict(state="error",message="The provider timed out. Completed sections are saved. Retry to continue.")
    except subprocess.CalledProcessError as exc:
        detail=str(exc.stderr or "").lower()
        issue="Your provider could not complete this request. Check the CLI version and account limits."
        if "quota" in detail or "usage limit" in detail or "rate limit" in detail:
            issue="The provider's usage limit was reached. Resume this paper when usage is available."
        answer=dict(state="error",message=issue)
    except (urllib.error.URLError,TimeoutError,ConnectionError):
        answer=dict(state="error",message="Could not download this paper. Try the public title again or choose a local PDF.")
    except (ValueError,OSError,RuntimeError,KeyError,TypeError,IndexError) as exc:
        answer=dict(state="error",message=str(exc)[:340] or "Could not open the paper.")
    if isinstance(req,dict) and req.get("depth") and req.get("analyze"):
        answer["analysis"]=True
    emit(event="result",**answer)


if __name__=="__main__":
    main()
