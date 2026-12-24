"""Codex CLI choices shared by the desktop app and local readers on this computer."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from cli_runtime import intel_only
from fieldbook import atomic, regular
from review import require


def valid(value):
    return isinstance(value,str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}",value)


def catalog(executable=None):
    """Keep only visible model names. Never expose the raw CLI catalog to a page."""
    exe=executable or shutil.which("codex")
    if not exe or intel_only(exe):
        return {}
    try:
        data=subprocess.run([exe,"debug","models"],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL,cwd=Path.home(),timeout=8,check=True)
        records=json.loads(data.stdout)["models"]
        result={}
        for row in records:
            if not isinstance(row,dict) or row.get("visibility")!="list" or not valid(row.get("slug")):
                continue
            slug,name=row["slug"],row.get("display_name")
            result[slug]=name if isinstance(name,str) and 0<len(name)<=80 and name.isprintable() else slug
        return result
    except (OSError,ValueError,TypeError,KeyError,subprocess.SubprocessError):
        return {}


def preference():
    from library import connected_preview, settings
    if connected_preview():
        return settings().with_name("codex-model.json")
    root=os.environ.get("PAPER_LOGIC_HOME")
    return (Path(root).expanduser() if root else Path.home())/".paper-logic"/"codex-model.json"


def selected():
    path=preference()
    if not path.exists():
        return ""
    regular(path)
    model=json.loads(path.read_text(encoding="utf-8"))
    require(model=="" or valid(model),"Reset the saved Codex model with models --default.")
    return model


def check(model,choices):
    require(model=="" or (valid(model) and model in choices),
            "This model is unavailable. Refresh the Codex model list or choose Codex default.")
    return model


def options(model=None):
    choices=catalog()
    if model is None:
        model=selected()
    else:
        check(model,choices)
        path=preference()
        require(not path.parent.is_symlink(),"Choose a settings folder without redirected paths.")
        path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        atomic(path,json.dumps(model)+"\n")
    return dict(model=model,models=choices)
