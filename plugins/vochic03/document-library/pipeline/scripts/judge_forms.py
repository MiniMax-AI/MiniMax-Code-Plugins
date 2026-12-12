#!/usr/bin/env python3
"""scripts/judge_forms.py - the link stage, one call per term.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (brief 16).

The first version of this stage asked about PAIRS: two books, one term, one
question, is it the same sense.  That is the wrong shape.  "Amygdala" costs
153 calls to answer one question, and the question is not "are these two the
same?" but "how many senses does this word have across these eighteen
books?"  So the stage asks about the FORM: every book that has the term, in
the sentence the code found it in, and the model partitions the books by
sense.  The groups are the concepts.

The rule under all of it: THE MODEL PROPOSES, CODE PROVES.  The model
proposes the grouping; the code proves that every book in a group really
has the term, that every book appears once, and that the groups are written
down in a fixed order so the file is the same on every run.

    python3 scripts/judge_forms.py --corpus-root <corpus>

What it writes:

    index/links/forms.jsonl              the forms: one row per canonical form
    index/links/form-judgments.jsonl     the ledger: one row per form
    index/concepts.jsonl                 the concepts: the groups
    index/review.jsonl                   the books the model could not place
    index/manifest/link.jsonl            one row per form: key, status
"""
import argparse
import collections
import hashlib
import json
import os
import random
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus.judge import Judge  # noqa: E402
from book2corpus.pipeline import (CircuitBreaker, Ledger,  # noqa: E402
                                 Settings, hash_of)

# the most books one call may carry
MAX_BOOKS_PER_CALL = 20

# the passage a book is shown in the first place: the sentence that has
# the term, cut here.  A book whose passage shows no sense is asked again
# with the wide window, and only then is it unplaced.
EVIDENCE_NARROW = 300

# the passage a book is shown, and the window the judge reads it in.  The
# window is the one the blind readers are given, so that a read of the judge
# is a read of the same evidence: a judge that sees less cannot be measured
# against a reader that sees more.
EVIDENCE_WINDOW = 2000

# what an answer is assumed to cost: the measured mean of a link answer is
# 41 tokens and the measured worst is under 200, and the pre-flight must
# not be a guess
OUTPUT_TOKENS = 120

FORM_PROMPT = """You are given one term and every book in a corpus that uses it.

Book | the term as the book writes it | the passage the code found it in
%s

THE QUESTION: in how many different senses do these books use this term?

Every book gets one of three answers.

* The same sense as another book: put it in that group.
* A different sense from the others: put it in a group of its own.
* No sense at all: the passage does not show which sense the book means.

A passage that gives no sense is a contents line, a key-terms list, an index
entry, a heading with no sentence around it, or a passage that names the term
without using it.  Such a book is UNPLACED: it is not a sense of its own, and
it is not the same sense as anything either.  Do not group it and do not
separate it.

PLACING A BOOK.  Place a book only if the passage has a sentence that uses the
term and says what it is or does.  Write the gloss using words from the
passage.  Do not use what you already know about the term.  If the passage does
not support a gloss, the book is unplaced.

SAME SENSE OR DIFFERENT SENSE.  Two books use the term in different senses only
if their glosses cannot both describe the same thing.  If one book gives more
detail, stresses a different aspect, or uses a different example of the same
thing, that is the same sense.  Before you put a book in a group of its own,
write one line: "Book A means X, Book B means Y, and both cannot be true of one
thing."  If you cannot write that line, put the books in the same group.

Before you answer, say for each book in your own words what the sense is, from
that passage alone.  If you cannot write that gloss, the book is unplaced.

Answer with one JSON object and nothing else:
{"groups": [["Book A", "Book B"], ["Book C"]], "unplaced": ["Book D"], "why": {"Book D": "the passage is a contents line"}}

Use the book names exactly as they are given.  Every book appears exactly once:
in a group or in the unplaced list.
"""


def read_jsonl(path):
    """A file of objects, one a line."""
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def append_jsonl(path, row):
    """One row, on the disk, now."""
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
        fh.flush()
        os.fsync(fh.fileno())


def key_for(prompt, model):
    """The hash of the question: the same question is asked once."""
    return hashlib.sha256(prompt.encode("utf-8") + model.encode("utf-8")).hexdigest()


def book_title(corpus, book):
    """The book's own title, for the model."""
    manifest = os.path.join(corpus, book, "manifest.json")
    if os.path.exists(manifest):
        with open(manifest, encoding="utf-8") as fh:
            data = json.load(fh)
        found = (data.get("book") or {}).get("title")
        if found:
            return found
    return book


def blocks_of(form, corpus):
    """The books of a form, in chunks that share an anchor book.

    A form with many books is split, so that no call carries more than
    MAX_BOOKS_PER_CALL books.  The anchor book is in every chunk, so the
    chunks can be put back together.

    Every item carries the book's title as well as its key: the question
    shows the title, and the answer has to be read back to the key.
    """
    books = []
    for item in form["books"]:
        entry = dict(item)
        entry["title"] = book_title(corpus, item["book"])
        books.append(entry)
    if len(books) <= MAX_BOOKS_PER_CALL:
        return [books]
    anchor = books[0]
    chunks = []
    rest = books[1:]
    for start in range(0, len(rest), MAX_BOOKS_PER_CALL - 1):
        chunk = [anchor] + rest[start:start + MAX_BOOKS_PER_CALL - 1]
        chunks.append(chunk)
    return chunks


def prompt_for(form, chunk, corpus, must_place=None):
    """The question asked about one chunk of a form.

    When the model left books out, the question is asked again with those
    books named.  It is not told which group they belong to: it is told
    that it has to say.
    """
    lines = []
    for item in chunk:
        lines.append("%s | %s | %s"
                     % (book_title(corpus, item["book"]),
                        item["label"],
                        (item.get("use") or "not given")[:EVIDENCE_NARROW]))
    if must_place:
        lines.append("")
        lines.append("Every one of these books must appear in exactly one "
                     "group: %s." % ", ".join(must_place))
    return FORM_PROMPT % "\n".join(lines)


