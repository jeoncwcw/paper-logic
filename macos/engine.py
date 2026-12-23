"""One JSON request per task. Only the bundled library window can start these operations."""
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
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
from tex_source import source_id


def emit(**fields):
    print(json.dumps(fields,ensure_ascii=False,separators=(",",":")),flush=True)


def progress(step,count,label):
    emit(event="progress",step=step,count=count,label=label)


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
    exe=shutil.which(agent)
    if not exe:
        return "missing"
    try:
        cmd=["login","status"] if agent=="codex" else ["auth","status"]
        result=subprocess.run([exe,*cmd],capture_output=True,text=True,timeout=12)
        if agent=="codex":
            output=(result.stdout+result.stderr).lower()
            if result.returncode or "not logged" in output:
                return "signedOut"
            return "connected" if "chatgpt" in output else "other"
        data=json.loads(result.stdout)
        if not data.get("loggedIn"):
            return "signedOut"
        method=str(data.get("authMethod","")).casefold()
        return "connected" if method in ("claude.ai","claudeai","oauth") or (not method and data.get("subscriptionType")) else "other"
    except (OSError,ValueError,subprocess.SubprocessError):
        return "unknown"


def login(agent):
    require(agent in live.AGENTS,"Choose an installed CLI.")
    exe=shutil.which(agent)
    require(exe,"Install the provider's CLI first.")
    cmd=["login"] if agent=="codex" else ["auth","login"]
    # Only the unmodified provider CLI handles sign-in. No web view or credential capture.
    subprocess.run([exe,*cmd],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=300)
    return dict(state="account",agent=agent,connection=account(agent))


def inventory():
    result=library.status()
    if result["state"]!="configured":
        return result
    items=[]
    shortcuts=("--browser" not in sys.argv or library.desktop_app())
    for folder,row in library.inventory():
        sid=row["source_id"]
        if not isinstance(sid,str) or len(sid)!=16 or any(c not in "0123456789abcdef" for c in sid):
            continue
        report=folder/"report.html"
        ready=report.is_file()
        file=folder/".paper-logic"/sid/"notebook.json"
        notes=0
        modified=(report if ready else folder/"source.json").stat().st_mtime
        if file.is_file() and file.resolve()==file and file.stat().st_size<32*1024*1024:
            try:
                records=library.read(file)
                if records.get("source")==sid:
                    notes=sum(x["kind"]=="note" for x in records["items"])
                    modified=max(modified,file.stat().st_mtime)
            except (OSError,ValueError,TypeError,KeyError):
                notes=None
        if ready and shortcuts:
            library.document(folder,row)
        items.append(dict(id=sid,key=str(folder.relative_to(result["folder"])),title=row["title"],
                          notes=notes,modified=int(modified*1000),ready=ready))
    result["items"]=sorted(items,key=lambda x:-x["modified"])
    return result


def locate(key=None,source=None):
    root=library.home().parent
    matches=[(d,r) for d,r in library.inventory() if
             (key is None or str(d.relative_to(root))==key) and (source is None or r["source_id"]==source)]
    require(len(matches)==1,"Choose the matching paper in this library.")
    folder,row=matches[0]
    if (folder/"report.html").is_file():
        result=library.saved(folder,row["title"])
        require(result["source_id"]==row["source_id"],"The reading changed. Refresh your library.")
        return result
    return dict(state="review",out=str(folder),index=str(folder/"source.json"),
                source=row.get("source"),pdf=row.get("pdf"),arxiv=row.get("arxiv"),
                source_id=row["source_id"],title=row["title"])


def start(result,agent="auto"):
    report=Path(result["report"])
    bundle=paper.saved_report(report)
    book=Notebook(report.parent,bundle["doc"],report)
    run=live.start(report,bundle,"auto",book,preferred=agent)
    return dict(state="reader",url=run["url"],title=result["title"],report=str(report),
                id=result["source_id"],reused=run["reused"])


def select(request):
    if request.get("demo"):
        return library.resolve("Inside MoCA4D",source=BASE/"examples/moca4d/report.html")
    if request.get("key"):
        return locate(request["key"],request.get("id"))
    title=request.get("title","").strip()
    if request.get("file"):
        path=Path(request["file"]).resolve(strict=True)
        ext=path.suffix.lower()
        if ext==".paperlogic":
            require(path.stat().st_size<=512,"Invalid Paper Logic shortcut.")
            data=library.read(path)
            require(data.get("paperLogic")==1 and isinstance(data.get("source"),str),"Invalid shortcut.")
            return locate(source=data["source"])
        if ext==".html":
            title=paper.saved_report(path)["doc"]["title"]
        if ext==".pdf" and request.get("arxiv"):
            ident=request["arxiv"]
            require(library.ARXIV.fullmatch(ident) and path==library.home()/"downloads"/(ident.replace("/","-")+".pdf"),
                    "Choose the downloaded arXiv PDF again.")
            return library.prepare(title,path,title=title,arxiv=ident)
        if ext==".pdf" and not title:
            import native_pdf
            title=native_pdf.title(path)
        return library.resolve(title or path.stem,source=path)
    require(title,"Enter a paper title or choose a file.")
    return library.resolve(title,online=request.get("public") is True,arxiv=request.get("arxiv") or None,projects=False)


