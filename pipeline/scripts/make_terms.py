#!/usr/bin/env python3
"""scripts/make_terms.py - the terms stage: the model names, the code proves.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index (briefs 12, 13 and 14).

THE RULE: THE MODEL PROPOSES, CODE PROVES.  A model names the terms of a
chapter; the code then checks that each name occurs verbatim in that
chapter and runs the rule filter over it.  A name that fails either test is
written down as a rejection, with its reason, and never enters the index.

The model does not read the book.  It reads a PROJECTION of the chapter: its
headings, its figure captions, the openings of a spread of its paragraphs,
the spans the chapter emphasises, the sentences that define something and
its glossary lines.  The whole corpus is 26 million tokens and one pass over
it is not on the table, so the projection is what the model sees.  What the
projection cannot show, the index does not claim: a term that occurs only
inside body prose is not in the index, and the corpus README says so in
those words.

The money is bounded three times over: the stage has its own allocation,
the pre-flight refuses to start on an estimate that is too big, and the
pilot decides whether the cheap model is good enough before the real run.

    python3 scripts/make_terms.py --corpus-root <corpus>           the stage
    python3 scripts/make_terms.py --corpus-root <corpus> --pilot   the pilot

What it writes:

    index/terms/<book>.jsonl      the terms of one book, named and verified
    index/seeds/<book>.jsonl      the hints this book's own text offers
    index/cache/terms.jsonl       the answer of every call, keyed by its hash
    index/terms_rejected.jsonl    every name that did not survive, and why
    index/manifest/terms.jsonl    one row per chapter: key, hashes, status
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import debris, projection, terms  # noqa: E402
from book2corpus.judge import Judge, ParseFailure  # noqa: E402
from book2corpus.pipeline import (CircuitBreaker, Ledger,  # noqa: E402
                                 Settings, hash_of)

TERMS_PROMPT = """You are naming the terms of one chapter of a textbook.

You are given the parts of the chapter where its terms live.  Every line is
tagged with what it is: a heading, a caption, the opening of a paragraph, a
definition, an emphasised span, or a glossary line.  These are the places
where a term can be shown to be; they are not the whole chapter.

%s

HINTS: phrases this book uses often.  They may be terms and they may not be:
%s

Name the terms of this chapter: the concepts, mechanisms, theories, kinds of
thing, named parts, named laws and named people that the chapter is about.
Leave out layout words, credit lines, citation words and ordinary words.

Reply with ONE JSON array of strings and nothing else, for example:
["working memory", "central executive"]

At most %d terms.  Each term must be written exactly as the chapter writes
it.
"""

# the pilot: how many chapters, from how many books
PILOT_BOOKS = 12
PILOT_CHAPTERS_PER_BOOK = 2

# a chapter goes to the strong model when this much of what the cheap
# model named did not survive the code
STRONG_RETRY_SHARE = 0.4


def parse_terms(text):
    """The answer is a bare JSON array of term strings.

    Anything else is a parse failure, and a parse failure is worth trying
    again: the same question, asked again, is often answered properly.
    """
    match = re.search(r"\[.*\]", text or "", re.S)
    if not match:
        raise ParseFailure("the model wrote no array")
    try:
        parsed = json.loads(match.group(0))
    except ValueError as exc:
        raise ParseFailure("the array is not JSON: %s" % exc)
    if not isinstance(parsed, list):
        raise ParseFailure("the answer is not a list")
    out = []
    for item in parsed:
        if isinstance(item, str):
            out.append(item)
        elif isinstance(item, dict) and isinstance(item.get("term"), str):
            out.append(item["term"])
    return out


def key_for(prompt, model):
    """The hash of the question: the same question is asked once."""
    return hashlib.sha256((prompt + model).encode("utf-8")).hexdigest()


def book_title(corpus, book):
    """The book's own title, for the header of the call."""
    manifest = os.path.join(corpus, book, "manifest.json")
    if os.path.exists(manifest):
        with open(manifest, encoding="utf-8") as fh:
            data = json.load(fh)
        found = (data.get("book") or {}).get("title")
        if found:
            return found
    return book


def chapters_of(book_dir):
    """The chapters of a notes book, in order, with their text."""
    out = []
    folder = os.path.join(book_dir, "chapters")
    for name in sorted(os.listdir(folder)):
        if not name.endswith(".md"):
            continue
        with open(os.path.join(folder, name), encoding="utf-8") as fh:
            out.append((name, fh.read()))
    return out


