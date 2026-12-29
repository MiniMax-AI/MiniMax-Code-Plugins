#!/usr/bin/env python3
"""Ask a model whether the picture on the page is the picture the book printed.

The matcher works on evidence - a figure's number, a caption, a written
description - and this is the check on that evidence: a second model,
which has not seen the matcher's reasoning, is shown the picture, the
caption the book printed and the description the notes carry, and is asked
whether they are the same figure.

It also measures the model that does the asking.  A control set of pairs
that are known to be wrong says how often it says yes to a wrong picture;
without that number, a pass rate means nothing.

What it reports, per tier: the sample size, the verdicts, the pass rate
under both readings of "partial" (partial as a pass, partial as a fail),
the rate of "cannot tell", and the Wilson 95% interval on each.

    python3 scripts/audit_figures.py --corpus-root <corpus> --book <book> \\
        --sample 25 --census description-match,probable,inferred
"""
import argparse
import json
import os
import random
import re
import sys
import threading
import urllib.request
import base64

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

API = "https://api.anthropic.com/v1/messages"
KEY_FILE = os.path.expanduser("~/claude-keys/anthropic.header")
MODEL = "claude-sonnet-5-5"   # this model has deprecated the temperature parameter
GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s"
GEMINI_MODEL = "gemini-3.8-flash"
GEMINI_KEY_FILE = os.path.expanduser("~/claude-keys/gemini.header")
CENSUS_DEFAULT = "description-match,probable,inferred"

SYSTEM = """You check whether a picture from a textbook is the picture a note describes.
You are given the picture itself, the caption the book printed under it, and a
written description of what the note says the figure shows. Answer whether the
picture and the text are about the same figure.
Reply with one JSON object and nothing else:
{"verdict": "match" | "partial" | "mismatch" | "cannot_tell", "reason": "one sentence"}
"match" means the picture shows what the text describes.
"partial" means it is the same figure but the text describes something the
picture does not show, or shows something extra.
"mismatch" means they are different figures.
"cannot_tell" means the picture is too small, blank or unclear to judge."""

QUESTION = """The caption the book printed: {caption}
The written description of the figure: {description}
The kind of figure: {kind}
Is the picture the same figure as the text describes?"""


