"""Exercise the real Mac library bridge in a disposable, background-only app."""
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
import lab
import build_mac


def printed_paper(base,helper):
    """Use the production extractor on an actual, local two-page PDF."""
    sys.path.insert(0,str(ROOT/"tests"))
    from printed_fixture import write_pdf
    from test_generate import generate,native_pdf,reply
    path=base/"Study Methods.pdf"
    write_pdf(path)
    native_pdf.setup(helper)
    doc=lab.paper.pdf_source.transcript(path,"Study Methods")
    data=reply(generate.inputs(doc["paragraphs"]))
    bundle=lab.paper.bundle_data(doc,generate.assemble(doc,data,data["paragraphs"]))
    folder=lab.library.paper_folder(doc)
    lab.paper.write_bundle(bundle,folder,archive=True)
    lab.library.remember(folder,doc,pdf=str(path))


def exercise(tmp):
    os.environ.update(HOME=str(tmp),USERPROFILE=str(tmp))
    stable="--stable" in sys.argv
    for key in ("PAPER_LOGIC_HOME","PAPER_LOGIC_TRIAL","PAPER_LOGIC_PREVIEW","PAPER_LOGIC_MAC_STABLE"):
        os.environ.pop(key,None)
    base=lab.workspace("uicheck")
    if not base.is_relative_to(tmp):
        raise ValueError("Expected an isolated test folder.")
    if stable:
        # Run the release shell against only the disposable trial folder.
        os.environ.pop("PAPER_LOGIC_TRIAL")
        assert Path(os.environ["PAPER_LOGIC_HOME"])==base/"Papers"
        os.environ["PAPER_LOGIC_MAC_STABLE"]="1"
        tools=base/"Home/.local/bin"
        tools.mkdir(parents=True)
        for name in ("codex","claude"):
            cli=tools/name
            cli.write_text("#!/bin/sh\nexit 1\n")
            cli.chmod(0o700)
    build_mac.build(None,base,local=True,preview=not stable)
    app=(base/"Home/Applications/Paper Logic.app" if stable else base/"Paper Logic Preview.app")
    contents=app/"Contents"
    plist=contents/"Info.plist"
    info=plistlib.loads(plist.read_bytes())
    arch,=build_mac.architectures(True)
    for target in (contents/"MacOS"/info["CFBundleExecutable"],contents/"Helpers/PaperPDF"):
        assert subprocess.check_output(["/usr/bin/lipo","-archs",target],text=True).split()==[arch]
    print(f"Verified native {arch} reader and PDF helper",flush=True)
    info.update(CFBundleIdentifier=build_mac.BUNDLE+".uicheck",LSBackgroundOnly=True)
    plist.write_bytes(plistlib.dumps(info))
    entry=contents/"MacOS"/info["CFBundleExecutable"]
    subprocess.run(["/usr/bin/clang","-arch",arch,"-fobjc-arc","-Os","-mmacosx-version-min=13.0","-I","macos",
                    "-framework","Cocoa","-framework","WebKit","-framework","UniformTypeIdentifiers",
                    "tests/reader_preview.m","-o",entry],cwd=ROOT,check=True)
    subprocess.run(["/usr/bin/codesign","--force","--sign","-","--options","runtime",app],check=True)
    subprocess.run(["/usr/bin/codesign","--verify","--strict","--deep",app],check=True)
    peer=None
    try:
        env=dict(os.environ,PAPER_LOGIC_MAC_CHECK=str(base))
        env.pop("PAPER_LOGIC_MAC_PAIRED",None)
        env.pop("PAPER_LOGIC_MAC_PRINT",None)
        if not stable and "--paired" in sys.argv:
            env["PAPER_LOGIC_MAC_PAIRED"]="1"
            peer=subprocess.Popen(["node","tests/sync.cjs","--from-mac",str(base)],cwd=ROOT,env=env)
        if "--printed" not in sys.argv or peer:
            subprocess.run([entry],env=env,timeout=70,check=True)
        if peer and peer.wait(timeout=15):
            raise RuntimeError("Browser peer did not finish the native reading trial.")
        if "--printed" in sys.argv or peer:
            printed_paper(base,contents/"Helpers/PaperPDF")
            env.pop("PAPER_LOGIC_MAC_PAIRED",None)
            env["PAPER_LOGIC_MAC_PRINT"]="1"
            subprocess.run([entry],env=env,timeout=65,check=True)
    finally:
        if peer and peer.poll() is None:
            peer.terminate()
            peer.wait(timeout=10)
        # No managed server may outlive its temporary notebook.
        for report in (base/"Papers"/"papers").glob("*/report.html"):
            subprocess.run([sys.executable,"-B",ROOT/"skills/paper-logic/scripts/paper.py","stop",report],
                           timeout=8,check=True,stdout=subprocess.DEVNULL)


if __name__=="__main__":
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="paper-logic-mac-") as tmp:
        exercise(Path(tmp).resolve())
