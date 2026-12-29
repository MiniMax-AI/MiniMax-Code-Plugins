#!/usr/bin/env python3
"""scripts/audit_links.py - do two judges agree about the same form?

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index, and after the Message Batches API of Anthropic.

The index's links are decided by a model.  When the door one model came
through is spent and another model finishes the work, the index holds the
answers of two judges, and the honest thing is to measure what that costs
rather than to hope it costs nothing.

This script asks a second model about forms that are already decided, and
compares the two partitions: the same pairs of books in the same group, or
not.  The measurement is hundreds of independent questions, which is
exactly what a batch job is for: one submission, half the price, and no
rate limits to wait out.

    python3 scripts/audit_links.py --corpus-root <corpus> \
        --model claude-haiku-4-5-20251001 --against gemini-3.8-flash \
        --sample 300 --batch

What it writes:

    index/manifest/link-agreement.json    the numbers, and the details
"""
import argparse
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus.judge import Judge  # noqa: E402
from book2corpus.pipeline import (CircuitBreaker, Ledger,  # noqa: E402
                                 Settings)
from scripts import judge_forms  # noqa: E402


def pairs_of(groups):
    """The pairs of books a partition puts together."""
    out = set()
    for group in groups:
        books = sorted(set(group))
        for i in range(len(books)):
            for j in range(i + 1, len(books)):
                out.add((books[i], books[j]))
    return out


def all_pairs(books):
    out = set()
    books = sorted(set(books))
    for i in range(len(books)):
        for j in range(i + 1, len(books)):
            out.add((books[i], books[j]))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(prog="audit_links.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--sample", type=int, default=200)
    ap.add_argument("--jobs", type=int, default=8)
    ap.add_argument("--against", default="",
                    help="the model whose answers are in the ledger")
    ap.add_argument("--batch", action="store_true",
                    help="ask the second judge as one batch job")
    ap.add_argument("--allow-missing", action="store_true",
                    help="write the verdict even when answers are missing")
    args = ap.parse_args(argv)

    settings = Settings()
    judge_settings = dict(settings["judge"])
    prices = settings["money"]["prices"]
    judge_settings["model"] = args.model
    ledger = Ledger(prices)
    judge = Judge(judge_settings, ledger, CircuitBreaker(judge_settings))
    corpus = args.corpus_root
    links = os.path.join(corpus, "index", "links")

    forms = {}
    for row in judge_forms.read_jsonl(os.path.join(links, "forms.jsonl")):
        if len(row.get("books") or []) > 1:
            forms[row["canonical"]] = row
    judged = {}
    for row in judge_forms.read_jsonl(os.path.join(links, "form-judgments.jsonl")):
        judged[row["canonical"]] = row

    if args.against:
        chosen = [c for c, row in judged.items()
                   if row.get("model") == args.against]
    else:
        chosen = list(judged)
    # the ledger keeps the history: a form the corpus no longer has is
    # not compared
    chosen = [c for c in chosen if c in forms]
    chosen.sort()
    step = max(1, len(chosen) // args.sample)
    chosen = chosen[::step][:args.sample]
    if not chosen:
        print("no forms to compare")
        return 1

    started = time.time()
    state = {"same": 0, "pairs": 0.0, "count": 0, "missing": 0,
             "asked": 0}
    details = []
    # the batch is Anthropic's: a Gemini model in it fails, and a
    # failure that is not reported is a measurement of nothing
    if args.batch and not args.model.startswith("claude"):
        print("REFUSED: the batch route is Anthropic's, and %s is not an"
              % args.model)
        print("Anthropic model: use the single-call route instead.")
        return 2

    def compare(canonical, groups):
        """One form, judged twice."""
        row = judged.get(canonical)
        if row is None:
            return
        mine = pairs_of(groups)
        theirs = pairs_of(row["groups"])
        every = all_pairs([item["book"] for item in forms[canonical]["books"]])
        agree = mine == theirs
        if agree:
            state["same"] += 1
        shared = mine | theirs
        if shared:
            state["pairs"] += len(mine & theirs) / float(len(shared))
        state["count"] += 1
        details.append({"canonical": canonical, "agree": agree,
                        "groups": len(groups), "books": len(every)})

    if args.batch:
        items = []
        prompts = {}
        for canonical in chosen:
            form = forms[canonical]
            for chunk in judge_forms.blocks_of(form, corpus):
                prompt = judge_forms.prompt_for(form, chunk, corpus)
                key = judge_forms.key_for(prompt, args.model)
                prompts.setdefault(canonical, []).append((key, chunk))
                items.append((key, prompt))
        rows, batch_id, seconds = judge.text_batch(items, args.model)
        print("batch %s: %d questions asked, %.0f s"
              % (batch_id, len(items), seconds))
        for canonical, parts in prompts.items():
            groups = []
            for key, chunk in parts:
                row = rows.get(key)
                if not row or not row.get("ok"):
                    state["missing"] += 1
                    continue
                answer = row.get("answer")
                if not isinstance(answer, dict):
                    state["missing"] += 1
                    continue
                state["asked"] += 1
                try:
                    found, _missing, _unknown = judge_forms.parse_groups(answer, chunk)
                except Exception:
                    continue
                groups.extend(found)
            compare(canonical, groups)
    else:
        def ask(canonical):
            form = forms[canonical]
            groups = []
            for chunk in judge_forms.blocks_of(form, corpus):
                prompt = judge_forms.prompt_for(form, chunk, corpus)
                result = judge.text(prompt,
                                    judge_forms.key_for(prompt, args.model),
                                    args.model)
                answer = result.get("answer")
                if not isinstance(answer, dict):
                    state["missing"] += 1
                    continue
                try:
                    found, _missing, _unknown = judge_forms.parse_groups(answer, chunk)
                except Exception:
                    state["missing"] += 1
                    continue
                groups.extend(found)
                state["asked"] += 1
            return canonical, groups

        with ThreadPoolExecutor(max_workers=args.jobs) as pool:
            for canonical, groups in pool.map(ask, chosen):
                compare(canonical, groups)

    # an instrument that asked nothing measured nothing, and a verdict
    # that says so is worse than no verdict at all
    if state["asked"] == 0:
        print("REFUSED: the audit asked the model nothing, so there is")
        print("nothing to compare. The verdict is not written.")
        return 1
    if state["missing"] and not args.allow_missing:
        print("REFUSED: %d answer(s) are missing, so the comparison is"
              % state["missing"])
        print("not a measurement. The verdict is not written.")
        return 1
    total = max(1, state["count"])
    verdict = {"sample": state["count"], "model": args.model,
               "against": args.against or "the ledger",
               # the same model twice measures the model's steadiness,
               # not its rightness
               "kind": ("repeatability only" if args.against
                         and args.against == args.model
                         else "agreement"),
               "asked": state["asked"], "missing": state["missing"],
               "same_form": round(state["same"] / float(total), 4),
               "same_pair": round(state["pairs"] / float(total), 4),
               "cost_usd": round(ledger.usd(), 4),
               "seconds": round(time.time() - started, 1),
               "details": details}
    path = os.path.join(corpus, "index", "manifest", "link-agreement.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(verdict, fh, indent=1, sort_keys=True, ensure_ascii=False)
        fh.write("\n")
    print("link agreement: %d forms | the same partition %.1f%% | "
          "the same pairs %.1f%% | cost $%.4f | %.0f s"
          % (state["count"], verdict["same_form"] * 100,
             verdict["same_pair"] * 100, ledger.usd(), time.time() - started))
    return 0


if __name__ == "__main__":
    sys.exit(main())
