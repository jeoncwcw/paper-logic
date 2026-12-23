#!/usr/bin/env python3
"""Build a local paper reader. Public lookup and AI follow-up are opt-in."""
import argparse
import base64
import html
import json
import re
import secrets
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

import discussion
from tex_source import Project, Reader, source_id
from review import BASIS, COHERENCE, LEVELS, REL, ROLES, STATUS, diagram, markdown, require, validate

ASSETS = Path(__file__).resolve().parent.parent / "assets"


def load(path):
    return Path(path).read_text(encoding="utf-8")


def read(path):
    return json.loads(load(path))


def save(path, data):
    target = Path(path)
    if target.is_symlink() or (target.exists() and not target.is_file()):
        raise ValueError(f"Not a regular output path: {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    if not isinstance(data, str):
        data = json.dumps(data, indent=2, ensure_ascii=False)+"\n"
    target.write_text(data, encoding="utf-8")


def rasterize(path, options, description):
    cmd = ["pdftoppm", "-singlefile", "-png", *options, str(path.resolve())]
    try:
        raw = subprocess.run(cmd, check=True, timeout=30, capture_output=True).stdout
    except FileNotFoundError as exc:
        raise ValueError("Rendering PDF figures needs Poppler pdftoppm.") from exc
    except subprocess.SubprocessError as exc:
        raise ValueError("Cannot render " + description) from exc
    require(raw.startswith(b"\x89PNG\r\n\x1a\n"), "No image for " + description)
    return raw


def graphic_inputs(review, options):
    """Only a caller can name a local image. Never read a path from AI-authored JSON or TeX."""
    allowed = {e["ref"] for e in review.get("exhibits",[]) if e.get("ref")}
    files = {}
    for pair in options or []:
        key, sep, file = pair.partition("=")
        require(sep and key in allowed and key not in files, "Use one --graphic REF=FILE per known reference.")
        path = Path(file)
        require(path.is_file() and path.stat().st_size<=32*1024*1024, "Choose a local graphic up to 32 MiB.")
        files[key] = path
    return files


def graphic(path):
    if path.suffix.casefold()==".pdf":
        png = rasterize(path, ["-scale-to","2200","-f","1","-l","1"], "figure PDF")
        return png, "png"
    raw=path.read_bytes()
    if path.suffix.casefold()==".png" and raw.startswith(b"\x89PNG\r\n\x1a\n") and raw[12:16]==b"IHDR":
        return raw, "png"
    if path.suffix.casefold() in (".jpg",".jpeg") and raw.startswith(b"\xff\xd8\xff"):
        return raw, "jpeg"
    raise ValueError("Use a PNG, JPEG or single-page PDF for --graphic.")


def exhibits(review, pdf, graphics=None):
    """Render a supplied graphic or a verified page region in points from the top left."""
    files = graphic_inputs(review,graphics)
    result = []
    for index, row in enumerate(review.get("exhibits", [])):
        source=files.get(row.get("ref"))
        if source:
            raw,kind = graphic(source)
        elif pdf and "box" in row:
            scale = 3 if row.get("caption") else 2
            x, y, w, h = (str(v*scale) for v in row["box"])
            page = str(row["page"])
            raw = rasterize(pdf, ["-r",str(72*scale),"-f",page,"-l",page,
                                  "-x",x,"-y",y,"-W",w,"-H",h], "page "+page)
            kind = "png"
        else:
            continue
        entry = {**row, "index":index, "format":kind, "image":base64.b64encode(raw).decode("ascii")}
        if kind=="png":
            entry.update(width=int.from_bytes(raw[16:20],"big"),height=int.from_bytes(raw[20:24],"big"))
        result.append(entry)
    return result


def bundle_data(doc, review, meta=None, pdf=None, graphics=None):
    validate(doc, review)
    if meta:
        require(meta["source_id"] == doc["source_id"], "Crossref data belongs to a different manuscript")
    return {"doc":doc, "review":review, "meta":meta, "roles":ROLES, "kinds":REL, "levels":LEVELS,
            "basis":BASIS,"coherence":COHERENCE,"status":STATUS, "figures":exhibits(review,pdf,graphics),
            "targets":discussion.make_targets(doc,review),
            "discussion":{"guide":discussion.GUIDE,"relations":discussion.RELATIONS}}


def saved_report(path):
    """Read only the exported data. Use fresh scripts, prompts, targets and session settings."""
    marker = 'type="application/json" id="bundle">'
    page = load(path)
    require(page.count(marker) == 1, "Choose a standalone Paper Logic HTML report.")
    start = page.index(marker) + len(marker)
    end = page.find("</script>", start)
    require(end > start, "Incomplete Paper Logic report.")
    obj = json.loads(page[start:end])
    require(isinstance(obj, dict) and "live" not in obj,
            "Use the standalone report.html created by render.")
    require(all(isinstance(obj.get(k), dict) for k in ("doc", "review"))
            and isinstance(obj.get("figures"), list)
            and (obj.get("meta") is None or isinstance(obj["meta"], dict)), "Incomplete report data.")
    bundle = bundle_data(obj["doc"], obj["review"], obj.get("meta"))
    if obj.get("initialView") == "galaxy":
        bundle["initialView"] = "galaxy"
    entries = obj["review"].get("exhibits", [])
    seen = set()
    for f in obj["figures"]:
        require(isinstance(f, dict) and type(f.get("index")) is int
                and 0 <= f["index"] < len(entries) and f["index"] not in seen,
                "Missing or repeated exhibit index. Rebuild the report.")
        index = f["index"]
        seen.add(index)
        row = entries[index]
        require(f.get("at") == row["at"] and f.get("title") == row["title"],
                "Image does not match its exhibit.")
        encoded = f.get("image")
        require(isinstance(encoded, str) and encoded, "Missing embedded image.")
        raw = base64.b64decode(encoded, validate=True)
        fmt = f.get("format", "png")
        item = {**row, "image":encoded, "index":index, "format":fmt}
        if fmt == "png":
            require(raw.startswith(b"\x89PNG\r\n\x1a\n") and raw[12:16] == b"IHDR" and len(raw) >= 24,
                    "Invalid embedded PNG.")
            item.update(width=int.from_bytes(raw[16:20], "big"), height=int.from_bytes(raw[20:24], "big"))
        else:
            require(fmt == "jpeg" and raw.startswith(b"\xff\xd8\xff"), "Invalid embedded JPEG.")
        bundle["figures"].append(item)
    return bundle


def viewer(bundle):
    review = bundle["review"]
    # User and model strings are data only. Never insert them as HTML.
    payload = json.dumps(bundle, ensure_ascii=False, separators=(",",":")).replace("<",r"\u003c").replace(">",r"\u003e").replace("&",r"\u0026")
    template = load(ASSETS/"viewer.html")
    nonce = secrets.token_hex(16)
    math = "/* KaTeX 0.16.47\n"+load(ASSETS/"math/LICENSE")+"*/\n"+load(ASSETS/"math/katex.min.js")
    style = "\n".join(load(ASSETS/name) for name in ("type.css","icons.css","viewer.css","workbench.css"))
    scripts = "\n;".join(load(ASSETS/name) for name in ("bridge.js","spatial.js","argument.js","notebook.js","discuss.js","viewer.js"))
    # Trim indentation in the standalone copy only when no JS string spans lines.
    if "`" not in scripts and "\\\n" not in scripts:
        scripts = re.sub(r"(?m)^[ \t]+", "", scripts)
    return (template.replace("@@STYLE@@",style)
            .replace("@@CONNECT@@","'self'" if bundle.get("live") else "'none'").replace("@@MATH@@",math)
            .replace("@@SCRIPT@@",scripts)
            .replace("@@NONCE@@",nonce)
            .replace("@@TITLE@@",html.escape(review["title"]).replace("@","&#64;")).replace("@@DATA@@",payload))


def render(doc, review, out, meta=None, pdf=None, *, start_in_3d=False, graphics=None):
    bundle = bundle_data(doc, review, meta, pdf, graphics)
    if start_in_3d:
        bundle["initialView"] = "galaxy"
    write_bundle(bundle,out)


def write_bundle(bundle,out,*,archive=False):
    from fieldbook import atomic
    doc,review,meta=bundle["doc"],bundle["review"],bundle.get("meta")
    page = viewer(bundle)
    reviewed, total = len(review["flow"]),len(doc["paragraphs"])
    report = markdown(doc,review,meta)
    out.mkdir(mode=0o700,parents=True,exist_ok=True)
    if archive:
        for name,data in (("source",doc),("review",review),("crossref",meta)):
            if data is not None:
                atomic(out/(name+".json"),json.dumps(data,ensure_ascii=False,indent=2)+"\n")
    atomic(out/"report.md",report)
    atomic(out/"diagram.mmd",diagram(review))
    atomic(out/"report.html",page)
    if len(bundle["figures"])<len(review.get("exhibits",[])):
        print("Warning: some exhibits need --pdf or --graphic REF=FILE to display.",file=sys.stderr)
    counts = [(len(review[key]), label) for key,label in
              (("nodes","node"),("edges","link"),("issues","suggestion"))]
    details = ", ".join(f"{n} {label}{'' if n==1 else 's'}" for n,label in counts)
    if not archive:
        print(f"Reviewed {reviewed}/{total} paragraph{'' if total==1 else 's'}, {details}. Open {out/'report.html'}")


def norm(text):
    return "".join(c for c in unicodedata.normalize("NFKC",text).casefold() if c.isalnum())


def lookup(record):
    doi = re.sub(r"^https?://(?:dx\.)?doi\.org/","",record.get("doi","").strip(),flags=re.I)
    if not re.fullmatch(r"10\.[0-9]{4,9}/[-._;()/:A-Za-z0-9+]{1,190}",doi):
        return {"state":"No standard DOI found"}
    url = "https://api.crossref.org/works/"+urllib.parse.quote(doi, safe="/")
    req = urllib.request.Request(url, headers={"User-Agent":"PaperLogic/2.0 (DOI bibliographic lookup)","Accept":"application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            payload = json.loads(response.read(4_000_000))["message"]
        title = (payload.get("title") or [""])[0]
        year = str(payload.get("issued",{}).get("date-parts",[[None]])[0][0] or "")
        same = norm(title)==norm(record.get("title","")) and title and doi.lower()==payload["DOI"].lower()
        state = "DOI and title match" if same else "Check title and DOI"
        if year and record.get("year") and year!=record["year"]:
            state += "  /  Check publication year"
        return {"doi":doi,"title":title,"year":year,"state":state}
    except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        return {"doi":doi,"state":"Lookup incomplete  /  "+str(exc)[:140]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest="cmd", required=True)
    lib = cmds.add_parser("library",help="Show or select the shared Paper Logic folder")
    lib.add_argument("--set",type=Path,metavar="FOLDER",dest="folder")
    lib.add_argument("--list",action="store_true",help="List saved papers without opening them")
    lib.add_argument("--offered",action="store_true",help="Remember that optional Mac installation has already been offered")
    models=cmds.add_parser("models",help="List Codex CLI models or set the local reader preference")
    choice=models.add_mutually_exclusive_group()
    choice.add_argument("--set",dest="model",metavar="MODEL")
    choice.add_argument("--default",dest="model",action="store_const",const="")
    title = cmds.add_parser("title",help="Find a saved reading or prepare a paper for review by this AI session")
    title.add_argument("name",nargs="+",help="Title, short name or arXiv ID")
    title.add_argument("--public",action="store_true",help="Search arXiv on a local miss and download a unique match")
    title.add_argument("--arxiv",help="Use this verified arXiv ID for the title")
    title.add_argument("--source",type=Path,help="Select a local .tex, .zip, .pdf or report.html")
    title.add_argument("--pdf",type=Path,help="Matching PDF for a local LaTeX source")
    a = cmds.add_parser("extract",help="Index a UTF-8 .tex file or project ZIP, no LaTeX execution")
    a.add_argument("source", type=Path)
    a.add_argument("--main",help="Main .tex entry inside a ZIP")
    a.add_argument("--root",help="Root for a .tex project that uses sibling directories")
    b = cmds.add_parser("render",help="Validate an agent-authored review and build the offline viewer")
    b.add_argument("--start-in-3d", action="store_true", help="Open the offline report on its star map")
    q = cmds.add_parser("context", help="Read the evidence for a saved selection in this AI session")
    q.add_argument("source",type=Path,help="Standalone report.html or source.json with review.json")
    q.add_argument("review",type=Path,nargs="?",help="Review JSON when using a source index")
    q.add_argument("--target",required=True,help="A sentence ID such as s12, summary:p5, claim:causal or step:causal:1:1")
    q.add_argument("--compare",default="",help="Additional sentence ID")
    notes = cmds.add_parser("notes",help="Read this paper's private notebook or add an anchored note")
    notes.add_argument("report",type=Path,help="Paper title, standalone report.html or source.json")
    notes.add_argument("--json",action="store_true",help="Include entry metadata and exact anchors")
    notes.add_argument("--find",default="",help="Filter by text, sentence, comparison or cited source")
    notes.add_argument("--recent",type=int,help="Return the latest N matching entries")
    notes.add_argument("--thread",help="Restrict the results to one saved conversation")
    notes.add_argument("--add",help="Save a note body locally. Requires --sentence.")
    notes.add_argument("--title",default="")
    notes.add_argument("--sentence",help="Exact sentence anchor or comparison or quoted source. Required for --add.")
    start = cmds.add_parser("start",help="Start or reuse a background reader, printing its verified private address")
    start.add_argument("report",type=Path,help="Paper title or report.html")
    start.add_argument("--agent",choices=("auto","codex","claude","host"),default="host")
    start.add_argument("--source-id",help=argparse.SUPPRESS)
    start.add_argument("--browser",action="store_true",help="Open the default browser only when no reading tab is active")
    stop = cmds.add_parser("stop",help="End this paper's background session without deleting its files")
    stop.add_argument("report",type=Path)
    live = cmds.add_parser("serve", help="Ask an installed agent about a saved review")
    reopen = cmds.add_parser("open", help="Start a local discussion from a saved standalone report")
    reopen.add_argument("--managed",action="store_true",help=argparse.SUPPRESS)
    reopen.add_argument("report", type=Path, help="Standalone report.html, including embedded exhibits")
    for cmd in (live,reopen):
        cmd.add_argument("--start-in-3d", action="store_true",help="Open on the star map")
        cmd.add_argument("--review-on-click", action="store_true",help="Send selected paragraphs to the CLI automatically")
        cmd.add_argument("--browser",action="store_true",help="Open the private local address in the default browser")
        cmd.add_argument("--agent", choices=("codex", "claude","host"), required=True)
    for cmd in (b,live):
        cmd.add_argument("source", type=Path)
        cmd.add_argument("review", type=Path)
        cmd.add_argument("--metadata",type=Path)
        cmd.add_argument("--pdf",type=Path,help="Local matching PDF for optional evidence crops (Poppler)")
        cmd.add_argument("--graphic",action="append",metavar="REF=FILE",
                         help="LaTeX figure by label, e.g. --graphic fig:overview=overview.png (repeatable)")
    c = cmds.add_parser("crossref",help="Send selected DOI identifiers to api.crossref.org")
    c.add_argument("source",type=Path)
    c.add_argument("--keys",nargs="+",required=True,help="Explicit BibTeX keys (up to 10)")
    for cmd in (a,b,c):
        cmd.add_argument("-o","--out",type=Path,required=cmd!=b,help="Output file (render: explicit export outside the library)")
    args = parser.parse_args()
    if args.cmd=="models":
        import codex_models
        print(json.dumps(codex_models.options(args.model),ensure_ascii=False,indent=2))
        return
    if args.cmd=="library":
        import library
        data=library.configure(args.folder) if args.folder else library.offered() if args.offered else library.status()
        if args.list and data["state"]=="configured":
            data["papers"]=[dict(title=row["title"],out=str(path),ready=(path/"report.html").is_file())
                            for path,row in library.inventory()]
        print(json.dumps(data,ensure_ascii=False,indent=2))
        return
    if args.cmd=="title":
        from library import resolve
        data = resolve(" ".join(args.name),source=args.source,pdf=args.pdf,online=args.public,arxiv=args.arxiv)
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return
    if args.cmd in ("start","stop","notes") and args.report.suffix.lower() not in (".htm",".html",".json"):
        from library import find_saved
        result=find_saved(str(args.report))
        if result["state"]!="ready":
            print(json.dumps(result,ensure_ascii=False,indent=2))
            return
        args.report=Path(result["report"])
    if args.cmd in ("start","stop"):
        from fieldbook import Notebook
        from live import start, stop
        bundle = saved_report(args.report)
        doc = bundle["doc"]
        if getattr(args,"source_id",None):
            require(doc["source_id"]==args.source_id,"This app belongs to a different manuscript.")
        book = Notebook(args.report.parent,doc,args.report)
        if args.cmd=="stop":
            book.prepare()
            stop(book)
            return
        result = start(args.report,bundle,args.agent,book,args.browser)
        print(json.dumps(result,indent=2))
        return
    if args.cmd=="notes":
        from fieldbook import Notebook
        html_report=args.report.suffix.lower() in (".htm",".html")
        doc=saved_report(args.report)["doc"] if html_report else read(args.report)
        require(doc.get("source_id")==source_id(doc),"Notebook source mismatch")
        book=Notebook(args.report.parent,doc,args.report if html_report else None)
        require(args.recent is None or args.recent>0,"Choose a positive number of entries")
        sid=args.sentence.strip().lower() if args.sentence else ""
        require(not args.sentence or sid in book.sentences,"Unknown notebook sentence")
        if args.add is not None:
            require(sid,"Use --sentence s12 with --add")
            saved=book.add(sid,args.add,args.title)
            data={**book.empty(),"revision":saved["revision"],"items":[saved["item"]]}
        else:
            data=book.read()
            if sid:
                data["items"]=[x for x in data["items"] if sid in (x["sid"],x["compare"])
                               or any(l["sid"]==sid for l in x["links"])]
        if args.find.strip():
            part=args.find.strip().casefold()
            data["items"]=[x for x in data["items"] if part in json.dumps(list(x.values()),ensure_ascii=False).casefold()]
        if args.thread:
            data["items"]=[x for x in data["items"] if x.get("thread")==args.thread]
        if args.recent:
            data["items"]=sorted(data["items"], key=lambda x:x["updated"], reverse=True)[:args.recent]
        if args.thread:
            data["items"].sort(key=lambda x:x["created"])
        print(json.dumps(data,ensure_ascii=False,indent=2) if args.json else book.export(data,beside=True))
        return
    if args.cmd=="context":
        bundle = bundle_data(read(args.source),read(args.review)) if args.review else saved_report(args.source)
        print(json.dumps(discussion.context(bundle,args.target,args.compare),ensure_ascii=False,indent=2))
        return
    if args.cmd in ("render", "serve", "open"):
        if args.cmd=="open":
            bundle = saved_report(args.report)
        else:
            doc, review = read(args.source), read(args.review)
            meta = read(args.metadata) if args.metadata else None
            if args.cmd=="render":
                if args.out is not None:
                    render(doc, review, args.out, meta, args.pdf, start_in_3d=args.start_in_3d, graphics=args.graphic)
                    return
                import library
                result=library.status()
                if result["state"]=="configured":
                    bundle=bundle_data(doc,review,meta,args.pdf,args.graphic)
                    if args.start_in_3d:
                        bundle["initialView"]="galaxy"
                    result=library.publish(bundle,args.source)
                print(json.dumps(result,ensure_ascii=False,indent=2))
                return
            bundle = bundle_data(doc,review,meta,args.pdf,args.graphic)
        from live import serve
        if args.start_in_3d:
            bundle["initialView"]="galaxy"
        from fieldbook import Notebook
        report=args.report if args.cmd=="open" else None
        directory=report.parent if report else args.review.parent
        serve(bundle,args.agent,viewer,automatic=args.review_on_click,launch_browser=args.browser,
              managed=getattr(args,"managed",False),
              notebook=Notebook(directory,bundle["doc"],report))
        return
    require(args.out.suffix.lower()==".json" and args.out.resolve()!=args.source.resolve(),
            "Write to a distinct .json output file.")
    if args.cmd=="extract":
        doc = Reader(Project(args.source,args.main,args.root)).extract()
        save(args.out,doc)
        count = sum(len(p["sentences"]) for p in doc["paragraphs"])
        print(f"{doc['source_id']}  /  {len(doc['paragraphs'])} blocks  /  {count} sentences  /  "
              f"{len(doc['references'])} citations  /  {len(doc['omissions'])} non-prose blocks omitted")
        for w in doc["warnings"]:
            print("Warning:",w,file=sys.stderr)
    else:
        doc = read(args.source)
        require(doc['source_id']==source_id(doc),"Source index changed. Re-extract before lookup.")
        require(len(args.keys)<=10 and all(key in doc["references"] for key in args.keys),
                "Select at most 10 known reference keys.")
        records = {}
        for key in dict.fromkeys(args.keys):
            if records:
                time.sleep(1)
            records[key] = lookup(doc["references"][key])
            print(key,records[key]["state"])
        save(args.out,{"source_id":doc["source_id"],"records":records})


if __name__=="__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, zipfile.BadZipFile, RuntimeError) as exc:
        sys.exit("Paper Logic: "+str(exc))
