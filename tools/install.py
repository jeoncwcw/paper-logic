"""Install the skill and optionally build the Mac reader from this source tree."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
from shutil import copyfile
from package import ROOT, SKILL

sys.path.insert(0,str(ROOT/"skills/paper-logic/scripts"))
import library


def install(directory, host, *, personal=False, keep=False):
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
    if keep:
        for dest in folders[:]:
            if dest.resolve()==dest and (dest/"SKILL.md").is_file():
                print("Keeping the installed skill",dest)
                folders.remove(dest)
    for dest in folders:
        if dest.is_symlink() or dest.resolve() != dest or dest.exists():
            raise ValueError("Existing skill or redirected path, left unchanged: " + str(dest))
    for dest in folders:
        dest.mkdir(parents=True)
        for name in SKILL:
            (dest / name).parent.mkdir(parents=True, exist_ok=True)
            copyfile(source / name, dest / name)
    return folders


def desktop(choice,personal):
    if choice is None and (not personal or not sys.stdin.isatty()):
        return None
    if sys.platform!="darwin":
        if choice:
            raise ValueError("The native app requires macOS. Use the skill or run python3 reader.py.")
        return None
    for folder in (Path.home()/"Applications",Path("/Applications")):
        app=folder/"Paper Logic.app"
        if app.exists() or app.is_symlink():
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
    group=parser.add_mutually_exclusive_group()
    group.add_argument("--with-app",dest="app",action="store_true",help="Build the native Mac app locally")
    group.add_argument("--skill-only",dest="app",action="store_false",help="Skip the optional app")
    parser.set_defaults(app=None)
    args = parser.parse_args()
    try:
        personal=args.personal or args.project is None
        app=desktop(args.app,personal)
        for target in install(args.project,args.host,personal=personal,keep=True):
            print("Installed", target)
        if app is False and personal and not os.environ.get("PAPER_LOGIC_HOME"):
            library.offered()
        if app:
            print("Building Paper Logic with Apple Command Line Tools…",flush=True)
            subprocess.run([sys.executable,"-E","-s","-S","-B",ROOT/"tools/build_mac.py","--install"],check=True)
            if personal:
                library.status()
    except subprocess.CalledProcessError:
        parser.exit(1,"The skill is available. Check Apple Command Line Tools, then retry with --with-app.\n")
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Paper Logic: {exc}\n")


if __name__=="__main__":
    main()
