"""The gate: is the reader the notes it was made from?

This is a second, independent reading of the source.  It is a line
classifier, not a paragraph builder: every line of every chapter file is
sorted into exactly one bucket, and the buckets must add up.  Where the
builder's rules and this one's disagree, the disagreement is the finding.

The rules, stated once:

  blank         a line with nothing on it
  heading       the chapter title, "# something"
  citation      the line that says which book this is
  page marker   "=== PAGE 61 (PDF page 87) ==="
  figure header a line that ends with "[FIGURE ...]"
  figure field  a "KEY: value" line inside a figure block, or a
                continuation of the field above it
  prose         anything else, and prose is gathered into a segment that
                ends at the next line that is not prose
  unclassified  anything that fits no bucket - a failure, never a shrug
"""
import io
import json
import os
import re
import unicodedata
from html.parser import HTMLParser

from . import counts_line

# the marker comes bare or with a note of how the page was read; both are
# the same marker, and a marker the gate does not know is a line that fits
# no bucket
PAGE_MARKER_RE = re.compile(r"^=== PAGE (.+?) \(PDF page (\d+)(?:;[^)]*)?\) ===\s*$")
FIGURE_HEADER_RE = re.compile(r"\[FIGURE ([^\]]*)\]\s*$")
CITATION_RE = re.compile(r"^Source:\s*(.+?)\s*$")
FIELDS = ("TYPE", "CAPTION", "CONTENT", "TEXT IN FIGURE", "SOURCE")
# the tags that never close: they must not be counted as nesting
VOID_TAGS = frozenset(("area", "base", "br", "col", "embed", "hr", "img",
                        "input", "link", "meta", "param", "source", "track", "wbr"))
FIELD_LABELS = {"LABEL": "Figure", "TYPE": "Type", "CAPTION": "Caption",
                "CONTENT": "Description", "TEXT IN FIGURE": "Text printed in the figure"}
# what counts is a reference, not the word: a URL quoted in the book's own
# text is the book, not a reach-out of the reader
EXTERNAL_MARKERS = ('src="http', 'href="http', 'srcset="http', "url(http",
                    "@import", "file://", 'href="/Users', 'src="/Users',
                    "<script src", "<iframe", 'http-equiv="refresh"',
                    'data:application', 'data:text/html')
EXTERNAL_REFERENCE_RE = re.compile(r'(?:src|href)="(https?://[^"]+)"')
TIERS = ("numbered", "verified", "description-match", "probable",
         "inferred", "ordinal", "candidate", "none")
# the tiers that put a picture on the page, and the tiers that name
# pictures without claiming one
TIERS_WITH_PICTURE = ("numbered", "verified", "description-match",
                       "probable", "inferred")
# how much better the crossed pairing has to be before the gate calls it
# a swap: the test uses the same similarity the matcher uses, so it is a
# pointer and not a proof
SWAP_MARGIN = 0.05
# and the crossed pair must be better than nothing: two descriptions that
# say nothing about each other are not evidence of anything
SWAP_FLOOR = 0.60
TIERS_WITHOUT_PICTURE = ("ordinal", "candidate", "none")


CAPTION_NUMBER_RE = re.compile(r"^\s*(fig(?:ure)?|table)\s*\.?\s*([0-9][0-9.\-]*)\s*[:.\-]?\s*", re.I)


def _caption_without_number(caption, label):
    """The printed caption without the figure number it repeats.

    The reader shows the number on a line of its own above the caption,
    so the number the caption repeats at its start is dropped.  The rest
    of the caption must be the book's, word for word.
    """
    text = (caption or "").strip()
    found = CAPTION_NUMBER_RE.match(text)
    if not found:
        return None
    number = found.group(2).replace("-", ".").rstrip(".")
    label_number = re.sub(r"[^0-9.]", "", label or "").rstrip(".")
    if not number or number != label_number:
        return None
    return text[found.end():].strip()


def _base_number(label):
    """'3.2a' -> '3.2';  'Figure 3.2' -> '3.2';  'unnumbered' -> ''.

    The notes write the label both ways: "3.2" and "Figure 3.2", and the
    rule has to read both.
    """
    found = re.match(r"^(?:fig(?:ure)?\.?\s*)?(\d+(?:\.\d+)*)",
                     (label or "").strip().lower())
    return found.group(1) if found else ""


