#!/usr/bin/env python3
"""scripts/replay_admission.py - re-score the stored names under the new rules.

Written 27 Nov 2026 by MCode, after the ruling of Claude Fable 5.2 on the
systematic admission of terms (briefs: the rule table with stable ids,
the three tiers, the alarm design).

THE POINT: THE REPLAY COSTS NOTHING.  The model proposed 82,922 names
across 42 books and every one of them is already stored, with the reason
it was rejected.  So a change to the rules can be measured by running the
new rules over the stored names: no model call, no new money, and the
same measurement on every change.

It answers six questions in one pass:

  1. What do the new rules do to the names the old rules rejected?  Every
     one that comes back is a name the index was missing.
  2. What do the new rules do to the names the old rules admitted?  Every
     one that goes is a name the index was carrying in error.
  3. Do the new rules reject a gold term?  A gold term is one the book
     itself indexes or glosses.  A rule that fails one fails loudly: the
     replay names it, and the run ends with a non-zero status unless the
     rejection is written into the reviewed exceptions file.
  4. How many gold terms did the OLD rules reject?  That is the baseline.
     Without it a gain cannot be credited to the new rules.
  5. How much of the corpus does each rule turn away?  Two triggers, per
     the ruling: a ceiling per rule, and a drift from the rule's own
     baseline.  An alarm asks for a review; it does not stop the run.
  6. What did the old rules kill that the new rules admit?  A sample of
     those names goes to a file for a person to label by hand.

    python3 scripts/replay_admission.py --corpus-root <corpus>

What it writes:

    index/admission/replay.json          the report, in full
    index/admission/admitted/<book>.jsonl  the names the new rules admit
    index/admission/quarantine.jsonl     the names the rules held
    index/admission/gold-rejected.jsonl  gold terms the rules turned away
    index/admission/review-sample.jsonl  a stratified sample for a person
    index/admission/baseline.json        the per-rule baseline for drift
"""
import argparse
import collections
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import admission
from book2corpus import debris
from book2corpus import terms as old_terms

LAW_BOOKS = ("Law-of-Torts-2013", "McDermott-2001", "Stockard-2020",
             "Kelly-2018")

# The ceiling a rule may turn away before it is asked about, and the
# ceiling for all the rules together.
DEFAULT_RULE_CEILING = 0.05
DEFAULT_TOTAL_CEILING = 0.08
# A rule whose share moves this far from its own baseline is also asked
# about, whatever the ceiling says.
DRIFT_FACTOR = 2.0
DRIFT_FLOOR = 0.005


def read_jsonl(path):
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except ValueError:
                    continue
    return out


def read_json(path, default=None):
    if not os.path.exists(path):
        return default if default is not None else {}
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def book_text(corpus_root, book):
    """The whole text of a book, folded once."""
    folder = os.path.join(corpus_root, book, "chapters")
    parts = []
    if os.path.isdir(folder):
        for name in sorted(os.listdir(folder)):
            if name.lower().endswith(".md"):
                with open(os.path.join(folder, name), encoding="utf-8",
                          errors="replace") as handle:
                    parts.append(handle.read())
    if not parts:
        return None, None
    raw = "\n".join(parts)
    return raw, admission.BookText(raw)


def caption_text(corpus_root, book):
    """The figure captions of a book: weak ground for a term."""
    path = os.path.join(corpus_root, book, "figures.json")
    if not os.path.exists(path):
        return None
    try:
        rows = read_json(path)
    except ValueError:
        return None
    if isinstance(rows, dict):
        rows = rows.get("figures") or []
    parts = []
    for row in rows:
        if isinstance(row, dict):
            for key in ("caption", "alt", "description"):
                if row.get(key):
                    parts.append(str(row[key]))
    if not parts:
        return None
    return admission.BookText("\n".join(parts))


class OldText:
    """The old verbatim check, with the book tokenised once.

    The old check asked "do these words stand together, in their own
    order, in the chapter" for every name, and it tokenised the whole
    chapter each time.  The words are the same, so they are tokenised
    once here and the answer is looked up.
    """

    def __init__(self, raw):
        self.tokens = debris.tokenise(raw) if raw else []
        self.positions = {}
        for i, tok in enumerate(self.tokens):
            self.positions.setdefault(tok, []).append(i)

    def contains(self, phrase):
        want = debris.tokenise(phrase)
        if not want:
            return False
        n = len(want)
        for i, tok in enumerate(want):
            if tok in self.positions:
                for pos in self.positions[tok]:
                    start = pos - i
                    if start >= 0 and self.tokens[start:start + n] == want:
                        return True
        return False