ESCALATE_PROMPT = """You are given one term and the books of a corpus that use it.

%s

The passage of some of these books was too short to show which sense they mean.
Here is each of those books with the same passage and more of it around the term.

Book | the term as the book writes it | the passage in full
%s

THE QUESTION: which of these books show a sense now?

* the same sense as the books already grouped here:
%s
  Put such a book in that group.
* a different sense from every other book: put it in a group of its own.
* still no sense: it stays unplaced, and say why.

PLACING A BOOK.  Place a book only if the passage has a sentence that uses the
term and says what it is or does.  Write the gloss using words from the
passage.  Do not use what you already know about the term.  If the passage does
not support a gloss, the book is unplaced.

SAME SENSE OR DIFFERENT SENSE.  Two books use the term in different senses only
if their glosses cannot both describe the same thing.  If one book gives more
detail, stresses a different aspect, or uses a different example of the same
thing, that is the same sense.  Before you put a book in a group of its own,
write one line: "Book A means X, Book B means Y, and both cannot be true of one
thing."  If you cannot write that line, put the books in the same group.

Answer with one JSON object and nothing else:
{"groups": [["Book A", "Book B"]], "unplaced": ["Book C"], "why": {"Book C": "the passage still gives no sense"}}
"""


def escalate_prompt(form, chunk, groups, unplaced, corpus):
    """The books whose narrow passage showed no sense, with more of it."""
    lines = []
    for item in chunk:
        if item.get("book") not in unplaced:
            continue
        wide = (item.get("wide") or "").strip()
        if not wide:
            wide = (item.get("use") or "not given")[:EVIDENCE_NARROW]
        lines.append("%s | %s | %s"
                     % (book_title(corpus, item["book"]), item["label"], wide))
    placed = []
    for group in groups:
        names = [book_title(corpus, book) for book in group]
        if names:
            placed.append("  " + ", ".join(names) + " (one sense)")
    if not placed:
        placed.append("  (no other book is placed yet)")
    return ESCALATE_PROMPT % ("The term is: %s" % form.get("canonical"),
                              "\n".join(lines), "\n".join(placed))


def forms_to_complete(rows, model=None, selector="manifest"):
    """The forms that have to be asked again, and the books with them.

    A form that left a book out, or whose escalated answer dropped a book,
    is asked again with that book named.  The rows are the rows the
    manifest carries, one for each form: the completion pass and the
    manifest read the same rows, so the two cannot disagree about which
    form has a hole.  A form this judge has already asked again is not
    asked a third time: an answer that keeps moving costs money and
    settles nothing.
    """
    if selector == "legacy":
        return forms_to_complete_legacy(rows)
    unplaced = {}
    dropped = {}
    asked_once = set()
    for row in rows:
        canonical = row.get("canonical")
        if not canonical:
            continue
        if row.get("retry"):
            # this form has already been asked again by this judge:
            # asking it a third time would cost money for an answer that
            # keeps moving
            if model is None or (row.get("model") or model) == model:
                asked_once.add(canonical)
            continue
        if row.get("left"):
            unplaced[canonical] = row["left"]
            continue
        escalated = row.get("escalated") or []
        if not escalated:
            continue
        # the wide window was asked for these books, and the second
        # answer may have dropped one of them: the answer then covers
        # fewer books than the form has, and the form would leave the
        # manifest.  The book is noticed here and the form is asked
        # again with it named.
        named = set()
        for group in row.get("groups") or []:
            named.update(group)
        named.update(row.get("unplaced") or {})
        gone = sorted(set(escalated) - named)
        if gone:
            dropped[canonical] = gone
    return unplaced, dropped, asked_once


def forms_to_complete_legacy(rows):
    """The completion pass of the first shape, kept for the switch.

    It reads the ledger in the order it was written and takes the first
    row it finds for a form, so an answer from another judge or another
    question can hide the row that answers the question now.  The
    selector "legacy" turns this on, and the test proves that the two
    paths agree wherever the old one could see the hole.
    """
    by_canonical = {}
    for row in rows:
        canonical = row.get("canonical")
        if canonical and canonical not in by_canonical:
            by_canonical[canonical] = row
    unplaced = {}
    dropped = {}
    asked_once = set()
    for canonical, row in sorted(by_canonical.items()):
        if row.get("retry"):
            # this form has already been asked again: asking it a third
            # time would cost money for an answer that keeps moving
            asked_once.add(canonical)
        elif row.get("left"):
            unplaced[canonical] = row["left"]
        elif row.get("escalated"):
            named = set()
            for group in row.get("groups") or []:
                named.update(group)
            named.update(row.get("unplaced") or {})
            gone = sorted(set(row.get("escalated") or []) - named)
            if gone:
                dropped[canonical] = gone
    return unplaced, dropped, asked_once


def merge_escalation(groups, escalation, escalated):
    """The escalated books join the groups the first pass made.

    A book the second answer put with a book that is already placed joins
    that group; a book it put on its own is a sense of its own; a book it
    left unplaced stays unplaced.
    """
    known = {}
    for index, group in enumerate(groups):
        for book in group:
            known[book] = index
    out = [list(group) for group in groups]
    for group in escalation:
        target = None
        for book in group:
            if book in known:
                target = known[book]
                break
        if target is None:
            out.append(list(group))
            continue
        for book in group:
            if book not in known and book in escalated:
                out[target].append(book)
    return [sorted(set(group)) for group in out]


def parse_groups(parsed, books):
    """The answer: the books, grouped by sense.

    The question shows a book by its title, so the answer names it by its
    title; a title is read back to the key the corpus uses.  A book the
    model left out, or put in two groups, is not guessed at: it goes to
    the review queue, where a person settles it.
    """
    if isinstance(parsed, str):
        import re
        match = re.search(r"\{.*\}", parsed or "", re.S)
        if not match:
            raise ValueError("the model wrote no object")
        parsed = json.loads(match.group(0))
    groups = parsed.get("groups")
    if not isinstance(groups, list):
        raise ValueError("the answer has no groups")
    keys = set(item["book"] for item in books)
    # the names a book may be answered by: its key, and its title
    aliases = {}
    for item in books:
        key = item["book"]
        aliases.setdefault(key, key)
        title = (item.get("title") or "").strip()
        if title:
            aliases.setdefault(title.casefold(), key)
    clean = []
    placed = set()
    extra = []
    for group in groups:
        if not isinstance(group, list):
            continue
        members = []
        for book in group:
            name = (book or "").strip()
            key = aliases.get(name) or aliases.get(name.casefold())
            if key is None:
                extra.append(book)
                continue
            if key in placed:
                # the model put this book in two groups: it is placed in
                # the first, and it is not counted twice
                continue
            placed.add(key)
            members.append(key)
        if members:
            clean.append(sorted(members))
    # the books the answer names as unplaced: the passage gave no sense, so
    # the book is neither a sense of its own nor the same sense as anything
    unplaced = {}
    why = parsed.get("why") or {}
    if not isinstance(why, dict):
        why = {}
    for name in parsed.get("unplaced") or []:
        key = aliases.get((name or "").strip())
        if key is None:
            key = aliases.get((name or "").strip().casefold())
        if key is None:
            extra.append(name)
            continue
        unplaced[key] = str(why.get(name) or why.get(key)
                             or "the passage gives no sense")[:200]
    left = sorted(keys - placed - set(unplaced))
    return clean, left, sorted(set(extra)), unplaced