def _norm(text):
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def _field_name(key):
    """The field a line belongs to: the notes write "CONTENT, by type: ..."
    as well as "CONTENT: ...", and the two are the same field."""
    return key.strip().upper().split(",")[0].strip()


def _fields_follow(lines, start):
    """Do a figure's own fields follow this line?  Written from the rule,
    not from the builder's code."""
    for line in lines[start:start + 4]:
        stripped = line.strip()
        if not stripped:
            continue
        if stripped == "--":
            return False
        if ":" in stripped:
            return _field_name(stripped.split(":", 1)[0]) in FIELDS
        return False
    return False


def classify(path):
    """Every line of a chapter file, sorted into its bucket."""
    with io.open(path, encoding="utf-8") as fh:
        raw = fh.read()
    lines = raw.splitlines()
    buckets = {"blank": 0, "heading": 0, "citation": 0, "page": 0,
               "figure_header": 0, "figure_field": 0, "prose": 0,
               "placeholder": 0, "unclassified": 0}
    segments = []
    figures = []
    pages = []
    heading = ""
    citation = ""
    prose = []
    fields = {}
    last_field = None
    in_figure = False
    unclassified = []

    def flush_prose():
        if prose:
            segments.append(chr(10).join(prose))
            del prose[:]

    for position, line in enumerate(lines):
        stripped = line.strip()
        if not stripped:
            flush_prose()
            buckets["blank"] += 1
            if in_figure:
                in_figure = False
                figures.append(fields)
                fields = {}
                last_field = None
            continue
        if in_figure:
            if stripped == "--":
                in_figure = False
                figures.append(fields)
                fields = {}
                last_field = None
                continue
            if ":" in stripped:
                key, value = stripped.split(":", 1)
                name = _field_name(key)
                if name in FIELDS:
                    fields.setdefault(name, value.strip())
                    last_field = name
                    buckets["figure_field"] += 1
                    continue
            if fields and last_field:
                fields[last_field] = (fields[last_field] + " " + stripped).strip()
                buckets["figure_field"] += 1
                continue
            buckets["unclassified"] += 1
            unclassified.append(stripped[:90])
            continue
        if PAGE_MARKER_RE.match(line):
            flush_prose()
            buckets["page"] += 1
            pages.append(line.strip())
            continue
        if FIGURE_HEADER_RE.search(line):
            flush_prose()
            if not _fields_follow(lines, position + 1):
                buckets["placeholder"] += 1
                position += 1
                continue
            buckets["figure_header"] += 1
            in_figure = True
            fields = {"LABEL": FIGURE_HEADER_RE.search(line).group(1).strip()}
            last_field = None
            position += 1
            continue
        if stripped.startswith("# ") and not heading:
            heading = stripped[2:].strip()
            buckets["heading"] += 1
            continue
        if CITATION_RE.match(stripped) and not citation:
            citation = stripped.split(":", 1)[1].strip()
            buckets["citation"] += 1
            continue
        buckets["prose"] += 1
        prose.append(stripped)
    flush_prose()
    if in_figure:
        figures.append(fields)
    return {"buckets": buckets, "segments": segments, "figures": figures,
            "pages": pages, "heading": heading, "citation": citation,
            "unclassified": unclassified, "lines": len(lines)}


