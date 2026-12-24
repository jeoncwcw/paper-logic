"""Page-anchored draft for the host to check against the PDF before review."""
import hashlib
import re
import subprocess
import unicodedata
from pathlib import Path

from review import require
from tex_source import sentence_spans, source_id

# The downloadable Mac reader supplies its own PDFKit adapter.
page_blocks = None

HEAD = re.compile(r"^(?:\d+(?:\.\d+)*\.?\s+)?(?:abstract|introduction|background|"
                  r"related work|methods?|results|discussion|conclusions?|references|"
                  r"bibliography|acknowledg[e]?ments?|appendix|appendices|supplementary materials?)$", re.I)
SUPPLEMENT = re.compile(r"(?:Appendix(?:\s+[A-Z\d](?:\.\d+)*)?|Supplementary (?:Experiments|Results|"
                        r"Information|Materials?|Methods|Figures|Tables))(?:[.:]?\s+.+)?$",re.I)
LETTERED = re.compile(r"^[A-Z](?:\.\d+)*\.?\s+(?:\d+[A-Z]|[A-Z])")


def supplemental_heading(text, after_refs=False):
    return (len(text)<=76 and not re.search(r"[.?!,;]$",text)
            and (SUPPLEMENT.fullmatch(text) or after_refs and LETTERED.match(text)))


def digest(path):
    h=hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):
            h.update(chunk)
    return h.hexdigest()[:16]


def poppler(path, *flags):
    try:
        return subprocess.run(["pdftotext", "-enc", "UTF-8", *flags, str(Path(path).resolve()), "-"],
                              timeout=55, capture_output=True, check=True).stdout.decode("utf-8")
    except FileNotFoundError as exc:
        raise ValueError("PDF indexing needs Poppler pdftotext or a verified transcript.") from exc
    except (subprocess.SubprocessError, UnicodeError) as exc:
        raise ValueError("Cannot read this PDF. Check the file or use the transcript procedure.") from exc


def reading_order(pages):
    """Order page blocks, keeping a spanning table between the bands above and below it."""
    def margin(row,height,number):
        x,y,w,h,text=row
        if not height or len(text)>200 or "\n" in text or (y+h>.06*height and y<.94*height):
            return None
        # A measurement changing from one footnote to the next is not pagination.
        text=" ".join(text.split())
        if text.isdecimal():
            return y>height/2,"#"
        return y>height/2,re.sub(rf"^{number}(?=\s)|(?<=\s){number}$","#",text)
    repeats={}
    for number,_,height,rows in pages:
        for row in rows:
            key=margin(row,height,number)
            if key:
                repeats.setdefault(key,set()).add(number)
    for number,width,height,rows in pages:
        kept,omitted=[],[]
        for row in rows:
            key=margin(row,height,number)
            if key and (key[1]=="#" or len(repeats[key])>1):
                omitted.append(row[-1])
            else:
                kept.append(row)
        kept.sort(key=lambda b:(round(b[1]/2),b[0]))
        # A short heading or a single hanging citation is not evidence of a second column.
        left=right=0
        for x,y,w,h,text in kept:
            if .22*width<w<.51*width:
                if x<.3*width and x+w<.53*width:
                    left+=1+text.count("\n")
                if .48*width<=x<.62*width:
                    right+=1+text.count("\n")
        if min(left,right)<2:
            yield number,width,kept,omitted
            continue
        result,band=[],[]
        bottom=0
        # Stable sort keeps top-to-bottom order within each column.
        for row in kept:
            x,y,w,h,text=row
            spans=x<.45*width and x+w>.55*width and w>=.49*width
            if spans or (height and y-bottom>height*.071):
                result.extend(sorted(band,key=lambda item:item[0]>=width*.48))
                band.clear()
            (result if spans else band).append(row)
            bottom=max(bottom,y+h)
        result.extend(sorted(band,key=lambda item:item[0]>=width*.48))
        yield number,width,result,omitted


class Margin(str):
    """Keep removed running headers in the extraction record."""


def blocks(path, *flags):
    if page_blocks is not None:
        yield from page_blocks(path, bool(flags))
        return
    pages=[]
    lines=[]
    for row in poppler(path, "-tsv", *flags).splitlines():
        cells=row.split("\t",11)
        if len(cells)!=12:
            continue
        level,page=cells[:2]
        if level=="1":
            groups=[]
            pages.append((int(page),float(cells[8]),float(cells[9]),groups))
        elif level=="3":
            lines=[]
            groups.append((*map(float,cells[6:10]),lines))
        elif level=="4":
            lines.append((float(cells[6]),[]))
        elif level=="5" and lines:
            lines[-1][1].append(cells[-1])
    for _,_,_,groups in pages:
        for i,(x,y,w,h,lines) in enumerate(groups):
            parts=[]
            for left,words in lines:
                line=" ".join(words)
                if parts and (line.startswith(("• ","▪ ")) or
                              (9<left-x<19 and re.search(r'[.!?:][”"]?$',parts[-1]))):
                    parts.append("")
                parts.append(line)
            groups[i]=(x,y,w,h,"\n".join(parts))
    for page,_,rows,omitted in reading_order(pages):
        for text in omitted:
            yield page,Margin(text)
        for *_,text in rows:
            for part in text.split("\n\n"):
                yield page,part


def citations(text,refs):
    """Only expand printed ranges when all entries in the interval exist."""
    for group in re.findall(r"\[([\d, –—-]{1,400})\]",text):
        for item in group.split(","):
            label=item.strip()
            if label in refs:
                yield label
            else:
                span=re.fullmatch(r"([1-9]\d{0,4})\s*[-–—]\s*([1-9]\d{0,4})",label)
                if span:
                    start,end=map(int,span.groups())
                    if 0<end-start<50:
                        keys=[str(i) for i in range(start,end+1)]
                        if all(k in refs for k in keys):
                            yield from keys


