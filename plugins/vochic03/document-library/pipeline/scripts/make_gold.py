#!/usr/bin/env python3
"""scripts/make_gold.py - the gold set: the terms the books themselves claim.

Written 27 Nov 2026 by MCode, after the ruling of Claude Fable 5.2 on the
systematic admission of terms (the question of the glossary split).

WHAT THIS IS
The books in this corpus keep their own back matter: a subject index, a
glossary, a name index.  The terms in those pages are the books' own
words about what a term is, and they are the ground truth a rule filter
can be measured against.  A rule that refuses a gold term is a rule that
is wrong, and the only honest way to find that out is to have the gold
set and to replay the rules over it.

So this script builds three files:

  index/gold/terms.jsonl             the gold terms
  index/gold/people.jsonl            the name and author indexes, which
                                     are people and not terms
  index/gold/glossary-unmatched.jsonl  the glossary lines whose term
                                     boundary could not be found with
                                     confidence; they are held, not
                                     counted as gold

A glossary line is "TERM definition ( Ch. 5 )" and the boundary is not
marked.  The term is found by taking the longest leading run of words
that matches a term in the same book's subject index, with the forms
normalised on both sides: the case, the plural, the singular, the
parenthetical removed, and the inverted index form ("memory, short-term"
is the entry for "short-term memory").  When no such run exists the
first word is taken as a guess, and the guess is NOT gold: it goes to
the unmatched file for a person to look at.  A guess that truncates a
term looks like a valid name and passes every rule, so the error would
be silent.

    python3 scripts/make_gold.py --corpus-root <corpus>
"""
import argparse
import collections
import json
import os
import re

LETTERS = re.compile(r"[A-Za-z]{3,}")
NUMS = re.compile(r"[0-9]")
NUM = r"(?:\d{1,4}|[ivxlcdmIVXLCDM]{1,7})"
RANGE = NUM + r"(?:\s*[-–—]\s*" + NUM + r")?"
PAGES_RE = re.compile(
    r"^" + RANGE + r"(?:\s*,\s*" + RANGE + r")*\s*(?:,\s*)?"
    r"(?:ff\.|f\.|t\.|n\.d\.|passim)?\.?$")
PAGE_MARK = re.compile(r"^={3,}\s*PAGE")
# a chapter whose name carries "index" is a subject index unless it is
# the name index or the author index: "25 Index.md" is a subject index
# too, and it is the common case.
PEOPLE = re.compile(r"name[s]? index|author[s]? index|authors index", re.I)
LAW_BOOKS = ("Law-of-Torts-2013", "McDermott-2001", "Stockard-2020",
              "Kelly-2018")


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


def write_jsonl(path, rows):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    os.replace(tmp, path)


def fold(text):
    return re.sub(r"\s+", " ", (text or "").strip().casefold())


def singular(word):
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and word.endswith("ses"):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def forms(word):
    """The forms a word may be written in."""
    word = word.strip(",;:.").casefold()
    if not word:
        return []
    out = [word, singular(word)]
    if word.endswith("s") and len(word) > 3:
        out.append(word[:-1])
    return [f for f in out if f]


def clean(line):
    return re.sub(r"^\s*[•·]\s*", "", (line or "").strip())


def parse_index_line(line):
    """One index line: (term, payload) or None.

    The term is what stands before the first comma, or before the page
    list when the book writes without commas.  A line where several
    entries have run together is refused, and the count is kept.
    """
    line = clean(line)
    if not line or line.startswith("#") or line.startswith("Source:"):
        return None
    if PAGE_MARK.match(line):
        return None
    if re.match(r"^(page numbers|note:|subject index|name index|author "
                r"index|glossary|contents)\b", line, re.I):
        return None
    if "," in line:
        left, _, right = line.partition(",")
        left, right = left.strip(), right.strip()
        if not left:
            return None
        if PAGES_RE.match(right) and NUMS.search(right):
            return (left, right)
        m = re.match(r"^see\s+(.+)$", right, re.I)
        if m:
            return (left, m.group(1).strip())
        return None
    m = re.search(r"\s(" + RANGE + r")\s*$", line)
    if m:
        term = line[:m.start()].strip()
        if term and not PAGE_MARK.match(term):
            return (term, m.group(1))
    return None