def figures_of(book_dir):
    """The figures a notes book shows, with their captions."""
    path = os.path.join(book_dir, "figures.json")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    return data.get("figures") or []


def seeds_of(book_dir, chapters, figures):
    """The hints this book's own text offers.

    The seeds are per book and are computed from that book's text alone: a
    corpus-wide seed count would move when a book is added and would
    silently change every chapter's key.
    """
    seeds = {}
    for _name, body in chapters:
        for head in debris.headings(body):
            key = terms.canonical_form(head["text"])
            if key and len(key) > 2:
                seeds.setdefault(key, {"term_id": "seed:%s" % key,
                                       "canonical": key, "label": head["text"],
                                       "count": 0, "kind": "heading"})
    for figure in figures:
        phrase = terms.clean_caption(figure.get("caption"))
        key = terms.canonical_form(phrase)
        if key and len(key) > 2:
            seeds.setdefault(key, {"term_id": "seed:%s" % key,
                                   "canonical": key, "label": phrase,
                                   "count": 0, "kind": "caption"})
    text = "\n\n".join(body for _name, body in chapters)
    for phrase, count in terms.frequent_phrases(text):
        key = terms.canonical_form(phrase)
        if key and len(key) > 2 and key not in seeds:
            seeds[key] = {"term_id": "seed:%s" % key, "canonical": key,
                          "label": phrase, "count": count, "kind": "frequent"}
    rows = list(seeds.values())
    rows.sort(key=lambda row: row["canonical"])
    return rows


def seed_slice(seeds, body, limit=30):
    """The hints for one chapter: the seeds that occur in it.

    The chapter is read once: its phrases are put in a table and the seeds
    are looked up in it.  Looking a seed up by scanning the chapter again
    would read every chapter once per seed, and there are a hundred seeds.
    """
    words = debris.tokenise(body)
    table = set()
    for start in range(len(words)):
        for length in range(1, 5):
            table.add(tuple(words[start:start + length]))
    rows = []
    for row in seeds:
        key = tuple(row["canonical"].split())
        if key and key in table:
            rows.append(row)
    rows.sort(key=lambda row: (-row["count"], row["canonical"]))
    return rows[:limit]


def prompt_for(title, chapter, path, items, hints, max_terms):
    """The question asked of the model."""
    lines = []
    for item in items:
        lines.append("[%s] %s" % (item["kind"], item["text"]))
    head = ("BOOK: %s\nCHAPTER: %s\nSECTION: %s\n"
            % (title, chapter, path or "-"))
    hint_text = "; ".join(row["label"] for row in hints) or "none"
    return TERMS_PROMPT % (head + "\n".join(lines), hint_text, max_terms)


def chapter_path(chapter_name, body):
    """The title of a chapter, for the header of the call and the scope.

    The first heading of the chapter, and only that: a chapter with a
    hundred sub-headings would otherwise give every term in it a scope
    of a thousand words.
    """
    for head in debris.headings(body):
        if head["level"] == 1 and head["text"]:
            return head["text"][:120]
    for head in debris.headings(body):
        if head["text"]:
            return head["text"][:120]
    stem = re.sub(r"\.md$", "", chapter_name)
    stem = re.sub(r"^\d+\s*", "", stem)
    return stem.strip()[:120]


def verify(term, body):
    """Is this name really in the chapter?  The rules have the last word.

    Returns "" when the term is admitted, or the reason it is not.
    """
    if not debris.occurs(body, term):
        return "not_verbatim"
    return terms.rule_filter(term)


def call_cost(prices, model, tokens_in, tokens_out):
    """What one call cost."""
    price = prices.get(model) or {}
    return (tokens_in * price.get("in", 0.0)) + (tokens_out * price.get("out", 0.0))


def estimate_cost(prices, model, calls, tokens_in_each, tokens_out_each):
    """What a stage will cost, before it starts: the pre-flight."""
    total_in = calls * tokens_in_each
    total_out = calls * tokens_out_each
    return call_cost(prices, model, total_in, total_out)


def append_cache(path, row):
    """One chapter's answer, on the disk, now.

    The flush and the fsync are the point: a run that is killed after this
    line has lost nothing, and the next run reads the answer back.
    """
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
        fh.flush()
        os.fsync(fh.fileno())



