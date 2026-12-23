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

from discussion import RELATIONS
from review import require


class Conflict(ValueError):
    """Another tab changed this entry. The caller must retain both edits."""


def scalar(value, size, required=False):
    require(isinstance(value, str) and len(value) <= size and (not required or value.strip())
            and "\0" not in value, "Invalid notebook field")
    value.encode("utf-8")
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
def locked(path):
    """Serialize the short read-modify-write across tabs, servers and CLI calls."""
    regular(path)
    with os.fdopen(os.open(path, os.O_RDWR | os.O_CREAT | getattr(os,"O_NOFOLLOW",0),0o600),"r+b") as gate:
        if os.name == "nt":
            import msvcrt
            if not gate.read(1):
                gate.write(b" ")
                gate.flush()
            gate.seek(0)
            msvcrt.locking(gate.fileno(),msvcrt.LK_LOCK,1)
        else:
            import fcntl
            fcntl.flock(gate,fcntl.LOCK_EX)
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


class Notebook:
    """Nothing is stored in the distributable report, source document or skill."""
    def __init__(self, directory, doc, report=None):
        self.source = identifier(doc["source_id"])
        self.base = Path(directory).expanduser().resolve()
        self.folder = self.base/".paper-logic"/self.source
        self.file = self.folder/"notebook.json"
        self.markdown = self.folder/"notes.md"
        self.title = doc["title"]
        self.sentences = {s["id"]:(p["id"],i+1,j+1,s["text"])
                          for i,p in enumerate(doc["paragraphs"])
                          for j,s in enumerate(p["sentences"])}
        self.report = None
        if not report and (self.base/"report.html").is_file():
            report = self.base/"report.html"
        if report and Path(report).resolve().parent == self.base:
            from urllib.parse import quote as encode
            self.report = "../../"+encode(Path(report).name,safe="")

    def prepare(self):
        self.base.mkdir(parents=True,exist_ok=True)
        for place in (self.folder.parent,self.folder):
            require(not place.is_symlink(),"Notebook directory cannot be a symbolic link")
            place.mkdir(mode=0o700,exist_ok=True)
        require(self.folder.resolve()==self.folder,"Notebook directory changed")

    def empty(self):
        return {"format":1,"source":self.source,"revision":0,"items":[]}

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
        require(self.folder.resolve()==self.folder,"Notebook directory changed")
        regular(self.file)
        if not self.file.exists():
            return self.empty()
        require(self.file.stat().st_size<=32*1024*1024, "Notebook exceeds 32 MB")
        data=json.loads(self.file.read_text(encoding="utf-8"))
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
                heading=item.get("question") or item["title"] or item["sid"].upper()
                if kind=="answer" and item["thread"]!=last_thread:
                    last_thread=item["thread"]
                    out.append("### Conversation "+str(order[last_thread]+1))
                prefix="#### " if kind=="answer" else "### "
                out.append(prefix+("★ " if item["pinned"] else "")+quote(heading))
                parts=[self.locate(item["sid"],beside)]
                if item["compare"]:
                    parts.append("Compared with "+self.locate(item["compare"],beside))
                if kind=="answer":
                    parts.append({"host":"Imported reply","codex":"Codex","claude":"Claude Code"}[item["provider"]])
                    if item.get("model"):
                        parts.append(quote(item["model"]))
                parts.append(time.strftime("%Y-%m-%d %H:%M",time.localtime(item["updated"]/1000)))
                out.append("  /  ".join(parts))
                if item["excerpt"]:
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

    def connect(self,previous=None):
        """Seed an imported notebook once, then always use the library's own copy."""
        self.prepare()
        with locked(self.folder/".lock"):
            if not self.file.exists():
                data=previous.read() if previous else self.empty()
                require(data["source"]==self.source,"Notebook source mismatch")
                atomic(self.file,json.dumps(data,ensure_ascii=False,indent=2)+"\n")
            data=self.read()
            if not self.markdown.exists():
                atomic(self.markdown,self.export(data))
            visible=self.visible_copy(data,create=True)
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
            if old and item and all(old.get(k)==v for k,v in item.items()):
                return {"revision":data["revision"],"item":old}
            if not item and not old:
                return {"revision":data["revision"],"item":None}
            if (old["version"] if old else 0)!=rev:
                raise Conflict("This entry was edited in another tab.")
            data["revision"]+=1
            if old:
                data["items"].remove(old)
            if item:
                stamp=now()
                item.update(created=old["created"] if old else stamp,updated=stamp,version=data["revision"])
                data["items"].append(item)
            text=json.dumps(data,ensure_ascii=False,indent=2)+"\n"
            require(len(text.encode())<=32*1024*1024,"Notebook exceeds 32 MB")
            md=self.export(data)
            regular(self.markdown)
            atomic(self.file,text)
            atomic(self.markdown,md)
            self.visible_copy(data)
            return {"revision":data["revision"],"item":item}

    def add(self,sid,text,title=""):
        return self.change({"source":self.source,"action":"put","version":0,
                            "item":{"kind":"note","id":secrets.token_hex(12),"sid":sid,"title":title,"text":text}})

    def address(self):
        """A private bookmark makes an old reader tab usable after a restart."""
        self.prepare()
        path=self.folder/"address.json"
        regular(path)
        if not path.exists():
            return None
        v=json.loads(path.read_text(encoding="utf-8"))
        require(isinstance(v,dict) and type(v.get("port")) is int and 1024<=v["port"]<=65535
                and isinstance(v.get("path"),str) and re.fullmatch(r"/[A-Za-z0-9_-]{1,24}/[A-Za-z0-9_-]{22,60}",v["path"]),
                "Invalid saved reader address")
        return v

    def save_address(self,port,path):
        self.prepare()
        atomic(self.folder/"address.json",json.dumps({"port":port,"path":path})+"\n")