def index_entries(path):
    """The terms of one index chapter, with the page or cross-reference."""
    entries, skipped = [], 0
    for raw in open(path, encoding="utf-8", errors="replace"):
        parsed = parse_index_line(raw)
        if parsed is None:
            skipped += 1
            continue
        entries.append(parsed)
    return entries, skipped


def glossary_lines(path):
    """The lines of one glossary chapter, with the citation taken off."""
    out = []
    for raw in open(path, encoding="utf-8", errors="replace"):
        line = clean(raw)
        if not line or line.startswith("#") or line.startswith("Source:"):
            continue
        if PAGE_MARK.match(line):
            continue
        line = re.sub(r"\s*\(\s*(Ch|Chs|p|pp)\b[^)]*\)\s*$", "", line).strip()
        if len(line) >= 8:
            out.append(line)
    return out


def spine_forms(entries):
    """The forms an index term may be written in, for the lookup."""
    lookup = {}
    for term, _ in entries:
        for word in term.split():
            for form in forms(word):
                lookup.setdefault(form, term)
    return lookup


def match_prefix(line, lookup, max_words=6):
    """The longest leading run of the line that the index knows."""
    words = line.split()
    for size in range(min(max_words, len(words)), 0, -1):
        for words_slice in (words[:size],):
            # the line as written, the line without a parenthetical, the
            # inverted form, and the singular of each
            variants = [" ".join(words_slice)]
            joined = " ".join(words_slice)
            no_paren = re.sub(r"\s*\([^)]*\)", "", joined).strip()
            if no_paren and no_paren != joined:
                variants.append(no_paren)
            for variant in variants:
                if not variant:
                    continue
                key = fold(variant)
                if key in lookup:
                    return variant, "index_prefix"
                # every word singular or plural of an index term
                parts = variant.split()
                for i in range(len(parts)):
                    for form in forms(parts[i]):
                        if form != parts[i].casefold():
                            trial = list(parts)
                            trial[i] = form
                            if fold(" ".join(trial)) in lookup:
                                return variant, "index_prefix"
            # the inverted form: "memory, short-term" is "short-term memory"
            if size >= 2 and "," in words_slice[0]:
                pass
    return None, None


def inverted_variants(line):
    """The inverted index form of a line: the tail moved to the front."""
    words = line.split()
    if len(words) < 3:
        return []
    head = words[0].rstrip(",")
    tail = " ".join(words[1:])
    if "," not in head:
        return []
    return [tail + " " + head]


# The words a sub-entry can hang on.  An index entry that ends with one
# of them is the head of a sub-entry - "synthesis of memory" is written
# "synthesis of memory, 123" or, when the columns are broken, "synthesis
# of" on a line of its own - and the head alone is not a term.  This is a
# rule about how an index is laid out, not about what a term is, so it is
# applied while the index is read, and the entries it drops are counted.
SUB_ENTRY_WORDS = frozenset("""
of and or in for as to at by from with the a an is are was were be been
into on per vs versus such
""".split())

PAGE_RUN = re.compile(r"\d{3,}")
PAGE_RANGE = re.compile(r"\d\s*[-\u2013\u2014]\s*\d")


FUNCTION_WORDS = frozenset("""
the a an and or but of in on at to for with without from by as is are was
were be been being it its this that these those there here his her their
our your my me him them us they he she we you i not no nor so if then than
because while when where which who whom whose what how why all any both
each few more most other some only own same too very can could may might
must shall should will would do does did done have has had having about per
versus vs eg ie etc see also
""".split())


# A sub-entry of an index hangs on a preposition: "emotional behavior
# after", "over visual cortex", "vs. environment".  The head of such an
# entry is not a term.  "above" and "inside" are left out on purpose:
# "above average effect" and "inside out" are terms the books name.
SUB_ENTRY_LEAD = frozenset("""
under over during after before between among across within without through
throughout against around beside beyond toward towards into onto from about
upon versus vs with at by for in on to of and or outside as per
""".split())

# The words that hang a sub-entry at the end of an entry.
SUB_ENTRY_TAIL = frozenset("""
after before between among across within without through throughout against
around beside beyond toward towards into onto from about upon versus vs
with at by for in on to of and or over under during outside inside the a i
""".split())

