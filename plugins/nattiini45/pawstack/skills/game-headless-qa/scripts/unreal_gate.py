#!/usr/bin/env python3
"""Gate headless Unreal Engine runs, the engine pin and editors the agent did not start. Stdlib only.

  unreal_gate.py pin --engine ENGINE_ROOT --expect 5.9.0 [--changelist N] [--project Game.uproject]
  unreal_gate.py busy --project Game.uproject [--engine ENGINE_ROOT] [--mine PID]...
  unreal_gate.py run --timeout S [--marker TEXT]... [--result-file F] [--min-tests N]
                     [--read-log Saved/Logs/Game.log] [--allow-error RE]... [--log F] -- UnrealEditor ... | RunUAT ...

Exit 0 pass, 1 fail, 2 bad input. Each mode prints one JSON verdict.
pawstack's own code; the facts it checks are described in references/unreal.md.
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import math
import os
import re
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

LOG_ERROR = re.compile(r"\bLog\w+:\s+(?:Error|Fatal):|^\s*Fatal error|^\s*(?:ERROR|Error):\s", re.I)
TESTS_DONE = re.compile(r"Automation Test Queue Empty\s+(\d+)\s+tests? performed", re.I)
TESTS_FOUND = re.compile(r"Found\s+(\d+)\s+automation tests? based on", re.I)
TESTS_COMPLETE = re.compile(r"TEST COMPLETE\. EXIT CODE:\s*(-?\d+)", re.I)
LINE_PREFIX = re.compile(r"^\s*(?:\[[^\]]*\]\[\s*\d+\])?\s*(?:LogInit:\s+Display:\s+)?")
MIN_MARKER = 8
DRAIN_TIMEOUT = 5.0
CREATE_SUSPENDED = 0x00000004
WINDOWS = os.name == "nt"
TEST_FAILED = re.compile(r"Result=\{(?:Fail|Failed|Error)\}", re.I)
TEST_COMPLETED_PATH = re.compile(r"Test Completed\.\s*Result=\{([^}]*)\}.*?Path=\{([^}]+)\}", re.I)
EXECUTED_TEST_RESULTS = {"success", "passed", "pass", "fail", "failed", "error", "warning", "warnings"}
UAT_EXIT = re.compile(r"AutomationTool exiting with ExitCode=(-?\d+)", re.I)
MATERIAL_FAIL = re.compile(r"Failed to compile Material", re.I)
PYTHON_ERROR = re.compile(r"\bLogPython:\s+Error:", re.I)
CONFLICT = re.compile(r"ConflictingInstance|conflicting instance of UnrealBuildTool", re.I)
EDITOR = re.compile(r"UnrealEditor|UE4Editor", re.I)
BUILD = re.compile(r"UnrealBuildTool|AutomationTool|RunUAT", re.I)
WIN_DRIVE_ABS = re.compile(r"^[A-Za-z]:[\\/]")


class BadInput(Exception):
    pass


def emit(verdict: dict) -> int:
    print(json.dumps(verdict, indent=2, sort_keys=True))
    return 0 if verdict["ok"] else 1


def cmd_pin(a) -> dict:
    vf = Path(a.engine) / "Engine" / "Build" / "Build.version"
    try:
        v = json.loads(vf.read_text(encoding="utf-8-sig"))
        if not isinstance(v, dict):
            raise ValueError("root JSON value must be an object")
        got = f"{int(v['MajorVersion'])}.{int(v['MinorVersion'])}.{int(v['PatchVersion'])}"
        cl = int(v.get("Changelist", 0))
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise BadInput(f"cannot read the engine version from {vf}: {exc}") from None
    if not re.fullmatch(r"\d+\.\d+\.\d+", a.expect):
        raise BadInput("--expect takes MAJOR.MINOR.PATCH, for example 5.9.0")
    fails = []
    if got != a.expect:
        fails.append(f"engine is {got}, the pin is {a.expect}: never substitute another engine silently")
    if a.changelist is not None and cl != a.changelist:
        fails.append(f"changelist {cl}, the pin is {a.changelist}")
    assoc = None
    if a.project:
        try:
            proj_data = json.loads(Path(a.project).read_text(encoding="utf-8-sig"))
            if not isinstance(proj_data, dict):
                raise ValueError("root JSON value must be an object")
            assoc = proj_data.get("EngineAssociation")
        except (OSError, ValueError) as exc:
            raise BadInput(f"cannot read {a.project}: {exc}") from None
        minor = ".".join(a.expect.split(".")[:2])
        if isinstance(assoc, str) and re.fullmatch(r"\d+\.\d+", assoc) and assoc != minor:
            fails.append(f"{Path(a.project).name} asks for engine {assoc}, the pin is {a.expect}")
    return {"mode": "pin", "ok": not fails, "fails": fails, "engine": got, "changelist": cl,
            "branch": v.get("BranchName"), "engine_association": assoc}


def _proc_list_linux() -> list[tuple[int, str, list[str] | None, str | None]] | None:
    proc_root = Path("/proc")
    if not proc_root.is_dir():
        return None
    try:
        entries = list(proc_root.iterdir())
    except OSError:
        return None
    rows: list[tuple[int, str, list[str] | None, str | None]] = []
    for entry in entries:
        if not entry.name.isdigit():
            continue
        pid = int(entry.name)
        try:
            raw = (entry / "cmdline").read_bytes()
        except OSError:
            continue
        if not raw:
            continue
        argv = [part.decode("utf-8", errors="replace") for part in raw.rstrip(b"\x00").split(b"\x00")]
        if not argv:
            continue
        cwd: str | None = None
        with contextlib.suppress(OSError):
            cwd = os.readlink(entry / "cwd")
        rows.append((pid, " ".join(argv), argv, cwd))
    return rows


def processes() -> list[tuple[int, str, list[str] | None, str | None]]:
    if not WINDOWS:
        linux_rows = _proc_list_linux()
        if linux_rows is not None:
            return linux_rows
        cmd = ["ps", "-axww", "-o", "pid=,args="]
    else:
        cmd = ["powershell", "-NoProfile", "-Command",
               "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); "
               "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }"]
    try:
        raw = subprocess.run(cmd, capture_output=True, timeout=30, check=True).stdout
        out = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else raw
    except (OSError, subprocess.SubprocessError, UnicodeDecodeError) as exc:
        raise BadInput(f"cannot list processes with {cmd[0]}: {exc}") from None
    rows: list[tuple[int, str, list[str] | None, str | None]] = []
    for line in out.splitlines():
        pid, _, args = line.strip().partition(" ")
        if pid.isdigit():
            rows.append((int(pid), args.strip(), None, None))
    return rows


def gate_wrapper(args: str) -> bool:
    gate = args.lower().find("unreal_gate.py")
    hits = [m.start() for m in (EDITOR.search(args), BUILD.search(args)) if m]
    return gate >= 0 and all(gate < h for h in hits)


def _split_cmdline_tokens(args: str) -> list[str]:
    """Split a command line preserving quoted tokens and key=\"quoted value\" assignments."""
    tokens: list[str] = []
    buf: list[str] = []
    quote: str | None = None
    i, n = 0, len(args)
    while i < n:
        ch = args[i]
        if quote is not None:
            if ch == "\\" and quote == '"' and i + 1 < n and args[i + 1] == '"':
                buf.append('"')
                i += 2
                continue
            if ch == quote:
                quote = None
            else:
                buf.append(ch)
        else:
            if ch in ('"', "'"):
                quote = ch
            elif ch.isspace():
                if buf:
                    tokens.append("".join(buf))
                    buf = []
            else:
                buf.append(ch)
        i += 1
    if buf:
        tokens.append("".join(buf))
    return tokens


