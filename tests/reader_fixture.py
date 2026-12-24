"""Local test double. No provider process is started or message transmitted."""
import json
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/paper-logic/scripts"))
import live
import paper
from fieldbook import Notebook


def main():
    bundle = paper.saved_report(sys.argv[1] if len(sys.argv)>1 else ROOT/"examples/demo/report.html")
    calls = []
    models = []

    def invoke(agent, executable, content, output_schema=live.SCHEMA, *, model=""):
        models.append([agent,model])
        if "main" in output_schema["properties"]:
            data = json.loads(content.split("\nINPUT\n")[-1])
            pid = next(p["id"] for p in bundle["doc"]["paragraphs"]
                       if p["sentences"][0]["id"] == data["target"][0]["id"])
            flow = next(f for f in bundle["review"]["flow"] if f["id"]==pid)
            return {k:flow.get(k,"") for k in output_schema["required"]}
        data = json.loads(content.split("\nINPUT\n")[-1])
        item = data["passages"][0]
        calls.append([agent,item["sid"],data["target"].get("compare"),len(data["previous_turns"])])
        if data["question"]=="Signed out":
            raise live.SignInRequired()
        return {"answer":"Example answer "+str(len(calls)),
                "links":[{"sid":item["sid"],"quote":item["text"][:48],"relation":"states",
                          "why":"The selected sentence provides the wording."}]}

    live.invoke = invoke
    live.codex_handoff_available = lambda: True
    with tempfile.TemporaryDirectory(prefix="reader-check-") as folder:
        os.environ["PAPER_LOGIC_HOME"]=folder
        (Path(folder)/"source.json").write_text(json.dumps(bundle["doc"]),encoding="utf-8")
        book=Notebook(folder,bundle["doc"],Path(folder)/"report.html")
        server = None
        url = None
        peer = None
        peer_url = None

        def launch():
            nonlocal server,url
            agent=live.Session(bundle,"codex","mock",paper.viewer,providers={"claude":"mock"},notebook=book)
            if "--signed-out" in sys.argv:
                agent.accounts={"codex":"signedOut","claude":"other"}
            agent.models={"test-one":"Test One","test-two":"Test Two"}
            old=book.address()
            if old:
                agent.path=old["path"]
            server,url=live.make_server(agent,port=old["port"] if old else 0)
            book.save_address(server.server_port,agent.path)
            threading.Thread(target=server.serve_forever,kwargs={"poll_interval":.03},daemon=True).start()

        def reply():
            print(json.dumps(dict(url=url,peer=peer_url,calls=calls,models=models,entries=len(book.read()["items"]))),flush=True)

        launch()
        reply()
        try:
            for line in sys.stdin:
                command=line.strip()
                if command in ("stop","pause","restart") and server:
                    server.shutdown()
                    server.server_close()
                    server=None
                if command=="stop":
                    break
                if command in ("start","restart"):
                    launch()
                if command=="note":
                    book.add("s1","A note from a different chat.","Local session")
                if command in ("highlight","read-highlight","formula","formula-first"):
                    options=["--highlights"]
                    if command=="highlight":
                        options=["--sentence","s12","--selection","caused better retention.","--highlight","green",
                                 "--add","Check the control group."]
                    if command.startswith("formula"):
                        options=["--sentence","s6","--selection","$n=24$","--highlight","green","--occurrence"]
                        options+=(["2","--add","Check allocation."] if command=="formula" else ["1"])
                    raw=subprocess.check_output([sys.executable,"-B",str(Path(paper.__file__)),"notes",
                                                 str(Path(folder)/"source.json"),"--json",*options])
                    print(json.dumps(json.loads(raw)["items"]),flush=True)
                    continue
                if command=="peer" and not peer:
                    other=Notebook(folder,bundle["doc"],Path(folder)/"report.html")
                    peer,peer_url=live.make_server(live.Session(bundle,"host","",paper.viewer,notebook=other))
                    threading.Thread(target=peer.serve_forever,kwargs={"poll_interval":.03},daemon=True).start()
                reply()
        finally:
            if peer:
                peer.shutdown()
                peer.server_close()
            if server:
                server.shutdown()
                server.server_close()


if __name__=="__main__":
    main()
