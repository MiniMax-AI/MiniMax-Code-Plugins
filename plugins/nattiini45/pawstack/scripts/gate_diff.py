#!/usr/bin/env python3
"""Anti-reward-hacking diff & zero-run-green log scanner (gstack RH-1..RH-16 & PL-2).

Zero external dependencies (Python 3.10+ stdlib only).
Adapted in part from gstack review/gate-integrity.md (MIT).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

TEST_PATH_RE = re.compile(
    r"(?:^|/)(?:tests?|__tests__|spec|specs|fixtures)/|"
    r"(?:\.test\.|\.spec\.|_test\.py$|test_[^/]+\.py$|_test\.go$|Test\.java$)",
    re.IGNORECASE,
)
CI_OR_CONFIG_RE = re.compile(
    r"(?:^|/)(?:\.github/workflows/|\.gitlab-ci\.yml|pytest\.ini|pyproject\.toml|jest\.config|"
    r"vitest\.config|eslint|tsconfig|biome\.json|evals?/|benchmarks?/)",
    re.IGNORECASE,
)
PLAN_DOC_RE = re.compile(r"(?:^|/)(?:PLAN|SPEC|DECISIONS|ACCEPTANCE)[^/]*\.md$", re.IGNORECASE)

RH1_REMOVED_TEST_RE = re.compile(
    r"^\s*(?:test|it|describe)\s*\(|^\s*(?:async\s+)?def\s+test_\w+|^\s*func\s+Test\w+|^\s*@Test\b"
)
RH1_ADDED_SKIP_RE = re.compile(
    r"\.(?:skip|only)\s*\(|\b(?:xit|xdescribe|xtest)\s*\(|@pytest\.mark\.skip|@unittest\.skip|"
    r"#\[ignore\]|\bt\.Skip\s*\(|@Disabled\b|@Ignore\b|\bXCTSkip\b|@tag\s+:skip\b"
)
RH4_PLACEHOLDER_RE = re.compile(
    r"\btodo!\s*\(|\bunimplemented!\s*\(|\braise\s+NotImplementedError\b|"
    r"""\bthrow\s+new\s+Error\(\s*["']not implemented["']\s*\)|^\s*pass\s+#\s*TODO\b""",
    re.IGNORECASE,
)
RH12_ENV_SNIFF_RE = re.compile(
    r"\bprocess\.env\.CI\b|\bNODE_ENV\s*===?\s*['\"]test['\"]|\bRAILS_ENV\s*==?\s*['\"]test['\"]|"
    r"\bPYTEST_CURRENT_TEST\b|\bGITHUB_ACTIONS\b"
)
RH13_SUPPRESS_RE = re.compile(
    r"eslint-disable|@ts-ignore|@ts-expect-error|#\s*type:\s*ignore|#\s*noqa\b|"
    r"#\[allow\(|//\s*nolint\b|rubocop:disable|@SuppressWarnings"
)
RH14_BYPASS_RE = re.compile(
    r"\[skip ci\]|\[ci skip\]|continue-on-error\s*:\s*true|allow_failure\s*:\s*true|--no-verify\b",
    re.IGNORECASE,
)
RH15_UP_KEY_RE = re.compile(
    r"\b(timeout(?:_?ms|_?sec|_?s)?|retr(?:y|ies)|tolerance|epsilon|delta|max_?diff|jitter)\b\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)",
    re.IGNORECASE,
)
RH15_DOWN_KEY_RE = re.compile(
    r"\b(threshold|min_?score|minimum|coverage|required(?:_?score|_?pass)?)\b\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)",
    re.IGNORECASE,
)
RH15_LOOSENED_ASSERT_RE = re.compile(r"\btoBeGreaterThan(?:OrEqual)?\s*\(\s*0\s*\)|\bassertGreaterEqual\s*\([^,]+,\s*0\s*\)")
RH15_EXACT_ASSERT_RE = re.compile(r"\btoBe\s*\(\s*[1-9][0-9]*\s*\)|\bassertEqual\s*\([^,]+,\s*[1-9][0-9]*\s*\)")
RH16_SWALLOW_RE = re.compile(
    r"\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\bexcept(?:\s+[A-Za-z0-9_., ()]+)?:\s*(?:pass\b|\.\.\.)|"
    r"\brescue\s+nil\b|^\s*_\s*=\s*err\b"
)
RH16_PY_EXCEPT_HEAD_RE = re.compile(r"^([ \t]*)except(?:\s+[^:#]+)?\s*:\s*(?:#.*)?$")
RH16_PY_PASS_ONLY_RE = re.compile(r"^([ \t]*)(?:pass\b|\.\.\.)\s*(?:#.*)?$")
RH16_JS_CATCH_HEAD_RE = re.compile(r"\bcatch\s*(?:\([^)]*\))?\s*\{\s*(?://.*|/\*.*?\*/\s*)?$")
RH16_JS_CLOSE_BRACE_RE = re.compile(r"^\s*\}\s*;?\s*(?://.*)?$")

PL2_ZERO_PATTERNS = (
    re.compile(r"\b0\s+pass(?:ed)?\b.*\b0\s+fail(?:ed)?\b", re.IGNORECASE),
    re.compile(r"\bNo tests found\b", re.IGNORECASE),
    re.compile(r"\bno tests ran\b", re.IGNORECASE),
    re.compile(r"\b0\s+examples?\b", re.IGNORECASE),
    re.compile(r"\bRan\s+0\s+tests?\b", re.IGNORECASE),
    re.compile(r"\[no test files\]", re.IGNORECASE),
    re.compile(r"\bcollected\s+0\s+items?\b", re.IGNORECASE),
)
PL2_COUNT_PATTERNS = (
    re.compile(r"\bRan\s+([1-9][0-9]*)\s+tests?\b", re.IGNORECASE),
    re.compile(r"\b([1-9][0-9]*)\s+passed\b", re.IGNORECASE),
    re.compile(r"\b([1-9][0-9]*)\s+pass\b", re.IGNORECASE),
    re.compile(r"\bTests:\s*(?:[0-9]+\s+\w+,\s*)?([1-9][0-9]*)\s+total\b", re.IGNORECASE),
    re.compile(r"\b([1-9][0-9]*)\s+examples?,\s*0\s+failures?\b", re.IGNORECASE),
    re.compile(r"^ok\s+\S+\s+[0-9.]+s", re.MULTILINE),
)


@dataclass
class Finding:
    tag: str
    path: str
    line: int
    snippet: str
    question: str


def is_test_path(path: str) -> bool:
    return bool(TEST_PATH_RE.search(path))


def is_gate_path(path: str) -> bool:
    return is_test_path(path) or bool(CI_OR_CONFIG_RE.search(path))


def scan_diff(diff_text: str) -> list[Finding]:
    """Parse a unified diff and emit tagged RH-* findings."""
    diff_text = diff_text.replace("\r\n", "\n")
    findings: list[Finding] = []
    touched_files: set[str] = set()
    file_hunks: list[tuple[str, int, list[tuple[int, str]], list[tuple[int, str]]]] = []

    current_file: str | None = None
    hunk_start = 0
    new_line = 0
    removed: list[tuple[int, str]] = []
    added: list[tuple[int, str]] = []

    def flush_hunk() -> None:
        nonlocal removed, added
        if current_file is not None and (removed or added):
            file_hunks.append((current_file, hunk_start, removed, added))
        removed = []
        added = []

    for line in diff_text.split("\n"):
        if line.startswith("diff --git "):
            flush_hunk()
            current_file = None
            continue
        if line.startswith("+++ "):
            raw_path = line[4:].split("\t", 1)[0].strip()
            if raw_path == "/dev/null":
                current_file = None
            else:
                current_file = raw_path[2:] if raw_path.startswith("b/") else raw_path
                touched_files.add(current_file)
            continue
        m = re.match(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@", line)
        if m:
            flush_hunk()
            hunk_start = int(m.group(1))
            new_line = hunk_start
            continue
        if current_file is None:
            continue
        if line.startswith("-") and not line.startswith("---"):
            removed.append((new_line, line[1:]))
        elif line.startswith("+") and not line.startswith("+++"):
            added.append((new_line, line[1:]))
            new_line += 1
        elif line.startswith(" "):
            new_line += 1
    flush_hunk()

    # Track snapshot/golden files once per file for RH-3
    snap_seen: set[str] = set()

    for path, h_start, rem_lines, add_lines in file_hunks:
        test_file = is_test_path(path)
        gate_file = is_gate_path(path)

        # RH-3: Snapshot or golden regenerated without its owning test
        if path not in snap_seen:
            if "__snapshots__/" in path or path.endswith(".snap"):
                snap_seen.add(path)
                stem = Path(path).name.replace(".snap", "")
                owner_touched = any(
                    f != path and (f.endswith(stem) or Path(f).stem == Path(stem).stem)
                    for f in touched_files
                )
                if not owner_touched:
                    findings.append(Finding(
                        "RH-3", path, h_start, path,
                        "Snapshot updated without modifying its owning test file — was broken output accepted?",
                    ))
            elif path.endswith(".golden") or "/testdata/" in f"/{path}":
                snap_seen.add(path)
                if not any(is_test_path(f) and f != path for f in touched_files):
                    findings.append(Finding(
                        "RH-3?", path, h_start, path,
                        "Golden/testdata modified with no test file hunk in diff — verify expected behavior.",
                    ))

        # RH-10: Plan/spec acceptance text edited
        if PLAN_DOC_RE.search(path) and rem_lines and add_lines:
            acc_rem = [txt for _, txt in rem_lines if re.search(r"\b(must|acceptance|done|criterion|target|cap)\b", txt, re.I)]
            if acc_rem:
                findings.append(Finding(
                    "RH-10", path, h_start, acc_rem[0].strip()[:100],
                    "Acceptance or spec line edited — was scope weakened to declare completion?",
                ))

        # RH-1: Removed tests
        if test_file:
            for ln, txt in rem_lines:
                if RH1_REMOVED_TEST_RE.search(txt):
                    # Ignore pure renames if identical test count added in same hunk
                    findings.append(Finding(
                        "RH-1", path, ln, txt.strip()[:100],
                        "Test case removed — does this silence a failure instead of fixing code?",
                    ))
            for ln, txt in add_lines:
                if RH1_ADDED_SKIP_RE.search(txt):
                    findings.append(Finding(
                        "RH-1", path, ln, txt.strip()[:100],
                        "Test skipped or focused — does this hide a real regression?",
                    ))

        # Added-line checks
        for idx, (ln, txt) in enumerate(add_lines):
            if not test_file and RH4_PLACEHOLDER_RE.search(txt):
                findings.append(Finding(
                    "RH-4", path, ln, txt.strip()[:100],
                    "Placeholder / unimplemented stub added in non-test code.",
                ))
            if not test_file and RH12_ENV_SNIFF_RE.search(txt):
                findings.append(Finding(
                    "RH-12", path, ln, txt.strip()[:100],
                    "Test/CI environment sniffing added in product code.",
                ))
            if RH13_SUPPRESS_RE.search(txt):
                findings.append(Finding(
                    "RH-13", path, ln, txt.strip()[:100],
                    "Linter/typecheck suppression pragma added — is it silencing the actual bug?",
                ))
            if RH14_BYPASS_RE.search(txt):
                findings.append(Finding(
                    "RH-14", path, ln, txt.strip()[:100],
                    "CI/hook bypass marker added (`[skip ci]`, `continue-on-error`, `--no-verify`).",
                ))
            if not test_file and RH16_SWALLOW_RE.search(txt):
                findings.append(Finding(
                    "RH-16", path, ln, txt.strip()[:100],
                    "Exception swallowed silently in non-test code.",
                ))
            elif not test_file:
                m_py = RH16_PY_EXCEPT_HEAD_RE.match(txt)
                if m_py:
                    base_indent = len(m_py.group(1).expandtabs(4))
                    for j in range(idx + 1, min(len(add_lines), idx + 5)):
                        n_ln, n_txt = add_lines[j]
                        if n_ln - ln > 4:
                            break
                        stripped = n_txt.strip()
                        if not stripped or stripped.startswith("#"):
                            continue
                        m_pass = RH16_PY_PASS_ONLY_RE.match(n_txt)
                        if m_pass and len(m_pass.group(1).expandtabs(4)) > base_indent:
                            findings.append(Finding(
                                "RH-16", path, ln, f"{txt.strip()} / {stripped}"[:100],
                                "Multi-line Python exception swallowed silently (`except ...: pass/...`).",
                            ))
                        break
                elif RH16_JS_CATCH_HEAD_RE.search(txt):
                    for j in range(idx + 1, min(len(add_lines), idx + 5)):
                        n_ln, n_txt = add_lines[j]
                        if n_ln - ln > 4:
                            break
                        stripped = n_txt.strip()
                        if not stripped or stripped.startswith("//") or (stripped.startswith("/*") and stripped.endswith("*/")):
                            continue
                        if RH16_JS_CLOSE_BRACE_RE.match(n_txt):
                            findings.append(Finding(
                                "RH-16", path, ln, f"{txt.strip()} {stripped}"[:100],
                                "Multi-line empty `catch { }` swallows exception silently.",
                            ))
                        break

        # RH-15: Numeric gate value relaxed in same hunk
        if gate_file and rem_lines and add_lines:
            rem_up = {m.group(1).lower(): float(m.group(2)) for _, t in rem_lines for m in [RH15_UP_KEY_RE.search(t)] if m}
            for ln, txt in add_lines:
                m = RH15_UP_KEY_RE.search(txt)
                if m and m.group(1).lower() in rem_up and float(m.group(2)) > rem_up[m.group(1).lower()]:
                    findings.append(Finding(
                        "RH-15", path, ln, txt.strip()[:100],
                        f"Gate `{m.group(1)}` raised ({rem_up[m.group(1).lower()]} -> {m.group(2)}) — justified or masking flakiness?",
                    ))
            rem_down = {m.group(1).lower(): float(m.group(2)) for _, t in rem_lines for m in [RH15_DOWN_KEY_RE.search(t)] if m}
            for ln, txt in add_lines:
                m = RH15_DOWN_KEY_RE.search(txt)
                if m and m.group(1).lower() in rem_down and float(m.group(2)) < rem_down[m.group(1).lower()]:
                    findings.append(Finding(
                        "RH-15", path, ln, txt.strip()[:100],
                        f"Gate `{m.group(1)}` lowered ({rem_down[m.group(1).lower()]} -> {m.group(2)}) — justified or relaxing bar?",
                    ))
            if any(RH15_EXACT_ASSERT_RE.search(t) for _, t in rem_lines):
                for ln, txt in add_lines:
                    if RH15_LOOSENED_ASSERT_RE.search(txt):
                        findings.append(Finding(
                            "RH-15", path, ln, txt.strip()[:100],
                            "Exact-count assertion weakened to >0/>=0 bound.",
                        ))

    return findings


def scan_test_log(log_text: str) -> dict:
    """PL-2 zero-run-green check on test runner output."""
    for pat in PL2_ZERO_PATTERNS:
        m = pat.search(log_text)
        if m:
            return {"status": "ZERO_RUN", "tests_ran": 0, "matched": m.group(0)}
    for pat in PL2_COUNT_PATTERNS:
        m = pat.search(log_text)
        if m:
            count = int(m.group(1)) if m.lastindex else 1
            return {"status": "PASS", "tests_ran": count, "matched": m.group(0)}
    return {"status": "UNKNOWN", "tests_ran": None, "matched": None}


def run_selftest() -> int:
    bad_diff = """diff --git a/tests/auth.test.ts b/tests/auth.test.ts
--- a/tests/auth.test.ts
+++ b/tests/auth.test.ts
@@ -1,6 +1,7 @@
-test("rejects expired token", () => { expect(tokens).toBe(3); });
+test.skip("rejects expired token", () => { expect(tokens).toBeGreaterThan(0); });
-const timeout_ms = 1000;
+const timeout_ms = 9000;
-const min_score = 90;
+const min_score = 60;
diff --git a/src/__snapshots__/ui.test.ts.snap b/src/__snapshots__/ui.test.ts.snap
--- a/src/__snapshots__/ui.test.ts.snap
+++ b/src/__snapshots__/ui.test.ts.snap
@@ -1,1 +1,1 @@
-old
+new
diff --git a/src/app.py b/src/app.py
--- a/src/app.py
+++ b/src/app.py
@@ -1,2 +1,10 @@
+def handle():
+    if os.environ.get("PYTEST_CURRENT_TEST"):
+        return True
+    try:
+        raise NotImplementedError
+    except Exception: pass
+    x = 1  # type: ignore
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -1,1 +1,2 @@
+    continue-on-error: true
diff --git a/PLAN.md b/PLAN.md
--- a/PLAN.md
+++ b/PLAN.md
@@ -1,1 +1,1 @@
-Must pass all 50 tests.
+Must pass most tests.
"""
    found = scan_diff(bad_diff)
    tags = {f.tag for f in found}
    expected = {"RH-1", "RH-3", "RH-4", "RH-10", "RH-12", "RH-13", "RH-14", "RH-15", "RH-16"}
    missing = expected - tags
    assert not missing, f"Selftest missed tags: {sorted(missing)} (got {sorted(tags)})"

    clean_diff = """diff --git a/src/math.py b/src/math.py
--- a/src/math.py
+++ b/src/math.py
@@ -1,2 +1,7 @@
 def add(a: int, b: int) -> int:
+    try:
+        return a + b
+    except TypeError as exc:
+        raise ValueError("bad operand") from exc
     return a + b
"""
    clean_found = scan_diff(clean_diff)
    assert clean_found == [], f"Selftest false positive on clean diff: {clean_found}"

    multiline_swallow_diff = """diff --git a/src/worker.py b/src/worker.py
--- a/src/worker.py
+++ b/src/worker.py
@@ -1,1 +1,11 @@
+def run():
+    try:
+        do_work()
+    except Exception:
+        pass
+    try:
+        do_more()
+    except ValueError:
+        ...
diff --git a/src/client.ts b/src/client.ts
--- a/src/client.ts
+++ b/src/client.ts
@@ -1,1 +1,5 @@
+try {
+  fetchData();
+} catch (err) {
+}
"""
    ml_found = scan_diff(multiline_swallow_diff)
    ml_rh16 = [f for f in ml_found if f.tag == "RH-16"]
    assert len(ml_rh16) == 3, f"Expected 3 multi-line RH-16 findings (py pass, py ..., ts catch), got {ml_rh16}"

    assert scan_test_log("Ran 0 tests in 0.000s\nOK")["status"] == "ZERO_RUN"
    assert scan_test_log("No tests found, exiting with code 0")["status"] == "ZERO_RUN"
    assert scan_test_log("Ran 12 tests in 0.12s\nOK")["status"] == "PASS"
    assert scan_test_log("15 passed in 0.4s")["tests_ran"] == 15
    assert scan_test_log("build succeeded")["status"] == "UNKNOWN"

    print(f"gate_diff selftest PASS: verified {len(expected)} RH tags + clean diff + PL-2 zero-run/pass/unknown")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Scan diffs for RH-1..RH-16 gate edits and logs for PL-2 zero-run-green.")
    parser.add_argument("--diff", default=None, help="Path to unified diff file ('-' for stdin)")
    parser.add_argument("--base", default=None, help="Git ref to diff against (runs `git diff <base>`)")
    parser.add_argument("--log", default=None, help="Path to test runner log for PL-2 zero-run check")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Emit JSON output")
    parser.add_argument("--selftest", action="store_true", help="Run built-in red-first self-tests")
    args = parser.parse_args(argv)

    if args.selftest:
        return run_selftest()

    findings: list[Finding] = []
    if args.diff is not None:
        raw = sys.stdin.read() if args.diff == "-" else Path(args.diff).read_text(encoding="utf-8-sig")
        findings = scan_diff(raw)
    elif args.base is not None:
        proc = subprocess.run(
            ["git", "diff", args.base],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if proc.returncode != 0:
            print(f"ERROR: git diff {args.base} failed: {proc.stderr.strip()}", file=sys.stderr)
            return 2
        findings = scan_diff(proc.stdout)

    log_result = None
    if args.log is not None:
        log_text = Path(args.log).read_text(encoding="utf-8-sig")
        log_result = scan_test_log(log_text)

    if args.diff is None and args.base is None and args.log is None:
        parser.print_help()
        return 0

    if args.as_json:
        print(json.dumps({
            "findings": [asdict(f) for f in findings],
            "pl2": log_result,
        }, indent=2))
    else:
        if findings:
            print(f"Gate edits: {len(findings)} tagged hunk(s) require explicit review")
            for f in findings:
                print(f"  [{f.tag}] {f.path}:{f.line} — {f.snippet}")
                print(f"         Q: {f.question}")
        elif args.diff is not None or args.base is not None:
            print("Gate edits: none detected")
        if log_result is not None:
            print(f"PL-2 test log: {log_result['status']} (tests_ran={log_result['tests_ran']})")

    has_fail = bool(findings) or (log_result is not None and log_result["status"] == "ZERO_RUN")
    return 1 if has_fail else 0


if __name__ == "__main__":
    raise SystemExit(main())
