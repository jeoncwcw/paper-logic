"""A local, read-only, edition-bound PDF view for the manuscript pane."""
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading

import library
from pdf_source import baselines, digest, reading_order
from review import require

HELPER=Path(__file__).resolve().parents[3]/"Helpers/PaperPDF"
if not HELPER.is_file() and sys.platform=="darwin" and "--managed" in sys.argv:
    local=Path(os.environ.pop("PAPER_LOGIC_PAGE_HELPER",""))
    if (local.is_absolute() and local.name=="PaperPDF" and local.parent.name.startswith("paper-logic-library-")
            and local.is_file() and not local.is_symlink() and local.parent.stat().st_uid==os.getuid()
            and not local.parent.stat().st_mode&0o077):
        HELPER=local
LIMIT=100*1024*1024


def source(folder,doc):
    """Only the library's own import record can authorize access. Exports carry no paths."""
    try:
        root=library.location()
        if not root or folder.parent!=root/"papers" or folder.resolve()!=folder:
            return
        row=library.catalog().get(str(folder.relative_to(root)),{})
        if row.get("source_id")!=doc.get("source_id") or not row.get("pdf"):
            return
        expected=library.pdf_fingerprint(doc) or row.get("companion_digest")
        if not (isinstance(expected,str) and library._collection_id(expected)):
            return
        if not HELPER.is_file() and not (shutil.which("pdftotext") and shutil.which("pdftoppm")):
            return
        cached=library.home()/"originals"/(expected+".pdf")
        if cached.is_file():
            try:
                return Pages(cached,expected)
            except (OSError,ValueError):
                pass
        return Pages(Path(row["pdf"]),expected)
    except (ValueError,TypeError,KeyError,OSError,RuntimeError,AttributeError):
        return


def ordered(data):
    """Keep text in reading order, but leave every word at its printed position."""
    require(0<len(data)<=1000,"Invalid PDF page count.")
    blocks,words,sideways=[],{},{}
    total=0
    for n,page in enumerate(data,1):
        w,h=page["width"],page["height"]
        require(0<w<100000 and 0<h<100000 and .04<w/h<25,"Invalid page bounds.")
        rows,groups=[],[]
        for row in page["lines"]:
            items=[[round(x,2),round(y,2),round(a,2),round(b,2),t] for x,y,a,b,t in row
                   if t and all(map(math.isfinite,(x,y,a,b))) and 0<a<=w and 0<b<=h
                   and 0<=x+a/2<=w and 0<=y+b/2<=h]
            if not items:
                continue
            total+=len(items)
            require(total<=360000,"Too much text for the interactive PDF view.")
            x=min(word[0] for word in items)
            y=min(word[1] for word in items)
            a=max(v[0]+v[2] for v in items)-x
            b=max(v[1]+v[3] for v in items)-y
            rows.append((x,y,a,b," ".join(v[-1] for v in items)))
            groups.append(items)
        # Sorting by vertical position reverses the paragraphs on pages
        # printed sideways. Both extractors already return those in order.
        if sum(a<b and len(g)>1 for (_,_,a,b,_),g in zip(rows,groups))>len(rows)/2:
            sideways[n]=groups
        lines=[]
        for line,start,end in baselines(w,rows):
            lines.append(line)
            words[id(line)]=[word for group in groups[start:end] for word in group]
        blocks.append((n,w,h,lines))
    return [dict(width=w,height=data[n-1]["height"],lines=sideways.get(n) or [words[id(r)] for r in rows])
            for n,w,rows,_ in reading_order(blocks)]


def poppler_layout(raw):
    pages=[]
    for row in raw.decode("utf-8").splitlines():
        cells=row.split("\t",11)
        if len(cells)!=12 or cells[0] not in ("1","5"):
            continue
        x,y,w,h=map(float,cells[6:10])
        if cells[0]=="1":
            lines=[]
            pages.append(dict(width=w,height=h,lines=lines))
            key=None
        elif pages:
            if key!=cells[1:5]:
                lines.append([])
                key=cells[1:5]
            lines[-1].append([x,y,w,h,cells[-1]])
    return pages