def content_for(form, corpus, must=None):
    """The hash of the questions asked about a form.

    Two forms with the same books and the same evidence are the same
    question, and a form whose books or evidence changed is a
    different question.  The hash is what tells them apart.
    """
    questions = [prompt_for(form, chunk, corpus, must)
                 for chunk in blocks_of(form, corpus)]
    return hash_of("\n".join(questions))


def form_key(form, model):
    """The key of the question about a form: the same question, the same key."""
    return hash_of({"canonical": form["canonical"], "model": model,
                    "books": [item["book"] for item in form["books"]],
                    "content": form["_content"]})


def answers_this_form(row, form, corpus, groups=None, left=None):
    """True when the row answers the question the corpus is asking now.

    The row has to be about the same books and about the same
    question: the books the term is in, and the text the question
    shows.  A row without the hash of the question is taken on trust:
    it was written before the hash was kept, and it answered the
    question the corpus would ask.
    """
    if groups is None:
        groups = row.get("groups") or []
    if left is None:
        left = row.get("left") or []
    covered = set()
    for group in groups:
        covered.update(group)
    covered.update(left)
    # a book the answer names as unplaced is answered for: it is not a
    # sense, and not the same sense as anything, and the row says so
    covered.update(row.get("unplaced") or {})
    if covered != set(item["book"] for item in form["books"]):
        return False
    content = row.get("content")
    if not content:
        return True
    if content == form["_content"]:
        return True
    if left and content == content_for(form, corpus, left):
        return True
    # the retry asked the form again with the books it left out named,
    # so its question is the form with those books named, and the answer
    # may leave none of them out
    if row.get("retry"):
        named = set()
        for group in row.get("groups") or []:
            named.update(group)
        named.update(row.get("unplaced") or {})
        for book in sorted(named):
            if content == content_for(form, corpus, [book]):
                return True
    return False


def current_rows(history, forms, corpus, cache=None, model=None):
    """The rows that answer the questions the corpus is asking now.

    The ledger keeps the history: a row for another question is
    history, not an answer.  The rows are read in the order they were
    written, so the last answer to a form is the answer.  Every answer
    is read again with the parser of today, so a rule about the names
    does not stay in the index for ever.

    A row answered by another judge is history as well: the corpus is
    judged by one judge, and an answer from another model does not
    answer the question this corpus is asking.
    """
    by_canonical = {form["canonical"]: form for form in forms}
    decided = {}
    incomplete = {}
    for row in history:
        if model and row.get("model") and row.get("model") != model:
            # another judge answered this form: its answer is not the
            # answer this corpus is asking for
            continue
        form = by_canonical.get(row.get("canonical"))
        if form is None:
            continue
        if "_content" not in form:
            form["_content"] = content_for(form, corpus)
        groups = row.get("groups") or []
        left = row.get("left") or []
        extra = row.get("extra") or []
        fresh = reparse_row(row, form, corpus, cache) if cache else None
        if fresh is not None:
            groups = fresh["groups"]
            left = fresh["left"]
            extra = fresh["extra"]
        if not answers_this_form(row, form, corpus, groups=groups, left=left):
            continue
        entry = dict(row)
        entry["groups"] = groups
        entry["left"] = left
        entry["extra"] = extra
        if left:
            incomplete[row["canonical"]] = entry
        else:
            decided[row["canonical"]] = entry
    return decided, incomplete


def manifest_rows(history, forms, corpus, cache=None, model=None):
    """The rows the manifest carries, one for each form.

    The rows that answer the questions the corpus is asking now, with the
    form that has a complete answer ahead of the form that has not: a
    form that was asked again and got a complete answer is carried, and
    the form that is still short a book is carried as it is.  The
    completion pass reads this too, so the two cannot disagree about
    which form has a hole.
    """
    decided, incomplete = current_rows(history, forms, corpus, cache,
                                        model=model)
    latest = {}
    for canonical in sorted(decided):
        latest[canonical] = decided[canonical]
    for canonical in sorted(incomplete):
        latest.setdefault(canonical, incomplete[canonical])
    return latest


def read_cache(links):
    """The answers the judge has already paid for, by the question."""
    cache = {}
    for row in read_jsonl(os.path.join(links, "form-answers.jsonl")):
        key = row.get("key")
        if key:
            cache[key] = row
    return cache


def reparse_row(row, form, corpus, cache):
    """The row's answer, read again with the parser of today.

    The ledger keeps the decision and the cache keeps the evidence: the
    model said which books go together, and the parser says which book
    names it used.  When the parser changes, the answer is read again
    from the evidence, so a rule about the names does not stay in the
    index for ever.
    """
    if row.get("retry"):
        # the retry asked a different question, and the books it named
        # are not in the row: the row's own answer is what there is
        return None
    model = row.get("model") or ""
    groups = []
    left = []
    extra = []
    unplaced = {}
    for chunk in blocks_of(form, corpus):
        prompt = prompt_for(form, chunk, corpus)
        cached = cache.get(key_for(prompt, model))
        if not cached or not cached.get("ok"):
            return None
        answer = cached.get("answer")
        if not isinstance(answer, dict):
            return None
        try:
            found, missing, unknown, none_placed = parse_groups(answer, chunk)
        except Exception:
            return None
        for member in found:
            groups.append(member)
        left.extend(missing)
        extra.extend(unknown)
        unplaced.update(none_placed)
        if none_placed:
            # the run asked again with the wide window for the books that
            # showed no sense, and the second answer is merged into the
            # groups gathered so far, this chunk included.  The re-read has
            # to replay that, or the answer it derives covers fewer books
            # than the form has, and the form drops out of the manifest.
            escalated = set(none_placed)
            eprompt = escalate_prompt(form, chunk, groups, escalated, corpus)
            ecached = cache.get(key_for(eprompt, model))
            if not ecached or not ecached.get("ok"):
                # the escalated answer is missing: the row cannot be
                # re-derived, and saying so is better than a silent drop
                return None
            eanswer = ecached.get("answer")
            if not isinstance(eanswer, dict):
                return None
            try:
                efound, el, _eu, eunplaced = parse_groups(eanswer, chunk)
            except Exception:
                return None
            efound = [group for group in efound
                      if any(book in escalated for book in group)]
            groups = merge_escalation(groups, efound, escalated)
            # the books the second answer left out are books the answer did
            # not cover: they go to the review queue, and the completion
            # pass asks the form again with them named.  Dropping them here
            # loses the book from the manifest, and the form drops with it.
            left.extend(book for book in el if book in escalated)
            for book in escalated:
                unplaced.pop(book, None)
            for book, reason in (eunplaced or {}).items():
                if book in escalated:
                    unplaced[book] = reason
    return {"groups": groups, "left": sorted(set(left)),
            "extra": sorted(set(extra)), "unplaced": unplaced}


