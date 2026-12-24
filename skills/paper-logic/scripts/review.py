"""Review contract, independent of a particular LLM host."""
import re
from tex_source import exhibit_text, source_id

ROLES = {"question":"Question", "context":"Context", "method":"Method", "result":"Result",
         "interpretation":"Interpretation", "conclusion":"Conclusion", "assumption":"Assumption", "limit":"Limitation"}
REL = {"motivates":"Motivates", "tests":"Tests", "yields":"Yields", "supports":"Supports", "limits":"Limits",
       "contrasts":"Contrasts", "requires":"Needed for", "answers":"Answers", "implies":"Implies", "challenges":"Challenges",
       "describes":"Describes", "implements":"Implements", "illustrates":"Illustrates", "explains":"Explains",
       "evaluates":"Evaluates", "usedIn":"Used in", "complements":"Complements"}
LEVELS = {"major":"Substantive", "edit":"Clarity", "check":"Verify"}
STATUS = {"supported":"Supported", "partial":"Qualified", "conflict":"Conflict", "open":"Unverified"}
BASIS = {"claim":"Claim", "contribution":"Contribution", "experiment":"Experiment", "fact":"Established fact", "definition":"Definition",
         "axiom":"Axiom", "assumption":"Assumption", "derived":"Derivation", "citation":"Prior work",
         "example":"Example", "missing":"Missing evidence", "method":"Method", "question":"Question",
         "limit":"Limitation", "observation":"Observation"}
COHERENCE = {"clear":"Coherent", "transition":"Transition to clarify", "gap":"Gap in reasoning",
             "context":"Context", "single":"Single sentence"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def words(row, fields, context):
    require(isinstance(row, dict), f"{context}: expected an object")
    for key in fields.split():
        require(isinstance(row.get(key), str) and row[key].strip(), f"{context}: missing text for {key}")


def validate_table(data):
    words(data,"caption","table transcription")
    cols,rows,n=data.get("columns"),data.get("rows"),data.get("rowHead",1)
    require(set(data)<= {"caption","columns","rows","rowHead","guide"} and len(data["caption"])<=800
            and isinstance(data.get("guide",""),str) and len(data.get("guide",""))<=130
            and isinstance(cols,list) and 2<=len(cols)<=16
            and all(isinstance(c,str) and c.strip() and len(c)<=120 for c in cols)
            and type(n) is int and 1<=n<len(cols),"Check the transcribed table headings")
    require(isinstance(rows,list) and 1<=len(rows)<=72 and all(
        isinstance(row,list) and len(row)==len(cols) and all(isinstance(c,str) and len(c)<=160 for c in row)
        for row in rows),"Each transcribed row must match the column headings")
    require(sum(len(c)+4 for row in rows for c in row)<=4200,"Use a smaller, clearly labeled table excerpt")


def validate_pairs(item,nodes):
    """A reviewed two-row comparison, never a guess from a number in prose."""
    pairs,table=item["cellPairs"],item.get("table")
    require(table and isinstance(pairs,list) and len(pairs)<=72,"A cell comparison needs a transcribed table")
    cols,rows,n=table["columns"],table["rows"],table.get("rowHead",1)
    seen=set()
    for pair in pairs:
        words(pair,"node sid column","cell comparison")
        key=pair["node"],pair["sid"]
        column,indices=pair["column"],pair.get("rows")
        anchors=nodes.get(key[0],{}).get("at")
        require(key not in seen and isinstance(anchors,list) and key[1] in anchors and key[1] in item["at"],
                "A cell comparison needs a unique node and sentence shared with the exhibit")
        seen.add(key)
        require(cols.count(column)==1 and cols.index(column)>=n and isinstance(indices,list) and len(indices)==2
                and all(type(i) is int and 1<=i<=len(rows) for i in indices) and indices[0]!=indices[1],
                "A cell comparison needs one measurement column and two distinct data rows, numbered from 1")
        labels=[row[:n] for row in rows]
        a,b=[labels[i-1] for i in indices]
        values=[rows[i-1][cols.index(column)] for i in indices]
        require(labels.count(a)==labels.count(b)==1 and sum(x!=y for x,y in zip(a,b))==1
                and all(v.strip() for v in a+b) and values==pair.get("values")
                and all(re.search(r"\d",v) and len(" / ".join([*label,column]))+len(v)+len(table.get("guide",""))<=598
                        for label,v in zip((a,b),values)),
                "Check cell comparison values, units and row labels. Only one label may differ.")


def index(rows, name):
    out = {}
    require(isinstance(rows, list), "Expected list: " + name)
    for row in rows:
        require(isinstance(row, dict), "Expected object in " + name)
        ident = row.get("id")
        require(isinstance(ident, str) and re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]{0,60}", ident),
                f"{name}: invalid id {ident!r}")
        require(ident not in out, f"{name}: duplicate id {ident}")
        out[ident] = row
    return out