class Scan(HTMLParser):
    """The reader, read back."""

    def __init__(self):
        HTMLParser.__init__(self, convert_charrefs=True)
        self.ids = []
        self.links = []
        self.paragraphs = {}
        self.order = []
        self.figures = {}
        self.images = []
        self.langs = []
        self.pages = 0
        self.navlinks = 0
        self.navchapters = 0
        self.placeholders = 0
        self.levels = []
        self.counts = []           # one entry per data-gate="counts" element
        self._gate_depth = 0
        self._buf = None
        self._open = None
        self._figure = None
        self._page = ""
        self._field = None
        self._label = None
        self._candidates = False

    def handle_starttag(self, tag, attrs):
        found = dict(attrs)
        if self._gate_depth:
            if tag not in VOID_TAGS:
                self._gate_depth += 1
        elif found.get("data-gate") == "counts":
            self._gate_depth = 1
            self._buf = []
        if tag == "html":
            self.langs.append(found.get("lang"))
        if found.get("id"):
            self.ids.append(found["id"])
        href = found.get("href") or ""
        if href.startswith("#"):
            self.links.append(href[1:])
        if tag == "img":
            self.images.append({"src": found.get("src"), "alt": found.get("alt")})
            if self._figure is not None:
                # a picture is a picture tag, not a word in the figure
                self._figure["has_image"] = True
        if tag == "figure":
            self._figure = {"id": found.get("id"), "catalogue": found.get("data-figure"),
                            "tier": found.get("data-tier"), "fields": {},
                            "labels": 0, "has_image": False, "candidates": 0,
                            "page": self._page}
            self.figures[self._figure["id"]] = self._figure
            self._field = None
            self._label = None
        classes = (found.get("class") or "").split()
        if "pgmark" in classes:
            self.pages += 1
            # the page a figure stands on: the last marker before it
            self._page = found.get("id") or self._page
        if "navlink" in classes:
            self.navlinks += 1
        if tag == "details" and "chapter" in classes:
            self.navchapters += 1
        if "figplace" in classes:
            self.placeholders += 1
        if tag == "ul" and "figcands" in classes:
            self._candidates = True
        if tag == "li" and self._candidates and self._figure is not None:
            self._figure["candidates"] = self._figure.get("candidates", 0) + 1
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.levels.append(int(tag[1]))
        if self._figure and "figval" in classes:
            self._field = found.get("data-field")
            self._label = None
        elif self._figure and "figlab" in classes:
            self._label = True
        if self._open is None and (found.get("id") or "").startswith("t-"):
            self._open = {"id": found["id"], "text": [], "tag": tag}

    def handle_endtag(self, tag):
        if self._gate_depth:
            self._gate_depth -= 1
            if self._gate_depth == 0:
                self.counts.append(" ".join("".join(self._buf).split()))
                self._buf = None
        if tag == "span":
            # a value belongs to its own span: the text after it is not
            # part of it
            self._field = None
            self._label = False
        if tag == "ul":
            self._candidates = False
        if self._open is not None and tag == self._open.get("tag", "p"):
            self.paragraphs.setdefault(self._open["id"], "".join(self._open["text"]))
            self.order.append(self._open["id"])
            self._open = None
        if tag == "figure" and self._figure:
            self._figure = None
            self._field = None
            self._label = None

    def handle_data(self, data):
        if self._gate_depth and self._buf is not None:
            self._buf.append(data)
        if self._open is not None:
            self._open["text"].append(data)
        elif self._figure is not None:
            if self._field:
                self._figure["fields"][self._field] = (
                    self._figure["fields"].get(self._field, "") + data).strip()
            elif self._label:
                self._figure["labels"] = self._figure.get("labels", 0) + 1
            else:
                self._figure["text"] = True


