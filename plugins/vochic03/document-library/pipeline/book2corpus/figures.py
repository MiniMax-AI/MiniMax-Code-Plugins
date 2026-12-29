"""Matching the notes' figure blocks to the library's images.

Every figure block in the notes asks for one image: the picture the book
printed.  The library holds the pictures, one record per image, carrying
the page it was taken from, the chapter, the caption the book printed and
a written description of what the image shows.

The rules here are evidence rules.  A block gets an image only when the
data says which image it is, and the tier says on what:

  numbered          the figure's own number agrees with the catalogue's
  verified          the printed caption agrees
  description-match the two written descriptions agree closely
  probable          the captions share enough words
  inferred          one picture left on the page, one block still unmatched
  ordinal           the order of the pictures on the page says which is which
  candidate         several pictures could be; none of them is claimed
  none              no picture for that page

How the claims are settled:

  The page is settled as a whole.  The claims are written into a matrix,
  one row per figure and one column per picture on that page, each claim
  worth its tier and its score, and the best assignment of the matrix is
  taken - see assignment.py.  A greedy pass over the tiers would give a
  contested picture to whichever figure it met first, and the order of
  the figures is the order of the notes, not the order of the evidence.

  Every match is then asked what it was worth against its best
  alternative: forbidding the match and settling the page again says what
  the page would look like without it.  A match whose alternative is
  nearly as good is not a match.  Exact ties are left unclaimed.

  A rival also has to be far away before a description can speak at all.
  On a page, with a handful of pictures, a rival has to be a quarter of
  the winner and three fifths of it below; in a chapter, with many
  pictures, a rival has to be an eighth and three quarters below.  Both
  descriptions have to carry enough words to be compared at all: two
  words match by luck, five words match by meaning.

  One picture may serve two figures in one case only: the panels of one
  figure, which the notes write as 3.2a and 3.2b and the catalogue holds
  once as 3.2.  That sharing is declared, and the gate checks the
  declaration.

  One printed figure may be held twice: once cut out of the page, once
  rendered from the book's own vector art.  That is one picture, not two,
  and the second copy is never a rival for the first.
"""

import hashlib
import os
import re

from . import assignment

# Bumped by hand when the meaning of a match changes: a new threshold, a
# new tier order, a new tie rule.  The build key carries it, so a reader
# built by an older rule is never mistaken for one built by this rule.
ALGORITHM_VERSION = 1

STOPWORDS = frozenset("""
a an the of and in on at to for with is are was were be been being it its
this that these those as by from not no or but if then than so such can
may might must will would shall should do does did done have has had
having we you they he she i their his her our your my me him them us
there here what which who whom whose when where why how all any both
each few more most other some only own same too very s t
""".split())

FIGURE_NUMBER_RE = re.compile(r"^(?:fig(?:ure)?\.?\s*)?(\d+(?:\.\d+)*)([a-z]?)$")

# Thresholds.  These are not guesses: they were measured against the
# blocks that a page key or a printed caption already resolves, where the
# answer is known, and the number at which the answer stops agreeing is
# where the threshold sits.  See scripts/calibrate_figures.py.
DESCRIPTION_HI = 0.85
# Two words match by luck.  Five words match by meaning: below that a
# description cannot speak, however high the similarity.
MIN_DESC_WORDS = 5
# A page pool holds a handful of pictures and one of them is right, so a
# rival has to be far away before it stops the rule.  A chapter pool
# holds many, and the rival has to be further away still.  The rival has
# to satisfy both: a ratio, which rules when the scores are low, and a
# gap, which rules when they are high.
RIVAL_RATIO_PAGE = 4.0
RIVAL_GAP_PAGE = 0.60
RIVAL_RATIO_CHAPTER = 8.0
RIVAL_GAP_CHAPTER = 0.75
VETO_LO = 0.30
CAPTION_MIN = 0.50
ORDINAL_MIN = 0.90

# The tiers, in the order of the strength of the evidence they assert:
# the book's own number, then the book's own caption, then text
# similarity.  Measured precision does not separate the top four tiers
# within their confidence intervals; it decides what is shown, not which
# claim wins a contested picture.
TIER_RANK = {"numbered": 5, "verified": 4, "description-match": 3,
             "probable": 2, "inferred": 1}