def validate_reading(flow, sentence_ids, claim_ids, context, *, transitions=True):
    """A sentence can serve two topics, but cannot come from another paragraph."""
    words(flow, "point note purpose coherence", context)
    require(sentence_ids, f"{context}: empty paragraph")
    for field, allowed in (("main", sentence_ids), ("flags", sentence_ids), ("topics", claim_ids)):
        choices = flow.get(field)
        require(isinstance(choices, list) and all(isinstance(v, str) and v in allowed for v in choices)
                and len(set(choices)) == len(choices), f"{context}: invalid {field}")
        if field != "topics":
            require(choices == [s for s in sentence_ids if s in choices],
                    f"{context}: order {field} by sentence position")
    state = flow["coherence"]
    require(state in COHERENCE, f"{context}: invalid coherence")
    require(bool(flow["main"]) == (state != "context"), f"{context}: mark key sentences or use context")
    require(state != "single" or len(sentence_ids)==1, f"{context}: not a single sentence")
    require(state != "clear" or len(sentence_ids)>1, f"{context}: use single for a stand-alone sentence")
    require(bool(flow["flags"]) == (state in ("transition","gap")), f"{context}: check flags")
    for field, count in (("moves",len(sentence_ids)), ("bridges",len(sentence_ids)-1)):
        if field=="bridges" and not transitions and field not in flow:
            continue
        entries = flow.get(field)
        require(isinstance(entries, list) and len(entries)==count
                and all(isinstance(v,str) and v.strip() for v in entries),
                f"{context}: {field} needs {count} entries")


def validate_summary(flow, size, context):
    """Groups are consecutive, one-based and inclusive. Keep older reviews readable."""
    if "tldr" in flow:
        words(flow, "tldr", context)
        require(len(flow["tldr"]) <= 360, f"{context}: shorten the TL;DR")
    if "rest" in flow:
        require(isinstance(flow["rest"], str) and len(flow["rest"]) <= 440, f"{context}: shorten the supporting summary")
    if "bridgeLabels" in flow:
        labels = flow["bridgeLabels"]
        require(isinstance(labels, list) and len(labels) == len(flow.get("bridges", [])) == size-1
                and all(isinstance(x, str) and x.strip() and len(x) <= 44 for x in labels),
                f"{context}: give each transition one short label")
    if "sentenceMap" in flow:
        entries = flow["sentenceMap"]
        require(isinstance(entries, list) and len(entries) == size,
                f"{context}: give each sentence one relationship and label")
        for row in entries:
            words(row, "role label", context)
            require(len(row["role"]) <= 36 and len(row["label"]) <= 80,
                    f"{context}: shorten the sentence role or label")
    if "structure" not in flow:
        return
    rows = flow["structure"]
    require(isinstance(rows,list) and 1<=len(rows)<=min(6,size), f"{context}: invalid reasoning groups")
    end = 0
    for group in rows:
        words(group, "role text", context)
        require(len(group["role"])<=36 and len(group["text"])<=220, f"{context}: shorten the group")
        require(type(group.get("end")) is int and end < group["end"] <= size,
                f"{context}: sentence groups must be consecutive and ordered")
        end = group["end"]
    require(end==size, f"{context}: cover every sentence")


SUPPORT = {"supports","yields","implies"}


def trace_support(edges,nodes,claims,*,archived=False):
    """An inference needs a proof branch AND every necessary condition.

    Requiring a premise is different from establishing the conclusion. Only
    affirmative inferences and dependencies belong in the proof order.
    """
    roots={"experiment","observation","fact","definition","axiom"}
    evidence={k:[] for k in nodes}
    required={k:[] for k in nodes}
    pending={k:set() for k in nodes}
    children={k:[] for k in nodes}
    uncertain={k for k,n in nodes.items() if n.get("citationWarning")}
    provisional=set()
    for (a,b),e in edges.items():
        if a in uncertain:
            require(e.get("status")=="open","An unresolved citation cannot verify an inference")
            if e["kind"] in SUPPORT:
                provisional.add(b)
        if nodes[a]["basis"]=="missing":
            require(e.get("status")=="open",f"{a}: missing evidence must be marked open")
        if e.get("status","supported")!="supported":
            if e["kind"]=="requires":
                pending[b].add(a)
            continue
        if e["kind"] in SUPPORT:
            evidence[b].append(a)
        elif e["kind"]=="requires":
            required[b].append(a)
        else:
            continue
        children[a].append(b)

    count={k:len(evidence[k])+len(required[k]) for k in nodes}
    ready=[k for k in nodes if not count[k]]
    grounded,complete={},{}
    for key in ready:
        node=nodes[key]
        kind=node["basis"]
        for a in required[key]:
            # An explicit assumption may bound a conditional proof. A required
            # result or attribution must itself have a complete evidence path.
            if pending[a] or (nodes[a]["basis"] in ("derived","claim","citation") and not complete[a]):
                pending[key].add(a)
        if kind in ("derived","claim"):
            grounded[key]=any(grounded[a] for a in evidence[key])
            # A full-graph path hidden from the claim's displayed evidence
            # cannot be used to certify it, or a later claim that relies on it.
            links=claims.get(key,{}).get("links")
            visible=None
            if isinstance(links,list):
                visible={v[0] for v in links if isinstance(v,list) and len(v)==2
                         and isinstance(v[0],str) and v[1]==key}
            complete[key]=any(complete[a] and (visible is None or a in visible) for a in evidence[key])
        else:
            grounded[key]=complete[key]=kind in roots or (kind=="citation" and bool(node.get("cites")))
        if key in uncertain:
            grounded[key]=complete[key]=False
        if pending[key] or (key in claims and claims[key].get("verdict")!="supported"):
            complete[key]=False
        for child in children[key]:
            if key in provisional and not grounded[key] and key in evidence[child]:
                provisional.add(child)
            count[child]-=1
            if not count[child]:
                ready.append(child)
    for key,node in nodes.items():
        if key not in complete:
            require(archived,f"{key}: circular support")
            complete[key]=False
        if node["basis"]=="derived" and not archived:
            require(grounded[key] or key in provisional or key in uncertain,
                    f"{key}: derived proposition needs an explicit grounded premise")
    return complete,pending


