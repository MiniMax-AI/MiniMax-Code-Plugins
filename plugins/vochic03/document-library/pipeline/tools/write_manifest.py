#!/usr/bin/env python3
"""tools/write_manifest.py - write the hashes of the files this package carries.

    python3 tools/write_manifest.py --source-commit <sha>

The manifest names every file in the package and its hash, so a change in
the package is visible.  It is written from the package itself, and
tools/verify_vendored.py reads it back and says whether the copy is still
the core it claims to be.

The manifest cannot hold its own hash, and the community layout adds a few
files of its own; those are left out of it.
"""
import argparse
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN = os.path.dirname(os.path.dirname(HERE))
MANIFEST = os.path.join(PLUGIN, "pipeline", "file-manifest.json")

SKIP_DIRS = ("__pycache__", ".example-build")
SKIP_PATHS = ("plugin.json", "mcp.json", "LICENSE", "README.md",
              "skills/SKILL.md", "pipeline/file-manifest.json")


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def carried():
    """Every file the package carries, with its hash."""
    files = []
    for root, dirs, names in os.walk(PLUGIN):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in names:
            if name.endswith(".pyc"):
                continue
            full = os.path.join(root, name)
            path = os.path.relpath(full, PLUGIN)
            if path in SKIP_PATHS:
                continue
            files.append({"bytes": os.path.getsize(full),
                          "path": path,
                          "sha256": sha256_of(full)})
    files.sort(key=lambda item: item["path"])
    return files


def main(argv=None):
    ap = argparse.ArgumentParser(prog="write_manifest.py")
    ap.add_argument("--source", default="vochic03/book2corpus")
    ap.add_argument("--source-commit", default="")
    ap.add_argument("--source-repository",
                    default="https://gitlab.com/vochic03/book2corpus")
    ap.add_argument("--vendored", default="the pipeline and the tests that "
                    "cover it; the audits of one corpus are not here")
    args = ap.parse_args(argv)
    files = carried()
    manifest = {"files": files,
                "source": args.source,
                "source_commit": args.source_commit,
                "source_repository": args.source_repository,
                "vendored": args.vendored}
    with open(MANIFEST, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)
        fh.write("\n")
    print("wrote %d files and the commit %s" % (len(files),
                                              args.source_commit or "(none)"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
