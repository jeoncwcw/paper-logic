#!/usr/bin/env python3
"""Build an isolated local preview, run checks or prepare a reader trial. Never publishes."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
sys.path.insert(0,str(ROOT/"skills/paper-logic/scripts"))
import library
import live
import paper
from fieldbook import atomic,locked,regular


def trial_root():
    # Keep observations and generated apps out of source checkouts.
    base={"darwin":"Library/Application Support","win32":"AppData/Local"}.get(sys.platform,".local/share")
    return Path.home()/base/"Paper Logic Preview"


def seed(path):
    """Refresh only unmodified generated sample files. Keep notes and user edits."""
    bundle=paper.saved_report(path)
    doc=bundle["doc"]
    folder=library.paper_folder(doc)
    stamp=folder/".trial-sample"
    def signature():
        state=sha256()
        for file in ("report.html","report.md","diagram.mmd","source.json","review.json","crossref.json"):
            item=folder/file
            regular(item)
            if item.exists():
                state.update(file.encode())
                state.update(sha256(item.read_bytes()).digest())
        return state.hexdigest()
    with locked(folder/".import.lock"):
        regular(stamp)
        report=folder/"report.html"
        regular(report)
        version=live.edition(bundle,"host")
        if stamp.exists():
            previous,_,files=stamp.read_text().partition(" ")
            if files!=signature():
                print("Keeping edited trial files in",folder)
                return
            if previous==version:
                return
        elif any((folder/name).exists() for name in ("report.html","report.md","review.json","diagram.mmd","crossref.json")):
            print("Keeping existing files in",folder)
            return
        paper.write_bundle(bundle,folder,archive=True)
        atomic(stamp,version+" "+signature())
    library.remember(folder,doc)


def workspace(name,root=ROOT):
    if not library.PROFILE.fullmatch(name):
        raise ValueError("Use a short profile name with letters, digits, dashes or underscores.")
    base=trial_root()/name
    for path in (base.parent,base):
        if path.is_symlink():
            raise ValueError("Choose a local trial folder.")
        path.mkdir(mode=0o700,exist_ok=True,parents=True)
    base=base.resolve()
    marker=base/".paper-logic-trial"
    if not any(base.iterdir()):
        marker.write_text("Paper Logic offline trial\n",encoding="utf-8")
        for folder in ("Home","Papers"):
            (base/folder).mkdir(mode=0o700)
    os.environ["PAPER_LOGIC_TRIAL"]=str(base)
    library.trial()
    for sample in ("demo","moca4d"):
        seed(root/"examples"/sample/"report.html")
    library.status()
    return base


def notes(root=ROOT):
    folder=root/"private"
    if folder.is_symlink():
        raise ValueError("Use a local directory for private observations.")
    folder.mkdir(exist_ok=True,mode=0o700)
    path=folder/"ux-notes.md"
    if path.is_symlink():
        raise ValueError("Use a regular file for observations.")
    if not path.exists():
        with path.open("x",encoding="utf-8") as f:
            f.write("""# Paper Logic reader trials

Keep this file private. Use sample papers and anonymous participant codes.
Ask permission before taking notes. Write down the observed behavior first.
Score each task as independent, helped, blocked or untested.

| Build | Profile | Window and input | Task | First action | Outcome | What happened | Retest |
| --- | --- | --- | --- | --- | --- | --- | --- |
""")
    print("Private observations",path)
    print("Offline worksheet",ROOT/"docs"/"reader-trial.html")


def mac(base,launch,*,connected=False):
    if sys.platform!="darwin":
        raise ValueError("The native preview requires a Mac. Use trial for the browser.")
    import build_mac
    name=build_mac.PRODUCT+" Preview.app"
    mode="connected" if connected else True
    app=base/name
    if app.is_symlink():
        raise ValueError("Choose a new trial profile.")
    if app.exists():
        info=plistlib.loads((app/"Contents/Info.plist").read_bytes())
        if (not info.get("PaperLogicPreview") or not info.get("PaperLogicLocalBuild")
                or info.get("CFBundleIdentifier")!=build_mac.info(mode)["CFBundleIdentifier"]):
            raise ValueError("This folder contains another app. Choose a new profile.")
        subprocess.run(["/usr/bin/codesign","--verify","--strict","--deep",app],check=True)
        if str(app/"Contents/MacOS") in subprocess.check_output(["/bin/ps","-axo","comm="],text=True):
            raise ValueError("Quit the preview to rebuild it, or use another profile.")
    with tempfile.TemporaryDirectory(dir=base,prefix=".stage-") as tmp:
        stage=Path(tmp)
        build_mac.build(None,stage,local=True,preview=mode)
        previous=stage/"Previous.app"
        if app.exists():
            app.rename(previous)
        try:
            (stage/name).rename(app)
        except OSError:
            if previous.exists():
                previous.rename(app)
            raise
    print("Mac preview",app)
    if launch:
        subprocess.run(["/usr/bin/open",app],check=True)


def preview(folder=None):
    """Keep Preview's reader, settings and notebook independent of the release."""
    if "PAPER_LOGIC_TRIAL" in os.environ:
        raise ValueError("Exit the offline trial before opening the connected Preview.")
    os.environ["PAPER_LOGIC_PREVIEW"]="1"
    library.trial()
    if folder is not None or library.location() is None:
        library.configure(folder or library.default_folder())
    return library.home().parent