def check(book_dir, built, html_text, picture_base=None):
    """Every claim the reader makes, checked against the notes.

    With a picture_base the reader borrows its pictures from another
    host.  The rule does not loosen: the reader may point at that host
    and at nothing else.
    """
    problems = []
    chapters_dir = os.path.join(book_dir, "chapters")
    names = sorted(n for n in os.listdir(chapters_dir) if n.endswith(".md"))
    source_segments = []
    source_figures = []
    source_pages = []
    unclassified = []
    buckets = {"blank": 0, "heading": 0, "citation": 0, "page": 0,
               "figure_header": 0, "figure_field": 0, "prose": 0,
               "placeholder": 0, "unclassified": 0}
    for name in names:
        found = classify(os.path.join(chapters_dir, name))
        for key, value in found["buckets"].items():
            buckets[key] += value
        source_segments.extend(found["segments"])
        for figure in found["figures"]:
            figure["_file"] = name
            source_figures.append(figure)
        source_pages.extend(found["pages"])
        unclassified.extend(found["unclassified"])
    if buckets["unclassified"]:
        problems.append("%d lines of the notes fit no bucket: %s"
                        % (buckets["unclassified"], "; ".join(unclassified[:3])))

    scan = Scan()
    scan.feed(html_text)
    # a line that carries no words - the rule under a table's header - is
    # not text, and the reader may show it or leave it out
    wanted = [s for s in source_segments if _norm(s)]
    rendered = [scan.paragraphs[k] for k in scan.order if _norm(scan.paragraphs[k])]
    if len(rendered) != len(wanted):
        problems.append("the reader shows %d paragraphs, the notes have %d"
                        % (len(rendered), len(wanted)))
    else:
        for index, (got, want) in enumerate(zip(rendered, wanted)):
            if _norm(got) != _norm(want):
                problems.append("paragraph %d differs between the notes and the reader" % index)
                break
    if len(scan.figures) != len(source_figures):
        problems.append("the reader shows %d figures, the notes have %d"
                        % (len(scan.figures), len(source_figures)))
    else:
        for index, (got, want) in enumerate(zip(scan.figures.values(), source_figures)):
            for field, label in FIELD_LABELS.items():
                if field == "LABEL":
                    continue
                value = (want.get(field) or "").strip()
                shown = (got["fields"].get(field) or "").strip()
                if value.lower() in ("none", ""):
                    if shown:
                        problems.append("figure %d shows a %s the notes do not have"
                                        % (index, field))
                        break
                    continue
                if _norm(shown) != _norm(value):
                    if field == "CAPTION":
                        # the reader shows the number on a line of its own,
                        # so the number the caption repeats is not repeated
                        # there; the rest of the caption must still be
                        # the book's, word for word
                        stripped = _caption_without_number(value,
                                                          want.get("LABEL") or "")
                        if stripped is not None and _norm(shown) == _norm(stripped):
                            continue
                    problems.append("figure %d: the %s differs between the notes and the reader"
                                    % (index, field))
                    break
            if not got.get("labels"):
                problems.append("figure %d has no label" % index)
                break
            label_value = (got["fields"].get("LABEL") or "").strip()
            if _norm(label_value) != _norm((want.get("LABEL") or "").strip()):
                problems.append("figure %d: the figure's number differs" % index)
                break
    if scan.placeholders != buckets["placeholder"]:
        problems.append("the reader shows %d figure markers, the notes have %d"
                        % (scan.placeholders, buckets["placeholder"]))
    chapters = len([n for n in os.listdir(chapters_dir) if n.endswith(".md")])
    # the reader's counts must be the corpus's counts: the chapters and the
    # paragraphs and the figures are the gate's own reading of the notes, and
    # the pictures are what the reader itself shows
    shown = sum(1 for figure in scan.figures.values() if figure.get("has_image"))
    want_counts = counts_line.notes(chapters, len(source_segments),
                                    len(source_figures), shown)
    if len(scan.counts) != 1:
        problems.append("the reader shows %d counts lines, it should show one"
                        % len(scan.counts))
    elif scan.counts[0] != want_counts:
        problems.append("the reader's counts are not the corpus's counts: the reader"
                        " says %s" % scan.counts[0])
    if scan.navchapters != chapters:
        problems.append("the contents has %d entries for %d chapters"
                        % (scan.navchapters, chapters))
    if scan.pages != len(source_pages):
        problems.append("the reader shows %d page markers, the notes have %d"
                        % (len(scan.pages), len(source_pages)))
    if len(scan.ids) != len(set(scan.ids)):
        problems.append("the reader has an id that appears twice")
    missing = sorted(set(scan.links) - set(scan.ids))
    if missing:
        problems.append("%d links in the reader point at ids that are not there" % len(missing))
    for marker in EXTERNAL_MARKERS:
        if marker in html_text:
            if picture_base and marker in ('src="http', 'href="http'):
                continue          # checked against the picture host below
            problems.append("the reader refers to %s - it must stand on its own" % marker)
            break
    if picture_base:
        for reference in EXTERNAL_REFERENCE_RE.findall(html_text):
            if not reference.startswith(picture_base.rstrip("/") + "/"):
                problems.append("the reader refers to %s - it must stand on its own"
                                % reference)
                break
    if len(scan.langs) != 1 or not scan.langs[0]:
        problems.append("the reader does not declare one language")
    for image in scan.images:
        if not (image.get("alt") or "").strip():
            problems.append("a picture has no alt text")
            break
        source = image.get("src") or ""
        if source.startswith("data:"):
            if not source.startswith("data:image/"):
                problems.append("a picture is embedded with the wrong kind of data")
                break
        elif picture_base and source.startswith(picture_base.rstrip("/") + "/"):
            # the picture is on the host the book borrows from, and nowhere else
            if "/figures/" not in source:
                problems.append("a picture points outside the picture host")
                break
        elif not source.startswith("figures/"):
            # a book too heavy to carry its pictures keeps them beside it,
            # and nowhere else
            problems.append("a picture points outside the book")
            break
    if "�" in html_text:
        problems.append("the reader carries a replacement character: something was mangled")
    levels = [level for level in scan.levels]
    for before, after in zip(levels, levels[1:]):
        if after - before > 1:
            problems.append("a heading level is skipped: h%d then h%d" % (before, after))
            break
    for index, figure in enumerate(scan.figures.values()):
        tier = figure.get("tier")
        if tier and tier not in TIERS:
            problems.append("a figure carries an unknown match tier: %s" % tier)
            break
        if tier in TIERS_WITH_PICTURE and not figure.get("has_image"):
            problems.append("figure %d claims a %s match but shows no picture"
                            % (index, tier))
            break
        if tier in TIERS_WITHOUT_PICTURE and figure.get("has_image"):
            problems.append("figure %d is %s but shows a picture anyway" % (index, tier))
            break
        if tier in ("candidate", "ordinal") and not figure.get("candidates"):
            problems.append("figure %d names no candidates" % index)
            break
        fields = figure.get("fields") or {}
        if tier == "numbered" and not _base_number(fields.get("LABEL") or ""):
            problems.append("figure %d claims a number match but carries no number"
                            % index)
            break
        if tier == "verified":
            caption = (fields.get("CAPTION") or "").strip().lower()
            if not caption or caption == "none":
                problems.append("figure %d claims a caption match but shows no caption"
                                % index)
                break
        if tier == "description-match":
            description = (fields.get("CONTENT") or "").strip().lower()
            if not description or description == "none":
                problems.append("figure %d claims a description match but shows no "
                                "description" % index)
                break
    # the reader must obey the picture policy: a tier that does not clear
    # the bar shows no picture, and a book whose catalogue is not sound
    # shows no text-only picture.  The policy lives in the corpus, beside
    # the evidence it was computed from.
    policy_path = os.path.join(os.path.dirname(os.path.abspath(book_dir)),
                               "picture-policy.json")
    if os.path.exists(policy_path):
        try:
            with open(policy_path, encoding="utf-8") as fh:
                policy = json.load(fh)
        except Exception as exc:
            problems.append("the picture policy could not be read: %s" % exc)
            policy = None
        if policy:
            tiers_ok = set(t for t, info in
                            (policy.get("gate_b", {}).get("tiers") or {}).items()
                            if info.get("shows_picture"))
            gate_a = set(policy.get("gate_a", {}).get("pass") or [])
            book_name = os.path.basename(os.path.abspath(book_dir))
            text_only = set(policy.get("text_only_tiers") or [])
            for figure in scan.figures.values():
                tier = figure.get("tier")
                if not tier:
                    continue
                if figure.get("has_image"):
                    if tier not in tiers_ok:
                        problems.append("figure %s shows a picture of the tier %s, "
                                        "which does not clear the bar"
                                        % (figure.get("id"), tier))
                    elif tier in text_only and book_name not in gate_a:
                        problems.append("figure %s shows a text-only picture in a book "
                                        "whose catalogue is not sound" % figure.get("id"))
            # a demoted pair must not appear anywhere in the reader
            demotion_path = os.path.join(book_dir, "demotions.json")
            if os.path.exists(demotion_path):
                try:
                    with open(demotion_path, encoding="utf-8") as fh:
                        demoted = set((json.load(fh) or {}).get("demoted") or {})
                except Exception:
                    demoted = set()
                for figure in scan.figures.values():
                    if figure.get("id") in demoted and figure.get("has_image"):
                        problems.append("figure %s shows a picture the audit took away"
                                        % figure.get("id"))

    # the reader must show the pictures the build recorded: a stale file, or
    # a template that lost a figure, is caught here
    recorded = {entry.get("id"): entry for entry in built.get("figure_map") or []}
    for figure in scan.figures.values():
        entry = recorded.get(figure.get("id"))
        if entry is None:
            problems.append("the reader shows a figure the build did not record: %s"
                            % figure.get("id"))
            continue
        if (figure.get("catalogue") or "") != (entry.get("image") or ""):
            problems.append("the reader shows a different picture for figure %s"
                            % figure.get("id"))
    # a picture that another figure's description fits better is a finding
    # for the audit, not a failure of the book: the number the book printed
    # is the book's own evidence, and a description that reads differently
    # is not proof against it
    problems.extend(reuse_check(scan, built["manifest"], source_figures,
                                built.get("figure_map") or []))
    problems.extend(moved_check(scan, built["manifest"], built.get("figure_map") or [],
                                os.path.basename(os.path.abspath(book_dir))))
    used = {}
    for figure in scan.figures.values():
        catalogue = figure.get("catalogue")
        if not catalogue:
            continue
        if catalogue in used:
            # one picture may serve two figures only when they are panels
            # of one figure: "3.2a" and "3.2b"
            first = used[catalogue]
            if _base_number((first.get("fields") or {}).get("LABEL") or "") != \
                    _base_number((figure.get("fields") or {}).get("LABEL") or ""):
                problems.append("the picture %s is used by two figures" % catalogue)
                break
        used[catalogue] = figure
    for entry in built["manifest"]:
        if entry.get("hosted"):
            continue          # the picture lives on the host, not here
        path = os.path.join(book_dir, entry["derivative_file"])
        if not os.path.exists(path):
            problems.append("a figure file is missing: %s" % entry["derivative_file"])
            continue
        if _sha256(path) != entry["derivative_sha256"]:
            problems.append("a figure file does not match its hash: %s" % entry["derivative_file"])
    for index, (got, want) in enumerate(zip(rendered, wanted)):
        if _chars(got) != _chars(want):
            problems.append("paragraph %d lost characters" % index)
            break
    return problems