def _contains_path_with_boundaries(args: str, path_str: str) -> bool:
    if not path_str:
        return False
    hay = os.path.normcase(args)
    needle = os.path.normcase(path_str)
    start = 0
    while True:
        idx = hay.find(needle, start)
        if idx < 0:
            return False
        before_ok = (idx == 0 or hay[idx - 1] in ' \t="\'')
        end = idx + len(needle)
        after_ok = (end == len(hay) or hay[end] in ' \t"\'')
        if before_ok and after_ok:
            return True
        start = idx + 1


def opens_project(args: str, proj: Path, argv: list[str] | None = None, cwd: str | None = None) -> bool:
    """True when an argument names this .uproject, preserving spaces, quoted assignments and relative paths."""
    target = os.path.normcase(os.path.realpath(proj))
    raw_proj = str(proj)
    real_proj = os.path.realpath(proj)
    name = proj.name.lower()
    if argv is None:
        if _contains_path_with_boundaries(args, raw_proj) or _contains_path_with_boundaries(args, real_proj):
            return True
        tokens = _split_cmdline_tokens(args)
    else:
        tokens = argv
    for raw in tokens:
        if raw.startswith("-") and "=" in raw:
            candidates = [raw.split("=", 1)[1].strip("\"'")]
        else:
            candidates = [raw]
            if "=" in raw:
                candidates.append(raw.split("=", 1)[1].strip("\"'"))
        for tok in candidates:
            if not tok.lower().endswith(".uproject"):
                continue
            if os.path.isabs(tok) or WIN_DRIVE_ABS.match(tok):
                if WIN_DRIVE_ABS.match(tok) and not WINDOWS:
                    if tok.replace("\\", "/").lower() == raw_proj.replace("\\", "/").lower():
                        return True
                elif os.path.normcase(os.path.realpath(tok)) == target:
                    return True
            elif cwd is not None:
                joined = os.path.join(cwd, tok)
                if os.path.normcase(os.path.realpath(joined)) == target:
                    return True
                if os.path.exists(joined):
                    continue
                base = tok.replace("\\", "/").rsplit("/", 1)[-1].lower()
                if base == name:
                    return True
            else:
                base = tok.replace("\\", "/").rsplit("/", 1)[-1].lower()
                if base == name:
                    return True
    return False