PROSE_PROMPT = """You are reading part of a chapter of a textbook and naming
its terms.

%s

Name the terms: the concepts, mechanisms, theories, kinds of thing, named
parts, named laws and named people that this text is about.  Leave out
layout words, credit lines, citation words and ordinary words.

Reply with ONE JSON array of strings and nothing else, for example:
["working memory", "central executive"]

At most %d terms.  Each term must be written exactly as the text writes
it.
"""

# the most tokens of text one call may carry
PROSE_TOKENS = 8000

# the most characters that is, at four characters a token
PROSE_CHARS = PROSE_TOKENS * 4

# how many pieces one unit of a machine corpus holds, so that a finished
# unit is kept and a stopped run loses only the unit in flight
PROSE_UNIT_PIECES = 24


def prose_chunks(body, limit=PROSE_CHARS):
    """The text of a chapter, in pieces, cut at the paragraph boundary.

    A piece is never cut inside a paragraph: a term that is broken over
    two pieces is a term the model cannot see.
    """
    pieces = []
    current = ""
    for paragraph in re.split(r"\n\s*\n", body):
        block = paragraph + "\n\n"
        if len(block) > limit:
            if current:
                pieces.append(current)
                current = ""
            for start in range(0, len(block), limit):
                pieces.append(block[start:start + limit])
            continue
        if len(current) + len(block) > limit:
            pieces.append(current)
            current = ""
        current += block
    if current:
        pieces.append(current)
    return pieces


def paragraphs_of(book_dir):
    """The text of a machine corpus: its paragraphs, in order."""
    pieces = []
    path = os.path.join(book_dir, "paragraphs.jsonl")
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            record = json.loads(line)
            if record.get("kind") not in (None, "body"):
                continue
            pieces.append(record.get("text") or "")
    return "\n\n".join(pieces)


