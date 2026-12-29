"""Identifiers.

Two schemes, declared in the manifest so an agent knows how to cite:

  native     the book's own paragraph numbers (this book: "7.14").  Human
             citable: it is how the book's index and its tables of cases
             refer to passages.

  anchored   content-anchored ids for a book with no native numbering
             ("c05-the-state-of-nature-0"): the chapter, the opening
             words of the paragraph, and a collision counter.  An id that
             survives a re-split, because it is anchored to the text and
             not to a position - a paragraph that moves because something
             else was re-split keeps its id.

The ordinal id an anchored id replaces is kept as an alias, so a citation
made before the change still resolves: the alias table is total, and the
old id still finds the paragraph.
"""
import re
import unicodedata

NATIVE_RE = re.compile(r"^\d{1,2}\.\d{1,3}(?:\.\d{1,3})?$")
SLUG_WORDS = 4
SLUG_MAX = 24


def slug_of(text, words=SLUG_WORDS, cap=SLUG_MAX):
    """A short, readable fingerprint of a paragraph's opening words.

    The opening words are the anchor: a paragraph's end may move, and its
    neighbours may be re-split, but where it begins is what identifies it.
    """
    norm = unicodedata.normalize("NFKC", text or "").lower()
    norm = "".join(ch for ch in norm if not unicodedata.combining(ch))
    tokens = re.findall(r"[a-z0-9]+", norm)
    if not tokens:
        return "x"
    return "-".join(tokens[:words])[:cap].strip("-") or "x"


class IdAssigner:
    def __init__(self, native, front_leaf=0, synthetic=False):
        self.native = native
        self.front_leaf = front_leaf
        self.synthetic = synthetic
        self.counters = {}
        self.used = set()
        self.aliases = {}

    def _next(self, prefix, key):
        k = (prefix, key)
        self.counters[k] = self.counters.get(k, 0) + 1
        return self.counters[k]

    def _legacy_id(self, para):
        """The ordinal id this paragraph used to have."""
        if para.kind == "body" and para.native_marker is None:
            if self.synthetic:
                key = "c%02d" % (para.chapter or 0)
                return "%s-p%04d" % (key, self._next(key, key))
            scope = "fm" if para.leaf_start < self.front_leaf else "bm"
            return "%s-p%04d" % (scope, self._next(scope, scope))
        if para.kind == "heading":
            return "h-%d-%03d" % (para.chapter or 0, self._next("h", para.chapter))
        return "x-%04d" % self._next("x", 0)

    def _anchored_ids(self, paragraphs):
        """A content-anchored id per paragraph, with a collision counter.

        The counter is per chapter and per slug, assigned in reading
        order, so two paragraphs that begin the same way are told apart.
        """
        out = {}
        counters = {}
        for para in paragraphs:
            if para.kind != "body" or para.native_marker:
                continue
            chapter = para.chapter or 0
            slug = slug_of(para.text)
            key = (chapter, slug)
            k = counters.get(key, 0)
            counters[key] = k + 1
            out[id(para)] = "c%02d-%s-%d" % (chapter, slug, k)
        return out

    def assign(self, paragraphs, footnotes):
        anchored = self._anchored_ids(paragraphs) if self.synthetic else {}
        for para in paragraphs:
            if para.kind == "body" and self.native and para.native_marker:
                para.id = para.native_marker
            elif para.kind == "heading":
                para.id = "h-%d-%03d" % (para.chapter or 0,
                                          self._next("h", para.chapter))
            elif para.kind == "body" and para.native_marker is None:
                legacy = self._legacy_id(para)
                para.id = anchored.get(id(para), legacy)
                if legacy != para.id:
                    para.aliases = [legacy]
                    self.aliases[legacy] = para.id
            else:
                para.id = "x-%04d" % self._next("x", 0)
            while para.id in self.used:
                para.id = para.id + "~"
            self.used.add(para.id)
        for note in footnotes:
            if note.get("id"):
                self.used.add(note["id"])
                continue
            note["id"] = "%s-fn-%03d" % (note["chapter_key"], note["n"])
            while note["id"] in self.used:
                note["id"] = note["id"] + "~"
            self.used.add(note["id"])
            note["citation"] = "%s fn %s" % (note["chapter_key"], note["n"])