def reopen(review,claim,reason):
    """Keep a stale positive summary from overriding the visible proof."""
    claim.update(verdict="open",why=reason)
    overview=review.get("overview",{})
    if overview.get("thesis")==claim["id"] and "takeaway" in overview:
        overview["takeaway"]="Still unverified. "+reason


def selected_ids(row, field, allowed, key):
    ids = row.get(field)
    require(isinstance(ids, list) and all(isinstance(v, str) and v in allowed for v in ids)
            and len(set(ids)) == len(ids), f"{key}: check {field}")
    return ids


def validate_overview(r, claims, work, nodes):
    overview = r.get("overview")
    words(overview, "thesis question", "overview")
    thesis = overview["thesis"]
    require(thesis in claims, "Choose an existing claim as the thesis")
    selected_ids(overview, "findings", set(claims) - {thesis}, "overview")
    require(set(work).isdisjoint(claims), "A contribution and a claim need distinct IDs")
    require(set(work) == {k for k, n in nodes.items() if n["basis"] == "contribution"},
            "Give every contribution its own reading")
    if "path" in overview or "takeaway" in overview:
        words(overview, "takeaway", "overview")
        path = overview.get("path")
        require(isinstance(path, list) and 3 <= len(path) <= 6, "Give the reader three to six steps")
        for step in path:
            words(step, "role text node sid", "overview step")
            require(step["node"] in nodes and step["sid"] in nodes[step["node"]]["at"],
                    "Anchor each overview step in a sentence of its own node")
            if "why" in step:
                words(step, "why", "overview step")
        require(len({v["sid"] for v in path}) == len(path), "Each step needs a different source")
    if "illustration" in overview:
        ex = overview["illustration"]
        words(ex, "kind camera object result at", "illustration")
        parts = [ex[x] for x in ("camera", "object", "result")]
        require(ex["kind"] == "camera-object" and len(set(parts)) == 3 and
                all(p in nodes for p in parts) and any(ex["at"] in nodes[k]["at"] for k in parts),
                "Check illustration anchors")


def validate_terms(item, nodes, path, *, optional=False):
    """A phrase points to an actual passage on this branch, never a free-floating gloss."""
    key = item["id"]
    words(item, "meaning origin", key)
    require(item["origin"] in ("stated","synthesis"), f"{key}: check origin")
    terms = item.get("terms")
    require(isinstance(terms, list) and (terms or optional), f"{key}: explain the key phrases")
    occupied = set()
    for t in terms:
        words(t, "phrase question answer", key)
        if "mapLabel" in t:
            words(t, "mapLabel", key)
        if "caveat" in t:
            words(t, "caveat", key)
        phrase = t["phrase"]
        start = item["statement"].find(phrase)
        require(start >= 0 and item["statement"].find(phrase, start+1) == -1,
                f"{key}: phrase must occur once in statement: {phrase!r}")
        span = range(start, start+len(phrase))
        require(occupied.isdisjoint(span), f"{key}: overlapping phrases")
        occupied.update(span)
        steps = t.get("steps")
        require(isinstance(steps, list) and steps, f"{key}: explain the source for {phrase!r}")
        for s in steps:
            words(s, "node sid why", key)
            if "mapLabel" in s:
                words(s, "mapLabel", key)
            require(s["node"] in path and s["sid"] in nodes[s["node"]]["at"],
                    f"{key}: explanation step must use a node and sentence on this path")


