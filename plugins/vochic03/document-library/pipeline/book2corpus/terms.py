#!/usr/bin/env python3
"""book2corpus/terms.py - the terms of a book, and the rules they must pass.

Written 26 Nov 2026 by MCode, following the ruling of Claude Opus 5.5 on
the corpus-wide term index (briefs 12, 13 and 14), and the coding practice
of the s2n repository: a header that says what the file is and where the
idea came from, output that is byte-for-byte the same on every run, and the
old file kept beside the new one.

The principle under all of it: THE MODEL PROPOSES, CODE PROVES.  A model
may say that a phrase is a term; every location, every definition span and
every occurrence in the index is found here, in the actual text, by code.
Nothing a model says is written into the index without a span this module
located.

Three objects, and they are kept apart on purpose:

  a term       a phrase as used in one book: its surface form, its
               canonical form, where it was named, what kind it is
  an occurrence where the term appears in its own book
  a concept    a set of terms in different books judged to be one sense

The per-book list is the ground truth.  A wrong merge in the concept layer
must never corrupt a book's own index.

Two lists that are NOT terms, and are kept apart on purpose:

  the seeds    what a book's own text offers: its headings, its captions
               and its recurring phrases.  They are hints for the model and
               nothing else.  A seed is never admitted to the index.
  the rejected the names the model gave that did not survive the code: the
               reason is written down with every one of them.
"""
import json
import os
import re

from . import debris

# the rules version.  It is part of every key the stages compute, so a
# change to the rules invalidates what the rules produced, and nothing else.
RULES_VERSION = 4

# the corpus's own words, and the ones that are never terms
STOPWORDS = frozenset("""
the a an and or but of in on at to for with without from by as is are was
were be been being it its this that these those there here their his her
our your my me him them us they he she we you i not no nor so if then than
because while when where which who whom whose what how why all any both each
few more most other some only own same too very can could may might must
will would shall should do does did done have has had having
one two three four five six seven eight nine ten first second third next
last new old good better best bad worse worst large small long short high
low early late full empty able unable
about per versus vs eg ie etc
figure table page chapter section part note notes source text see also
caption content type none placeholder value data
example examples definition definitions however therefore thus hence
""".split())

# the words that may not end a term: a term is "duty of care", not "care of",
# and it is not "bottom right"
HEAD_BLOCK = frozenset("""
right left top bottom centre center middle front back side end edge
point points number numbers line lines list lists name names
area areas part parts kind kinds type types form forms order orders
""".split())

# the phrases that are a publisher, a place, or the furniture of a book
NON_TERM_PATTERNS = (
    "university press", " press ", " ltd", " inc", " publishing",
    "routledge", "palgrave", "macmillan", "springer", "wiley", "oxford",
    "harvard", "yale", "princeton", "cambridge", " et al",
    "chapter ", "volume ", "edition ", "appendix ", "preface ",
    "foreword ", "acknowledg", "glossary", "bibliograph", "references",
)

# the words that carry a definition in a law code
DEFINITION_PATTERNS = (
    re.compile(r"\bmeans\b", re.I),
    re.compile(r"\bhas the meaning (?:given|assigned)\b", re.I),
    re.compile(r"\bincludes\b", re.I),
    re.compile(r"\bfor the purposes of\b", re.I),
    re.compile(r"\bshall (?:be deemed to|mean)\b", re.I),
)

# a term is a phrase of one to six words
MAX_TERM_WORDS = 6


def canonical(text):
    """The form a term is compared by: folded, joined, without its ends."""
    text = debris.normalise(text)
    for article in ("the ", "a ", "an "):
        if text.startswith(article):
            text = text[len(article):]
            break
    return text