# A tier is worth this much and a score inside it is worth one, so a
# stronger tier always beats a better score in a weaker tier.
TIER_STEP = 10.0
# How much a match has to be worth against its best alternative, in
# score.  A match whose rival is nearly as good is a coin toss.
MARGIN = 0.15

GENERIC_PAGE = frozenset(("unnumbered", "none", ""))

TIERS = ("numbered", "verified", "description-match", "probable",
         "inferred", "ordinal", "candidate", "none")

BADGE = {
    "numbered": "matched by the figure's own number",
    "verified": "matched by the printed caption",
    "description-match": "descriptions agree (text similarity)",
    "probable": "matched by a similar caption",
    "inferred": "matched by position on the page",
    "ordinal": "assumed by order (not certain)",
    "candidate": "no picture confirmed; candidates named below",
    "none": "no picture found for this figure",
}

KEY_NAME = {"pdf-page": "the PDF page", "printed-page": "the printed page",
            "chapter": "the chapter", "book": "the book"}


def norm(text):
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def tokens(text):
    """The words that carry meaning in a description or a caption."""
    return set(word for word in re.findall(r"[a-z0-9]+", (text or "").lower())
               if word not in STOPWORDS and len(word) > 2)


def jaccard(left, right):
    if not left or not right:
        return 0.0
    union = len(left | right)
    return len(left & right) / union if union else 0.0


def figure_number(text):
    """'Fig. 3.2' -> ('3.2', '');  '3.2a' -> ('3.2', 'a');  'unnumbered' -> None."""
    if not text:
        return None
    raw = str(text).strip().lower()
    if raw in ("none", "unnumbered", "un-numbered", "un numbered", ""):
        return None
    found = FIGURE_NUMBER_RE.match(raw)
    if not found:
        return None
    return (found.group(1), found.group(2))


def base_number(label):
    """'3.2a' -> '3.2';  'Figure 3.2' -> '3.2';  'unnumbered' -> ''."""
    found = re.match(r"^(?:fig(?:ure)?\.?\s*)?(\d+(?:\.\d+)*)",
                     (label or "").strip().lower())
    return found.group(1) if found else ""


def picture_key(record):
    """The printed picture a record holds.

The library holds one printed figure twice: once cut out of the page
(fig_p0022_0.jpeg) and once rendered from the book's own vector art
(vec_p0022_0.png).  The two are one picture.  The name carries the page
and the place on the page, so the two copies are recognised by it and
not by their captions, which do not always agree.
    """
    name = os.path.basename(record.get("file") or "")
    stem = name.rsplit(".", 1)[0]
    for prefix in ("fig_", "vec_"):
        if stem.startswith(prefix):
            stem = stem[len(prefix):]
            break
    return stem or str(record.get("id") or "")


def page_key(record):
    """The order the pictures of a page are in, whatever order they arrive in.

The catalogue's file name carries the place of the picture on its page
(fig_p0001_0, fig_p0001_1), so the order of a page is recovered from the
data and not from the order the records happen to come in.  Everything
that depends on order depends on this.
    """
    return (norm(record.get("page") or ""),
            norm(record.get("printed_page") or ""),
            picture_key(record),
            str(record.get("id") or ""))


def build_pools(records):
    by_pdf, by_printed, by_chapter = {}, {}, {}
    for record in records:
        by_pdf.setdefault(norm(record.get("page") or ""), []).append(record)
        by_printed.setdefault(norm(record.get("printed_page") or ""), []).append(record)
        by_chapter.setdefault(norm(record.get("chapter") or ""), []).append(record)
    return by_pdf, by_printed, by_chapter