class Pages:
    """Read pages lazily. A changed file can never inherit another edition's anchors."""
    def __init__(self,path,expected):
        require(path.is_absolute() and path.resolve()==path and path.is_file()
                and path.suffix.lower()==".pdf","No local PDF.")
        self.path=path
        self.stamp=self.version()
        require(self.stamp[2]<=LIMIT and digest(path)==expected and self.version()==self.stamp,
                "PDF edition has changed.")
        self.pages=None
        self.quarter_turns=set()
        self.gate=threading.Lock()
        self.renderers=threading.BoundedSemaphore(2)

    def version(self):
        st=self.path.lstat()
        return st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns

    def read(self,*args):
        require(self.version()==self.stamp,"PDF edition has changed.")
        result=subprocess.run(args,timeout=40,capture_output=True,check=True).stdout
        require(self.version()==self.stamp and 0<len(result)<=64*1024*1024,"PDF edition is unavailable.")
        return result

    def layout(self):
        with self.gate:
            require(self.version()==self.stamp,"PDF edition has changed.")
            if self.pages is None:
                if HELPER.is_file():
                    raw=json.loads(self.read(HELPER,"layout",self.path))["pages"]
                else:
                    raw=poppler_layout(self.read("pdftotext","-cropbox","-enc","UTF-8","-tsv",self.path,"-"))
                    # TSV reports the unrotated crop box but already rotates
                    # the word coordinates. Use the displayed page size.
                    if raw and shutil.which("pdfinfo"):
                        meta=self.read("pdfinfo","-f","1","-l",str(len(raw)),self.path)
                        for n,angle in re.findall(rb"(?m)^Page\s+(\d+) rot:\s+(-?\d+)",meta):
                            if 1<=int(n)<=len(raw) and int(angle)%180==90:
                                self.quarter_turns.add(int(n))
                        for n in self.quarter_turns:
                            p=raw[n-1]
                            p["width"],p["height"]=p["height"],p["width"]
                self.pages=ordered(raw)
            return self.pages

    def image(self,n,pixels,clip=()):
        require(type(n) is int and 1<=n<=1000 and type(pixels) is int and 256<=pixels<=16384
                and isinstance(clip,(tuple,list)) and len(clip) in (0,4) and (clip or pixels<=4096),
                "Choose an existing page and zoom.")
        if clip:
            x,y,w,h=clip
            require(all(type(i) is int for i in clip) and 0<=x<x+w<=pixels and 0<=y<y+h<=99999
                    and w<=4096 and h<=4096,"Choose a region of the page.")
        with self.renderers:
            if HELPER.is_file():
                # The helper checks the page count before drawing. The analysis
                # window uses short-lived processes, so never reindex per page.
                data=self.read(HELPER,"render",self.path,str(n),str(pixels),*map(str,clip))
            else:
                pages=self.layout()
                require(n<=len(pages),"Choose an existing page.")
                p=pages[n-1]
                width=pixels if clip else min(pixels,max(1,round(4096*p["width"]/p["height"])))
                if clip:
                    require(y+h<=math.ceil(width*p["height"]/p["width"]),"Choose a region on this page.")
                crop=("-x",str(x),"-y",str(y),"-W",str(w),"-H",str(h)) if clip else ()
                # pdftoppm applies the scale to the unrotated axes.
                sx,sy=("-1",str(width)) if n in self.quarter_turns else (str(width),"-1")
                data=self.read("pdftoppm","-cropbox","-singlefile","-f",str(n),"-l",str(n),
                               "-scale-to-x",sx,"-scale-to-y",sy,*crop,"-png",self.path)
            require(data.startswith(b"\x89PNG\r\n\x1a\n") and data[-8:-4]==b"IEND","Unable to render this page.")
            return data
