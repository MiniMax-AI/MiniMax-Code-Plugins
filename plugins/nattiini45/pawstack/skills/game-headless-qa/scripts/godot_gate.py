#!/usr/bin/env python3
"""Gate headless Godot runs on what they did, not on the exit code. Stdlib only.

  godot_gate.py run --timeout S --marker TEXT [--allow-error RE]... [--log F]
                    [--leaks BASE.json | --write-leaks OUT.json] -- godot ...
  godot_gate.py tscn SCENE.tscn [--expect-nodes N] [--require PATH]... [--max-bytes B]
  godot_gate.py canary [--timeout S] (--expect-exit N | --expect-diag TEXT) -- linter-or-runner planted_bad_file

Exit 0 pass, 1 fail, 2 bad input. Each mode prints one JSON verdict.
pawstack's own code; the traps it checks are described in references/godot.md.
"""
from __future__ import annotations

import argparse
import contextlib
import json
import math
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
SCRIPT_ERROR = re.compile(r"^\s*(?:USER )?SCRIPT ERROR:")
ENGINE_ERROR = re.compile(r"^\s*(?:USER )?ERROR:")
ENGINE_ONLY_ERROR = re.compile(r"^\s*ERROR:")
USER_ERROR = re.compile(r"^\s*USER ERROR:")
_DIAG_HEAD = r"^\s*(?:WARNING|ERROR):\s*"
LEAK_START = re.compile(
    _DIAG_HEAD + r"(?:(?:some\s+)?(?:ObjectDB instances?|RID allocations?(?:\s+of\b[^\n]*)?)\s+(?:were |was )?leaked at exit\b"
    r"|(?:some\s+)?resources?\s+still in use at exit\b"
    r"|StringName:\s*(?:some\s+)?unclaimed string names?\s+at exit\b)"
    r"|^\s*Leaked instance:",
    re.I,
)
LEAKS = {
    "objectdb": re.compile(_DIAG_HEAD + r"(\d+)\s+ObjectDB instances?\s+(?:were |was )?leaked at exit\b", re.I),
    "rid": re.compile(_DIAG_HEAD + r"(\d+)\s+RID allocations?\s+of type\b[^\n]*?\s+(?:were |was )?leaked at exit\b", re.I),
    "resources_in_use": re.compile(_DIAG_HEAD + r"(\d+)\s+resources?\s+still in use at exit\b", re.I),
    "string_names": re.compile(_DIAG_HEAD + r"StringName:\s*(\d+)\s+unclaimed string names?\s+at exit\b", re.I),
}
LEAKED_INSTANCE = re.compile(r"^\s*Leaked instance:", re.I)
SHUTDOWN_LEAK = re.compile(
    r"^\s*ERROR:\s*(?:"
    r"ObjectDB\b[^\n]*\bleaked\b[^\n]*\bat exit\b"
    r"|Pages in use exist at exit in PagedAllocator:"
    r"|There are still MemoryPool allocs in use at exit\b"
    r"|Orphan StringName:"
    r")",
    re.I,
)
MIN_MARKER = 8
HINTS = {
    103: "exit 103: gdUnit4 v6 refuses headless mode; pass --ignoreHeadlessMode or use v7. No test ran.",
}
CANARY_REFUSALS = {
    126: "exit 126: the check could not run (not executable or not found)",
    127: "exit 127: the check could not run (command not found)",
}
DRAIN_TIMEOUT = 5.0
CREATE_SUSPENDED = 0x00000004
WINDOWS = os.name == "nt"


def emit(verdict: dict) -> int:
    print(json.dumps(verdict, indent=2, sort_keys=True))
    return 0 if verdict["ok"] else 1


def _win_kernel32():
    import ctypes
    k32 = ctypes.windll.kernel32
    k32.CreateJobObjectW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p]
    k32.CreateJobObjectW.restype = ctypes.c_void_p
    k32.AssignProcessToJobObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    k32.AssignProcessToJobObject.restype = ctypes.c_int
    k32.TerminateJobObject.argtypes = [ctypes.c_void_p, ctypes.c_uint]
    k32.TerminateJobObject.restype = ctypes.c_int
    k32.CloseHandle.argtypes = [ctypes.c_void_p]
    k32.CloseHandle.restype = ctypes.c_int
    return k32