def main(argv=None):
    ap = argparse.ArgumentParser(prog="judge_forms.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--jobs", type=int, default=0,
                    help="how many forms to ask at once")
    ap.add_argument("--model", default="")
    ap.add_argument("--strong-model", default="")
    ap.add_argument("--batch", action="store_true",
                    help="ask every form as one batch job instead of one at a time")
    ap.add_argument("--pilot", action="store_true")
    ap.add_argument("--plain", action="store_true",
                    help="the pilot samples the corpus evenly, with nothing"
                         "chosen for it")
    ap.add_argument("--sample-offset", type=int, default=0,
                    help="move the sample, so a second pilot is a fresh one")
    ap.add_argument("--seed", type=int, default=20261127,
                    help="the seed of the draw, so the sample can be drawn again")
    ap.add_argument("--exclude-sample", default="",
                    help="a manifest whose sample is left out of the draw")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    settings = Settings()
    index_settings = settings.get("index") or {}
    prices = settings["money"]["prices"]
    model = args.model or index_settings.get("link_model", "gemini-3.8-flash")
    strong_model = args.strong_model or index_settings.get("strong_model",
                                                            "gemini-3.8-flash")
    allocation = index_settings.get("link_cap_usd", 1.4)
    preflight = index_settings.get("link_preflight_usd", 1.05)
    if allocation is None or preflight is None:
        # a stage with no cap is stopped before the first call
        print("REFUSED: the link stage has no money cap. A stage that has not")
        print("        been given a cap is stopped before the first call.")
        return 2
    allocation = float(allocation)
    preflight = float(preflight)
    corpus = args.corpus_root
    links = os.path.join(corpus, "index", "links")

    forms = read_jsonl(os.path.join(links, "forms.jsonl"))
    forms = [form for form in forms if len(form.get("books") or []) > 1]
    if args.limit:
        forms = forms[:args.limit]
    if args.dry_run:
        # what the run would cost: a question the cache already holds
        # is free, and the rest is a call
        for form in forms:
            form["_content"] = content_for(form, corpus)
            form["key"] = form_key(form, model)
        history = read_jsonl(os.path.join(links, "form-judgments.jsonl"))
        decided, _incomplete = current_rows(history, forms, corpus, model=model)
        known = set(row["key"] for row in history)
        paid = set(row.get("key") for row in
                   read_jsonl(os.path.join(links, "form-answers.jsonl")))
        to_ask = 0
        fresh = 0
        cached = 0
        prompt_tokens = 0
        for form in forms:
            if form["canonical"] in decided or form["key"] in known:
                continue
            to_ask += 1
            for chunk in blocks_of(form, corpus):
                prompt = prompt_for(form, chunk, corpus)
                if key_for(prompt, model) in paid:
                    cached += 1
                    continue
                fresh += 1
                prompt_tokens += len(prompt) // 4
        price = prices.get(model) or {}
        estimate = (prompt_tokens * price.get("in", 0.0)
                    + fresh * OUTPUT_TOKENS * price.get("out", 0.0))
        print("forms: %d | to ask: %d | fresh calls: %d | already paid: %d"
              % (len(forms), to_ask, fresh, cached))
        print("estimated $%.4f of the $%.2f pre-flight line and the $%.2f cap"
              % (estimate, preflight, allocation))
        return 0

    judge_settings = dict(settings["judge"])
    judge_settings["model"] = model
    # the door the link stage is asked through.  Empty means the model name
    # decides, which is how the corpus has always been judged.  The model
    # keeps its name whatever the door is, so an answer the corpus already
    # paid for still answers the question it was asked.
    judge_settings["route"] = index_settings.get("link_judge_route", "")
    # the widest forms make the model think, and thinking is spent out of
    # the same budget as the answer
    judge_settings["max_output_tokens"] = int(index_settings.get(
        "link_max_output_tokens", 2048))
    ledger = Ledger(prices)
    breaker = CircuitBreaker(judge_settings)
    judge = Judge(judge_settings, ledger, breaker,
                  cache_path=os.path.join(links, "form-answers.jsonl"))
    strong_settings = dict(judge_settings)
    strong_settings["model"] = strong_model
    strong_settings["route"] = index_settings.get(
        "link_strong_judge_route", index_settings.get("link_judge_route", ""))
    # a model that thinks spends its output on the thinking, so it
    # needs more room than the cheap one
    strong_settings["max_output_tokens"] = int(
        index_settings.get("strong_max_output_tokens", 8192))
    # the strong judge spends from the same ledger, so the cap covers
    # both, and it keeps its own answers, so a pilot that is run again
    # does not pay for the same question twice
    strong_judge = Judge(strong_settings, ledger,
                         CircuitBreaker(strong_settings),
                         cache_path=os.path.join(links,
                                                 "form-answers-strong.jsonl"))

    if args.pilot:
        history = read_jsonl(os.path.join(links, "form-judgments.jsonl"))
        rows = {}
        for row in history:
            rows[row["canonical"]] = row
        cap = float(index_settings.get("pilot_cap_usd", 2.0))
        exclude = set()
        if args.exclude_sample and os.path.exists(args.exclude_sample):
            with open(args.exclude_sample, encoding="utf-8") as fh:
                exclude = set(json.load(fh).get("sample") or [])
        return run_pilot(forms, judge, strong_judge, model, strong_model,
                         corpus, rows=rows, ledger=ledger, cap=cap,
                         plain=args.plain, offset=args.sample_offset,
                         seed=args.seed, exclude=exclude,
                         rule=index_settings.get("pilot") or {})

    ledger_path = os.path.join(links, "form-judgments.jsonl")
    # the ledger in the order it was written: the history is what says
    # which answer came last
    history = read_jsonl(ledger_path)
    known = {}
    for row in history:
        known[row["key"]] = row

    lock = threading.Lock()
    max_call_cost = [0.0]
    state = {"asked": 0, "reused": 0}
    asked = set()
    # the forms that got no answer: a failed call is missing data,
    # not a verdict, and a form with no answer is not decided
    missing = []

    def ask(form):
        """One form: the books, grouped by sense."""
        groups = []
        left = []
        extra = []
        unplaced = {}
        escalated_books = set()
        calls = 0
        tokens_in = 0
        tokens_out = 0
        failed = False
        questions = []
        for chunk in blocks_of(form, corpus):
            prompt = prompt_for(form, chunk, corpus)
            questions.append(prompt)
            key = key_for(prompt, model)
            result = judge.text(prompt, key, model)
            calls += 1
            tokens_in += result.get("tokens_in", 0)
            tokens_out += result.get("tokens_out", 0)
            answer = result.get("answer")
            if not isinstance(answer, dict) or not isinstance(answer.get("groups"), list):
                # the model wrote something else: the call is missing data,
                # not a verdict, and this form is not decided
                failed = True
                break
            try:
                found, missing, unknown, none_placed = parse_groups(answer, chunk)
            except Exception:
                found, missing, unknown, none_placed = [], [], [], {}
            for member in found:
                groups.append(member)
            left.extend(missing)
            extra.extend(unknown)
            unplaced.update(none_placed)
            if none_placed:
                # the passage was too short to show a sense: ask again with
                # more of it around the term, and only then is the book
                # unplaced.  One rule, applied the same way to every form.
                escalated = set(none_placed)
                eprompt = escalate_prompt(form, chunk, groups, escalated,
                                         corpus)
                questions.append(eprompt)
                eresult = judge.text(eprompt, key_for(eprompt, model), model)
                calls += 1
                tokens_in += eresult.get("tokens_in", 0)
                tokens_out += eresult.get("tokens_out", 0)
                eanswer = eresult.get("answer")
                if not isinstance(eanswer, dict):
                    # the second question was not answered: the form is
                    # not decided, and the run says so
                    failed = True
                    break
                try:
                    efound, _el, _eu, eunplaced = parse_groups(eanswer, chunk)
                except Exception:
                    efound, eunplaced = [], {}
                efound = [group for group in efound
                          if any(book in escalated for book in group)]
                groups = merge_escalation(groups, efound, escalated)
                for book in escalated:
                    unplaced.pop(book, None)
                for book, reason in (eunplaced or {}).items():
                    if book in escalated:
                        unplaced[book] = reason
                escalated_books.update(escalated)
        out = {"groups": groups, "left": sorted(set(left)),
               "extra": sorted(set(extra)), "unplaced": unplaced,
               "escalated": sorted(escalated_books),
               "failed": failed,
               "calls": calls, "tokens_in": tokens_in, "tokens_out": tokens_out}
        price = prices.get(model) or {}
        cost = (tokens_in * price.get("in", 0.0)
                + tokens_out * price.get("out", 0.0))
        with lock:
            if cost > max_call_cost[0]:
                max_call_cost[0] = cost
        return form, out

    started = time.time()
    # the question about a form, and the key of that question: the same
    # question asked twice is the same question, and a form whose books
    # or whose evidence changed is a different question
    for form in forms:
        form["_content"] = content_for(form, corpus)
        form["key"] = form_key(form, model)

    # the rows that answer the questions the corpus is asking now: the
    # ledger keeps the history, and a row for another question is not an
    # answer to this one
    decided, incomplete = current_rows(history, forms, corpus, judge.cache,
                                        model=model)

    todo = []
    for form in forms:
        canonical = form["canonical"]
        done = decided.get(canonical)
        if done is not None:
            form["key"] = done["key"]
            form["model"] = done.get("model") or model
            state["reused"] += 1
            continue
        row = known.get(form["key"])
        if row is not None:
            # this exact question was asked before and the answer left
            # books out: asking it again would pay for the same answer,
            # and those books wait for a person
            form["key"] = row["key"]
            form["model"] = row.get("model") or model
            incomplete[canonical] = row
            state["reused"] += 1
            continue
        todo.append(form)

    # the pre-flight: what the run will cost, before it starts
    calls = sum(len(blocks_of(form, corpus)) for form in todo)
    prompt_tokens = 0
    for form in todo:
        for chunk in blocks_of(form, corpus):
            prompt_tokens += len(prompt_for(form, chunk, corpus)) // 4
    estimate = (prompt_tokens * (prices.get(model) or {}).get("in", 0.0)
                + calls * OUTPUT_TOKENS * (prices.get(model) or {}).get("out", 0.0))
    if estimate > preflight:
        print("REFUSED: the link stage is estimated at $%.4f, and the "
              "pre-flight line is $%.2f" % (estimate, preflight))
        return 2
    print("link stage: %d forms (%d to ask, %d reused), %d calls, estimated $%.4f"
          % (len(forms), len(todo), state["reused"], calls, estimate))

    # the rate the judge is given, and never faster than the settings
    # ask for: a model asked past its rate fails the calls, and a
    # failed call is missing data
    workers = max(1, args.jobs) if args.jobs else max(1, judge_settings.get("workers", 3))
    queue = list(todo)
    pending = []
    stopped = False
    results = {}
    if args.batch:
        # the bulk route: every form is asked in one job, and the answers
        # come back together
        items = []
        for form in todo:
            for chunk in blocks_of(form, corpus):
                prompt = prompt_for(form, chunk, corpus)
                items.append((key_for(prompt, model), prompt))
        rows, batch_id, seconds = judge.text_batch(items, model)
        for form in todo:
            groups = []
            left = []
            unplaced = {}
            for chunk in blocks_of(form, corpus):
                prompt = prompt_for(form, chunk, corpus)
                row = rows.get(key_for(prompt, model))
                if not row or not row.get("ok"):
                    continue
                answer = row.get("answer")
                if not isinstance(answer, dict):
                    continue
                try:
                    found, missing, _unknown, none_placed = parse_groups(answer, chunk)
                except Exception:
                    continue
                groups.extend(found)
                left.extend(missing)
                unplaced.update(none_placed)
            record = {"key": form["key"], "canonical": form["canonical"],
                      "groups": groups, "left": sorted(set(left)), "extra": [],
                      "unplaced": unplaced,
                      "model": model, "calls": len(blocks_of(form, corpus)),
                      "tokens_in": 0, "tokens_out": 0, "batch": batch_id}
            with lock:
                known[form["key"]] = record
                history.append(record)
                asked.add(form["key"])
            append_jsonl(ledger_path, record)
        print("batch %s: %d forms asked, %.0f s" % (batch_id, len(todo), seconds))
        return write_results(known, history, corpus, ledger,
                             time.time() - started, model, asked)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        while queue or pending:
            while queue and len(pending) < workers and not stopped:
                with lock:
                    spent = ledger.usd()
                if spent + 1.5 * max_call_cost[0] >= allocation:
                    stopped = True
                    break
                form = queue.pop(0)
                pending.append(pool.submit(ask, form))
            if not pending:
                break
            form, out = pending.pop(0).result()
            results[form["key"]] = (form, out)
            if out["failed"]:
                with lock:
                    missing.append(form["canonical"])
                continue
            # the hash of the question itself, so a change in the text
            # that was asked is visible even when the key is the same
            questions = [prompt_for(form, chunk, corpus)
                         for chunk in blocks_of(form, corpus)]
            row = {"key": form["key"], "canonical": form["canonical"],
                   "groups": out["groups"], "left": out["left"],
                   "extra": out["extra"], "unplaced": out["unplaced"],
                   "escalated": out["escalated"],
                   "model": model,
                   "calls": out["calls"], "tokens_in": out["tokens_in"],
                   "tokens_out": out["tokens_out"],
                   "content": hash_of("\n".join(questions))}
            with lock:
                known[form["key"]] = row
                history.append(row)
                asked.add(form["key"])
                state["asked"] += 1
            append_jsonl(ledger_path, row)
            if len(known) % 200 == 0:
                print("  %d judged | %d to go | $%.4f"
                      % (len(known), len(queue), ledger.usd()), flush=True)
    # the completion pass: a form that left books out is asked again with
    # those books named, so that the index does not carry a hole that one
    # careless answer made
    by_canonical = {}
    for form in forms:
        by_canonical[form["canonical"]] = form
    # the rows the manifest carries: the completion pass and the manifest
    # read the same rows, so they cannot disagree about which form has a
    # hole.  A row from another judge or another question is history, and
    # it cannot hide the row that answers the question now.
    selector = index_settings.get("link_completion_selector", "manifest")
    if selector == "legacy":
        rows = (list(known.values()) + list(decided.values())
                + list(incomplete.values()))
    else:
        rows = list(manifest_rows(history, forms, corpus, judge.cache,
                                  model=model).values())
    unplaced, dropped, asked_once = forms_to_complete(
        rows, model=model, selector=selector)
    if unplaced or dropped:
        retries = []
        for canonical in sorted(set(unplaced) | set(dropped)):
            if canonical in asked_once:
                continue
            form = by_canonical.get(canonical)
            if form is None:
                continue
            must = list(unplaced.get(canonical) or [])
            must += list(dropped.get(canonical) or [])
            retries.append((form, sorted(set(must))))

        def complete(item):
            form, must = item
            groups = []
            left = []
            none_placed_books = {}
            calls = 0
            tokens_in = 0
            tokens_out = 0
            questions = []
            for chunk in blocks_of(form, corpus):
                prompt = prompt_for(form, chunk, corpus, must)
                questions.append(prompt)
                result = judge.text(prompt, key_for(prompt, model), model)
                calls += 1
                tokens_in += result.get("tokens_in", 0)
                tokens_out += result.get("tokens_out", 0)
                answer = result.get("answer")
                if not isinstance(answer, dict):
                    continue
                try:
                    found, missing, _unknown, none_placed = parse_groups(answer, chunk)
                except Exception:
                    continue
                groups.extend(found)
                none_placed_books.update(none_placed)
                left.extend(missing)
            content = hash_of("\n".join(questions))
            return (form, groups, sorted(set(left)), calls, tokens_in,
                    tokens_out, content, none_placed_books)

        with ThreadPoolExecutor(max_workers=workers) as pool:
            for (form, groups, left, calls, tokens_in, tokens_out,
                 content, none_placed_books) in pool.map(complete, retries):
                # the retry asks a different question, so it has its
                # own key: the two answers cannot be confused
                retry_key = hash_of({"canonical": form["canonical"],
                                     "model": model,
                                     "books": [item["book"] for item in form["books"]],
                                     "content": content})
                row = {"key": retry_key, "canonical": form["canonical"],
                       "groups": groups, "left": left, "extra": [],
                       "unplaced": none_placed_books,
                       "model": model, "calls": calls, "tokens_in": tokens_in,
                       "tokens_out": tokens_out, "retry": True,
                       "content": content}
                with lock:
                    known[retry_key] = row
                    history.append(row)
                    asked.add(retry_key)
                append_jsonl(ledger_path, row)
        print("completion pass: %d form(s) asked again" % len(retries))
    if stopped:
        print("STOPPED at the cap: $%.4f of $%.2f" % (ledger.usd(), allocation))

    # a form that got no answer is not decided: the run says so, and the
    # forms are written down, so that a silent loss cannot pass for a build
    if missing:
        path = os.path.join(corpus, "index", "links", "missing-forms.jsonl")
        with open(path, "w", encoding="utf-8") as fh:
            for canonical in sorted(missing):
                fh.write(json.dumps({"canonical": canonical,
                                     "reason": "the judge did not answer"},
                                    ensure_ascii=False) + "\n")
        print("MISSING: %d form(s) got no answer and are not decided" % len(missing))
        print("the forms are written to:", path)

    write_results(known, history, corpus, ledger,
                time.time() - started, model, asked,
                missing=set(missing))
    return 2 if missing else 0


