#!/usr/bin/env python3
"""tools/verify_vendored.py - check that the vendored core is the core it says.

    python3 tools/verify_vendored.py

The pipeline in this package is a copy of the pipeline of the tool repository, and
the copy carries the hash of every file in pipeline/file-manifest.json.  This
checks the copy against that manifest: a file that changed here, a file that is
missing, and a file that is here and not in the manifest.

A change that is wanted goes to the tool repository first, and is copied here
after, and the manifest is written again.  A change made here alone is drift.
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN = os.path.dirname(os.path.dirname(HERE))


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main(argv=None):
    manifest_path = os.path.join(PLUGIN, "pipeline", "file-manifest.json")
    if not os.path.exists(manifest_path):
        print("FAILED: the package carries no file manifest")
        return 1
    with open(manifest_path, encoding="utf-8") as fh:
        manifest = json.load(fh)
    wanted = dict((item["path"], item["sha256"]) for item in manifest["files"])
    problems = []
    for path, digest in sorted(wanted.items()):
        full = os.path.join(PLUGIN, path)
        if not os.path.exists(full):
            problems.append("missing from the package: " + path)
            continue
        if sha256_of(full) != digest:
            problems.append("changed in the package: " + path)
    present = set()
    for root, dirs, names in os.walk(PLUGIN):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        for name in names:
            if name.endswith(".pyc"):
                continue
            full = os.path.join(root, name)
            present.add(os.path.relpath(full, PLUGIN))
    for path in sorted(present - set(wanted)):
        if path.startswith(".example-build"):
            continue
        if path == "pipeline/file-manifest.json":
            # the manifest cannot hold its own hash
            continue
        if path in ("plugin.json", "mcp.json", "skills/SKILL.md", "README.md", "LICENSE"):
            # the community layout adds a portable manifest and a top level
            # skill; they are the contribution own files and not the core
            continue
        problems.append("in the package and not in the manifest: " + path)
    print("the vendored core is at commit:", manifest.get("source_commit"))
    print("the files checked:", len(wanted))
    if problems:
        print("FAILED: the copy and the manifest do not agree:")
        for problem in problems:
            print("  ", problem)
        return 1
    print("the copy is the core the manifest names")
    return 0


if __name__ == "__main__":
    sys.exit(main())