def validate_map(doc, r, nodes, issues, paras, *, archived=False):
    """Each reading path is a small, unambiguous projection of the full graph."""
    words(r, "mapTitle", "review")
    claims = index(r.get("claims"), "claims")
    require(claims, "Provide a core claim")
    edges = {(e["from"], e["to"]):e for e in r["edges"]}
    require(len(edges)==len(r["edges"]), "Duplicate directed edge")
    for edge in edges.values():
        require(edge.get("status", "supported") in STATUS, "Unknown edge status")
    for key, n in nodes.items():
        words(n, "basis locator", key)
        require(n["basis"] in BASIS, f"{key}: unknown basis")
        if "mapLabel" in n:
            words(n, "mapLabel", key)
    guided = r.get("version") == 3
    work = index(r.get("contributions"), "contributions") if guided else {}
    if guided:
        validate_overview(r, claims, work, nodes)
    complete, pending = trace_support(edges,nodes,claims,archived=archived)
    entries = {**claims, **work}
    for key, claim in entries.items():
        kind = "contribution" if key in work else "claim"
        require(key in nodes and nodes[key]["basis"] == kind, f"{key}: expected a {kind} node")
        words(claim, "statement why", key)
        if key in work:
            require("verdict" not in claim, f"{key}: judge the effect separately from the contribution")
            selected_ids(claim, "related", claims, key)
        else:
            words(claim, "verdict cite", key)
            require(claim["verdict"] in STATUS, f"{key}: unknown verdict")
        if "issue" in claim:
            require(claim["issue"] in issues, f"{key}: unknown issue")
        links = claim.get("links")
        require(isinstance(links, list), f"{key}: missing links")
        require(links or claim.get("verdict")=="open", f"{key}: no evidence attached")
        parent = {}
        for pair in links:
            require(isinstance(pair, list) and len(pair)==2 and all(isinstance(x,str) for x in pair)
                    and tuple(pair) in edges,
                    f"{key}: every link must be a directed edge")
            a, b = pair
            require(a != key and a not in parent, f"{key}: repeated child or root")
            parent[a] = b
        if claim.get("verdict")=="supported":
            if archived and not complete[key]:
                # Older readers counted a prerequisite as evidence. Reopen the
                # paper, but never present an unsupported label as verified.
                reopen(r,claim,"This saved argument lacks a complete evidence path. Check its sources before relying on it.")
            else:
                require(not pending[key], f"{key}: unresolved requirement(s) {', '.join(sorted(pending[key]))}")
                require(complete[key], f"{key}: supported claim needs a grounded supporting branch")
        for child in parent:
            seen = set()
            while child != key:
                require(child not in seen and child in parent, f"{key}: cyclic or disconnected branch")
                seen.add(child)
                child=parent[child]
        if guided:
            validate_terms(claim, nodes, set(parent) | {key},
                           optional=r.get("analysisOptions",{}).get("terms") is False)
    for flow in r["flow"]:
        pid=flow["id"]
        validate_reading(flow, [s["id"] for s in paras[pid]["sentences"]], set(entries), pid,
                         transitions=r.get("analysisOptions",{}).get("transitions",True))
    names = r.get("equationNumbers", {})
    sections = r.get("sections", {})
    require(isinstance(sections, dict) and all(isinstance(v,str) for v in sections.values()),
            "Check section labels")
    displays = {x["after"] for x in doc.get("displays", [])}
    require(isinstance(names,dict) and all(k in displays and isinstance(v,str)
            for k,v in names.items()), "Check equation numbers")


