"""Install the skill and optionally build the Mac reader from this source tree."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from shutil import copyfile, rmtree
from package import ROOT, SKILL

sys.path.insert(0,str(ROOT/"skills/paper-logic/scripts"))
import library


def install(directory, host, *, personal=False, keep=False, update=False):
    if personal == (directory is not None):
        raise ValueError("Choose one project directory or --personal.")
    directory = (Path.home() if personal else Path(directory).expanduser()).resolve(strict=True)
    if not directory.is_dir() or (not personal and directory == Path.home().resolve()) or directory == Path(directory.anchor):
        raise ValueError("Choose a specific project directory.")
    hosts = {"codex":".agents", "claude":".claude"}
    source = ROOT / "skills" / "paper-logic"
    folders = [directory / name / "skills" / "paper-logic" for key,name in hosts.items()
               if host == "both" or host == key]
    for name in SKILL:
        item = source / name
        if item.resolve() != item or not item.is_file():
            raise ValueError("Invalid input " + str(item))
    if keep and not update:
        for dest in folders[:]:
            if dest.resolve()==dest and (dest/"SKILL.md").is_file():
                print("Keeping the installed skill",dest)
                folders.remove(dest)
    originals={}
    for dest in folders[:]:
        if dest.is_symlink() or dest.resolve()!=dest or (dest.exists() and not update):
            raise ValueError("Existing skill or redirected path, left unchanged: " + str(dest))
        if dest.exists():
            originals[dest]=dest.stat()
            entry=dest/"SKILL.md"
            if (entry.is_symlink() or not entry.is_file() or entry.stat().st_size>262144 or
                    not entry.read_text(encoding="utf-8").startswith("---\nname: paper-logic\n")):
                raise ValueError("Unrecognized installation, left unchanged: "+str(dest))
            if all((dest/f).resolve()==dest/f and (dest/f).is_file() and
                   (dest/f).stat().st_size==(source/f).stat().st_size and
                   (dest/f).read_bytes()==(source/f).read_bytes() for f in SKILL):
                print("Already current",dest)
                folders.remove(dest)
    # Stage outside the host's skill search path on the same filesystem.
    # Keep the complete old directory including any local customizations.
    ready={}
    moved=[]
    try:
        for dest in folders:
            dest.parent.mkdir(parents=True,exist_ok=True)
            stage=Path(tempfile.mkdtemp(prefix=".paper-logic-",dir=dest.parents[1]))
            ready[dest]=stage
            for name in SKILL:
                target=stage/"new"/name
                target.parent.mkdir(parents=True,exist_ok=True)
                copyfile(source/name,target)
        for dest,stage in ready.items():
            if dest.resolve()!=dest or dest.is_symlink() or (dest.exists()!=(dest in originals)) or (
                    dest in originals and not os.path.samestat(dest.stat(),originals[dest])):
                raise ValueError("Installation changed while preparing the update: "+str(dest))
            if dest in originals:
                dest.rename(stage/"previous")
            moved.append(dest)
            (stage/"new").rename(dest)
    except BaseException:
        for dest in reversed(moved):
            stage=ready[dest]
            if not (stage/"new").exists():
                dest.rename(stage/"new")
            if (stage/"previous").exists():
                (stage/"previous").rename(dest)
        raise
    finally:
        for stage in ready.values():
            if (stage/"new").is_dir():
                rmtree(stage/"new")
            if (stage/"previous").exists():
                print("Previous skill preserved at",stage/"previous")
            else:
                stage.rmdir()
    return folders


def desktop(choice,personal,update=False):
    if choice is None and (not personal or not sys.stdin.isatty()):
        return None
    if sys.platform!="darwin":
        if choice:
            raise ValueError("The native app requires macOS. Use the skill or run python3 reader.py.")
        return None
    for folder in (Path.home()/"Applications",Path("/Applications")):
        app=folder/"Paper Logic.app"
        if app.exists() or app.is_symlink():
            if update and choice and folder.parent==Path.home():
                from build_mac import check_update
                check_update(app)
                return True
            print("Keeping the existing app",app)
            return None
    if choice is None:
        if library.preferences().get("offered") or not library.status().get("offer_app",True):
            return None
        return input("Also build Paper Logic from source in ~/Applications? [y/N] ").strip().lower() in ("y","yes")
    return choice


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path,nargs="?",help="Existing project directory")
    parser.add_argument("--personal",action="store_true",help="Make the skill available across this user's projects")
    parser.add_argument("--host", choices=("codex","claude","both"), default="both")
    parser.add_argument("--update",action="store_true",help="Back up and update skills, plus the local app if --with-app is selected")
    group=parser.add_mutually_exclusive_group()
    group.add_argument("--with-app",dest="app",action="store_true",help="Build the native Mac app locally")
    group.add_argument("--skill-only",dest="app",action="store_false",help="Skip the optional app")
    parser.set_defaults(app=None)
    args = parser.parse_args()
    try:
        personal=args.personal or args.project is None
        app=desktop(args.app,personal,args.update)
        for target in install(args.project,args.host,personal=personal,keep=True,update=args.update):
            print("Installed", target)
        if app is False and personal and not args.update and not os.environ.get("PAPER_LOGIC_HOME"):
            library.offered()
        if app:
            print("Building Paper Logic with Apple Command Line Tools…",flush=True)
            subprocess.run([sys.executable,"-E","-s","-S","-B",ROOT/"tools/build_mac.py","--install",
                            *(["--update"] if args.update else [])],check=True)
            if personal:
                library.status()
    except subprocess.CalledProcessError:
        parser.exit(1,"The skill is available. Check the Mac build message above and retry the same command.\n")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Paper Logic: {exc}\n")


if __name__=="__main__":
    main()