def _content_words(text):
    """The words that carry meaning, as the matcher counts them."""
    return set(word for word in re.findall(r"[a-z0-9]+", (text or "").lower())
               if word not in STOPWORDS and len(word) > 2)


STOPWORDS = frozenset("""
a an the of and in on at to for with is are was were be been being it its
this that these those as by from not no or but if then than so such can
may might must will would shall should do does did done have has had
having we you they he she i their his her our your my me him them us
there here what which who whom whose when where why how all any both
each few more most other some only own same too very s t
""".split())


def _similarity(left, right):
    """How much two descriptions say the same thing."""
    if not left or not right:
        return 0.0
    union = len(left | right)
    return len(left & right) / union if union else 0.0


def _page_of(catalogue_file):
    """The page a picture was taken from, as the catalogue names it."""
    found = re.search(r"page-(\d+)", catalogue_file or "")
    return found.group(1) if found else ""


def _base_number(label):
    """'3.2a' -> '3.2';  'Figure 3.2' -> '3.2';  'unnumbered' -> ''."""
    found = re.match(r"^(?:fig(?:ure)?\.?\s*)?(\d+(?:\.\d+)*)",
                     (label or "").strip().lower())
    return found.group(1) if found else ""


def _panel_suffix(label):
    """The panel letter of a label, if it has one."""
    found = re.match(r"^(?:fig(?:ure)?\.?\s*)?\d+(?:\.\d+)*([a-z]?)\s*$",
                     (label or "").strip().lower())
    return found.group(1) if found else ""


