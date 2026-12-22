#!/usr/bin/env python3
"""Look up game-dev and 3D terms in the offline Pawstack glossary (references/glossary.md beside this folder).

  game_terms.py <term>                 exact name, alias, acronym, partial word or close spelling
  game_terms.py --symptom "<text>"     symptoms table rows that match, with the terms to tell apart
  game_terms.py --list [section]       term names, all or one section
  game_terms.py --validate             glossary structure, links, symptom references (for CI)
  --json                               machine-readable output; --glossary PATH to use another file

Exit codes: 0 found, 1 not found / ambiguous-without-match / validation failed, 2 glossary unreadable.
An ambiguous name (e.g. "occlusion", "LOD", "rubber-banding") prints every sense with its section.
Python 3.8+ standard library only; works offline.
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from pathlib import Path

DEFAULT = Path(__file__).resolve().parent.parent / "references" / "glossary.md"
TERM_RE = re.compile(r"^- \*\*(.+?)\*\*:\s*(.*)$")
ATLAS_RE = re.compile(r"\*Atlas:\*\s*\[([^\]]+)\]\((https://gamedev-atlas\.pages\.dev/worlds/(platformer|3d-diorama|ui-net|profiler|audio)/[a-z0-9-]+)\)")
FIELD_RE = re.compile(r"\*(Check|Aka|Atlas|Next):\*")
STOP = {"the", "a", "an", "and", "or", "of", "to", "is", "my", "it", "in", "on", "what", "whats", "does", "mean", "means"}


SYMPTOM_STOP = {"feel", "feels", "felt", "look", "looks", "game", "too", "very", "really", "just", "like",
                "player", "players", "something", "thing", "things", "get", "gets", "keeps", "when", "with", "not"}


def same_word(a: str, b: str) -> bool:
    if a == b:
        return True
    short, long_ = sorted((a, b), key=len)
    return len(short) >= 4 and long_.startswith(short) and len(long_) - len(short) <= 3


def symptom_rows(db: dict, text: str) -> list:
    words = [w for w in norm(text).split() if w not in STOP and w not in SYMPTOM_STOP and len(w) > 2]
    scored = []
    for s in db["symptoms"]:
        row = [w for w in norm(s["symptom"]).split() if w not in STOP and w not in SYMPTOM_STOP and len(w) > 2] or ["?"]
        score = sum(1 for w in words if any(same_word(w, r) for r in row))
        if score:
            scored.append((score, score / len(row), s))
    scored.sort(key=lambda x: (-x[0], -x[1]))
    return [s for sc, _, s in scored if sc == scored[0][0]][:3] if scored else []


def norm(text: str) -> str:
    text = text.lower().replace("&", " and ").replace("’", "'").replace("colour", "color")
    text = re.sub(r"'s\b", "s", text)
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9+#%]+", " ", text)).strip()


def fields(body: str) -> dict:
    out = {}
    parts = FIELD_RE.split(body)
    out["what"] = parts[0].strip().rstrip(".") + "."
    for i in range(1, len(parts) - 1, 2):
        out[parts[i].lower()] = parts[i + 1].strip().rstrip(".")
    return out


def derived_keys(term: str) -> set:
    keys = {term}
    keys.add(re.sub(r"\s*\(.*?\)", "", term))
    for inner in re.findall(r"\((.*?)\)", term):
        keys.update(re.split(r",\s*|\s*/\s*", inner))
    for part in term.split(" / "):
        keys.add(part)
        keys.add(re.sub(r"\s*\(.*?\)", "", part))
    return {norm(k) for k in keys if norm(k)}


def load(path: Path) -> dict:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise SystemExit(f"ERROR: cannot read glossary {path}: {exc}") from None
    entries, overviews, symptoms, sections = [], [], [], {}
    section = None
    for lineno, line in enumerate(text.splitlines(), 1):
        if line.startswith("## "):
            section = line[3:].strip()
            continue
        if section and line.startswith("*Next:*"):
            sections[section] = line[len("*Next:*"):].strip()
            continue
        if section and section.lower().startswith("symptoms") and line.startswith("| ") and not line.startswith("| symptom") and not line.startswith("|---"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(cells) == 3:
                symptoms.append({"symptom": cells[0], "terms": [t.strip() for t in cells[1].split(";")], "tell": cells[2], "line": lineno})
            continue
        m = TERM_RE.match(line)
        overview = line.startswith("*Overview:*")
        if section and (m or overview):
            term, body = (section, line[len("*Overview:*"):].strip()) if overview else m.groups()
            f = fields(body)
            if section in sections:
                f.setdefault("next", sections[section])
            atlas_raw = f.pop("atlas", None)
            atlas = ATLAS_RE.search(body)
            entry = {"term": term, "section": section, "line": lineno, **f}
            if atlas_raw is not None and not atlas:
                entry["atlas_malformed"] = atlas_raw
            if atlas:
                entry["atlas"] = atlas.group(2)
                entry["atlas_title"] = atlas.group(1)
            aliases = [a.strip() for a in f.get("aka", "").split(",") if a.strip()]
            entry["aliases"] = aliases
            keys = derived_keys(entry["term"]) | {norm(a) for a in aliases}
            if atlas:
                keys.add(norm(atlas.group(1)))
            entry["keys"] = sorted(keys)
            (overviews if overview else entries).append(entry)
    return {"entries": entries, "overviews": overviews, "symptoms": symptoms, "sections": sections}


def find(db: dict, query: str) -> tuple:
    q = norm(query)
    q = re.sub(r"^(what s|whats|what is|define|meaning of)\s+", "", q).rstrip(" ?")
    if not q:
        return "none", []
    for s in db["symptoms"]:
        m = re.match(r"^'(.+?)' \(which one\?\)$", s["symptom"])
        if m and norm(m.group(1)) == q:
            return "ambiguous", [e for t in s["terms"] for e in db["entries"] if e["term"] == t]
    exact = [e for e in db["entries"] + db["overviews"] if q in e["keys"]]
    if exact:
        return ("exact" if len(exact) == 1 else "ambiguous"), exact
    words = [w for w in q.split() if w not in STOP]
    partial = [e for e in db["entries"] if any(q in k for k in e["keys"])
               or (words and all(any(w in k.split() for k in e["keys"]) for w in words))]
    if partial:
        return "partial", partial[:12]
    allkeys = {k: e for e in db["entries"] for k in e["keys"]}
    close = difflib.get_close_matches(q, list(allkeys), n=6, cutoff=0.75)
    hits = []
    for k in close:
        if allkeys[k] not in hits:
            hits.append(allkeys[k])
    return ("close" if hits else "none"), hits


def related_symptoms(db: dict, term: str) -> list:
    return [s for s in db["symptoms"] if term in s["terms"]]


def show(db: dict, e: dict, full: bool = True) -> str:
    out = [f"{e['term']}  [{e['section']}]", f"  What:  {e['what']}"]
    if full:
        if e.get("check"):
            out.append(f"  Check: {e['check']}.")
        if e["aliases"]:
            out.append(f"  Aka:   {', '.join(e['aliases'])}")
        if e.get("atlas"):
            out.append(f"  Try:   {e['atlas']}  (Game Dev Atlas, interactive on/off demo)")
        nxt = e.get("next") or db["sections"].get(e["section"])
        if nxt:
            out.append(f"  Next:  {nxt}")
        for s in related_symptoms(db, e["term"]):
            others = [t for t in s["terms"] if t != e["term"]]
            tail = f" Compare: {', '.join(others)}." if others else ""
            out.append(f"  Symptom: \"{s['symptom']}\": {s['tell']}{tail}")
    return "\n".join(out)


def validate(db: dict) -> list:
    problems = []
    records = db["entries"] + db["overviews"]
    names = [e["term"] for e in records]
    dupes = sorted({n for n in names if names.count(n) > 1})
    if dupes:
        problems.append(f"duplicate terms: {dupes}")
    for e in records:
        if not e.get("check"):
            problems.append(f"line {e['line']}: {e['term']} has no *Check:*")
        if not (e.get("next") or db["sections"].get(e["section"])):
            problems.append(f"line {e['line']}: {e['term']} has no *Next:* (term or section)")
        if "atlas_malformed" in e:
            problems.append(f"line {e['line']}: {e['term']} has a malformed Atlas link: {e['atlas_malformed']}")
    urls = [e["atlas"] for e in records if e.get("atlas")]
    if len(urls) != len(set(urls)):
        problems.append("two terms share one Atlas link")
    for s in db["symptoms"]:
        for t in s["terms"]:
            if t not in names:
                problems.append(f"line {s['line']}: symptom names unknown term {t!r}")
    if not db["entries"]:
        problems.append("no terms parsed")
    return problems


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Offline game-dev glossary lookup.")
    ap.add_argument("query", nargs="*", help="term, alias or acronym")
    ap.add_argument("--symptom", help="describe what you see; prints matching symptom rows")
    ap.add_argument("--list", nargs="?", const="", metavar="SECTION", help="list terms (optionally one section)")
    ap.add_argument("--validate", action="store_true", help="check glossary structure and cross-references")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--glossary", default=str(DEFAULT))
    args = ap.parse_args(argv)
    path = Path(args.glossary)
    db = load(path)

    if args.validate:
        problems = validate(db)
        atlas = sum(1 for e in db["entries"] if e.get("atlas"))
        summary = {"terms": len(db["entries"]), "with_atlas_link": atlas, "symptoms": len(db["symptoms"]),
                   "sections": len(db["sections"]), "problems": problems}
        print(json.dumps(summary, indent=2) if args.json else
              f"glossary: {summary['terms']} terms, {atlas} with Atlas links, {summary['symptoms']} symptom rows, {summary['sections']} sections")
        for p in problems:
            print(f"FAIL: {p}", file=sys.stderr)
        return 1 if problems else 0

    if args.list is not None:
        rows = [e for e in db["entries"] if not args.list or norm(args.list) in norm(e["section"])]
        if args.json:
            print(json.dumps([{"term": e["term"], "section": e["section"]} for e in rows], indent=2))
        else:
            for e in rows:
                print(f"{e['section']}: {e['term']}")
        return 0 if rows else 1

    if args.symptom:
        rows = []
        for part in re.split(r"[,;&]|\b(?:and|but|also)\b", args.symptom, flags=re.I):
            for s in symptom_rows(db, part):
                if s not in rows:
                    rows.append(s)
        if args.json:
            print(json.dumps(rows, indent=2))
        for s in rows if not args.json else []:
            print(f"Symptom: {s['symptom']}\n  Likely: {'; '.join(s['terms'])}\n  Tell apart: {s['tell']}")
            for t in s["terms"]:
                e = next(x for x in db["entries"] if x["term"] == t)
                print("  " + show(db, e, full=False).replace("\n", "\n  ") + (f"\n    Try: {e['atlas']}" if e.get("atlas") else ""))
        if not rows:
            print(f"No symptom row matches {args.symptom!r}. Try a term lookup or --list.", file=sys.stderr)
        return 0 if rows else 1

    query = " ".join(args.query)
    if not query:
        ap.print_help()
        return 1
    kind, hits = find(db, query)
    if args.json:
        print(json.dumps({"query": query, "match": kind,
                          "entries": [{k: v for k, v in e.items() if k != "keys"} for e in hits]}, indent=2))
        return 0 if kind in ("exact", "ambiguous", "partial") else 1
    if kind == "exact":
        print(show(db, hits[0]))
        return 0
    if kind == "ambiguous":
        tell = next((s["tell"] for s in db["symptoms"] if re.match(r"^'(.+?)' \(which one\?\)$", s["symptom"])
                     and norm(s["symptom"].split("'")[1]) == norm(query)), None)
        print(f"'{query}' has {len(hits)} meanings" + (f" ({tell})" if tell else "") + ":\n")
        print("\n\n".join(show(db, e) for e in hits))
        return 0
    if kind == "partial":
        if len(hits) == 1:
            print(show(db, hits[0]))
        else:
            print(f"'{query}' appears in {len(hits)} terms; pick one:\n")
            print("\n".join(show(db, e, full=False) for e in hits))
        return 0
    if kind == "close":
        print(f"'{query}' is not in the glossary. Did you mean:", file=sys.stderr)
        for e in hits:
            print(f"  {e['term']}  [{e['section']}]", file=sys.stderr)
        return 1
    print(f"'{query}' is not in the glossary ({len(db['entries'])} terms). Say so rather than guessing; "
          "check the project's engine docs, or describe the symptom with --symptom.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