def validate(doc, r, *, outline=False, archived=False):
    require(r.get("version",1) in (1,2,3), "Unknown review version")
    require(doc["source_id"] == source_id(doc) == r.get("source_id"),
            "Source mismatch. Re-extract the current manuscript and review the affected text.")
    require(all(isinstance(doc.get(key,[]),list) and all(isinstance(x,str) for x in doc.get(key,[]))
                for key in ("warnings","omissions")), "Expected a list of source warnings or omitted blocks.")
    paras = index(doc["paragraphs"], "paragraphs")
    for k,p in paras.items():
        words(p,"file section",k)
        require(isinstance(p.get("sentences"),list) and p["sentences"], f"{k}: empty paragraph")
    sent = index([s for p in paras.values() for s in p["sentences"]], "sentences")
    for k, s in sent.items():
        words(s,"text",k)
        require(type(s.get("line")) is int and type(s.get("end")) is int and 1<=s["line"]<=s["end"],
                f"{k}: invalid line range")
    nodes = index(r["nodes"], "nodes")
    links = r.get("readingLinks", [])
    require(isinstance(links, list), "Expected a list of reading links")
    pairs = set()
    for link in links:
        words(link, "from to purpose why", "reading link")
        pair = (link["from"], link["to"])
        require(all(k in sent for k in pair) and pair[0] != pair[1] and pair not in pairs,
                "Reading links need distinct source and destination sentences")
        require(link["purpose"] in BASIS, "Unknown reading purpose")
        if "toNode" in link:
            words(link,"toNode","reading link")
            node=nodes.get(link["toNode"],{})
            require(isinstance(node.get("at"),list) and link["to"] in node["at"],
                    "The destination node must cite the linked sentence")
        if "question" in link:
            words(link,"question","reading link")
            require(len(link["question"])<=180,"Keep suggested questions brief")
        pairs.add(pair)
    require(isinstance(doc.get("sectionLabels",{}),dict),"Expected section labels")
    for heading in doc.get("sectionLabels",{}).values():
        words(heading,"name sid","section reference")
        require(heading["sid"] in sent,"Invalid section anchor")
    sources=doc.get("texExhibits",[])
    require(isinstance(sources,list) and len(sources)<=48,"Invalid TeX exhibits")
    keys=set()
    for f in sources:
        words(f,"ref title caption file","TeX exhibit")
        require(type(f.get("line")) is int and f["line"]>0 and f["ref"] not in keys
                and f["title"].startswith(("Table ","Figure ")),"Invalid TeX exhibit label")
        keys.add(f["ref"])
        require(isinstance(f.get("at"),list) and f["at"] and all(isinstance(s,str) and s in sent for s in f["at"]),
                "Invalid TeX exhibit reference")
        if "rows" in f:
            rows=f["rows"]
            require(f["title"].startswith("Table ") and isinstance(rows,list) and 2<=len(rows)<=24 and all(
                isinstance(row,list) and 2<=len(row)==len(rows[0])<=12 and all(isinstance(c,str) and len(c)<=160 for c in row)
                for row in rows),"Expected a rectangular TeX table")
        require(len(exhibit_text(f).encode("utf-16-le"))<=3800,"TeX exhibit is too long")
    for item in doc.get("displays", []):
        words(item, "after tex", "equation")
        require(isinstance(item.get("key",""),str),"Expected a text equation label")
        require(isinstance(item.get("aliases",[]),list) and all(isinstance(k,str) for k in item.get("aliases",[])),
                "Expected text labels for the displayed equations")
        require(item["after"] in sent, "Invalid equation anchor")
        require(isinstance(item.get("inline",False),bool),"Invalid display location")
    words(r, "title summary scope", "review")
    if "scopeLine" in r:
        words(r,"scopeLine","review")
        require(len(r["scopeLine"])<=180,"Keep the source notice brief.")
    issues = index(r["issues"], "issues")
    flows = index(r["flow"], "flow")
    threads = index(r.get("threads", []), "threads")
    options=r.get("analysisOptions",{})
    require(isinstance(options,dict) and all(type(v) is bool for v in options.values()),"Invalid analysis settings")
    map_only=r.get("coverage")=="map" and r.get("version")==3 and r.get("claims") and r.get("overview")
    require(nodes and (flows or outline or map_only), "Provide at least one node and one paragraph review.")
    require(isinstance(r["edges"], list) and isinstance(r["checks"], list), "edges/checks must be lists")
    require(isinstance(r.get("exhibits", []), list) and len(r.get("exhibits", []))<=32, "At most 32 PDF crops")
    if "exhibitNote" in r:
        words(r,"exhibitNote","PDF notice")
        require(len(r["exhibitNote"])<=360,"Keep the PDF notice short.")
    refs = set()
    for i,item in enumerate(r.get("exhibits", [])):
        words(item, "title", "exhibit")
        if "table" in item:
            require(item["title"].startswith("Table "),"Label a transcribed table as a table")
            validate_table(item["table"])
        if "page" in item or "box" in item:
            require(type(item.get("page")) is int and 1<=item["page"]<=9999, "Invalid PDF page")
            box = item.get("box")
            require(isinstance(box,list) and len(box)==4 and all(type(v) is int and 0<=v<=1400 for v in box)
                    and min(box[2:])>0, "Invalid crop box")
        else:
            words(item, "ref caption", "standalone graphic")
        if "pageImage" in item:
            first=item["pageImage"]
            require(type(first) is int and 0<=first<i,"Expected a previous PDF image.")
            other=r["exhibits"][first]
            require("pageImage" not in other and "page" in item and item["page"]==other.get("page")
                    and item["box"]==other.get("box"), "Shared images need the same PDF page and crop.")
        if "captionAt" in item:
            point=item["captionAt"]
            require("page" in item and isinstance(point,list) and len(point)==2 and
                    all(type(v) in (int,float) and 0<=v<=1 for v in point),"Expected a caption position on the PDF page.")
        require(isinstance(item["at"],list) and item["at"] and all(s in sent for s in item["at"]), "Invalid exhibit anchor")
        if "cellSources" in item:
            rows=item["cellSources"]
            table=item.get("table")
            require(table and isinstance(rows,list) and len(rows)==len(table["rows"]) and all(
                isinstance(row,list) and len(row)==len(table["columns"])-table.get("rowHead",1)
                and all(s=="" or s in item["at"] for s in row) for row in rows),
                "Each table value needs an exhibit sentence ID or an empty string")
        if "cellPairs" in item:
            validate_pairs(item,nodes)
        for optional in ("caption","after","ref"):
            if optional in item:
                words(item, optional, "exhibit")
        if "after" in item:
            require(item["after"]=="title" or item["after"] in sent, "Unknown figure placement")
        aliases=item.get("aliases",[])
        require(isinstance(aliases,list) and (not aliases or "ref" in item),"Expected alternate exhibit labels.")
        if "ref" in item:
            for ref in [item["ref"],*aliases]:
                require(isinstance(ref,str) and ref in r.get("labels",{}) and ref not in refs and
                        r["labels"][ref]==r["labels"][item["ref"]], "Unknown or repeated exhibit reference")
                refs.add(ref)
    labels = r.get("labels", {})
    require(isinstance(labels,dict) and all(isinstance(v,str) for v in labels.values()),"Invalid label map")
    for row in [*nodes.values(), *issues.values(), *r["checks"]]:
        at = row.get("at")
        require(isinstance(at, list) and at and all(s in sent for s in at),
                f"Invalid sentence anchor(s) in {row.get('id', 'check')}: {at}")
        if "citationWarning" in row:
            words(row,"citationWarning","unverified citation")
            require("cites" not in row and row.get("status","open")=="open"
                    and all(s in sent for s in row.get("citationCandidates",[])),
                    "Keep unverified citation suggestions separate from source records")
        for optional in ("logic", "rewrite", "location", "url"):
            if optional in row:
                words(row, optional, row.get("id", "check"))
        if "cites" in row:
            cites = row["cites"]
            linked = {c for sid in at for c in sent[sid].get("cites",[])}
            require(row.get("basis","citation")=="citation" and isinstance(cites,list) and cites and
                    all(isinstance(c,str) and c in linked and c in doc.get("references",{}) for c in cites)
                    and len(cites)==len(set(cites)), "Cite an indexed work named by the anchored text")
    for key, node in nodes.items():
        words(node, "label note", key)
        require(node["role"] in ROLES, f"{key}: unknown role")
        if "expression" in node:
            words(node,"expression",key)
            require(len(node["expression"])<=2048, f"{key}: shorten the displayed expression")
    for key, issue in issues.items():
        words(issue, "title why action", key)
        require(issue["level"] in LEVELS, f"{key}: unknown level")
    for key, thread in threads.items():
        words(thread, "title summary", key)
        steps = thread.get("steps")
        require(isinstance(steps, list) and len(steps) >= 2, f"{key}: expected at least two steps")
        if "issue" in thread:
            require(thread["issue"] in issues, f"{key}: unknown issue")
        for step in steps:
            words(step, "label why node sid", key)
            require(step["node"] in nodes and step["sid"] in nodes[step["node"]]["at"],
                    f"{key}: step must refer to a sentence anchored on its node")
    for edge in r["edges"]:
        words(edge, "from to kind why", "edge")
        a, b = edge["from"], edge["to"]
        require(a in nodes and b in nodes and a != b, f"Invalid edge {a} -> {b}")
        if "fromSid" in edge or "toSid" in edge:
            require(edge.get("fromSid") in nodes[a]["at"] and edge.get("toSid") in nodes[b]["at"],
                    f"{a} -> {b}: choose a source sentence on each end of the link")
        require(edge["kind"] in REL, f"{a} -> {b}: unknown kind")
        if "issue" in edge:
            require(edge["issue"] in issues, f"{a} -> {b}: unknown issue")
    for key, flow in flows.items():
        require(key in paras, f"Unknown paragraph {key}")
        words(flow, "point note", key)
        size = len(paras[key]["sentences"])
        for field, length in (("moves", size), ("bridges", size-1)):
            if field == "bridges" and field not in flow:
                continue
            labels = flow[field]
            require(isinstance(labels, list) and len(labels) == length and
                    all(isinstance(x, str) and x.strip() for x in labels),
                    f"{key}: {field} needs {length} non-empty entries")
        validate_summary(flow, size, key)
        if "page" in flow:
            words(flow, "page", key)
    for check in r["checks"]:
        words(check, "claim why source", "check")
        require(check["status"] in STATUS, "unknown check status")
        if "url" in check:
            require(re.fullmatch(r"https://[A-Za-z0-9.-]+(?:/[^\s<>()]*)?", check["url"]), "Expected HTTPS source")
    if r.get("version",1) in (2,3) or "claims" in r:
        validate_map(doc,r,nodes,issues,paras,archived=archived)
    return len(flows), len(paras)