def wilson(k, n, z=1.96):
    if not n:
        return 0.0, 1.0
    p = k / float(n)
    d = 1 + z * z / n
    centre = p + z * z / (2 * n)
    spread = z * ((p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5)
    return max(0.0, (centre - spread) / d), min(1.0, (centre + spread) / d)


def api_key():
    with open(KEY_FILE, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line.lower().startswith("x-api-key:"):
                return line.split(":", 1)[1].strip()
            if ":" in line:
                return line.split(":", 1)[1].strip()
    raise SystemExit("no key in %s" % KEY_FILE)


def gemini_key():
    path = os.path.expanduser("~/claude-keys/gemini.header")
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if ":" in line:
                return line.split(":", 1)[1].strip()
            if line:
                return line.strip()
    raise SystemExit("no key in %s" % path)


def gemini_judge(image_path, kind, caption, description, timeout=180):
    """One judgement from Gemini.

    The judge has to be one judge for the whole corpus: a tier measured
    with one model and a tier measured with another are not the same
    measurement.
    """
    with open(image_path, "rb") as fh:
        data = base64.b64encode(fh.read()).decode("ascii")
    body = {"contents": [{"parts": [
        {"inline_data": {"mime_type": "image/webp", "data": data}},
        {"text": SYSTEM + "\n\nThe caption the book printed: " + (caption or "none") +
                "\nThe written description of the figure: " + (description or "none") +
                "\nThe kind of figure: " + (kind or "unknown") +
                "\nIs the picture the same figure as the text describes?"}]}],
        # the thinking budget has to be off: a model that thinks for two
        # hundred tokens never reaches its answer
        "generationConfig": {"maxOutputTokens": 900, "temperature": 0,
                             "thinkingConfig": {"thinkingBudget": 0}}}
    url = GEMINI_API % (GEMINI_MODEL, gemini_key())
    request = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"),
                                     headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            answer = json.load(response)
    except Exception as exc:
        raise JudgeError(exc)
    try:
        text = "".join(part.get("text", "")
                       for part in answer["candidates"][0]["content"]["parts"])
    except Exception:
        raise JudgeError(RuntimeError(str(answer)[:120]))
    parsed = _parse_verdict(text)
    if parsed is None:
        return {"verdict": "error", "reason": text[:120]}
    parsed["usage"] = {"judge": GEMINI_MODEL}
    return parsed


class JudgeError(Exception):
    """A call that did not come back."""

    def __init__(self, exc):
        Exception.__init__(self, str(exc))
        self.cause = exc

    @property
    def kind(self):
        from book2corpus.pipeline import classify_error
        return classify_error(self.cause)


def ask_with_retries(ask, image_path, kind, caption, description,
                     attempts=5, base=2.0, cap=60.0, on_wait=None):
    """One judgement, with the failures handled.

    A rate limit is waited out, a server error is tried again a few times,
    and a request that is wrong is not tried again at all: a failed call is
    missing data, not a verdict, and the run has to know which it was.
    """
    import time
    from book2corpus.pipeline import backoff_delay
    for attempt in range(1, attempts + 1):
        try:
            return ask(image_path, kind, caption, description)
        except JudgeError as exc:
            kind_of = exc.kind
            if kind_of == "fatal" or attempt >= attempts:
                return {"verdict": "error", "reason": str(exc)[:120],
                        "failed_kind": kind_of, "attempts": attempt}
            wait = getattr(exc.cause, "headers", None) and \
                exc.cause.headers.get("retry-after")
            if not wait:
                wait = backoff_delay(attempt, base, cap)
            if on_wait:
                on_wait(kind_of, attempt, float(wait))
            time.sleep(float(wait))
    return {"verdict": "error", "reason": "the judge gave up",
            "failed_kind": "fatal", "attempts": attempts}


def _parse_verdict(text):
    """The JSON the judge wrote, if it wrote one."""
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        return None
    try:
        return json.loads(match.group(0))
    except ValueError:
        return None


def judge(image_path, kind, caption, description, timeout=180):
    """One judgement from the API."""
    with open(image_path, "rb") as fh:
        data = base64.b64encode(fh.read()).decode("ascii")
    body = {
        "model": MODEL, "max_tokens": 200,
        "system": SYSTEM,
        "messages": [{"role": "user", "content": [
            {"type": "image", "source": {"type": "base64",
                                         "media_type": "image/webp", "data": data}},
            {"type": "text", "text": QUESTION.format(
                kind=kind or "unknown", caption=caption or "none",
                description=description or "none")}]}],
    }
    request = urllib.request.Request(
        API, data=json.dumps(body).encode("utf-8"),
        headers={"x-api-key": api_key(), "content-type": "application/json",
                 "anthropic-version": "2023-06-01"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            answer = json.load(response)
    except Exception as exc:
        raise JudgeError(exc)
    text = "".join(block.get("text", "") for block in answer.get("content", [])
                    if block.get("type") == "text")
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        return {"verdict": "error", "reason": text[:120]}
    try:
        parsed = json.loads(match.group(0))
    except ValueError:
        return {"verdict": "error", "reason": text[:120]}
    parsed["usage"] = answer.get("usage", {})
    return parsed


_PAIRS_CACHE = {}


def pairs_for(book_dir):
    """Every figure the reader shows, with the notes' own words.

    The reader is the thing under audit, so the pairs come from it: the
    tier it shows, and the description it prints.  The picture files come
    from the manifest that names them.
    """
    key = os.path.abspath(book_dir)
    if key in _PAIRS_CACHE:
        return _PAIRS_CACHE[key]
    from book2corpus import notes_gate
    with open(os.path.join(book_dir, "index.html"), encoding="utf-8") as fh:
        html = fh.read()
    scan = notes_gate.Scan()
    scan.feed(html)
    with open(os.path.join(book_dir, "figures.json"), encoding="utf-8") as fh:
        data = json.load(fh)
    entries = {e["id"]: e for e in data["figures"]}
    chapters = {}
    for row in data.get("figure_map", []):
        if row.get("image"):
            chapters.setdefault(row["image"], row.get("chapter"))
    out = []
    for figure_id, figure in scan.figures.items():
        catalogue = figure.get("catalogue") or ""
        entry = entries.get(catalogue)
        if entry is None:
            continue
        description = (figure.get("fields", {}).get("CONTENT") or "").strip()
        if not description or description.lower() == "none":
            continue
        out.append({
            "id": catalogue,
            "figure_id": figure_id,
            "tier": figure.get("tier"),
            "book": os.path.basename(book_dir.rstrip("/")),
            "chapter": entry.get("chapter") or chapters.get(catalogue),
            "kind": (figure.get("fields", {}).get("TYPE") or "").strip(),
            "caption": (figure.get("fields", {}).get("CAPTION") or "").strip(),
            "description": description,
            "image": os.path.join(book_dir, entry["derivative_file"]),
        })
    _PAIRS_CACHE[key] = out
    return out


def candidate_pairs(book_dir, limit=1):
    """The pictures a figure named but did not claim.

    These are the ones the matcher would not stand behind.  Judging them
    says how much the corpus is leaving on the table: a picture that was
    right and was not shown.
    """
    from book2corpus import notes_gate
    path = os.path.join(book_dir, "figures.json")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    entries = {e["id"]: e for e in data["figures"]}
    out = []
    for figure in data.get("figure_map", []):
        if figure.get("tier") not in ("candidate", "ordinal"):
            continue
        description = (figure.get("description") or "").strip()
        if not description or description.lower() == "none":
            continue
        for catalogue in (figure.get("candidates") or [])[:limit]:
            entry = entries.get(catalogue)
            if entry is None:
                continue
            out.append({
                "id": catalogue,
                "figure_id": figure.get("id"),
                "tier": "candidate",
                "book": os.path.basename(book_dir.rstrip("/")),
                "chapter": figure.get("chapter"),
                "kind": "",
                "caption": (figure.get("caption") or "").strip(),
                "description": description,
                "image": os.path.join(book_dir, entry["derivative_file"]),
            })
    return out


def controls_for(pairs, count):
    """Pairs that are known to be wrong: the judge's false-accept rate.

    A hard negative is the same kind of figure from another chapter: that
    is the realistic failure, a wrong but plausible picture.  An easy
    negative is a different kind of figure from another book: a judge that
    passes those is broken.
    """
    by_book = {}
    for pair in pairs:
        by_book.setdefault(pair["book"], []).append(pair)
    hard = []
    easy = []
    for book, group in by_book.items():
        for pair in group:
            # a hard negative is another picture from the same book, from
            # another chapter, whose caption shares no words with this
            # one: the realistic failure, a wrong but plausible picture
            for other in group:
                if other["id"] == pair["id"]:
                    continue
                if other["chapter"] == pair["chapter"]:
                    continue
                if set((other["caption"] or "").lower().split()) & \
                        set((pair["caption"] or "").lower().split()):
                    continue
                hard.append({"pair": pair, "image_of": other})
                break
    for pair in pairs:
        # an easy negative is a picture from another book: a judge that
        # passes those is broken
        for other in pairs:
            if other["book"] == pair["book"]:
                continue
            easy.append({"pair": pair, "image_of": other})
            break
    return hard[:count], easy[:count]


def tier_row(group):
    """One tier's numbers, under both readings of "partial"."""
    n = len(group)
    cannot = sum(1 for r in group if r["verdict"] == "cannot_tell")
    errors = sum(1 for r in group if r["verdict"] == "error")
    effective = n - cannot - errors
    lenient = sum(1 for r in group if r["verdict"] in ("match", "partial"))
    strict = sum(1 for r in group if r["verdict"] == "match")
    low_l, high_l = wilson(lenient, effective)
    low_s, high_s = wilson(strict, effective)
    return {"n": n, "effective": effective,
            "passed_lenient": lenient, "passed_strict": strict,
            "cannot_tell": cannot, "errors": errors,
            "pass_rate_lenient": round(lenient / effective, 4) if effective else 0,
            "pass_rate_strict": round(strict / effective, 4) if effective else 0,
            "cannot_tell_rate": round(cannot / n, 4) if n else 0,
            "wilson_lenient": [round(low_l, 4), round(high_l, 4)],
            "wilson_strict": [round(low_s, 4), round(high_s, 4)],
            "mismatches": [r for r in group if r["verdict"] == "mismatch"],
            "verdicts": group}


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--book", required=True)
    parser.add_argument("--tiers", default="numbered,verified,description-match,probable,inferred")
    parser.add_argument("--census", default=CENSUS_DEFAULT,
                        help="tiers that are audited in full")
    parser.add_argument("--sample", type=int, default=25)
    parser.add_argument("--candidates", type=int, default=0,
                        help="how many unclaimed candidates to judge")
    parser.add_argument("--seed", type=int, default=20261124)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--judge", default="gemini", choices=("gemini", "sonnet"))
    parser.add_argument("--controls", type=int, default=12,
                        help="how many wrong pairs of each kind to judge")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--fresh", action="store_true",
                        help="ask again about every pair, even the answered ones")
    args = parser.parse_args(argv)

    book_dir = os.path.join(os.path.abspath(os.path.expanduser(args.corpus_root)),
                            args.book)
    random.seed(args.seed)
    wanted = [t.strip() for t in args.tiers.split(",") if t.strip()]
    census = [t.strip() for t in args.census.split(",") if t.strip()]

    pairs = pairs_for(book_dir)
    samples = {}
    for tier in wanted:
        group = [p for p in pairs if p["tier"] == tier]
        if tier in census:
            samples[tier] = group
        elif len(group) <= args.sample:
            samples[tier] = group
        else:
            samples[tier] = random.sample(group, args.sample)

    jobs = []
    for tier, group in samples.items():
        for item in group:
            jobs.append(("tier:" + tier, item, item["image"]))
    if args.candidates:
        for item in candidate_pairs(book_dir)[:args.candidates]:
            jobs.append(("candidate", item, item["image"]))

    root = os.path.abspath(os.path.expanduser(args.corpus_root))
    pool = []
    for other in sorted(os.listdir(root)):
        other_dir = os.path.join(root, other)
        if other == args.book or not os.path.isdir(other_dir):
            continue
        if not os.path.exists(os.path.join(other_dir, "figures.json")):
            continue
        try:
            pool.extend(pairs_for(other_dir))
        except Exception:
            continue
    hard, easy = controls_for(pool + pairs, args.controls)
    for item in hard:
        jobs.append(("control-hard", item["pair"], item["image_of"]["image"]))
    for item in easy:
        jobs.append(("control-easy", item["pair"], item["image_of"]["image"]))

    # the verdicts of the last run are worth keeping: a call that came
    # back is an answer, and a correction elsewhere does not make it
    # wrong.  Only the pairs that never came back are asked again.
    kept = []
    answered = set()
    if not args.fresh:
        previous = os.path.join(args.corpus_root, args.book, "figure-audit.json")
        if os.path.exists(previous):
            try:
                with open(previous, encoding="utf-8") as fh:
                    old = json.load(fh)
            except Exception:
                old = {}
            wanted_model = GEMINI_MODEL if args.judge == "gemini" else MODEL
            if old.get("model") and old.get("model") != wanted_model:
                # another judge answered these pairs: they are not answers
                # to this judge questions, so they are asked again
                old = {}
            for tier, block in (old.get("tiers") or {}).items():
                for verdict in block.get("verdicts") or []:
                    if verdict.get("verdict") == "error":
                        # a call that never came back is missing data,
                        # not an answer: it is asked again
                        continue
                    kept.append(verdict)
                    answered.add(("tier:" + tier, verdict.get("id"),
                                 verdict.get("figure_id")))
            for label, block in (old.get("controls") or {}).items():
                for verdict in block.get("verdicts") or []:
                    if verdict.get("verdict") == "error":
                        continue
                    kept.append(verdict)
                    answered.add((label, verdict.get("id"), verdict.get("figure_id")))
    jobs = [job for job in jobs
            if (job[0], job[1].get("id"), job[1].get("figure_id")) not in answered]

    if args.dry_run:
        for label, pair, image_path in jobs:
            print("%-16s %-28s %s" % (label, pair["id"], os.path.basename(image_path)))
        print("jobs:", len(jobs), "| kept from the last run:", len(kept))
        return 0

    results = list(kept)
    lock = threading.Lock()

    ask = gemini_judge if args.judge == "gemini" else judge

    def work(job):
        label, pair, image_path = job
        verdict = ask_with_retries(ask, image_path, pair["kind"], pair["caption"],
                                  pair["description"])
        with lock:
            results.append({"label": label, "id": pair["id"],
                            "figure_id": pair.get("figure_id"),
                            "tier": pair["tier"], "book": pair["book"],
                            "chapter": pair.get("chapter"),
                            "verdict": verdict.get("verdict"),
                            "reason": verdict.get("reason"),
                            "usage": verdict.get("usage")})

    threads = []
    for job in jobs:
        thread = threading.Thread(target=work, args=(job,))
        thread.start()
        threads.append(thread)
        while len([t for t in threads if t.is_alive()]) >= args.workers:
            threads[0].join(0.2)
            threads = [t for t in threads if t.is_alive()]
    for thread in threads:
        thread.join()

    report = {"book": args.book,
              "model": GEMINI_MODEL if args.judge == "gemini" else MODEL,
              "judge": args.judge, "seed": args.seed,
              "sample": args.sample, "census": census, "tiers": {}, "controls": {}}
    for tier in wanted:
        group = [r for r in results if r["label"] == "tier:" + tier]
        report["tiers"][tier] = tier_row(group)
    candidates = [r for r in results if r["label"] == "candidate"]
    if candidates:
        report["candidates"] = tier_row(candidates)
    for label in ("control-hard", "control-easy"):
        group = [r for r in results if r["label"] == label]
        accepted = sum(1 for r in group if r["verdict"] in ("match", "partial"))
        strict = sum(1 for r in group if r["verdict"] == "match")
        low, high = wilson(accepted, len(group))
        low_s, high_s = wilson(strict, len(group))
        report["controls"][label] = {"n": len(group), "accepted": accepted,
                                     "accepted_strict": strict,
                                     "false_accept_rate": round(accepted / len(group), 4) if group else 0,
                                     "false_accept_rate_strict": round(strict / len(group), 4) if group else 0,
                                     "wilson_95": [round(low, 4), round(high, 4)],
                                     "wilson_95_strict": [round(low_s, 4), round(high_s, 4)],
                                     "verdicts": group}
    out = os.path.join(book_dir, "figure-audit.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=1, ensure_ascii=False)
    print("audit written to", out)
    for tier, row in report["tiers"].items():
        print("%-16s n=%-4d lenient=%.3f strict=%.3f cannot_tell=%.3f wilson=%s"
              % (tier, row["n"], row["pass_rate_lenient"], row["pass_rate_strict"],
                 row["cannot_tell_rate"], row["wilson_lenient"]))
    if "candidates" in report:
        row = report["candidates"]
        print("%-16s n=%-4d lenient=%.3f strict=%.3f" % ("candidates", row["n"],
              row["pass_rate_lenient"], row["pass_rate_strict"]))
    for label, row in report["controls"].items():
        print("%-16s n=%-4d false-accept=%.3f wilson=%s" % (label, row["n"],
              row["false_accept_rate"], row["wilson_95"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