IRREGULAR_PLURALS = {
    # the Latin and Greek plurals, and the English families that no suffix
    # rule can carry.  Every entry is a plural the corpus holds; the
    # singular is the one the book writes.  The table is checked against
    # the corpus own labels, and the pairs it closes are counted.
    "analyses": "analysis", "theses": "thesis", "crises": "crisis",
    "bases": "basis", "axes": "axis", "hypotheses": "hypothesis",
    "diagnoses": "diagnosis", "parentheses": "parenthesis",
    "syntheses": "synthesis", "oases": "oasis", "emphases": "emphasis",
    "phenomena": "phenomenon", "epiphenomena": "epiphenomenon",
    "criteria": "criterion", "curricula": "curriculum",
    "symposia": "symposium", "strata": "stratum", "ganglia": "ganglion",
    "referenda": "referendum", "ova": "ovum", "dicta": "dictum",
    "mitochondria": "mitochondrion", "bacteria": "bacterium",
    "millennia": "millennium", "aquaria": "aquarium",
    "larvae": "larva", "formulae": "formula", "antennae": "antenna",
    "papillae": "papilla", "pinnae": "pinna", "lacunae": "lacuna",
    "vertebrae": "vertebra", "indices": "index", "appendices": "appendix",
    "matrices": "matrix", "vertices": "vertex", "cortices": "cortex",
    "apices": "apex", "stimuli": "stimulus", "foci": "focus",
    "nuclei": "nucleus", "radii": "radius", "cacti": "cactus",
    "syllabi": "syllabus", "alumni": "alumnus", "thesauri": "thesaurus",
    "fungi": "fungus", "termini": "terminus", "uteri": "uterus",
    "genera": "genus", "corpora": "corpus", "opera": "opus",
    "leaves": "leaf", "knives": "knife", "wives": "wife",
    "lives": "life", "wolves": "wolf", "shelves": "shelf",
    "thieves": "thief", "calves": "calf", "selves": "self",
    "loaves": "loaf", "halves": "half", "elves": "elf",
    "scarves": "scarf", "hooves": "hoof", "echoes": "echo",
    "potatoes": "potato", "heroes": "hero", "vetoes": "veto",
    "volcanoes": "volcano", "tornadoes": "tornado",
    "torpedoes": "torpedo", "mosquitoes": "mosquito",
    "tomatoes": "tomato", "cargoes": "cargo", "embargoes": "embargo",
    "haloes": "halo", "buffaloes": "buffalo", "scrapies": "scrapie",
    # the "ses" plurals whose stem ends in a single s: the rule would cut
    # the s and leave "biase" behind, and the corpus holds "bias"
    "biases": "bias", "gases": "gas", "atlases": "atlas",
    "viruses": "virus", "atlanta": "atlanta",
}


def singular(word):
    """The plain singular of a word, so plurals are one term.

    The rules are careful with the words that end in s and are not
    plurals - "bias", "analysis", "stimulus", "hypothesis" - because
    cutting their s made keys that the text could never match:
    "adenovirus" was filed as "adenoviru" and "corpus callosum" as
    "corpu callosum".  A word that ends in "is", "us" or "ss" is left
    alone, and so is one that ends in "as", because its plural takes an
    "es" ("biases", "atlases").

    The "es" family needs a rule for every ending, because one rule
    cannot carry it: "biases" is "bias", "synapses" is "synapse",
    "processes" is "process", "approaches" is "approach" and
    "reflexes" is "reflex".  The plural of a word that ends in s, x, z,
    ch or sh takes "es"; the plural of a word that ends in e takes "s".

    The irregular plurals are in the table above, and the table is read
    first: a word in it is not touched by the rules.
    """
    irregular = IRREGULAR_PLURALS.get(word)
    if irregular:
        return irregular
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and word.endswith("sses"):
        return word[:-2]
    if len(word) > 4 and word.endswith("ches"):
        return word[:-2]
    if len(word) > 4 and word.endswith("shes"):
        return word[:-2]
    if len(word) > 4 and word.endswith("xes"):
        return word[:-2]
    if len(word) > 3 and word.endswith("ses"):
        return word[:-1]
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        if word.endswith("is") or word.endswith("us") or word.endswith("as"):
            return word
        return word[:-1]
    return word


