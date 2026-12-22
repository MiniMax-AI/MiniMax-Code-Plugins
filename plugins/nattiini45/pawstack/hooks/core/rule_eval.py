"""Evaluator: matched baseline-vs-rule comparison on frozen tasks with mechanical grading.

Tasks file (frozen; its sha256 goes in every report): {"rule": id, "tasks": [{"id", "expect": regex,
"false_positive": regex?}]}. Results JSONL rows: {"task", "arm": "baseline"|"rule", "answer", "source":
"agent"|"replay"}. Only tasks with both arms from source "agent" count toward efficacy; replay rows are
reported separately as deterministic checks, never as a measured gain. A pass-rate change under
MIN_EFFECT is no-gain; any false-positive increase is a regression.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
from typing import Any

MIN_PER_ARM = 3
MIN_EFFECT = 0.10


def grade(task: dict[str, Any], answer: str) -> dict[str, bool]:
    ok = bool(re.search(task["expect"], answer or "", re.I | re.M))
    fp_rx = task.get("false_positive")
    return {"pass": ok, "fp": bool(fp_rx and re.search(fp_rx, answer or "", re.I | re.M))}


def evaluate(tasks_path: Path, results_path: Path, fires: int | None = None) -> dict[str, Any]:
    raw = tasks_path.read_bytes()
    spec = json.loads(raw)
    tasks = {t["id"]: t for t in spec["tasks"]}
    rows = [json.loads(x) for x in results_path.read_text(encoding="utf-8").splitlines() if x.strip()]
    arms: dict[str, dict[str, list[dict[str, bool]]]] = {"agent": {}, "replay": {}}
    for r in rows:
        if r.get("task") not in tasks or r.get("arm") not in ("baseline", "rule"):
            continue
        src = "replay" if r.get("source") != "agent" else "agent"
        arms[src].setdefault(r["task"] + "\0" + r["arm"], []).append(grade(tasks[r["task"]], str(r.get("answer", ""))))

    def summ(src: str) -> dict[str, Any]:
        a = arms[src]
        matched = [t for t in tasks if a.get(t + "\0baseline") and a.get(t + "\0rule")]
        unmatched = [t for t in tasks if t not in matched and (a.get(t + "\0baseline") or a.get(t + "\0rule"))]
        res: dict[str, Any] = {"matched_tasks": len(matched), "unmatched_excluded": unmatched}
        for arm in ("baseline", "rule"):
            g = [x for t in matched for x in a[t + "\0" + arm]]
            res[arm] = {"n": len(g), "pass": sum(x["pass"] for x in g), "fp": sum(x["fp"] for x in g)}
        return res

    agent, replay = summ("agent"), summ("replay")
    b, r = agent["baseline"], agent["rule"]
    if b["n"] < MIN_PER_ARM or r["n"] < MIN_PER_ARM:
        verdict = "insufficient-evidence"
    else:
        bp, rp = b["pass"] / b["n"], r["pass"] / r["n"]
        bf, rf = b["fp"] / b["n"], r["fp"] / r["n"]
        if bp - rp >= MIN_EFFECT or rf > bf:
            verdict = "regression"
        elif rp - bp >= MIN_EFFECT:
            verdict = "gain"
        else:
            verdict = "no-gain"
    usefulness = None
    if fires is not None:
        usefulness = {"detector_fires": fires,
                      "retirement_candidate": verdict in ("no-gain", "regression") or (fires == 0 and verdict != "gain")}
    return {"rule": spec.get("rule"), "tasks_sha256": hashlib.sha256(raw).hexdigest(), "agent": agent,
            "replay_only": replay, "verdict": verdict, "efficacy_from": "agent rows only", "usefulness": usefulness}
