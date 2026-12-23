#!/usr/bin/env python3
"""Open the Paper Logic library on this computer. No pip packages or account server."""
import argparse
import hashlib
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
from urllib.parse import unquote
import webbrowser

ROOT=Path(__file__).resolve().parent
UI=ROOT/"macos"
ASSETS=ROOT/"skills/paper-logic/assets"
sys.path.insert(0,str(ASSETS.parent/"scripts"))
import library
import live
from fieldbook import atomic, locked, regular
from review import require


def stage(name,data,split,temp):
    """Use a private directory per import. Never resolve a browser-provided file path."""
    ext=Path(name).suffix.lower()
    require(0<split<=len(data)<=library.LIMIT and ext in (".tex",".pdf",".zip",".html",".paperlogic")
            and 0<len(name)<=180 and not name.startswith(".") and not any(c in name for c in "/\\:\0")
            and name.isprintable(),"Choose a PDF, single TeX file, Overleaf ZIP, report or shortcut up to 100 MiB.")
    companion=data[split:]
    require(not companion or (ext in (".zip",".tex") and companion.startswith(b"%PDF-")),
            "Choose a compiled PDF with the manuscript.")
    base=temp if ext in (".html",".paperlogic") else library.home()
    key=hashlib.sha256(split.to_bytes(8,"big")+data).hexdigest()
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
    gate=threading.Lock()
    worker=None
    helper=temp/"PaperPDF"
    if sys.platform=="darwin" and not subprocess.call(["/usr/bin/xcode-select","-p"],
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL):
        subprocess.call(["/usr/bin/clang","-fobjc-arc","-framework","Cocoa","-framework","PDFKit",
                         UI/"PDF.m","-o",helper])
    index=(UI/"library.html").read_text(encoding="utf-8").replace(
        "script-src 'self';","script-src 'self'; connect-src 'self';").replace(
        '<script src="library.js">','<script src="web.js"></script><script src="library.js">')
    assets={"":("text/html",index.encode())}
    for name in ("icons.css","type.css","library.css","library.js","web.js"):
        file=(ASSETS if name in ("icons.css","type.css") else UI)/name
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
            self.wfile.write((json.dumps(obj,ensure_ascii=False)+"\n").encode())

        def do_HEAD(self):
            challenge=self.headers.get("X-Paper-Probe","")
            if self.path!="/" or self.headers.get("Host")!=host or len(challenge)!=32:
                return self.send_error(404)
            self.send_response(204)
            self.send_header("X-Paper-Instance",live.proof(key,challenge,"library"))
            self.end_headers()

        def do_GET(self):
            if self.headers.get("Host")!=host or not self.path.startswith(key):
                return self.send_error(404)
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
            upload=self.path==key+"import"
            if (self.headers.get("Host")!=host or self.headers.get("Origin")!="http://"+host
                or self.headers.get("X-Paper-Logic")!="1" or self.headers.get("Transfer-Encoding")
                or (not upload and self.path!=key+"request")):
                return self.send_error(403)
            self.headers_for("application/x-ndjson; charset=utf-8")
            try:
                self.connection.settimeout(60)
                size=int(self.headers.get("Content-Length","0"))
                require(0<size<=(library.LIMIT if upload else 16384),"Select a file up to 100 MiB.")
                body=self.rfile.read(size)
                require(len(body)==size,"Incomplete request.")
                if upload:
                    path=stage(unquote(self.headers["X-Filename"]),body,int(self.headers["X-Size"]),temp)
                    return self.write(dict(event="file",file=remember(path)))
                req=json.loads(body)
                op=req["op"]
                if op=="cancel":
                    with gate:
                        if worker and worker.poll() is None:
                            worker.terminate()
                    return
                require(op in ("read","library","choose","useDefault","login","model","accounts"),"Unknown action.")
                if "file" in req:
                    req["file"]=str(files[req["file"]])
                if op=="choose":
                    require(Path(req["folder"]).expanduser().is_absolute(),"Enter a full path or one starting with ~/.")
                with gate:
                    require(not worker or op not in ("read","choose","useDefault"),"An analysis is running.")
                    job=subprocess.Popen([sys.executable,"-I","-S","-B",UI/"engine.py","--browser",helper],
                        stdin=subprocess.PIPE,stdout=subprocess.PIPE,cwd=temp,start_new_session=os.name=="posix")
                    if op=="read":
                        worker=job
                try:
                    with job:
                        job.stdin.write(json.dumps(req).encode())
                        job.stdin.close()
                        for line in job.stdout:
                            event=json.loads(line)
                            if event.get("state")=="verify":
                                event["file"]=remember(Path(event["file"]))
                            self.write(event)
                    if job.returncode:
                        self.write(dict(state="cancelled" if job.returncode in (130,-15) else "error",
                                        message="The reader stopped. Check your setup and retry."))
                finally:
                    with gate:
                        if worker is job:
                            worker=None
            except (ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError) as exc:
                self.write(dict(state="error",message=str(exc)[:240] if isinstance(exc,ValueError) else "Choose the file or folder again."))

    class LibraryServer(ThreadingHTTPServer):
        def server_close(self):
            with gate:
                if worker and worker.poll() is None:
                    worker.terminate()
            super().server_close()
    http=LibraryServer(("127.0.0.1",0),Handler)
    host="127.0.0.1:"+str(http.server_port)
    return http,"http://"+host+key


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-open",action="store_true",help="Print the private link without opening a tab")
    args=parser.parse_args()
    os.umask(0o077)
    config=library.home() if os.environ.get("PAPER_LOGIC_HOME") else library.settings().parent
    require(not config.is_symlink(),"Choose a private settings directory.")
    config.mkdir(mode=0o700,parents=True,exist_ok=True)
    address=config/"browser.json"
    with tempfile.TemporaryDirectory(prefix="paper-logic-library-") as work:
        with locked(config/".browser.lock"):
            regular(address)
            if address.is_file():
                hint=library.read(address)
                if (isinstance(hint,dict) and type(hint.get("port")) is int and 1024<=hint["port"]<=65535
                    and re.fullmatch(r"/[a-zA-Z0-9_-]{43}/",str(hint.get("path","")))):
                    current=live.instance(hint,"library")
                    if current:
                        print("Paper Logic is already running.",current["url"],sep="\n",flush=True)
                        return
            http,url=server(Path(work).resolve())
            hint=dict(port=http.server_port,path="/"+url.split("/")[-2]+"/")
            atomic(address,json.dumps(hint))
        with http:
            print("Private library on this computer. Keep this terminal open. Press Ctrl+C to stop.",url,sep="\n",flush=True)
            if not args.no_open:
                webbrowser.open(url)
            try:
                http.serve_forever()
            except KeyboardInterrupt:
                pass
            finally:
                if address.is_file() and library.read(address)==hint:
                    address.unlink()


if __name__=="__main__":
    main()