def canonical_form(text):
    """The canonical form of a term: folded, singular, no punctuation."""
    words = canonical(text).split()
    return " ".join(singular(word) for word in words)


def rule_filter(phrase):
    """The last word.  The model names a term; the rules decide.

    An empty string means the phrase passes.  Anything else is the reason
    it does not, and the reason is written down with the rejection.
    """
    original = (phrase or "").strip()
    if not original:
        return "empty"
    words = original.split()
    if len(words) > MAX_TERM_WORDS:
        return "length"
    # the article is stripped for the comparison, but not for the rule:
    # "the journal" is not a term and "journal" is
    tokens = debris.normalise(original).split()
    if not tokens:
        return "empty"
    if all(token in STOPWORDS for token in tokens):
        return "rule_filter"
    if tokens[0] in STOPWORDS:
        return "rule_filter"
    if tokens[-1] in STOPWORDS or tokens[-1] in HEAD_BLOCK:
        return "rule_filter"
    for token in tokens:
        if token not in STOPWORDS and len(token) < 3:
            # "al", "ir", "b", "e": the debris of a scan, not a term
            return "rule_filter"
    folded = " %s " % debris.normalise(original)
    if debris.normalise(original) in debris.FIGURE_BOILERPLATE:
        return "rule_filter"
    for pattern in NON_TERM_PATTERNS:
        if pattern in folded:
            return "rule_filter"
    return ""


def clean_caption(caption):
    """The caption's own words, without the label in front of them.

    A caption names a concept (FIGURE 11.2 Speech problems in Broca's
    aphasia), and the words after the label are the seed.  How much of the
    caption is the term is for the model to narrow and for the code to
    check, so the seed keeps the caption's own words.
    """
    text = (caption or "").strip()
    folded = text.lower()
    if folded in ("none", "caption none", "caption: none", "n/a", "not given"):
        return ""
    text = re.sub(r"^(?:caption|figure|table|fig|chart|plate)\s*[:.\-]\s*", "",
                  text, flags=re.I)
    text = re.sub(r"^(?:FIGURE|TABLE|FIG|Chart|Plate)\s*\d+(?:[.\-]\d+)*\s*[:.\-]?\s*",
                  "", text, flags=re.I)
    text = re.sub(r"\s+", " ", text).strip()
    if not text or text.lower() in ("none", "caption none"):
        return ""
    words = []
    for word in text.split()[:8]:
        stripped = word.strip(".,;:()\"'")
        if stripped:
            words.append(stripped)
    return " ".join(words)


def ngrams(text, size=4):
    """The phrases of a text, shortest first."""
    words = re.findall(r"[A-Za-z][A-Za-z'-]*", text or "")
    out = []
    for start in range(len(words)):
        for length in range(1, size + 1):
            if start + length > len(words):
                break
            phrase = " ".join(words[start:start + length])
            out.append((phrase, start, length))
    return out


def frequent_phrases(text, minimum=3, limit=60):
    """The phrases a book uses often: the seeds, never the terms.

    A seed is a hint.  It is written to index/seeds/ and shown to the model
    as a hint, and it is never admitted to the index on its own.
    """
    counts = {}
    for phrase, _start, length in ngrams(text):
        if length < 2:
            continue
        words = phrase.lower().split()
        if words[0] in STOPWORDS:
            continue
        if words[-1] in STOPWORDS:
            continue
        counts[phrase] = counts.get(phrase, 0) + 1
    ranked = [(count, phrase) for phrase, count in counts.items() if count >= minimum]
    ranked.sort(key=lambda pair: (-pair[0], pair[1]))
    return [(phrase, count) for count, phrase in ranked[:limit]]


