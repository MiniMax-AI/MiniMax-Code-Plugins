"""The notes corpora: study notes turned into a book reader.

The notes in these corpora are plain text with two structures in them.  A
page marker says which page of the book a stretch of text came from.  A
figure block records a visual: its type, the caption the book printed, a
written description of what it shows, the text printed inside it, and
where the description came from.

The pictures themselves live in a separate library of images taken from the
books' own PDFs.  This finds the image for each figure on evidence - the
printed caption, then the page, then the order on the page - and puts it
next to the description, saying how it was matched.  A figure whose image
cannot be found on evidence keeps its description and says so.

Nothing is cleaned up and nothing is summarised: the notes are the corpus,
and the reader shows them as they are.
"""
import base64
import hashlib
import io
import json
import os
import re
from html.parser import HTMLParser

from . import counts_line
from . import index_block
from . import figures

# The marker comes in two shapes: bare, and with a note of how the page
# was read ("; read from the image: OCR mode").  Both are the same
# marker, and a marker that is not recognised loses the page it names.
PAGE_RE = re.compile(r"^=== PAGE (.+?) \(PDF page (\d+)(?:;[^)]*)?\) ===\s*$")
FIGURE_RE = re.compile(r"\[FIGURE ([^\]]*)\]\s*$")
CITATION_RE = re.compile(r"^Source:\s*(.+?)\s*$")
FIELDS = ("TYPE", "CAPTION", "CONTENT", "TEXT IN FIGURE", "SOURCE")
FIGURE_INDEX = "agent-index"
MAX_EDGE = 1200
WEBP_QUALITY = 76
EMBED_BUDGET = 14 * 1024 * 1024
SOFT_BUDGET = 25 * 1024 * 1024
HARD_BUDGET = 50 * 1024 * 1024
LEVELS = ((1200, 76), (1000, 70), (900, 66))
RECORDS = {}
CATALOGUE = {}


def _norm(text):
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def _sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parse_chapter(path):
    """One chapter file: its title, its citation and its blocks.

    A paragraph is a run of lines separated by a blank line.  A figure
    block is a header line - which may carry a prefix such as
    "FIGURES ON THIS PAGE:" - followed by its fields and a "--".
    """
    with io.open(path, encoding="utf-8") as fh:
        lines = fh.read().splitlines()
    title = ""
    citation = ""
    blocks = []
    page = None
    pdf_page = None
    paragraph = []
    index = 0

    def flush_paragraph():
        if paragraph:
            blocks.append({"kind": "paragraph", "text": chr(10).join(paragraph),
                           "page": page, "pdf_page": pdf_page})
            del paragraph[:]

    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        found = PAGE_RE.match(line)
        if found:
            flush_paragraph()
            page = found.group(1)
            pdf_page = found.group(2)
            blocks.append({"kind": "page", "text": stripped, "page": page,
                           "pdf_page": pdf_page})
            index += 1
            continue
        found = FIGURE_RE.search(line)
        if found:
            flush_paragraph()
            if not _fields_follow(lines, index + 1):
                # a marker that says a figure sits here, not a figure's own
                # record: the notes write it where the picture is
                blocks.append({"kind": "placeholder", "text": found.group(1).strip(),
                               "page": page, "pdf_page": pdf_page,
                               "fields": {}, "label": found.group(1).strip()})
                index += 1
                continue
            fields = {}
            last_field = None
            cursor = index + 1
            while cursor < len(lines):
                nxt = lines[cursor].strip()
                if nxt == "--" or nxt == "":
                    break
                if ":" in nxt:
                    key, value = nxt.split(":", 1)
                    name = field_name(key)
                    if name in FIELDS:
                        fields.setdefault(name, value.strip())
                        last_field = name
                        cursor += 1
                        continue
                # a line that fits no field belongs to the field above it:
                # the descriptions are written over several lines
                if fields and last_field:
                    fields[last_field] = (fields[last_field] + " " + nxt).strip()
                cursor += 1
            blocks.append({"kind": "figure", "text": "", "page": page,
                           "pdf_page": pdf_page, "fields": fields,
                           "label": found.group(1).strip()})
            index = cursor + 1
            continue
        if stripped.startswith("# ") and not title:
            title = stripped[2:].strip()
            index += 1
            continue
        found = CITATION_RE.match(stripped)
        if found and not citation:
            citation = found.group(1)
            index += 1
            continue
        if not stripped:
            flush_paragraph()
            index += 1
            continue
        paragraph.append(stripped)
        index += 1
    flush_paragraph()
    return {"title": title, "citation": citation, "blocks": blocks}


def field_name(key):
    """The field a line belongs to: the notes write "CONTENT, by type: ..."
    as well as "CONTENT: ...", and the two are the same field."""
    return key.strip().upper().split(",")[0].strip()


def _fields_follow(lines, start):
    """Do a figure's own fields follow this line?"""
    for line in lines[start:start + 4]:
        stripped = line.strip()
        if not stripped:
            continue
        if stripped == "--":
            return False
        if ":" in stripped:
            return field_name(stripped.split(":", 1)[0]) in FIELDS
        return False
    return False


