#!/usr/bin/env python3
"""Open the Paper Logic library on this computer. No pip packages or account server."""
import argparse
from collections import deque
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import unquote

ROOT=Path(__file__).resolve().parent
UI=ROOT/"macos"
BUNDLED=(ROOT/"paper-logic").is_dir()
ASSETS=(ROOT if BUNDLED else ROOT/"skills")/"paper-logic/assets"
sys.path.insert(0,str(ASSETS.parent/"scripts"))
import library
import live
from fieldbook import atomic, locked, regular
from review import require


def stage(name,data,split,temp,*,keep=False):
    """Use a private directory per import. Never resolve a browser-provided file path."""
    ext=Path(name).suffix.lower()
    require(0<split<=len(data)<=library.LIMIT and ext in (".tex",".pdf",".zip",".html",".paperlogic")
            and 0<len(name)<=180 and not name.startswith(".") and not any(c in name for c in "/\\:\0")
            and name.isprintable(),"Choose a PDF, single TeX file, Overleaf ZIP, report or shortcut up to 100 MiB.")
    companion=data[split:]
    require(not companion or (ext in (".zip",".tex") and companion.startswith(b"%PDF-")),
            "Choose a compiled PDF with the manuscript.")
    base=library.home() if keep else temp
    digest=hashlib.sha256(split.to_bytes(8,"big"))
    digest.update(data)
    key=digest.hexdigest()
    folder=base/"imports"/key
    for directory in (folder.parent,folder):
        require(not directory.is_symlink(),"Choose a private import folder.")
        directory.mkdir(mode=0o700,exist_ok=True)
    path=folder/("report.html" if ext==".html" else name)
    for target,body in ((path,data[:split]),(path.with_suffix(".pdf"),companion)):
        if body:
            regular(target)
            if not target.exists():
                with target.open("xb") as f:
                    f.write(body)
            else:
                require(target.read_bytes()==body,"File changed since import. Choose it again.")
    return path


