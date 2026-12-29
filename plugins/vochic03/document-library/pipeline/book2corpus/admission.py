"""Admission: the rules that decide whether a name belongs in the index.

The model proposes names; this decides.  Three things make the decision
trustworthy.  Every decision carries the id of the rule that made it, so
the corpus can say how many names each rule turned away and a person can
look at the ones a rule turned away in a hurry.  A rule that fails a gold
term fails loudly: the gold set is the books' own words, so the check is
in the tests and in the replay, not in someone's memory.  And a name the
rules are unsure about is not dropped but held in a tier of its own,
counted apart, with a way out.

The rules changed twice, for reasons worth keeping.  The first version
banned any token shorter than three characters, and it treated a long
list of adjectives as if they were function words.  It killed 9,800 of
82,922 names - among them "C fibers", "CT", "short-term memory" and
"Wernicke's area".  The second version was measured against the gold
set, the books' own indexes, and the gold set found four more faults in
it: a corporate suffix read as a publisher when it was the book's own
abbreviation ("long-term depression (LTD)"), a university read as a
publisher in the middle of a real term ("Yale Attitude Change
Programme"), a modal read as a function word when it was a noun ("free
will"), and a name's own parenthetical read as part of the name.

The tiers, per the ruling of Claude Fable 5.2 (27 Nov 2026):
  admit      the name is a term
  quarantine the name may be a term; it is held, counted, and reviewed
  reject     the name is not a term

Rules version 5.  It is part of every key the stages compute.
"""
import re
import unicodedata

RULES_VERSION = 5

# --- the verdicts ---------------------------------------------------------
ADMIT = "admit"
QUARANTINE = "quarantine"
REJECT = "reject"

# --- the rule ids ---------------------------------------------------------
EMPTY = "R01_empty"
NO_TOKENS = "R02_no_tokens"
TOO_MANY_WORDS = "R03_too_many_words"
ALL_STOPWORDS = "R04_all_stopwords"
STOPWORD_OPEN = "R05_stopword_open"
STOPWORD_CLOSE = "R06_stopword_close"
HEAD_CLOSE = "R07_head_close"
SHORT_TOKEN = "R08_short_token"
PUBLISHER = "R09_publisher"
FURNITURE = "R10_furniture"
NOT_VERBATIM = "R11_not_verbatim"
LONG_NO_SHAPE = "R12a_long_without_shape"
INDEX_ONLY = "R12b_index_only"
CAPTION_ONLY = "R12c_caption_only"

ALL_RULES = (EMPTY, NO_TOKENS, TOO_MANY_WORDS, ALL_STOPWORDS, STOPWORD_OPEN,
             STOPWORD_CLOSE, HEAD_CLOSE, SHORT_TOKEN, PUBLISHER, FURNITURE,
             NOT_VERBATIM, LONG_NO_SHAPE, INDEX_ONLY, CAPTION_ONLY)

# --- the closed-class core ------------------------------------------------
# Function words only.  The first version also held "long", "short",
# "large", "small", "good", "first" and the numerals; those are content
# words, and "short-term memory" is a term.
STOPWORDS = frozenset("""
the a an and or but of in on at to for with without from by as
is are was were be been being am
it its this that these those there here
his her their our your my me him them us they he she we you i
not no nor so if then than because while when where which who whom whose what how why
all any both each few more most other some only own same too very
can could may might must shall should will would do does did done have has had having
about per
versus vs eg ie etc
see also
""".split())

# The function words that may not OPEN a term.  A closed list, not the
# whole core: "Me Too" and "I Am Dolphin" are titles, and the gold set
# found them.
OPEN_STOP = frozenset("""
the a an of and or but nor if because while when where which who whom
whose what how why although though unless until since as by for from in
into on onto to with without within about above across after against along
among around at before behind below beneath beside between beyond during
except inside near off outside over past per regarding through throughout
toward towards under underneath up upon via versus vs eg ie etc than
""".split())

# The function words that may not END a term.  Closed as well, and it is
# a shorter list than the core: "free will", "psychological well being"
# and "Generation Me" are terms, and the modal and the participle are
# nouns there.
CLOSE_STOP = frozenset("""
the a an of and or but nor if because while when where which who whom
whose although though unless until since than that these this those there
here his her their our your my me him them us they he she we you i
is are was were be been has have had do does did done with without within
about above across after against along among around at before behind below
beneath beside between beyond during except inside near off outside over
past per regarding through throughout toward towards under underneath upon
via versus vs eg ie etc
""".split())