# the sentences that define, even when the term is not in quotes
DEFINITION_MARKERS = (
    re.compile(r"\bin this (?:act|context|section|schedule|part|article|order)\b", re.I),
    re.compile(r"\bfor the purposes of\b", re.I),
    re.compile(r"\bherein\b", re.I),
    re.compile(r"\bin this book\b", re.I),
)


# a sentence is not cut after an abbreviation: "Art. 212" is one sentence
ABBREVIATIONS = re.compile(
    r"\b(?:Art|Sec|No|Rep|Sen|Col|Pp|Vol|Ch|Cl|Rr|Ord|Reg)\.$", re.I)


def sentences_of(text):
    """The sentences of a paragraph, with where each one begins."""
    out = []
    at = 0
    for piece in re.split(r"(?<=[.;])\s+", text or ""):
        out.append((piece, at))
        at += len(piece) + 1
    # the pieces that follow an abbreviation are put back together
    merged = []
    for piece, start in out:
        if merged and ABBREVIATIONS.search(merged[-1][0].rstrip()):
            previous, previous_at = merged.pop()
            merged.append((previous + " " + piece, previous_at))
        else:
            merged.append((piece, start))
    return merged


def definition_span(sentence):
    """Where the defined term sits in the sentence that defines it.

    A law code defines a term by quoting it and saying what it means: the
    term "strike" means a cessation of work.  A sentence that merely uses
    the word "means" is not a definition, and the words before it are not
    a term - "it is by no means a handmaiden of the law" defines nothing.
    """
    found = re.search(
        r"[\"\u201c\u2018]([A-Za-z][A-Za-z' \-]{1,60}?)[\"\u201d\u2019']\s+(?:herein\s+)?means\b",
        sentence, re.I)
    if found:
        return found.group(1).strip(), found.start(1), found.end(1)
    if any(marker.search(sentence) for marker in DEFINITION_MARKERS):
        found = re.search(
            r"\b([A-Za-z][A-Za-z' \-]{1,60}?)\s+(?:herein\s+)?means\b",
            sentence, re.I)
        if found:
            return found.group(1).strip(), found.start(1), found.end(1)
    return None, None, None


def law_terms(paragraphs):
    """The terms of a law code: the ones it defines.

    A law code defines its terms, so the code alone knows them.  The
    phrases a code uses often are the same noise a study-notes book has,
    and they are not admitted.
    """
    defined = {}
    for record in paragraphs:
        body = (record.get("text") or "")
        if record.get("kind") not in (None, "body"):
            continue
        scope = " / ".join(record.get("section_path") or [])
        for sentence, at in sentences_of(body):
            if not any(pattern.search(sentence) for pattern in DEFINITION_PATTERNS):
                continue
            term, start, end = definition_span(sentence)
            if not term:
                continue
            term = term.strip()
            if len(term) < 3 or len(term.split()) > MAX_TERM_WORDS:
                continue
            key = canonical_form(term)
            if not key:
                continue
            if rule_filter(term):
                # the rules have the last word here as well: a span that
                # is not a term is not a term, whatever the code said
                continue
            defined.setdefault(key, {
                "term_id": "law:%s" % key,
                "label": term,
                "canonical": key,
                "kind": "defined",
                "scope": scope,
                "definition": {
                    "paragraph": record.get("id"),
                    "chapter": record.get("chapter"),
                    "page": record.get("page_start"),
                    "span": [at + start, at + end],
                    "sentence": sentence.strip()[:400],
                },
            })
    return sorted(defined.values(), key=lambda row: row["term_id"])



def label_words(row):
    """The book's own words for a term, as the scan reads them.

    The canonical is singular and drops the leading article; the book's
    own spelling is neither, and the text is written in the book's own
    spelling.  The words are taken with the tokeniser the text is read
    with, so the two sides of a match agree on what a word is: a letter
    the book writes with a combining mark, or a possessive, is one word
    and not two.
    """
    return tuple(debris.words_of(row.get("label") or ""))