def write_results(known, history, corpus, ledger, seconds, model,
                   asked=None, missing=None):
    """The concepts, the review queue and the manifest."""
    concepts = []
    review = []
    # the question a form asks now, as a hash: the manifest says what was
    # asked, and not only what it was called
    forms = {}
    for row in read_jsonl(os.path.join(corpus, "index", "links", "forms.jsonl")):
        forms[row["canonical"]] = row
    # the rows that answer the questions the corpus is asking now: the
    # ledger keeps the history, and a row for another question is not an
    # answer to this one
    latest = manifest_rows(
        history, list(forms.values()), corpus,
        read_cache(os.path.join(corpus, "index", "links")), model=model)
    for key in sorted(latest):
        row = latest[key]
        for group in row["groups"]:
            # a book is in a group once: the ledger is written by older
            # runs too, and a member twice is not two members
            members = sorted(set("%s|%s" % (book, row["canonical"])
                                 for book in group))
            if len(members) < 2:
                continue
            concepts.append({
                "concept_id": "c:%s" % hashlib.sha256(
                    "|".join(members).encode("utf-8")).hexdigest()[:16],
                "members": members, "size": len(members),
            })
        for book in row["left"]:
            review.append({"term": "%s|%s" % (book, row["canonical"]),
                           "reason": "the model did not place this book"})
        for book in row["extra"]:
            review.append({"term": book,
                           "reason": "the model named a book that does not have "
                                     "the term"})
    concepts.sort(key=lambda row: row["concept_id"])
    review.sort(key=lambda row: (row["term"], row["reason"]))
    with open(os.path.join(corpus, "index", "concepts.jsonl"), "w",
              encoding="utf-8") as fh:
        for row in concepts:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    with open(os.path.join(corpus, "index", "review.jsonl"), "w",
              encoding="utf-8") as fh:
        for row in review:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    # the status is measured against the manifest that was committed, not
    # against the last run: a form that was decided two runs ago and not
    # since is still reused
    before = {}
    for row in read_jsonl(os.path.join(corpus, "index", "manifest", "link.jsonl")):
        before[row["key"]] = row
    manifest = []
    for key in sorted(latest):
        row = latest[key]
        form = forms.get(row["canonical"])
        if form is None:
            # the corpus does not have this form any more: the ledger
            # keeps its history, the manifest describes what is here
            continue
        placed = sorted(set(book for group in row["groups"] for book in group))
        output = hash_of(sorted(row["groups"]))
        status = "reused" if key in before else "computed"
        questions = [prompt_for(form, chunk, corpus)
                     for chunk in blocks_of(form, corpus)]
        content = hash_of("\n".join(questions))
        # a book the judge did not name even after the form was asked
        # again is not unplaced: unplaced is a book whose passage gives no
        # sense.  It is a third state, and the identity counts it
        unanswered = sorted(row.get("left") or []) if row.get("retry") else []
        manifest.append({"unit": row["canonical"], "key": row["key"],
                         "status": status,
                         "model": row.get("model") or "",
                         "content": content,
                         "output": output,
                         "groups": len(row["groups"]),
                         "unplaced": sorted(row.get("unplaced") or {}),
                         "unanswered": unanswered,
                         "books": placed})
    # a builder that drops a row without failing is the root defect this
    # corpus had, so a form the ledger answers but the manifest does not
    # carry is an error, not a quiet omission
    carried = set(row["unit"] for row in manifest)
    # a form that got no answer is already written down and named;
    # a form the ledger answers and the manifest does not carry is the
    # silent error this check is for
    dropped = sorted(set(forms.keys()) - carried - (missing or set()))
    if dropped:
        raise SystemExit("the manifest is missing %d form(s) the ledger"
                         " answers, and a manifest that drops a form is a"
                         " silent error: %s"
                         % (len(dropped), ", ".join(dropped[:12])))
    with open(os.path.join(corpus, "index", "manifest", "link.jsonl"), "w",
              encoding="utf-8") as fh:
        for row in manifest:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    wide = max([row["size"] for row in concepts] or [0])
    # the grouping is over-splitting when a form carries more concepts
    # than one: a term two books share is usually one sense, and a count
    # of concepts on its own says nothing about that
    split = len([key for key in latest
                 if len([row for row in concepts
                         if any(member.endswith("|" + key)
                                for member in row["members"])]) > 1])
    per_form = (len(concepts) / float(len(latest))) if latest else 0.0
    print("forms: %d | concepts: %d | widest: %d | review: %d | cost $%.4f | %.0f s"
          % (len(known), len(concepts), wide, len(review), ledger.usd(), seconds))
    print("a form carries %.2f concepts on average | %d form(s) carry more than one"
          % (per_form, split))
    if per_form > 1.15:
        print("ALARM: %.2f concepts a form; the grouping is over-splitting"
              % per_form)
    return 0