def _win_attach_job(proc: subprocess.Popen):
    if not WINDOWS:
        return None
    with contextlib.suppress(OSError, AttributeError, ValueError):
        k32 = _win_kernel32()
        job = k32.CreateJobObjectW(None, None)
        if not job:
            return None
        handle = getattr(proc, "_handle", None)
        if not handle or not k32.AssignProcessToJobObject(job, int(handle)):
            k32.CloseHandle(job)
            return None
        return job
    return None


def _win_resume(proc: subprocess.Popen) -> None:
    import ctypes
    handle = getattr(proc, "_handle", None)
    if not handle:
        raise OSError("missing process handle")
    ntdll = ctypes.windll.ntdll
    ntdll.NtResumeProcess.argtypes = [ctypes.c_void_p]
    ntdll.NtResumeProcess.restype = ctypes.c_long
    status = ntdll.NtResumeProcess(int(handle))
    if status != 0:
        raise OSError(f"NtResumeProcess failed with status {status:#x}")


def _win_close_job(job) -> None:
    if job:
        with contextlib.suppress(OSError, AttributeError, ValueError):
            _win_kernel32().CloseHandle(job)


def _kill_tree(proc: subprocess.Popen, job=None) -> None:
    if not WINDOWS:
        with contextlib.suppress(OSError):
            os.killpg(proc.pid, signal.SIGKILL)
        return
    if job:
        with contextlib.suppress(OSError, AttributeError, ValueError):
            _win_kernel32().TerminateJobObject(job, 1)
    with contextlib.suppress(OSError, subprocess.SubprocessError):
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True, check=False, timeout=DRAIN_TIMEOUT)
    with contextlib.suppress(OSError):
        proc.kill()


def run_bounded(cmd: list[str], timeout: float) -> tuple[int | None, str, bool]:
    """Run cmd, kill its process tree at the timeout, and enforce the command deadline across output draining.

    Returns (exit code or None on timeout, output read, complete). complete is True only when the output
    reached EOF before the deadline; a child that left a descendant holding the pipe makes the log partial,
    so a verdict built on it may be missing errors. The output read so far is kept either way.
    """
    kw = {"creationflags": CREATE_SUSPENDED} if WINDOWS else {"start_new_session": True}
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **kw)
    except OSError as exc:
        raise SystemExit(f"godot_gate: cannot start {cmd[0]!r}: {exc}") from None
    job = _win_attach_job(proc)
    if WINDOWS:
        if job is None:
            _kill_tree(proc, job)
            raise SystemExit(f"godot_gate: cannot attach job object to {cmd[0]!r}")
        try:
            _win_resume(proc)
        except (OSError, AttributeError, ValueError) as exc:
            _kill_tree(proc, job)
            _win_close_job(job)
            raise SystemExit(f"godot_gate: cannot resume {cmd[0]!r}: {exc}") from None
    chunks: list[bytes] = []
    eof = [False]
    eof_at: list[float | None] = [None]
    fd = proc.stdout.fileno()

    def reader() -> None:
        with contextlib.suppress(OSError, ValueError):
            while True:
                block = os.read(fd, 65536)
                if not block:
                    eof_at[0] = time.monotonic()
                    eof[0] = True
                    return
                chunks.append(block)

    pump = threading.Thread(target=reader, daemon=True)
    pump.start()
    deadline = time.monotonic() + timeout
    try:
        try:
            code: int | None = proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            _kill_tree(proc, job)
            with contextlib.suppress(subprocess.TimeoutExpired):
                proc.wait(timeout=DRAIN_TIMEOUT)
            code = None
        if code is not None:
            remaining = max(0.0, deadline - time.monotonic())
            hit_deadline = remaining <= DRAIN_TIMEOUT
            pump.join(min(DRAIN_TIMEOUT, remaining))
            complete = eof[0] and not pump.is_alive()
            late_eof = eof_at[0] is not None and eof_at[0] > deadline
            if not complete or late_eof:
                if late_eof or hit_deadline or time.monotonic() >= deadline:
                    code = None
                _kill_tree(proc, job)
                if not complete:
                    pump.join(DRAIN_TIMEOUT)
        else:
            pump.join(DRAIN_TIMEOUT)
            complete = eof[0] and not pump.is_alive()
    finally:
        _win_close_job(job)
    return code, b"".join(list(chunks)).decode("utf-8", errors="replace"), complete