def transcript(path, title):
    path = Path(path)
    rows,omitted = [],[]
    for page, text in blocks(path):
        if isinstance(text,Margin):
            omitted.append(f"p. {page}  Running header or footer  {text[:105]}")
            continue
        # Preserve potential compounds for the host to verify on the page.
        text = re.sub(r"(?<=\w)-\n(?=[a-z])", "", text)
        text = " ".join(unicodedata.normalize("NFC", text).split())
        if text and not re.match(r"^arXiv:\S+\s+\[", text):
            rows.append((page, text))
    require(rows, "No readable PDF text. Inspect the pages and use OCR or a verified transcript.")
    paras, refs, section, sid = [], {}, "Main text", 0
    reference=None
    numbered_sections = False
    start = next((i for i,(p,t) in enumerate(rows) if p<=2 and re.fullmatch("abstract",t,re.I)), 0)
    if start:
        omitted.append("Front matter before Abstract. Check the title, first figure and author notes.")
    for i in range(start, len(rows)):
        page, text = rows[i]
        if re.fullmatch(r"\d+(\.\d+)*\.?", text):
            continue
        prev = rows[i-1][1] if i and rows[i-1][0]==page else ""
        numbered = (re.fullmatch(r"\d+(\.\d+)*\.?", prev) and text[0].isupper() or
                    re.match(r"^(?:\d+(?:\.\d+)*\.?|[A-Z](?:\.\d+)*\.)\s+(?:\d+[A-Z]|[A-Z])", text))
        in_refs=bool(re.search(r"\b(references|bibliography)$", section, re.I))
        heading = HEAD.fullmatch(text) and not (numbered_sections and text=="Method")
        if (heading or supplemental_heading(text,in_refs) or
                numbered and len(text)<=76 and not text.endswith(".") and not re.search(r"[=∑⊤{}]",text)):
            section = text
            reference=None
            numbered_sections |= bool(numbered)
            continue
        if in_refs:
            # A column or a page can begin halfway through an entry and
            # contain many new references in the same physical block.
            for entry in re.split(r"\s+(?=\[\d+\](?:\s|$))",text):
                label=re.match(r"^\[(\d+)\](?:\s|$)",entry)
                if label and label[1] not in refs:
                    reference=refs[label[1]]={"raw":entry, "page":page}
                elif reference and len(reference["raw"])+len(entry)<4000:
                    previous=reference["raw"]
                    reference["raw"]=(previous[:-1] if previous.endswith("-") and entry[0].islower() else previous+" ")+entry
                    if page!=reference["page"]:
                        reference["end"]=page
                else:
                    omitted.append(f"p. {page}  {entry[:130]}")
            continue
        continues = i+1<len(rows) and rows[i+1][1][0].islower()
        # A PDF's table cells, chart labels and isolated equation glyphs are not prose.
        # Keep a trace of each removal so the original can be checked.
        if page_blocks and ((not re.search(r"[.?!。？！][”’\"')\]]?$",text) and
                re.search(r"(?:\d+(?:,\d{3})*(?:\.\d+)?\s+){2,}\d+\b|[↑↓].*[↑↓]|\d+ → \d+.*\d+ → \d+",text)) or
                (not text.endswith((".","?","!")) and len(re.findall(r"\b\d+\.\d+\s+\d+\.\d+\b",text))>=2) or
                (len(re.findall(r"[^\W\d_]{3,}",text))<2 and
                 (not re.search(r"[。？！]|[.!?]$",text) or re.search(r"[⊤∑−=]",text))) or
                (len(text)<40 and not re.search(r"[\.!?:,;-]$",text) and text.istitle())):
            omitted.append(f"p. {page}  {text[:130]}")
            continue
        if re.match(r"^(?:[∗†‡]|[0-9]+(?:th|st|nd|rd) Conference|(?:Fig(?:ure)?\.?|Table) \w+\s*[.:])", text) or (
                len(text)<64 and not continues and not re.search(r"[.?!。？！:;,-][”’\"')\]]?$",text)) or not re.search(r"[^\W\d_]{2,}",text):
            omitted.append(f"p. {page}  {text[:130]}")
            continue
        sentences = [text[a:b].strip() for a,b in sentence_spans(text) if text[a:b].strip()]
        if not sentences:
            continue
        spans = []
        if paras and paras[-1]["section"]==section:
            past = paras[-1]["sentences"][-1]
            if past["text"].endswith("-") or (text[0].islower() and not re.search(r"[.?!:]$",past["text"])):
                past["text"] = re.sub(r"-$","",past["text"]) + ("" if past["text"].endswith("-") else " ") + sentences.pop(0)
                past["end"] = page
                if not sentences:
                    continue
                spans = paras[-1]["sentences"]
        if not spans:
            paras.append({"id":f"p{len(paras)+1}", "file":path.name, "section":section, "sentences":spans})
        for sentence in sentences:
            sid += 1
            spans.append({"id":f"s{sid}", "line":page, "end":page, "text":sentence, "cites":[]})
    require(paras, "This PDF needs an inspected transcript.")
    for para in paras:
        for s in para["sentences"]:
            s["cites"]=list(dict.fromkeys(citations(s["text"],refs)))
    doc = {"version":1, "title":title, "main":path.name, "paragraphs":paras, "references":refs,
           "files":{path.name:digest(path)}, "omissions":omitted,
           "warnings":["PDF draft. Line and end are physical pages. Check columns, captions, references, "
                       "line breaks, formulas and paragraph boundaries against the rendered pages."]}
    doc["source_id"] = source_id(doc)
    return doc
