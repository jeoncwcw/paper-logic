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
                  r"bibliography|acknowledg[e]?ments?|appendix|supplementary material)$", re.I)


def poppler(path, *flags):
    try:
        return subprocess.run(["pdftotext", "-enc", "UTF-8", *flags, str(Path(path).resolve()), "-"],
                              timeout=55, capture_output=True, check=True).stdout.decode("utf-8")
    except FileNotFoundError as exc:
        raise ValueError("PDF indexing needs Poppler pdftotext or a verified transcript.") from exc
    except (subprocess.SubprocessError, UnicodeError) as exc:
        raise ValueError("Cannot read this PDF. Check the file or use the transcript procedure.") from exc


def blocks(path, *flags):
    """Read spanning blocks first, then each column in its own reading order."""
    if page_blocks is not None:
        yield from page_blocks(path, bool(flags))
        return
    pages = {}
    for row in poppler(path, "-tsv", *flags).splitlines():
        cells = row.split("\t", 11)
        if len(cells) != 12:
            continue
        level, page = cells[:2]
        if level == "1":
            width, groups = float(cells[8]), []
            pages[int(page)] = width, groups
        elif level == "3":
            lines = []
            groups.append((float(cells[7]),float(cells[6]),float(cells[8]),lines))
        elif level == "4":
            lines.append((float(cells[6]),[]))
        elif level == "5" and lines:
            lines[-1][1].append(cells[-1])
    for page,(w,groups) in pages.items():
        groups.sort(key=lambda b:(round(b[0]/2), b[1]))
        columns = {x>=w*.49 for y,x,width,ls in groups if .27*w<width<.49*w and len(ls)>2}
        order, band = [], []
        for item in groups:
            if len(columns)==2 and item[2]<w*.51:
                band.append(item)
            else:
                order.extend(sorted(band,key=lambda b:b[1]>=w*.49))
                band.clear()
                order.append(item)
        order.extend(sorted(band,key=lambda b:b[1]>=w*.49))
        for y,x,width,ls in order:
            parts = []
            for left,words in ls:
                line = " ".join(words)
                if parts and (line.startswith(("• ","▪ ")) or
                              (9<left-x<19 and re.search(r'[.!?:][”"]?$',parts[-1]))):
                    yield page, "\n".join(parts)
                    parts.clear()
                parts.append(line)
            if parts:
                yield page, "\n".join(parts)


def transcript(path, title):
    path = Path(path)
    rows = []
    for page, text in blocks(path):
        # Preserve potential compounds for the host to verify on the page.
        text = re.sub(r"(?<=\w)-\n(?=[a-z])", "", text)
        text = " ".join(unicodedata.normalize("NFC", text).split())
        if text and not re.match(r"^arXiv:\S+\s+\[", text):
            rows.append((page, text))
    require(rows, "No readable PDF text. Inspect the pages and use OCR or a verified transcript.")
    paras, omitted, refs, section, sid = [], [], {}, "Main text", 0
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
        heading = HEAD.fullmatch(text) and not (numbered_sections and text=="Method")
        if heading or (numbered and len(text)<=76 and not text.endswith(".") and not re.search(r"[=∑⊤{}]",text)):
            section = text
            numbered_sections |= bool(numbered)
            continue
        if re.search(r"\b(references|bibliography)$", section, re.I):
            if re.match(r"^\[\d+\]\s", text):
                for entry in re.split(r"\s+(?=\[\d+\]\s)",text):
                    number = entry[1:entry.index("]")]
                    refs[number] = {"raw":entry, "page":page}
            else:
                omitted.append(f"p. {page}  {text[:130]}")
            continue
        continues = i+1<len(rows) and rows[i+1][1][0].islower()
        # A PDF's table cells, chart labels and isolated equation glyphs are not prose.
        # Keep a trace of each removal so the original can be checked.
        if page_blocks and (re.search(r"(?:\d+(?:,\d{3})*(?:\.\d+)?\s+){2,}\d+\b|[↑↓].*[↑↓]|\d+ → \d+.*\d+ → \d+",text) or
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
            for group in re.findall(r"\[([\d, ]+)\]",s["text"]):
                s["cites"].extend(k.strip() for k in group.split(",") if k.strip() in refs)
    doc = {"version":1, "title":title, "main":path.name, "paragraphs":paras, "references":refs,
           "files":{path.name:hashlib.sha256(path.read_bytes()).hexdigest()[:16]}, "omissions":omitted,
           "warnings":["PDF draft. Line and end are physical pages. Check columns, captions, references, "
                       "line breaks, formulas and paragraph boundaries against the rendered pages."]}
    doc["source_id"] = source_id(doc)
    return doc
