"""Build or install the universal reader. DMG packaging alone needs dmgbuild."""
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

VERSION="0.2.0"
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


def info():
    document=BUNDLE+".reading"
    return dict(CFBundleExecutable=PRODUCT,CFBundleName=PRODUCT,CFBundleDisplayName=PRODUCT,
        CFBundleIdentifier=BUNDLE,CFBundleIconFile="Reader.icns",CFBundlePackageType="APPL",
        CFBundleShortVersionString=VERSION,CFBundleVersion=VERSION,CFBundleDevelopmentRegion="en",
        NSHighResolutionCapable=True,LSMinimumSystemVersion=TARGET,
        NSHumanReadableCopyright="Copyright 2026 jeoncwcw. Apache License 2.0.",
        NSAppTransportSecurity=dict(NSAllowsLocalNetworking=True),
        CFBundleDocumentTypes=[dict(CFBundleTypeName="Paper Logic Reading",CFBundleTypeRole="Viewer",
            LSHandlerRank="Owner",LSItemContentTypes=[document])],
        UTExportedTypeDeclarations=[dict(UTTypeIdentifier=document,UTTypeDescription="Paper Logic Reading",
            UTTypeConformsTo=["public.json"],UTTypeTagSpecification={"public.filename-extension":["paperlogic"]})])


def compile_binary(name,dest,*frameworks):
    dest.parent.mkdir(exist_ok=True,parents=True)
    run("/usr/bin/clang","-Os","-arch","arm64","-arch","x86_64",f"-mmacosx-version-min={TARGET}",
        "-fobjc-arc","-framework","Cocoa",*(x for f in frameworks for x in ("-framework",f)),
        ROOT/"macos"/name,"-o",dest)
    return dest


def install(app,folder):
    folder.mkdir(exist_ok=True,parents=True)
    target=folder/app.name
    if target.is_symlink() or target.exists():
        raise FileExistsError(f"Move the previous {target} aside first. Papers and notes live separately.")
    with tempfile.TemporaryDirectory(prefix=".paper-logic-",dir=folder) as tmp:
        stage=Path(tmp)/app.name
        run("/usr/bin/ditto",app,stage)
        run("/usr/bin/codesign","--verify","--strict","--deep",stage)
        stage.rename(target)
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


def build(cache,dest,*,dmg=False,local=False,identity=None,profile=None):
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
        app=temp/(PRODUCT+".app")
        contents=app/"Contents"
        resources=contents/"Resources"
        sources=ROOT/"skills/paper-logic"
        for name in SKILL:
            copy(sources/name,resources/"paper-logic"/name)
        for name in MAC:
            if not name.endswith(".m"):
                copy(ROOT/"macos"/name,(resources if name.endswith(".icns") else resources/"macos")/name)
        for name in ("icons.css","type.css"):
            copy(sources/"assets"/name,resources/"macos"/name)
        copy(ROOT/"examples/moca4d/report.html",resources/"examples/moca4d/report.html")
        (contents/"Info.plist").write_bytes(plistlib.dumps(dict(info(),PaperLogicLocalBuild=local)))
        binary=compile_binary("Reader.m",contents/"MacOS"/PRODUCT,"WebKit","UniformTypeIdentifiers")
        helper=compile_binary("PDF.m",contents/"Helpers/PaperPDF","PDFKit")
        # Local builds use the interpreter already provided by Apple's build tools.
        py=Path("/usr/bin/python3") if local else runtime(cache,temp,resources)
        for path in app.rglob("*"):
            path.chmod(0o755 if path.is_dir() or path in (py,binary,helper) else 0o644)
        app.chmod(0o755)
        extra=() if local else (py,)
        for path in (*extra,binary,helper):
            run("/usr/bin/lipo",path,"-verify_arch","arm64","x86_64")
        for path in (*extra,helper,app):
            flags=["--timestamp"] if identity else []
            run("/usr/bin/codesign","--force","--sign",identity or "-","--options","runtime",*flags,path)
        run("/usr/bin/codesign","--verify","--strict","--deep",app)
        smoke=subprocess.check_output([py,"-I","-S","-B",resources/"macos/engine.py"],
            env={"HOME":t,"PATH":"/usr/bin:/bin"},input=b'{"op":"library"}')
        if json.loads(smoke)["state"]!="setup":
            raise ValueError("Unexpected first launch")
        if local:
            return install(app,Path.home()/"Applications")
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
    output.add_argument("--install",action="store_true",help="Install a local build in ~/Applications")
    output.add_argument("--dmg",action="store_true",help="Create a drag-to-install disk image (dmgbuild 2.0.0)")
    parser.add_argument("--identity",help="Full Developer ID Application identity from the login Keychain")
    parser.add_argument("--notary-profile",help="Profile created with xcrun notarytool store-credentials")
    args=parser.parse_args()
    build(args.cache.resolve(),args.dest.resolve(),dmg=args.dmg,local=args.install,
          identity=args.identity,profile=args.notary_profile)
