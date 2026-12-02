#!/usr/bin/env python3
"""tools/scaffold_library.py - start a document library.

    python3 tools/scaffold_library.py --root <library> [--source <folder>] [--name <name>]
                                              [--no-build]

It makes the library, writes its settings from the template of the plugin, writes
the build script that runs the pipeline with those settings, runs the first build
- the stages that ask no model - and writes the README from the inventory that
comes out of it, so the gate has something to check and a reader has something to
read.

The documents are the folders of the library: each one holds chapters of Markdown,
or paragraphs.jsonl when the document was read from a scan.  See
skills/document-library/references/document-contract.md.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PIPELINE = os.path.dirname(HERE)
PLUGIN = os.path.dirname(PIPELINE)


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))


def documents_of(root):
    """The folders of the library that hold documents."""
    found = []
    for name in sorted(os.listdir(root)):
        path = os.path.join(root, name)
        if not os.path.isdir(path) or name.startswith(".") or name == "index":
            continue
        if name == "settings":
            continue
        chapters = os.path.join(path, "chapters")
        machine = os.path.join(path, "paragraphs.jsonl")
        if os.path.isdir(chapters) or os.path.exists(machine):
            found.append(name)
        else:
            print("  skipped, it holds no document:", name)
    return found


def main(argv=None):
    ap = argparse.ArgumentParser(prog="scaffold_library.py")
    ap.add_argument("--root", required=True)
    ap.add_argument("--source", default="")
    ap.add_argument("--name", default="")
    ap.add_argument("--no-build", action="store_true")
    args = ap.parse_args(argv)
    root = os.path.abspath(os.path.expanduser(args.root))
    name = args.name or os.path.basename(root)
    if not os.path.isdir(root):
        os.makedirs(root)
    documents = documents_of(root)
    if not documents:
        print("FAILED: the library holds no document. A document is a folder with")
        print("        chapters of Markdown, or a folder with paragraphs.jsonl.")
        return 1
    print("the library:", root)
    print("the documents:", len(documents))
    settings_folder = os.path.join(root, "settings")
    if not os.path.isdir(settings_folder):
        os.makedirs(settings_folder)
    template = read_json(os.path.join(PIPELINE, "settings", "pipeline.json"), {}) or {}
    source = os.path.abspath(os.path.expanduser(args.source)) if args.source else root
    text = json.dumps(template, indent=2, ensure_ascii=False, sort_keys=True)
    text = text.replace("{{LIBRARY}}", root)
    text = text.replace("{{TOOL}}", PIPELINE)
    text = text.replace("{{SOURCE}}", source)
    with open(os.path.join(settings_folder, "pipeline.json"), "w", encoding="utf-8") as fh:
        fh.write(text + chr(10))
    print("the settings:", os.path.join(settings_folder, "pipeline.json"))
    build = os.path.join(root, "build.sh")
    with open(build, "w", encoding="utf-8") as fh:
        fh.write("#!/bin/bash" + chr(10))
        fh.write("# the one command that builds the library and runs every gate." + chr(10))
        fh.write("set -eu" + chr(10))
        fh.write("HERE=\"$(cd \"$(dirname \"$0\")\" && pwd)\"" + chr(10))
        fh.write("export B2C_SETTINGS=\"$HERE/settings/pipeline.json\"" + chr(10))
        fh.write(("exec \"%s/scripts/rebuild_all.sh\" --corpus-root \"$HERE\" \"$@\"" % PIPELINE) + chr(10))
    os.chmod(build, 0o755)
    print("the build:", build)
    readme = os.path.join(root, "README.md")
    if not os.path.exists(readme):
        with open(readme, "w", encoding="utf-8") as fh:
            fh.write("# " + name + chr(10) + chr(10))
            fh.write("A document library built with the document-library plugin." + chr(10))
            fh.write("The inventory below is written by the build." + chr(10) + chr(10))
            fh.write("<!-- inventory:start -->" + chr(10))
            fh.write("<!-- inventory:end -->" + chr(10))
    if not args.no_build:
        # the build does not write the README: the gate is there to catch a
        # README that says something the inventory does not.  The first build
        # therefore stops at that gate, the section is written from the
        # inventory it produced, and the build runs again.
        folder = os.path.join(root, "index", "manifest")
        if not os.path.isdir(folder):
            os.makedirs(folder)
        result = subprocess.run(["bash", build], capture_output=True, text=True)
        print(result.stdout[-3000:])
        if result.returncode != 0:
            subprocess.run([sys.executable, os.path.join(HERE, "write_readme.py"),
                            "--corpus-root", root], check=False)
            result = subprocess.run(["bash", build], capture_output=True, text=True)
            print(result.stdout[-3000:])
        if result.returncode != 0:
            print(result.stderr[-2000:])
            print("the build stopped, and the README is not the reason:")
            print("the output above says what is")
            return result.returncode
    print("")
    print("what is left to do:")
    print("  1. the terms: a model proposes the names and the code proves them, and")
    print("     that stage asks a model - pipeline/scripts/make_terms.py")
    print("  2. the links: the judge asks the model which documents share a sense -")
    print("     pipeline/scripts/judge_forms.py, and it spends money")
    print("  3. the read: pipeline/scripts/build_read_packets.py, and the scoring")
    print("  4. every build: bash", build)
    return 0


if __name__ == "__main__":
    sys.exit(main())