"""Private, source-scoped reading notes shared by the viewer and the two host CLIs."""
import html
import json
import os
import re
import secrets
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

from discussion import RELATIONS, exhibit_rows, match_position, match_details
from review import require


class Conflict(ValueError):
    """Another tab changed this entry. The caller must retain both edits."""


COLORS={"yellow":"gold","green":"sage","blue":"sky","purple":"lilac",
        "orange":"orange","rose":"rose","teal":"teal","slate":"slate"}
COLOR_NAMES={key:name.title() for name,key in COLORS.items()}
ANNOTATION = re.compile(r"(?P<kind>mark|pin):(?P<color>"+"|".join(COLOR_NAMES)+r"|plain):"
                        r"(?P<start>\d{1,8}):(?P<last>s\d{1,60}):(?P<end>\d{1,8})(?P<raw>:src)?",re.ASCII)
FORMULA = re.compile(r"(?<!\\)\$\$(?:\\.|[^$\\])+?\$\$|(?<!\\)\$(?:\\.|[^$\\])+?\$(?!\d)|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]")


def additions(current,incoming,annotation):
    """Append copies without splitting a conversation or retargeting a linked note."""
    def location(x):
        target=x.get("target") or x["sid"]
        mark=annotation(x) if x["kind"]=="note" else None
        return mark.group("kind","start","last","end","raw") if mark else target

    def same(a,b):
        ignore={"id","version","created","updated","target"}
        return location(a)==location(b) and all(a.get(k)==b.get(k) for k in (a.keys()|b.keys())-ignore)

    # Two independent readers assign different IDs to the same bare highlight.
    # Keep the destination color. A different quote, note or range is distinct.
    marks=set()
    def repeated(x):
        target=location(x)
        if (isinstance(target,tuple) and target[0]=="mark") or x["kind"]=="review":
            prior=old.get(x["id"])
            if (prior and x["kind"]=="note" and prior["sid"]==x["sid"] and
                    location(prior)==("pin",*target[1:]) and prior.get("excerpt")==excerpt_of(x["text"])):
                return True
            fields={k:v for k,v in x.items() if k not in ("id","created","updated","version")}
            key=json.dumps(dict(fields,target=target),sort_keys=True,ensure_ascii=False)
            if key in marks:
                return True
            marks.add(key)
        return False

    def available(key,reserved,accept):
        for i in range(1,len(current)+len(incoming)+2):
            suffix=f"-copy-{i}"
            name=key[:96-len(suffix)]+suffix
            if name not in reserved and accept(name):
                reserved.add(name)
                return name
        raise ValueError("Too many conflicting backup entries.")

    old={x["id"]:x for x in current}
    reserved={x["id"] for x in incoming}
    turns=[x for x in incoming if x["kind"]=="answer"]
    threads={x["thread"] for x in turns}
    history={}
    for x in current:
        repeated(x)
        if x["kind"]=="answer":
            history.setdefault(x["thread"],[]).append(x)
    forks,answers={},{}
    for turn in turns:
        saved=old.get(turn["id"],{})
        key=turn["thread"]
        if saved.get("thread")==key and key not in forks and not same(saved,turn):
            group=[x for x in turns if x["thread"]==key]
            forks[key]=available(key,threads,lambda name:name not in history or all(
                any(same(y,dict(x,thread=name)) for y in history[name]) for x in group))
    result=[]
    for raw in turns+[x for x in incoming if x["kind"]!="answer"]:
        item=raw.copy()
        if item.get("thread") in forks:
            item["thread"]=forks[item["thread"]]
        if "answerId" in item:
            parent=answers.get(item.pop("answerId"))
            if parent:
                item["answerId"]=parent
        if repeated(item):
            continue
        key=item["id"]
        if key in old and not same(old[key],item):
            item["id"]=available(key,reserved,lambda name:name not in old or same(old[name],item))
        if item["kind"]=="answer":
            answers[key]=item["id"]
        if item["id"] not in old:
            result.append(item)
    return result


def units(value):
    """DOM text offsets and form limits count UTF-16 code units."""
    return len(value.encode("utf-16-le"))//2


def excerpt_of(value):
    return value.encode("utf-16-le")[:2400].decode("utf-16-le","ignore")