# The words that may not end a term: a term is "duty of care", not "care
# of".  Only positional words belong here.  "area", "point", "name" and
# "form" are real endings - "fusiform face area" is a term - and banning
# them cost 710 names.
HEAD_BLOCK = frozenset("""
right left top bottom centre center middle front back side end edge
""".split())

# The words that are the furniture of a book and never a term on their
# own.  They are not banned as words: "table", "figure" and "index" sit
# inside real terms ("the corruption perceptions index").  What is debris
# is a furniture word with a number after it: "Figure 3", "Table 2.1".
FURNITURE_WORDS = frozenset("""
figure fig figs table tab page pages chapter chap appendix appendices
plate plates panel
""".split())

FURNITURE_LAST = frozenset("""
contents caption glossary bibliography references preface foreword
""".split())

# A publisher, a place, or a phrase from the front of the book.  Matched on
# WHOLE TOKENS, so "Press" is caught and "pressing" is not.  The
# corporate suffixes must be written as a company writes them: the
# gold set found "long-term depression (LTD)" refused because "ltd" was
# read as a company.
PUBLISHER_PHRASES = (
    ("university", "press"),
    ("publishing",),
    ("publisher",),
    ("routledge",),
    ("palgrave",),
    ("macmillan",),
    ("springer",),
    ("wiley",),
    ("et", "al"),
)

# These are the company forms: a company writes "Ltd", not "ltd".
PUBLISHER_EXACT = ("Ltd", "Inc", "Press", "LLP", "PLC", "Co")

# These are places and schools.  On their own they are a publisher or a
# place; inside a name they are not: "Yale Attitude Change Programme" is
# a term, and the gold set said so.
STANDALONE_PLACES = ("oxford", "harvard", "yale", "princeton", "cambridge")

MAX_TERM_WORDS = 6

GREEK = set("αβγδεζηθικλμνξοπρστυφχψωΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ")

# The shapes a long name may have.  A statute, a case, or a title with a
# lower-case "of" or "and" in it.
STATUTE_RE = re.compile(
    r"\b(?:Act|Order|Regulations|Code|Rules|Statute)\b", re.I)
CASE_RE = re.compile(r"\bv\.?\s|\bversus\b", re.I)
TITLE_MINOR = frozenset("""
of and the for in on to de van von der la le du dos das
""".split())

# The Latin words that open a real term in a law corpus.
LATIN_OPEN = frozenset("""
in re ex vis inter intra de del della dei versus et
""".split())

_PUNCT = ".,;:!?()[]{}\"'*"
_LINE_BREAK_HYPHEN = re.compile(r"-[ \t]*\n[ \t]*")
_DASH = re.compile(r"[\u2010\u2011\u2012\u2013\u2014\u2212]")


def head_of(text):
    """The name without its parenthetical.

    A name may carry an alias in brackets: "functional near-infrared
    spectroscopy (fNIRS)", "unconditioned stimulus (US)", "d-prime
    (d')".  The alias is not part of the name, so the rules judge the
    head and leave the alias alone.  The gold set found the rules
    refusing "MAOA (monoamine oxidase A)" because the alias ended with
    a word the rules do not allow a name to end with.
    """
    text = (text or "").strip()
    cut = text.find("(")
    if cut <= 0:
        return text, ""
    return text[:cut].strip(), text[cut:].strip()


def tokens(text):
    """The tokens of a name, for the rules.

    A hyphenated compound is one token and an apostrophised word is one
    token, so "omega-3 fatty acids" is three tokens and not five, and
    "Wernicke's" does not leave a stranded "s".
    """
    out = []
    for raw in (text or "").split():
        raw = raw.strip().strip(_PUNCT).strip("-")
        if not raw:
            continue
        if not any(ch.isalnum() for ch in raw):
            continue
        out.append(raw)
    return out


