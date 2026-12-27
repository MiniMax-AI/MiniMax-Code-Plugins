#!/usr/bin/env python3
# Adapted from blender-skills (MIT), github.com/EL4CTEO/blender-skills at 164b01d (skills/blender-core/scripts/run_in_blender.py) and blender-agent-studio (MIT), github.com/ifBars/blender-agent-studio at 3f4fc0a, plugins/blender-agent-studio/skills/blender-asset-validation (references/quality-gates.md). Licence notice: NOTICE.md in this skill's folder.
"""Run a blender-baku check in plain headless Blender and return its JSON report (stdlib only).

  python3 scripts/run_check.py mesh      --blend <asset.blend> [mesh_check.py options] [--report <out.json>]
  python3 scripts/run_check.py roundtrip --blend <asset.blend> [roundtrip_check.py options] [--report <out.json>]
  python3 scripts/run_check.py which
Launcher options (anywhere): --blender <path> (else $BLENDER, else `blender` on PATH), --timeout <s> (1800).

Validates the arguments first, then starts exactly
  <blender> -b --factory-startup --python-exit-code 1 --python <script> -- <args> --report <file>
and prints the report. Factory startup loads no user add-ons or preferences; nothing here
opens a network connection. Exit codes: 0 pass, 1 a check failed, 2 usage or runtime
error (bad arguments, Blender missing, crash, timeout, missing or malformed report).
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from collections import deque

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_core as core

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = {"mesh": "mesh_check.py", "roundtrip": "roundtrip_check.py"}
PATH_FLAGS = ("--blend", "--file", "--out", "--report")
MAX_TIMEOUT = 2147483


def find_blender(explicit=None, environ=None):
    """--blender beats $BLENDER beats PATH; a named path that is not a file is an error, never a silent fallback."""
    environ = os.environ if environ is None else environ
    for source, value in (("--blender", explicit), ("BLENDER", environ.get("BLENDER", "").strip())):
        if value:
            path = os.path.abspath(os.path.expanduser(value))
            if not os.path.isfile(path):
                raise FileNotFoundError(f"{source} names {value!r}, which is not a file")
            return path
    hit = shutil.which("blender", path=environ.get("PATH"))
    if not hit:
        raise FileNotFoundError("Blender not found: pass --blender <path>, set BLENDER, or put blender on PATH")
    return hit


def split_launcher_args(argv):
    rest, blender, timeout = [], None, 1800.0
    it = iter(argv)
    for arg in it:
        if arg in ("--blender", "--timeout"):
            value = next(it, None)
            if value is None:
                raise core.UsageError(f"{arg} needs a value")
            if arg == "--blender":
                blender = value
            else:
                try:
                    timeout = float(value)
                except ValueError:
                    raise core.UsageError(f"--timeout needs seconds, got {value!r}") from None
                if not (math.isfinite(timeout) and 0 < timeout <= MAX_TIMEOUT):
                    raise core.UsageError(f"--timeout needs seconds above 0 and at most {MAX_TIMEOUT}, got {value!r}")
        elif arg.startswith(("--blender=", "--timeout=")):
            raise core.UsageError(f"use '{arg.split('=', 1)[0]} <value>' with a space")
        else:
            rest.append(arg)
    return rest, blender, timeout


def absolute_paths(args):
    out, pending = [], False
    for arg in args:
        out.append(os.path.abspath(arg) if pending else arg)
        pending = arg in PATH_FLAGS
    return out


def build_command(blender, check, args, report):
    script = os.path.join(HERE, SCRIPTS[check])
    return [blender, "-b", "--factory-startup", "--python-exit-code", "1", "--python", script, "--", *args, "--report", report]


def strip_report(args):
    """Drop every --report given on the command line; Blender only ever sees the launcher's private one."""
    out, skip = [], False
    for arg in args:
        if skip:
            skip = False
        elif arg == "--report":
            skip = True
        elif not arg.startswith("--report="):
            out.append(arg)
    return out