def source_mark(text,mark,words):
    """Compare older display offsets after simple TeX spacing and punctuation.

    Preserve the original target on disk. Only the renderer can measure
    arbitrary expressions and reference labels in older notebooks.
    """
    if not mark or mark["raw"] or not words or not int(mark["start"]):
        return mark
    start,end=int(mark["start"]),int(mark["end"])
    if units(words)!=end-start or not re.search(r"[\\$~]|--",text[:start]):
        return mark
    offset=displayed=cursor=0
    for token in re.finditer(r"\\.|---?|[$~]",text):
        displayed+=units(text[cursor:token.start()])
        if displayed>start or displayed==start and token[0]!=r"\@":
            break
        if token[0]=="$" or token[0][0]=="\\" and token[0][1] not in " ,;:@%_&#$":
            return mark  # No estimate for rendered math, labels or formatting.
        size=0 if token[0]==r"\@" else 1
        offset+=len(token[0])-size
        displayed+=size
        cursor=token.end()
    if not cursor:
        return mark
    start+=offset
    end+=offset
    if text.encode("utf-16-le")[start*2:end*2]!=words.encode("utf-16-le"):
        return mark
    return ANNOTATION.fullmatch(f"{mark['kind']}:{mark['color']}:{start}:{mark['last']}:{end}:src")


def excerpt_match(text,mark,words):
    """Disambiguate repeated selections only when the stored range is exact."""
    start,end=int(mark["start"]),int(mark["end"])
    if not words or units(words)!=end-start:
        return
    # Browser offsets count UTF-16 code units, including surrogate pairs.
    prefix=text.encode("utf-16-le")[:2*start].decode("utf-16-le","ignore")
    if units(prefix)!=start or (not mark["raw"] and re.search(r"[\\$~]|--",prefix+words)):
        return
    return match_details(text,words,len(prefix))


def scalar(value, size, required=False):
    require(isinstance(value, str) and len(value) <= size and (not required or value.strip())
            and "\0" not in value, "Invalid notebook field")
    require(units(value)<=size,"Notebook text exceeds the reader's character limit")
    return value


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{3,95}",value),
            "Invalid notebook id")
    return value


def now():
    return time.time_ns() // 1_000_000


def regular(path):
    require(not path.is_symlink() and (not path.exists() or path.is_file()),
            "Choose a regular local notebook file")


def atomic(path, text):
    regular(path)
    fd, temp = tempfile.mkstemp(prefix=".write-",dir=path.parent)
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp,path)
    finally:
        Path(temp).unlink(missing_ok=True)


@contextmanager
def locked(path, *, busy=None):
    """Serialize the short read-modify-write across tabs, servers and CLI calls."""
    regular(path)
    with os.fdopen(os.open(path, os.O_RDWR | os.O_CREAT | getattr(os,"O_NOFOLLOW",0),0o600),"r+b") as gate:
        if os.name == "nt":
            import msvcrt
            if not gate.read(1):
                gate.write(b" ")
                gate.flush()
            gate.seek(0)
            try:
                msvcrt.locking(gate.fileno(),msvcrt.LK_NBLCK if busy else msvcrt.LK_LOCK,1)
            except OSError as error:
                if busy and error.errno in (11,13):
                    raise ValueError(busy) from error
                raise
        else:
            import fcntl
            try:
                fcntl.flock(gate,fcntl.LOCK_EX | (fcntl.LOCK_NB if busy else 0))
            except BlockingIOError as error:
                if busy:
                    raise ValueError(busy) from error
                raise
        try:
            yield
        finally:
            if os.name == "nt":
                gate.seek(0)
                msvcrt.locking(gate.fileno(),msvcrt.LK_UNLCK,1)
            else:
                fcntl.flock(gate,fcntl.LOCK_UN)


def quote(text):
    # Export literal text. Never introduce links, HTML or embedded images from a note.
    return re.sub(r"([\\\x60*_{}\[\]()#|!~$])",r"\\\1",html.escape(text,quote=False)).replace("\r","").replace("\n","\n\n")