def fold(text):
    """The form a name is compared by.

    NFKC, then the ligatures and the dashes a PDF or a scan makes, then
    the diacritics off, then case folded.  A dash becomes a space, the
    way the corpus has always compared phrases, so "occipito-temporal"
    and "occipitotemporal" are the same two words.
    """
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", text)
    text = (text.replace("\ufb00", "ff").replace("\ufb01", "fi")
                .replace("\ufb02", "fl").replace("\ufb03", "ffi")
                .replace("\ufb04", "ffl"))
    text = _LINE_BREAK_HYPHEN.sub("", text)
    text = _DASH.sub(" ", text)
    text = "".join(c for c in unicodedata.normalize("NFD", text)
                   if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", text).strip().casefold()


def fold_tokens(text):
    """The folded words of a text: the runs of letters and digits."""
    return re.findall(r"[a-z0-9]+", fold(text))


# --- the citation tier -----------------------------------------------------
# A law book's index carries the cases it talks about and the judges who
# decided them; a psychology book carries the authors it cites.  Those are
# names, not senses that two books can share: a person named in six books
# is a person, not a concept.  They stay in the book's own index and are
# held back from the link stage.
#
# The rules are deliberately narrow.  A shape alone is not enough:
# "vitamin A" and "Abbott J" have the same shape and different natures,
# and only the book the entry came from tells them apart.  The law
# corpora corroborate a name, the books' own name indexes corroborate a
# name, and nothing else does.
#
# Every shared form the tier could touch is labelled by hand in
# tests/fixtures/citation_tier_labels.json - a person, a case, a term or
# junk - and the rules have to reproduce those labels.
CITATION_RULES_VERSION = 2

# a case name: a party, a standalone v, a party
CASE_SHAPE = re.compile(r"(^|\s)v\.?(\s|$)", re.I)
# the titles a judge's name carries in a law book's index
JUDGE_ABBR = frozenset(["cj", "jj", "lj", "kb", "hl", "cb", "lc",
                         "mr", "mrs", "dr", "sc", "pc", "ja", "pj"])
# an initial: one letter, with the periods a name index prints
INITIAL = re.compile(r"^[A-Za-z]\.?$")
# a row of initials written without a space: "R.P.", "M.E.P."
INITIAL_ROW = re.compile(r"^([A-Za-z]\.)+[A-Za-z]?$")
# the suffixes a company carries, which are not a given name
COMPANY_SUFFIX = frozenset(["ltd", "inc", "plc", "llc", "co",
                           "corp", "gmbh"])

HELD_NONE = (False, "")
HELD_CASE = (True, "C01_case_shape")
HELD_SURNAME = (True, "C02_surname_given")
HELD_ABBR = (True, "C03_judge_abbrev")
HELD_INITIAL = (True, "C04_judge_initial")

# a scope is a name index when this much of it is names
PEOPLE_FRACTION = 0.5
PEOPLE_MINIMUM = 5


def personal_tail(label):
    """The name after a comma, when it reads as a person's name.

    "Freud, S.", "Allport, Gordon W." and "Rousseau, Jean-Jacques"
    are people; "Constitution of Ireland, 1937", "Copyright, Designs
    and Patents Act 1988" and "memory, working" are not.  A name is a
    row of words that all begin with a capital, and not a year and not
    a company suffix.
    """
    text = (label or "").strip()
    if "," not in text:
        return False
    tail = text.rsplit(",", 1)[1].strip()
    if not tail:
        return False
    words = tail.split()
    if not words:
        return False
    if "".join(words).replace(".", "").isdigit():
        return False
    for word in words:
        letters = [ch for ch in word if ch.isalpha()]
        if not letters or not letters[0].isupper():
            return False
    if len(words) == 1:
        if INITIAL_ROW.match(words[0]):
            return True
        if words[0].lower() in COMPANY_SUFFIX:
            return False
        if words[0].isupper() and len(words[0]) > 2:
            return False
    return True


def people_shaped(label):
    """True when the label reads as a name, the way the books file them.

    The test is a surname with a name, or a judge's title.  It does not
    use the single-letter shape, so the scope census below cannot
    confirm itself.
    """
    text = (label or "").strip()
    words = text.split()
    if len(words) < 2:
        return False
    if personal_tail(text):
        return True
    return words[-1].strip(",.").lower() in JUDGE_ABBR


def is_people_scope(labels):
    """True when a scope is the book's own name index."""
    items = list(labels)
    if len(items) < PEOPLE_MINIMUM:
        return False
    names = sum(1 for label in items if people_shaped(label))
    return names >= PEOPLE_FRACTION * len(items)


def citation_tier(label, books=(), law_books=frozenset(),
                  people_scope=False):
    """Is this entry a name rather than a sense?  The answer and the rule.

    The rule id is part of the answer, so the corpus can say how many
    entries each rule held back, and a person can look at them.
    """
    text = (label or "").strip()
    words = text.split()
    if len(words) < 2:
        return HELD_NONE
    in_law = any(book in law_books for book in books)
    if CASE_SHAPE.search(text) and not personal_tail(text):
        return HELD_CASE
    if personal_tail(text) and (people_scope or in_law):
        return HELD_SURNAME
    last = words[-1].strip(",.").lower()
    if last in JUDGE_ABBR and in_law:
        return HELD_ABBR
    if INITIAL.match(words[-1].strip(",")) and in_law:
        return HELD_INITIAL
    return HELD_NONE


def licensed(token, attested=frozenset()):
    """The licence a short token needs.

    A token shorter than three characters is debris when it is ordinary
    prose - "al", "ir" - and is a term when it carries its own mark: an
    acronym ("CT", "ACh"), a digit ("fNIRS", "A1"), a Greek letter, a
    hyphenated compound ("co-contraction"), or a word the book itself
    uses.
    """
    if not token:
        return False
    if any(ch.isdigit() for ch in token):
        return True
    if any(ch in GREEK for ch in token):
        return True
    if any(ch.isupper() for ch in token):
        return True
    if "-" in token:
        return True
    if token.casefold() in attested:
        return True
    return False


def _is_publisher(toks, lowered):
    for phrase in PUBLISHER_PHRASES:
        n = len(phrase)
        for i in range(len(toks) - n + 1):
            if tuple(lowered[i:i + n]) == phrase:
                return True
    for tok in toks:
        if tok in PUBLISHER_EXACT:
            return True
    # a place on its own is a place
    if len(toks) == 1 and lowered[0] in STANDALONE_PLACES:
        return True
    return False


def _is_furniture(toks, lowered):
    """The furniture of a book: a word of the apparatus and a number.

    "Figure 3" and "Table 2.1" are debris.  "table" and "figure" alone
    are not: "the corruption perceptions index" and "Impossible figures"
    are terms.
    """
    for i, tok in enumerate(lowered):
        if tok in FURNITURE_WORDS:
            if i + 1 < len(toks) and re.match(r"^\d", toks[i + 1]):
                return True
            if tok in ("appendix", "appendices") and i + 1 < len(toks) \
                    and re.match(r"^[a-z]$", lowered[i + 1]):
                return True
    return False


def _has_title_shape(toks):
    """A title with a lower-case "of" or "and" in it: a manual, an act."""
    minor = 0
    for tok in toks:
        if tok in TITLE_MINOR:
            minor += 1
        elif tok[:1].islower():
            return False
    return minor > 0 and len(toks) >= 3


class Profile:
    """What a corpus is, and what its rules are.

    One engine, two profiles.  The prose profile is English psychology
    textbooks; the law profile lets a Latin word open a term ("In re"),
    admits a statute or a case by its shape, and counts its own
    positions.
    """

    def __init__(self, kind="prose", max_words=MAX_TERM_WORDS,
                 latin_open=False, structural=False, short_words=frozenset()):
        self.kind = kind
        self.max_words = max_words
        self.latin_open = latin_open
        self.structural = structural
        self.short_words = short_words

    def as_dict(self):
        return {"kind": self.kind, "max_words": self.max_words,
                "latin_open": self.latin_open, "structural": self.structural,
                "short_words": sorted(self.short_words),
                "rules_version": RULES_VERSION}


PROSE = Profile()
LAW = Profile(kind="law", max_words=MAX_TERM_WORDS, latin_open=True,
               structural=True,
               short_words=frozenset(["v", "i", "ii", "iii", "iv",
                                      "in", "re", "ex", "de", "et"]))


def profile_for(book, kind=None):
    """The profile of a book: prose unless the caller says law."""
    return LAW if kind == "law" else PROSE


def admit(name, profile=PROSE, attested=frozenset(), book_text=None,
          caption_text=None, index_terms=frozenset()):
    """The decision on one name.

    Returns a dict with "verdict" (admit, quarantine or reject), "rule"
    (the id of the rule that decided it) and "reason" (a sentence for a
    person).
    """
    original = (name or "").strip()
    if not original:
        return {"verdict": REJECT, "rule": EMPTY,
                "reason": "the name is empty"}

    head, alias = head_of(original)
    judged = head if head else original
    toks = tokens(judged)
    if not toks:
        return {"verdict": REJECT, "rule": NO_TOKENS,
                "reason": "the name has no tokens"}

    lowered = [t.casefold() for t in toks]
    folded = fold(original)

    # the length rule.  A long name needs a shape; a name the book
    # indexes but the body does not carry is held for a person.
    if len(toks) > profile.max_words:
        if profile.structural and (STATUTE_RE.search(original)
                                   or CASE_RE.search(original)):
            pass
        elif _has_title_shape(toks):
            pass
        elif folded in index_terms:
            return {"verdict": QUARANTINE, "rule": INDEX_ONLY,
                    "reason": "the book indexes this name but the body "
                              "does not carry it"}
        else:
            return {"verdict": REJECT, "rule": TOO_MANY_WORDS,
                    "reason": "the name has %d words and no shape"
                              % len(toks)}

    # the stopwords are matched on the word as it stands: a capitalised
    # "A" is not the article, and "The Big Bang" keeps its "The".
    if all(t in STOPWORDS for t in toks):
        return {"verdict": REJECT, "rule": ALL_STOPWORDS,
                "reason": "every word is a function word"}

    if toks[0] in OPEN_STOP and not (profile.latin_open
                                     and lowered[0] in LATIN_OPEN):
        return {"verdict": REJECT, "rule": STOPWORD_OPEN,
                "reason": "the name opens with the function word %r" % toks[0]}

    if toks[-1] in CLOSE_STOP:
        return {"verdict": REJECT, "rule": STOPWORD_CLOSE,
                "reason": "the name ends with the function word %r" % toks[-1]}
    if lowered[-1] in HEAD_BLOCK:
        return {"verdict": REJECT, "rule": HEAD_CLOSE,
                "reason": "the name ends with the position word %r" % toks[-1]}
    if lowered[-1] in FURNITURE_LAST:
        return {"verdict": REJECT, "rule": FURNITURE,
                "reason": "the name ends with the furniture word %r" % toks[-1]}

    for tok, low in zip(toks, lowered):
        if tok in STOPWORDS:
            continue
        if len(tok) < 3 and not licensed(tok, attested) \
                and low not in profile.short_words:
            return {"verdict": REJECT, "rule": SHORT_TOKEN,
                    "reason": "the token %r has no licence" % tok}

    if _is_publisher(toks, lowered):
        return {"verdict": REJECT, "rule": PUBLISHER,
                "reason": "the name is a publisher or a place"}

    if _is_furniture(toks, lowered):
        return {"verdict": REJECT, "rule": FURNITURE,
                "reason": "the name is the furniture of a book"}

    if book_text is not None and not book_text.contains(original):
        if caption_text is not None and caption_text.contains(original):
            return {"verdict": QUARANTINE, "rule": CAPTION_ONLY,
                    "reason": "the name occurs only in a figure caption"}
        return {"verdict": REJECT, "rule": NOT_VERBATIM,
                "reason": "the name does not occur in the book"}

    return {"verdict": ADMIT, "rule": "", "reason": ""}


def edit_distance_at_most(a, b, limit):
    """True when a and b are within limit edits of each other."""
    if abs(len(a) - len(b)) > limit:
        return False
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        current = [i]
        best = i
        for j, cb in enumerate(b, 1):
            value = min(previous[j] + 1, current[j - 1] + 1,
                        previous[j - 1] + (ca != cb))
            current.append(value)
            if value < best:
                best = value
        if best > limit:
            return False
        previous = current
    return previous[-1] <= limit


class BookText:
    """The text of a book, folded once, so every name is cheap to check.

    The lookup is exact first: the name's words must stand together, in
    their own order, in the book's words.  Only if that fails is the
    fuzzy path used, and it allows one word of the name to be off by up
    to two characters, which is what a scan does to a word.
    """

    def __init__(self, text, tolerance=2):
        self.tokens = fold_tokens(text)
        self.positions = {}
        for i, tok in enumerate(self.tokens):
            self.positions.setdefault(tok, []).append(i)
        self.tolerance = tolerance
        self.set = set(self.tokens)

    def _near(self, a, b):
        if a == b:
            return True
        if len(a) < 8 or len(b) < 8:
            return False
        if abs(len(a) - len(b)) > self.tolerance:
            return False
        if a[0] != b[0] and a[-1] != b[-1]:
            return False
        return edit_distance_at_most(a, b, self.tolerance)

    def _exact_at(self, start, needle):
        window = self.tokens[start:start + len(needle)]
        return len(window) == len(needle) and window == needle

    def contains(self, name):
        """Does the name occur in the book?"""
        needle = fold_tokens(name)
        if not needle:
            return False
        n = len(needle)
        for i, tok in enumerate(needle):
            if tok in self.positions:
                for pos in self.positions[tok]:
                    start = pos - i
                    if start >= 0 and self._exact_at(start, needle):
                        return True
        if self.tolerance <= 0:
            return False
        # the fuzzy path: one word may be off by a character or two
        for i, tok in enumerate(needle):
            if tok in self.positions:
                for pos in self.positions[tok]:
                    for shift in (i, -i):
                        start = pos + shift
                        if start < 0:
                            continue
                        window = self.tokens[start:start + n]
                        if len(window) < n:
                            continue
                        bad = [k for k in range(n) if window[k] != needle[k]]
                        if len(bad) == 1 and self._near(needle[bad[0]],
                                                      window[bad[0]]):
                            return True
        return False
