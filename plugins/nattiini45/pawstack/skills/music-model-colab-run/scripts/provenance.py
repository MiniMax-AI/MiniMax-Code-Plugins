#!/usr/bin/env python3
"""provenance.py - one provenance manifest per generated song (Python 3.10+, standard library only).

  provenance.py init OUT.json [--model NAME]     write a manifest skeleton to fill in (never overwrites)
  provenance.py hash FILE [FILE ...]             print sha256 lines for the outputs and prompt files
  provenance.py check MANIFEST.json [...]        validate manifests; print one summary row per song

`check` fails a manifest when a required field is empty or "TODO", the model revision is not pinned, the
seed is missing, the weights licence or its URL is missing, an output file is missing or its sha256 differs,
or the intended use is commercial while the weights licence is non-commercial and no
model.commercial_use_basis records the extra permission the owner relies on. Paths are relative to the
manifest. Exit status: 0 all manifests valid, 1 a manifest failed, 2 usage or I/O error.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

REQUIRED = [
    ("song", "id"), ("song", "intended_use"),
    ("model", "name"), ("model", "repo"), ("model", "revision"), ("model", "code_licence"),
    ("model", "weights_licence"), ("model", "weights_licence_url"), ("model", "weights_licence_checked"),
    ("run", "platform"), ("run", "gpu"), ("run", "tier"), ("run", "started_at"), ("run", "wall_seconds"),
    ("run", "cost"), ("run", "seed"), ("prompt", "text_sha256"),
]
USES = {"personal", "non-commercial", "commercial", "research"}
NONCOMMERCIAL = re.compile(r"(\bnc\b|-nc-|non[- ]?commercial|research[- ]only|\bno[- ]commercial|not for commercial"
                           r"|commercial (use|purposes?)? ?(is |are )?(not (permitted|allowed)|prohibited|forbidden|restricted))", re.I)
COMMERCIAL_CLASSES = {"permitted", "permitted-with-conditions", "not-permitted"}
PINNED = re.compile(r"^[0-9a-f]{7,64}$")
SKELETON = {
    "schema_version": 1,
    "song": {"id": "TODO", "title": "", "intended_use": "TODO: personal | non-commercial | commercial | research"},
    "model": {"name": "TODO", "repo": "TODO: https://... model page", "revision": "TODO: commit sha of the weights",
              "code_licence": "TODO: SPDX id", "weights_licence": "TODO: as written on the model card",
              "weights_licence_url": "TODO", "weights_licence_checked": "TODO: YYYY-MM-DD",
              "weights_commercial_use": "TODO: permitted | permitted-with-conditions | not-permitted (read from the licence)",
              "commercial_use_basis": ""},
    "run": {"platform": "colab", "gpu": "TODO: T4 | L4 | A100 | ...", "tier": "TODO: free | pay-as-you-go | Pro | Pro+",
            "started_at": "TODO: ISO 8601 with zone", "wall_seconds": "TODO", "cost": "TODO: e.g. 1.9 compute units or 0 (free)",
            "seed": "TODO", "parameters": {}},
    "prompt": {"text_sha256": "TODO", "lyrics_sha256": ""},
    "tools": [{"name": "", "version": "", "licence": ""}],
    "sources": [],
    "outputs": [{"path": "song.wav", "sha256": "TODO"}],
}


class UsageError(Exception):
    pass


def sha256(path: Path) -> str:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError as exc:
        raise UsageError(f"{path}: cannot read ({exc.strerror})") from None


def empty(value) -> bool:
    return value is None or (isinstance(value, str) and (not value.strip() or value.strip().upper().startswith("TODO")))


def check(path: Path) -> tuple[list[str], dict]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise UsageError(f"{path}: unreadable manifest ({exc})") from None
    if not isinstance(data, dict):
        raise UsageError(f"{path}: manifest must be a JSON object")
    for section in ("song", "model", "run", "prompt"):
        if not isinstance(data.get(section) or {}, dict):
            raise UsageError(f"{path}: {section} must be a JSON object")
    if not isinstance(data.get("outputs") or [], list) or not all(isinstance(o, dict) for o in data.get("outputs") or []):
        raise UsageError(f"{path}: outputs must be a list of objects")
    if not isinstance(data.get("sources") or [], list) or not all(isinstance(o, dict) for o in data.get("sources") or []):
        raise UsageError(f"{path}: sources must be a list of objects")
    errors: list[str] = []
    for section, key in REQUIRED:
        if empty((data.get(section) or {}).get(key)):
            errors.append(f"{section}.{key} is empty")
    song, model, run = data.get("song") or {}, data.get("model") or {}, data.get("run") or {}
    use = str(song.get("intended_use", "")).strip().lower()
    if not empty(use) and use not in USES:
        errors.append(f"song.intended_use {use!r} is not one of {sorted(USES)}")
    rev = str(model.get("revision", "")).strip().lower()
    if not empty(rev) and not PINNED.match(rev):
        errors.append(f"model.revision {rev!r} is not a commit sha; pin the exact weights revision, not a branch or tag")
    psha = (data.get("prompt") or {}).get("text_sha256")
    if not empty(psha) and not re.fullmatch(r"[0-9a-fA-F]{64}", str(psha).strip()):
        errors.append("prompt.text_sha256 is not a 64-character hex sha256 digest")
    if not empty(run.get("seed")) and not re.fullmatch(r"-?\d+", str(run.get("seed")).strip()):
        errors.append("run.seed must be an integer")
    lic = str(model.get("weights_licence", ""))
    basis = model.get("commercial_use_basis")
    has_basis = isinstance(basis, str) and len(basis.strip()) >= 10 and not empty(basis)
    if basis not in (None, "") and not has_basis:
        errors.append("model.commercial_use_basis must name the licence's extra permission in words (10+ characters)")
    if use == "commercial":
        cls = str(model.get("weights_commercial_use") or "").strip().lower()
        if cls not in COMMERCIAL_CLASSES:
            errors.append("song.intended_use is commercial but model.weights_commercial_use is "
                          f"{cls or 'empty'!r}; read the weights licence and record one of {sorted(COMMERCIAL_CLASSES)}")
        restricted = cls == "not-permitted" or NONCOMMERCIAL.search(lic)
        if restricted and not has_basis:
            errors.append(f"weights licence {lic!r} is non-commercial (no commercial use without an extra permission) but "
                          "song.intended_use is commercial; "
                          "record the licence's own extra permission the owner relies on in model.commercial_use_basis, "
                          "or change the use")
    if not empty(model.get("weights_licence_checked")) and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(model["weights_licence_checked"])):
        errors.append("model.weights_licence_checked must be a YYYY-MM-DD date")
    outputs = data.get("outputs") or []
    if not outputs:
        errors.append("outputs is empty")
    for out in outputs:
        rel = out.get("path") or ""
        if not isinstance(rel, str):
            errors.append(f"output path {rel!r} must be a string")
            continue
        target = path.parent / rel
        if empty(rel) or not target.is_file():
            errors.append(f"output {rel!r} not found next to the manifest")
        elif empty(out.get("sha256")):
            errors.append(f"output {rel}: sha256 is empty")
        elif sha256(target) != str(out["sha256"]).lower():
            errors.append(f"output {rel}: sha256 differs from the file; the audio changed after the manifest was written")
    for src in data.get("sources") or []:
        if empty(src.get("licence")):
            errors.append(f"source {src.get('name') or src.get('path') or '?'}: licence is empty")
    row = {"song": song.get("id"), "model": model.get("name"), "revision": rev[:10], "gpu": run.get("gpu"),
           "tier": run.get("tier"), "seconds": run.get("wall_seconds"), "cost": run.get("cost"), "seed": run.get("seed"),
           "weights_licence": lic}
    return errors, row


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0], formatter_class=argparse.RawDescriptionHelpFormatter,
                                epilog=__doc__.split("\n", 1)[1])
    sub = p.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("init")
    i.add_argument("out")
    i.add_argument("--model")
    h = sub.add_parser("hash")
    h.add_argument("files", nargs="+")
    c = sub.add_parser("check")
    c.add_argument("manifests", nargs="+")
    a = p.parse_args(argv)
    try:
        if a.cmd == "init":
            out = Path(a.out)
            if out.exists():
                raise UsageError(f"{out}: exists; edit it instead")
            skel = json.loads(json.dumps(SKELETON))
            if a.model:
                skel["model"]["name"] = a.model
            out.write_text(json.dumps(skel, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"wrote {out}; fill every placeholder, then run: provenance.py check {out}")
            return 0
        if a.cmd == "hash":
            for f in a.files:
                print(f"{sha256(Path(f))}  {f}")
            return 0
        failed = 0
        print("| song | model | revision | gpu | tier | seconds | cost | seed | weights licence | result |")
        print("|---|---|---|---|---|---|---|---|---|---|")
        problems = []
        for m in a.manifests:
            errors, row = check(Path(m))
            failed += bool(errors)
            print("| " + " | ".join(str(row[k]).replace("|", "\\|") for k in row) + f" | {'FAIL' if errors else 'ok'} |")
            problems += [f"{m}: {e}" for e in errors]
        for line in problems:
            print(f"ERROR: {line}")
        return 1 if failed else 0
    except UsageError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