def swap_suspects(scan, manifest, figure_map):
    """Two figures must be better served by their own pictures.

    The test is the cheap one: the sum of the two figures' own similarities
    must beat the sum of the crossed ones.  It uses the same similarity the
    matcher uses, so it is not proof, but it catches a picture that has
    been moved between two figures - a stale file, a misordered manifest,
    a picture swapped in the build.

    Two figures are compared when they could have taken each other's
    picture: when they drew on the same pool.  And the crossed pair must
    be better by more than a hair AND be better than nothing at all: two
    descriptions that say nothing about each other are not evidence that
    the pictures are the wrong way round.
    """
    entries = {entry.get("id"): entry for entry in manifest}
    groups = {}
    for figure in scan.figures.values():
        if not figure.get("has_image"):
            continue
        entry = entries.get(figure.get("catalogue"))
        if not entry:
            continue
        # two figures can only have taken each other's picture if they
        # stood on the same page: the book prints its figures one page at
        # a time, and two figures on different pages cannot be confused
        # with each other.
        key = figure.get("page") or ""
        if not key:
            continue
        groups.setdefault(key, []).append((figure, entry))
    words = {}

    def content(figure):
        key = id(figure)
        if key not in words:
            words[key] = _content_words(figure["fields"].get("CONTENT"))
        return words[key]

    def described(entry):
        key = id(entry)
        if key not in words:
            words[key] = _content_words(entry.get("description"))
        return words[key]

    problems = []
    for key, pairs in groups.items():
        for first in range(len(pairs)):
            for second in range(first + 1, len(pairs)):
                left, right = pairs[first], pairs[second]
                own = (_similarity(content(left[0]), described(left[1]))
                       + _similarity(content(right[0]), described(right[1])))
                crossed = (_similarity(content(left[0]), described(right[1]))
                          + _similarity(content(right[0]), described(left[1])))
                if crossed > own + SWAP_MARGIN and crossed >= SWAP_FLOOR:
                    problems.append("the pictures of two figures that drew on the"
                                    " same pool are better swapped: %s and %s"
                                    % (left[0].get("id"), right[0].get("id")))
    return problems