def run_pilot(forms, judge, strong_judge, model, strong_model, corpus,
              rows=None, ledger=None, cap=2.0, plain=False, offset=0,
              seed=0, exclude=(), rule=None):
    """The link pilot: is the cheap model good enough to decide a sense?

    The terms pilot measured a different job, so it does not carry over.
    Here both models partition the same forms, and the cheap model is
    ruled good enough only if it agrees with the strong one on at least
    95% of the forms and catches at least 90% of the splits the strong
    model makes.

    The rule is pre-registered, in the settings and in the manifest of the
    runs: 95% and 90%, one run, no rerun, no new seed and no change to a
    threshold, and a fail means the two-model agreement is not fit to certify
    these links - the disagreements are adjudicated by hand and a hand-read
    sample of the agreements is read beside them.  The pilot spends at most the
    cap, and the cap is checked against what was really spent.
    """
    chosen = pilot_forms(forms, rows, plain=plain, offset=offset,
                        seed=seed, exclude=exclude)
    agree = 0
    strong_splits = 0
    caught = 0
    details = []
    empty = 0
    stopped = [False]
    def both(form):
        if stopped[0]:
            return form, None, None
        lite = partition(judge, form, model, corpus)
        strong = partition(strong_judge, form, strong_model, corpus)
        if ledger is not None and ledger.usd() >= cap:
            stopped[0] = True
        return form, lite, strong

    with ThreadPoolExecutor(max_workers=8) as pool:
        for form, lite, strong in pool.map(both, chosen):
            if lite is None:
                continue
            same = _same_partition(lite, strong)
            if same:
                agree += 1
            splits = _apart(strong)
            strong_splits += len(splits)
            caught += len(splits & _apart(lite))
            if not strong:
                # the strong model said nothing: the instrument failed
                # on this form, and there is nothing to compare
                empty += 1
            details.append({"canonical": form["canonical"],
                            "books": len(form["books"]),
                            "lite_groups": len(lite), "strong_groups": len(strong),
                            "agree": same})
            print("  %-40s %2d books | lite %2d groups | strong %2d groups | %s"
                  % (form["canonical"][:40], len(form["books"]), len(lite),
                     len(strong), "same" if same else "different"), flush=True)
    # the breakdown: by the route that found the passage, and by whether
    # the form carries a passage at all
    by_canonical = {form["canonical"]: form for form in forms}
    by_route = collections.defaultdict(lambda: [0, 0])
    by_evidence = collections.defaultdict(lambda: [0, 0])
    for detail in details:
        form = by_canonical.get(detail["canonical"])
        route = "none"
        has = True
        if form is not None:
            route = "/".join(sorted(set(m.get("route") or "none"
                                           for m in form["books"])))
            has = all((m.get("use") or "").strip() for m in form["books"])
        by_route[route][0] += 1
        by_evidence["with a passage" if has else "without a passage"][0] += 1
        if detail["agree"]:
            by_route[route][1] += 1
            by_evidence["with a passage" if has else "without a passage"][1] += 1
    total = len(details) or 1
    agreement = agree / float(total)
    catches = (caught / float(strong_splits)) if strong_splits else 1.0
    lost = (agreement < 0.95) or (catches < 0.90) or (empty > 0)
    print()
    print("link pilot: %d forms | agreement %.1f%% | splits caught %.1f%% | empty %d"
          % (total, agreement * 100, catches * 100, empty))
    print("VERDICT: the cheap model is %s" % ("LOST" if lost else "good enough"))
    if stopped[0]:
        print("the pilot stopped at the cap: $%.4f of $%.2f"
              % (ledger.usd(), cap))
    os.makedirs(os.path.join(corpus, "index", "manifest"), exist_ok=True)
    import time
    path = os.path.join(corpus, "index", "manifest", "link-pilot.json")
    payload = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            payload = json.load(fh)
    # the manifest is the history of the runs and not the last run alone: a
    # pilot that failed is evidence, and a run that was void has to be
    # marked void with its reason
    runs = payload.get("runs") or []
    provider = "google" if model.startswith("gemini") else (
        "anthropic" if model.startswith("claude") else "openrouter")
    run = {
        "id": "%s, seed %s" % (time.strftime("%Y-%m-%d"), seed),
        "date": time.strftime("%Y-%m-%d"),
        "status": "failed" if lost else "passed",
        "reason": ("the agreement or the splits caught fell short of the rule"
                   if lost else "the rule was met"),
        "models": {"cheap": model, "strong": strong_model},
        "provider": provider,
        "seed": seed,
        "sample": len(chosen),
        "strata": "book",
        "sample_hash": hash_of([form["canonical"] for form in chosen]),
        "excluded": len(exclude),
        "rule": rule or {},
        "thresholds": {"agreement": 0.95, "splits_caught": 0.9},
        "results": {"agreement": round(agreement, 4),
                    "splits_caught": round(catches, 4),
                    "empty": empty},
        "cost_usd": round(ledger.usd(), 4) if ledger else 0,
        "cap_usd": cap,
    }
    runs.append(run)
    payload["runs"] = runs
    payload["rule"] = rule or payload.get("rule") or {}
    payload.update({"forms": total, "agreement": round(agreement, 4),
                   "sample": [form["canonical"] for form in chosen],
                   "splits_caught": round(catches, 4),
                   "lite": model, "strong": strong_model,
                   "empty": empty,
                   "seed": seed,
                   "excluded": len(exclude),
                   "by_route": {name: {"forms": cell[0], "agree": cell[1]}
                                 for name, cell in by_route.items()},
                   "by_evidence": {name: {"forms": cell[0], "agree": cell[1]}
                                    for name, cell in by_evidence.items()},
                   "cost_usd": round(ledger.usd(), 4) if ledger else 0,
                   "cap_usd": cap,
                   "threshold_agreement": 0.95,
                   "threshold_splits_caught": 0.9,
                   "lite_lost": bool(lost),
                   "blocks_corpus_mr": bool(lost),
                   "details": details})
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1, sort_keys=True, ensure_ascii=False)
        fh.write(chr(10))
    return 0