def same_path(one: str, other: str) -> bool:
    first, second = Path(one), Path(other)
    with contextlib.suppress(OSError):
        if first.resolve() == second.resolve():
            return True
    with contextlib.suppress(OSError):
        if first.exists() and second.exists() and os.path.samefile(first, second):
            return True
    return False


def is_shutdown_diagnostic(line: str) -> bool:
    """A recognized Godot engine ERROR line naming a shutdown leak, never a USER ERROR or scene error."""
    return bool(ENGINE_ONLY_ERROR.search(line) and SHUTDOWN_LEAK.search(line))


def is_leak_line(line: str) -> bool:
    return bool(LEAKED_INSTANCE.search(line) or any(rx.search(line) for rx in LEAKS.values()))


def classify_leak_line(line: str) -> str | None:
    """Single classifier shared by leak accounting and error routing."""
    if SCRIPT_ERROR.search(line) or USER_ERROR.search(line):
        return None
    if is_leak_line(line):
        return "quantified"
    if LEAK_START.search(line):
        return "unquantified"
    if is_shutdown_diagnostic(line):
        return "shutdown"
    return None


def leak_counts(lines: list[str]) -> tuple[dict, list[str]]:
    """Numeric leak counts, and the leak summary lines that carry no number the baseline could compare."""
    counts = {"objectdb": 0, "rid": 0, "resources_in_use": 0, "string_names": 0, "leaked_instances": 0, "shutdown_errors": 0}
    unquantified: list[str] = []
    for line in lines:
        kind = classify_leak_line(line)
        if kind == "quantified":
            for key, rx in LEAKS.items():
                m = rx.search(line)
                if m:
                    counts[key] += int(m.group(1))
            if LEAKED_INSTANCE.search(line):
                counts["leaked_instances"] += 1
        elif kind == "unquantified":
            unquantified.append(line.strip())
        elif kind == "shutdown":
            counts["shutdown_errors"] += 1
    return counts, unquantified


