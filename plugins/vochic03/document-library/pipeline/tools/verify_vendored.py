#!/usr/bin/env python3
"""tools/verify_vendored.py - check that the vendored core is the core it says.

    python3 tools/verify_vendored.py

The pipeline in this package is a copy of the pipeline of the tool repository, and
the copy carries the hash of every file in pipeline/file-manifest.json.  This
checks the copy against that manifest: a file that changed here, a file that is
missing, and a file that is here and not in the manifest.

Keep the portable settings template and documented packaging adjustments
when refreshing the upstream source. Check both the hashes and the template.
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
    # A fresh file manifest can still describe a snapshot from one machine.
    # Check the package contract as well as the individual file hashes.
    template = os.path.join(HERE, "..", "settings", "pipeline.json")
    try:
        with open(template, encoding="utf-8") as fh:
            settings = json.load(fh)
        for key, marker in (("corpus_root", "{{LIBRARY}}"), ("tool_root", "{{TOOL}}"),
                            ("library", "{{SOURCE}}")):
            if not isinstance(settings, dict) or settings.get(key) != marker:
                problems.append("expected %s in the settings template for %s" % (marker, key))
    except (OSError, ValueError):
        problems.append("cannot read the settings template")
    try:
        with open(os.path.join(PLUGIN, "PROVENANCE.md"), encoding="utf-8") as fh:
            source = manifest.get("source_commit")
            if not source or ("`%s`" % source) not in fh.read():
                problems.append("PROVENANCE.md must name the source commit in the manifest")
    except (OSError, ValueError):
        problems.append("cannot read PROVENANCE.md")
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
    print("the package, template and source reference match the manifest")
    return 0


if __name__ == "__main__":
    sys.exit(main())