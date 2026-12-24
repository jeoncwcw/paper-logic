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
SUPPLEMENT = re.compile(r"(?:Appendix(?:\s+(?:[IVXL]+|[A-Z\d])(?:\.\d+)*)?|Supplementary (?:Experiments|Results|"
                        r"Information|Materials?|Methods|Figures|Tables))(?:[.:]?\s+(?-i:[A-Z0-9]).*)?$",re.I)
LETTERED = re.compile(r"^[A-Z](?:\.\d+)*\.?\s+(?:\d+[A-Z]|[A-Z])")
NUMBERED = re.compile(r"^(?:\d+(?:\.\d+)*\.?|(?:[IVXL]+|[A-Z])(?:\.\d+)*\.)\s+(?:\d+[A-Z]|[A-Z])")
ABSTRACT = re.compile(r"^abstract(?:\s*[—–−:.]\s*|\s*-\s+|\s*$)",re.I)
AUTHOR_NOTE = re.compile(r"^(?:[*∗†‡\d, ]*)(?:equal contribution\b|these authors contributed equally\b|"
                         r"(?:the )?authors? (?:is|are) (?:with|affiliated with)\b|corresponding author\b)",re.I)


def heading_shape(text):
    # A number or the word "supplementary" can start a line of running prose.
    return (len(text)<=76 and not re.search(r"[.?!,:;–-]$|[=∑⊤{}]|https?://|[a-z]{3}[.!?]\s+[A-Z]",text)
            and not re.search(r"\b(?:can be|is available|are available|will be|we (?:show|find|use))\b",text,re.I))


def numbered_heading(text):
    return bool(NUMBERED.match(text) and heading_shape(text))


def supplemental_heading(text, after_refs=False):
    return (heading_shape(text)
            and (SUPPLEMENT.fullmatch(text) or after_refs and LETTERED.match(text)))


def recover_headings(doc,updated):
    """Only attach a missing heading to a unique first sentence on the same page."""
    if (not doc["main"].lower().endswith(".pdf") or doc["files"]!=updated["files"]):
        return {}
    def anchor(row):
        s=row["sentences"][0]
        return s["line"],re.sub(r"[\s-]","",s["text"])
    by_start={}
    for p in doc["paragraphs"]:
        key=anchor(p)
        by_start[key]=p if key not in by_start else None
    omissions=set(doc.get("omissions",[]))
    result={}
    last=""
    for p in updated["paragraphs"]:
        name=p["section"]
        if last==name:
            continue
        last=name
        line,text=key=anchor(p)
        original=by_start.get(key)
        if (original and len(text)>=16 and name!=original["section"] and numbered_heading(name)
                and f"p. {line}  {name}" in omissions):
            result[original["id"]]=name
    return result


def reading_layout(doc,headings=None):
    """Correct the display of older PDF drafts without changing source or note anchors."""
    if not doc["main"].lower().endswith(".pdf"):
        return {}
    rows=doc["paragraphs"]
    first=lambda p:p["sentences"][0]
    abstract=next((i for i,p in enumerate(rows[:10]) if first(p)["line"]<=2 and
                   (ABSTRACT.match(first(p)["text"]) or p["section"].casefold()=="abstract")),None)
    result={}
    headings=headings if isinstance(headings,dict) else {}
    omissions=set(doc.get("omissions",[]))
    last=prior="Main text"
    for i,p in enumerate(rows):
        lead=first(p)
        text,section=lead["text"],p["section"]
        item={}
        if i==abstract and ABSTRACT.match(text):
            item["prefix"]=ABSTRACT.match(text)[0]
            last="Abstract"
        elif (isinstance(headings.get(p["id"]),str) and numbered_heading(headings[p["id"]])
              and f"p. {lead['line']}  {headings[p['id']]}" in omissions):
            last=headings[p["id"]]
        elif section!=prior:
            if (section.lower().startswith("supplementary ") and not supplemental_heading(section) or
                    NUMBERED.match(section) and not heading_shape(section)):
                item["before"]=section
                if i and re.search(r"[\w,]$",rows[i-1]["sentences"][-1]["text"]):
                    item["join"]=True
            else:
                last=section
        if last!=section:
            item["section"]=last
        if lead["line"]<=2 and (AUTHOR_NOTE.match(text) or
                abstract is not None and i<abstract and (re.search(r"@|\w[*†‡]?\d\b|,\s+[A-Z]\w+\s+[A-Z]",text)
                or not re.search(r"[.!?]$",p["sentences"][-1]["text"]))):
            item["credit"]=True
        if item:
            result[p["id"]]=item
        prior=section
    return result


