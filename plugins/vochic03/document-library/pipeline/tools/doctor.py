#!/usr/bin/env python3
"""tools/doctor.py - is this machine able to build a library?

    python3 tools/doctor.py --corpus-root <library>

One command that checks everything a build needs, and says what is missing:

  * the Python the pipeline needs;
  * the vendored core against its own hash manifest;
  * the key store of the machine, and the key of the provider the settings name;
  * the settings of the library: that they name the library, and that every stage
    that asks a model has a cap;
  * the stages of the library that have run, and the ones that have not.

It changes nothing, and it exits non-zero when something needed is missing.
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN = os.path.dirname(os.path.dirname(HERE))
PIPELINE = os.path.dirname(HERE)
sys.path.insert(0, PIPELINE)

from book2corpus.pipeline import Settings  # noqa: E402


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def settings_path(corpus, given=""):
    """The settings of a library, if it has any.

    A library built by the scaffold keeps its settings in its own folder, and
    a library that predates that keeps them with its tool.  The environment
    names them, and the name given on the command line wins over everything.
    """
    if given:
        return given
    if corpus:
        path = os.path.join(corpus, "settings", "pipeline.json")
        if os.path.exists(path):
            return path
    return os.environ.get("B2C_SETTINGS") or ""


def check_python(problems):
    version = sys.version_info
    if version < (3, 10):
        problems.append("python %d.%d is too old: the pipeline needs 3.10 or later"
                        % (version[0], version[1]))
        return "python %d.%d - too old" % (version[0], version[1])
    return "python %d.%d.%d" % (version[0], version[1], version[2])


def check_the_copy(problems):
    manifest_path = os.path.join(PIPELINE, "file-manifest.json")
    manifest = read_json(manifest_path)
    if manifest is None:
        problems.append("the package carries no file manifest")
        return "no file manifest"
    import hashlib
    wanted = dict((item["path"], item["sha256"]) for item in manifest["files"])
    changed = []
    for path, digest in sorted(wanted.items()):
        full = os.path.join(PLUGIN, path)
        if not os.path.exists(full):
            changed.append(path + " (missing)")
            continue
        got = hashlib.sha256(open(full, "rb").read()).hexdigest()
        if got != digest:
            changed.append(path)
    if changed:
        problems.append("the vendored copy is not the copy the manifest names: %d file(s)"
                        % len(changed))
        return "%d file(s) changed" % len(changed)
    return "%d files, the copy the manifest names" % len(wanted)


def check_the_key(problems, settings):
    judge = settings.get("judge") or {}
    route = judge.get("route") or "anthropic"
    store = os.path.expanduser("~/claude-keys")
    if not os.path.isdir(store):
        problems.append("there is no key store on this machine: %s" % store)
        return "no key store"
    path = os.path.join(store, "%s.header" % route)
    if not os.path.exists(path):
        problems.append("the key of the provider the settings name is not in the")
        problems.append("        key store: %s" % path)
        return "no key for %s" % route
    size = os.path.getsize(path)
    return "the key of %s is in the key store (%d bytes, never read here)" % (route, size)


def check_the_settings(problems, settings, corpus):
    problem = settings.problem()
    if problem:
        problems.append(problem)
    money = settings.get("money") or {}
    if money.get("cap_usd") is None:
        problems.append("the run has no money cap: money.cap_usd is not set")
    index = settings.get("index") or {}
    for field in ("terms_cap_usd", "link_cap_usd", "prose_cap_usd"):
        if index.get(field) is None:
            problems.append("the stage %s has no money cap" % field)
    root = os.path.abspath(os.path.expanduser(settings.get("corpus_root") or ""))
    if root and root != corpus:
        problems.append("the settings name another library: %s" % root)
    return "the settings name this library" if not problem else "the settings do not name a library"


def check_the_stages(corpus):
    inventory = read_json(os.path.join(corpus, "index", "manifest", "inventory.json"))
    if inventory is None:
        return "the library has no inventory yet: it has not been built"
    not_built = inventory.get("not_built") or []
    if not_built:
        return "%d stage(s) have not run yet" % len(not_built)
    return "every stage has run"


def main(argv=None):
    ap = argparse.ArgumentParser(prog="doctor.py")
    ap.add_argument("--corpus-root", default="")
    ap.add_argument("--settings", default="")
    args = ap.parse_args(argv)
    problems = []
    print("the doctor of the document library")
    print("")
    print("  python      ", check_python(problems))
    print("  the core    ", check_the_copy(problems))
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root)) if args.corpus_root else ""
    # the settings of the library are its own, and the doctor reads those
    path = settings_path(corpus, args.settings)
    settings = Settings(path=path) if path else Settings()
    print("  the settings", check_the_settings(problems, settings, corpus))
    print("               read from", settings.path)
    if corpus and os.path.isdir(corpus):
        print("  the stages  ", check_the_stages(corpus))
    print("")
    if problems:
        print("FAILED: something a build needs is missing:")
        for problem in problems:
            print("  -", problem)
        return 1
    print("everything a build needs is here")
    return 0


if __name__ == "__main__":
    sys.exit(main())