def _emit(report, parsed=None):
    """Print the report and publish it to --report after checking, once more, that it names no input or export."""
    text = json.dumps(report, indent=1, sort_keys=True)
    user_report = getattr(parsed, "report", None)
    if user_report:
        try:
            core.check_report_target(parsed)
            core.publish_report(report, user_report)
        except (core.UsageError, OSError, ValueError) as exc:
            report = core.error_report(report.get("check", "usage"), f"could not write --report: {exc}")
            text = json.dumps(report, indent=1, sort_keys=True)
    print(text)
    if report.get("error"):
        print(f"error: {report['error']}", file=sys.stderr)
    return core.exit_code(report)


def launch(check, args, parsed, blender, timeout):
    args = strip_report(args)
    with tempfile.TemporaryDirectory(prefix="pawstack-check-") as tmp:
        report_path = os.path.join(tmp, "report.json")
        cmd = build_command(blender, check, args, report_path)
        tail = deque(maxlen=12)
        try:
            proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                  encoding="utf-8", errors="replace", timeout=timeout)
        except subprocess.TimeoutExpired:
            return _emit(core.error_report(check, f"Blender did not finish within {timeout:g} s"), parsed)
        except OSError as exc:
            return _emit(core.error_report(check, f"could not start Blender ({blender}): {exc}"), parsed)
        tail.extend(line[-300:] for line in proc.stdout.splitlines() if line.strip())
        try:
            with open(report_path, encoding="utf-8") as fh:
                report = json.load(fh)
        except (OSError, ValueError) as exc:
            return _emit(core.error_report(check, f"Blender exited {proc.returncode} without a readable report ({type(exc).__name__})",
                                           {"log_tail": list(tail)}), parsed)
        code = core.exit_code(report)
        if code != core.EXIT_ERROR and report.get("check") != check:
            return _emit(core.error_report(check, f"asked for a {check} check, the report is for {report.get('check')!r}",
                                           {"log_tail": list(tail)}), parsed)
        if code != core.EXIT_ERROR and proc.returncode != code:
            return _emit(core.error_report(check, f"Blender exited {proc.returncode} but the report says {code}",
                                           {"log_tail": list(tail)}), parsed)
        if (code == core.EXIT_ERROR and isinstance(report, dict) and report.get("schema") == core.SCHEMA
                and report.get("ok") is False and report.get("check") == check and isinstance(report.get("error"), str)):
            report.setdefault("log_tail", list(tail))
            report["exit_code"] = core.EXIT_ERROR
            return _emit(report, parsed)
        if code == core.EXIT_ERROR:
            return _emit(core.error_report(check, "report breaks the " + core.SCHEMA + " contract (fields, failed list or exit code disagree)",
                                           {"log_tail": list(tail)}), parsed)
        report["command"] = [os.path.basename(cmd[0]), *cmd[1:6], os.path.basename(cmd[6]), *cmd[7:-1], "<report>"]
        return _emit(report, parsed)


def main(argv):
    check = argv[0] if argv else None
    parsed = None
    try:
        rest, blender_arg, timeout = split_launcher_args(argv[1:])
        if check == "which":
            if rest:
                raise core.UsageError(f"which takes no arguments: {rest}")
        elif check in SCRIPTS:
            rest = absolute_paths(rest)
            parsed = (core.parse_mesh_args if check == "mesh" else core.parse_roundtrip_args)(rest)
            if parsed.report:
                parsed.report = os.path.abspath(parsed.report)
        else:
            raise core.UsageError(f"first argument must be mesh, roundtrip or which, got {check!r}")
    except core.UsageError as exc:
        return _emit(core.error_report(check if check in SCRIPTS else "usage", f"usage: {exc}"))
    try:
        blender = find_blender(blender_arg)
    except FileNotFoundError as exc:
        return _emit(core.error_report(check, str(exc)))
    if check == "which":
        print(blender)
        return core.EXIT_PASS
    return launch(check, rest, parsed, blender, timeout)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