def restored_flows(doc,review,layout):
    """Explain recovered line breaks without changing an archived analysis or its IDs."""
    repairs={}
    flows={f["id"]:f for f in review["flow"]}
    for before,after in zip(doc["paragraphs"],doc["paragraphs"][1:]):
        row=layout.get(after["id"],{})
        pid=before["id"]
        first,last=after["sentences"][0],before["sentences"][-1]
        f=flows.get(pid)
        if not row.get("join") or not f or last["id"] not in f.get("flags",[]):
            continue
        if first["line"]!=last["end"]:
            continue
        # Show the words that were absent when the AI assessed this transition.
        quote=" ".join([last["text"],row["before"],first["text"]])
        reason="The earlier text extraction split this sentence. The source continues on the same page."
        action="Read the complete sentence"
        role="Continues in the PDF"
        fixed=dict(f,continues=first["id"],moves=[*f["moves"][:-1],quote],
                   flags=[sid for sid in f["flags"] if sid!=last["id"]])
        if not fixed["flags"]:
            fixed.update(coherence="context",note=reason,rest="")
        if f.get("sentenceMap"):
            fixed["sentenceMap"]=[*f["sentenceMap"][:-1],dict(role=role,label=action)]
        if f.get("structure"):
            fixed["structure"]=[*f["structure"][:-1],dict(f["structure"][-1],role=role,text=quote)]
        for field,value in (("bridges",reason),("bridgeLabels",role)):
            if f.get(field):
                fixed[field]=[*f[field][:-1],value]
        repairs[pid]=fixed
    return repairs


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


def baselines(span,rows):
    """PDFKit can split one printed line at a font change or a citation number."""
    line=None
    for index,(x,y,w,h,text) in enumerate(rows):
        text=" ".join(text.split())
        if not text or h<=0:
            continue
        if line:
            a,b,width,height,prev=line
            gap=x-a-width
            gutter=a<span*.47<=x and gap>1.25*height
            if not gutter and abs(y+h/2-b-height/2)<.58*max(h,height) and -.9*height<gap<1.8*height and x>=a:
                line=(a,b,max(width,x+w-a),height,prev+" "+text)
                continue
            yield line,first,index
        first=index
        line=x,y,w,h,text
    if line:
        yield line,first,len(rows)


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
        if text.strip() and not re.match(r"^arXiv:\S+\s+\[", text.strip()):
            rows.append((page,unicodedata.normalize("NFC",text)))
    # Resolve soft line wraps using spellings elsewhere in this edition.
    prose="\n".join(t for _,t in rows).casefold()
    phrases=set(re.findall(r"\b(\w+)[ -](?=(\w+)\b)",prose))
    words=set(re.findall(r"\b\w+\b",prose))
    def unbreak(m):
        a,b=m.groups()
        keep=(a.casefold(),b.casefold()) in phrases and (a+b).casefold() not in words
        return a+("-" if keep else "")+b
    rows=[(n," ".join(re.sub(r"\b(\w+)-\n([a-z]\w*)",unbreak,t).split())) for n,t in rows]
    require(rows, "No readable PDF text. Inspect the pages and use OCR or a verified transcript.")
    paras, refs, section, sid = [], {}, "Main text", 0
    reference=None
    numbered_sections = False
    start = next((i for i,(p,t) in enumerate(rows) if p<=2 and ABSTRACT.match(t)), 0)
    if start:
        omitted.append("Front matter before Abstract. Check the title, first figure and author notes.")
    for i in range(start, len(rows)):
        page, text = rows[i]
        if page<=2 and ABSTRACT.match(text):
            section="Abstract"
            text=ABSTRACT.sub("",text,count=1).strip()
            if not text:
                continue
        if page<=2 and AUTHOR_NOTE.match(text):
            omitted.append(f"p. {page}  Author note  {text[:130]}")
            continue
        if re.fullmatch(r"\d+(\.\d+)*\.?", text):
            continue
        prev = rows[i-1][1] if i and rows[i-1][0]==page else ""
        numbered = (re.fullmatch(r"\d+(\.\d+)*\.?", prev) and text[0].isupper() or numbered_heading(text))
        in_refs=bool(re.search(r"\b(references|bibliography)$", section, re.I))
        heading = HEAD.fullmatch(text) and not (numbered_sections and text=="Method")
        if (heading or supplemental_heading(text,in_refs) or
                numbered and heading_shape(text)):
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