def diagram(r):
    # No Mermaid directives or active markup come from the manuscript.
    names = {n["id"]: "N"+str(i) for i,n in enumerate(r["nodes"])}
    lines = ["flowchart LR"]
    for n in r["nodes"]:
        label = re.sub(r"[^\w가-힣 .%·+→−≈:/–-]", " ", n["label"])[:70]
        category = BASIS.get(n.get("basis"), ROLES[n["role"]])
        lines.append(f'    {names[n["id"]]}["{category}  /  {label}"]')
    for e in r["edges"]:
        kind = REL[e["kind"]]
        weak = e.get("status","supported") != "supported" if "claims" in r else bool(e.get("issue"))
        path = f"-. {kind} .->" if weak else f"-->|{kind}|"
        lines.append(f'    {names[e["from"]]} {path} {names[e["to"]]}')
    if r.get("claims"):
        for item in r.get("contributions", []):
            lines.append(f'    style {names[item["id"]]} stroke:#077769,fill:#ebf8f5,stroke-width:2px')
        for c in r["claims"]:
            ink = {"supported":"#2d50bc","partial":"#995407","open":"#a23b34","conflict":"#a23b34"}[c["verdict"]]
            lines.append(f'    style {names[c["id"]]} stroke:{ink},stroke-width:2px')
    return "\n".join(lines)+"\n"