def _path_is_within(candidate: str, root: str) -> bool:
    cand = os.path.normcase(os.path.realpath(candidate))
    base = os.path.normcase(os.path.realpath(root))
    if cand == base:
        return True
    prefix = base.rstrip("\\/") + os.sep
    return cand.startswith(prefix)


_BUILD_TOOL_NAME = re.compile(
    r"^(?:UnrealBuildTool|AutomationTool|RunUAT)(?:\.(?:exe|dll|sh|bat|cmd))?$",
    re.I,
)
_BUILD_TOOL_TAIL_EXACT = re.compile(
    r'^[\\/](?:[^"\'=\r\n]*?[\\/])?(?:UnrealBuildTool|AutomationTool|RunUAT)(?:\.(?:exe|dll|sh|bat|cmd))?$',
    re.I,
)


def _has_build_tool_token(prefix: str) -> bool:
    for raw in _split_cmdline_tokens(prefix):
        tok = raw.strip("\"'")
        if not tok or tok.startswith("-"):
            continue
        base = tok.replace("\\", "/").rsplit("/", 1)[-1]
        if _BUILD_TOOL_NAME.fullmatch(base):
            return True
    return False


_VALUELESS_SHORT_FLAG = re.compile(r"^-[aeilnuvx]+$")
_VALUELESS_LONG_FLAGS = frozenset({
    "--", "--norc", "--noprofile", "--login", "--posix", "--verbose", "--ignore-environment",
})


def _flag_takes_value(flag: str) -> bool:
    if not flag.startswith("-") or "=" in flag:
        return False
    if flag in _VALUELESS_LONG_FLAGS or _VALUELESS_SHORT_FLAG.fullmatch(flag):
        return False
    return True


def _preceded_by_flag(args: str, idx: int) -> bool:
    prefix = args[:idx]
    if prefix and prefix[-1] in '"\'':
        before_q = prefix[:-1]
        if before_q.endswith("="):
            return True
        prefix = before_q
    prefix = prefix.rstrip()
    if not prefix:
        return False
    prev = prefix.rsplit(None, 1)[-1]
    return _flag_takes_value(prev)