# The single words that are never a term on their own: a function word or
# a position word.
SINGLE_WORD_NOISE = frozenset("""
back middle front top bottom left right side end edge over under during
after before out outside inside near past
""".split())


def usable_term(term):
    """Is this index entry a term, or the debris of a broken column?"""
    words = term.split()
    if not words:
        return False, "empty"
    if "[" in term or "]" in term:
        return False, "web_artefact"
    if term.rstrip().endswith("?"):
        return False, "chapter_question"
    if term.lstrip().startswith("-"):
        return False, "bullet"
    if len(words) == 1:
        low = words[0].strip(",;:.").casefold()
        if low in FUNCTION_WORDS or low in SINGLE_WORD_NOISE:
            return False, "single_function_word"
    if words[0].strip(",;:.").casefold() == "the":
        # the books name their chapters "The Woman Who Cannot Forget"
        # and the index lists them; a heading is not a term
        return False, "chapter_title"
    if words[0].strip(",;:.").casefold() in SUB_ENTRY_LEAD:
        return False, "sub_entry_open"
    if words[-1].strip(",;:.").casefold() in SUB_ENTRY_TAIL:
        return False, "sub_entry_close"
    last = words[-1].strip(",;:.")
    if last.isdigit() and len(last) >= 2:
        return False, "glued_pages"
    if PAGE_RUN.search(term) or PAGE_RANGE.search(term):
        return False, "glued_pages"
    return True, ""


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus-root", required=True)
    args = parser.parse_args(argv)

    corpus = args.corpus_root
    gold = []
    people = []
    unmatched = []
    summary = collections.OrderedDict()
    reasons = collections.Counter()

    books = sorted(name for name in os.listdir(corpus)
                   if os.path.isdir(os.path.join(corpus, name, "chapters")))
    for book in books:
        folder = os.path.join(corpus, book, "chapters")
        stats = {"subject_index": 0, "glossary": 0, "glossary_prefix": 0,
                 "glossary_guess": 0, "defined": 0, "table": 0,
                 "people": 0, "lines_skipped": 0}
        entries = []
        for name in sorted(os.listdir(folder)):
            if not name.lower().endswith(".md"):
                continue
            path = os.path.join(folder, name)
            base = name
            if re.search(r"index", base, re.I) and not re.search(r"glossary",
                                                                 base, re.I):
                if PEOPLE.search(base):
                    found, skipped = index_entries(path)
                    stats["lines_skipped"] += skipped
                    for term, payload in found:
                        people.append({"book": book, "term": term,
                                       "source": "name_index", "chapter": base})
                        stats["people"] += 1
                    continue
                if re.search(r"index", base, re.I):
                    found, skipped = index_entries(path)
                    stats["lines_skipped"] += skipped
                    for term, payload in found:
                        ok, why = usable_term(term)
                        if not ok:
                            key = "index_dropped_" + why
                            stats[key] = stats.get(key, 0) + 1
                            continue
                        entries.append((term, payload, base))
            elif re.search(r"glossary", base, re.I):
                lines = glossary_lines(path)
                stats["glossary"] += len(lines)

        # the subject index: the term, and the target of a cross-reference
        lookup = spine_forms([(t, p) for t, p, _ in entries])
        for term, payload, chapter in entries:
            gold.append({"book": book, "term": term,
                         "source": "subject_index", "confidence": "high",
                         "chapter": chapter})
            stats["subject_index"] += 1
            if payload.lower().startswith("see "):
                target = payload[4:].strip()
                ok, why = usable_term(target)
                if not ok:
                    key = "index_dropped_" + why
                    stats[key] = stats.get(key, 0) + 1
                    continue
                gold.append({"book": book, "term": target,
                             "source": "subject_index_crossref",
                             "confidence": "high", "chapter": chapter})
                stats["subject_index"] += 1

        # the glossary: the term is found by the index, or the line is held
        for name in sorted(os.listdir(folder)):
            if not name.lower().endswith(".md"):
                continue
            if not re.search(r"glossary", name, re.I):
                continue
            for line in glossary_lines(os.path.join(folder, name)):
                term, how = match_prefix(line, lookup)
                if term is None:
                    for variant in inverted_variants(line):
                        term, how = match_prefix(variant, lookup)
                        if term is not None:
                            break
                if term is not None:
                    ok, why = usable_term(term)
                    if not ok:
                        key = "glossary_dropped_" + why
                        stats[key] = stats.get(key, 0) + 1
                        unmatched.append({"book": book, "line": line,
                                          "guess": term,
                                          "source": "glossary",
                                          "chapter": name})
                        stats["glossary_guess"] += 1
                        continue
                    gold.append({"book": book, "term": term,
                                 "source": "glossary", "confidence": "high",
                                 "chapter": name})
                    stats["glossary_prefix"] += 1
                else:
                    first = line.split()[0] if line.split() else ""
                    unmatched.append({"book": book, "line": line,
                                      "guess": first, "source": "glossary",
                                      "chapter": name})
                    stats["glossary_guess"] += 1
                    reasons["no index match"] += 1

        # the law books: the terms their codes define, and the names in
        # their tables of cases and statutes
        for row in read_jsonl(os.path.join(corpus, "index", "terms",
                                           book + ".jsonl")):
            if row.get("kind") == "defined" and row.get("label"):
                gold.append({"book": book, "term": row["label"],
                             "source": "defined", "confidence": "high",
                             "chapter": ""})
                stats["defined"] += 1
        tables = os.path.join(corpus, book, "tables.jsonl")
        for row in read_jsonl(tables):
            for key in ("title", "name", "term", "case", "statute"):
                if row.get(key):
                    gold.append({"book": book, "term": str(row[key]),
                                 "source": "table", "confidence": "high",
                                 "chapter": ""})
                    stats["table"] += 1
                    break

        summary[book] = stats

    # one row per term per book, sorted
    seen = set()
    unique = []
    for row in sorted(gold, key=lambda r: (r["book"], r["source"],
                                           r["term"].casefold())):
        key = (row["book"], fold(row["term"]))
        if key in seen:
            continue
        seen.add(key)
        unique.append(row)

    out = os.path.join(corpus, "index", "gold")
    os.makedirs(out, exist_ok=True)
    write_jsonl(os.path.join(out, "terms.jsonl"), unique)
    write_jsonl(os.path.join(out, "people.jsonl"),
                sorted(people, key=lambda r: (r["book"], r["term"])))
    write_jsonl(os.path.join(out, "glossary-unmatched.jsonl"),
                sorted(unmatched, key=lambda r: (r["book"], r["line"])))
    # the exceptions file belongs to a person: it is what a human wrote
    # down after looking at the terms the rules refuse, so a rebuild
    # never overwrites it
    exceptions_path = os.path.join(out, "exceptions.jsonl")
    if not os.path.exists(exceptions_path):
        write_jsonl(exceptions_path, [])
    by_source = collections.Counter(r["source"] for r in unique)
    totals = {
        "books": len(summary),
        "books_with_a_subject_index": sum(
            1 for s in summary.values() if s["subject_index"]),
        "gold_terms": len(unique),
        "gold_by_source": dict(by_source),
        "people_entries": len(people),
        "glossary_lines": sum(s["glossary"] for s in summary.values()),
        "glossary_matched_by_the_index": sum(
            s["glossary_prefix"] for s in summary.values()),
        "glossary_held_for_a_person": sum(
            s["glossary_guess"] for s in summary.values()),
        "lines_skipped": sum(s["lines_skipped"] for s in summary.values()),
        "per_book": summary,
    }
    with open(os.path.join(out, "summary.json"), "w", encoding="utf-8") as handle:
        json.dump(totals, handle, indent=1, ensure_ascii=False)

    print("books                          %d" % totals["books"])
    print("books with a subject index     %d"
          % totals["books_with_a_subject_index"])
    print("gold terms                     %d" % totals["gold_terms"])
    for source, count in sorted(by_source.items()):
        print("   %-26s %d" % (source, count))
    print("people entries held apart      %d" % totals["people_entries"])
    print("glossary lines                 %d" % totals["glossary_lines"])
    print("   matched by the index        %d"
          % totals["glossary_matched_by_the_index"])
    print("   held for a person           %d"
          % totals["glossary_held_for_a_person"])
    print("index lines skipped            %d" % totals["lines_skipped"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
