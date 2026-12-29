#!/usr/bin/env python3
"""tools/register_prompt.py - register the hash of the judge prompt.

    python3 tools/register_prompt.py --corpus-root <library>

The judge asks a model a question, and the question is a template in
pipeline/scripts/judge_forms.py.  The library registers the hash of that
template in its settings, so that a change of the question is a change somebody
can see.  Run this after you change the template, and say why in the settings.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PIPELINE = os.path.dirname(HERE)


def load_judge():
    path = os.path.join(PIPELINE, "scripts", "judge_forms.py")
    spec = importlib.util.spec_from_file_location("judge_forms", path)
    module = importlib.util.module_from_spec(spec)
    sys.path.insert(0, PIPELINE)
    spec.loader.exec_module(module)
    return module


def main(argv=None):
    ap = argparse.ArgumentParser(prog="register_prompt.py")
    ap.add_argument("--corpus-root", required=True)
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    settings_path = os.path.join(corpus, "settings", "pipeline.json")
    if not os.path.exists(settings_path):
        settings_path = os.path.join(PIPELINE, "settings", "pipeline.json")
    with open(settings_path, encoding="utf-8") as fh:
        settings = json.load(fh)
    judge = load_judge()
    digest = hashlib.sha256(judge.FORM_PROMPT.encode("utf-8")).hexdigest()
    rule = settings.setdefault("index", {}).setdefault("link_rule", {})
    rule["prompt_hash"] = digest
    with open(settings_path, "w", encoding="utf-8") as fh:
        json.dump(settings, fh, indent=2, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))
    print("the prompt hash is registered:", digest)
    print("in:", settings_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())