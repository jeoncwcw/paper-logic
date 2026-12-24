"""Keep PDF parsing on the Mac, with printed pages available beside their citations."""
import base64
from collections import Counter
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import re
import subprocess
import unicodedata
import zipfile
import zlib

import discussion
import pdf_source
from review import require,validate
from tex_source import Project,SKIP,group_end,visible_tex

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
def cached_pages(path,front,revision):
    return json.loads(run(path,"front" if front else "text"))


def pages(path,front):
    return cached_pages(path,front,stamp(path))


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
            gutter=a<page["width"]*.47<=x and gap>1.25*height
            if not gutter and abs(y+h/2-b-height/2)<.58*max(h,height) and -.9*height<gap<1.8*height and x>=a:
                line=(a,b,max(width,x+w-a),height,prev+" "+text)
                continue
            yield line
        line=x,y,w,h,text
    if line:
        yield line


def blocks(path,front=False):
    layout=[(n,page["width"],page.get("height",0),list(baselines(page)))
            for n,page in enumerate(pages(path,front)["pages"],1)]
    for number,span,rows,omitted in pdf_source.reading_order(layout):
        for text in omitted:
            yield number,pdf_source.Margin(text)
        lines=[]
        for x,y,w,h,text in rows:
            heading=(len(text)<78 and re.match(r"^(?:[1-9]\d?|[A-Z])(?:\.\d+)*\.?\s+(?:\d+[A-Z]|[A-Z])",text)
                     and not text.endswith((".","-")) and (len(text)<=45 or w>span*.4 or h>9.5))
            if heading or pdf_source.HEAD.fullmatch(text) or pdf_source.supplemental_heading(text):
                if lines:
                    yield number,"\n".join(lines)
                    lines=[]
                yield number,text
                continue
            if lines:
                left,top,width,height=last
                center=abs(x+w/2-span/2)<22 and abs(left+width/2-span/2)<22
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


LABEL=re.compile(r"\\label\s*\{([^{}]+)\}")
NUMBER=r"(?:[A-Za-z]?\d+[A-Za-z]?|(?-i:[IVXLCDM]{1,7}))"
CAPTION=re.compile(r"^(Figure|Fig\.?|Table|Tab\.?)\s+("+NUMBER+r")(?:\s*[.:](?:\s+(.+))?)?$",re.I)


def caption_key(text):
    plain=unicodedata.normalize("NFKC",LABEL.sub("",text)).casefold()
    return re.sub(r"\\[a-z]+\*?|[\W_]", "",plain)[:64]


def tex_labels(doc,source):
    """Match only unchanged LaTeX files, never compile them or follow graphics paths."""
    labels={}
    counts=Counter()
    project=Project(source,doc["main"] if Path(source).suffix.lower()==".zip" else None)
    try:
        if project.entry!=doc["main"]:
            return {}
        for name,digest in doc["files"].items():
            if not name.lower().endswith(".tex"):
                continue
            text=project.read(name)
            if hashlib.sha256(text.encode()).hexdigest()[:16]!=digest:
                return {}
            text=visible_tex(text,lambda m:m[0] if m.re is SKIP else " ")
            counts.update(LABEL.findall(text))
            kind=None
            for cap in re.finditer(r"\\(begin|end)\{(figure|table)\*?\}|\\caption(?:of\{(figure|table)\})?\s*(?:\[[^\]]*\]\s*)?\{",text):
                if cap[1]:
                    kind=cap[2] if cap[1]=="begin" else None
                    continue
                end=group_end(text,cap.end()-1)
                value=text[cap.end():end-1]
                tail=re.match(r"(?:\s*\\label\s*\{[^{}]+\})*",text[end:])[0]
                refs=LABEL.findall(value+tail)
                key=caption_key(value)
                if refs and (cap[3] or kind) and len(key)>=16:
                    tag=((cap[3] or kind).title(),key)
                    labels[tag]=refs if tag not in labels else []
    finally:
        if project.zip:
            project.zip.close()
    return {k:[ref for ref in refs if counts[ref]==1] for k,refs in labels.items()}


def caption_text(lines,i,kind,first,labels):
    """Join up to four tightly spaced caption lines. Never match a short prefix."""
    x,y,_,h,_=lines[i]
    text=first or ""
    for j in range(i,min(i+4,len(lines))):
        if j!=i:
            a,b,_,hh,more=lines[j]
            if not .45*h<b-y<1.9*h or abs(a-x)>4*h or abs(hh-h)>.45*h or CAPTION.fullmatch(more):
                break
            text=(text+" "+more).strip()
            y=b
        if text and (labels is None or (kind,caption_key(text)) in labels):
            return text
    return ""


def stamp(path):
    try:
        st=Path(path).stat()
        return st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns
    except OSError:
        return ()