def escape_text(text):
    return re.sub(r"([\\\[\]*<>_#!|\x60])", r"\\\1", text)


def quote(text):
    return escape_text(" ".join(text.split()))


def math_quote(text):
    """Keep TeX scripts and commands intact within GitHub's inline math spans."""
    text = " ".join(text.split())
    parts = re.split(r"(?<![\\$])\$([^$\x60]+?)\$(?!\$)", text)
    return "".join("$\x60"+s+"\x60$" if i % 2 else escape_text(s)
                   for i, s in enumerate(parts))


def markdown(doc, r, metadata):
    flows = {f['id']: f for f in r["flow"]}
    index_sent = {s["id"]:(p,s) for p in doc["paragraphs"] for s in p["sentences"]}
    def where(at):
        names = []
        for sid in at:
            p,s = index_sent[sid]
            pg = flows.get(p["id"], {}).get("page", "")
            start = f'p. {pg}  /  ' if pg else ''
            stop = f'–{s["end"]}' if s["line"] != s["end"] else ""
            names.append(f'{start}{p["file"]}:{s["line"]}{stop} ({sid})')
        return "  /  ".join(map(quote, names))
    out = ["# "+quote(r["title"]),quote(r["summary"]),quote(r["scope"]),
           f'Source {doc["source_id"]}  /  {len(flows)}/{len(doc["paragraphs"])} passages reviewed  /  {len(r["nodes"])} nodes']
    if r.get("claims"):
        nodes = {n["id"]: n for n in r["nodes"]}
        links = {(e["from"],e["to"]):e for e in r["edges"]}
        claims = {c["id"]: c for c in r["claims"]}
        overview = r.get("overview")
        if overview:
            thesis = claims[overview["thesis"]]
            out.extend(["## "+quote(overview["question"]), "**"+quote(thesis["statement"])+"**",
                        quote(thesis["meaning"])])
            if overview.get("path"):
                if overview["takeaway"] != thesis["statement"]:
                    out.append(quote(overview["takeaway"]))
                for j, step in enumerate(overview["path"], 1):
                    out.append(f'{j}. **{quote(step["role"])}**  {quote(step["text"])} ({step["sid"]})')
            claims = {thesis["id"]:thesis, **claims}
        work = r.get("contributions", [])
        if work:
            out.append("## Contributions")
        for i, c in enumerate([*work, *claims.values()]):
            if i == len(work):
                out.append("## Main claims and evidence")
            number = i+1 if i < len(work) else i+1-len(work)
            out.append(f'### {number}. {quote(c["statement"])}')
            if c.get("meaning"):
                out.append(quote(c["meaning"]))
            if "verdict" in c:
                out.append(f'**{STATUS[c["verdict"]]}**  /  {quote(c["cite"])}')
            if c.get("origin") == "synthesis":
                out.append("_The reviewer reconstructed this point from the cited passages._")
            out.extend([quote(c["why"]), where(nodes[c["id"]]["at"])])
            for term in c.get("terms", []):
                out.extend(["#### "+quote(term["question"]), quote(term["answer"])])
                out.append("\n".join("- "+quote(s["why"])+"  /  "+where([s["sid"]]) for s in term["steps"]))
                if term.get("caveat"):
                    out.append("**Scope**  "+quote(term["caveat"]))
            if c.get("related"):
                out.append("**Related claims**\n\n"+"\n".join("- "+quote(claims[k]["statement"]) for k in c["related"]))
            def branch(parent, depth=0):
                for child, target in c["links"]:
                    if target == parent:
                        n, e = nodes[child], links[child, target]
                        relation = REL[e["kind"]]
                        if e.get("status","supported") != "supported":
                            relation += "  /  " + STATUS[e["status"]]
                        yield "    "*depth + f'- **{BASIS[n["basis"]]}**  /  {quote(n["label"])} ({quote(n["locator"])})  /  {relation}. {quote(e["why"])}'
                        yield from branch(child, depth+1)
            if c.get("terms") and c["links"]:
                out.append("#### Reasoning path")
            out.append("\n".join(branch(c["id"])))
    if r.get("threads"):
        out.append("## Connections across sections")
        for thread in r["threads"]:
            out.extend(["### "+quote(thread["title"]),quote(thread["summary"])])
            for i, step in enumerate(thread["steps"],1):
                out.append(f'{i}. **{quote(step["label"])}**  {quote(step["why"])}  /  {where([step["sid"]])}')
    out.append("## Revision priorities")
    if not r["issues"]:
        out.append("No revisions proposed for the passages reviewed.")
    for i,row in enumerate(r["issues"],1):
        out.extend([f'### {i}. {quote(row["title"])}  /  {LEVELS[row["level"]]}', where(row["at"]),
                    "> "+math_quote(index_sent[row["at"][0]][1]["text"]), quote(row["why"])])
        if row.get("logic"):
            out.append("**Reasoning**  "+quote(row["logic"]))
        out.append("**Recommendation**  "+quote(row["action"]))
        if row.get("rewrite"):
            out.append("**Suggested wording**\n\n> "+quote(row["rewrite"]))
    out.append("## Evidence checks")
    for row in r["checks"]:
        source = quote(row["source"])
        if row.get("url"):
            source = "["+source+"]("+row["url"]+")"
        out.extend([f'### {quote(row["claim"])}  /  {STATUS[row["status"]]}',quote(row["why"]),source+"  /  "+where(row["at"])])
    if metadata:
        out.append("## Crossref metadata")
        for k, row in metadata["records"].items():
            out.append(quote(k+"  /  "+row["state"]+"  /  "+row.get("title","")+"  /  "+row.get("doi","")))
        out.append("Crossref verifies bibliographic metadata. Evaluate each cited claim against the original source.")
    fence = chr(96)*3
    legend = "Dashed edges indicate limited scope, missing support or conflicting evidence." if "claims" in r else "Dashed edges point to review notes."
    out.extend(["## Full argument map", legend, fence+"mermaid\n"+diagram(r)+fence])
    names = {n["id"]: n["label"] for n in r["nodes"]}
    for n in r["nodes"]:
        category = BASIS.get(n.get("basis"), ROLES[n["role"]])
        out.extend([f'### {category}  /  {quote(n["label"])}',math_quote(n["note"]),where(n["at"])])
        if n.get("expression"):
            out.append(fence+"math\n"+n["expression"].replace(chr(96),"")+"\n"+fence)
        for e in r["edges"]:
            if e["from"] == n["id"]:
                out.append(f'- {REL[e["kind"]]} → **{quote(names[e["to"]])}**  {quote(e["why"])}')
    out.append("## Paragraph analysis")
    for p in doc["paragraphs"]:
        f = flows.get(p["id"])
        if not f:
            continue
        out.extend([f'### {p["id"]}  /  {quote(f["point"])}',quote(p["section"])+"  /  "+where([p["sentences"][0]["id"]])])
        if f.get("tldr"):
            out.append("**TL;DR**  "+quote(f["tldr"]))
        if f.get("rest"):
            out.append("**What the rest adds**  "+quote(f["rest"]))
        start=1
        for group in f.get("structure",[]):
            end=group["end"]
            numbers=str(end) if start==end else f"{start}–{end}"
            out.append(f'- **{quote(group["role"])} ({numbers})**  '+quote(group["text"]))
            start=end+1
        if "coherence" in f:
            out.extend([quote(f["purpose"]), "**"+COHERENCE[f["coherence"]]+"**  "+quote(f["note"])])
            for j,s in enumerate(p["sentences"],1):
                if s["id"] in f["main"]:
                    out.append(f'> **Key sentence {j}**  '+math_quote(s["text"]))
        else:
            out.append(quote(f["note"]))
        for i, move in enumerate(f["moves"]):
            entry = f["sentenceMap"][i] if "sentenceMap" in f else None
            label = f'**{quote(entry["role"])} / {quote(entry["label"])}**  ' if entry else ""
            out.append(f"{i+1}. {label}{quote(move)}")
        for i,bridge in enumerate(f.get("bridges",[])):
            alert = "**Check** " if p["sentences"][i+1]["id"] in f.get("flags",[]) else ""
            label = f'**{quote(f["bridgeLabels"][i])}**  ' if "bridgeLabels" in f else ""
            out.append(f'- {i+1} → {i+2}  {alert}{label}{quote(bridge)}')
        for pointer in r.get("readingLinks", []):
            if pointer["from"] in {s["id"] for s in p["sentences"]}:
                out.append(f'- **{BASIS[pointer["purpose"]]}** {pointer["from"]} → {pointer["to"]}  '
                           + quote(pointer["why"]) + '  ' + where([pointer["to"]]))
    if doc["warnings"] or doc["omissions"]:
        out.append("## Source coverage")
        out.extend(map(quote,doc["warnings"]))
        out.append(f'The prose index excludes {len(doc["omissions"])} blocks, including figures, tables and display equations. The HTML reader restores {len(doc.get("displays", []))} display equations.')
    return "\n\n".join(out)+"\n"
