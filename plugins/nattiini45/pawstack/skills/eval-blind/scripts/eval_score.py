#!/usr/bin/env python3
# Adapted from sorrycc-skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/eval-skill/scripts/score.py. Modified by pawstack: explicit UTF-8 on every read, write and stdout; exit 2 when the eval dir, rubric.md (or its criteria), the task file (or its tasks), judges.txt or a control arm is missing; judges.txt must name at least two model families and has no default; judge file names allow any model id and judge ids that would collide are refused; k is read from PLAN.md, so a missing planned trial counts as failed even when it is the last one; an empty reply is a failed trial; arms come from variants/, so an arm with no outputs is reported as failed trials; files outside the plan, outputs for unknown arms and a non-integer --seed exit 2; no win while any planned judgment in any arm is missing; the noise floor is unknown while an aa trial never ran and no win while a control trial never ran; unknown arguments, a flag given where a value belongs and a --set that is not a plain name exit 2; token counts must be ASCII digits; arm names with dots or other separators exit 2 and cells are matched to arms exactly; rubric keys may contain '-', any line declaring (wN) or (gate) that is not '- key (...)', a repeated key or a key named note exits 2, and ratings are kept apart from the computed score and gate result; judge ids may not start or end with '_' and a judge file must name exactly one judge and a planned cell; trial indices have no leading zeros; each judge's mean counts a failed trial as 0 and ignores stale judgments for it; a judge reply must be one JSON object (one fence around it allowed), not a fragment found inside a broken one; criterion lines need '- key (marker): description' with one marker; variants/aa.md must be a byte copy of control.md; eval dirs with glob characters are read literally and dot-prefixed files are listed too; stdout escapes characters UTF-8 cannot encode and --notes prints each note as one JSON string; a folder named like an input file exits 2; judge and criterion columns stay distinct and disagreements are found per trial and name full judge ids; a loss with missing judgments in its arm or control is incomplete; --seed must be an integer and only goes with --pairs; a repeated option or --notes with --pairs exits 2; disagreements count only trials with two or more judgments; tokens show n/a unless every reply of the arm has an integer .tok; judge disagreement keeps each mean with its judge; a judge score outside 1-5 or a gate other than pass/fail counts as a missing judgment and a reply is decoded whole as one JSON object, with NaN and Infinity refused; the noise floor is the larger end of the aa arm's 95% CI, not its mean; no win while a planned judgment is missing; the t value stays at the df 30 entry past 30 degrees of freedom; --pairs uses a seed so the sheet can be rebuilt; a judge reply that repeats a field is malformed; a CI above zero with no floor is never a tie; .tok sidecars are checked before reading; (code) criteria come from out/<set>/code/<cell>.json and gate the trial, and pass^k; a cell awaiting its code result is left out of every score and the noise floor; token counts past 12 digits show n/a; a failed code check scores 0 before any judge replies; the floor waits for every aa and control trial, judgment and code result; nesting too deep to parse is malformed; arm names may not start with '-'; every table column is space-separated; a non-empty placebo exits 2; t critical values round upward; pairs.md and pairs-key go under out/<set>/; a reply or variant that is not UTF-8 exits 2 asking for regeneration or UTF-8; an omitted --seed shuffles afresh while an explicit --seed mixes the set name so dev and held-out pair orders differ; frontmatter delimiter lines must start at column zero; --pairs marks a blank reply as (no output) by cell presence; a --seed too large for Python's integer conversion exits 2. Licence notice: NOTICE.md in this skill's folder.
"""eval_score.py - score a blinded eval of a rule or skill change.

  python3 scripts/eval_score.py <eval-dir> [--set heldout] [--notes ARM | --pairs CONTROL ARM [--seed N]]

The eval dir follows references/runner-spec.md. Default: one row per arm with each judge's
0-100 score, the judge gap, the paired difference from control over tasks with a 95% CI, a
verdict, pass^k on the gate criteria, words and output tokens, and per-criterion means. Then
judge disagreements, length bias and missing cells. A trial with no output scores 0 and fails
its gates (intention-to-treat); a missing or malformed judgment is skipped and listed so a
rerun can fill it. A win needs a CI above zero, a gain above the noise floor (the larger end of the
A/A arm's own 95% CI) and every planned judgment and code result present; a CI above zero
with no floor is "incomplete" (aa or control gaps) or "no floor", never a tie. (code)
criteria come from out/<set>/code/<cell>.json, and a failed one fails the trial; a cell
awaiting its result is left out of every score and the noise floor until it lands.
--notes prints every judge note for an arm. --pairs writes out/<set>/pairs.md (blind A/B per task, rep 1)
and out/<set>/pairs-key.txt for the owner's read; without --seed each export shuffles afresh, and
an explicit --seed mixes the set name so dev and held-out order differ while repeating within a set.

Exit 0 after a report, 2 on bad arguments or a missing or empty input. Stdlib only.
"""
from __future__ import annotations