def _contains_engine_tool(args: str, root_str: str) -> bool:
    """True when root_str appears as the directory prefix of the invoked build tool path."""
    if not root_str:
        return False
    hay = os.path.normcase(args)
    needle = os.path.normcase(root_str.rstrip("\\/"))
    if not needle:
        return False
    start = 0
    while True:
        idx = hay.find(needle, start)
        if idx < 0:
            return False
        quoted = idx > 0 and hay[idx - 1] in '"\''
        before_ok = (idx == 0 or hay[idx - 1] in ' \t"\'') and not _preceded_by_flag(args, idx)
        end = idx + len(needle)
        if before_ok and end < len(hay) and hay[end] in "\\/" and not _has_build_tool_token(args[:idx]):
            tail = args[end:]
            if quoted:
                q = args[idx - 1]
                q_end = tail.find(q)
                seg = tail[:q_end] if q_end >= 0 else tail
            else:
                m = re.match(r'^[^\s"\']+', tail)
                seg = m.group(0) if m else ""
            if seg and _BUILD_TOOL_TAIL_EXACT.fullmatch(seg):
                return True
        start = idx + 1


def uses_engine(args: str, engine: Path, argv: list[str] | None = None, cwd: str | None = None) -> bool:
    """True when the invoked build-tool executable/script/DLL runs from this engine root."""
    raw_eng = str(engine)
    real_eng = os.path.realpath(engine)
    if argv is None:
        if _contains_engine_tool(args, raw_eng) or _contains_engine_tool(args, real_eng):
            return True
        tokens = _split_cmdline_tokens(args)
    else:
        tokens = argv
    prev_flag = False
    for raw in tokens:
        if not raw:
            prev_flag = False
            continue
        if raw.startswith("-"):
            prev_flag = _flag_takes_value(raw)
            continue
        if prev_flag:
            prev_flag = False
            continue
        tok = raw.strip("\"'")
        base = tok.replace("\\", "/").rsplit("/", 1)[-1]
        if not tok or tok.lower().endswith(".uproject") or not _BUILD_TOOL_NAME.fullmatch(base):
            continue
        if os.path.isabs(tok) or WIN_DRIVE_ABS.match(tok):
            if WIN_DRIVE_ABS.match(tok) and not WINDOWS:
                t_norm = tok.replace("\\", "/").lower()
                e_norm = raw_eng.replace("\\", "/").rstrip("/").lower()
                return t_norm == e_norm or t_norm.startswith(e_norm + "/")
            return _path_is_within(tok, real_eng)
        if cwd is not None:
            joined = os.path.join(cwd, tok)
            if _path_is_within(joined, real_eng):
                return True
            return not os.path.exists(joined)
        return True
    return False


