#!/usr/bin/env python3
"""server.py - a read-only query surface over the libraries that are built.

The plugin builds a library; this reads one. It never writes: it reads the
inventory, the manifest, the concepts and the search index, and it runs the
gates that only read.

    python3 server.py

It speaks the Model Context Protocol over stdio: newline delimited JSON-RPC.
Tools:

  library_inventory   the totals, the identities and the stages that have not run
  library_gates       the verdict of a gate that only reads
  library_search      the search index of the library
  library_concepts    the concepts of a name
  library_documents   the documents of the library and what each one holds
"""
import json
import os
import sqlite3
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PIPELINE = os.path.join(HERE, "pipeline")
PROTOCOL = "2024-11-05"

TOOLS = [
    {"name": "library_inventory",
     "description": "The inventory of a built library: the totals, every identity with its state, and the stages that have not run.",
     "inputSchema": {"type": "object", "properties": {"corpus_root": {"type": "string", "description": "the library to read"}}, "required": ["corpus_root"]}},
    {"name": "library_gates",
     "description": "The verdict of a gate that only reads: inventory, answers, readers or traces.",
     "inputSchema": {"type": "object", "properties": {"corpus_root": {"type": "string"}, "gate": {"type": "string", "enum": ["inventory", "answers", "readers", "traces"]}}, "required": ["corpus_root"]}},
    {"name": "library_search",
     "description": "The search index of the library: the terms and the concepts that match a query.",
     "inputSchema": {"type": "object", "properties": {"corpus_root": {"type": "string"}, "query": {"type": "string"}, "limit": {"type": "integer"}}, "required": ["corpus_root", "query"]}},
    {"name": "library_concepts",
     "description": "The concepts of a name: the groups of two or more documents that share it.",
     "inputSchema": {"type": "object", "properties": {"corpus_root": {"type": "string"}, "name": {"type": "string"}}, "required": ["corpus_root", "name"]}},
    {"name": "library_documents",
     "description": "The documents of the library, and what each one holds.",
     "inputSchema": {"type": "object", "properties": {"corpus_root": {"type": "string"}}, "required": ["corpus_root"]}},
]

GATES = {"inventory": "check_inventory.py", "answers": "check_answers_reproduced.py",
         "readers": "check_readers.py", "traces": "check_source_traces.py"}


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def read_jsonl(path):
    rows = []
    try:
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
    except Exception:
        pass
    return rows


def tool_inventory(root):
    inventory = read_json(os.path.join(root, "index", "manifest", "inventory.json"))
    if inventory is None:
        return {"error": "the library has no inventory: it has not been built", "corpus_root": root}
    identities = []
    for item in inventory.get("identities") or []:
        identities.append({"name": item.get("name"), "state": item.get("state"),
                          "left": item.get("left"), "right": item.get("right"),
                          "note": item.get("note")})
    return {"corpus_root": root, "totals": inventory.get("totals"),
            "identities": identities, "not_built": inventory.get("not_built") or [],
            "gaps": inventory.get("gaps") or []}


def tool_gates(root, gate):
    name = GATES.get(gate or "inventory")
    if name is None:
        return {"error": "no such gate: %s" % gate}
    script = os.path.join(PIPELINE, "scripts", name)
    if not os.path.exists(script):
        return {"error": "the gate is not in this package: %s" % name}
    env = dict(os.environ)
    env["B2C_SETTINGS"] = os.path.join(root, "settings", "pipeline.json")
    args = [root] if gate == "traces" else ["--corpus-root", root]
    result = subprocess.run([sys.executable, script, *args],
                           env=env, capture_output=True, text=True, timeout=600)
    return {"corpus_root": root, "gate": gate, "exit_code": result.returncode,
            "verdict": "passed" if result.returncode == 0 else "failed",
            "output": (result.stdout + result.stderr)[-4000:]}


def tool_search(root, query, limit):
    path = os.path.join(root, "index", "search.sqlite3")
    if not os.path.exists(path):
        return {"error": "the library has no search index: it has not been built", "corpus_root": root}
    count = int(limit or 20)
    conn = sqlite3.connect(path)
    terms = conn.execute("select book, canonical, label, scope from terms where terms match ? limit ?",
                         (query, count)).fetchall()
    concepts = conn.execute("select concept_id, label, books from concepts where concepts match ? limit ?",
                            (query, count)).fetchall()
    conn.close()
    return {"corpus_root": root, "query": query,
            "terms": [{"book": t[0], "canonical": t[1], "label": t[2], "scope": t[3]} for t in terms],
            "concepts": [{"concept_id": c[0], "label": c[1], "books": c[2]} for c in concepts]}


def tool_concepts(root, name):
    rows = read_jsonl(os.path.join(root, "index", "concepts.jsonl"))
    found = [row for row in rows if name in (row.get("members") or [])]
    return {"corpus_root": root, "name": name, "concepts": found}


def tool_documents(root):
    inventory = read_json(os.path.join(root, "index", "manifest", "inventory.json"))
    if inventory is None:
        return {"error": "the library has no inventory: it has not been built", "corpus_root": root}
    return {"corpus_root": root, "documents": inventory.get("books") or []}


def call(name, arguments):
    arguments = arguments or {}
    root = os.path.abspath(os.path.expanduser(arguments.get("corpus_root") or ""))
    if name == "library_inventory":
        return tool_inventory(root)
    if name == "library_gates":
        return tool_gates(root, arguments.get("gate"))
    if name == "library_search":
        return tool_search(root, arguments.get("query") or "", arguments.get("limit"))
    if name == "library_concepts":
        return tool_concepts(root, arguments.get("name") or "")
    if name == "library_documents":
        return tool_documents(root)
    return {"error": "no such tool: %s" % name}


def reply(message):
    try:
        sys.stdout.write(json.dumps(message) + chr(10))
        sys.stdout.flush()
    except BrokenPipeError:
        # the reader went away: nothing more to say
        raise SystemExit(0)


def serve():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except Exception:
            continue
        method = message.get("method")
        ident = message.get("id")
        if method == "initialize":
            reply({"jsonrpc": "2.0", "id": ident,
                  "result": {"protocolVersion": PROTOCOL,
                             "capabilities": {"tools": {}},
                             "serverInfo": {"name": "document-library",
                                            "version": "1.1.0"}}})
        elif method == "tools/list":
            reply({"jsonrpc": "2.0", "id": ident, "result": {"tools": TOOLS}})
        elif method == "tools/call":
            params = message.get("params") or {}
            try:
                result = call(params.get("name"), params.get("arguments"))
                text = json.dumps(result, ensure_ascii=False, indent=1)
            except Exception as error:
                text = json.dumps({"error": str(error)})
                result = None
            failed = result is None or "error" in result or result.get("verdict") == "failed"
            reply({"jsonrpc": "2.0", "id": ident,
                  "result": {"content": [{"type": "text", "text": text}],
                             "isError": failed}})
        elif ident is not None:
            reply({"jsonrpc": "2.0", "id": ident,
                  "error": {"code": -32601, "message": "no such method: %s" % method}})


if __name__ == "__main__":
    serve()