import json
import os
import random
import re
import statistics as st
import sys

# 95% two-sided t critical values, each rounded UP past the true value so a borderline gap never counts as a win.
T95 = {1: 12.706205, 2: 4.302653, 3: 3.182447, 4: 2.776446, 5: 2.570582, 6: 2.446912, 7: 2.364625, 8: 2.306005,
       9: 2.262158, 10: 2.228139, 15: 2.131450, 20: 2.085964, 30: 2.042273}


def fail(msg: str) -> None:
    print(f"eval_score: {msg}", file=sys.stderr)
    sys.exit(2)


def text(path: str) -> str:
    with open(path, encoding="utf-8") as f:
        return f.read()


def unique(pairs):
    """A JSON object naming a field twice contradicts itself: refused, like any other malformed reply."""
    keys = [k for k, _ in pairs]
    if len(set(keys)) < len(keys):
        raise ValueError("repeated field")
    return dict(pairs)


def reply_object(raw: str):
    """A judge reply is one JSON object and nothing else (a single ``` fence around it is fine); anything else is None."""
    body = raw.strip()
    fence = re.fullmatch(r"```(?:json)?\s*\n(.*)\n```", body, re.S)
    try:
        obj = json.loads(fence[1] if fence else body, parse_constant=lambda c: (_ for _ in ()).throw(ValueError(c)), object_pairs_hook=unique)
    except (ValueError, RecursionError):  # RecursionError: nesting past the parser's depth
        return None
    return obj if isinstance(obj, dict) else None


def listing(folder: str, ext: str) -> list[str]:
    """Every file in folder whose name ends in ext, dot-files included (glob skips them); a folder by that name exits 2."""
    found = sorted(os.path.join(folder, n) for n in os.listdir(folder) if n.endswith(ext)) if os.path.isdir(folder) else []
    for p in found:
        if not os.path.isfile(p):
            fail(f"not a file: {p}")
    return found


def mean(xs):
    return st.mean(xs) if xs else float("nan")