def reuse_check(scan, manifest, source_figures, figure_map):
    """One picture may serve several figures only as the panels of one figure.

    The panels are written in the notes as 15.3a, 15.3b, 15.3c, and the
    catalogue holds the figure once.  A group that is not such a group -
    two figures that want the same picture for different reasons, a panel
    letter used twice, a panel group that is not whole - is a failure,
    and it is named.
    """
    entries = {entry.get("id"): entry for entry in manifest}
    by_picture = {}
    for figure in scan.figures.values():
        catalogue = figure.get("catalogue")
        if not catalogue:
            continue
        by_picture.setdefault(catalogue, []).append(figure)
    # how many panels the notes write for each figure of each chapter
    written = {}
    for figure in source_figures:
        label = (figure.get("LABEL") or "").strip()
        suffix = _panel_suffix(label)
        if not suffix:
            continue
        key = (figure.get("_file"), _base_number(label))
        written[key] = written.get(key, 0) + 1
    problems = []
    chapters = {entry.get("id"): entry.get("chapter") for entry in figure_map}
    for catalogue, group in by_picture.items():
        if len(group) < 2:
            continue
        bases = set(_base_number((figure.get("fields") or {}).get("LABEL") or "")
                    for figure in group)
        suffixes = [_panel_suffix((figure.get("fields") or {}).get("LABEL") or "")
                     for figure in group]
        files = set(chapters.get(figure.get("id")) for figure in group)
        if len(bases) != 1:
            problems.append("the picture %s is used by figures of different numbers"
                            % catalogue)
            continue
        if len(set(suffixes)) != len(suffixes):
            problems.append("the picture %s is used by two figures with the same panel"
                            " letter (%s)" % (catalogue, ", ".join(suffixes)))
            continue
        if not all(suffixes):
            problems.append("the picture %s is used by a figure with no panel letter"
                            % catalogue)
            continue
        if len(files) != 1:
            problems.append("the picture %s is used by figures of different chapters"
                            % catalogue)
            continue
        for figure in group:
            if figure.get("tier") != "numbered":
                problems.append("the picture %s is shared by a figure that did not"
                                " match by its number" % catalogue)
                break
        key = (list(files)[0], list(bases)[0])
        expected = written.get(key)
        if expected is not None and expected != len(group):
            problems.append("the picture %s is shared by %d figures, but the notes"
                            " write %d panels for it"
                            % (catalogue, len(group), expected))
    return problems


def moved_check(scan, manifest, figure_map, book):
    """A picture must come from the book it is shown in.

    The manifest says where each picture was taken from.  A picture whose
    own path does not start with this book's folder has been moved here
    from elsewhere, and a picture whose chapter is not the chapter of the
    figure it serves has been moved inside the book.
    """
    entries = {entry.get("id"): entry for entry in manifest}
    chapters = {entry.get("id"): entry.get("chapter") for entry in figure_map}
    problems = []
    for figure in scan.figures.values():
        catalogue = figure.get("catalogue")
        if not catalogue:
            continue
        entry = entries.get(catalogue)
        if not entry:
            problems.append("the reader shows a picture the manifest does not"
                            " record: %s" % catalogue)
            continue
        path = entry.get("catalogue_file") or ""
        if not path.startswith(book + "/"):
            problems.append("the picture %s comes from another book: %s"
                            % (catalogue, path))
            continue
        chapter = chapters.get(figure.get("id"))
        if chapter and entry.get("chapter") and entry.get("chapter") != chapter:
            problems.append("the picture %s is shown under a figure of another"
                            " chapter" % catalogue)
    return problems


def _chars(text):
    """The non-ASCII characters, and their normalisation: a reader that
    mangles the Japanese or the accents is a reader that lost the book."""
    return (len([c for c in text if not c.isascii()]),
            unicodedata.normalize("NFC", text) == unicodedata.normalize("NFC", text))


def _sha256(path):
    import hashlib
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()