def prose_units(corpus, books):
    """The units of the second pass: the text the projection did not show.

    The first pass reads a projection of each chapter: its headings, its
    captions, a spread of its paragraph openings, its definitions and its
    glossary.  That is six per cent of the words.  This pass reads the
    rest, so that the index is not blind to a term that the prose names
    and the structure does not.
    """
    out = []
    for name in books:
        book_dir = os.path.join(corpus, name)
        if os.path.exists(os.path.join(book_dir, "paragraphs.jsonl")):
            # a machine corpus has no chapters, but it has text, and the
            # text is where its terms are.  It is cut into units that can
            # be finished and kept: one unit of a thousand pieces is
            # one unit of an hour, and a run that is stopped loses it.
            body = paragraphs_of(book_dir)
            pieces = prose_chunks(body)
            for start in range(0, len(pieces), PROSE_UNIT_PIECES):
                group = pieces[start:start + PROSE_UNIT_PIECES]
                out.append({"kind": "prose", "book": name,
                            "title": book_title(corpus, name),
                            "name": "the code %d" % (start // PROSE_UNIT_PIECES + 1),
                            "body": "\n\n".join(group), "pieces": group,
                            "hints": [], "path": ""})
            continue
        chapters = chapters_of(book_dir)
        seeds = seeds_of(book_dir, chapters, figures_of(book_dir))
        for chapter_name, body in chapters:
            if projection.excluded_chapter(chapter_name, chapter_name):
                continue
            pieces = prose_chunks(body)
            if not pieces:
                continue
            out.append({"kind": "prose", "book": name,
                        "title": book_title(corpus, name),
                        "name": chapter_name, "body": body,
                        "pieces": pieces,
                        "hints": seed_slice(seeds, body),
                        "path": chapter_path(chapter_name, body)})
    return out


def run_prose_unit(judge, unit, model, max_terms):
    """The terms of one chapter, read from the prose."""
    admitted = []
    rejected = []
    named = []
    calls = 0
    tokens_in = 0
    tokens_out = 0
    for piece in unit["pieces"]:
        prompt = PROSE_PROMPT % (piece, max_terms)
        result = judge.text(prompt, key_for(prompt, model), model,
                            parse=parse_terms)
        calls += 1
        tokens_in += result.get("tokens_in", 0)
        tokens_out += result.get("tokens_out", 0)
        answer = result.get("answer")
        if not isinstance(answer, list):
            return {"failed": True, "calls": calls, "tokens_in": tokens_in,
                    "tokens_out": tokens_out, "admitted": [], "rejected": [],
                    "named": []}
        for term in answer[:max_terms]:
            term = (term or "").strip()
            if not term or term in named:
                continue
            named.append(term)
            reason = verify(term, unit["body"])
            if reason:
                rejected.append({"term": term, "reason": reason})
            else:
                admitted.append(term)
    return {"failed": False, "calls": calls, "tokens_in": tokens_in,
            "tokens_out": tokens_out, "admitted": admitted,
            "rejected": rejected, "named": named}

def unit_key(unit, model, prompt_hash):
    """The key of a unit of work.

    It is the hash of what was asked: the text, the hints, the prompt, the
    model and the rules.  A chapter whose key is already in the manifest is
    not asked again, and a new book does not move any other book's keys.
    """
    if unit["kind"] == "prose":
        material = {"book": unit["book"], "kind": "prose",
                    "chapter": unit.get("name") or "",
                    "text": debris.normalise(unit["body"]),
                    "prompt": hashlib.sha256(PROSE_PROMPT.encode("utf-8")).hexdigest()[:16],
                    "model": model, "rules": terms.RULES_VERSION}
    elif unit["kind"] == "law":
        material = {"book": unit["book"], "kind": "law",
                    "text": hashlib.sha256(
                        "\n".join(p.get("text") or "" for p in unit["paragraphs"])
                        .encode("utf-8")).hexdigest(),
                    "prompt": prompt_hash, "model": model,
                    "rules": terms.RULES_VERSION,
                    "projection": projection.PROJECTION_VERSION}
    else:
        material = {"book": unit["book"], "chapter": unit["name"],
                    "kind": "chapter",
                    "text": debris.normalise(unit["body"]),
                    "seeds": [row["canonical"] for row in unit["hints"]],
                    "prompt": prompt_hash, "model": model,
                    "rules": terms.RULES_VERSION,
                    "projection": projection.PROJECTION_VERSION}
    return hash_of(material)


def units_of(corpus, books):
    """The units of the stage: one chapter of a notes book, or one law code.

    A chapter that is a bibliography is not a unit: naming terms from a
    list of references is waste, and the rule says so.
    """
    out = []
    for name in books:
        book_dir = os.path.join(corpus, name)
        title = book_title(corpus, name)
        paragraphs_path = os.path.join(book_dir, "paragraphs.jsonl")
        if os.path.exists(paragraphs_path):
            records = []
            with open(paragraphs_path, encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if line:
                        records.append(json.loads(line))
            out.append({"kind": "law", "book": name, "title": title,
                        "paragraphs": records})
            continue
        chapters = chapters_of(book_dir)
        seeds = seeds_of(book_dir, chapters, figures_of(book_dir))
        for chapter_name, body in chapters:
            if projection.excluded_chapter(chapter_name, chapter_name):
                continue
            items = projection.build(body, chapter_name)
            if not items:
                continue
            hints = seed_slice(seeds, body)
            out.append({"kind": "chapter", "book": name, "title": title,
                        "name": chapter_name, "body": body, "items": items,
                        "path": chapter_path(chapter_name, body),
                        "hints": hints, "seeds": seeds,
                        "headings": len([i for i in items if i["kind"] == "heading"])})
    return out


def run_unit(judge, unit, model, max_terms):
    """Name the terms of one unit, and let the code decide.

    Every name the model gives is checked: first that it really occurs in
    the text, then that it passes the rules.  A name that fails is a
    rejection, with its reason, and it is never admitted.
    """
    admitted = []
    rejected = []
    named = []
    calls = 0
    tokens_in = 0
    tokens_out = 0
    groups = (projection.pack(unit["items"]) if unit["kind"] == "chapter"
              else [unit["items"]])
    for group in groups:
        prompt = prompt_for(unit["title"], unit.get("name") or "the code",
                            unit.get("path") or "", group,
                            unit.get("hints") or [], max_terms)
        result = judge.text(prompt, key_for(prompt, model), model,
                            parse=parse_terms)
        calls += 1
        tokens_in += result.get("tokens_in", 0)
        tokens_out += result.get("tokens_out", 0)
        if result.get("verdict") == "error" or result.get("answer") is None:
            return {"failed": True, "calls": calls, "tokens_in": tokens_in,
                    "tokens_out": tokens_out, "admitted": [], "rejected": [],
                    "named": []}
        for term in (result.get("answer") or [])[:max_terms]:
            term = (term or "").strip()
            if not term or term in named:
                continue
            named.append(term)
            reason = verify(term, unit["body"] if unit["kind"] == "chapter"
                            else " ".join(p.get("text") or ""
                                          for p in unit["paragraphs"]))
            if reason:
                rejected.append({"term": term, "reason": reason})
            else:
                admitted.append(term)
    return {"failed": False, "calls": calls, "tokens_in": tokens_in,
            "tokens_out": tokens_out, "admitted": admitted,
            "rejected": rejected, "named": named}


def law_run(unit):
    """The terms of a law code: the ones the code itself defines."""
    found = terms.law_terms(unit["paragraphs"])
    records = []
    for row in found:
        records.append({"term_id": "%s:%s" % (unit["book"], row["canonical"]),
                        "label": row["label"], "canonical": row["canonical"],
                        "kind": "defined", "scope": row.get("scope") or "",
                        "definition": row.get("definition")})
    return {"failed": False, "calls": 0, "tokens_in": 0, "tokens_out": 0,
            "admitted": [row["label"] for row in found],
            "rejected": [], "named": [row["label"] for row in found],
            "records": records}


def pilot_chapters(units):
    """The pilot's chapters: two from each of twelve books.

    The books are spread through the corpus, so the pilot is not taken from
    one kind of book only.
    """
    by_book = {}
    for unit in units:
        if unit["kind"] != "chapter":
            continue
        by_book.setdefault(unit["book"], []).append(unit)
    names = sorted(by_book)
    if not names:
        return []
    step = max(1, len(names) // PILOT_BOOKS)
    chosen = []
    for index in range(0, len(names), step):
        # the chapters are taken from inside the book, not from its front
        # matter: a cover page has nothing in it, and a pilot of cover
        # pages says nothing about the books
        chapters = by_book[names[index]]
        picks = []
        for part in range(PILOT_CHAPTERS_PER_BOOK):
            at = int(len(chapters) * (part + 1) / (PILOT_CHAPTERS_PER_BOOK + 1))
            at = min(at, len(chapters) - 1)
            if chapters[at] not in picks:
                picks.append(chapters[at])
        chosen.extend(picks)
        if len({unit["book"] for unit in chosen}) >= PILOT_BOOKS:
            break
    return chosen[:PILOT_BOOKS * PILOT_CHAPTERS_PER_BOOK]


def main(argv=None):
    ap = argparse.ArgumentParser(prog="make_terms.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--books", default="")
    ap.add_argument("--model", default="")
    ap.add_argument("--strong-model", default="")
    ap.add_argument("--jobs", type=int, default=8)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--pilot", action="store_true")
    ap.add_argument("--pass2", action="store_true",
                    help="read the text the projection did not show")
    ap.add_argument("--prose-model", default="",
                    help="the model that reads the prose")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    settings = Settings()
    index_settings = settings.get("index") or {}
    prices = settings["money"]["prices"]
    model = args.model or index_settings.get("terms_model", "gemini-3.1-flash-lite")
    strong_model = args.strong_model or index_settings.get("strong_model",
                                                            "gemini-3.8-flash")
    allocation = index_settings.get("terms_cap_usd", 2.0)
    preflight = index_settings.get("terms_preflight_usd", 1.5)
    if args.pass2:
        allocation = index_settings.get("prose_cap_usd", 3.0)
        preflight = index_settings.get("prose_preflight_usd", 2.25)
    if allocation is None or preflight is None:
        # a stage with no cap is stopped before the first call
        print("REFUSED: the terms stage has no money cap. A stage that has not")
        print("        been given a cap is stopped before the first call.")
        return 2
    allocation = float(allocation)
    preflight = float(preflight)
    strong_cap = float(index_settings.get("strong_retry_cap_usd", 0.6))
    max_terms = int(index_settings.get("terms_per_call", 40))
    corpus = args.corpus_root
    index_root = os.path.join(corpus, "index")

    books = sorted(d for d in os.listdir(corpus)
                   if not d.startswith(".")
                   and os.path.isdir(os.path.join(corpus, d))
                   and (os.path.isdir(os.path.join(corpus, d, "chapters"))
                        or os.path.exists(os.path.join(corpus, d,
                                                    "paragraphs.jsonl"))))
    wanted = [b.strip() for b in args.books.split(",") if b.strip()]
    if wanted:
        books = [b for b in books if b in wanted]
    units = (prose_units(corpus, books) if args.pass2
             else units_of(corpus, books))
    if args.limit:
        units = units[:args.limit]
    prompt_hash = hashlib.sha256(TERMS_PROMPT.encode("utf-8")).hexdigest()[:16]
    started = time.time()

    if args.dry_run:
        calls = 0
        tokens = 0
        for unit in units:
            if unit["kind"] == "chapter":
                calls += len(projection.pack(unit["items"]))
                tokens += projection.tokens(unit["items"])
            elif unit["kind"] == "prose":
                pieces = unit.get("pieces") or []
                calls += len(pieces)
                tokens += sum(len(piece) // 4 + 120 for piece in pieces)
            else:
                calls += 1
        print("units: %d | calls: %d | projection tokens: %d"
              % (len(units), calls, tokens))
        print("estimated cost on %s: $%.4f (allocation $%.2f, pre-flight $%.2f)"
              % (model, estimate_cost(prices, model, calls, tokens // max(calls, 1), 400),
                 allocation, preflight))
        return 0

    judge_settings = dict(settings["judge"])
    judge_settings["attempts"] = 3
    judge_settings["model"] = model
    if args.pass2:
        model = args.prose_model or index_settings.get(
            "prose_model", "gemini-2.5-flash-lite")
        judge_settings["model"] = model
    ledger = Ledger(prices)
    breaker = CircuitBreaker(judge_settings)
    judge = Judge(judge_settings, ledger, breaker)
    strong_settings = dict(judge_settings)
    strong_settings["model"] = strong_model
    strong_breaker = CircuitBreaker(strong_settings)
    strong_judge = Judge(strong_settings, Ledger(prices), strong_breaker)

    if args.pilot:
        return run_pilot(units, judge, strong_judge, model, strong_model,
                         max_terms, prices, index_root)

    # the manifest: what has been asked, and what came of it
    manifest_path = os.path.join(index_root, "manifest", "terms.jsonl")
    cache_path = os.path.join(index_root, "cache", "terms.jsonl")
    manifest = {}
    if os.path.exists(manifest_path):
        with open(manifest_path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    row = json.loads(line)
                    manifest[row["key"]] = row
    cache = {}
    if os.path.exists(cache_path):
        with open(cache_path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    row = json.loads(line)
                    cache[row["key"]] = row

    todo = []
    for unit in units:
        key = unit_key(unit, model, prompt_hash)
        if key in cache and key in manifest:
            unit["key"] = key
            unit["cached"] = cache[key]
            continue
        unit["key"] = key
        todo.append(unit)

    # the pre-flight: the estimate is measured, not guessed
    calls = 0
    tokens = 0
    for unit in todo:
        if unit["kind"] == "chapter":
            groups = projection.pack(unit["items"])
            calls += len(groups)
            tokens += projection.tokens(unit["items"])
        elif unit["kind"] == "prose":
            pieces = unit.get("pieces") or []
            calls += len(pieces)
            tokens += sum(len(piece) // 4 + 120 for piece in pieces)
        else:
            calls += 1
    estimate = estimate_cost(prices, model, calls, tokens // max(calls, 1),
                             400 if not args.pass2 else 200)
    if estimate > preflight:
        print("REFUSED: the terms pass is estimated at $%.4f, and the "
              "pre-flight line is $%.2f" % (estimate, preflight))
        print("the allocation for this stage is $%.2f" % allocation)
        return 2
    print("terms pass: %d units (%d to ask, %d reused), %d calls, "
          "estimated $%.4f"
          % (len(units), len(todo), len(units) - len(todo), calls, estimate))

    results = {}
    failures = []
    max_call_cost = [0.0]
    strong_spend = [0.0]
    lock = __import__("threading").Lock()

    def ask(unit):
        if unit["kind"] == "law":
            out = law_run(unit)
        elif unit["kind"] == "prose":
            out = run_prose_unit(judge, unit, model, max_terms)
        else:
            out = run_unit(judge, unit, model, max_terms)
        cost = call_cost(prices, model, out["tokens_in"], out["tokens_out"])
        with lock:
            if cost > max_call_cost[0]:
                max_call_cost[0] = cost
        return unit, out

    workers = max(1, args.jobs)
    pending = []
    queue = list(todo)
    stopped = False
    with ThreadPoolExecutor(max_workers=workers) as pool:
        while queue or pending:
            while queue and len(pending) < workers and not stopped:
                if ledger.usd() + 1.5 * max_call_cost[0] >= allocation:
                    stopped = True
                    break
                unit = queue.pop(0)
                pending.append(pool.submit(ask, unit))
            if not pending:
                break
            unit, out = pending.pop(0).result()
            results[unit["key"]] = (unit, out)
            if out["failed"]:
                failures.append(unit)
                continue
            # the strong model, for the chapters the cheap model got wrong
            named = max(1, len(out["named"]))
            share = len(out["rejected"]) / float(named)
            needs_strong = (share > STRONG_RETRY_SHARE
                            or (not out["admitted"] and unit.get("headings", 0) >= 5))
            if needs_strong and strong_spend[0] < strong_cap:
                if unit["kind"] == "prose":
                    strong_out = run_prose_unit(strong_judge, unit,
                                                strong_model, max_terms)
                else:
                    strong_out = run_unit(strong_judge, unit, strong_model,
                                          max_terms)
                strong_spend[0] += call_cost(prices, strong_model,
                                              strong_out["tokens_in"],
                                              strong_out["tokens_out"])
                if not strong_out["failed"]:
                    out = strong_out
                    out["retried"] = True
                else:
                    failures.append(unit)
                    continue
            else:
                out["retried"] = False
            unit["out"] = out
            with lock:
                records = out.get("records")
                if records is None:
                    records = []
                    for label in out["admitted"]:
                        key = terms.canonical_form(label)
                        if not key:
                            continue
                        records.append({"term_id": "%s:%s" % (unit["book"], key),
                                        "label": label, "canonical": key,
                                        "kind": "named",
                                        "scope": unit.get("path") or "",
                                        "definition": None})
                cache[unit["key"]] = {
                    "key": unit["key"], "book": unit["book"],
                    "chapter": unit.get("name") or "code",
                    "model": strong_model if out.get("retried") else model,
                    "admitted": out["admitted"], "rejected": out["rejected"],
                    "terms": records,
                    "calls": out["calls"], "tokens_in": out["tokens_in"],
                    "tokens_out": out["tokens_out"]}
                append_cache(cache_path, cache[unit["key"]])

    return write_results(units, units, results, cache, manifest, manifest_path,
                          cache_path, index_root, ledger, failures,
                          time.time() - started, model, strong_model)


def read_rows(path):
    """The rows of a file, one a line."""
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def write_results(units, all_units, results, cache, manifest, manifest_path,
                  cache_path, index_root, ledger, failures, seconds, model,
                  strong_model):
    """The terms of every book, the seeds, the rejections and the manifest."""
    rejected_rows = []
    per_book = {}
    for unit in units:
        if unit["key"] not in cache:
            continue
        row = cache[unit["key"]]
        for item in row["rejected"]:
            rejected_rows.append({"book": unit["book"],
                                  "chapter": unit.get("name") or "code",
                                  "term": item["term"], "reason": item["reason"]})
        per_book.setdefault(unit["book"], []).append(unit)
    rejected_rows.sort(key=lambda row: (row["book"], row["chapter"], row["term"]))

    written = 0
    for book, book_units in sorted(per_book.items()):
        found = {}
        # what is already in the index stays: the second pass adds to it
        for row in terms.read_terms(os.path.join(index_root, "terms",
                                                  "%s.jsonl" % book)):
            found[row["canonical"]] = row
        for unit in book_units:
            row = cache.get(unit["key"])
            if not row:
                continue
            for record in row.get("terms") or []:
                key = record["canonical"]
                if not key or key in found:
                    continue
                record = dict(record)
                record["scope"] = unit.get("path") or record.get("scope") or ""
                found[key] = record
        terms.write_terms(os.path.join(index_root, "terms", "%s.jsonl" % book),
                          list(found.values()))
        seeds = []
        for unit in book_units:
            if unit.get("seeds"):
                seeds = unit["seeds"]
                break
        if seeds:
            terms.write_terms(os.path.join(index_root, "seeds", "%s.jsonl" % book),
                              seeds)
        written += len(found)

    rejected_path = os.path.join(index_root, "terms_rejected.jsonl")
    seen = set()
    merged = []
    for row in rejected_rows:
        mark = (row["book"], row["chapter"], row["term"], row["reason"])
        if mark in seen:
            continue
        seen.add(mark)
        merged.append(row)
    for row in read_rows(rejected_path):
        mark = (row.get("book"), row.get("chapter"), row.get("term"),
                row.get("reason"))
        if mark in seen:
            continue
        seen.add(mark)
        merged.append(row)
    merged.sort(key=lambda row: (row["book"], row["chapter"], row["term"]))
    with open(rejected_path, "w", encoding="utf-8") as fh:
        for row in merged:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")

    rows = []
    # the manifest describes every unit the corpus has, not only the ones
    # this run touched: the cache holds them all
    for key in sorted(cache):
        cache_row = cache[key]
        row = manifest.get(key)
        if not cache_row:
            continue
        status = "reused" if row else "computed"
        rows.append({
            "unit": "%s/%s" % (cache_row["book"], cache_row.get("chapter") or "code"),
            "key": key,
            "status": status,
            "terms": len(cache_row["admitted"]),
            "rejected": len(cache_row["rejected"]),
            "calls": cache_row["calls"],
            "model": cache_row["model"],
            "output": hash_of(cache_row["admitted"]),
        })
    rows.sort(key=lambda row: row["unit"])
    os.makedirs(os.path.dirname(manifest_path), exist_ok=True)
    with open(manifest_path, "w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")

    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    cache_rows = sorted(cache.values(), key=lambda row: row["key"])
    with open(cache_path, "w", encoding="utf-8") as fh:
        for row in cache_rows:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")

    print("terms: %d | rejected: %d | units: %d | failures: %d | "
          "cost $%.4f | %.0f s"
          % (written, len(rejected_rows), len(rows), len(failures),
             ledger.usd(), seconds))
    if failures:
        print("FAILED: %d chapter(s) could not be named; the stage fails"
              % len(failures))
        return 1
    return 0


def run_pilot(units, judge, strong_judge, model, strong_model, max_terms,
              prices, index_root):
    """The pilot: is the cheap model good enough?

    Twenty-four chapters, two from each of twelve books, each named by both
    models.  The cheap model is lost if it admits less than seventy per
    cent of what the strong model admits on the same chapters, or if more
    than thirty-five per cent of what it names does not survive the code.
    """
    chosen = pilot_chapters(units)
    if not chosen:
        print("no chapters to pilot on")
        return 1
    lite_admitted = 0
    strong_admitted = 0
    lite_rejected = 0
    lite_named = 0
    strong_named = 0
    details = []
    def both(unit):
        lite = run_unit(judge, unit, model, max_terms)
        strong = run_unit(strong_judge, unit, strong_model, max_terms)
        return unit, lite, strong

    with ThreadPoolExecutor(max_workers=8) as pool:
        for unit, lite, strong in pool.map(both, chosen):
            lite_admitted += len(lite["admitted"])
            strong_admitted += len(strong["admitted"])
            lite_rejected += len(lite["rejected"])
            lite_named += len(lite["named"])
            strong_named += len(strong["named"])
            details.append({"book": unit["book"], "chapter": unit["name"],
                            "lite_admitted": len(lite["admitted"]),
                            "strong_admitted": len(strong["admitted"]),
                            "lite_rejected": len(lite["rejected"]),
                            "lite_named": len(lite["named"])})
            print("  %-26s %-34s lite %2d/%-2d  strong %2d/%-2d"
                  % (unit["book"], unit["name"][:34], len(lite["admitted"]),
                     len(lite["named"]), len(strong["admitted"]),
                     len(strong["named"])), flush=True)
    lite_share = (lite_admitted / float(strong_admitted)) if strong_admitted else 0.0
    rejection = (lite_rejected / float(lite_named)) if lite_named else 1.0
    lost = (lite_share < 0.7) or (rejection > 0.35)
    verdict = {"chapters": len(chosen), "lite": model, "strong": strong_model,
               "lite_admitted": lite_admitted, "strong_admitted": strong_admitted,
               "lite_share": round(lite_share, 4),
               "lite_rejection": round(rejection, 4),
               "lite_lost": bool(lost), "details": details}
    os.makedirs(os.path.join(index_root, "manifest"), exist_ok=True)
    with open(os.path.join(index_root, "manifest", "pilot.json"), "w",
              encoding="utf-8") as fh:
        json.dump(verdict, fh, indent=1, sort_keys=True, ensure_ascii=False)
        fh.write("\n")
    print()
    print("pilot: %d chapters | lite admitted %d, strong admitted %d (%.0f%%) | "
          "lite rejection %.1f%%"
          % (len(chosen), lite_admitted, strong_admitted, lite_share * 100,
             rejection * 100))
    print("VERDICT: the cheap model is %s" % ("LOST" if lost else "good enough"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