# the routes a term is looked for under, and the order they are tried
ROUTE_RANK = {"canonical": 0, "surface": 1, "head": 2}

# the gap between two words of a term may hold punctuation, but not a
# word, not a line break and not much of anything
GAP_MAX = 12
WORDY = re.compile(r"[^\W_]|\d", re.UNICODE)
ONE_LETTER = re.compile(r"^[^\W\d]$", re.UNICODE)
DIGITS = re.compile(r"^\d+$")


def term_table(rows):
    """The terms of a book as a table: first word -> the phrases and their terms.

    A term is looked for under three phrases: its canonical one, which
    is singular; the book's own spelling; and the head phrase, which is
    the canonical without its parenthetical alias.  The order is fixed, so
    the route that found a term is the first one that matched anywhere.

    A phrase maps to every term that has it, so "acetylcholine" and
    "acetylcholine (ACh)" do not overwrite each other.
    """
    table = {}
    for row in rows:
        term_id = row["term_id"]
        canonical = row.get("canonical") or ""
        seen = set()
        for route, text in (("canonical", canonical),
                            ("surface", row.get("label") or ""),
                            ("head", canonical.split("(")[0])):
            words = tuple(debris.words_of(text))
            if not words or words in seen:
                continue
            seen.add(words)
            table.setdefault(words[0], []).append((words, term_id, route))
    return table


def _gap_allows(gap, before):
    """May two words of a term stand with this gap between them?

    Punctuation is allowed: an initial ("Donald O. Hebb"), a number
    ("Article 17.1"), a comma ("Apex CoVantage, LLC"), a bracket
    ("unconditioned stimulus (UCS)").  A word is not: "working.
    Memory" is two things and not one, so a full stop that ends a word
    of more than one letter is a sentence's end and the gap holds it.
    """
    if len(gap) > GAP_MAX:
        return False
    if "\n" in gap or "\r" in gap:
        return False
    if WORDY.search(gap):
        return False
    if "." in gap and not (ONE_LETTER.match(before) or DIGITS.match(before)):
        return False
    return True


def scan_terms(text, table):
    """Every place a term is found, with the offset and the route.

    The words of the text are read once, with their offsets, and the table
    is looked up at every word.  A term is found under the first route
    that matches it anywhere in the text, so the route is a property of
    the term and not of where it was found.
    """
    words = debris.tokenise_spans(text)
    found = {}
    for start in range(len(words)):
        options = table.get(words[start][0])
        if not options:
            continue
        for phrase, term_id, route in options:
            length = len(phrase)
            if start + length > len(words):
                continue
            if not all(words[start + step][0] == phrase[step]
                       for step in range(length)):
                continue
            apart = False
            for step in range(length - 1):
                gap = text[words[start + step][2]:words[start + step + 1][1]]
                if not _gap_allows(gap, words[start + step][0]):
                    apart = True
                    break
            if apart:
                continue
            found.setdefault(term_id, {}).setdefault(route, []).append(
                words[start][1])
    for term_id in sorted(found):
        routes = found[term_id]
        best = min(routes, key=lambda name: ROUTE_RANK[name])
        for offset in sorted(routes[best]):
            yield term_id, offset, best


def occurrence_counts(text, terms):
    """How often each term appears in its own book.

    The same scan the evidence uses, so the reader's counts and the
    judge's passages cannot disagree.
    """
    counts = {}
    if not terms:
        return counts
    table = term_table(terms)
    for term_id, _offset, _route in scan_terms(text, table):
        counts[term_id] = counts.get(term_id, 0) + 1
    return counts


def write_terms(path, terms):
    """The terms of a book, written the way the corpus writes everything:
    sorted, one object a line, the keys in one order."""
    terms = sorted(terms, key=lambda row: row["term_id"])
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        for row in terms:
            fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
    return len(terms)


def read_terms(path):
    """The terms of a book, read back."""
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out