def pool_for(block, by_pdf, by_printed, by_chapter, records):
    """The pictures a block could be, and the key that found them.

    The PDF page is the sharpest key and the printed page comes next; a
    chapter is what is left for notes that carry no page at all.  When
    both page keys point somewhere, the one whose pictures carry the page
    label the notes give wins, because the page label is the book's own.
    """
    pdf = norm(block.get("pdf_page") or "")
    printed = norm(block.get("page") or "")
    if printed in GENERIC_PAGE:
        printed = ""
    pdf_pool = (by_pdf.get(pdf) or []) if pdf else []
    printed_pool = (by_printed.get(printed) or []) if printed else []
    if pdf_pool and printed_pool:
        if any(norm(r.get("printed_page") or "") == printed for r in pdf_pool):
            return pdf_pool, "pdf-page"
        return printed_pool, "printed-page"
    if pdf_pool:
        return pdf_pool, "pdf-page"
    if printed_pool:
        return printed_pool, "printed-page"
    chapter_pool = by_chapter.get(norm(block.get("stem") or "")) or []
    if chapter_pool:
        return chapter_pool, "chapter"
    return records, "book"


class Matcher(object):
    """The claims of one book, settled page by page."""

    def __init__(self, blocks, records, library=None):
        self.records = records
        self.library = library
        self.by_pdf, self.by_printed, self.by_chapter = build_pools(records)
        self._record_tokens = {}
        self._record_captions = {}
        self._digests = {}
        self.figures = [b for b in blocks if b.get("kind") == "figure"]
        self.claims = {}
        self.used = set()
        self.panel_groups = []
        for index, block in enumerate(self.figures):
            for key in ("image", "tier", "candidates", "key", "conflict", "detail",
                        "released", "demoted", "shared_with", "refusal", "margin"):
                block.pop(key, None)
            pool, key = pool_for(block, self.by_pdf, self.by_printed,
                                 self.by_chapter, records)
            block["_pool"] = pool
            block["_key"] = key
            block["_index"] = index
            block["_label_num"] = figure_number(block.get("label"))
            caption = (block.get("fields", {}).get("CAPTION") or "")
            block["_caption"] = norm(caption)
            block["_caption_tokens"] = tokens(caption)
            block["_content_tokens"] = tokens(block.get("fields", {}).get("CONTENT") or "")
            block["_ranked"] = self.rank(block)

    # ---- the evidence ------------------------------------------------

    def record_tokens(self, record):
        key = record.get("id")
        if key not in self._record_tokens:
            self._record_tokens[key] = tokens(record.get("description") or "")
        return self._record_tokens[key]

    def record_caption(self, record):
        key = record.get("id")
        if key not in self._record_captions:
            self._record_captions[key] = norm(record.get("caption_clean")
                                              or record.get("caption") or "")
        return self._record_captions[key]

    def similarity(self, block, record):
        return jaccard(block["_content_tokens"], self.record_tokens(record))

    def columns_of(self, pictures):
        """The printed pictures of a pool: the catalogue holds some twice."""
        columns = []
        index = {}
        for record in pictures:
            key = picture_key(record)
            if key not in index:
                index[key] = len(columns)
                columns.append([])
            columns[index[key]].append(record)
        return columns

    def rank(self, block):
        """The pictures of the block's pool, best description first.

        The two copies of one printed figure are ranked as one picture:
        the second copy is not a rival for the first.
        """
        columns = self.columns_of(sorted(block["_pool"], key=page_key))
        ranked = []
        for records in columns:
            best = max(records, key=lambda record: self.similarity(block, record))
            ranked.append((self.similarity(block, best), best, records))
        ranked.sort(key=lambda entry: (-entry[0], picture_key(entry[1])))
        return ranked

    def top_two(self, block, pool):
        """The best two pictures for a block by description, and their scores."""
        best_score, best_record = 0.0, None
        second_score, second_record = 0.0, None
        for record in pool:
            score = self.similarity(block, record)
            if score > best_score:
                second_score, second_record = best_score, best_record
                best_score, best_record = score, record
            elif score > second_score:
                second_score, second_record = score, record
        return best_score, best_record, second_score, second_record

    def enough_words(self, block, record):
        """Do both descriptions carry enough words to be compared?"""
        return (len(block["_content_tokens"]) >= MIN_DESC_WORDS
                and len(self.record_tokens(record)) >= MIN_DESC_WORDS)

    def rival_far(self, block, winner, rival, winner_record, rival_record):
        """Is the rival far enough away for the winner to stand?

        The rival is the best other picture of the pool.  A rival that is
        the same picture - the catalogue holds one figure twice on a page,
        once as a vector render and once cut from the page - is not a
        rival at all.
        """
        if (rival_record is not None and winner_record is not None
                and self.same_picture(winner_record, rival_record)):
            return True
        if block["_key"] in ("pdf-page", "printed-page"):
            ratio, gap = RIVAL_RATIO_PAGE, RIVAL_GAP_PAGE
        else:
            ratio, gap = RIVAL_RATIO_CHAPTER, RIVAL_GAP_CHAPTER
        return rival <= winner / ratio and rival <= winner - gap

    def same_picture(self, record, other):
        """Are these two records the same printed picture?"""
        if other is None or record is None:
            return False
        if record.get("id") == other.get("id"):
            return True
        if picture_key(record) and picture_key(record) == picture_key(other):
            return True
        caption = self.record_caption(record)
        other_caption = self.record_caption(other)
        if caption and caption == other_caption:
            description = norm(record.get("description") or "")
            other_description = norm(other.get("description") or "")
            if description and description == other_description:
                return True
        return self.same_file(record, other)

    def file_digest(self, path):
        if path not in self._digests:
            digest = hashlib.sha256()
            try:
                with open(path, "rb") as handle:
                    for chunk in iter(lambda: handle.read(1 << 20), b""):
                        digest.update(chunk)
            except OSError:
                self._digests[path] = None
            else:
                self._digests[path] = digest.hexdigest()
        return self._digests[path]

    def same_file(self, left, right):
        """Are these two records the same picture on disk?"""
        if not self.library:
            return False
        first = left.get("file")
        second = right.get("file")
        if not first or not second:
            return False
        if first == second:
            return True
        path_a = os.path.join(self.library, first)
        path_b = os.path.join(self.library, second)
        try:
            if os.path.getsize(path_a) != os.path.getsize(path_b):
                return False
        except OSError:
            return False
        digest_a = self.file_digest(path_a)
        digest_b = self.file_digest(path_b)
        if digest_a is None or digest_b is None:
            return False
        return digest_a == digest_b

    # ---- the claims --------------------------------------------------

    def figure_claims(self, block, pool_size, group_size):
        """What this figure can claim on the pictures of its page.

        Every claim says which tier it would be and how well it scores.
        The strongest claim for a figure and a picture is the one that is
        kept, because a stronger tier always beats a better score in a
        weaker tier.
        """
        out = []
        number = block["_label_num"]
        if number:
            for record in block["_pool"]:
                found = figure_number(record.get("figure"))
                if not found:
                    continue
                if found == number:
                    out.append((record, "numbered", self.similarity(block, record),
                                {"number": number[0], "panel": number[1]}))
                elif found[1] == "" and found[0] == number[0]:
                    # the catalogue holds the figure, the notes write one
                    # of its panels
                    out.append((record, "numbered", self.similarity(block, record),
                                {"number": number[0], "panel": number[1],
                                 "panel_tolerant": True}))
        caption = block["_caption"]
        if caption and caption != "none":
            for record in block["_pool"]:
                printed = self.record_caption(record)
                if printed and printed == caption:
                    out.append((record, "verified", self.similarity(block, record),
                                None))
        ranked = block["_ranked"]
        if ranked:
            score, record = ranked[0][0], ranked[0][1]
            rival_score = ranked[1][0] if len(ranked) > 1 else 0.0
            rival_record = ranked[1][1] if len(ranked) > 1 else None
            if (score >= DESCRIPTION_HI and self.enough_words(block, record)
                    and self.rival_far(block, score, rival_score, record,
                                       rival_record)):
                out.append((record, "description-match", score,
                            {"similarity": round(score, 3)}))
        if block["_caption_tokens"] and block["_caption"] != "none":
            for record in block["_pool"]:
                printed = record.get("caption_clean") or record.get("caption") or ""
                if not printed or printed == "none":
                    continue
                score = jaccard(block["_caption_tokens"], tokens(printed))
                if score >= CAPTION_MIN:
                    out.append((record, "probable", score,
                                {"similarity": round(score, 3)}))
        if pool_size == 1 and group_size == 1:
            # one picture on the page, one figure that wants it
            out.append((block["_pool"][0], "inferred", 0.0, None))
        return out

    def numbered_claim(self, block, record):
        """Does the figure claim this picture by its own number?"""
        number = block["_label_num"]
        if not number:
            return None
        found = figure_number(record.get("figure"))
        if not found:
            return None
        if found == number:
            return {"number": number[0], "panel": number[1]}
        if found[1] == "" and found[0] == number[0]:
            return {"number": number[0], "panel": number[1], "panel_tolerant": True}
        return None

    def assign(self, block, record, tier, key, detail=None, margin=None):
        block["image"] = dict(record)
        block["tier"] = tier
        block["key"] = key
        if detail:
            block["detail"] = detail
        if margin is not None:
            block["margin"] = round(margin, 3)
        self.claims.setdefault(record.get("id"), block)
        self.used.add(record.get("id"))
        return True

    def unresolved(self):
        return [b for b in self.figures if not b.get("image")]

    def groups(self):
        """The figures that draw on the same pool, in the order they appear."""
        groups = {}
        for block in self.figures:
            groups.setdefault(id(block["_pool"]), []).append(block)
        out = []
        for key in sorted(groups, key=lambda k: groups[k][0]["_index"]):
            out.append((groups[key][0]["_pool"], groups[key]))
        return out

    # ---- settling -----------------------------------------------------

    def claim_panels(self):
        """The panels of one figure, decided before the page is settled.

        The notes write a multi-panel figure as several blocks, 15.3a to
        15.3e, and the catalogue holds the panels once, as 15.3.  The
        book's own number says so, and nothing else does, so it is settled
        first: the picture is theirs, and the rest of the page is settled
        without them.  Sharing is permitted, not required: if every panel
        has a picture of its own, nothing is shared and this rule does
        not come into it.
        """
        self.panel_groups = []
        for pool, group in self.groups():
            reaching = {}
            for block in group:
                if self.exact_numbered(block):
                    continue          # the figure has a picture of its own
                for record in block["_pool"]:
                    claim = self.numbered_claim(block, record)
                    if not claim or not claim.get("panel_tolerant"):
                        continue
                    found = figure_number(record.get("figure"))
                    if not found or found[1]:
                        continue      # the catalogue names the panel itself
                    reaching.setdefault(record.get("id"), []).append((block, record, claim))
            for record_id, claims in reaching.items():
                if len(claims) < 2:
                    continue
                bases = set(base_number(block.get("label"))
                            for block, _record, _claim in claims)
                if len(bases) != 1:
                    continue
                suffixes = [(figure_number(block.get("label")) or ("", ""))[1]
                            for block, _record, _claim in claims]
                if len(set(suffixes)) != len(suffixes):
                    continue      # the same panel twice: not a panel group
                for block, record, claim in claims:
                    block["_panel_claim"] = (record, claim)
                    block["shared_with"] = [other for other, _r, _c in claims
                                            if other is not block]
                self.panel_groups.append(([block for block, _r, _c in claims],
                                           claims[0][1]))

    def exact_numbered(self, block):
        """The picture this figure names exactly, if it names one."""
        for record in block["_pool"]:
            claim = self.numbered_claim(block, record)
            if claim and not claim.get("panel_tolerant"):
                return record
        return None

    def settle(self):
        """Every page, settled as a whole."""
        self.claim_panels()
        for pool, group in self.groups():
            pictures = sorted(pool, key=page_key)
            columns = self.columns_of(pictures)
            claims = {}
            rows = []
            for block in group:
                found = block.get("_panel_claim")
                if found:
                    record, claim = found
                    self.assign(block, record, "numbered", block["_key"],
                                dict(claim))
                    continue
                rows.append(block)
                claims[id(block)] = self.claims_of(block, len(pictures), len(group))

            def edge(block, column, claims=claims):
                """The strongest claim this figure has on this picture."""
                best = None
                for record in column:
                    for held, tier, score, _detail in claims[id(block)]:
                        if held.get("id") != record.get("id"):
                            continue
                        rank = (TIER_RANK.get(tier, 0), score)
                        if best is None or rank > best[0]:
                            best = (rank, tier, score, held)
                        break
                if best is None:
                    return None
                return (best[1], best[2])

            settled = assignment.match_page(rows, columns, edge,
                                            TIER_RANK, TIER_STEP, MARGIN)
            for index, block in enumerate(rows):
                found = settled.get(index)
                if not found:
                    continue
                if not found["accepted"]:
                    # the rival was too close: the picture is not claimed,
                    # and the refusal says which rival and by how much
                    block["refusal"] = self.refusal(block, found, claims, columns)
                    continue
                records = columns[found["column"]]
                picture = records[0]
                detail = None
                for held, _tier, _score, note in claims[id(block)]:
                    if held.get("id") == picture.get("id"):
                        detail = note
                        break
                self.assign(block, picture, found["tier"], block["_key"],
                            detail, found["margin"])

    def resolve_conflicts(self):
        """One picture, one figure.

        A page can be found by two keys - the PDF page and the printed page
        - and two figures on either side of them draw on pools that
        overlap, so the picture is offered to both.  Within one pool the
        assignment settles it; across pools the stronger evidence wins,
        and the figure that loses keeps the picture as a candidate.
        """
        owners = {}
        for block in self.figures:
            image = block.get("image")
            if not image:
                continue
            owners.setdefault(image.get("id"), []).append(block)
        for image_id, group in owners.items():
            if len(group) < 2:
                continue
            shared = set(id(other) for block in group
                         for other in (block.get("shared_with") or []))
            if len(group) == 2 and shared:
                continue          # the panels of one figure, declared
            group.sort(key=lambda block: (-TIER_RANK.get(block.get("tier"), 0),
                                         -(block.get("margin") or 0),
                                         block.get("_index", 0)))
            keeper = group[0]
            for block in group[1:]:
                record = block.get("image")
                block["image"] = None
                block["tier"] = "candidate"
                block["candidates"] = ([dict(record)]
                                        + [c for c in (block.get("candidates") or [])
                                           if c.get("id") != record.get("id")])
                block["contested"] = keeper.get("_index")

    def claims_of(self, block, pool_size, group_size):
        """The claims of one figure, strongest first."""
        found = self.figure_claims(block, pool_size, group_size)
        found.sort(key=lambda claim: (-TIER_RANK.get(claim[1], 0), -claim[2]))
        return found

    def refusal(self, block, found, claims, columns):
        """What stopped the claim, and what the rival was."""
        winner = columns[found["column"]][0]
        rival = None
        rival_score = None
        if found.get("rival") is not None:
            for record in columns[found["rival"]]:
                for held, _tier, score, _note in claims[id(block)]:
                    if held.get("id") == record.get("id"):
                        rival = record
                        rival_score = score
                        break
                if rival is not None:
                    break
        return {"margin": round(found["margin"], 3),
                "tie": found["margin"] <= 0,
                "picture": winner.get("id"),
                "score": round(found["score"], 3),
                "rival": (rival or {}).get("id"),
                "rival_number": (rival or {}).get("figure"),
                "rival_score": (round(rival_score, 3)
                                if rival_score is not None else None)}

    def pass_ordinal(self):
        """The order of the pictures on the page says which is which.

        Measured against the blocks a key already resolves, the order gets
        the picture right 0.856 of the time - under the bar a picture has
        to clear.  So the order names the pictures and claims none of
        them: they are listed, in the order the page holds them, and the
        reader is told they are unconfirmed.
        """
        for pool, group in self.groups():
            if pool is self.records:
                continue
            if any(block.get("refusal") for block in group):
                # a claim on this page was refused: the order of the page
                # no longer says which picture is which
                continue
            free = []
            seen = set()
            for record in sorted(pool, key=page_key):
                if record.get("id") in self.used:
                    continue
                key = picture_key(record)
                if key in seen:
                    continue
                seen.add(key)
                free.append(record)
            unresolved = [b for b in group if not b.get("image")]
            if len(free) != len(unresolved) or len(free) < 2:
                continue
            if not self.order_consistent(pool, unresolved, free):
                continue
            for block, record in zip(unresolved, free):
                block["candidates"] = free[:6]
                block["tier"] = "ordinal"
                block["key"] = block["_key"]
                block["detail"] = {"assumed": "order on the page"}

    def order_consistent(self, pool, unresolved, free):
        """Would the pairing contradict the matches already made?"""
        order = {picture_key(record): index
                 for index, record in enumerate(sorted(pool, key=page_key))}
        chosen = {}
        for record_id, block in self.claims.items():
            if block.get("_pool") is pool and block.get("image"):
                chosen[block["_index"]] = order.get(picture_key(block["image"]), -1)
        pairs = []
        position = 0
        for block in sorted(self.figures, key=lambda b: b["_index"]):
            if block.get("_pool") is not pool:
                continue
            if block in unresolved:
                pairs.append((position,
                              order.get(picture_key(free[unresolved.index(block)]), -1)))
            elif block["_index"] in chosen:
                pairs.append((position, chosen[block["_index"]]))
            position += 1
        for (first_at, first_record), (second_at, second_record) in zip(pairs, pairs[1:]):
            if first_at < second_at and first_record >= second_record:
                return False
        return True

    def pass_veto(self):
        """A key match the descriptions contradict: the key stands.

        The key is the evidence the book itself gives - the number it
        printed, the caption it printed - and a description that reads
        differently is not proof against it.  So the block is flagged and
        the flag goes to the audit, rather than the picture being taken
        away on a weaker kind of evidence.
        """
        for block in self.figures:
            if block.get("tier") not in ("numbered", "verified"):
                continue
            if not block["_content_tokens"]:
                continue
            record = block.get("image")
            if not record:
                continue
            if self.similarity(block, record) >= VETO_LO:
                continue
            score, other, second, rival = self.top_two(block, block["_pool"])
            if other is None or other.get("id") == record.get("id"):
                continue
            if score < DESCRIPTION_HI or second > DESCRIPTION_HI / RIVAL_RATIO_PAGE:
                continue
            if self.same_picture(record, rival):
                continue
            block["conflict"] = True
            block["rival"] = other
            detail = dict(block.get("detail") or {})
            detail["rival"] = other.get("id")
            block["detail"] = detail

    def finish(self):
        """What is left keeps its candidates, named and not shown."""
        for block in self.unresolved():
            if block.get("tier") == "ordinal":
                # the pictures are named in order; none of them is claimed
                continue
            if not block["_pool"]:
                block["tier"] = "none"
                continue
            block["candidates"] = [record for _score, record, _records
                                   in block["_ranked"][:6]]
            block["tier"] = "candidate"
        for block in self.figures:
            for key in ("_pool", "_key", "_index", "_label_num", "_caption",
                        "_caption_tokens", "_content_tokens", "_ranked", "rival",
                        "_panel_claim"):
                block.pop(key, None)
        return self.summary()

    def summary(self):
        tiers = {}
        keys = {}
        for block in self.figures:
            tier = block.get("tier") or "none"
            tiers[tier] = tiers.get(tier, 0) + 1
            key = block.get("key") or "-"
            keys[key] = keys.get(key, 0) + 1
        return {"tiers": tiers, "keys": keys,
                "figures": len(self.figures),
                "conflicts": sum(1 for b in self.figures if b.get("conflict"))}


def match(blocks, records, library=None):
    """Give every figure block an image, on evidence, and say how."""
    if os.environ.get("B2C_MATCH", "on").strip().lower() == "off":
        # the text only: no picture is looked for, and the reader says so
        figures = [b for b in blocks if b.get("kind") == "figure"]
        for block in figures:
            block["tier"] = "none"
        return {"tiers": {"none": len(figures)}, "keys": {},
                "figures": len(figures), "conflicts": 0}
    matcher = Matcher(blocks, records, library)
    matcher.settle()
    matcher.resolve_conflicts()
    matcher.pass_ordinal()
    matcher.pass_veto()
    return matcher.finish()