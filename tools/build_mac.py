"""Install a native Mac reader or build a universal archive. DMG packaging alone needs dmgbuild."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import tempfile
import zipfile

from package import MAC, ROOT, SKILL

VERSION="0.4.1"
PRODUCT="Paper Logic"
BUNDLE="io.github.jeoncwcw.paper-logic"
TARGET="13.0"
RELEASE="20261026"
PYTHON="3.11.18"
ASSETS={
    "aarch64-apple-darwin-install_only_stripped.tar.gz":"f3e1cd83a7f1d70e58b0d69102c18bd6867d2f973068dc5cbfd5822e445c66df",
    "x86_64-apple-darwin-install_only_stripped.tar.gz":"d38edc2df25e7e7f886c802bf2fa552422b097c509dbdcbae828827470356095",
    "aarch64-apple-darwin-pgo+lto-full.tar.zst":"4e1e6570f461bfbd051a9774a2a14613c5014dfda0be9cb402597b51e7dc4b3b",
}
ARCHIVE="Paper-Logic-macOS-universal.zip"
DISK="Paper-Logic.dmg"


def run(*args):
    subprocess.run(args,check=True)


def copy(src,dst):
    if src.is_symlink() or not src.is_file() or src.resolve()!=src:
        raise ValueError("Invalid source "+str(src))
    dst.parent.mkdir(exist_ok=True,parents=True)
    shutil.copyfile(src,dst)


def runtime(cache,temp,resources):
    # The standalone interpreter has the required extension modules built in.
    # Ship one standard library and no pip, site-packages, test data or compiler paths.
    python=resources/"python"
    binary=python/"bin/python3.11"
    binary.parent.mkdir(parents=True)
    (python/"lib").mkdir()
    interpreters=[]
    for name,sha in ASSETS.items():
        archive=cache/f"cpython-{PYTHON}+{RELEASE}-{name}"
        if not archive.is_file():
            url=f"https://github.com/astral-sh/python-build-standalone/releases/download/{RELEASE}/{archive.name}"
            partial=temp/name
            run("/usr/bin/curl","-fsSL","--retry","3","--proto","=https",url,"-o",partial)
            if hashlib.sha256(partial.read_bytes()).hexdigest()!=sha:
                raise ValueError("Runtime digest mismatch")
            shutil.move(partial,archive)
        if hashlib.sha256(archive.read_bytes()).hexdigest()!=sha:
            raise ValueError(f"Invalid archive in cache: {archive}")
        if name.endswith("zst"):
            licenses=resources/"Licenses"
            meta=subprocess.check_output(["/usr/bin/tar","-xOf",archive,"python/PYTHON.json"]).decode()
            files=sorted(set(re.findall(r'"(licenses/LICENSE[.\w-]+)"',meta)))
            if "licenses/LICENSE.cpython.txt" not in files:
                raise ValueError("Missing runtime license")
            run("/usr/bin/tar","-xf",archive,"-C",temp,*("python/"+p for p in files))
            for path in files:
                copy(temp/"python"/path,licenses/Path(path).name)
            continue
        arch=temp/name.split("-")[0]
        arch.mkdir()
        paths=["python/bin/python3.11"]
        if not interpreters:
            paths.append("python/lib/python3.11")
        run("/usr/bin/tar","-xf",archive,"-C",arch,*paths)
        interpreters.append(arch/paths[0])
    run("/usr/bin/lipo","-create",*interpreters,"-output",binary)
    lib=interpreters[0].parents[1]/"lib/python3.11"
    # CPython uses this directory to determine its relocatable exec_prefix.
    (python/"lib/python3.11/lib-dynload").mkdir(parents=True)
    (python/"lib/python3.11/lib-dynload/README").write_text("Required modules are built into Python.\n")
    exclude={"__pycache__","idlelib","lib2to3","test","tests","site-packages","ensurepip",
             "venv","tkinter","turtledemo","turtle.py","unittest","distutils","pydoc_data"}
    with zipfile.ZipFile(python/"lib/python311.zip","w",zipfile.ZIP_DEFLATED) as z:
        for src in sorted(lib.rglob("*.py")):
            rel=src.relative_to(lib)
            if not exclude.intersection(rel.parts) and not src.name.startswith("_sysconfigdata"):
                z.write(src,rel.as_posix())
    binary.chmod(0o755)
    return binary


def info(preview=False):
    document=BUNDLE+".reading"
    data=dict(CFBundleExecutable=PRODUCT,CFBundleName=PRODUCT,CFBundleDisplayName=PRODUCT,
        CFBundleIdentifier=BUNDLE,CFBundleIconFile="Reader.icns",CFBundlePackageType="APPL",
        CFBundleShortVersionString=VERSION,CFBundleVersion=VERSION,CFBundleDevelopmentRegion="en",
        NSHighResolutionCapable=True,LSMinimumSystemVersion=TARGET,
        NSHumanReadableCopyright="Copyright 2026 jeoncwcw. Apache License 2.0.",
        NSAppTransportSecurity=dict(NSAllowsLocalNetworking=True),
        CFBundleDocumentTypes=[dict(CFBundleTypeName="Paper Logic Reading",CFBundleTypeRole="Viewer",
            LSHandlerRank="Owner",LSItemContentTypes=[document])],
        UTExportedTypeDeclarations=[dict(UTTypeIdentifier=document,UTTypeDescription="Paper Logic Reading",
            UTTypeConformsTo=["public.json"],UTTypeTagSpecification={"public.filename-extension":["paperlogic"]})])
    if preview:
        data.pop("CFBundleDocumentTypes")
        data.pop("UTExportedTypeDeclarations")
        data.update(CFBundleExecutable=PRODUCT+" Preview",CFBundleName=PRODUCT+" Preview",CFBundleDisplayName=PRODUCT+" Preview",
                    CFBundleIdentifier=BUNDLE+".preview",PaperLogicPreview=True)
        if preview=="connected":
            data.update(CFBundleIdentifier=BUNDLE+".preview.connected",PaperLogicConnectedPreview=True)
    return data


def architectures(local):
    if not local:
        return ("arm64","x86_64")
    # The installer itself might have been launched from a translated terminal.
    apple=subprocess.check_output(["/usr/sbin/sysctl","-in","hw.optional.arm64"]).strip()
    if apple==b"1" or os.uname().machine=="arm64":
        return ("arm64",)
    if os.uname().machine=="x86_64":
        return ("x86_64",)
    raise ValueError("This Mac needs an Apple silicon or Intel build.")


def compile_binary(name,dest,archs,*frameworks):
    dest.parent.mkdir(exist_ok=True,parents=True)
    run("/usr/bin/clang","-Os",*(x for arch in archs for x in ("-arch",arch)),f"-mmacosx-version-min={TARGET}",
        "-fobjc-arc","-framework","Cocoa",*(x for f in frameworks for x in ("-framework",f)),
        ROOT/"macos"/name,"-o",dest)
    return dest


def check_update(target):
    """Only replace a recognized local build after the reader has quit."""
    info=target/"Contents/Info.plist"
    if target.name!=PRODUCT+".app" or not info.is_file() or info.resolve()!=info:
        raise ValueError(f"Unrecognized or redirected installation, left unchanged: {target}")
    with info.open("rb") as stream:
        data=plistlib.load(stream)
    if (not isinstance(data,dict) or data.get("CFBundleIdentifier")!=BUNDLE or data.get("CFBundleExecutable")!=PRODUCT
            or data.get("PaperLogicLocalBuild") is not True):
        raise ValueError(f"Only a local build of Paper Logic can be updated here: {target}")
    binary=target/"Contents/MacOS"/PRODUCT
    if not binary.is_file() or binary.resolve()!=binary:
        raise ValueError(f"Missing or redirected reader, left unchanged: {target}")
    active=subprocess.check_output(["/bin/ps","-axww","-o","comm="],text=True,errors="replace").splitlines()
    if str(binary) in active:
        raise ValueError("Save unfinished work, quit Paper Logic and run the update again.")


def install(app,folder,*,update=False):
    folder.mkdir(exist_ok=True,parents=True)
    target=folder/app.name
    with tempfile.TemporaryDirectory(prefix=".paper-logic-",dir=folder) as tmp:
        stage=Path(tmp)/app.name
        run("/usr/bin/ditto",app,stage)
        run("/usr/bin/codesign","--verify","--strict","--deep",stage)
        if target.is_symlink() or target.exists():
            if not update:
                raise FileExistsError(f"{target} already exists. Quit Paper Logic and use --install --update.")
            check_update(target)
            # Keep the old bundle outside the temporary tree and out of Launch Services.
            old=Path(tempfile.mkdtemp(prefix=".paper-logic-backup-",dir=folder))/"previous"
            target.rename(old)
            try:
                stage.rename(target)
            except BaseException:
                if not target.exists() and not target.is_symlink():
                    old.rename(target)
                    old.parent.rmdir()
                raise
            print("Previous app preserved at",old)
        else:
            stage.rename(target)
    if app.name==PRODUCT+".app":
        print(target)


def disk_image(app,temp,identity,profile):
    from dmgbuild import build_dmg
    image=temp/DISK
    run("/usr/bin/clang","-fobjc-arc","-framework","Cocoa",ROOT/"tools/Installer.m","-o",temp/"layout")
    run(temp/"layout",temp)
    build_dmg(str(image),PRODUCT,settings=dict(
        format="UDZO",files=[str(app)],symlinks={"Applications":"/Applications"},
        icon=str(ROOT/"macos/Reader.icns"),background=str(temp/"install.png"),
        window_rect=((210,155),(600,354)),icon_size=104,text_size=14,
        icon_locations={app.name:(155,205),"Applications":(445,205)}))
    if profile:
        run("/usr/bin/codesign","--sign",identity,"--timestamp","--identifier",BUNDLE+".dmg",image)
        run("/usr/bin/codesign","--verify","--strict",image)
        result=json.loads(subprocess.check_output(["/usr/bin/xcrun","notarytool","submit",image,
            "--keychain-profile",profile,"--wait","--output-format","json"]))
        if result.get("status")!="Accepted":
            raise ValueError(f"Notarization failed. Check notarytool log for {result.get('id')}.")
        for step in ("staple","validate"):
            run("/usr/bin/xcrun","stapler",step,image)
        run("/usr/sbin/spctl","--assess","--type","open","--context","context:primary-signature",image)
    else:
        print("Preview only. This disk image has no Developer ID signature or notarization.")
    run("/usr/bin/hdiutil","verify","-quiet",image)
    return image


def build(cache,dest,*,dmg=False,local=False,identity=None,profile=None,preview=False,update=False):
    if update and (not local or preview):
        raise ValueError("Use --update with --install for a local Mac build.")
    if preview and (not local or dmg or profile or identity):
        raise ValueError("Preview builds stay in the local trial directory.")
    if identity or profile:
        if not (identity and identity.startswith("Developer ID Application: ") and profile and dmg):
            raise ValueError("Use --dmg with both a Developer ID Application name and a Keychain notary profile.")
        identities=subprocess.check_output(["/usr/bin/security","find-identity","-v","-p","codesigning"],text=True)
        if f'"{identity}"' not in identities:
            raise ValueError("Developer ID Application identity unavailable in this Keychain.")
    if not local:
        cache.mkdir(parents=True,exist_ok=True)
        dest.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="paper-logic-build-",dir=None if local else dest) as t:
        temp=Path(t).resolve()
        app=temp/(PRODUCT+(" Preview" if preview else "")+".app")
        contents=app/"Contents"
        resources=contents/"Resources"
        sources=ROOT/"skills/paper-logic"
        for name in SKILL:
            copy(sources/name,resources/"paper-logic"/name)
        for name in MAC:
            if not name.endswith(".m"):
                copy(ROOT/"macos"/name,(resources if name.endswith(".icns") else resources/"macos")/name)
        for name in ("icons.css","type.css","pdf.js","pdf.css"):
            copy(sources/"assets"/name,resources/"macos"/name)
        copy(ROOT/"reader.py",resources/"reader.py")
        copy(ROOT/"macos/web.js",resources/"macos/web.js")
        copy(sources/"assets/math/katex.min.js",resources/"macos/katex.min.js")
        copy(ROOT/"examples/moca4d/report.html",resources/"examples/moca4d/report.html")
        metadata=dict(info(preview),PaperLogicLocalBuild=local)
        (contents/"Info.plist").write_bytes(plistlib.dumps(metadata))
        archs=architectures(local)
        binary=compile_binary("Reader.m",contents/"MacOS"/metadata["CFBundleExecutable"],archs,"WebKit","UniformTypeIdentifiers")
        helper=compile_binary("PDF.m",contents/"Helpers/PaperPDF",archs,"PDFKit")
        # Local builds use the interpreter already provided by Apple's build tools.
        py=Path("/usr/bin/python3") if local else runtime(cache,temp,resources)
        for path in app.rglob("*"):
            path.chmod(0o755 if path.is_dir() or path in (py,binary,helper) else 0o644)
        app.chmod(0o755)
        extra=() if local else (py,)
        for path in (*extra,binary,helper):
            if set(subprocess.check_output(["/usr/bin/lipo","-archs",path],text=True).split())!=set(archs):
                raise ValueError(f"Unexpected architectures in {path.name}. Expected {', '.join(archs)}.")
        for path in (*extra,helper,app):
            flags=["--timestamp"] if identity else []
            run("/usr/bin/codesign","--force","--sign",identity or "-","--options","runtime",*flags,path)
        run("/usr/bin/codesign","--verify","--strict","--deep",app)
        start=["/usr/bin/arch","-"+archs[0],py] if local else [py]
        if local and subprocess.check_output([*start,"-I","-S","-B","-c","import os;print(os.uname().machine)"],
                                             text=True).strip()!=archs[0]:
            raise ValueError("Update Apple's Command Line Tools to use a native Python interpreter.")
        smoke=subprocess.check_output([*start,"-I","-S","-B",resources/"macos/engine.py"],
            env={"HOME":t,"PATH":"/usr/bin:/bin"},input=b'{"op":"library"}')
        if json.loads(smoke)["state"]!="setup":
            raise ValueError("Unexpected first launch")
        if local:
            return install(app,dest if preview else Path.home()/"Applications",update=update)
        if dmg:
            product=disk_image(app,temp,identity,profile)
        else:
            product=temp/ARCHIVE
            run("/usr/bin/ditto","-c","-k","--keepParent","--norsrc","--noextattr",app,product)
        target=dest/product.name
        os.replace(product,target)
        target.chmod(0o644)
        print(target)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,default=ROOT/"build/runtime")
    parser.add_argument("--dest",type=Path,default=ROOT/"dist")
    output=parser.add_mutually_exclusive_group()
    output.add_argument("--install",action="store_true",help="Build for this Mac and install in ~/Applications")
    parser.add_argument("--update",action="store_true",help="Keep a backup and replace the existing local app")
    output.add_argument("--dmg",action="store_true",help="Create a drag-to-install disk image (dmgbuild 2.0.0)")
    parser.add_argument("--identity",help="Full Developer ID Application identity from the login Keychain")
    parser.add_argument("--notary-profile",help="Profile created with xcrun notarytool store-credentials")
    args=parser.parse_args()
    try:
        build(args.cache.resolve(),args.dest.resolve(),dmg=args.dmg,local=args.install,
              identity=args.identity,profile=args.notary_profile,update=args.update)
    except (OSError,ValueError) as exc:
        parser.exit(1,f"Paper Logic: {exc}\n")
