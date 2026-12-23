"""Keep PDF parsing on the Mac, with printed pages available beside their citations."""
import base64
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

import pdf_source
from review import require,validate
from tex_source import Project,group_end

HELPER=Path(__file__).resolve().parents[2]/"Helpers/PaperPDF"


def setup(helper=None):
    global HELPER
    if helper:
        HELPER=Path(helper)
    if HELPER.is_file():
        pdf_source.page_blocks=blocks


def run(path,mode,*args):
    require(path.is_file() and path.stat().st_size<=100*1024*1024,"Choose a PDF up to 100 MiB.")
    try:
        return subprocess.run([str(HELPER),mode,str(path),*args],timeout=70,check=True,
                              capture_output=True).stdout
    except subprocess.SubprocessError as exc:
        raise ValueError("Could not read that PDF. Use a text-based, unlocked edition or the LaTeX source.") from exc


@lru_cache(maxsize=3)
def pages(path,front):
    return json.loads(run(path,"front" if front else "text"))


def baselines(page):
    """PDFKit can split one printed line at a font change or a citation number."""
    line=None
    for x,y,w,h,text in page["lines"]:
        text=" ".join(text.split())
        if not text or h<=0:
            continue
        if line:
            a,b,width,height,prev=line
            gap=x-a-width
            if abs(y+h/2-b-height/2)<.58*max(h,height) and -.9*height<gap<1.8*height and x>=a:
                line=(a,b,max(width,x+w-a),height,prev+" "+text)
                continue
            yield line
        line=x,y,w,h,text
    if line:
        yield line


def blocks(path,front=False):
    for number,page in enumerate(pages(path,front)["pages"],1):
        lines=[]
        for x,y,w,h,text in baselines(page):
            heading=(len(text)<78 and re.match(r"^(?:[1-9]\d?|[A-Z])(?:\.\d+)*\.?\s+(?:\d+[A-Z]|[A-Z])",text)
                     and not text.endswith((".","-")) and (len(text)<=45 or w>page["width"]*.4 or h>9.5))
            if heading or pdf_source.HEAD.fullmatch(text):
                if lines:
                    yield number,"\n".join(lines)
                    lines=[]
                yield number,text
                continue
            if lines:
                left,top,width,height=last
                center=abs(x+w/2-page["width"]/2)<22 and abs(left+width/2-page["width"]/2)<22
                indent=(x-left>8 or y-top>1.65*height) and re.search(r'[.?!:][”"]?$',lines[-1])
                entry=re.match(r"^\[\d+\]\s",text) and (x<left-4 or lines[0].startswith("["))
                if (y-top<.48*h or y-top>1.86*height or abs(h-height)>.45*height or
                        (not center and abs(x-left)>24) or indent or entry or text.startswith("•")):
                    yield number,"\n".join(lines)
                    lines=[]
            lines.append(text)
            last=x,y,w,h
        if lines:
            yield number,"\n".join(lines)


def title(path):
    if not HELPER.is_file():
        return path.stem
    data=pages(path,True)
    front=" ".join(l[4] for l in data["pages"][0]["lines"])[:1400].casefold()
    meta=" ".join(data["title"].split())
    if 4<len(meta)<320 and meta.casefold() in front:
        return meta
    lines=data["pages"][0]["lines"]
    candidates=[line for line in lines[:22] if len(line[4])>=6 and line[3]<48
                and not re.match(r"^(?:arXiv:|https?:|doi:)",line[4],re.I)]
    if candidates:
        first=max(candidates,key=lambda l:l[3])
        for _,block in blocks(path,True):
            if " ".join(first[4].split()) in block and len(block)<360:
                return " ".join(block.split())
    return path.stem


def normalized_title(path):
    return re.sub(r"[\W_]", "",title(path).casefold())


def caption_key(text):
    return re.sub(r"\\[a-zA-Z]+\*?|[\W_]", "",text.casefold())[:32]