def build(request):
    cfg=library.status(refresh=False)
    if cfg["state"]!="configured":
        return cfg
    progress(0,1,"Looking for a saved reading")
    result=select(request)
    if result["state"]=="ready":
        return start(result,request.get("agent"))
    if result["state"] in ("choose","search"):
        choices=[]
        for r in result.get("candidates",[]):
            if isinstance(r,str):
                choices.append(dict(title=Path(r).name,file=r))
            elif "out" in r:
                f=Path(r["out"])
                if f.is_relative_to(Path(cfg["folder"])):
                    choices.append(dict(title=r["title"],key=str(f.relative_to(cfg["folder"])),detail=f.name))
                else:
                    choices.append(dict(title=r["title"],detail=f.name,file=str(f/"report.html")))
            elif r.get("arxiv"):
                choices.append(r)
        return dict(state="choose",candidates=choices,reason=result.get("reason"))
    if result["state"]=="verify":
        return dict(state="verify",title=result["candidate"]["title"],arxiv=result["candidate"]["arxiv"],file=result["pdf"])
    require(result["state"]=="review","No saved reading. Choose a PDF, LaTeX file or Overleaf ZIP.")
    out=Path(result["out"])
    doc=library.read(Path(result["index"]))
    require(doc["source_id"]==source_id(doc)==result["source_id"],"The paper changed. Choose the correct edition.")
    if request.get("analyze")!=result["source_id"]:
        steps=1+len(generate.stages(generate.inputs(doc["paragraphs"])))
        return dict(state="confirm",id=result["source_id"],title=result["title"],
                    key=str(out.relative_to(cfg["folder"])),arxiv=result.get("arxiv"),
                    paragraphs=len(doc["paragraphs"]),steps=steps,pdf=doc["main"].lower().endswith(".pdf"),
                    resume=(out/".analysis"/result["source_id"]).is_dir())
    agent=request.get("agent","")
    require(agent in live.AGENTS,"Choose a provider before starting an analysis.")
    current=account(agent)
    if current!="connected":
        return dict(state="account",agent=agent,connection=current)
    model=request.get("model",codex_models.selected()) if agent=="codex" else ""
    if model!="":
        codex_models.check(model,codex_models.catalog())
    result_review=generate.generate(doc,out,agent,shutil.which(agent),progress,model=model)
    progress(1,1,"Verifying source links and saving the reader")
    bundle=paper.bundle_data(doc,result_review)
    if result.get("pdf"):
        import native_pdf
        native_pdf.exhibits(bundle,Path(result["pdf"]),result.get("source"))
    saved=library.publish(bundle,Path(result["index"]))
    if "--browser" not in sys.argv:
        library.document(Path(saved["out"]),doc)
    return start(saved,agent)


def dispatch(req):
    action=req.get("op")
    if action=="library":
        return inventory()
    if action=="accounts":
        providers={key:account(key) for key in live.AGENTS}
        return dict(state="accounts",providers=providers,
                    **(codex_models.options() if providers["codex"]=="connected" else {}))
    if action=="model":
        try:
            return dict(state="model",**codex_models.options(req["model"]))
        except (OSError,ValueError):
            return dict(state="model",message="Could not save this Codex model. Check the available models again.")
    if action=="login":
        return login(req["agent"])
    if action=="choose":
        library.configure(Path(req["folder"]))
        return inventory()
    if action=="useDefault":
        require(library.status()["state"]=="setup","The folder has already been selected.")
        library.configure(Path.home()/"Documents"/"Paper Logic")
        return inventory()
    if action=="read":
        return build(req)
    raise ValueError("Unknown library action.")


def main():
    os.umask(0o077)
    providers_path()
    import native_pdf
    native_pdf.setup(Path(sys.argv[2]) if sys.argv[1:2]==["--browser"] else None)
    # An app cancellation may terminate this job and its own CLI subprocess, never an existing reader.
    if os.name=="posix" and os.getpgrp()!=os.getpid():
        os.setpgrp()
    def cancel(*_):
        signal.signal(signal.SIGTERM,signal.SIG_IGN)
        os.killpg(os.getpgrp(),signal.SIGTERM)
        raise SystemExit(130)
    if os.name=="posix":
        signal.signal(signal.SIGTERM,cancel)
    try:
        answer=dispatch(json.load(sys.stdin))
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
    emit(event="result",**answer)


if __name__=="__main__":
    main()