# the words that mean different things in different books: the forms
# where the sense has to be decided rather than assumed
HOMONYMS = ("bank", "issue", "capital", "action", "attention",
            "treatment", "process", "party", "term", "state",
            "nature", "object", "power", "right", "case", "rule",
            "scale", "measure", "value", "form", "unit", "field",
            "level", "order", "point", "line", "model", "market",
            "labour", "labor", "development", "structure")


def pilot_forms(forms, rows=None, size=250, plain=False, offset=0,
                seed=0, exclude=()):
    """The pilot's forms: a seeded random draw, stratified by book.

    Every book gets the same share of the sample, so the sample is not
    the alphabet of the corpus, and the draw is seeded, so the same
    sample can be drawn again and a fresh one can be drawn on purpose.
    The forms of an earlier pilot are left out.
    """
    if plain:
        # an even sample of the corpus, with nothing chosen for it; the
        # offset moves the sample, so a second pilot can be a fresh one
        step = max(1, len(forms) // size)
        return forms[offset::step][:size]
    by_book = collections.defaultdict(list)
    for form in forms:
        by_book[form["books"][0]["book"]].append(form)
    books = sorted(by_book)
    share = max(1, size // len(books)) if books else size
    rng = random.Random(seed)
    picks = []
    rest = []
    for book in books:
        pool = [form for form in by_book[book]
                if form["canonical"] not in exclude]
        rng.shuffle(pool)
        picks.extend(pool[:share])
        rest.extend(pool[share:])
    rng.shuffle(rest)
    picks.extend(rest[:max(0, size - len(picks))])
    rng.shuffle(picks)
    return picks[:size]


def partition(judge, form, model, corpus):
    """The groups of a form, from one model."""
    groups = []
    for chunk in blocks_of(form, corpus):
        prompt = prompt_for(form, chunk, corpus)
        result = judge.text(prompt, key_for(prompt, model), model)
        try:
            found, _missing, _unknown, _none = parse_groups(result.get("answer"), chunk)
        except Exception:
            found = []
        groups.extend(found)
    return groups


def _same_partition(left, right):
    """Do the two partitions put the books in the same groups?"""
    def pairs(groups):
        out = set()
        for group in groups:
            for i in range(len(group)):
                for j in range(i + 1, len(group)):
                    out.add(frozenset((group[i], group[j])))
        return out
    return pairs(left) == pairs(right)


def _splits(groups):
    """How many pairs the partition puts apart."""
    return len(_apart(groups))


def _apart(groups):
    """The pairs of books the partition puts apart.

    A pair of books that ended up in different groups is a "different"
    verdict, and this is how many of them the partition makes.  A group of
    three makes no split: the three are one sense.
    """
    books = set()
    for group in groups:
        books.update(group)
    within = set()
    for group in groups:
        members = sorted(set(group))
        for i in range(len(members)):
            for j in range(i + 1, len(members)):
                within.add(frozenset((members[i], members[j])))
    apart = set()
    names = sorted(books)
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            pair = frozenset((names[i], names[j]))
            if pair not in within:
                apart.add(pair)
    return apart


if __name__ == "__main__":
    sys.exit(main())