def tex_labels(doc,source):
    """Match only unchanged LaTeX files, never compile them or follow graphics paths."""
    labels={}
    project=Project(source)
    try:
        if project.entry!=doc["main"]:
            return {}
        for name,digest in doc["files"].items():
            if not name.endswith(".tex"):
                continue
            text=project.read(name)
            if hashlib.sha256(text.encode()).hexdigest()[:16]!=digest:
                return {}
            text=re.sub(r"(?<!\\)%[^\n]*","",text)
            kind=None
            for cap in re.finditer(r"\\(begin|end)\{(figure|table)\*?\}|\\caption(?:of\{(figure|table)\})?\s*(?:\[[^\]]*\]\s*)?\{",text):
                if cap[1]:
                    kind=cap[2] if cap[1]=="begin" else None
                    continue
                end=group_end(text,cap.end()-1)
                value=text[cap.end():end-1]
                tail=re.match(r"(?:\s*\\label\s*\{[^{}]+\})*",text[end:])[0]
                refs=re.findall(r"\\label\s*\{([^{}]+)\}",value+tail)
                key=caption_key(value)
                if refs and (cap[3] or kind) and len(key)>=16:
                    tag=((cap[3] or kind).title(),key)
                    labels[tag]=refs if tag not in labels else []
    finally:
        if project.zip:
            project.zip.close()
    return labels


def exhibits(bundle,path,source=None):
    """Only attach numbered figures or tables with an explicit in-text reference."""
    if not HELPER.is_file() or not path.is_file():
        return
    doc=bundle["doc"]
    is_pdf=doc["main"].lower().endswith(".pdf")
    if is_pdf:
        if path.stat().st_size>100*1024*1024 or doc["files"].get(doc["main"])!=hashlib.sha256(path.read_bytes()).hexdigest()[:16]:
            return
    else:
        if not source or Path(source).with_suffix(".pdf")!=path or path.is_symlink():
            return
        try:
            if normalized_title(path)!=re.sub(r"[\W_]", "",doc["title"].casefold()):
                return
            labels=tex_labels(doc,Path(source))
        except (ValueError,OSError,KeyError,zipfile.BadZipFile):
            return
    review=bundle["review"]
    seen=set()
    sentences=[s for p in doc["paragraphs"] for s in p["sentences"]]
    for number,page in enumerate(pages(path,False)["pages"],1):
        if len(seen)>=32:
            break
        captions=[]
        attached=[]
        for line in page["lines"]:
            m=re.match(r"^(Figure|Fig\.?|Table)\s+(S?\d+)[.:]\s+(.+)",line[4].strip(),re.I)
            if not m:
                continue
            kind="Table" if m[1].lower()=="table" else "Figure"
            title=kind+" "+m[2]
            label="Table" if kind=="Table" else r"Fig(?:ure|\.)?"
            if is_pdf:
                ids=[s["id"] for s in sentences if re.search(r"\b"+label+r"\s*"+m[2]+r"\b",s["text"],re.I)]
            else:
                ids=[]
                for ref in labels.get((kind,caption_key(m[3])),[]):
                    pattern=re.compile(r"\\(?:auto|c|C)?ref\*?\{"+re.escape(ref)+r"\}")
                    found=[s["id"] for s in sentences if pattern.search(s["text"])]
                    if found:
                        review.setdefault("labels",{})[ref]=m[2]
                        ids.extend(found)
            if not ids or title in seen:
                continue
            captions.append(title)
            attached.extend(ids)
            seen.add(title)
        if not attached:
            continue
        try:
            image=run(path,"image",str(number))
        except ValueError:
            continue
        if not image.startswith(b"\x89PNG") or len(image)>6_000_000:
            continue
        names=", ".join(captions)
        item=dict(title=names,at=list(dict.fromkeys(attached)),after=attached[0],page=number,
                  box=[0,0,min(1400,round(page["width"])),min(1400,round(page["height"]))],
                  caption=f"Original PDF, page {number}. The full page preserves labels, nearby text and captions.")
        review.setdefault("exhibits",[]).append(item)
        bundle["figures"].append(dict(**item,index=len(bundle["figures"]),format="png",
              image=base64.b64encode(image).decode("ascii"),width=int.from_bytes(image[16:20],"big"),
              height=int.from_bytes(image[20:24],"big")))
        if len(bundle["figures"])>=32:
            break
    validate(doc,review)
