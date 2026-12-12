#!/usr/bin/env python3
"""scripts/score_reread.py - the read of the links, scored against the judge.

The blind read of the links under the current rule: one reader per form, and
the judge that judged the same forms on the same evidence.  The score says
how often the two disagree, over the pairs of books both placed.  It is a
disagreement with one reader, never an error rate: the readers do not agree
with each other either, and that disagreement is the ceiling of anything
measured against one reader.

The estimator is registered in settings/pipeline.json under index.link_reread
before the read is scored, and this script is the thing that implements it:
the registered weights and the registered split, the strata reported
separately and never added together, the recomputed split as a labelled
sensitivity figure on stratum b alone, and the bounds of Gale et al.: a
ceiling from the reader-versus-reader agreement and a floor from a trivial
baseline, with the confidence interval labelled as an interval.

    python3 scripts/score_reread.py --corpus-root <corpus> --read-dir <dir> \
        --registration <registration.json> --converge-score <file>
"""
import argparse
import collections
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "scripts"))

from book2corpus import readscore  # noqa: E402

MODEL = "claude-sonnet-5-5"


def read_jsonl(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    continue
    return rows


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def wilson(k, n, z=1.96):
    """The interval on a share, and it is only the sampling."""
    if not n:
        return (0.0, 0.0)
    p = k / float(n)
    denom = 1 + z * z / n
    centre = (p + z * z / (2.0 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4.0 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def partition(row):
    """The groups of a row as a partition of the books it placed."""
    place = {}
    for index, group in enumerate(readscore.groups_of(row)):
        for book in group:
            if book in place:
                return None
            place[book] = index
    return place


def compare(reader, judge):
    """The false merges and the missed merges, over the books both placed.

    A false merge is a pair the judge put together that the reader separated.
    A missed merge is a pair the reader kept together that the judge split.
    One form can carry both.
    """
    common = sorted(set(reader) & set(judge))
    false_pairs = 0
    missed_pairs = 0
    for i, a in enumerate(common):
        for b in common[i + 1:]:
            same_reader = reader[a] == reader[b]
            same_judge = judge[a] == judge[b]
            if same_judge and not same_reader:
                false_pairs += 1
            elif same_reader and not same_judge:
                missed_pairs += 1
    return false_pairs, missed_pairs, common


def judge_rows(corpus):
    """The answer the corpus carries now, one row per canonical form.

    Only the rows of the current judge, and only the last of them for a
    canonical, because the ledger keeps the history and the last answer is
    the answer the corpus is asking now.
    """
    latest = {}
    for row in read_jsonl(os.path.join(corpus, "index", "links",
                                     "form-judgments.jsonl")):
        if (row.get("model") or "") != MODEL:
            continue
        latest[row.get("canonical")] = row
    return latest


def reader_rows(folder):
    """The read: one row per form id, from every verdicts file in the folder.

    The join is by the id the reader wrote, never by the canonical: a reader
    may write a term with a different apostrophe than the corpus has, and
    the id is the key the registration gives.
    """
    rows = {}
    for name in sorted(os.listdir(folder)):
        if not name.startswith("verdicts "):
            continue
        for row in read_jsonl(os.path.join(folder, name)):
            key = row.get("id")
            if key:
                rows[key] = row
    return rows


def strata_of(registration):
    """The stratum of every form, from the registration of the draw.

    The three strata overlap: a form can sit in two of them, and it is
    counted in each.  The strata figures are reported separately and are
    never added together.
    """
    membership = registration.get("membership") or {}
    out = {}
    for canonical, names in membership.items():
        for name in names:
            out.setdefault(name, set()).add(canonical)
    return out


def split_by_judge(corpus, model, new_rule):
    """The agree and disagree split of the forms, by two judges.

    The ledger keeps the history, and the new rule was judged after the old
    one, so the new rows are the ones that carry the escalation field and
    the old rows are the ones that do not.
    """
    path = os.path.join(corpus, "index", "links", "form-judgments.jsonl")
    rows = read_jsonl(path)
    old = {}
    new = {}
    gemini = {}
    for row in rows:
        name = row.get("model") or ""
        canonical = row.get("canonical")
        if name == model:
            if "escalated" in row:
                new[canonical] = row
            else:
                old[canonical] = row
        elif name.startswith("gemini"):
            gemini[canonical] = row
    right = new if new_rule else old
    of = {}
    for canonical in sorted(set(right) & set(gemini)):
        left = sorted(tuple(sorted(g)) for g in (right[canonical].get("groups") or []))
        other = sorted(tuple(sorted(g)) for g in (gemini[canonical].get("groups") or []))
        of[canonical] = "agree" if left == other else "disagree"
    return of


def population_of(corpus):
    """The registered population: the agree forms and the disagree forms.

    The split is the historical one, computed on the rows of the old rule,
    because stratum c was drawn from that population and only that split
    gives valid weights for it.
    """
    of = split_by_judge(corpus, MODEL, new_rule=False)
    agree = len([k for k, v in of.items() if v == "agree"])
    disagree = len([k for k, v in of.items() if v == "disagree"])
    return {"agree": agree, "disagree": disagree,
            "total": agree + disagree, "of": of}


def fresh_split(corpus):
    """The split recomputed on the new rows: a labelled sensitivity figure."""
    return split_by_judge(corpus, MODEL, new_rule=True)


def rate(rows):
    n = len(rows)
    wrong = len([r for r in rows if r["disagree"]])
    low, high = wilson(wrong, n)
    return {"read": n,
            "disagree": wrong,
            "rate": round(wrong / float(n), 4) if n else 0.0,
            "low": round(low, 4), "high": round(high, 4),
            "false_merges": sum(r["false_merges"] for r in rows),
            "missed_merges": sum(r["missed_merges"] for r in rows),
            "forms_with_a_false_merge": len([r for r in rows if r["false_merges"]]),
            "forms_with_a_missed_merge": len([r for r in rows if r["missed_merges"]])}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="score_reread.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--read-dir", required=True)
    ap.add_argument("--registration", required=True)
    ap.add_argument("--converge-score", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--verdicts-out", default="")
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    folder = os.path.abspath(os.path.expanduser(args.read_dir))
    out_path = args.out or os.path.join(corpus, "index", "manifest",
                                         "link-reread.json")
    verdicts_path = args.verdicts_out or os.path.join(corpus, "index",
                                                        "links",
                                                        "reread-verdicts.jsonl")
    registration = read_json(args.registration, {}) or {}
    # the registration maps a canonical to the id the reader wrote, and
    # the join is by that id
    registered = registration.get("ids") or {}
    ids = {}
    for canonical, key in registered.items():
        ids[key] = canonical
    strata = strata_of(registration)
    judge = judge_rows(corpus)
    readers = reader_rows(folder)

    per_form = []
    skipped = collections.Counter()
    for key in sorted(readers):
        row = readers[key]
        canonical = ids.get(key)
        if canonical is None:
            skipped["not in the registration"] += 1
            continue
        answer = judge.get(canonical)
        if answer is None:
            skipped["the judge has no answer"] += 1
            continue
        reader = partition(row)
        other = partition(answer)
        if reader is None or other is None:
            skipped["a book is in two groups"] += 1
            continue
        if not reader or not other:
            skipped["one side placed no book"] += 1
            continue
        if len(reader) < 2 or len(other) < 2:
            skipped["fewer than two books placed"] += 1
            continue
        false_pairs, missed_pairs, common = compare(reader, other)
        per_form.append({
            "id": key,
            "canonical": canonical,
            "reader_class": readscore.class_of(row),
            "reader_groups": readscore.groups_of(row),
            "reader_unplaced": sorted(readscore.unplaced_of(row)),
            "judge_groups": readscore.groups_of(answer),
            "judge_unplaced": sorted(answer.get("unplaced") or {}),
            "books_compared": len(common),
            "false_merges": false_pairs,
            "missed_merges": missed_pairs,
            "disagree": bool(false_pairs or missed_pairs),
            "strata": sorted(name for name, members in strata.items()
                             if canonical in members),
        })
    print("the read:", len(readers), "forms | scored:", len(per_form))
    for name, count in sorted(skipped.items()):
        print("   left out:", name, count)

    strata_rates = {}
    bounds = {}
    for name in sorted(strata):
        rows = [r for r in per_form if name in r["strata"]]
        if not rows:
            continue
        strata_rates[name] = rate(rows)
        # the stratum as registered, the forms of it that were read, the
        # ones that carry a comparable verdict, and the bounds with the
        # excluded forms counted first as disagreements and then as
        # agreements
        size = len([c for c, names in (registration.get("membership") or {}).items()
                    if name in names])
        read = len([r for r in per_form if name in r["strata"]])
        disagree = len([r for r in rows if r["disagree"]])
        excluded = size - read
        bounds[name] = {
            "the_stratum": size,
            "the_forms_read": read,
            "the_forms_compared": len(rows),
            "the_forms_excluded": excluded,
            "the_disagreements": disagree,
            "the_rate_over_the_compared": round(disagree / float(len(rows)), 4) if rows else 0.0,
            "the_low_over_the_whole_stratum": round(disagree / float(size), 4) if size else 0.0,
            "the_high_over_the_whole_stratum": round((disagree + excluded) / float(size), 4) if size else 0.0,
        }

    population = population_of(corpus)
    w_agree = population["agree"] / float(population["total"])
    w_dis = population["disagree"] / float(population["total"])
    agree_rows = [r for r in per_form
                  if population["of"].get(r["canonical"]) == "agree"]
    dis_rows = [r for r in per_form
                if population["of"].get(r["canonical"]) == "disagree"]
    ra = rate(agree_rows)
    rd = rate(dis_rows)
    post = w_agree * ra["rate"] + w_dis * rd["rate"]
    var = (w_agree ** 2) * (ra["rate"] * (1 - ra["rate"]) / max(ra["read"], 1)) \
        + (w_dis ** 2) * (rd["rate"] * (1 - rd["rate"]) / max(rd["read"], 1))
    half = 1.96 * math.sqrt(var)

    # the sensitivity figure: the split recomputed on the new rows, on
    # stratum b alone, and labelled as a sensitivity
    fresh = fresh_split(corpus)
    b_rows = [r for r in per_form if "b" in r["strata"]]
    sens = None
    if fresh:
        b_agree = [r for r in b_rows if fresh.get(r["canonical"]) == "agree"]
        b_dis = [r for r in b_rows if fresh.get(r["canonical"]) == "disagree"]
        sa = rate(b_agree)
        sd = rate(b_dis)
        sens = {"what": "the split recomputed on the new claude rows, stratum b alone, labelled as a sensitivity figure",
                "agree": sa, "disagree": sd,
                "read": len(b_rows)}

    # the bounds of Gale et al.: a ceiling and a floor, not an interval
    converge = read_json(args.converge_score, {}) or {}
    ceiling = None
    if converge:
        ceiling = {"what": "the reader-versus-reader agreement of the convergence read under the new rule: the noise floor of any figure measured against one reader",
                   "class_agreement_share": converge.get("class_agreement_share"),
                   "cohen_kappa": converge.get("cohen_kappa"),
                   "coarse_raw_agreement_share": converge.get("coarse_raw_agreement_share"),
                   "coarse_kappa": converge.get("coarse_kappa")}
    floor = {"what": "the trivial baseline: the judge and the reader agree whenever the form carries one group",
             "forms_with_one_group_on_both_sides": len([r for r in per_form
                                                        if len(r["reader_groups"]) == 1
                                                        and len(r["judge_groups"]) == 1])}

    score = {
        "what": "the read of the links under the current rule: one blind reader per form, scored against the judge on the same evidence",
        "forms_read": len(readers),
        "forms_scored": len(per_form),
        "left_out": dict(skipped),
        "the_strata": strata_rates,
        "the_strata_note": "the three strata overlap: 16 forms sit in two of them, so the strata figures are reported separately and are never added together",
        "the_population": {"weights": {"agree": population["agree"], "disagree": population["disagree"], "total": population["total"]},
                          "split": "the registered split, the historical one; stratum c was drawn from it and only that split gives valid weights",
                          "agree": ra, "disagree": rd},
        "post_stratified": {"rate": round(post, 4),
                            "low": round(max(0.0, post - half), 4),
                            "high": round(min(1.0, post + half), 4),
                            "what": "judge and one blind reader disagree on this share of the forms, post-stratified by the registered weights",
                            "interval": "a confidence interval on the sampling only"},
        "stratum_b_alone": rate(b_rows),
        "stratum_b_note": "the fresh draw of 300, unweighted, beside the post-stratified figure",
        "the_bounds_over_the_excluded": {
            "what": "the figures with the forms that carry no comparable verdict counted in, first as disagreements and then as agreements, so the figure is not read as if the exclusions were random",
            "the_strata": bounds,
        },
        "the_sensitivity_figure": sens,
        "the_bounds": {"ceiling": ceiling, "floor": floor,
                       "note": "Gale et al. mean a ceiling and a floor, not a confidence interval; the interval above is labelled as an interval"},
        "the_unplaced": {"reader_books": sum(len(r["reader_unplaced"]) for r in per_form),
                        "judge_books": sum(len(r["judge_unplaced"]) for r in per_form),
                        "forms_with_a_reader_unplaced": len([r for r in per_form if r["reader_unplaced"]]),
                        "unit": "the book",
                        "claim": "a count of books, and never called an error"},
        "never_claims": ["a judge error rate or accuracy",
                          "that the concept count is a bound on the shared senses",
                          "that anything in the corpus is verified",
                          "that one judge is better than another by more than the readers differ",
                          "that the old kappa is the kappa of the new rule"],
        "per_form": per_form,
    }
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(score, fh, indent=1, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))
    with open(verdicts_path, "w", encoding="utf-8") as fh:
        for row in per_form:
            fh.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + chr(10))
    print("the score is written to", out_path)
    print("the verdicts are written to", verdicts_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