def write_baseline(path: str, leaks: dict) -> None:
    """Write a leak baseline next to its destination and replace it atomically; a failure keeps the old file."""
    target = Path(path)
    data = json.dumps(leaks, indent=2, sort_keys=True) + "\n"
    fd, tmp = tempfile.mkstemp(prefix=target.name + ".", dir=str(target.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(data)
        os.replace(tmp, target)
    except OSError:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise


def cmd_run(a: argparse.Namespace) -> int:
    if not a.cmd:
        raise SystemExit("godot_gate run: give the command after --")
    if a.leaks and a.write_leaks:
        raise SystemExit("godot_gate run: --leaks and --write-leaks exclude each other")
    short = [m for m in a.marker if len(m.strip()) < MIN_MARKER]
    if short:
        raise SystemExit(f"godot_gate run: marker {short[0]!r} is too short to be unique; an engine line can contain it. "
                         f"Print a string of {MIN_MARKER}+ characters only your script logs, such as PROBE_RUN_OK")
    if any(not p.strip() for p in a.allow_error):
        raise SystemExit("godot_gate run: --allow-error pattern must be non-blank")
    try:
        allow = [re.compile(p) for p in a.allow_error]
    except (re.error, RecursionError, OverflowError, ValueError) as exc:
        raise SystemExit(f"godot_gate run: bad --allow-error pattern: {exc}") from None
    for baseline in (a.leaks, a.write_leaks):
        if a.log and baseline and same_path(a.log, baseline):
            raise SystemExit(f"godot_gate run: --log {a.log} aliases the leak baseline {baseline}; the log would overwrite it")
    code, out, complete = run_bounded(a.cmd, a.timeout)
    if a.log:
        try:
            Path(a.log).write_text(out, encoding="utf-8")
        except OSError as exc:
            raise SystemExit(f"godot_gate run: cannot write log {a.log}: {exc}") from None
    lines = [ANSI.sub("", ln) for ln in out.splitlines()]
    leaks, unquantified = leak_counts(lines)
    script_errors, errors, allowed = [], [], []
    for ln in lines:
        if SCRIPT_ERROR.search(ln):
            (allowed if any(r.search(ln) for r in allow) else script_errors).append(ln.strip())
        elif ENGINE_ERROR.search(ln) and classify_leak_line(ln) is None:
            (allowed if any(r.search(ln) for r in allow) else errors).append(ln.strip())
    if getattr(a, "marker_substring", False):
        missing = [m for m in a.marker if not any(m in ln for ln in lines)]
    else:
        stripped_lines = {ln.strip() for ln in lines}
        missing = [m for m in a.marker if m.strip() not in stripped_lines]
    fails = []
    if code is None:
        fails.append(f"timeout: no exit within {a.timeout:g} s; process group killed")
    elif code != 0:
        fails.append(HINTS.get(code, f"exit {code}"))
    if not complete:
        fails.append("the log ended before the process closed its output; the log is partial and errors may be missing")
    if script_errors:
        fails.append(f"{len(script_errors)} SCRIPT ERROR line(s); Godot keeps exit 0 for these")
    if errors:
        fails.append(f"{len(errors)} ERROR line(s) before shutdown")
    if missing:
        fails.append("marker not printed: " + ", ".join(repr(m) for m in missing) + " (the run may have checked nothing)")
    if unquantified:
        fails.append(f"{len(unquantified)} leak report line(s) with no count; they cannot be compared to a baseline: "
                     + "; ".join(unquantified[:5]))
    leak_note = None
    if a.write_leaks:
        if fails:
            leak_note = f"baseline not written to {a.write_leaks}: the run failed"
        else:
            try:
                write_baseline(a.write_leaks, leaks)
            except OSError as exc:
                raise SystemExit(f"godot_gate run: cannot write baseline {a.write_leaks}: {exc}") from None
            leak_note = f"baseline written to {a.write_leaks}"
    elif a.leaks:
        try:
            base = json.loads(Path(a.leaks).read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise SystemExit(f"godot_gate run: cannot read baseline {a.leaks}: {exc}") from None
        if not isinstance(base, dict) or set(base) != set(leaks) or not all(type(v) is int and v >= 0 for v in base.values()):
            raise SystemExit(f"godot_gate run: baseline {a.leaks} must hold the keys {sorted(leaks)} as non-negative integers")
        grew = {k: [base[k], v] for k, v in leaks.items() if v > base[k]}
        if grew:
            fails.append("leaks above baseline: " + ", ".join(f"{k} {b} -> {v}" for k, (b, v) in sorted(grew.items())))
    elif any(leaks.values()):
        fails.append("leaks with no baseline: " + ", ".join(f"{k} {v}" for k, v in sorted(leaks.items()) if v))
    return emit({
        "mode": "run", "ok": not fails, "fails": fails, "exit": code, "markers_missing": missing,
        "script_errors": script_errors[:20], "errors": errors[:20], "allowed": allowed[:20],
        "leaks": leaks, "leaks_unquantified": unquantified[:20], "leak_baseline": a.leaks or leak_note,
    })


def _tscn_node_headers(text: str) -> list[str]:
    """Extract body text of top-level [node ...] headers, respecting strings, nested brackets and ; comments."""
    headers: list[str] = []
    i, n = 0, len(text)
    at_line_start = True
    in_str = False
    while i < n:
        ch = text[i]
        if in_str:
            if ch == "\\" and i + 1 < n:
                i += 2
                continue
            if ch == '"':
                in_str = False
            i += 1
            continue
        if ch == ";":
            nl = text.find("\n", i)
            if nl == -1:
                break
            i = nl + 1
            at_line_start = True
            continue
        if ch == '"':
            in_str = True
            at_line_start = False
            i += 1
            continue
        if ch == "\n":
            at_line_start = True
            i += 1
            continue
        if at_line_start and ch in " \t\r":
            i += 1
            continue
        if at_line_start and ch == "[":
            depth = 1
            j = i + 1
            buf: list[str] = []
            h_str = False
            while j < n and depth > 0:
                c = text[j]
                if h_str:
                    buf.append(c)
                    if c == "\\" and j + 1 < n:
                        buf.append(text[j + 1])
                        j += 2
                        continue
                    if c == '"':
                        h_str = False
                    j += 1
                    continue
                if c == ";":
                    nl = text.find("\n", j)
                    if nl == -1:
                        j = n
                        break
                    buf.append(" ")
                    j = nl + 1
                    continue
                if c == '"':
                    h_str = True
                    buf.append(c)
                elif c == "[":
                    depth += 1
                    buf.append(c)
                elif c == "]":
                    depth -= 1
                    if depth > 0:
                        buf.append(c)
                else:
                    buf.append(c)
                j += 1
            if depth == 0:
                k = j
                while k < n and text[k] in " \t\r":
                    k += 1
                trailing_ok = (k == n or text[k] in ("\n", ";"))
                body = "".join(buf).strip()
                if trailing_ok and re.match(r"^node(?:\s|$)", body):
                    headers.append(body[4:].strip())
                i = j
                at_line_start = False
                continue
            break
        at_line_start = False
        i += 1
    return headers


def _parse_header_attrs(body: str) -> dict[str, str]:
    """Parse top-level key=value attributes inside a .tscn header body, skipping nested [...] or (...) values."""
    attrs: dict[str, str] = {}
    i, n = 0, len(body)
    while i < n:
        while i < n and body[i].isspace():
            i += 1
        if i >= n:
            break
        k0 = i
        while i < n and (body[i].isalnum() or body[i] == "_"):
            i += 1
        key = body[k0:i]
        while i < n and body[i].isspace():
            i += 1
        if not key or i >= n or body[i] != "=":
            i += 1
            continue
        i += 1
        while i < n and body[i].isspace():
            i += 1
        if i >= n:
            break
        if body[i] == '"':
            i += 1
            val_chars: list[str] = []
            while i < n:
                c = body[i]
                if c == "\\" and i + 1 < n:
                    val_chars.append(body[i + 1])
                    i += 2
                    continue
                if c == '"':
                    i += 1
                    break
                val_chars.append(c)
                i += 1
            attrs[key] = "".join(val_chars)
        elif body[i] == "[":
            depth = 1
            i += 1
            in_s = False
            while i < n and depth > 0:
                c = body[i]
                if in_s:
                    if c == "\\" and i + 1 < n:
                        i += 2
                        continue
                    if c == '"':
                        in_s = False
                elif c == '"':
                    in_s = True
                elif c == "[":
                    depth += 1
                elif c == "]":
                    depth -= 1
                i += 1
        else:
            v0 = i
            pdepth = 0
            in_s = False
            while i < n:
                c = body[i]
                if in_s:
                    if c == "\\" and i + 1 < n:
                        i += 2
                        continue
                    if c == '"':
                        in_s = False
                elif c == '"':
                    in_s = True
                elif c == "(":
                    pdepth += 1
                elif c == ")" and pdepth > 0:
                    pdepth -= 1
                elif c.isspace() and pdepth == 0:
                    break
                i += 1
            attrs[key] = body[v0:i]
    return attrs


def _is_windows_crash_code(code: int) -> bool:
    """True for known Windows abnormal termination exit codes (NTSTATUS exceptions, CRT abort)."""
    return code == 0x40000015 or (0x80000000 <= code <= 0xFFFFFFFF)


def cmd_tscn(a: argparse.Namespace) -> int:
    p = Path(a.scene)
    try:
        raw = p.read_bytes()
    except OSError as exc:
        raise SystemExit(f"godot_gate tscn: cannot read {p}: {exc}") from None
    text = raw.decode("utf-8", errors="replace")
    if not text.lstrip().startswith("[gd_scene"):
        raise SystemExit(f"godot_gate tscn: {p} is not a text scene (.tscn); save as text to read it back")
    paths = []
    for header in _tscn_node_headers(text):
        attrs = _parse_header_attrs(header)
        name, parent = attrs.get("name", ""), attrs.get("parent")
        paths.append("." if parent is None else (name if parent == "." else f"{parent}/{name}"))
    fails = []
    if a.expect_nodes is not None and len(paths) != a.expect_nodes:
        fails.append(f"{len(paths)} node(s) saved, expected {a.expect_nodes}")
    missing = [r for r in a.require if r not in paths]
    if missing:
        fails.append("missing node path(s): " + ", ".join(missing))
    if a.max_bytes is not None and len(raw) > a.max_bytes:
        fails.append(f"{len(raw)} bytes > {a.max_bytes}; an instanced GLB may be inlined (owner set inside it)")
    if a.expect_nodes is None and not a.require and a.max_bytes is None:
        raise SystemExit("godot_gate tscn: give --expect-nodes, --require or --max-bytes; a read-back with no expectation checks nothing")
    return emit({"mode": "tscn", "ok": not fails, "fails": fails, "nodes": len(paths), "paths": paths[:200],
                 "bytes": len(raw), "array_meshes": text.count('type="ArrayMesh"')})


def cmd_canary(a: argparse.Namespace) -> int:
    if not a.cmd:
        raise SystemExit("godot_gate canary: give the command after --")
    if a.expect_diag is not None and not a.expect_diag.strip():
        raise SystemExit("godot_gate canary: --expect-diag must be non-blank")
    if a.expect_exit is None and not a.expect_diag:
        raise SystemExit("godot_gate canary: give --expect-exit N or --expect-diag TEXT: a non-zero exit alone can be a usage error")
    code, out, complete = run_bounded(a.cmd, a.timeout)
    plain = ANSI.sub("", out)
    fails = []
    if code is None:
        fails.append(f"timeout after {a.timeout:g} s: the check neither passed nor failed")
    elif code == 0:
        fails.append("the check exits 0 on a planted fault: it checks nothing; fix its config before trusting a pass")
    elif code in HINTS:
        fails.append("the check refused to run, so the planted fault proved nothing: " + HINTS[code])
    elif code in CANARY_REFUSALS:
        fails.append(CANARY_REFUSALS[code])
    elif code < 0:
        fails.append(f"the check was killed by signal {-code}: it reported no verdict on the planted fault")
    elif _is_windows_crash_code(code):
        fails.append(f"the check terminated abnormally (0x{code & 0xFFFFFFFF:08X}): it reported no verdict on the planted fault")
    else:
        if a.expect_exit is not None and code != a.expect_exit:
            fails.append(f"exit {code}, expected {a.expect_exit}: the check may have failed for another reason")
        if a.expect_diag and a.expect_diag not in plain:
            fails.append(f"the output never names {a.expect_diag!r}: the planted fault was not reported")
    if not complete:
        fails.append("the log ended before the check closed its output; the verdict may be partial")
    return emit({"mode": "canary", "ok": not fails, "fails": fails, "exit": code,
                 "tail": plain.splitlines()[-5:]})


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    cmd: list[str] = []
    if "--" in argv:
        i = argv.index("--")
        argv, cmd = argv[:i], argv[i + 1:]
    ap = argparse.ArgumentParser(prog="godot_gate.py", description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="mode", required=True)
    r = sub.add_parser("run")
    r.add_argument("--timeout", type=float, required=True)
    r.add_argument("--marker", action="append", required=True)
    r.add_argument("--marker-substring", action="store_true")
    r.add_argument("--allow-error", action="append", default=[])
    r.add_argument("--log")
    r.add_argument("--leaks")
    r.add_argument("--write-leaks")
    t = sub.add_parser("tscn")
    t.add_argument("scene")
    t.add_argument("--expect-nodes", type=int)
    t.add_argument("--require", action="append", default=[])
    t.add_argument("--max-bytes", type=int)
    c = sub.add_parser("canary")
    c.add_argument("--timeout", type=float, default=300.0)
    c.add_argument("--expect-exit", type=int)
    c.add_argument("--expect-diag")
    try:
        a = ap.parse_args(argv)
    except SystemExit as exc:
        return 2 if exc.code else 0
    a.cmd = cmd
    timeout = getattr(a, "timeout", 1)
    if not math.isfinite(timeout) or timeout <= 0:
        print("godot_gate: --timeout must be above 0 and finite", file=sys.stderr)
        return 2
    try:
        return {"run": cmd_run, "tscn": cmd_tscn, "canary": cmd_canary}[a.mode](a)
    except SystemExit as exc:
        if isinstance(exc.code, str):
            print(exc.code, file=sys.stderr)
            return 2
        raise


if __name__ == "__main__":
    sys.exit(main())
