"""Install Paper Logic for one project or, with --personal, for this user."""
import argparse
from pathlib import Path
from shutil import copyfile
from package import ROOT, SKILL


def install(directory, host, *, personal=False):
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
    for dest in folders:
        if dest.is_symlink() or dest.resolve() != dest or dest.exists():
            raise ValueError("Existing skill or redirected path, left unchanged: " + str(dest))
    for dest in folders:
        dest.mkdir(parents=True)
        for name in SKILL:
            (dest / name).parent.mkdir(parents=True, exist_ok=True)
            copyfile(source / name, dest / name)
    return folders


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path,nargs="?",help="Existing project directory")
    parser.add_argument("--personal",action="store_true",help="Make the skill available across this user's projects")
    parser.add_argument("--host", choices=("codex","claude","both"), required=True)
    args = parser.parse_args()
    try:
        for target in install(args.project, args.host, personal=args.personal):
            print("Installed", target)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Paper Logic: {exc}\n")