def exhibits(bundle,path,source=None,*,expected=None):
    """Commit optional images only after matching and validating the complete set."""
    original=bundle["review"]
    if original.get("exhibits") or bundle["figures"]:
        return
    doc=bundle["doc"]
    review=dict(original,labels=dict(original.get("labels",{})))
    images=[]
    try:
        before=stamp(path)
        if not HELPER.is_file():
            original["exhibitNote"]="Automatic page matching requires the Mac PDF reader. Check figures in the original PDF."
            return
        if not before or expected is not None and expected!=before:
            original["exhibitNote"]="The PDF moved or changed during analysis. Check this edition against the original pages."
            return
        notice=attach(doc,review,images,path,source)
        if stamp(path)!=before:
            original["exhibitNote"]="The PDF changed while its pages were being read. Check the original pages."
            return
        if not images:
            if notice:
                original["exhibitNote"]=notice
            return
        if notice:
            review["exhibitNote"]=notice
        validate(doc,review)
        targets=discussion.make_targets(doc,review)
    except (ValueError,OSError,RuntimeError,KeyError,TypeError,IndexError,zipfile.BadZipFile,zlib.error,EOFError,OverflowError):
        original["exhibitNote"]="The PDF pages could not be verified. Check figures and tables in the original file."
        return
    bundle.update(review=review,figures=images,targets=targets)


def attach(doc,review,images,path,source):
    labels=None
    if doc["main"].lower().endswith(".pdf"):
        if path.stat().st_size>100*1024*1024 or doc["files"].get(doc["main"])!=pdf_source.digest(path):
            return "The PDF has changed since indexing. Check figures against the original edition."
    else:
        if not source or Path(source).with_suffix(".pdf")!=path or path.is_symlink():
            return "The PDF could not be paired with this manuscript. Check the original figures."
        if normalized_title(path)!=re.sub(r"[\W_]", "",doc["title"].casefold()):
            return "The PDF title does not match the manuscript. Check that the source and PDF are from the same edition."
        labels=tex_labels(doc,Path(source))
    sentences=[s for p in doc["paragraphs"] for s in p["sentences"]]
    by_ref={}
    for s in sentences:
        if labels is None:
            for kind,num in re.findall(r"\b(Fig(?:ure|\.)?|Tab(?:le|\.)?)\s+("+NUMBER+r")\b",s["text"],re.I):
                by_ref.setdefault((kind[0]+num).casefold(),[]).append(s["id"])
        else:
            for group in re.findall(r"\\(?:auto|c|C)?ref\*?\s*\{([^{}]+)\}",s["text"]):
                for key in group.split(","):
                    by_ref.setdefault(key.strip(),[]).append(s["id"])
    if not by_ref:
        return
    candidates={}
    counts=Counter()
    for number,page in enumerate(pages(path,False)["pages"],1):
        if min(page["width"],page["height"])<1:
            continue
        lines=list(baselines(page))
        for i,(x,y,_,h,raw) in enumerate(lines):
            m=CAPTION.fullmatch(raw)
            if not m:
                continue
            kind="Table" if m[1][0].lower()=="t" else "Figure"
            title=kind+" "+m[2]
            text=caption_text(lines,i,kind,m[3],labels)
            refs=labels.get((kind,caption_key(text)),[]) if labels is not None else [(kind[0]+m[2]).casefold()]
            refs=[k for k in refs if k in by_ref]
            if not text or not refs:
                continue
            point=[round(max(0,min(1,v)),5) for v in (x/page["width"],(y+h/2)/page["height"])]
            caption=text[:170].rstrip()
            if len(caption)<len(text) or not caption.endswith((".","!","?","。")):
                caption+="…"
            counts.update(refs)
            candidates[title]=None if title in candidates else (number,page,refs,point,caption)
    # A caption can collide with a second page or an appendix. Omit both in that case.
    matched=set()
    entries=[]
    first={}
    total=0
    for title,row in candidates.items():
        if not row or len(entries)>=32:
            continue
        number,page,refs,point,text=row
        if any(counts[k]>1 for k in refs):
            continue
        ids=list(dict.fromkeys(sid for ref in refs for sid in by_ref[ref]))
        box=[0,0,min(1400,round(page["width"])),min(1400,round(page["height"]))]
        item=dict(title=title,at=ids,after=ids[0],page=number,box=box,caption=text,captionAt=point)
        if labels is not None:
            item["ref"]=refs[0]
            if len(refs)>1:
                item["aliases"]=refs[1:]
        if number in first:
            item["pageImage"]=first[number]
        else:
            try:
                image=run(path,"image",str(number))
            except (OSError,ValueError):
                continue
            if not image.startswith(b"\x89PNG\r\n\x1a\n") or image[12:16]!=b"IHDR" or not 24<=len(image)<=6_000_000:
                continue
            if total+len(image)>48_000_000:
                continue
            total+=len(image)
            first[number]=len(entries)
            images.append(dict(**item,index=len(entries),format="png",image=base64.b64encode(image).decode("ascii"),
                               width=int.from_bytes(image[16:20],"big"),height=int.from_bytes(image[20:24],"big")))
        if labels is not None:
            review["labels"].update(dict.fromkeys(refs,title.split()[-1]))
        matched.update(refs)
        entries.append(item)
    if entries:
        review["exhibits"]=entries
    expected=set(by_ref) if labels is None else {k for refs in labels.values() for k in refs if k in by_ref} | {
        k for k in by_ref if re.match(r"^(?:fig(?:ure)?|tab(?:le)?)[.:_-]",k,re.I)}
    if expected-matched:
        return "Some citations could not be matched to a unique PDF page. Check the figure or table number in the original PDF."