def main(argv: list[str]) -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    if not argv or argv[0].startswith("--"):
        fail("usage: eval_score.py <eval-dir> [--set heldout] [--notes ARM] [--pairs CONTROL ARM [--seed N]]")

    known, i = {"--set": 1, "--notes": 1, "--pairs": 2, "--seed": 1}, 1
    while i < len(argv):
        if argv[i] not in known:
            fail(f"unknown argument {argv[i]!r}; usage: eval_score.py <eval-dir> [--set heldout] [--notes ARM] [--pairs CONTROL ARM [--seed N]]")
        if argv.count(argv[i]) > 1:
            fail(f"{argv[i]} given more than once")
        vals = argv[i + 1:i + 1 + known[argv[i]]]
        if len(vals) < known[argv[i]] or any(v.startswith("--") for v in vals):
            fail(f"{argv[i]} needs {known[argv[i]]} value(s)")
        i += 1 + known[argv[i]]
    if "--notes" in argv and "--pairs" in argv:
        fail("--notes and --pairs are separate runs; give one")
    seed_n = None
    if "--seed" in argv:
        if "--pairs" not in argv:
            fail("--seed only goes with --pairs")
        raw_seed = argv[argv.index("--seed") + 1]
        if not re.fullmatch(r"-?\d+", raw_seed):
            fail("--seed needs an integer")
        try:
            seed_n = int(raw_seed)
        except ValueError:
            fail("--seed is too large")

    def arg(flag: str, n: int = 1):
        if flag not in argv:
            return None
        vals = argv[argv.index(flag) + 1:][:n]
        if len(vals) < n or any(v.startswith("--") for v in vals):
            fail(f"{flag} needs {n} value(s)")
        return vals

    D = argv[0].rstrip("/\\")
    if not os.path.isdir(D):
        fail(f"{D}: no such eval dir")
    SET = (arg("--set") or ["tasks"])[0]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", SET):
        fail(f"--set {SET!r}: a task file name such as heldout")
    O = os.path.join(D, "out", SET)
    for need in ("PLAN.md", "rubric.md", f"{SET}.txt", "judges.txt"):
        if not os.path.isfile(os.path.join(D, need)):
            fail(f"{need} is missing in {D} (see references/runner-spec.md)")
    rubric = text(os.path.join(D, "rubric.md"))
    marker = re.compile(r"\(\s*(?:w\s*\d+|gate|code)\s*\)", re.I)
    decl = [l for l in rubric.splitlines() if marker.search(l)]
    canon = re.compile(r"^- ([A-Za-z0-9_-]+) \((?:w(\d+)|(gate)|code)\): \S")
    bad = [l for l in decl if not canon.match(l) or len(marker.findall(l)) > 1]
    if bad:
        fail(f"rubric.md criteria are '- key (wN): <description>', '- key (gate): <description>' or '- key (code): <description>', one per line, with a key of letters, digits, '_' and '-': {bad[0]!r}")
    crits = [canon.match(l) for l in decl]
    keys = [m[1] for m in crits]
    dup = sorted({k for k in keys if keys.count(k) > 1})
    if dup:
        fail(f"rubric.md criterion keys must be distinct: {' '.join(dup)}")
    if "note" in keys:
        fail("rubric.md criterion keys must not be 'note' (the judge's note field)")
    try:
        W = {m[1]: int(m[2]) for m in crits if m[2] is not None}
    except ValueError:
        fail("rubric.md criterion weight is out of range")
    G = [m[1] for m in crits if m[3] is not None]
    C = [m[1] for m in crits if m[2] is None and m[3] is None]  # decided by a program, not a judge
    if not W or sum(W.values()) == 0:
        fail("rubric.md has no weighted criteria ('- key (wN): ...')")
    tasks = [l for l in text(os.path.join(D, f"{SET}.txt")).splitlines() if l.strip()]
    if not tasks:
        fail(f"{SET}.txt has no tasks")
    jlines = [l.strip() for l in text(os.path.join(D, "judges.txt")).splitlines() if l.strip()]
    if any(":" not in l for l in jlines):
        fail("judges.txt lines are family:model")
    if len({l.split(":", 1)[0] for l in jlines}) < 2:
        fail("judges.txt must name judges from at least two model families")
    judges = [re.sub(r"[^A-Za-z0-9._-]", "_", l) for l in jlines]
    if any("__" in j or j.startswith("_") or j.endswith("_") for j in judges) or len(set(judges)) < len(judges):
        fail("judges.txt ids must stay distinct, free of '__' and not start or end with '_' once characters outside A-Z a-z 0-9 . _ - become '_'")
    k = re.findall(r"^\s*(?:[-*]\s*)?k\s*[:=]\s*(\d+)\s*$", text(os.path.join(D, "PLAN.md")), re.M)
    if len(k) != 1:
        fail("PLAN.md needs exactly one 'k: <trials per arm and task>' line")
    try:
        reps = int(k[0])
    except ValueError:
        fail("PLAN.md k value is out of range")
    if reps < 2:
        fail("k must be at least 2")

    CELL = re.compile(r"^(.+)\.t([1-9][0-9]*)\.r([1-9][0-9]*)$")
    files = {os.path.basename(f)[:-4] for f in listing(os.path.join(O, "gen"), ".txt")}
    stray = sorted(b for b in files if not CELL.match(b) or not 1 <= int(CELL.match(b)[2]) <= len(tasks) or not 1 <= int(CELL.match(b)[3]) <= reps)
    if stray:
        fail(f"outputs outside the plan ({len(tasks)} tasks x k={reps}; names are <arm>.t<N>.r<R>, no leading zeros): {' '.join(stray)}")
    if not files:
        fail(f"no outputs in {os.path.join(O, 'gen')} (run the runner first)")
    arms = sorted(os.path.basename(f)[:-3] for f in listing(os.path.join(D, "variants"), ".md"))
    if not arms:
        fail("variants/ has no <arm>.md files (see references/runner-spec.md)")
    dotted = [v for v in arms if not re.fullmatch(r"[A-Za-z0-9_-]+", v)]
    if dotted:
        fail(f"arm names are letters, digits, '_' and '-' only: {' '.join(dotted)}")
    dashed = [v for v in arms if v.startswith("-")]
    if dashed:
        fail(f"arm names start with a letter, digit or '_', so --notes and --pairs never read them as options: {' '.join(dashed)}")
    unknown = sorted({CELL.match(b)[1] for b in files} - set(arms))
    if unknown:
        fail(f"outputs for arms with no variants/<arm>.md: {' '.join(unknown)}")
    bodies = {}
    for v in arms:
        try:
            bodies[v] = text(os.path.join(D, "variants", f"{v}.md"))
        except UnicodeDecodeError:
            fail(f"not UTF-8: variants/{v}.md; save the variant as UTF-8 text")

    def body(v: str) -> str:
        lines = bodies.get(v, "").splitlines()
        if lines and lines[0].rstrip() == "---":
            for i in range(1, len(lines)):
                if lines[i].rstrip() == "---":
                    return "\n".join(lines[i + 1:]).strip()
        return "\n".join(lines).strip()

    if "placebo" in arms and body("placebo"):
        fail("variants/placebo.md must be empty (no skill): a placebo that carries instructions compares the skill with itself; "
             "clear the file and regenerate that arm")
    if "aa" in arms and "control" in arms:
        with open(os.path.join(D, "variants", "aa.md"), "rb") as fa, open(os.path.join(D, "variants", "control.md"), "rb") as fc:
            if fa.read() != fc.read():
                fail("variants/aa.md must be a byte copy of variants/control.md: the A/A arm measures noise, not another change")
    if "control" not in arms or not any(CELL.match(b)[1] == "control" for b in files):
        fail("no control arm outputs; the paired difference needs control")
    gen = set()
    for b in sorted(files):
        try:
            if text(os.path.join(O, "gen", f"{b}.txt")).strip():
                gen.add(b)
        except UnicodeDecodeError:
            fail(f"not UTF-8: out/{SET}/gen/{b}.txt; regenerate that reply (replies are UTF-8 text)")
    cells = [f"{v}.t{t}.r{r}" for v in arms for t in range(1, len(tasks) + 1) for r in range(1, reps + 1)]

    def read(b: str, ext: str) -> str:
        p = os.path.join(O, "gen", f"{b}.{ext}")
        return text(p) if os.path.exists(p) else ""

    def tokens(b: str):
        """A reply's output token count: None when its sidecar is missing, unreadable as UTF-8 or not 1-12 ASCII digits."""
        p = os.path.join(O, "gen", f"{b}.tok")
        if not os.path.exists(p):
            return None
        if not os.path.isfile(p):
            fail(f"not a file: {p}")
        try:
            t = text(p).strip()
        except UnicodeDecodeError:
            return None
        return int(t) if re.fullmatch(r"[0-9]{1,12}", t) else None

    # Code-graded checks: one result file per finished cell, {"<code key>": "pass" | "fail"}. A failed check fails the
    # trial (score 0) whatever the judges say; a missing or malformed result holds the verdict like a missing judgment.
    code_fail, code_missing = set(), []  # judgments of a cell in code_missing are kept but not scored until its result lands
    if C:
        for b in cells:
            if b not in gen:
                continue
            p = os.path.join(O, "code", f"{b}.json")
            if os.path.exists(p) and not os.path.isfile(p):
                fail(f"not a file: {p}")
            try:
                r = reply_object(text(p)) if os.path.isfile(p) else None
            except UnicodeDecodeError:
                r = None
            if r is None or any(r.get(c) not in ("pass", "fail") for c in C):
                code_missing.append(b)
            elif any(r[c] == "fail" for c in C):
                code_fail.add(b)

    J = {}  # (judge, base) -> {"raw": reply, "ok": gates passed, "s": 0-100 score}
    malformed, stale, unplanned = [], [], []
    planned = set(cells)
    for f in listing(os.path.join(O, "judge"), ".json"):
        name = os.path.basename(f)[:-5]
        owners = [x for x in judges if name.startswith(x + "__") and name[len(x) + 2:] in planned]
        if len(owners) != 1:
            unplanned.append(name)
            continue
        j = owners[0]
        b = name[len(j) + 2:]
        if b not in gen:
            stale.append(name)
            continue
        try:
            d = reply_object(text(f))
        except UnicodeDecodeError:
            d = None
        if d is None or any(type(d.get(k)) is not int or not 1 <= d[k] <= 5 for k in W) or any(d.get(g) not in ("pass", "fail") for g in G):
            malformed.append(name)
            continue
        ok = all(d.get(g) == "pass" for g in G) and b not in code_fail
        J[(j, b)] = {"raw": d, "ok": ok, "s": 100 * sum(w * (d[k] - 1) for k, w in W.items()) / (4 * sum(W.values())) if ok else 0}

    if arg("--notes"):
        v = arg("--notes")[0]
        if v not in arms:
            fail(f"--notes: no outputs for arm {v}")
        for (j, b), d in sorted(J.items(), key=lambda x: (x[0][1], x[0][0])):
            if b.rsplit(".", 2)[0] == v:
                s = "awaiting code result" if b in code_missing else f"{d['s']:.0f}"
                print(f"{b.split('.', 1)[1]} {j} {s}: {json.dumps(d['raw'].get('note', ''), ensure_ascii=False)}")
        return

    if arg("--pairs"):
        a, b = arg("--pairs", 2)
        for v in (a, b):
            if v not in arms:
                fail(f"--pairs: no outputs for arm {v}")
        rng = random.Random() if seed_n is None else random.Random(f"{seed_n}:{SET}")
        out, key = [], []
        for i, task in enumerate(tasks, 1):
            pair = [a, b]
            rng.shuffle(pair)
            key.append(f"task {i}: A={pair[0]} B={pair[1]}")
            out.append(f"## Task {i}\n\n> {task}\n")
            out += [f"### {l}\n\n{read(f'{v}.t{i}.r1', 'txt') if f'{v}.t{i}.r1' in gen else '(no output)'}\n" for l, v in zip("AB", pair)]
        with open(os.path.join(O, "pairs.md"), "w", encoding="utf-8", newline="\n") as fh:
            fh.write("\n".join(out))
        with open(os.path.join(O, "pairs-key.txt"), "w", encoding="utf-8", newline="\n") as fh:
            fh.write("\n".join(key) + "\n")
        print(f"wrote out/{SET}/pairs.md (key in out/{SET}/pairs-key.txt)")
        return

    def trial(b):  # mean score over judges and gate pass; a missing output is a failed trial
        if b not in gen or b in code_fail:
            return 0.0, False
        if b in code_missing:
            return None, None
        ds = [J[(j, b)] for j in judges if (j, b) in J]
        return (mean([d["s"] for d in ds]), all(d["ok"] for d in ds)) if ds else (None, None)

    def by_task(v):
        out = []
        for t in range(1, len(tasks) + 1):
            ts = [trial(f"{v}.t{t}.r{r}") for r in range(1, reps + 1)]
            ts = [x for x in ts if x[0] is not None]
            out.append((mean([s for s, _ in ts]), bool(ts) and all(ok for _, ok in ts)))
        return out

    def paired(v):
        ds = [a[0] - c[0] for a, c in zip(by_task(v), by_task("control")) if a[0] == a[0] and c[0] == c[0]]
        if len(ds) < 2:
            return None
        m = mean(ds)
        df = len(ds) - 1
        t = T95[max(k for k in T95 if k <= df)]
        h = t * st.stdev(ds) / len(ds) ** 0.5
        return m, m - h, m + h

    def incomplete(v):
        return [f"{j}__{b}" for b in cells if CELL.match(b)[1] == v and b in gen for j in judges if (j, b) not in J] + \
            [f"code__{b}" for b in code_missing if CELL.match(b)[1] == v]

    unrun = {v: [c for c in cells if CELL.match(c)[1] == v and c not in gen] for v in ("control", "aa")}
    base_gaps = unrun["aa"] or unrun["control"] or incomplete("aa") or incomplete("control")
    aa = paired("aa") if "aa" in arms and not base_gaps else None
    floor = max(abs(aa[1]), abs(aa[2])) if aa else None
    hold = {x for v in arms for x in incomplete(v)} | set(unrun["control"])
    cn = [k[:6] for k in W]
    if len(set(cn)) < len(cn):
        cn = [f"C{i}" for i in range(1, len(W) + 1)]
    jn = [j[:15] for j in judges]
    if len(set(jn)) < len(jn):
        jn = [f"J{i}" for i in range(1, len(judges) + 1)]
    print(f"{SET}: {len(tasks)} tasks x {reps} trials, judges: {', '.join(jlines)}")
    if jn[0] == "J1":
        print("columns: " + ", ".join(f"{n} = {j}" for n, j in zip(jn, judges)))
    if cn[0] == "C1":
        print("criteria: " + ", ".join(f"{n} = {k}" for n, k in zip(cn, W)))
    if aa is None:
        print("no aa arm, a missing aa or control trial, judgment or code result, or too few tasks: the noise floor is unknown, so no arm can be called a win")
    else:
        print(f"noise floor: the aa arm's 95% CI reaches {floor:.1f}; a win needs a gain above it")
    if hold:
        print("planned judgments, code results or control trials are missing: no arm can be called a win until a rerun fills them")
    print(f"{'arm':12}" + "".join(f"{j:>16}" for j in jn) + f"{'gap':>6}  {'Δ control [95% CI]':>22} {'verdict':>8}{'pass^k':>7} {'words':>6} {'tok':>6}  "
          + " ".join(f"{k:>6}" for k in cn))
    for v in arms:
        bs = [c for c in cells if CELL.match(c)[1] == v]
        per = [mean([0.0 if b not in gen or b in code_fail else J[(j, b)]["s"] for b in bs
                     if b not in gen or b in code_fail or ((j, b) in J and b not in code_missing)]) for j in judges]
        p = paired(v)
        if v == "control":
            ci, verdict = "", "base"
        elif p is None:
            ci, verdict = "n/a", ""
        else:
            ci = f"{p[0]:+.1f} [{p[1]:+.1f}, {p[2]:+.1f}]"
            win = floor is not None and p[1] > 0 and p[0] > floor + 1e-12
            verdict = ("floor" if aa else "incomplete") if v == "aa" else "win" if win else "loss" if p[2] < 0 else "tie"
            if verdict in ("win", "tie") and hold:
                verdict = "incomplete"
            if verdict == "loss" and (incomplete(v) or incomplete("control") or unrun["control"]):
                verdict = "incomplete"  # the missing judgments could still turn it around
            if verdict == "tie" and floor is None and p[1] > 0:
                # A CI above zero with no measured floor is undecided, never a tie that deletes the text: a rerun of the
                # unrun aa trials fills it, and with no aa arm (or too few tasks) only a planned aa arm can.
                verdict = "incomplete" if "aa" in arms and base_gaps else "no floor"
        pk = f"{sum(ok for _, ok in by_task(v)) / len(tasks):.0%}" if (G or C) and not incomplete(v) else "-" if not (G or C) else "n/a"
        words = mean([len(read(b, "txt").split()) for b in bs if b in gen])
        toks = [tokens(b) for b in bs if b in gen]
        tok = mean(toks) if toks and None not in toks else float("nan")
        crit = [mean([J[(j, b)]["raw"][k] for j in judges for b in bs if (j, b) in J and b not in code_missing]) for k in W]
        gap = max(per) - min(per) if all(x == x for x in per) else float("nan")
        print(f"{v:12}" + "".join(f"{x:16.1f}" for x in per) + f"{gap:6.1f}  {ci:>22} {verdict:>8}{pk:>7} {words:6.0f} {tok:6.0f}  ".replace("   nan", "   n/a")
              + " ".join(f"{c:6.1f}" for c in crit))

    advice = " (fix the criterion wording, then rejudge)" if SET == "tasks" else ""
    print(f"\njudge disagreement on the same trial, > 1 point or a different gate call{advice}:")
    flag, compared = False, 0
    for v in arms:
        bs = [c for c in cells if CELL.match(c)[1] == v]
        for k in list(W) + G:
            split, both = [], 0
            for b in bs:
                got = [(j, J[(j, b)]["raw"][k]) for j in judges if (j, b) in J]
                vals = [x for _, x in got]
                if len(got) > 1:
                    both += 1
                    if max(vals) - min(vals) > 1 if k in W else len(set(vals)) > 1:
                        split.append((b, got))
            compared += both
            if split:
                flag = True
                b, got = split[0]
                print(f"  {v} {k}: {len(split)} of {both} trials with two or more judgments, e.g. {b} " + " ".join(f"{j}={x:.1f}" if k in W else f"{j}={x}" for j, x in got))
    if not compared:
        print("  unavailable: no trial has two or more valid judgments")
    elif not flag:
        print("  none")

    placebo = {v for v in arms if not body(v)}
    pts = [(len(read(b, "txt").split()), d["s"]) for (j, b), d in J.items() if d["ok"] and b not in code_missing and b.rsplit(".", 2)[0] not in placebo]
    if len(pts) > 2 and len({w for w, _ in pts}) > 1 and len({s for _, s in pts}) > 1:
        print(f"\nlength bias: corr(words, score) = {st.correlation(*zip(*pts)):.2f}")
    miss_gen = [c for c in cells if c not in gen]
    miss_j = [f"{j}__{b}" for b in cells if b in gen for j in judges if (j, b) not in J]
    if miss_gen:
        print(f"\nfailed trials, scored 0 (rerun the runner to retry): {' '.join(miss_gen)}")
    if miss_j:
        print(f"\nmissing or malformed judgments, skipped (rerun the runner to retry): {' '.join(miss_j)}")
    if code_missing:
        print(f"\nmissing or malformed code results (out/{SET}/code/<cell>.json with every (code) key as pass or fail; rerun the checks): {' '.join(code_missing)}")
    if malformed:
        print(f"\nmalformed judge files (score outside 1-5, bad gate value, not UTF-8 or no JSON object): {' '.join(sorted(malformed))}")
    if unplanned:
        print(f"\njudge files with no planned call (the name is not <judge>__<planned cell>), ignored; move them out of judge/: {' '.join(sorted(unplanned))}")
    if stale:
        print(f"\nstale judgments for trials with no output, ignored: {' '.join(sorted(stale))}")


if __name__ == "__main__":
    main(sys.argv[1:])