def reflow(folder,pdf=None):
    """Refresh generated reader files in Preview without rewriting source anchors or notes."""
    if "PAPER_LOGIC_TRIAL" in os.environ:
        raise ValueError("Choose a saved paper in the connected Preview library.")
    os.environ["PAPER_LOGIC_PREVIEW"]="1"
    library.trial()
    papers=library.home().parent/"papers"
    folder=folder.expanduser().resolve()
    if folder.parent!=papers:
        raise ValueError("Choose one paper folder inside the current Preview library.")
    report=folder/"report.html"
    regular(report)
    original=paper.saved_report(report)
    doc=original["doc"]
    gate=folder/".analysis"/doc["source_id"]
    if gate.is_dir() and gate.resolve()!=gate:
        raise ValueError("Choose an unredirected paper folder.")
    with locked(gate/".generation.lock" if gate.is_dir() else folder/".reflow.lock"), locked(folder/".import.lock"):
        bundle=paper.saved_report(report)
        if (bundle!=original or library.read(folder/"source.json")!=doc or
                library.read(folder/"review.json")!=original["review"]):
            raise ValueError("The saved analysis changed or has local edits. Keep this copy.")
        if pdf:
            sys.path.insert(0,str(ROOT/"macos"))
            import native_pdf
            native_pdf.setup(Path.home()/"Applications/Paper Logic Preview.app/Contents/Helpers/PaperPDF")
            native_pdf.refresh_layout(bundle,pdf.expanduser())
        if paper.saved_data(bundle)!=bundle:
            raise ValueError("Could not verify the updated layout.")
        changes={report:paper.viewer(bundle)}
        if bundle["review"]!=original["review"]:
            changes[folder/"review.json"]=json.dumps(bundle["review"],ensure_ascii=False,indent=2)+"\n"
            md=folder/"report.md"
            regular(md)
            if md.exists() and md.read_text()==paper.markdown(doc,original["review"],original["meta"]):
                changes[md]=paper.markdown(doc,bundle["review"],bundle["meta"])
        backups=trial_root()/"Backups"
        backups.mkdir(mode=0o700,parents=True,exist_ok=True)
        backup=Path(tempfile.mkdtemp(dir=backups,prefix=doc["source_id"]+"-"))
        for file in changes:
            shutil.copy2(file,backup/file.name)
        try:
            for file,text in changes.items():
                atomic(file,text)
            if paper.saved_report(report)!=bundle:
                raise ValueError("Could not verify the refreshed reader.")
        except BaseException:
            for file in changes:
                atomic(file,(backup/file.name).read_text())
            raise
        print("Updated",report,"\nPrevious files",backup)


def browser_tools():
    cache={"darwin":"Library/Caches","win32":"AppData/Local"}.get(sys.platform,".cache")
    return Path.home()/cache/"Paper Logic Preview"


