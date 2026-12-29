#!/usr/bin/env python3
"""scripts/check_settings.py - the settings name a library.

    python3 scripts/check_settings.py --corpus-root <library>

The settings of a library are its own, and the build reads them from the
environment variable B2C_SETTINGS.  A settings file that still carries the
placeholders of the template has not been filled in, and a build that read it
would build nothing and say nothing.  This says it instead.
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus.pipeline import Settings  # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser(prog="check_settings.py")
    ap.add_argument("--corpus-root", required=True)
    args = ap.parse_args(argv)
    settings = Settings()
    problem = settings.problem()
    if problem:
        print("FAILED:", problem)
        print("        the settings that were read are in:", settings.path)
        return 2
    root = os.path.abspath(os.path.expanduser(args.corpus_root))
    named = os.path.abspath(os.path.expanduser(settings.values.get("corpus_root")))
    if named != root:
        print("FAILED: the settings name another library:", named)
        print("        and this build is of:", root)
        return 2
    print("the settings name this library:", root)
    return 0


if __name__ == "__main__":
    sys.exit(main())