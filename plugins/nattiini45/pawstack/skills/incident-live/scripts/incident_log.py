#!/usr/bin/env python3
"""incident_log.py - append-only timeline for one open incident (Python 3.10+, standard library only).

  open      --title T --severity SEV1|SEV2|SEV3 --evidence E --commander NAME --by NAME
  add       observation|action|decision --text T [--corrects SEQ] --by NAME
  severity  --level SEV1|SEV2|SEV3 --evidence E --by NAME
  mitigate  --what W --where P --kind temporary|permanent [--removal R] --by NAME
  recover   --signal S --healthy H --observed O --verdict met|not-met --by NAME
  comms     --channel C --state prepared|observed --text T [--result R] --by NAME
  close     --by NAME
  verify
  show
Every command takes --log FILE (one JSON object per line). Each entry carries a UTC time, its author,
its own sha256 and the previous entry's, so an edited, inserted or reordered entry fails `verify`, and
every write verifies first. The chain catches mistakes and casual edits, not someone who rewrites every
hash; a cut tail still reads as a valid prefix. Quote the head hash that `show` prints in the ops log or
the owner thread at each severity change and at close.

Rules it enforces: one `open` per file; severity changes append; a temporary mitigation names what
removes it; an `observed` send carries the connector's result; `close` needs a `met` recovery read
after the last action or mitigation (not one later corrected), and lists temporary mitigations as
follow-ups; nothing is written after close; text that looks like a secret is refused and not echoed.
Read and append hold an exclusive lock on `<log>.lock`, so two responders never lose an entry. A clock
that went backwards is refused before writing. `verify` and `show` need a non-empty log.
Exit status: 0 ok, 1 the chain is broken, 2 usage error or a rule refused the entry.
"""
# pawstack's own code. Timeline, mitigation and recovery rules adapted from oh-my-hermes (MIT); licence notice: NOTICE.md in this skill's folder.
from __future__ import annotations

import argparse
import contextlib
import datetime
import hashlib
import json
import os
import re
import stat
import sys
import time
from pathlib import Path

LEVELS = ("SEV1", "SEV2", "SEV3")
GENESIS = "0" * 64
CHANGES = ("action", "mitigation")
SECRET = re.compile(
    r"(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{16,}"
    r"|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----"
    r"|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(?i:(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S{6,}))")


class Refused(Exception):
    pass