def server(temp):
    key="/"+secrets.token_urlsafe(32)+"/"
    files={}
    gate=threading.Condition()
    worker=None
    early_stops=deque(maxlen=32)
    visits,readers={},{}

    def stop(active):
        active["stopped"]=True
        job=active["process"]
        if job and job.poll() is None:
            job.terminate()

    helper=ROOT.parent/"Helpers/PaperPDF" if BUNDLED else temp/"PaperPDF"
    if not BUNDLED and "PAPER_LOGIC_TRIAL" not in os.environ and sys.platform=="darwin" and not subprocess.call(["/usr/bin/xcode-select","-p"],
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL):
        subprocess.call(["/usr/bin/clang","-fobjc-arc","-framework","Cocoa","-framework","PDFKit",
                         UI/"PDF.m","-o",helper])
    index=(UI/"library.html").read_text(encoding="utf-8").replace(
        '<html lang="en">','<html lang="en" data-reopen="'+library.browser_command()+'">').replace(
        "script-src 'self';","script-src 'self'; connect-src 'self';").replace(
        '<script src="library.js">','<script src="web.js"></script><script src="library.js">')
    assets={"":("text/html",index.encode())}
    assets["katex.min.js"]=("text/javascript",(ASSETS/"math/katex.min.js").read_bytes())
    for name in ("icons.css","type.css","pdf.js","pdf.css","library.css","library.js","web.js"):
        file=(UI if name in ("library.css","library.js","web.js") else ASSETS)/name
        assets[name]=("text/css" if name.endswith(".css") else "text/javascript",file.read_bytes())

    def remember(path):
        ticket=secrets.token_urlsafe(18)+path.suffix.lower()
        files[ticket]=path
        return ticket

    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass

        def headers_for(self,kind):
            self.send_response(200)
            self.send_header("Content-Type",kind)
            self.send_header("Cache-Control","no-store")
            self.send_header("Referrer-Policy","no-referrer")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Content-Security-Policy","frame-ancestors 'none'")
            self.send_header("Cross-Origin-Resource-Policy","same-origin")
            self.end_headers()

        def write(self,obj):
            try:
                self.wfile.write((json.dumps(obj,ensure_ascii=False)+"\n").encode())
                return True
            except OSError:
                # A browser reload must not break the engine's output pipe.
                return False

        def follow(self,active):
            """Rejoin an in-flight read without starting a second provider call."""
            event=None
            while True:
                with gate:
                    gate.wait_for(lambda: active["latest"] is not event)
                    event=active["latest"]
                if not self.write(event) or event.get("event")!="progress":
                    return

        def do_HEAD(self):
            challenge=self.headers.get("X-Paper-Probe","")
            if self.path!="/" or self.headers.get("Host")!=host or len(challenge)!=32:
                return self.send_error(404)
            self.send_response(204)
            self.send_header("X-Paper-Instance",live.proof(key,challenge,"library"))
            self.send_header("X-Paper-Library-Return","1")
            if hmac.compare_digest(self.headers.get("X-Paper-Check","").encode(),live.proof(key,challenge,"check").encode()):
                self.send_header("X-Paper-Active",str(int(self.server.active())))
            self.end_headers()

        def do_GET(self):
            if self.headers.get("Host")!=host or not self.path.startswith(key):
                return self.send_error(404)
            self.server.used=time.monotonic()
            name=self.path[len(key):]
            if name in assets:
                kind,body=assets[name]
                self.headers_for(kind+"; charset=utf-8")
                self.wfile.write(body)
            elif name in files and name.endswith(".pdf"):
                self.headers_for("application/pdf")
                self.wfile.write(files[name].read_bytes())
            else:
                self.send_error(404)

        def do_POST(self):
            nonlocal worker
            active=watching=None
            result=dict(state="error",message="The reader stopped. Check your setup and retry.")
            upload=self.path==key+"import"
            presence=self.path==key+"presence"
            if (self.headers.get("Host")!=host or self.headers.get("Origin")!="http://"+host
                or self.headers.get("X-Paper-Logic")!="1" or self.headers.get("Transfer-Encoding")
                or (not upload and not presence and self.path!=key+"request")):
                return self.send_error(403)
            self.headers_for("application/x-ndjson; charset=utf-8")
            self.server.used=time.monotonic()
            try:
                self.connection.settimeout(60)
                size=int(self.headers.get("Content-Length","0"))
                require(0<size<=(library.LIMIT if upload else 16384),"Select a file up to 100 MiB.")
                body=self.rfile.read(size)
                require(len(body)==size,"Incomplete request.")
                if upload:
                    if "PAPER_LOGIC_TRIAL" in os.environ:
                        require(unquote(self.headers["X-Filename"]).lower().endswith((".html",".paperlogic")),"Choose a saved reading.")
                    path=stage(unquote(self.headers["X-Filename"]),body,int(self.headers["X-Size"]),temp)
                    return self.write(dict(event="file",file=remember(path)))
                req=json.loads(body)
                if presence:
                    tab=req["tab"]
                    require(isinstance(tab,str) and len(tab)==36 and type(req["open"]) is bool,"Invalid window")
                    with gate:
                        visits.pop(tab,None)
                        if req["open"]:
                            if len(visits)>=64:
                                visits.pop(next(iter(visits)))
                            visits[tab]=time.monotonic()
                    return
                op=req["op"]
                job_id=self.headers.get("X-Paper-Job","")
                if op=="cancel":
                    with gate:
                        if worker and worker["id"]==job_id:
                            stop(worker)
                        elif job_id and len(job_id)<=64:
                            # Two requests can arrive out of order on separate sockets.
                            early_stops.append(job_id)
                    return
                require(op in ("read","visit","library","choose","useDefault","login","model","preference","accounts","collection","trash","findNotes","printed"),"Unknown action.")
                with gate:
                    require(not worker or op not in ("read","choose","useDefault"),"An analysis is running.")
                    if op=="read":
                        # Register before copying large files. Keep local paths out of the reload ticket.
                        active=worker=dict(process=None,id=job_id,command=req.copy(),latest=None,stopped=job_id in early_stops)
                        if active["stopped"]:
                            raise InterruptedError()
                    watching=worker if op=="library" else None
                if "file" in req:
                    path=files[req["file"]]
                    if req.get("analyze") and path.is_relative_to(temp/"imports") and path.suffix.lower() in (".tex",".zip",".pdf"):
                        # A rejected preview (including a bad ZIP) stays temporary.
                        data=path.read_bytes()
                        pdf=path.with_suffix(".pdf")
                        extra=pdf.read_bytes() if path.suffix.lower()!=".pdf" and pdf.is_file() else b""
                        path=stage(path.name,data+extra,len(data),temp,keep=True)
                    req["file"]=str(path)
                if op=="choose":
                    require(Path(req["folder"]).expanduser().is_absolute(),"Enter a full path or one starting with ~/.")
                with gate:
                    if active and active["stopped"]:
                        raise InterruptedError()
                    job=subprocess.Popen([sys.executable,"-I","-S","-B",UI/"engine.py","--browser",helper],
                        stdin=subprocess.PIPE,stdout=subprocess.PIPE,cwd=temp,start_new_session=os.name=="posix")
                    if active:
                        active["process"]=job
                with job:
                    job.stdin.write(json.dumps(req).encode())
                    job.stdin.close()
                    for line in job.stdout:
                        event=json.loads(line)
                        if event.get("state")=="verify":
                            event["file"]=remember(Path(event["file"]))
                        elif event.get("reason")=="zip":
                            event["file"]=remember(Path(req["file"]))
                        if event.get("event")=="result":
                            result=event
                            continue
                        if active and event.get("event")=="progress":
                            with gate:
                                if event.get("manuscript"):
                                    active["manuscript"]=event["manuscript"]
                                active["latest"]=event
                                gate.notify_all()
                        self.write(event)
                if job.returncode in (130,-15):
                    result=dict(state="cancelled",analysis=bool(req.get("depth")))
            except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError) as exc:
                result=dict(state="error",message=str(exc)[:240] if isinstance(exc,ValueError) else "Choose the file or folder again.")
            finally:
                if active:
                    with gate:
                        if active["stopped"] and result.get("state")=="error":
                            result=dict(state="cancelled")
                        if active["command"].get("depth"):
                            result["analysis"]=True
                        active["latest"]=result
                        worker=None
                        gate.notify_all()
            if result.get("state")=="reader":
                match=re.fullmatch(r"http://127[.]0[.]0[.]1:(\d{4,5})(/read/[\w-]+)",result["url"])
                if match:
                    port=int(match[1])
                    with gate:
                        readers.pop(port,None)
                        if len(readers)>=8:
                            readers.pop(next(iter(readers)))
                        readers[port]=dict(port=port,path=match[2])
            if watching and result.get("state")=="configured":
                result["activity"]=dict(id=watching["id"],command=watching["command"])
                if "manuscript" in watching:
                    result["activity"]["manuscript"]=watching["manuscript"]
                if self.write(result):
                    self.follow(watching)
            else:
                self.write(result)

    class LibraryServer(ThreadingHTTPServer):
        def active(self):
            # Only check on explicit relaunch or after twelve hours of quiet.
            # The library never gives its private address to the paper.
            with gate:
                if max(visits.values(),default=-999)>time.monotonic()-145:
                    return True
                recent=list(readers.values())
            return any(live.instance(hint,"browser") for hint in reversed(recent))

        def run_managed(self,address):
            self.timeout=2
            self.used=time.monotonic()
            while address.is_file():
                if not worker and time.monotonic()-self.used>=43200:
                    if not self.active():
                        break
                    self.used=time.monotonic()
                self.handle_request()

        def server_close(self):
            with gate:
                if worker:
                    stop(worker)
            super().server_close()
    http=LibraryServer(("127.0.0.1",0),Handler)
    host="127.0.0.1:"+str(http.server_port)
    return http,"http://"+host+key