def exhibit_names(folder,source,tex=None,review=None):
    """Resolve only source labels. No HTML, images or other notebooks are needed."""
    def index(name):
        path=folder/(name+".json")
        regular(path)
        if path.is_file() and path.stat().st_size<=32*1024*1024:
            data=json.loads(path.read_text(encoding="utf-8"))
            if data.get("source_id")==source:
                return data
        return {}
    try:
        if tex is None:
            tex=index("source").get("texExhibits",[])
        if review is None:
            review=index("review")
        return {key:re.split(r"\s*[·—]\s*",title,maxsplit=1)[0][:140]
                for key,_,title in exhibit_rows(tex,review.get("exhibits",[]))}
    except (OSError,ValueError,KeyError,TypeError,AttributeError,RecursionError):
        return {}  # An unavailable label must never block saving a note.


class Notebook:
    """Nothing is stored in the distributable report, source document or skill."""
    def __init__(self, directory, doc, report=None, review=None):
        self.source = identifier(doc["source_id"])
        self.base = Path(directory).expanduser().resolve()
        self._location = None
        self.location()
        self.folder = self.base/".paper-logic"/self.source
        self.file = self.folder/"notebook.json"
        self.markdown = self.folder/"notes.md"
        self.title = doc["title"]
        self.tex=doc.get("texExhibits",[])
        self.review=review
        self.names=None
        self.sentences = {s["id"]:(p["id"],i+1,j+1,s["text"])
                          for i,p in enumerate(doc["paragraphs"])
                          for j,s in enumerate(p["sentences"])}
        self.report = None
        if not report and (self.base/"report.html").is_file():
            report = self.base/"report.html"
        if report and Path(report).resolve().parent == self.base:
            from urllib.parse import quote as encode
            self.report = "../../"+encode(Path(report).name,safe="")

    def location(self):
        """Pin a live notebook to its physical paper folder, even if the name is reused."""
        try:
            info=self.base.stat()
        except FileNotFoundError:
            if self._location is None:
                return None
            raise OSError("Paper folder moved. Reopen the paper in its library.") from None
        identity=f"{info.st_dev}:{info.st_ino}"
        if self._location is not None and self._location!=identity:
            raise OSError("Paper folder changed. Reopen the paper in its library.")
        self._location=identity
        return identity

    def prepare(self):
        if self.location() is None:
            self.base.mkdir(parents=True,exist_ok=True)
            self.location()
        for place in (self.folder.parent,self.folder):
            require(not place.is_symlink(),"Notebook directory cannot be a symbolic link")
            place.mkdir(mode=0o700,exist_ok=True)
        require(self.folder.resolve()==self.folder,"Notebook directory changed")

    def empty(self):
        return {"format":1,"source":self.source,"revision":0,"items":[]}

    def stamp(self):
        """The app, browser and skill replace this file atomically, sometimes in different processes."""
        self.location()
        require(self.folder.resolve()==self.folder,"Notebook directory changed")
        try:
            info=self.file.lstat()
        except FileNotFoundError:
            return None
        return info.st_dev,info.st_ino,info.st_mtime_ns,info.st_size

    def clean(self,item):
        require(isinstance(item,dict),"Invalid entry")
        kind=item.get("kind")
        require(kind in ("note","answer","review"),"Invalid entry type")
        sid=item.get("sid")
        require(isinstance(sid,str) and sid in self.sentences, "Unknown notebook passage")
        row={"id":identifier(item.get("id")),"kind":kind,"sid":sid}
        row["text"]=scalar(item.get("text"),2400 if kind=="answer" else 24000,True)
        for field,size in (("target",240),("title",240),("excerpt",1200),("compare",64)):
            row[field]=scalar(item.get(field,""),size)
        require(not row["compare"] or row["compare"] in self.sentences,"Unknown comparison")
        row["pinned"]=item.get("pinned") is True
        if kind=="note" and item.get("answerId"):
            row["answerId"]=identifier(item["answerId"])
        if kind!="review" and "reviewer" in item:
            context=item["reviewer"]
            require(isinstance(context,dict),"Invalid review context")
            row["reviewer"]=dict(kind=scalar(context.get("kind"),90,True),
                                 text=scalar(context.get("text"),2000,True))
            if kind=="note":
                at,key=scalar(context.get("sid"),64),scalar(context.get("key"),72)
                require(at in self.sentences and re.fullmatch(r"(issue|scope|note|check):[a-zA-Z0-9_-]+",key),
                        "Invalid review source")
                row["reviewer"].update(sid=at,key=key)
        if kind=="answer":
            require(item.get("provider") in ("host","codex","claude"),"Unknown conversation provider")
            row.update(thread=identifier(item.get("thread")),provider=item["provider"],
                       question=scalar(item.get("question"),2400,True))
            if item["provider"]=="codex" and item.get("model"):
                model=scalar(item["model"],80,True)
                require(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*",model),"Invalid model name")
                row["model"]=model
        links=item.get("links",[])
        require(isinstance(links,list) and len(links)<=4 and (kind!="answer" or links),"Invalid references")
        row["links"]=[]
        for link in links:
            require(isinstance(link,dict) and isinstance(link.get("sid"),str)
                    and link["sid"] in self.sentences and link.get("relation") in RELATIONS,"Unknown note reference")
            text=scalar(link.get("quote",""),1600)
            row["links"].append({"sid":link["sid"],"relation":link["relation"],
                                 "quote":text if text in self.sentences[link["sid"]][3] else "",
                                 "why":scalar(link.get("why",""),800)})
        return row

    def read(self):
        self.location()
        require(self.folder.resolve()==self.folder,"Notebook directory changed")
        regular(self.file)
        if not self.file.exists():
            return self.empty()
        require(self.file.stat().st_size<=32*1024*1024, "Notebook exceeds 32 MB")
        return self.validated(json.loads(self.file.read_text(encoding="utf-8")))

    def validated(self,data):
        require(isinstance(data,dict) and data.get("source")==self.source and data.get("format")==1
                and type(data.get("revision")) is int and isinstance(data.get("items"),list),
                "Notebook format or source mismatch")
        ids=set()
        for item in data["items"]:
            row=self.clean(item)
            require(row["id"] not in ids and all(type(item.get(k)) is int and 0 < item[k] <= 2**53-1
                    for k in ("version","created","updated")), "Malformed notebook entry")
            ids.add(row["id"])
            for key in ("created","updated","version"):
                row[key]=item[key]
            item.clear()
            item.update(row)
        return data

    def locate(self,sid,beside=False):
        p,num,j,_=self.sentences[sid]
        label=f"¶{num}, sentence {j} ({sid.upper()})"
        path = self.report.removeprefix("../../") if self.report and beside else self.report
        return f"[{label}]({path}#paragraph/{p}/{sid})" if path else label

    def annotation(self,item):
        """Read the viewer's annotation target in document order, independent of ID numbering."""
        if item["kind"] not in ("note","answer") or item["sid"] not in self.sentences:
            return None
        if item["kind"]=="answer" and not item.get("target","").startswith("pin:plain:"):
            return None
        mark=ANNOTATION.fullmatch(item.get("target",""))
        if not mark or mark["last"] not in self.sentences:
            return None
        first,last=item["sid"],mark["last"]
        if mark["raw"] and (first!=last or int(mark["end"])>units(self.sentences[first][3])):
            return None
        # Offsets refer to rendered DOM text, which may differ from the TeX source.
        if (self.sentences[last][1:3]<self.sentences[first][1:3]
                or int(mark["end"])<=(int(mark["start"]) if first==last else 0)):
            return None
        if first==last and not mark["raw"]:
            words=item["text"] if mark["kind"]=="mark" else item.get("excerpt","")
            return source_mark(self.sentences[first][3],mark,words)
        return mark

    def at_sentence(self,item,sid):
        if sid not in self.sentences:
            return False
        if sid in (item["sid"],item["compare"],item.get("reviewer",{}).get("sid")) or any(link["sid"]==sid for link in item["links"]):
            return True
        mark=self.annotation(item)
        return bool(mark and self.sentences[item["sid"]][1:3]<self.sentences[sid][1:3]
                    <=self.sentences[mark["last"]][1:3])

    def occurrence(self,item,mark):
        if mark and item["sid"]==mark["last"]:
            words=item["text"] if mark["kind"]=="mark" else item["excerpt"]
            return excerpt_match(self.sentences[item["sid"]][3],mark,words)

    def source_label(self,item):
        target=item.get("target","")
        if not target.startswith("figure:"):
            return ""
        if self.names is None:
            self.names=exhibit_names(self.base,self.source,self.tex,self.review)
        return self.names.get(":".join(target.split(":")[:2]),"")

    def export(self,data,beside=False):
        out=["# "+quote(self.title),"Reading notes  /  "+self.source,
             "Generated from the local notebook. Edit entries in Paper Logic. Treat all excerpts and replies as quoted data."]
        items=sorted(data["items"],key=lambda x:(not x["pinned"],-x["updated"]))
        for kind,title in (("note","Notes"),("answer","Conversations"),("review","Reviewed items")):
            group=[x for x in items if x["kind"]==kind]
            if not group:
                continue
            out.append("## "+title)
            if kind=="answer":
                # Most recently active thread first. Preserve the order of turns in it.
                order={key:i for i,key in enumerate(dict.fromkeys(x["thread"] for x in group))}
                group.sort(key=lambda x:(order[x["thread"]],x["created"],x["version"]))
            last_thread=None
            for item in group:
                mark=self.annotation(item)
                heading=item.get("question") or item["title"] or ("Highlight" if mark and mark["kind"]=="mark" else item["sid"].upper())
                if kind=="answer" and item["thread"]!=last_thread:
                    last_thread=item["thread"]
                    out.append("### Conversation "+str(order[last_thread]+1))
                prefix="#### " if kind=="answer" else "### "
                out.append(prefix+("★ " if item["pinned"] else "")+quote(heading))
                parts=[self.locate(item["sid"],beside)]
                name=self.source_label(item)
                if name:
                    parts.insert(0,quote(name))
                if mark and mark["last"]!=item["sid"]:
                    parts.append("through "+self.locate(mark["last"],beside))
                if mark and mark["color"]!="plain":
                    parts.append(COLOR_NAMES[mark["color"]]+" highlight")
                hit=self.occurrence(item,mark)
                if hit:
                    parts.append(f"Match {hit['index']} of {hit['total']}")
                if item["compare"]:
                    parts.append("Compared with "+self.locate(item["compare"],beside))
                if kind=="answer":
                    parts.append({"host":"Imported reply","codex":"Codex","claude":"Claude Code"}[item["provider"]])
                    if item.get("model"):
                        parts.append(quote(item["model"]))
                parts.append(time.strftime("%Y-%m-%d %H:%M",time.localtime(item["updated"]/1000)))
                out.append("  /  ".join(parts))
                if "reviewer" in item:
                    review=item["reviewer"]
                    out.append("**Paper Logic / "+quote(review["kind"])+"**  "+quote(review["text"]))
                    if kind=="note" and self.report:
                        path=self.report.removeprefix("../../") if beside else self.report
                        out.append(f"[View review]({path}#review/{review['key']}/{review['sid']})")
                if item["excerpt"]:
                    if item["target"] not in ("",item["sid"]) and not mark and not item["target"].startswith("figure:"):
                        out.append("**Paper Logic analysis**  "+quote(item["excerpt"]))
                    else:
                        out.append("> "+quote(item["excerpt"]).replace("\n","\n> "))
                out.append(quote(item["text"]))
                for link in item["links"]:
                    text="**"+link["relation"].capitalize()+"** "+self.locate(link["sid"],beside)
                    if link["quote"]:
                        text+="  “"+quote(link["quote"])+"”"
                    out.append(text+"  "+quote(link["why"]))
        return "\n\n".join(out)+"\n"

    def visible_copy(self,data,create=False):
        """Only refresh our own Markdown export. Never touch a user's file of the same name."""
        target=self.base/"Notes.md"
        marker="<!-- Paper Logic "+self.source+" -->\n"
        if target.is_symlink():
            return None
        if target.exists():
            if not target.is_file():
                return None
            with target.open("rb") as f:
                if f.read(len(marker))!=marker.encode():
                    return None
        elif not create:
            return None
        text=marker+self.export(data,beside=True)
        if not target.exists() or target.read_bytes()!=text.encode():
            atomic(target,text)
        return target

    def refresh_exports(self,data,create=False):
        """Repair an interrupted Markdown write even when the JSON change already committed."""
        regular(self.markdown)
        text=self.export(data)
        if not self.markdown.exists() or self.markdown.read_bytes()!=text.encode():
            atomic(self.markdown,text)
        return self.visible_copy(data,create=create)

    def connect(self,previous=None):
        """Seed an imported notebook once, then always use the library's own copy."""
        self.prepare()
        with locked(self.folder/".lock"):
            if not self.file.exists():
                data=previous.read() if previous else self.empty()
                require(data["source"]==self.source,"Notebook source mismatch")
                atomic(self.file,json.dumps(data,ensure_ascii=False,indent=2)+"\n")
            data=self.read()
            visible=self.refresh_exports(data,create=True)
        return dict(notebook=str(self.file),notes=str(visible or self.markdown),
                    note_count=sum(x["kind"]=="note" for x in data["items"]),
                    conversations=len({x["thread"] for x in data["items"] if x["kind"]=="answer"}))

    def change(self,op):
        require(isinstance(op,dict) and op.get("source")==self.source,"Notebook source mismatch")
        action=op.get("action")
        require(action in ("put","delete"),"Unknown notebook action")
        rev=op.get("version")
        require(type(rev) is int and rev>=0,"Invalid notebook revision")
        item=self.clean(op.get("item")) if action=="put" else None
        key=item["id"] if item else identifier(op.get("id"))
        self.prepare()
        with locked(self.folder/".lock"):
            data=self.read()
            old=next((x for x in data["items"] if x["id"]==key),None)
            # Replaying a write after losing its acknowledgement must be harmless.
            if (old and item and self.clean(old)==item) or (not item and not old):
                if self.file.exists():
                    self.refresh_exports(data)
                return {"revision":data["revision"],"item":old}
            if (old["version"] if old else 0)!=rev:
                raise Conflict("This entry was edited in another tab.")
            if not old and item and op.get("locationOnly") and item["target"].startswith("mark:"):
                # Two windows may highlight the same words before either sees
                # the other's ID. Keep one color, but allow overlapping ranges.
                def position(x):
                    anchor=self.annotation(x)
                    return anchor[0].split(":",2)[-1] if anchor else x["target"]
                end=position(item)
                if any(x["kind"]=="note" and x["sid"]==item["sid"] and x["text"]==item["text"]
                       and x["target"].startswith("mark:") and position(x)==end
                       for x in data["items"]):
                    raise Conflict("These words are already highlighted.")
            data["revision"]+=1
            if old:
                data["items"].remove(old)
            if item:
                stamp=now()
                item.update(created=old["created"] if old else stamp,updated=stamp,version=data["revision"])
                data["items"].append(item)
            self._save(data)
            return {"revision":data["revision"],"item":item}

    def _save(self,data):
        text=json.dumps(data,ensure_ascii=False,indent=2)+"\n"
        require(len(text.encode())<=32*1024*1024,"Notebook exceeds 32 MB")
        md=self.export(data)
        regular(self.markdown)
        atomic(self.file,text)
        atomic(self.markdown,md)
        self.visible_copy(data)

    def restore(self,op,*,merge=False):
        """Append one fully validated backup merge. Never overwrite an existing ID."""
        require(isinstance(op,dict) and op.get("source")==self.source and
                type(op.get("revision")) is int and isinstance(op.get("items"),list),
                "Invalid notebook backup")
        self.prepare()
        with locked(self.folder/".lock"):
            data=self.read()
            if not merge and op["revision"]!=data["revision"]:
                raise Conflict("Notebook changed during import")
            items=additions(data["items"],self.validated(op)["items"],self.annotation) if merge else op["items"]
            ids={item["id"] for item in data["items"]}
            for raw in items:
                row=self.clean(raw)
                require(row["id"] not in ids,"Duplicate notebook entry")
                ids.add(row["id"])
                for key in ("created","updated"):
                    stamp=raw.get(key)
                    require(type(stamp) is int and 0<stamp<=253402300799999,"Invalid backup timestamp")
                    row[key]=stamp
                data["revision"]+=1
                row["version"]=data["revision"]
                data["items"].append(row)
            if items:
                self._save(data)
            elif self.file.exists():
                self.refresh_exports(data)
            return data

    def add(self,sid,text,title=""):
        return self.change({"source":self.source,"action":"put","version":0,
                            "item":{"kind":"note","id":secrets.token_hex(12),"sid":sid,"title":title,"text":text}})

    def highlight(self,sid,color,selection=None,note=None,title="",occurrence=None):
        """Match only the requested words. A second call can change ink without replacing a note."""
        require(sid in self.sentences and color in COLORS,"Choose a sentence and a highlight color")
        text=self.sentences[sid][3]
        quote=text if selection is None else selection
        start=match_position(text,quote,occurrence)
        end=start+len(quote)
        anchor=f"{units(text[:start])}:{sid}:{units(text[:end])}"
        if text!=quote and re.search(r"[\\$~]|--",text[:end]):
            # Preserve TeX offsets until a reader can measure the typeset words.
            # Never instruct the reader to paint part of a formula or a command.
            require(not re.search(r"[\\$~{}]|--",FORMULA.sub("",quote))
                    and not any(m.start()<start<m.end() or m.start()<end<m.end() for m in FORMULA.finditer(text))
                    and not any(m.start()<end and m.end()>start for m in re.finditer(
                        r"\\(?:\w*(?:cite|ref)\w*\*?(?:\[[^\]]*\])*\{[^{}]*\}|\w+)",FORMULA.sub(lambda m:" "*len(m[0]),text),re.I)),
                    "Use a whole formula including its delimiters, or select the typeset words in the reader.")
            anchor+=":src"
        matches=[x for x in self.read()["items"] if x["kind"]=="note" and x["sid"]==sid and
                 (mark:=self.annotation(x)) and mark[0].split(":",2)[-1]==anchor and
                 (x["text"]==quote if x["target"].startswith("mark:") else x["excerpt"]==excerpt_of(quote))]
        if note is not None:
            require(note.strip() and units(quote)<=1200,"Use a nonempty note and at most 1,200 selected characters")
            matching=[x for x in matches if x["target"].startswith("pin:") and x["text"]==note and x["title"]==title]
            matches=matching or [x for x in matches if x["target"].startswith("mark:")]
        require(len(matches)<=1,"Several notes share these words. Select the specific note in the reader.")
        item=matches[0].copy() if matches else dict(kind="note",sid=sid,id=secrets.token_hex(12),text=quote)
        if matches:
            anchor=item["target"].split(":",2)[-1]
        if note is not None:
            item.update(text=note,excerpt=quote,title=title)
        kind="pin" if note is not None or item.get("target","").startswith("pin:") else "mark"
        item["target"]=f"{kind}:{COLORS[color]}:{anchor}"
        return self.change(dict(source=self.source,action="put",locationOnly=True,
                                version=item.get("version",0),item=item))

    def bookmarks(self):
        """One private address per provider, with the last used address for older readers."""
        self.prepare()
        path=self.folder/"address.json"
        regular(path)
        if not path.exists():
            return {}
        v=json.loads(path.read_text(encoding="utf-8"))
        def check(row):
            require(isinstance(row,dict) and type(row.get("port")) is int and 1024<=row["port"]<=65535
                    and isinstance(row.get("path"),str) and re.fullmatch(r"/[A-Za-z0-9_-]{1,24}/[A-Za-z0-9_-]{22,60}",row["path"]),
                    "Invalid saved reader address")
            return {"port":row["port"],"path":row["path"]}
        result={"latest":check(v)}
        # A copied library needs its own session and browser storage. Older bookmarks
        # still work, subject to the live reader's independent location check.
        if v.get("location",self._location)!=self._location:
            return {}
        agents=v.get("agents",{})
        require(isinstance(agents,dict),"Invalid saved reader list")
        for name in ("host","codex","claude"):
            if name in agents:
                result[name]=check(agents[name])
        return result

    def address(self,agent=None):
        hints=self.bookmarks()
        return hints.get(agent if agent and len(hints)>1 else "latest")

    def save_address(self,port,path,agent=None):
        self.prepare()
        with locked(self.folder/".address.lock"):
            value={"port":port,"path":path,"location":self._location}
            if agent:
                agents=self.bookmarks()
                agents.pop("latest",None)
                agents[agent]={"port":port,"path":path}
                value["agents"]=agents
            atomic(self.folder/"address.json",json.dumps(value)+"\n")
