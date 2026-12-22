#!/usr/bin/env python3
"""Run a Godot 4 check script and fail on engine errors that Godot itself exits 0 on.

Godot prints shader compile errors and continues with exit code 0, so this wrapper fails the run on a
nonzero exit, a missing done marker, or any line matching SHADER ERROR, SCRIPT ERROR, Parse Error or a
line starting with ERROR:. Needs a real renderer for shader checks (Linux without a display: --xvfb).

  python3 scripts/godot_check.py --godot <godot binary> --project <dir> --script res://pixelwater/tests/load_check.gd \
      --marker LOAD_CHECK_DONE [--xvfb] [--log out.log] [-- <user args for the script>]

Exit 0 clean run, 1 failed check, 2 usage error or Godot not found. Stdlib only.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import re
import shutil
import subprocess
import sys

ERROR_LINE = re.compile(r"SHADER ERROR|SCRIPT ERROR|Parse Error|^ERROR:|^LOAD_FAIL|^TEX_FAIL|^FAIL ")


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    user = []
    if "--" in argv:
        cut = argv.index("--")
        argv, user = argv[:cut], argv[cut + 1 :]
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--godot", required=True)
    ap.add_argument("--project", required=True)
    ap.add_argument("--script", required=True)
    ap.add_argument("--marker", required=True, help="line the script prints when it finished")
    ap.add_argument("--xvfb", action="store_true", help="wrap in xvfb-run (Linux, no display)")
    ap.add_argument("--driver", default="opengl3")
    ap.add_argument("--timeout", type=int, default=600)
    ap.add_argument("--log")
    args = ap.parse_args(argv)
    godot = shutil.which(args.godot) or (args.godot if Path(args.godot).is_file() else None)
    if godot is None or not (Path(args.project) / "project.godot").is_file():
        print(f"ERROR: need a Godot binary and a project dir with project.godot ({args.godot}, {args.project})", file=sys.stderr)
        return 2
    cmd = [godot, "--rendering-driver", args.driver, "--audio-driver", "Dummy", "--path", args.project, "-s", args.script, "--"] + user
    if args.xvfb:
        if shutil.which("xvfb-run") is None:
            print("ERROR: --xvfb given but xvfb-run is not installed", file=sys.stderr)
            return 2
        cmd = ["xvfb-run", "-a", "-s", "-screen 0 1280x720x24"] + cmd
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=args.timeout)
    except subprocess.TimeoutExpired:
        print(f"FAIL: Godot did not finish within {args.timeout} s")
        return 1
    log = proc.stdout + proc.stderr
    if args.log:
        Path(args.log).write_text(log, encoding="utf-8")
    errors = [line for line in log.splitlines() if ERROR_LINE.search(line)]
    version = next((line for line in log.splitlines() if line.startswith("Godot Engine v")), "Godot version line not found")
    print(version)
    for line in errors[:20]:
        print(f"ENGINE: {line}")
    marker = args.marker in log
    ok = proc.returncode == 0 and marker and not errors
    print(f"{'PASS' if ok else 'FAIL'}: exit={proc.returncode} marker={'found' if marker else 'missing'} error_lines={len(errors)}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