class Broken(Exception):
    pass


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def digest(entry: dict) -> str:
    body = {k: v for k, v in entry.items() if k != "sha"}
    return hashlib.sha256(json.dumps(body, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()


@contextlib.contextmanager
def locked(log: Path):
    """Exclusive interprocess lock on <log>.lock, held across read, validation and append."""
    if not log.name:
        raise Refused(f"{log} is a filesystem root, not a log file")
    lock_path = log.with_name(log.name + ".lock")
    try:
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        handle = open(lock_path, "a+b")
        handle.seek(0, 2)
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
    except OSError as exc:
        raise Refused(f"cannot open the lock file {lock_path} ({exc})") from exc
    try:
        if os.name == "nt":
            import msvcrt
            deadline = time.monotonic() + 15
            while True:
                try:
                    handle.seek(0)
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    if time.monotonic() > deadline:
                        raise Refused(f"timed out waiting for the lock on {lock_path}") from None
                    time.sleep(0.05)
            try:
                yield
            finally:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    finally:
        handle.close()


def _no_duplicate_keys(pairs: list[tuple[str, object]]) -> dict:
    out: dict = {}
    for k, v in pairs:
        if k in out:
            raise ValueError(f"duplicate key {k!r}")
        out[k] = v
    return out


def read_chain(log: Path) -> tuple[list[dict], str]:
    try:
        st = log.stat()
    except FileNotFoundError:
        return [], GENESIS
    except OSError as exc:
        raise Refused(f"cannot stat {log}: {exc}") from exc
    if not stat.S_ISREG(st.st_mode):
        raise Refused(f"{log} is not a regular file")
    prev, entries = GENESIS, []
    try:
        with log.open("r", encoding="utf-8", newline="\n") as fh:
            lines = [line.rstrip("\n") for line in fh.readlines()]
    except UnicodeDecodeError as exc:
        raise Broken("the log is not valid UTF-8: a write was cut short or the file was corrupted") from exc
    for n, line in enumerate(lines, 1):
        try:
            entry = json.loads(line, object_pairs_hook=_no_duplicate_keys)
        except (json.JSONDecodeError, ValueError, RecursionError) as exc:
            raise Broken(f"line {n} is not JSON") from exc
        if not isinstance(entry, dict):
            raise Broken(f"line {n} was edited after it was written")
        try:
            expected = digest(entry)
        except UnicodeEncodeError as exc:
            raise Broken(f"line {n} contains invalid Unicode") from exc
        if entry.get("sha") != expected:
            raise Broken(f"line {n} was edited after it was written")
        if entry.get("prev") != prev or entry.get("seq") != n:
            raise Broken(f"line {n} does not follow line {n - 1}: an entry was inserted, removed or reordered")
        if entries and entry.get("ts", "") < entries[-1].get("ts", ""):
            raise Broken(f"line {n} is older than the entry before it")
        prev = entry["sha"]
        entries.append(entry)
    return entries, prev


def append(log: Path, entries: list[dict], prev: str, by: str, kind: str, **fields) -> dict:
    for value in [by, *(v for v in fields.values() if isinstance(v, str))]:
        if SECRET.search(value):
            raise Refused("text looks like a secret; name it without its value (see secret-handling)")
    if not by.strip():
        raise Refused("--by names who acted")
    stamp = now()
    if entries and stamp < entries[-1].get("ts", ""):
        raise Refused(f"the clock reads {stamp}, older than the log tail {entries[-1]['ts']} (clock skew); "
                      "fix the clock before appending")
    entry = {"seq": len(entries) + 1, "ts": stamp, "by": by, "kind": kind, **fields, "prev": prev}
    try:
        entry["sha"] = digest(entry)
    except UnicodeEncodeError as exc:
        raise Refused("entry contains invalid Unicode that cannot be encoded as UTF-8") from exc
    lead = ""
    if log.exists() and log.stat().st_size:
        with log.open("rb") as fh:
            fh.seek(-1, 2)
            if fh.read(1) != b"\n":
                lead = "\n"
    with log.open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(lead + json.dumps(entry, ensure_ascii=False, sort_keys=False) + "\n")
    return entry


def last_index(entries: list[dict], kinds: tuple[str, ...]) -> int:
    return max((i for i, e in enumerate(entries) if e["kind"] in kinds), default=-1)


def cmd_close(log: Path, entries: list[dict], prev: str, by: str) -> int:
    rec = last_index(entries, ("recovery",))
    if rec < 0:
        raise Refused("no recovery read on record: run `recover` against the named signal first")
    reading = entries[rec]
    if not all(str(reading.get(k, "")).strip() for k in ("signal", "healthy", "observed")):
        raise Refused(f"recovery read #{reading['seq']} has a blank signal, healthy value or observed value")
    if reading["verdict"] != "met":
        raise Refused("the last recovery read is not-met; the incident stays open")
    if last_index(entries, CHANGES) > rec:
        raise Refused("a change came after the last recovery read; read the signal again")
    corrected = [e["seq"] for e in entries[rec + 1:] if e.get("corrects") == reading["seq"]]
    if corrected:
        raise Refused(f"recovery read #{reading['seq']} was corrected at #{corrected[-1]}; record a new `recover` read")
    follow_ups = []
    for e in entries:
        if e["kind"] != "mitigation":
            continue
        mit_corrections = [c["seq"] for c in entries[e["seq"]:] if c.get("corrects") == e["seq"]]
        if mit_corrections:
            refs = ", ".join(f"#{seq}" for seq in mit_corrections)
            follow_ups.append(
                f"#{e['seq']} {e['what']} -> review required (corrected by {refs}; original {e['mitigation']} mitigation superseded)"
            )
        elif e["mitigation"] == "temporary":
            follow_ups.append(f"#{e['seq']} {e['what']} -> {e['removal']}")
    append(log, entries, prev, by, "close", recovery_seq=entries[rec]["seq"], follow_ups=follow_ups)
    print(f"closed after recovery #{entries[rec]['seq']}")
    for f in follow_ups:
        print(f"follow-up (mitigation): {f}")
    return 0


def cell(value) -> str:
    return str(value).replace("|", "\\|").replace("\r\n", " ").replace("\r", " ").replace("\n", " ")


def cmd_show(entries: list[dict], head: str) -> int:
    sev_entry = next((e for e in reversed(entries) if e["kind"] in ("open", "severity")), None)
    if sev_entry is None:
        level = "?"
    else:
        sev_corrections = [c["seq"] for c in entries[sev_entry["seq"]:] if c.get("corrects") == sev_entry["seq"]]
        if sev_corrections:
            refs = ", ".join(f"#{seq}" for seq in sev_corrections)
            level = f"{sev_entry['level']} (review required: corrected by {refs})"
        else:
            level = sev_entry["level"]
    state = "closed" if entries and entries[-1]["kind"] == "close" else "open"
    title = entries[0].get("title", "") if entries else ""
    print(f"# {cell(title)}\n\nState: {state}. Severity: {level}. Head: {head}\n")
    print("| # | Time (UTC) | By | Kind | Level | Entry |\n|---|---|---|---|---|---|")
    skip = {"seq", "ts", "by", "kind", "level", "prev", "sha", "title"}
    for e in entries:
        detail = "; ".join(f"{k}: {cell(v)}" for k, v in e.items() if k not in skip)
        print(f"| {e['seq']} | {e['ts']} | {cell(e['by'])} | {e['kind']} | {e.get('level', '')} | {detail} |")
    return 0


class _QuietParser(argparse.ArgumentParser):
    """Refuse malformed arguments with a fixed message so secret-looking input is never echoed."""

    def error(self, message: str) -> None:
        self.exit(2, "incident_log: invalid arguments; run with --help for usage\n")


def main(argv: list[str] | None = None) -> int:
    ap = _QuietParser(description="Append-only timeline for one open incident.")
    sub = ap.add_subparsers(dest="cmd", required=True, parser_class=_QuietParser)

    def p(name: str, by: bool = True) -> argparse.ArgumentParser:
        sp = sub.add_parser(name)
        sp.add_argument("--log", required=True)
        if by:
            sp.add_argument("--by", required=True)
        return sp

    o = p("open")
    for flag in ("--title", "--evidence", "--commander"):
        o.add_argument(flag, required=True)
    o.add_argument("--severity", required=True)
    ad = p("add")
    ad.add_argument("type", choices=("observation", "action", "decision"))
    ad.add_argument("--text", required=True)
    ad.add_argument("--corrects", type=int)
    sv = p("severity")
    sv.add_argument("--level", required=True)
    sv.add_argument("--evidence", required=True)
    mi = p("mitigate")
    mi.add_argument("--what", required=True)
    mi.add_argument("--where", required=True)
    mi.add_argument("--kind", required=True, choices=("temporary", "permanent"))
    mi.add_argument("--removal")
    rc = p("recover")
    for flag in ("--signal", "--healthy", "--observed"):
        rc.add_argument(flag, required=True)
    rc.add_argument("--verdict", required=True, choices=("met", "not-met"))
    cm = p("comms")
    cm.add_argument("--channel", required=True)
    cm.add_argument("--state", required=True, choices=("prepared", "observed"))
    cm.add_argument("--text", required=True)
    cm.add_argument("--result")
    p("close")
    p("verify", by=False)
    p("show", by=False)
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    for i, arg in enumerate(raw_argv):
        if SECRET.search(arg) or (i + 1 < len(raw_argv) and not raw_argv[i + 1].startswith("-")
                                  and SECRET.search(f"{arg} {raw_argv[i + 1]}")):
            print("incident_log: refused: text looks like a secret; name it without its value (see secret-handling)",
                  file=sys.stderr)
            return 2
    try:
        a = ap.parse_args(raw_argv)
    except SystemExit as exc:
        return 2 if exc.code else 0
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="backslashreplace")
    try:
        try:
            log = Path(a.log).resolve()
        except RuntimeError as exc:
            raise Refused(f"cannot resolve {a.log}: {exc}") from exc
        show_snapshot: tuple[list[dict], str] | None = None
        with locked(log):
            if a.cmd not in ("verify", "show"):
                try:
                    st = log.stat()
                except FileNotFoundError:
                    st = None
                if st is not None and st.st_nlink > 1:
                    raise Refused(f"{log} has {st.st_nlink} hard links; hard-linked logs cannot share a lock safely")
            entries, head = read_chain(log)
            if a.cmd == "verify":
                if not entries:
                    raise Refused(f"{log} holds no incident; nothing to verify")
                print(f"ok: {len(entries)} entries, head {head}")
                return 0
            if a.cmd == "show":
                if not entries:
                    raise Refused(f"{log} holds no incident; run `open` first")
                show_snapshot = (entries, head)
            else:
                if a.cmd == "open":
                    if entries or log.exists():
                        raise Refused(f"{log} already holds an incident; one incident per file")
                elif not entries:
                    raise Refused(f"{log} holds no incident; run `open` first")
                elif entries[-1]["kind"] == "close":
                    raise Refused("the incident is closed; follow-ups go through ops-change")
                level = a.severity if a.cmd == "open" else (a.level if a.cmd == "severity" else None)
                if level is not None and level not in LEVELS:
                    raise Refused(f"severity must be one of {', '.join(LEVELS)}")
                return dispatch(a, log, entries, head, level)
        if show_snapshot is not None:
            return cmd_show(*show_snapshot)
        return 0
    except Broken as exc:
        print(f"incident_log: chain broken: {exc}", file=sys.stderr)
        return 1
    except Refused as exc:
        print(f"incident_log: refused: {exc}", file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"incident_log: {exc}", file=sys.stderr)
        return 2


def dispatch(a, log: Path, entries: list[dict], head: str, level: str | None) -> int:
    if a.cmd == "open":
        for flag in ("title", "evidence", "commander"):
            if not str(getattr(a, flag)).strip():
                raise Refused(f"open needs a non-blank --{flag}")
        append(log, entries, head, a.by, "open", title=a.title, level=level, evidence=a.evidence, commander=a.commander)
    elif a.cmd == "add":
        if not str(a.text).strip():
            raise Refused("add needs a non-blank --text")
        if a.corrects is not None and not 1 <= a.corrects <= len(entries):
            raise Refused(f"--corrects {a.corrects} names no entry")
        extra = {"corrects": a.corrects} if a.corrects is not None else {}
        append(log, entries, head, a.by, a.type, text=a.text, **extra)
    elif a.cmd == "severity":
        if not str(a.evidence).strip():
            raise Refused("a severity change needs a non-blank --evidence: what was observed")
        append(log, entries, head, a.by, "severity", level=level, evidence=a.evidence)
    elif a.cmd == "mitigate":
        for flag in ("what", "where"):
            if not str(getattr(a, flag)).strip():
                raise Refused(f"mitigate needs a non-blank --{flag}")
        if a.kind == "temporary" and not (a.removal or "").strip():
            raise Refused("a temporary mitigation needs --removal: what takes it out again, and when")
        append(log, entries, head, a.by, "mitigation", what=a.what, where=a.where, mitigation=a.kind,
               removal=a.removal or "")
    elif a.cmd == "recover":
        for flag in ("signal", "healthy", "observed"):
            if not str(getattr(a, flag)).strip():
                raise Refused(f"a recovery read needs a non-blank --{flag}")
        append(log, entries, head, a.by, "recovery", signal=a.signal.strip(), healthy=a.healthy.strip(),
               observed=a.observed.strip(), verdict=a.verdict)
    elif a.cmd == "comms":
        for flag in ("channel", "text"):
            if not str(getattr(a, flag)).strip():
                raise Refused(f"comms needs a non-blank --{flag}")
        if a.state == "observed" and not (a.result or "").strip():
            raise Refused("an observed send needs --result: what the connector returned")
        append(log, entries, head, a.by, "comms", channel=a.channel, state=a.state, text=a.text, result=a.result or "")
    elif a.cmd == "close":
        return cmd_close(log, entries, head, a.by)
    print(f"appended #{len(entries) + 1} to {log}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