def names_of(record):
    """Every name in a cached record, with the reason it was rejected."""
    out = []
    for name in record.get("admitted") or []:
        out.append((name, "", "admitted"))
    for item in record.get("rejected") or []:
        if isinstance(item, dict):
            name = item.get("term") or item.get("label") or ""
            reason = item.get("reason") or ""
        else:
            name, reason = str(item), ""
        if name:
            out.append((name, reason, "rejected"))
    for name in record.get("terms") or []:
        if isinstance(name, str) and name:
            out.append((name, "", "proposed"))
    return out


def old_verdict(name, raw_text, book):
    """What the old rules would have said about a name.

    The old rule filter is used unchanged, so the baseline is the rules
    the corpus was actually built with.  The old verbatim check ran per
    chapter; here it runs over the whole book, which is the more
    permissive reading, so the baseline does not overstate the old
    rules' mistakes.
    """
    if not raw_text.contains(name):
        return "reject", "not_verbatim"
    reason = old_terms.rule_filter(name)
    if reason:
        return "reject", reason
    return "admit", ""


def _stable(rows):
    """The rows in a fixed order, so a rerun writes the same bytes."""
    return sorted(rows, key=lambda row: (row.get("book", ""),
                                       row.get("term", "")))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-root", required=True)
    parser.add_argument("--rule-ceiling", type=float,
                        default=DEFAULT_RULE_CEILING)
    parser.add_argument("--total-ceiling", type=float,
                        default=DEFAULT_TOTAL_CEILING)
    parser.add_argument("--sample", type=int, default=60)
    parser.add_argument("--write-baseline", action="store_true",
                        help="store the per-rule shares as the drift baseline")
    args = parser.parse_args(argv)

    corpus = args.corpus_root
    out_dir = os.path.join(corpus, "index", "admission")
    cache = read_jsonl(os.path.join(corpus, "index", "cache", "terms.jsonl"))
    if not cache:
        print("no cached names at index/cache/terms.jsonl - run make_terms.py")
        return 1

    gold = collections.defaultdict(set)
    attested = collections.defaultdict(set)
    for row in read_jsonl(os.path.join(corpus, "index", "gold", "terms.jsonl")):
        book = row.get("book", "")
        phrase = admission.fold(row.get("term", ""))
        gold[book].add(phrase)
        # the licence is asked about a token, so the tokens of the gold
        # terms are attested too: "g factor" licenses the "g"
        for token in admission.fold_tokens(row.get("term", "")):
            attested[book].add(token)
    exceptions = collections.defaultdict(set)
    for row in read_jsonl(os.path.join(corpus, "index", "gold",
                                       "exceptions.jsonl")):
        exceptions[row.get("book", "")].add(admission.fold(row.get("term", "")))
    exempt = read_json(os.path.join(out_dir, "exemptions.json"), {})
    ceiling = dict(exempt)

    books = sorted({r.get("book", "") for r in cache if r.get("book")})
    raw_texts, texts, captions, profiles = {}, {}, {}, {}
    for book in books:
        raw, folded = book_text(corpus, book)
        raw_texts[book] = OldText(raw)
        texts[book] = folded
        captions[book] = caption_text(corpus, book)
        profiles[book] = admission.profile_for(
            book, "law" if book in LAW_BOOKS else "prose")

    new_kills = collections.Counter()
    old_kills = collections.Counter()
    tiers = collections.Counter()
    rescued, dropped, held = [], [], []
    per_book = collections.defaultdict(
        lambda: {"names": 0, "old_admitted": 0, "old_rejected": 0,
                 "new_admitted": 0, "new_quarantined": 0, "new_rejected": 0})
    admitted_names = collections.defaultdict(set)
    decisions = collections.defaultdict(dict)
    unique = set()
    total = 0

    for record in cache:
        book = record.get("book", "")
        profile = profiles.get(book, admission.PROSE)
        book_attested = frozenset(attested.get(book, set()))
        index_terms = frozenset(gold.get(book, frozenset()))
        text = texts.get(book)
        caption = captions.get(book)
        raw = raw_texts.get(book)
        for name, old_reason, old_state in names_of(record):
            total += 1
            key = (book, admission.fold(name))
            if key in unique:
                continue
            unique.add(key)
            stats = per_book[book]
            stats["names"] += 1
            stats["old_" + old_state] += 1

            old_v, old_r = old_verdict(name, raw, book)
            if old_v == "reject":
                old_kills[old_r] += 1
            else:
                old_kills[""] += 1

            decision = admission.admit(name, profile=profile,
                                       attested=book_attested, book_text=text,
                                       caption_text=caption,
                                       index_terms=index_terms)
            verdict = decision["verdict"]
            rule = decision["rule"]
            decisions[book][name] = {"verdict": verdict, "rule": rule}
            tiers[verdict] += 1
            if verdict == admission.ADMIT:
                stats["new_admitted"] += 1
                admitted_names[book].add(name)
                new_kills[""] += 1
                if old_v == "reject":
                    rescued.append({"book": book, "name": name,
                                    "old_reason": old_r})
            elif verdict == admission.QUARANTINE:
                stats["new_quarantined"] += 1
                new_kills[rule] += 1
                held.append({"book": book, "name": name, "rule": rule,
                             "reason": decision["reason"]})
            else:
                stats["new_rejected"] += 1
                new_kills[rule] += 1
                if old_v == "admit":
                    dropped.append({"book": book, "name": name, "rule": rule,
                                    "reason": decision["reason"]})

    # the gold check, and the baseline: what the old rules did to the
    # same gold terms
    gold_rejected = []
    gold_old_rejected = []
    gold_held = []
    gold_new_admitted = 0
    for book, terms in gold.items():
        profile = profiles.get(book, admission.PROSE)
        text = texts.get(book)
        caption = captions.get(book)
        raw = raw_texts.get(book)
        for term in terms:
            decision = admission.admit(term, profile=profile,
                                       attested=frozenset(
                                           admission.fold_tokens(term)) | {term},
                                       book_text=text, caption_text=caption,
                                       index_terms=frozenset(terms))
            if decision["verdict"] == admission.ADMIT:
                gold_new_admitted += 1
            elif decision["verdict"] == admission.QUARANTINE:
                gold_held.append({"book": book, "term": term,
                                  "rule": decision["rule"],
                                  "reason": decision["reason"]})
            elif term not in exceptions.get(book, set()):
                gold_rejected.append({"book": book, "term": term,
                                      "rule": decision["rule"],
                                      "reason": decision["reason"]})
            old_v, old_r = old_verdict(term, raw, book)
            if old_v == "reject":
                gold_old_rejected.append({"book": book, "term": term,
                                          "reason": old_r})

    # the alarms: a ceiling per rule, a drift from the baseline, and a
    # ceiling for all the rules together
    baseline = read_json(os.path.join(out_dir, "baseline.json"), {})
    alarms = []
    for rule, count in sorted(new_kills.items()):
        if not rule or count == 0:
            continue
        share = count / float(total) if total else 0.0
        limit = ceiling.get(rule, args.rule_ceiling)
        if share > limit:
            alarms.append({"kind": "ceiling", "rule": rule, "share":
                           round(share, 4), "limit": limit,
                           "names": count})
        base = baseline.get(rule)
        if base:
            moved = share / base if base else 0.0
            if (moved > DRIFT_FACTOR or moved < 1.0 / DRIFT_FACTOR) \
                    and abs(share - base) > DRIFT_FLOOR:
                alarms.append({"kind": "drift", "rule": rule, "share":
                               round(share, 4), "baseline": base,
                               "names": count})
    killed = sum(v for k, v in new_kills.items() if k)
    total_share = killed / float(total) if total else 0.0
    if total_share > args.total_ceiling:
        alarms.append({"kind": "total", "rule": "all", "share":
                       round(total_share, 4), "limit": args.total_ceiling,
                       "names": killed})

    report = {
        "rules_version": admission.RULES_VERSION,
        "names_replayed": total,
        "unique_names": len(unique),
        "tiers": dict(tiers),
        "rescued": len(rescued),
        "dropped": len(dropped),
        "quarantined": len(held),
        "gold_terms": sum(len(v) for v in gold.values()),
        "gold_admitted_by_the_new_rules": gold_new_admitted,
        "gold_rejected_by_the_new_rules": len(gold_rejected),
        "gold_rejected_by_the_old_rules": len(gold_old_rejected),
        "gold_held_for_a_person": len(gold_held),
        "new_kills_by_rule": dict(sorted(new_kills.items(),
                                         key=lambda kv: -kv[1])),
        "old_kills_by_reason": dict(sorted(old_kills.items(),
                                           key=lambda kv: -kv[1])),
        "rule_ceiling": args.rule_ceiling,
        "total_ceiling": args.total_ceiling,
        "total_kill_share": round(total_share, 4),
        "alarms": alarms,
        "per_book": {book: dict(stats) for book, stats in sorted(per_book.items())},
        "law_vs_prose": {
            "law": sum(s["names"] for b, s in per_book.items() if b in LAW_BOOKS),
            "prose": sum(s["names"] for b, s in per_book.items() if b not in LAW_BOOKS),
        },
    }

    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(os.path.join(out_dir, "admitted"), exist_ok=True)
    with open(os.path.join(out_dir, "replay.json"), "w", encoding="utf-8") as handle:
        json.dump(report, handle, indent=1, ensure_ascii=False)
    with open(os.path.join(out_dir, "quarantine.jsonl"), "w", encoding="utf-8") as handle:
        for row in held:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    with open(os.path.join(out_dir, "gold-rejected.jsonl"), "w", encoding="utf-8") as handle:
        for row in gold_rejected:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    # the rows are sorted, so that a run over the same gold set writes
    # the same bytes: a replay that reorders its own output leaves the
    # corpus dirty every time the gold set changes
    with open(os.path.join(out_dir, "gold-held.jsonl"), "w", encoding="utf-8") as handle:
        for row in _stable(gold_held):
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    with open(os.path.join(out_dir, "gold-old-rejected.jsonl"), "w", encoding="utf-8") as handle:
        for row in _stable(gold_old_rejected):
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    os.makedirs(os.path.join(out_dir, "decisions"), exist_ok=True)
    for book, rows in decisions.items():
        with open(os.path.join(out_dir, "decisions", book + ".jsonl"), "w",
                  encoding="utf-8") as handle:
            for name in sorted(rows):
                handle.write(json.dumps({"label": name,
                                         "verdict": rows[name]["verdict"],
                                         "rule": rows[name]["rule"]},
                                        ensure_ascii=False) + "\n")
    for book, names in admitted_names.items():
        with open(os.path.join(out_dir, "admitted", book + ".jsonl"), "w",
                  encoding="utf-8") as handle:
            for name in sorted(names):
                handle.write(json.dumps({"book": book, "term": name},
                                        ensure_ascii=False) + "\n")
    sample = rescued[:args.sample] + dropped[:args.sample] \
        + held[:args.sample] + gold_rejected[:args.sample]
    with open(os.path.join(out_dir, "review-sample.jsonl"), "w", encoding="utf-8") as handle:
        for row in sample:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    if args.write_baseline:
        with open(os.path.join(out_dir, "baseline.json"), "w", encoding="utf-8") as handle:
            json.dump({rule: (count / float(total) if total else 0.0)
                       for rule, count in new_kills.items() if rule},
                      handle, indent=1)

    print("names replayed            %d" % total)
    print("tiers: admit %d, quarantine %d, reject %d"
          % (tiers[admission.ADMIT], tiers[admission.QUARANTINE],
             tiers[admission.REJECT]))
    print("rescued (old reject, new admit)   %d" % len(rescued))
    print("dropped (old admit, new reject)   %d" % len(dropped))
    print("gold terms                %d" % report["gold_terms"])
    print("gold rejected by the OLD rules     %d" % len(gold_old_rejected))
    print("gold held (quarantined) by the NEW rules %d" % len(gold_held))
    print("gold rejected by the NEW rules     %d" % len(gold_rejected))
    print("total kill share          %.2f%%" % (total_share * 100))
    print("kills by rule:")
    for rule, count in sorted(new_kills.items(), key=lambda kv: -kv[1]):
        share = (count / float(total) * 100) if total else 0
        print("  %-24s %7d  %5.2f%%" % (rule or "(admitted)", count, share))
    if alarms:
        print("ALARMS (a review, not a stop):")
        for alarm in alarms:
            print("  %-8s %-24s %.2f%% (limit %.2f%%)"
                  % (alarm["kind"], alarm["rule"], alarm["share"] * 100,
                     alarm.get("limit", 0) * 100))
    if gold_rejected:
        print("GOLD FAILURES:")
        for row in gold_rejected[:20]:
            print("  %-24s %-40s %s" % (row["book"], row["term"][:40], row["rule"]))
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