def _catalogue(library):
    """The whole catalogue, read once, grouped by book.

    The file is 31 MB and there are 38 books in it: reading it once per
    book made a build read it 38 times.  This reads it once and hands out
    the group each book needs.
    """
    if library in CATALOGUE:
        return CATALOGUE[library]
    index = os.path.join(library, FIGURE_INDEX + ".jsonl")
    grouped = {}
    if os.path.exists(index):
        with io.open(index, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                record = json.loads(line)
                grouped.setdefault(record.get("book"), []).append(record)
    CATALOGUE[library] = grouped
    return grouped


def _all_records(library, book):
    """Every catalogue record for one book."""
    return list(_catalogue(library).get(book, []))


def records_for(library, book):
    """The catalogue records for one book.

    The whole book, not one chapter.  The page is what finds a picture,
    and a chapter's name is only one of the keys: a catalogue that names
    some chapters and not others must not cut the pictures away.
    """
    key = "book|%s" % book
    if key not in RECORDS:
        RECORDS[key] = _all_records(library, book)
    return RECORDS[key]


def match_figures(blocks, records, library=None):
    """Give every figure block an image, on evidence, and say how.

    The blocks are the whole book's: the passes run one tier at a time
    over all of them, so that "the picture left on the page" means the
    same thing wherever it is read.
    """
    return figures.match(blocks, records, library)


def _manifest_entries(book_dir):
    """The manifest of the last build, read once.

    It used to be read once per picture: a book with 385 pictures read
    and parsed the whole manifest 385 times, which was most of the build.
    """
    manifest_path = os.path.join(book_dir, "figures.json")
    if not os.path.exists(manifest_path):
        return {}
    try:
        with open(manifest_path, encoding="utf-8") as fh:
            return {e.get("id"): e
                    for e in (json.load(fh) or {}).get("figures", [])}
    except Exception:
        return {}


def _made_picture(book_dir, image_id, entries=None, library=None):
    """The picture that is already made, if it is still the right one.

    A rebuild that changes nothing should not spend an hour turning the
    library's pictures into WebP again: the file beside the reader is
    kept only if its hash is the one the manifest names.
    """
    if entries is None:
        entries = _manifest_entries(book_dir)
    entry = entries.get(image_id)
    if not entry or entry.get("hosted"):
        return None
    name = entry.get("derivative_file") or ""
    path = os.path.join(book_dir, name)
    if not name or not os.path.exists(path):
        return None
    with open(path, "rb") as fh:
        data = fh.read()
    if hashlib.sha256(data).hexdigest() != entry.get("derivative_sha256"):
        return None
    # the picture the derivative was made from must still be the same
    # picture: the build key carries the size and the date of the source,
    # so a source that moved is read again here and compared by its
    # content
    source = entry.get("catalogue_file")
    if source and library:
        path_on_disk = os.path.join(library, source)
        try:
            info = os.stat(path_on_disk)
        except OSError:
            return None
        recorded = entry.get("original_mtime_ns")
        if recorded is not None and info.st_mtime_ns != recorded:
            if _sha256(path_on_disk) != entry.get("original_sha256"):
                return None      # the picture changed: make it again
    return (data, entry.get("mime") or "image/webp",
            entry.get("pixels"), entry.get("derivative_sha256"),
            os.path.basename(name), entry)


def _image_bytes(path, edge=MAX_EDGE, quality=WEBP_QUALITY, method=4):
    """The image, made ready for a browser: a WebP at a sane size.

    Without Pillow the picture cannot be made smaller, and a picture that
    is not smaller is not what the reader wants.  So this says so rather
    than passing the original through.
    """
    try:
        from PIL import Image
    except ImportError:
        raise RuntimeError(
            "Pillow is needed to make the pictures small: pip install pillow")
    with Image.open(path) as image:
        if image.mode not in ("RGB", "RGBA"):
            image = image.convert("RGBA" if "A" in image.mode else "RGB")
        if max(image.size) > edge:
            image.thumbnail((edge, edge), Image.LANCZOS)
        buffer = io.BytesIO()
        image.save(buffer, format="WEBP", quality=quality, method=method)
        size = image.size
    return buffer.getvalue(), "image/webp", size


def _escape(text):
    """Text safe to put in an attribute and in the body.

    The quotes matter: a description that contains one would otherwise end
    the attribute early, and the reader would lose the picture.
    """
    return ("" if text is None else str(text)).replace("&", "&amp;").replace("<", "&lt;")         .replace(">", "&gt;").replace('"', "&quot;").replace("'", "&#39;")


def _slug(text, limit=40):
    out = re.sub(r"[^A-Za-z0-9]+", "-", text or "").strip("-").lower()
    return out[:limit] or "x"


MD_HEADING_RE = re.compile(r"^(#{1,3})\s+(.*)$")
TOC_LINE_RE = re.compile(r"^(.*?)(\s*\.{4,}\s*)((?:\d{1,4})|(?:[IVXLC]{1,6}))\s*$")
# Emphasis is only read where it cannot change the words: the opening star
# must not sit between two word characters, and neither must the closing
# one.  A formula such as "=B4*B9" and a name such as "Niedzw*wien*ska"
# are left exactly as they are.
STRONG_RE = re.compile(r"(?<![A-Za-z0-9*])\*\*([^*]+?)\*\*(?![A-Za-z0-9*])")
EMPHASIS_RE = re.compile(r"(?<![A-Za-z0-9*])\*([^*]+?)\*(?![A-Za-z0-9*])")


def _inline(text):
    """Emphasis inside a line of text."""
    out = _escape(text)
    def strong(match):
        if not re.search(r"[A-Za-z0-9]", match.group(1)):
            return match.group(0)
        return "<strong>" + match.group(1) + "</strong>"
    def emphasis(match):
        if not re.search(r"[A-Za-z0-9]", match.group(1)):
            return match.group(0)
        return "<em>" + match.group(1) + "</em>"
    out = STRONG_RE.sub(strong, out)
    out = EMPHASIS_RE.sub(emphasis, out)
    return out


TABLE_SEPARATOR_RE = re.compile(r"^:?-{2,}:?$")


def _table_rows(lines):
    """The rows of a markdown table, and where the header ends.

    A markdown table is a run of lines that begin with a pipe; the row
    that is only dashes and colons is the rule under the header.  The
    words are not changed - only the marks around them - so the reader
    still shows the notes as they were written.
    """
    rows = []
    for line in lines:
        stripped = line.strip()
        if not stripped.startswith("|"):
            return None
        rows.append([cell.strip() for cell in stripped.strip("|").split("|")])
    if rows and all(all(TABLE_SEPARATOR_RE.match(cell or "") for cell in row)
                     for row in rows):
        return [], []          # a rule on its own carries no words
    for index, row in enumerate(rows):
        if index and all(TABLE_SEPARATOR_RE.match(cell or "") for cell in row):
            return rows[:index], rows[index + 1:]
    return [], rows


def _table_html(lines):
    """A markdown table, as a table."""
    found = _table_rows(lines)
    if found is None:
        return ""
    header, body = found
    out = ["<table class=\"mdtable\">"]
    if header:
        out.append("<thead><tr>")
        for row in header:
            for cell in row:
                out.append("\n<th>%s</th>" % _inline(cell))
        out.append("\n</tr></thead>")
    if body:
        out.append("<tbody>")
        for row in body:
            out.append("\n<tr>")
            for cell in row:
                out.append("\n<td>%s</td>" % _inline(cell))
            out.append("\n</tr>")
        out.append("\n</tbody>")
    out.append("\n</table>")
    return "".join(out)


def _is_table(block):
    """Does this block of the notes carry a table?"""
    if not block or block.get("kind") != "paragraph":
        return False
    return any(line.strip().startswith("|") for line in (block.get("text") or "").split("\n"))


def _markdown_block(text):
    """A paragraph of the notes: the element that carries it, and its words.

    Most paragraphs are prose.  Some carry a table the notes wrote in
    markdown, and those are shown as tables, in a block of their own so
    that the browser has somewhere to put a table.
    """
    if os.environ.get("B2C_MD", "on").strip().lower() == "off":
        cls, inner = _markdown(text)
        return "p", cls, inner
    lines = (text or "").split("\n")
    parts = []
    prose = []
    table = []
    for line in lines:
        if line.strip().startswith("|"):
            if prose:
                parts.append(("prose", prose))
                prose = []
            table.append(line)
            continue
        if table:
            parts.append(("table", table))
            table = []
        prose.append(line)
    if table:
        parts.append(("table", table))
    if prose:
        parts.append(("prose", prose))
    if not any(kind == "table" for kind, _ in parts):
        cls, inner = _markdown(text)
        return "p", cls, inner
    out = []
    for kind, payload in parts:
        if kind == "prose":
            cls, inner = _markdown("\n".join(payload))
            out.append('<p class="%s">%s</p>' % (cls, inner))
        else:
            out.append(_table_html(payload))
    return "div", "ptext pblock", "".join(out)


def _markdown(text):
    """The notes carry a little of the markdown they were written in.

    A line that begins with # is a heading, *word* is italics, and a line
    with a run of dots is the book's own contents line.  Rendering them
    keeps the reader from showing "# NOTICE" as if it were the book's
    text, and keeps the dot leaders out of the prose.

    The words are not changed - only the marks around them - so the
    reader still shows the notes as they were written, and the gate,
    which compares the reader with the notes letter by letter, still
    holds.  B2C_MD=off brings the older behaviour back.
    """
    if os.environ.get("B2C_MD", "on").strip().lower() == "off":
        return "ptext", _inline(text)
    heading = MD_HEADING_RE.match(text)
    if heading:
        level = len(heading.group(1))
        cls = "mdhead" if level == 1 else "mdhead mdh%d" % level
        return cls, _inline(heading.group(2))
    toc = TOC_LINE_RE.match(text)
    if toc:
        title, dots, page = toc.groups()
        return ("tocline",
                '<span class="toctitle">%s</span>'
                '<span class="tocdots" aria-hidden="true">%s</span>'
                '<span class="tocpage">%s</span>'
                % (_escape(title.strip()), _escape(dots.strip()), _escape(page.strip())))
    return "ptext", _inline(text)


CAPTION_NUMBER_RE = re.compile(r"^\s*(fig(?:ure)?|table)\s*\.?\s*([0-9][0-9.\-]*)\s*[:.\-]?\s*", re.I)


def _caption_without_number(caption, label):
    """The printed caption without the figure number it repeats.

    The book prints "FIGURE 1.1 Key aspects of ..." and the reader shows
    the number on a line of its own above, so the number is taken out of
    the caption.  The words are the book's; only the number that is
    already shown is dropped.
    """
    text = (caption or "").strip()
    found = CAPTION_NUMBER_RE.match(text)
    if not found:
        return text
    number = found.group(2).replace("-", ".").rstrip(".")
    label_number = re.sub(r"[^0-9.]", "", label or "").rstrip(".")
    if not number or number != label_number:
        return text
    return text[found.end():].strip()


TIER_PHRASE = {
    "numbered": "the figure's own number",
    "verified": "the printed caption",
    "description-match": "the two written descriptions",
    "probable": "a similar caption",
    "inferred": "the position on the page",
    "ordinal": "the order on the page",
}


def _figure_block(book, chapter_index, block_index, block, figure_dir,
                  claimed=None):
    """One figure, and one state.

    A figure is in one of three states, and the reader says which:

      matched      the picture is shown, and the line under it says why it
                   was chosen: the figure's own number, the printed
                   caption, the two written descriptions, or the position
                   on the page
      unconfirmed  no picture is claimed; the candidates are shown small,
                   so that the reader can judge for himself
      absent       the notes mark a figure here and no picture was found

    A picture that another figure has already claimed is never offered
    again as a candidate: the reader has just seen it.
    """
    claimed = claimed or set()
    fields = block.get("fields", {})
    tier = block.get("tier") or "none"
    label = (block.get("label") or "").strip()
    kind = (fields.get("TYPE") or "").strip()
    caption = _caption_without_number(fields.get("CAPTION"), label)
    content = (fields.get("CONTENT") or "").strip()
    in_figure = (fields.get("TEXT IN FIGURE") or "").strip()
    fid = block.get("figure_id") or ("f-%02d-%04d" % (chapter_index, block_index))
    image = block.get("image")
    has_image = bool(image and image.get("derivative"))
    candidates = [c for c in (block.get("candidates") or [])
                  if c.get("id") and c.get("id") not in claimed]
    if has_image:
        state = "matched"
    elif candidates:
        state = "unconfirmed"
    else:
        state = "absent"
    if tier in ("candidate", "ordinal") and not candidates:
        # every picture this figure could have had is already shown under
        # another figure, so there is nothing left to offer it
        tier = "none"

    out = ['<figure class="figure" id="%s" data-figure="%s" data-state="%s"'
           ' data-tier="%s">'
           % (fid, _escape((image or {}).get("id", "")), state, _escape(tier))]
    if has_image:
        entry = image["derivative"]
        src = image.get("embed_src") or entry["derivative_file"]
        alt = (content or caption or label or "figure")
        out.append('<img src="%s" alt="%s" loading="lazy" decoding="async">'
                   % (src, _escape(alt)))
    numbered = bool(label) and label.lower() not in ("unnumbered", "none")

    # the caption: the figure's own number and the caption the book printed.
    # Nothing else belongs here: the words printed inside the picture and
    # the kind of figure are the picture's own business.
    head = ['<figcaption><span class="figlabel"><span class="figlab">Figure</span>']
    if numbered:
        head.append(' <span class="figval" data-field="LABEL">%s</span>' % _escape(label))
    head.append("</span>")
    if caption and caption.lower() != "none":
        head.append('<span class="figval figcap" data-field="CAPTION">%s</span>'
                    % _escape(caption))
    head.append("</figcaption>")
    out.append("".join(head))

    # the line that says what happened, in the open
    if state == "matched":
        phrase = TIER_PHRASE.get(tier, "the evidence")
        where = figures.KEY_NAME.get(block.get("key") or "", "")
        extra = ""
        similarity = (block.get("detail") or {}).get("similarity")
        if tier in ("description-match", "probable") and similarity is not None:
            # the score means something here: it is the similarity the
            # two descriptions reached
            extra = ' <span class="figscore">· score %.2f</span>' % similarity
        out.append('<p class="figmatch">Matched by %s%s%s.</p>'
                   % (_escape(phrase),
                      (", on %s" % _escape(where)) if where else "",
                      extra))
    elif state == "unconfirmed":
        refusal = block.get("refusal")
        if refusal:
            # the claim was refused, and the line says why: a tie, or a
            # rival that was nearly as good
            if refusal.get("tie"):
                out.append('<p class="figmatch figmiss">Two pictures matched equally '
                           'well, so neither is claimed.</p>')
            else:
                detail = ""
                if (refusal.get("score") is not None
                        and refusal.get("rival_score") is not None):
                    detail = (" <span class=\"figscore\">(%.2f against %.2f)</span>"
                              % (refusal["score"], refusal["rival_score"]))
                elif refusal.get("rival_number"):
                    detail = (" <span class=\"figscore\">(the picture numbered %s)</span>"
                              % _escape(str(refusal["rival_number"])))
                out.append('<p class="figmatch figmiss">Another picture matched nearly '
                           'as well%s, so neither is claimed.</p>' % detail)
        else:
            out.append('<p class="figmatch figmiss">Picture not confirmed.</p>')
    else:
        out.append('<p class="figmatch figmiss">The notes mark a figure here; '
                   'no picture was found.</p>')

    # what the figure is, for a reader who cannot see the picture or who
    # wants to know what a model made of it
    details = []
    if content and content.lower() != "none":
        details.append('<dt>What the picture shows</dt>'
                       '<dd><span class="figval" data-field="CONTENT">%s</span></dd>'
                       % _escape(content))
    if in_figure and in_figure.lower() != "none":
        details.append('<dt>Words printed in the picture</dt>'
                       '<dd><span class="figval" data-field="TEXT IN FIGURE">%s</span></dd>'
                       % _escape(in_figure))
    if kind and kind.lower() != "none":
        details.append('<dt>Kind</dt>'
                       '<dd><span class="figval" data-field="TYPE">%s</span></dd>'
                       % _escape(kind))
    if not numbered:
        details.append('<dt>Number in the notes</dt>'
                       '<dd><span class="figval" data-field="LABEL">%s</span></dd>'
                       % _escape(label or ""))

    if state == "unconfirmed":
        # the candidates, as small pictures: the reader can judge for himself
        # whether one of them is the figure
        out.append('<ul class="figcands">')
        for cand in candidates[:4]:
            thumb = cand.get("thumb")
            # a candidate is not a picture of this figure, and it is not an
            # <img>: the gate forbids a figure that shows a picture it has
            # not claimed, and that rule must stay exact
            picture = ('<span class="figthumb" role="img"'
                       ' aria-label="a candidate picture, not confirmed"'
                       ' style="background-image:url(%s)"></span>'
                       % _escape(thumb)) if thumb else ""
            out.append('<li>%s<span class="candid">%s</span></li>'
                       % (picture, _escape(cand.get("id", ""))))
        out.append("</ul>")

    if details:
        out.append('<details class="figaudit"><summary>Picture details</summary>'
                   '<dl class="figdl">%s</dl></details>' % "".join(details))
    out.append("</figure>")
    return "".join(out)


def render_html(built, book_meta, template_dir, index_payload=None):
    """The reader, as a string."""
    head = open(os.path.join(template_dir, "reader.head.html"), encoding="utf-8").read()
    tail = open(os.path.join(template_dir, "reader.tail.html"), encoding="utf-8").read()
    chapters = built["chapters"]
    paragraphs = sum(1 for c in chapters for b in c["blocks"] if b["kind"] == "paragraph")
    figures = [b for c in chapters for b in c["blocks"] if b["kind"] == "figure"]
    images = sum(1 for b in figures if b.get("image"))
    # the pictures that are already claimed: a figure is never offered a
    # picture the reader has just seen under another figure
    claimed = set(entry.get("id") for entry in built.get("manifest") or [])

    nav = []
    for index, chapter in enumerate(chapters):
        count = sum(1 for b in chapter["blocks"] if b["kind"] == "paragraph")
        figs = sum(1 for b in chapter["blocks"] if b["kind"] == "figure")
        items = []
        for position, block in enumerate(chapter["blocks"]):
            if block["kind"] != "figure":
                continue
            label = (block.get("label") or "").strip()
            if not label or label.lower() == "unnumbered":
                label = "figure %d" % (position + 1)
            fid = block.get("figure_id") or ("f-%02d-%04d" % (index + 1, position))
            items.append('<a class="navitem" href="#%s">%s</a>'
                         % (_escape(fid), _escape(label)))
        nav.append('<details class="chapter" data-chapter="%d"%s>'
                   '<summary><span class="cnum"><a href="#ch-%02d">%d</a></span>'
                   '<span class="ctitle">%s</span>'
                   '<span class="pg">%d &#183; %d fig</span></summary>'
                   '<details class="figs"><summary>%d figure%s</summary>'
                   '<div class="prose">%s</div></details></details>'
                   % (index + 1, " open" if index == 0 else "", index + 1,
                      index + 1,
                      _escape(chapter["title"] or chapter["stem"]), count, figs,
                      figs, "" if figs == 1 else "s", "".join(items)))
    body = []
    for index, chapter in enumerate(chapters):
        body.append('<section class="page" id="ch-%02d" data-chapter="%s">'
                    % (index + 1, _escape(chapter["stem"])))
        body.append('<div class="pagehead"><span class="runhead">%s</span></div>'
                    % _escape(chapter["title"] or chapter["stem"]))
        body.append('<div class="pagebody">')
        para_index = 0
        for block_index, block in enumerate(chapter["blocks"]):
            if block["kind"] == "page":
                # the book's own page label, when it printed one: a page
                # with no number says so by saying only where it is
                printed = (block.get("page") or "").strip()
                if printed.lower() in ("unnumbered", "none", ""):
                    printed = ""
                body.append('<div class="pgmark" id="ch-%02d-pdf-%s"><span class="pp">%s</span>'
                            '<span class="pdf">PDF %s</span></div>'
                            % (index + 1, _escape(block.get("pdf_page") or "0"),
                               _escape(printed),
                               _escape(block.get("pdf_page") or "")))
                continue
            if block["kind"] == "paragraph":
                para_index += 1
                tag, cls, inner = _markdown_block(block["text"])
                if "pblock" in cls:
                    # a table: it may continue the one before it, and it
                    # may be continued by the one after it
                    before = chapter["blocks"][block_index - 1] if block_index else None
                    after = (chapter["blocks"][block_index + 1]
                             if block_index + 1 < len(chapter["blocks"]) else None)
                    if _is_table(before):
                        cls += " mdtable-cont"
                    if _is_table(after):
                        cls += " mdtable-more"
                body.append('<%s class="%s" id="t-%02d-%04d">%s</%s>'
                            % (tag, cls, index + 1, para_index, inner, tag))
                continue
            if block["kind"] == "placeholder":
                body.append('<p class="figplace">The notes mark another figure on this '
                            'page, and do not describe it.</p>')
                continue
            if block["kind"] == "figure":
                body.append(_figure_block(built, index + 1, block_index, block, None,
                                          claimed=claimed))
        body.append("</div></section>")

    if built.get("picture_base"):
        body.append('<p class="docmeta-note">This copy of the reader carries no '
                    'pictures of its own: each one is loaded from %s, where the '
                    'pictures of this corpus live.</p>'
                    % _escape(built["picture_base"]))

    index_rows = []
    index_groups = []
    for index, chapter in enumerate(chapters):
        for block in chapter["blocks"]:
            if block["kind"] != "figure":
                continue
            label = block.get("label") or "Figure"
            kind = (block.get("fields", {}).get("TYPE") or "").strip()
            caption = (block.get("fields", {}).get("CAPTION") or "").strip()
            if caption.lower() == "none":
                caption = (block.get("fields", {}).get("CONTENT") or "")[:90]
            fid = block.get("figure_id") or ("f-%02d-%04d" % (index + 1, chapter["blocks"].index(block)))
            index_rows.append('<li><a href="#%s">%s</a> <span class="figtype">%s</span>'
                              ' <span class="figcaption">%s</span> <span class="pg">%s</span></li>'
                              % (_escape(fid), _escape(label),
                                 _escape(kind), _escape(caption),
                                 _escape(block.get("page") or "")))
        if index_rows:
            # the list says which chapter each figure belongs to, so it
            # says it: the figures of a chapter are under its name
            index_groups.append('<div class="figgroup"><h2 class="figgroup-head">%d &middot; %s</h2>'
                                '<ul class="figindex">%s</ul></div>'
                                % (index + 1, _escape(chapter["title"] or chapter["stem"]),
                                   "".join(index_rows)))
            index_rows = []
    body.append('<section class="page" id="figure-index"><div class="pagehead">'
                '<span class="runhead">Figures</span></div><div class="pagebody">'
                '<p class="figprov">Every figure the notes record, with the chapter it belongs to '
                'and the page it is on.</p>%s</div></section>'
                % "".join(index_groups))

    first_page = last_page = ""
    for chapter in chapters:
        for block in chapter["blocks"]:
            if block["kind"] == "page":
                if not first_page:
                    first_page = (block.get("pdf_page") or "").strip()
                last_page = (block.get("pdf_page") or "").strip()
    pages = ""
    if first_page and last_page and first_page != last_page:
        pages = "PDF pages %s to %s" % (first_page, last_page)
    elif first_page:
        pages = "PDF page %s" % first_page

    counts = counts_line.to_html(counts_line.notes(len(chapters), paragraphs,
                                           len(figures), images))
    note = ("These are study notes: the book's own text, page by page, with the pictures "
            "matched to their figures.")
    note_more = ("The notes are the corpus: the text is reproduced exactly, and every figure "
                 "the notes record is here. The pictures are the book's own, taken from its "
                 "PDF; the descriptions were written by a vision model reading the page. "
                 "Where a picture could not be matched to its figure on evidence, the figure "
                 "says so and names the candidates it could not claim. A sampled audit "
                 "estimates how often a match is right: the text is exact, the match is an "
                 "estimate.")
    doc = head + tail
    doc = doc.replace("{{TITLE}}", _escape(book_meta.get("title") or built["book"]))
    doc = doc.replace("{{SUBTITLE}}", _escape(pages))
    citation = re.split(r",\s*PDF pages", book_meta.get("citation") or "")[0].strip()
    if citation == (book_meta.get("title") or ""):
        citation = ""
    doc = doc.replace("{{CITATION}}", _escape(citation))
    if not citation:
        doc = doc.replace('<p class="docmeta-cite"></p>', "")
    doc = doc.replace("{{COUNTS}}", counts)
    doc = doc.replace("{{KIND}}", "notes")
    doc = doc.replace("{{SEARCH}}", "Search the book (press / )")
    doc = doc.replace("{{JUMP}}", "page C12 or Fig 15.2")
    doc = doc.replace("{{NAV}}", "".join(nav))
    doc = doc.replace("{{BODY}}", "\n".join(body))
    doc = doc.replace("{{ORPHANS}}", "")
    doc = doc.replace("{{INDEX}}", index_block.render(index_payload))
    doc = doc.replace("{{NOTE}}", note)
    doc = doc.replace("{{NOTE_MORE}}", "<p>%s</p>" % note_more)
    return doc


def picture_policy(corpus_root):
    """The policy that decides which tiers may show a picture.

    It lives in the corpus, beside the evidence it was computed from, so
    the numbers are never written into the code: a re-audit changes the
    decisions by itself.
    """
    path = os.path.join(os.path.abspath(corpus_root), "picture-policy.json")
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return None


def canonical_order():
    """Is the canonical order in force?

    The canonical order writes every list in the same way whatever order
    the inputs came in: the manifest by picture id, a figure's candidates
    by picture id.  B2C_ORDER=legacy turns it off, which is the switch
    that brings the older behaviour back.
    """
    return os.environ.get("B2C_ORDER", "canonical").strip().lower() != "legacy"


def build_book(book_dir, library, out_dir=None, embed=True, level=None,
               picture_base=None):
    """Build one book: the reader, the figures and the record of what was used.

    With a picture_base the reader borrows its pictures from another
    host - the mirror keeps the corpus on one side and the pictures on
    the other - and the book carries no pictures of its own.
    """
    book = os.path.basename(book_dir.rstrip("/"))
    level = level or LEVELS[0]
    chapters_dir = os.path.join(book_dir, "chapters")
    out_dir = out_dir or book_dir
    figures_dir = os.path.join(out_dir, "figures")
    if not os.path.isdir(chapters_dir):
        return None
    names = sorted(n for n in os.listdir(chapters_dir) if n.endswith(".md"))
    chapters = []
    blocks = []
    for name in names:
        stem = name[:-3]
        parsed = parse_chapter(os.path.join(chapters_dir, name))
        for block in parsed["blocks"]:
            block["stem"] = stem
        blocks.extend(parsed["blocks"])
        parsed["file"] = name
        parsed["stem"] = stem
        chapters.append(parsed)
    # one matching run over the whole book: a picture is free only if no
    # figure in any chapter has claimed it
    match_figures(blocks, records_for(library, book), library)

    # what the audit asked for: a picture the judge found to be the wrong
    # one is not shown, and the figure says why it has no picture
    demotions = {}
    demotion_path = os.path.join(book_dir, "demotions.json")
    if os.path.exists(demotion_path):
        with open(demotion_path, encoding="utf-8") as fh:
            demotions = (json.load(fh) or {}).get("demoted") or {}

    # the policy: a tier that does not clear the bar does not show a
    # picture, and a book whose catalogue is not sound does not show a
    # text-only picture.  The picture is released and offered back as a
    # candidate, so the reader can see what was found and why it was not
    # claimed.
    policy = picture_policy(os.path.dirname(os.path.abspath(book_dir)))
    if policy:
        tiers_ok = set(t for t, info in (policy.get("gate_b", {}).get("tiers") or {}).items()
                       if info.get("shows_picture"))
        gate_a = set(policy.get("gate_a", {}).get("pass") or [])
        text_only = set(policy.get("text_only_tiers") or [])
        for chapter in chapters:
            for block in chapter["blocks"]:
                if block.get("kind") != "figure" or not block.get("image"):
                    continue
                tier = block.get("tier")
                allowed = tier in tiers_ok
                if allowed and tier in text_only and book not in gate_a:
                    allowed = False
                if allowed:
                    continue
                image = block.get("image")
                block["candidates"] = [dict(image)] + [
                    c for c in (block.get("candidates") or []) if c.get("id") != image.get("id")]
                block["image"] = None
                block["tier"] = "candidate"
                block["released"] = tier

    for index, chapter in enumerate(chapters):
        for position, block in enumerate(chapter["blocks"]):
            if block.get("kind") != "figure":
                continue
            figure_id = "f-%02d-%04d" % (index + 1, position)
            block["figure_id"] = figure_id
            if figure_id in demotions:
                image = block.get("image")
                if image:
                    block["candidates"] = [dict(image)]
                block["image"] = None
                block["tier"] = "candidate"
                block["demoted"] = demotions[figure_id]

    # the panels of one figure share one picture, and the sharing is
    # declared: the gate checks the declaration against the notes
    for chapter in chapters:
        for block in chapter["blocks"]:
            if block.get("kind") != "figure":
                continue
            shared = block.get("shared_with")
            if shared:
                block["shared_with"] = [other.get("figure_id")
                                        for other in shared
                                        if other.get("figure_id")]

    # every picture a figure claims, with that figure's own notes about
    # it: one picture may serve two figures, the panels of one figure
    used = []
    claiming = {}
    for chapter in chapters:
        for block in chapter["blocks"]:
            image = block.get("image")
            if image:
                fields = block.get("fields", {})
                image["tier"] = block.get("tier")
                image["chapter"] = chapter["stem"]
                image["notes_caption"] = (fields.get("CAPTION") or "").strip()
                image["notes_description"] = (fields.get("CONTENT") or "").strip()
                image["notes_type"] = (fields.get("TYPE") or "").strip()
                image["notes_text_in_figure"] = (fields.get("TEXT IN FIGURE") or "").strip()
                used.append(image)
                claiming.setdefault(image["id"], []).append(block)

    # the manifest of the last build is read once, not once per picture
    made_entries = _manifest_entries(book_dir)

    if not picture_base:
        # the pictures that are already made are kept until the build has
        # decided which of them it wants; the rest go at the end
        os.makedirs(figures_dir, exist_ok=True)
    manifest = []
    total = 0
    # one picture file per distinct original: the same diagram often appears
    # in several chapters, and it is the same file
    by_digest = {}
    entries = {}
    embeds = {}
    written = set()
    local = {}
    if picture_base:
        # the pictures live elsewhere, and their names there were decided
        # by the build that made them: the hosted reader must use those
        # names, not make its own
        local_path = os.path.join(book_dir, "figures.json")
        if os.path.exists(local_path):
            with open(local_path, encoding="utf-8") as fh:
                for entry in (json.load(fh) or {}).get("figures", []):
                    local[entry.get("id")] = entry
    for image in used:
        image_id = image["id"]
        if image_id in entries:
            # the same picture, claimed by two figures
            image["derivative"] = entries[image_id]
            image["embed_src"] = embeds[image_id]
            continue
        source = os.path.join(library, image["file"])
        if picture_base and image_id in local:
            entry = dict(local[image_id])
            entry["hosted"] = True
            entry["hosted_url"] = "%s/%s/%s" % (picture_base.rstrip("/"), book,
                                                entry["derivative_file"])
            manifest.append(entry)
            entries[image_id] = entry
            embeds[image_id] = entry["hosted_url"]
            image["derivative"] = entry
            image["embed_src"] = entry["hosted_url"]
            continue
        made = _made_picture(book_dir, image_id, made_entries, library)
        if made is not None:
            data, mime, size, digest, made_name, made_entry = made
            written.add(made_name)
            # the original's hash is already written down: reading the file
            # again out of the cloud costs a minute a book for nothing
            original_hash = made_entry.get("original_sha256")
            original_bytes = made_entry.get("original_bytes")
        else:
            data = mime = size = digest = None
            original_hash = original_bytes = None
        for attempt in (range(3) if data is None else ()):
            try:
                data, mime, size = _image_bytes(source, *level)
                break
            except Exception:
                # a picture in the library that is not there, or that the
                # cloud has not fetched yet: the figure must not claim a
                # picture it cannot show
                data = None
        if data is None:
            for block in claiming.get(image_id, []):
                block["candidates"] = [dict(image)]
                block["image"] = None
                block["tier"] = "candidate"
                block["unreadable"] = True
            continue
        if digest is None:
            digest = hashlib.sha256(data).hexdigest()
        name = by_digest.get(digest)
        if name is None:
            name = image_id + ".webp"
            by_digest[digest] = name
            if not picture_base:
                with open(os.path.join(figures_dir, name), "wb") as fh:
                    fh.write(data)
                written.add(name)
        if original_hash is None:
            original_hash = _sha256(source)
            original_bytes = os.path.getsize(source)
        try:
            original_stat = os.stat(source)
            # the second, not the nanosecond: the cloud filesystem reads
            # the same file with a slightly different clock each time, and
            # a manifest that changes on every build is not a manifest
            original_mtime = original_stat.st_mtime_ns // 1000000000
        except OSError:
            original_mtime = None
        entry = {"id": image_id, "catalogue_file": image["file"],
                 "original_sha256": original_hash,
                 "original_bytes": original_bytes,
                 "original_mtime_ns": original_mtime,
                 "derivative_file": "figures/" + name,
                 "derivative_sha256": digest,
                 "derivative_bytes": len(data), "mime": mime,
                 "pixels": size, "kind": image.get("kind"),
                 "chapter": image.get("chapter"),
                 "caption": image.get("caption"),
                 "description": image.get("description"),
                 "printed_page": image.get("printed_page")}
        if picture_base:
            entry["hosted"] = True
            entry["hosted_url"] = "%s/%s/%s" % (picture_base.rstrip("/"), book,
                                                entry["derivative_file"])
        manifest.append(entry)
        entries[image_id] = entry
        if picture_base:
            embeds[image_id] = entry["hosted_url"]
        elif embed:
            embeds[image_id] = ("data:%s;base64,%s"
                                % (mime, base64.b64encode(data).decode("ascii")))
        else:
            embeds[image_id] = "figures/" + name
        image["derivative"] = entry
        image["embed_src"] = embeds[image_id]
        total += len(data)
    # the pictures this build does not use are listed, not removed: a
    # build whose reader fails its gate must leave the corpus as it was
    stale = []
    if not picture_base and os.path.isdir(figures_dir):
        for name in sorted(os.listdir(figures_dir)):
            if name not in written:
                stale.append(name)
    for chapter in chapters:
        for block in chapter["blocks"]:
            if block.get("image"):
                block["image"]["embed"] = embed and total <= EMBED_BUDGET
    # the pictures a figure could not claim are shown small, so that the
    # reader can judge for himself whether one of them is the figure.
    # A picture that several figures offer is made once.
    thumbs = {}
    cache_dir = os.path.expanduser("~/.cache/book2corpus/thumbs")
    for chapter in chapters:
        for block in chapter["blocks"]:
            if block.get("kind") != "figure" or block.get("image"):
                continue
            for cand in block.get("candidates") or []:
                cid = cand.get("id")
                if not cid or cid in thumbs or not cand.get("file"):
                    continue
                path = os.path.join(library, cand["file"])
                if not os.path.exists(path):
                    continue
                # the thumb is made once and kept: the same picture is
                # offered by many figures, and a rebuild must not spend
                # an encoder on it again
                cache_path = os.path.join(cache_dir, cid + ".webp")
                data = None
                if os.path.exists(cache_path):
                    try:
                        with open(cache_path, "rb") as fh:
                            data = fh.read()
                    except Exception:
                        data = None
                if data is None:
                    try:
                        data, _, _ = _image_bytes(path, 72, 50, method=0)
                    except Exception:
                        continue
                    try:
                        os.makedirs(cache_dir, exist_ok=True)
                        with open(cache_path, "wb") as fh:
                            fh.write(data)
                    except Exception:
                        pass
                thumbs[cid] = ("data:image/webp;base64,"
                               + base64.b64encode(data).decode("ascii"))
    if thumbs:
        for chapter in chapters:
            for block in chapter["blocks"]:
                for cand in block.get("candidates") or []:
                    if cand.get("id") in thumbs:
                        cand["thumb"] = thumbs[cand["id"]]

    if canonical_order():
        # one order everywhere: the manifest by picture id, and a figure's
        # candidates by picture id
        for chapter in chapters:
            for block in chapter["blocks"]:
                if block.get("kind") == "figure" and block.get("candidates"):
                    block["candidates"].sort(key=lambda c: c.get("id") or "")
        manifest.sort(key=lambda entry: entry.get("id") or "")
    figure_map = []
    for index, chapter in enumerate(chapters):
        for position, block in enumerate(chapter["blocks"]):
            if block.get("kind") != "figure":
                continue
            image = block.get("image")
            figure_map.append({
                "id": block.get("figure_id"),
                "chapter": chapter["stem"],
                "label": block.get("label"),
                "index": position,
                "tier": block.get("tier"),
                "key": block.get("key"),
                "image": image.get("id") if image else None,
                "demoted": block.get("demoted"),
                "shared_with": block.get("shared_with") or [],
                "refusal": block.get("refusal"),
                "caption": (block.get("fields", {}).get("CAPTION") or "").strip(),
                "description": (block.get("fields", {}).get("CONTENT") or "").strip(),
                "candidates": [c.get("id") for c in block.get("candidates", [])],
            })
    return {"book": book, "chapters": chapters, "manifest": manifest,
            "figure_map": figure_map, "picture_base": picture_base,
            "stale_derivatives": stale,
            "embedded_bytes": total, "embed": embed and total <= EMBED_BUDGET}


class _Scan(HTMLParser):
    """The reader, read back: its ids, its texts and its figures."""

    def __init__(self):
        HTMLParser.__init__(self, convert_charrefs=True)
        self.ids = []
        self.texts = {}
        self.figures = {}
        self.links = []
        self._open = None
        self._tag = None
        self._figure = None
        self._figure_class = None
        self._buf = None

    def handle_starttag(self, tag, attrs):
        found = dict(attrs)
        if found.get("id"):
            self.ids.append(found["id"])
        href = found.get("href") or ""
        if href.startswith("#"):
            self.links.append(href[1:])
        classes = (found.get("class") or "").split()
        if tag == "figure":
            self._figure = found.get("id")
            self._figure_class = ""
            self.figures[self._figure] = {}
        if self._figure and found.get("data-para") is None and classes:
            self._figure_class = classes[0]
        if self._open is None and (found.get("id") or "").startswith("t-"):
            self._open = {"id": found["id"], "text": []}
            self._tag = tag

    def handle_endtag(self, tag):
        if self._open is not None and tag == self._tag:
            self.texts.setdefault(self._open["id"], "".join(self._open["text"]))
            self._open = None
            self._tag = None
        if tag == "figure" and self._figure:
            self._figure = None

    def handle_data(self, data):
        if self._open is not None:
            self._open["text"].append(data)
        elif self._figure and self._figure_class:
            key = self._figure_class
            self.figures[self._figure][key] = (self.figures[self._figure].get(key, "") + data).strip()


def verify(book_dir, out_dir, built, html_text):
    """Check the reader against the notes it was made from.

    The source is read again here, line by line, with a grammar of its own:
    a line that fits no bucket fails loudly rather than being passed over.
    """
    problems = []
    chapters_dir = os.path.join(book_dir, "chapters")
    source_lines = 0
    source_paragraphs = []
    source_figures = []
    source_pages = 0
    for name in sorted(n for n in os.listdir(chapters_dir) if n.endswith(".md")):
        with io.open(os.path.join(chapters_dir, name), encoding="utf-8") as fh:
            lines = fh.read().splitlines()
        paragraph = []
        in_figure = False
        fields = {}
        last_field = None
        for line in lines:
            stripped = line.strip()
            if not stripped:
                if paragraph:
                    source_paragraphs.append(chr(10).join(paragraph))
                    paragraph = []
                if in_figure:
                    in_figure = False
                    source_figures.append(fields)
                    fields = {}
                continue
            source_lines += 1
            if PAGE_RE.match(line):
                if paragraph:
                    source_paragraphs.append(chr(10).join(paragraph))
                    paragraph = []
                source_pages += 1
                continue
            if FIGURE_RE.search(line):
                if paragraph:
                    source_paragraphs.append(chr(10).join(paragraph))
                    paragraph = []
                in_figure = True
                fields = {}
                continue
            if in_figure:
                if stripped == "--":
                    in_figure = False
                    source_figures.append(fields)
                    fields = {}
                    continue
                if ":" in stripped:
                    key, value = stripped.split(":", 1)
                    if key.strip().upper() in FIELDS:
                        fields.setdefault(key.strip().upper(), value.strip())
                        last_field = key.strip().upper()
                        continue
                if fields and last_field:
                    fields[last_field] = (fields[last_field] + " " + stripped).strip()
                    continue
                problems.append("a line inside a figure block fits no field: %s"
                                % stripped[:60])
                continue
            if stripped.startswith("# ") or CITATION_RE.match(stripped):
                continue
            paragraph.append(stripped)
        if paragraph:
            source_paragraphs.append(chr(10).join(paragraph))
        if in_figure:
            source_figures.append(fields)

    scan = _Scan()
    scan.feed(html_text)
    rendered_paragraphs = [scan.texts[k] for k in sorted(scan.texts) if k.startswith("t-")]
    # a line that carries no words - the rule under a table's header - is
    # not text, and the reader may show it or leave it out
    wanted = [p for p in source_paragraphs if _norm(p)]
    shown_words = [p for p in rendered_paragraphs if _norm(p)]
    if len(shown_words) != len(wanted):
        problems.append("the reader shows %d paragraphs, the notes have %d"
                        % (len(shown_words), len(wanted)))
    else:
        for index, (got, want) in enumerate(zip(shown_words, wanted)):
            if _norm(got) != _norm(want):
                problems.append("paragraph %d differs between the notes and the reader" % index)
                break
    rendered_figures = [scan.figures[k] for k in sorted(scan.figures)]
    if len(rendered_figures) != len(source_figures):
        problems.append("the reader shows %d figures, the notes have %d"
                        % (len(rendered_figures), len(source_figures)))
    else:
        for index, (got, want) in enumerate(zip(rendered_figures, source_figures)):
            for key, cls in (("TYPE", "figtype"), ("CAPTION", "figcaption"),
                             ("CONTENT", "figdesc"), ("TEXT IN FIGURE", "figtext")):
                source_value = (want.get(key) or "").strip()
                shown = (got.get(cls) or "").strip()
                if source_value.lower() in ("none", ""):
                    if shown:
                        problems.append("figure %d shows a %s the notes do not have" % (index, key))
                elif _norm(shown) != _norm(source_value):
                    problems.append("figure %d: the %s differs between the notes and the reader"
                                    % (index, key))
                    break
    if len(scan.ids) != len(set(scan.ids)):
        problems.append("the reader has an id that appears twice")
    missing = sorted(set(scan.links) - set(scan.ids))
    if missing:
        problems.append("%d links in the reader point at ids that are not there" % len(missing))
    for marker in ("http://", "https://", "file://", "/Users/"):
        if marker in html_text:
            problems.append("the reader refers to %s - it must stand on its own" % marker)
            break
    for entry in built["manifest"]:
        path = os.path.join(out_dir, entry["derivative_file"])
        if not os.path.exists(path):
            problems.append("a figure file is missing: %s" % entry["derivative_file"])
            continue
        if _sha256(path) != entry["derivative_sha256"]:
            problems.append("a figure file does not match its hash: %s" % entry["derivative_file"])
    return problems