def current(address):
    regular(address)
    if address.is_file():
        hint=library.read(address)
        if (isinstance(hint,dict) and type(hint.get("port")) is int and 1024<=hint["port"]<=65535
                and re.fullmatch(r"/[a-zA-Z0-9_-]{43}/",str(hint.get("path","")))):
            return live.instance(hint,"library")


def for_mac():
    """Only a native Open in Browser action can start this local library."""
    address=library.settings().parent/"browser.json"
    running=current(address)
    if not running:
        process=subprocess.Popen([sys.executable,"-I","-S","-B",__file__,"--managed"],stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
        until=time.monotonic()+5
        while not running and time.monotonic()<until:
            time.sleep(.08)
            running=current(address)
            if process.poll() is not None:
                break
    if running and running.get("canReturn"):
        return running["url"]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-open",action="store_true",help="Print the private link without opening a tab")
    parser.add_argument("--managed",action="store_true",help=argparse.SUPPRESS)
    args=parser.parse_args()
    os.umask(0o077)
    library.trial()
    config=library.home() if os.environ.get("PAPER_LOGIC_HOME") else library.settings().parent
    require(not config.is_symlink(),"Choose a private settings directory.")
    config.mkdir(mode=0o700,parents=True,exist_ok=True)
    address=config/"browser.json"
    open_tab=not args.no_open and not args.managed
    with tempfile.TemporaryDirectory(prefix="paper-logic-library-") as work:
        with locked(config/".browser.lock"):
            running=current(address)
            if running:
                print("Paper Logic is already running.",running["url"],sep="\n",flush=True)
                if open_tab and running.get("canReturn"):
                    live.open_once(config/".library-opening",running)
                return
            http,url=server(Path(work).resolve())
            hint=dict(port=http.server_port,path="/"+url.split("/")[-2]+"/")
            atomic(address,json.dumps(hint))
        with http:
            print("Private library on this computer. Keep this terminal open. Press Ctrl+C to stop.",url,sep="\n",flush=True)
            if open_tab:
                # This is a new server. A just-closed server's launch timestamp
                # must not suppress it when it has a different private URL.
                live.open_once(config/".library-opening",{"active":False,"url":url},new_server=True)
            try:
                if args.managed:
                    http.run_managed(address)
                else:
                    http.serve_forever()
            except KeyboardInterrupt:
                pass
            finally:
                if address.is_file() and library.read(address)==hint:
                    address.unlink()


if __name__=="__main__":
    main()
