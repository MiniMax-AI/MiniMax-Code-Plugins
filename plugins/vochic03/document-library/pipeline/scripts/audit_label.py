#!/usr/bin/env python3
"""Label the sample: a second model, from another family, looks at the pairs.

The judge that made the corpus's verdicts is one model.  A model checked
against itself proves nothing, so the sheet of pairs is labelled by
another one - a different family, so a mistake in one is unlikely to be
made in the other - and the two are compared.  The labels are written
back into the sheet, and

    python3 scripts/audit_agreement.py --sheet <sheet.json>

says whether the judge may be trusted.

A person labelling the same sheet is better than this, and the sheet is
the same either way.

    python3 scripts/audit_label.py --sheet <sheet.json> [--jobs 8]
"""
import argparse
import base64
import json
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from concurrent.futures import ThreadPoolExecutor

import audit_figures


def media_type(path):
    lower = path.lower()
    if lower.endswith(".png"):
        return "image/png"
    if lower.endswith(".webp"):
        return "image/webp"
    if lower.endswith(".gif"):
        return "image/gif"
    return "image/jpeg"


CATALOGUE = {}


def catalogue(library):
    """Every picture the library holds, by its id.

    The catalogue, not the manifest: a pair the audit saw may not be a
    picture the reader shows now, and the label is about the pair, not
    about what the reader does with it.
    """
    if CATALOGUE:
        return CATALOGUE
    path = os.path.join(library, "agent-index.jsonl")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                if row.get("id"):
                    CATALOGUE[row["id"]] = row
    return CATALOGUE


def label(pair, corpus, library):
    """One label, from the other model."""
    book = pair.get("book")
    figure_id = pair.get("figure_id")
    picture = pair.get("picture")
    manifest_path = os.path.join(corpus, book, "figures.json")
    try:
        with open(manifest_path, encoding="utf-8") as fh:
            manifest = json.load(fh)
    except Exception as exc:
        return {"verdict": "error", "reason": str(exc)[:120]}
    figures = {entry.get("id"): entry for entry in manifest.get("figure_map") or []}
    figure = figures.get(figure_id)
    entry = catalogue(library).get(picture)
    if not entry or not figure:
        return {"verdict": "error", "reason": "the pair is not in the corpus"}
    source = entry.get("file")
    if not source:
        return {"verdict": "error", "reason": "the picture has no file"}
    path = os.path.join(library, source)
    if not os.path.exists(path):
        return {"verdict": "error", "reason": "the picture is not there"}
    with open(path, "rb") as fh:
        data = base64.b64encode(fh.read()).decode("ascii")
    import urllib.request
    body = {"model": audit_figures.MODEL, "max_tokens": 1500,
            "thinking": {"type": "adaptive"},
            "output_config": {"effort": "low"},
            "system": audit_figures.SYSTEM,
            "messages": [{"role": "user", "content": [
                {"type": "image", "source": {"type": "base64",
                                             "media_type": media_type(path),
                                             "data": data}},
                {"type": "text", "text": audit_figures.QUESTION.format(
                    kind=figure.get("type") or "unknown",
                    caption=figure.get("caption") or "none",
                    description=figure.get("description") or "none")}]}]}
    request = urllib.request.Request(
        audit_figures.API, data=json.dumps(body).encode("utf-8"),
        headers={"x-api-key": audit_figures.api_key(),
                 "content-type": "application/json",
                 "anthropic-version": "2023-06-01"})
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            answer = json.load(response)
    except Exception as exc:
        return {"verdict": "error", "reason": str(exc)[:120]}
    text = "".join(block.get("text", "") for block in answer.get("content", [])
                    if block.get("type") == "text")
    parsed = audit_figures._parse_verdict(text)
    if parsed is None:
        # the model may have written more than one object; the last one is
        # its answer
        found = re.findall(r"\{.*?\}", text, re.S)
        for piece in reversed(found):
            try:
                parsed = json.loads(piece)
                break
            except ValueError:
                continue
    if parsed is None:
        return {"verdict": "error", "reason": (text or "no answer")[:120]}
    return parsed


def main(argv=None):
    ap = argparse.ArgumentParser(prog="audit_label.py")
    ap.add_argument("--sheet", required=True)
    ap.add_argument("--corpus-root", default=os.path.expanduser(
        "~/Documents/GitHub/textbooks"))
    ap.add_argument("--library", default=os.path.expanduser(
        "~/Library/Mobile Documents/com~apple~CloudDocs/Textbooks"))
    ap.add_argument("--jobs", type=int, default=8)
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args(argv)
    with open(args.sheet, encoding="utf-8") as fh:
        sheet = json.load(fh)
    pairs = sheet.get("pairs") or []
    if args.limit:
        pairs = pairs[:args.limit]
    done = [0]

    def work(pair):
        result = label(pair, args.corpus_root, args.library)
        done[0] += 1
        if done[0] % 25 == 0:
            print("  %d of %d" % (done[0], len(pairs)), flush=True)
        return pair, result

    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        for pair, result in pool.map(work, pairs):
            pair["verdict"] = result.get("verdict") or ""
            pair["reason"] = (result.get("reason") or "")[:300]
            pair["labelled_by"] = audit_figures.MODEL
    with open(args.sheet, "w", encoding="utf-8") as fh:
        json.dump(sheet, fh, indent=1, ensure_ascii=False, sort_keys=True)
    counted = {}
    for pair in pairs:
        counted[pair.get("verdict")] = counted.get(pair.get("verdict"), 0) + 1
    print("%d pairs labelled: %s" % (len(pairs), counted))
    return 0


if __name__ == "__main__":
    sys.exit(main())