def check(web,native=False,webkit=False):
    env=dict(os.environ,PYTHONDONTWRITEBYTECODE="1")
    for key in ("PAPER_LOGIC_TRIAL","PAPER_LOGIC_HOME","COMPACT","SHOTS","ENGINE","AXE"):
        env.pop(key,None)
    def run(*args,engine="chrome"):
        print("Checking",engine if args[0]!=sys.executable else "core",*args[1:3],flush=True)
        subprocess.run(args,cwd=ROOT,env=dict(env,ENGINE=engine),check=True)
    with tempfile.TemporaryDirectory(prefix="paper-logic-check-") as temp:
        env.update(HOME=temp,USERPROFILE=temp,PYTHON=sys.executable)
        run(sys.executable,"-B","-m","unittest","discover","-s","tests","-q")
        if native:
            if sys.platform!="darwin":
                raise ValueError("The native WebKit preview check runs on macOS.")
            if not web:
                run(sys.executable,"-B","tests/reader_preview.py")
        if not web:
            print("Core checks passed. Browser and manual trials are still untested. Use check --web for browsers.")
            return
        if sys.platform=="darwin" and subprocess.run(["/usr/bin/xcode-select","-p"],capture_output=True).returncode==0:
            binary=Path(temp)/"reader-exit"
            subprocess.run(["/usr/bin/clang","-fobjc-arc","-mmacosx-version-min=13.0","-I","macos","-framework","WebKit",
                            "-framework","Cocoa","-framework","UniformTypeIdentifiers","tests/reader_exit.m","-o",binary],
                           cwd=ROOT,env=env,check=True)
            subprocess.run([binary],cwd=temp,env=env,check=True)
        node=shutil.which("node")
        if not node:
            raise ValueError("Install Node and the optional browser test tools described in docs/local-preview.md.")
        tools=browser_tools()
        for key,sub in (("NODE_PATH","node_modules"),("PLAYWRIGHT_BROWSERS_PATH","browsers")):
            if (tools/sub).is_dir():
                env.setdefault(key,str(tools/sub))
        run(node,"-e","require('playwright-core');require('axe-core')")
        if native:
            run(sys.executable,"-B","tests/reader_preview.py","--paired")
            run(sys.executable,"-B","tests/reader_preview.py","--stable")
        reports=Path(temp)/"examples"
        for name in ("demo","moca4d"):
            file=reports/name/"report.html"
            file.parent.mkdir(parents=True)
            file.write_text(paper.viewer(paper.saved_report(ROOT/file.relative_to(temp))),encoding="utf-8")
        # Playwright WebKit can leave a borderless window above other Mac apps.
        engines=("chrome","webkit") if webkit or sys.platform!="darwin" else ("chrome",)
        if len(engines)==1:
            print("Mac desktop check uses Chrome. Run check --webkit on a dedicated display for both engines.")
        for engine in engines:
            for script,args in (("worksheet",()),("imports",()),("preview",()),("browser",()),("workspace",(reports,)),
                                ("long-session",()),("library",()),("dense",(reports/"demo/report.html",)),
                                ("formulas",(reports/"demo/report.html",)),("source-tables",()),
                                ("annotations",(reports/"demo/report.html",)),("continuity",(reports/"demo/report.html",)),
                                ("search",(reports/"moca4d/report.html",)),("exhibits",(reports/"moca4d/report.html",)),
                                ("reading-layout",(reports/"moca4d/report.html",))):
                env["AXE"]="1" if engine=="chrome" and script in ("library","source-tables") else "0"
                run(node,"tests/"+script+".cjs",*args,engine=engine)
            for name in ("demo","moca4d"):
                for script in ("argument","network"):
                    run(node,"tests/"+script+".cjs",reports/name/"report.html",engine=engine)
        run(node,"tests/connected.cjs",engine="chrome")
        run(node,"tests/accessibility.cjs",reports)
        run(node,"tests/sync.cjs",reports/"demo/report.html",engine=engines[-1])
        run(node,"tests/notebook.cjs")
        run(node,"tests/viewer.cjs",reports/"demo/report.html")
        print("Browser checks passed for "+" and ".join(engines)+". First-time reader trials still require a person.")


def main():
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    cmds=parser.add_subparsers(dest="action",required=True)
    for mode in ("trial","mac"):
        command=cmds.add_parser(mode,help="Open the browser trial" if mode=="trial" else "Build a separate Mac preview")
        command.add_argument("--no-open",action="store_true",help="Leave the preview closed")
        command.add_argument("--profile",default="default",help="Use a new name to try a clean library")
    connected=cmds.add_parser("preview",help="Run the full app with a separate library and your installed CLIs")
    connected.add_argument("--browser",action="store_true",help="Open the same Preview library in your browser")
    connected.add_argument("--folder",type=Path,help="Select a dedicated Preview library")
    connected.add_argument("--no-open",action="store_true",help="Build without launching, or print the local browser address")
    layout=cmds.add_parser("reflow",help="Refresh one saved Preview reader without AI and back up the previous files")
    layout.add_argument("folder",type=Path,help="One paper's folder inside the Preview library")
    layout.add_argument("--pdf",type=Path,help="Match the original edition for section and figure recovery")
    verify=cmds.add_parser("check",help="Run isolated offline tests")
    verify.add_argument("--web",action="store_true",help="Also test browsers. On Mac this runs Chrome only.")
    verify.add_argument("--webkit",action="store_true",help="Test Chrome and WebKit. A test window may cover the Mac desktop.")
    verify.add_argument("--native",action="store_true",help="Also run an isolated offscreen Mac app. Requires Command Line Tools.")
    args=parser.parse_args()
    try:
        if args.action=="reflow":
            return reflow(args.folder,args.pdf)
        if args.action=="check":
            check(args.web or args.webkit,args.native,args.webkit)
            return
        if args.action=="preview":
            print("Connected Preview library",preview(args.folder),flush=True)
            if not args.browser:
                apps=Path.home()/"Applications"
                apps.mkdir(mode=0o700,exist_ok=True)
                mac(apps,not args.no_open,connected=True)
                return
        else:
            base=workspace(args.profile)
            notes(base)
            print("Isolated library",base/"Papers",flush=True)
            if args.action=="mac":
                mac(base,not args.no_open)
                return
        cmd=[sys.executable,"-I","-S","-B",str(ROOT/"reader.py")]
        if args.no_open:
            cmd.append("--no-open")
        os.execv(sys.executable,cmd)
    except (OSError,ValueError,subprocess.CalledProcessError) as e:
        parser.exit(1,str(e)+"\n")


if __name__=="__main__":
    main()