def cmd_busy(a) -> dict:
    proj = Path(a.project)
    if proj.suffix.lower() != ".uproject":
        raise BadInput("--project takes the .uproject file")
    eng = Path(a.engine) if a.engine else None
    me = {os.getpid(), os.getppid(), *a.mine}
    editors, builds = [], []
    for pid, args, argv, cwd in processes():
        if pid in me or gate_wrapper(args):
            continue
        if EDITOR.search(args) and opens_project(args, proj, argv=argv, cwd=cwd):
            editors.append({"pid": pid, "args": args[:300]})
        elif eng is not None and BUILD.search(args) and uses_engine(args, eng, argv=argv, cwd=cwd):
            builds.append({"pid": pid, "args": args[:300]})
    fails = []
    if editors:
        fails.append(f"{len(editors)} editor or game process(es) you did not start are open on {proj.name}: "
                     "leave them and any Play In Editor session alone; ask before quitting, relaunching or loading a level")
    if builds:
        fails.append(f"{len(builds)} build tool process(es) already run from this engine: one UnrealBuildTool per engine install, wait for it")
    return {"mode": "busy", "ok": not fails, "fails": fails, "editors": editors, "builds": builds,
            "note": "processes started under another name (argv[0]) are not seen; say so when you rely on this"}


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
    reached EOF within the drain deadline; a descendant holding the pipe makes output incomplete.
    """
    kw = {"creationflags": CREATE_SUSPENDED} if WINDOWS else {"start_new_session": True}
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **kw)
    except OSError as exc:
        raise BadInput(f"cannot start {cmd[0]!r}: {exc}") from None
    job = None
    pump: threading.Thread | None = None
    try:
        job = _win_attach_job(proc)
        if WINDOWS:
            if job is None:
                _kill_tree(proc, job)
                raise BadInput(f"cannot attach job object to {cmd[0]!r}")
            try:
                _win_resume(proc)
            except (OSError, AttributeError, ValueError) as exc:
                _kill_tree(proc, job)
                raise BadInput(f"cannot resume {cmd[0]!r}: {exc}") from None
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
    except KeyboardInterrupt:
        _kill_tree(proc, job)
        with contextlib.suppress(subprocess.TimeoutExpired):
            proc.wait(timeout=DRAIN_TIMEOUT)
        if pump is not None and pump.is_alive():
            pump.join(DRAIN_TIMEOUT)
        raise
    finally:
        _win_close_job(job)
    return code, b"".join(list(chunks)).decode("utf-8", errors="replace"), complete


def _dir_is_case_insensitive(directory: Path) -> bool:
    """Return True when directory resides on a case-insensitive filesystem."""
    if WINDOWS:
        return True
    if not directory.is_dir():
        return False
    fd: int | None = None
    probe: str | None = None
    try:
        fd, probe = tempfile.mkstemp(prefix=".unreal_gate_case_Aa", dir=str(directory))
        os.close(fd)
        fd = None
        probe_path = Path(probe)
        swapped = probe_path.with_name(probe_path.name.swapcase())
        return swapped.exists() and os.path.samefile(probe_path, swapped)
    except OSError:
        return False
    finally:
        if fd is not None:
            with contextlib.suppress(OSError):
                os.close(fd)
        if probe is not None:
            with contextlib.suppress(OSError):
                os.unlink(probe)


def _resolve_parts(path: Path) -> tuple[Path, tuple[str, ...]]:
    """Split path into (nearest existing resolved ancestor, non-existing trailing parts)."""
    cur = path.resolve()
    tail: list[str] = []
    while not cur.exists() and cur.parent != cur:
        tail.append(cur.name)
        cur = cur.parent
    return cur.resolve(), tuple(reversed(tail))


def same_path(one: str, other: str) -> bool:
    first, second = Path(one), Path(other)
    with contextlib.suppress(OSError):
        if first.resolve() == second.resolve():
            return True
    with contextlib.suppress(OSError):
        if first.exists() and second.exists() and os.path.samefile(first, second):
            return True
    with contextlib.suppress(OSError):
        a_base, a_tail = _resolve_parts(first)
        b_base, b_tail = _resolve_parts(second)
        same_base = (a_base == b_base) or (a_base.exists() and b_base.exists() and os.path.samefile(a_base, b_base))
        if same_base and a_tail and len(a_tail) == len(b_tail):
            if [p.casefold() for p in a_tail] == [p.casefold() for p in b_tail]:
                if _dir_is_case_insensitive(a_base):
                    return True
    return False


def inspect_regular(path: Path) -> tuple[str, tuple[int, int, int, int] | None]:
    """Return ('missing', None), ('nonregular', None), or ('regular', (dev, ino, size, mtime_ns))."""
    try:
        st = path.stat()
    except FileNotFoundError:
        return "missing", None
    except OSError:
        return "missing", None
    if not stat.S_ISREG(st.st_mode):
        return "nonregular", None
    return "regular", (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns)


def write_log_atomic(path: str, content: str) -> None:
    target = Path(path)
    data = content.encode("utf-8")
    fd, tmp = tempfile.mkstemp(prefix=target.name + ".", dir=str(target.parent))
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp, target)
    except OSError:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise


def cmd_run(a) -> dict:
    if not a.cmd:
        raise BadInput("give the command after --")
    for flag, val in (("--log", a.log), ("--read-log", a.read_log), ("--result-file", a.result_file)):
        if val is not None and not val.strip():
            raise BadInput(f"{flag} path must be non-blank")
    if not a.marker and not a.result_file and a.min_tests is None:
        raise BadInput("give --marker, --result-file or --min-tests: a run with no positive sign checks nothing")
    if a.min_tests is not None and a.min_tests < 1:
        raise BadInput("--min-tests must be at least 1: a minimum of 0 or less checks nothing")
    short = [m for m in a.marker if len(m.strip()) < MIN_MARKER]
    if short:
        raise BadInput(f"marker {short[0]!r} is too short to be unique; an engine line can contain it. "
                       f"Log a string of {MIN_MARKER}+ characters only your script prints, such as SCRATCH_JOB_OK")
    if any(not p.strip() for p in a.allow_error):
        raise BadInput("bad --allow-error pattern: pattern must be non-blank")
    try:
        allow = [re.compile(p) for p in a.allow_error]
    except (re.error, RecursionError, OverflowError, ValueError) as exc:
        raise BadInput(f"bad --allow-error pattern: {exc}") from None
    for label, evidence in (("--read-log", a.read_log), ("--result-file", a.result_file)):
        if a.log and evidence and same_path(a.log, evidence):
            raise BadInput(f"--log {a.log} aliases {label} {evidence}: the captured stdout would overwrite the evidence; write the log elsewhere")
    if a.read_log and a.result_file and same_path(a.read_log, a.result_file):
        raise BadInput(f"--read-log {a.read_log} aliases --result-file {a.result_file}: the project log and result file must be distinct")
    log_path = Path(a.read_log) if a.read_log else None
    result_path = Path(a.result_file) if a.result_file else None
    log_before = None
    log_before_len = 0
    log_before_sha = None
    if log_path is not None:
        kind, st = inspect_regular(log_path)
        if kind == "nonregular":
            raise BadInput(f"--read-log {log_path} must be a regular file")
        if kind == "regular":
            try:
                old_bytes = log_path.read_bytes()
            except OSError as exc:
                raise BadInput(f"cannot read --read-log {log_path}: {exc}") from None
            log_before = st
            log_before_len = len(old_bytes)
            log_before_sha = hashlib.sha256(old_bytes).hexdigest()
    result_before = None
    if result_path is not None:
        kind, st = inspect_regular(result_path)
        if kind == "nonregular":
            raise BadInput(f"--result-file {result_path} must be a regular file")
        result_before = st
    started = time.time_ns()
    code, out, complete = run_bounded(a.cmd, a.timeout)
    if a.read_log and a.result_file and same_path(a.read_log, a.result_file):
        raise BadInput(f"--read-log {a.read_log} aliases --result-file {a.result_file}: the project log and result file must be distinct")
    log_after_kind, log_after = ("missing", None)
    log_raw: bytes | None = None
    log_read_err: OSError | None = None
    if log_path is not None:
        log_after_kind, log_after = inspect_regular(log_path)
        if log_after_kind == "regular" and log_after is not None:
            try:
                log_raw = log_path.read_bytes()
            except OSError as exc:
                log_read_err = exc
    res_after_kind, res_after = ("missing", None)
    if result_path is not None:
        res_after_kind, res_after = inspect_regular(result_path)
    if a.log:
        for label, evidence in (("--read-log", a.read_log), ("--result-file", a.result_file)):
            if evidence and same_path(a.log, evidence):
                raise BadInput(f"--log {a.log} aliases {label} {evidence}: the captured stdout would overwrite the evidence; write the log elsewhere")
        log_existed = Path(a.log).exists()
        try:
            write_log_atomic(a.log, out)
        except OSError as exc:
            raise BadInput(f"cannot write --log {a.log}: {exc}") from None
        for label, evidence in (("--read-log", a.read_log), ("--result-file", a.result_file)):
            if evidence and same_path(a.log, evidence):
                if not log_existed:
                    with contextlib.suppress(OSError):
                        Path(a.log).unlink()
                raise BadInput(f"--log {a.log} aliases {label} {evidence}: the captured stdout would overwrite the evidence; write the log elsewhere")
    fails = []
    if log_path is not None:
        if log_after_kind == "nonregular":
            fails.append(f"log {log_path} is not a regular file")
        elif log_after is None:
            fails.append(f"log {log_path} was not written by this run: read the project's own log after the run, not an old one")
        elif log_after[3] < started - 1_000_000_000:
            fails.append(f"log {log_path} was not written by this run: read the project's own log after the run, not an old one")
        elif log_before is not None and log_after == log_before:
            fails.append(f"log {log_path} was not written by this run: it is unchanged since before the launch")
        elif log_read_err is not None:
            fails.append(f"log {log_path} could not be read: {log_read_err}")
        elif log_raw is not None:
            raw = log_raw
            if (log_before is not None and log_before_sha is not None
                    and (log_after[0], log_after[1]) == (log_before[0], log_before[1])
                    and len(raw) >= log_before_len
                    and hashlib.sha256(raw[:log_before_len]).hexdigest() == log_before_sha):
                raw = raw[log_before_len:]
            out += "\n" + raw.decode("utf-8", errors="replace")
    lines = out.splitlines()
    errors, allowed, materials = [], [], []
    seen_materials: set[str] = set()
    seen_errors: set[str] = set()
    seen_allowed: set[str] = set()
    for ln in lines:
        key = LINE_PREFIX.sub("", ln).strip()
        is_allowed = any(r.search(ln) for r in allow)
        if MATERIAL_FAIL.search(ln):
            if is_allowed:
                if key not in seen_allowed:
                    seen_allowed.add(key)
                    allowed.append(key[:300])
            elif key not in seen_materials:
                seen_materials.add(key)
                materials.append(key[:300])
        elif LOG_ERROR.search(key):
            if is_allowed:
                if key not in seen_allowed:
                    seen_allowed.add(key)
                    allowed.append(key[:300])
            elif key not in seen_errors:
                seen_errors.add(key)
                errors.append(key[:300])
    uat = [int(m.group(1)) for m in UAT_EXIT.finditer(out)]
    uat_nonzero = sorted({v for v in uat if v != 0})
    if code is None:
        if complete:
            fails.insert(0, f"timeout: no exit within {a.timeout:g} s; process tree killed. Run `busy` to confirm no editor you started is left")
        else:
            fails.insert(0, f"timeout: no exit within {a.timeout:g} s; cleanup did not finish, a descendant may still hold the output open (partial output kept). "
                            "Run `busy` to confirm no editor you started is left")
    elif code != 0:
        if PYTHON_ERROR.search(out):
            fails.append(f"exit {code}: the Python script raised; read the LogPython traceback (the code differs by mode and build)")
        elif CONFLICT.search(out):
            fails.append(f"exit {code}: the log names a conflicting UnrealBuildTool on this engine; wait for it and retry "
                         "rather than chasing the SDK error AutomationTool may report")
        else:
            fails.append(f"exit {code}")
    if code is not None and not complete:
        fails.append("the run ended before the process closed its output; output is incomplete and errors may be missing")
    if uat_nonzero and code == 0:
        fails.append(f"AutomationTool reported {', '.join(f'ExitCode={v}' for v in uat_nonzero)} while the process exited 0")
    if materials:
        fails.append(f"{len(materials)} 'Failed to compile Material' line(s): the game draws the Default Material, and exit 0 hides it")
    if errors:
        fails.append(f"{len(errors)} error line(s) in the log")
    missing = [m for m in a.marker if m not in out]
    if missing:
        fails.append("marker not printed: " + ", ".join(repr(m) for m in missing))
    result = None
    if result_path is not None:
        if res_after_kind == "nonregular":
            fails.append(f"result file {result_path} is not a regular file")
        elif res_after is None or res_after[2] == 0:
            fails.append(f"result file {result_path} missing or empty: the script did not finish (print() does not reach a redirected commandlet log)")
        elif res_after[3] < started - 1_000_000_000:
            fails.append(f"result file {result_path} is older than this run: a stale result is not a read")
        elif result_before is not None and res_after == result_before:
            fails.append(f"result file {result_path} was not written by this run: a previous result is not a read")
        else:
            result = res_after[2]
    performed = [int(m.group(1)) for m in TESTS_DONE.finditer(out)]
    found = [int(m.group(1)) for m in TESTS_FOUND.finditer(out)]
    test_complete = [int(m.group(1)) for m in TESTS_COMPLETE.finditer(out)]
    completed_paths = {
        m.group(2)
        for ln in lines
        for m in [TEST_COMPLETED_PATH.search(ln)]
        if m and m.group(1).strip().lower() in EXECUTED_TEST_RESULTS
    }
    if performed:
        ran = performed[-1]
    elif test_complete:
        ran = len(completed_paths)
    else:
        ran = None
    bad_complete = sorted({v for v in test_complete if v != 0})
    if bad_complete:
        fails.append("the automation run logged TEST COMPLETE. EXIT CODE: " + ", ".join(str(v) for v in bad_complete))
    failed_tests = len({LINE_PREFIX.sub("", ln).strip() for ln in lines if TEST_FAILED.search(ln)})
    if a.min_tests is not None:
        if ran is None:
            fails.append(f"no completion evidence in the log (no 'tests performed' count and no TEST COMPLETE line): "
                         f"{a.min_tests} test(s) asked for checks nothing")
        elif ran < a.min_tests:
            fails.append(f"{ran} automation test(s) ran, expected at least {a.min_tests}: a filter that matches nothing passes empty")
    zero_already_reported = (a.min_tests is not None and ran == 0)
    if not zero_already_reported and (0 in performed or 0 in found or ran == 0):
        fails.append("0 automation test(s) ran: a filter that matches nothing passes empty")
    if failed_tests:
        fails.append(f"{failed_tests} automation test(s) failed")
    return {"mode": "run", "ok": not fails, "fails": fails, "exit": code, "uat_exit": uat[-1] if uat else None,
            "uat_nonzero": uat_nonzero, "output_complete": complete,
            "errors": errors[:20], "material_failures": materials[:20], "allowed": allowed[:20], "markers_missing": missing,
            "tests_performed": ran, "tests_discovered": found[-1] if found else None, "tests_failed": failed_tests,
            "result_file_bytes": result}


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    cmd: list[str] = []
    if "--" in argv:
        i = argv.index("--")
        argv, cmd = argv[:i], argv[i + 1:]
    ap = argparse.ArgumentParser(prog="unreal_gate.py", description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="mode", required=True)
    p = sub.add_parser("pin")
    p.add_argument("--engine", required=True)
    p.add_argument("--expect", required=True)
    p.add_argument("--changelist", type=int)
    p.add_argument("--project")
    b = sub.add_parser("busy")
    b.add_argument("--project", required=True)
    b.add_argument("--engine")
    b.add_argument("--mine", type=int, action="append", default=[])
    r = sub.add_parser("run")
    r.add_argument("--timeout", type=float, required=True)
    r.add_argument("--marker", action="append", default=[])
    r.add_argument("--result-file")
    r.add_argument("--min-tests", type=int)
    r.add_argument("--read-log", help="The project's own log (Saved/Logs/<Project>.log), read after the run; redirected stdout can be partial")
    r.add_argument("--allow-error", action="append", default=[])
    r.add_argument("--log")
    try:
        a = ap.parse_args(argv)
    except SystemExit as exc:
        return 2 if exc.code else 0
    a.cmd = cmd
    try:
        if a.mode == "run" and (not math.isfinite(a.timeout) or a.timeout <= 0):
            raise BadInput("--timeout must be above 0 and finite")
        return emit({"pin": cmd_pin, "busy": cmd_busy, "run": cmd_run}[a.mode](a))
    except BadInput as exc:
        print(f"unreal_gate: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
