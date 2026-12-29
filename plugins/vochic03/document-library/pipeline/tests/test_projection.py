"""The projection: the parts of a chapter where the terms live.

Each rule of the projection is proved on its own: a heading keeps its
level and loses its hashes, a caption keeps its own words and loses its
number and its credit, a paragraph gives its topic sentence, a defining
sentence gives its definition, an emphasised phrase is kept only when it
is short, a glossary line is kept whole and a prose line with a colon is
not, the furniture of the book is not a topic item, the two capped kinds
are spread over the chapter and not taken from its beginning, the same
item is kept once, the items come in the order of the text, a references
chapter is not named from, the packed calls never pass the limit and
never cut an item in half, and the law corpora keep their defining
paragraphs in full.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import debris
from book2corpus import projection


CHAPTER = """# Chapter one

The text of the chapter."""

DEEP = """##### A deep heading

The text of the chapter."""

GARDEN = """A garden means a piece of ground.

A garden means a piece of ground."""

ORDERED = """# A heading

A first sentence here. A second one.

**emphasis** in a paragraph.

Figure 1.1 A caption"""

RUNNING_HEAD = "The running head of this chapter stands above the text"


def running_head_text():
    """A chapter with a running head above each of its four paragraphs."""
    parts = []
    for number in range(4):
        parts.append(RUNNING_HEAD)
        parts.append("Paragraph %02d says something about the case at some length."
                     % number)
    return "\n\n".join(parts)


class TestProjection(unittest.TestCase):
    def test_a_heading_keeps_its_level_and_loses_its_hashes(self):
        items = projection.build(CHAPTER)
        self.assertEqual("heading", items[0]["kind"])
        self.assertEqual(1, items[0]["level"])
        self.assertEqual("Chapter one", items[0]["text"])

    def test_a_heading_deeper_than_four_hashes_is_ignored(self):
        items = projection.build(DEEP)
        kinds = [item["kind"] for item in items]
        self.assertNotIn("heading", kinds)

    def test_a_caption_keeps_its_own_words_and_loses_its_number(self):
        items = projection.build("Figure 11.2 Speech problems in Broca's aphasia")
        captions = [item for item in items if item["kind"] == "caption"]
        self.assertEqual(1, len(captions))
        self.assertEqual("Speech problems in Broca's aphasia", captions[0]["text"])

    def test_a_caption_loses_the_run_of_credit_at_its_end(self):
        line = "Figure 2.1 The brain in three parts. Source: Adapted from Penfield."
        items = projection.build(line)
        captions = [item for item in items if item["kind"] == "caption"]
        self.assertEqual("The brain in three parts.", captions[0]["text"])

    def test_a_caption_loses_the_credit_phrases_of_the_sibling_module(self):
        for phrase in sorted(debris.FIGURE_BOILERPLATE or ()):
            text = (phrase or "").strip()
            if not text:
                continue
            items = projection.build("Figure 1.1 A caption of a figure. %s" % text)
            captions = [item for item in items if item["kind"] == "caption"]
            self.assertEqual("A caption of a figure.", captions[0]["text"])

    def test_a_caption_keeps_its_own_words_when_they_begin_with_a_boilerplate_word(self):
        for phrase in sorted(debris.FIGURE_BOILERPLATE or ()):
            text = (phrase or "").strip()
            if not text or text.endswith(":") or text in projection.CREDIT_PREFIXES:
                continue
            items = projection.build("Figure 1.1 %s The caption goes on." % text)
            captions = [item for item in items if item["kind"] == "caption"]
            self.assertEqual(1, len(captions), text)
            self.assertEqual("%s The caption goes on." % text, captions[0]["text"])

    def test_a_paragraph_gives_its_topic_sentence(self):
        text = "The topic sentence says what the paragraph is about. The rest says more."
        items = projection.build(text)
        topics = [item for item in items if item["kind"] == "topic"]
        self.assertEqual("The topic sentence says what the paragraph is about.",
                         topics[0]["text"])

    def test_a_paragraph_without_a_new_sentence_is_cut_at_a_hundred_and_twenty_characters(self):
        paragraph = " ".join("word%03d" % number for number in range(60))
        items = projection.build(paragraph)
        topics = [item for item in items if item["kind"] == "topic"]
        self.assertEqual(1, len(topics))
        self.assertLessEqual(len(topics[0]["text"]), 120)
        self.assertTrue(paragraph.startswith(topics[0]["text"]))
        self.assertEqual("word014", topics[0]["text"].split()[-1])

    def test_a_topic_item_is_cut_at_a_hundred_and_twenty_characters(self):
        paragraph = " ".join("word%03d" % number for number in range(60))
        items = projection.build(paragraph)
        topics = [item for item in items if item["kind"] == "topic"]
        self.assertEqual(1, len(topics))
        self.assertLessEqual(len(topics[0]["text"]), 120)

    def test_a_sentence_that_defines_something_gives_a_definition_item(self):
        text = "A garden means a piece of ground where plants are grown. Another one."
        items = projection.build(text)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual(1, len(found))
        self.assertEqual("A garden means a piece of ground where plants are grown.",
                         found[0]["text"])

    def test_every_definition_pattern_gives_a_definition_item(self):
        for phrase in ("means", "is defined as", "refers to", "is called",
                       "is known as", "is termed", "for the purposes of"):
            sentence = "The word in this sentence %s a thing that is named." % phrase
            items = projection.build(sentence + " Another sentence.")
            found = [item for item in items if item["kind"] == "definition"]
            self.assertEqual(1, len(found), phrase)
            self.assertEqual(sentence, found[0]["text"])

    def test_a_quoted_term_that_is_gives_a_definition_item(self):
        sentence = '"Duty of Care" is the duty a person owes another in law.'
        items = projection.build(sentence)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual(1, len(found))
        self.assertEqual(sentence, found[0]["text"])

    def test_a_definition_is_kept_when_the_pattern_is_in_the_first_eight_words(self):
        text = "The doctrine means the courts may review constitutionality."
        items = projection.build(text)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual(1, len(found))
        self.assertEqual(text, found[0]["text"])

    def test_a_definition_is_not_kept_when_the_pattern_comes_later(self):
        text = "One two three four five six seven eight means a thing that is named."
        items = projection.build(text)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual([], found)

    def test_a_definition_that_begins_with_a_footnote_marker_is_not_a_definition(self):
        text = "[4]By means of an address to the Sovereign the position was stated."
        items = projection.build(text)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual([], found)

    def test_a_definition_that_begins_with_a_connective_is_not_a_definition(self):
        for text in ("Quite the court means to protect the rights of the people.",
                     "However the court means to protect the rights of the people.",
                     "By this Act the term means a thing of its own.",
                     "In law the term means a thing of its own.",
                     "Apart from this the court means to protect the rights."):
            items = projection.build(text)
            found = [item for item in items if item["kind"] == "definition"]
            self.assertEqual([], found, text)

    def test_a_definition_that_begins_with_a_lower_case_word_is_not_a_definition(self):
        text = "the court means to protect the rights of the people."
        items = projection.build(text)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual([], found)

    def test_a_defining_sentence_of_two_hundred_and_fifty_characters_is_a_definition(self):
        words = " ".join("w%03d" % number for number in range(30))
        sentence = "The term means " + words + "."
        items = projection.build(sentence)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual(1, len(found))
        self.assertEqual(sentence, found[0]["text"])

    def test_a_defining_sentence_longer_than_two_hundred_and_fifty_characters_is_not_a_definition(self):
        words = " ".join("w%03d" % number for number in range(80))
        sentence = "The term means " + words + "."
        items = projection.build(sentence)
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual([], found)

    def test_an_emphasised_phrase_is_kept_without_its_markers(self):
        items = projection.build("**attention** is what the paragraph wants.")
        found = [item for item in items if item["kind"] == "emphasis"]
        self.assertEqual(1, len(found))
        self.assertEqual("attention", found[0]["text"])

    def test_an_emphasised_phrase_of_eighty_characters_is_kept(self):
        span = "y" * 80
        items = projection.build("**%s** is a long phrase." % span)
        found = [item for item in items if item["kind"] == "emphasis"]
        self.assertEqual(1, len(found))
        self.assertEqual(span, found[0]["text"])

    def test_an_emphasised_phrase_longer_than_eighty_characters_is_skipped(self):
        span = "y" * 81
        items = projection.build("**%s** is a long phrase." % span)
        found = [item for item in items if item["kind"] == "emphasis"]
        self.assertEqual([], found)

    def test_a_glossary_line_is_kept_whole(self):
        line = "Attention: the chapter warns about the terms."
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual(1, len(found))
        self.assertEqual(line, found[0]["text"])

    def test_a_short_glossary_line_is_kept(self):
        line = "Term: gloss"
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual(1, len(found))
        self.assertEqual(line, found[0]["text"])

    def test_a_prose_line_with_a_colon_is_not_a_glossary_line(self):
        line = "successors was radically different: the present Supreme Court"
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual([], found)

    def test_a_glossary_line_that_begins_with_source_is_not_a_glossary_line(self):
        line = "Source: Kelly: The Irish Constitution"
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual([], found)

    def test_a_glossary_line_that_begins_with_see_is_not_a_glossary_line(self):
        line = "See also: the cases on the second schedule"
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual([], found)

    def test_a_glossary_line_that_begins_with_a_footnote_marker_is_not_a_glossary_line(self):
        line = "[4] Attention: the chapter warns about the terms."
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual([], found)

    def test_a_glossary_line_with_five_words_before_the_colon_is_not_a_glossary_line(self):
        line = "The quick brown fox jumps: over the lazy dog"
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual([], found)

    def test_a_glossary_line_longer_than_a_hundred_characters_is_not_a_glossary_line(self):
        line = "Attention: " + "x" * 100
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual([], found)

    def test_a_glossary_line_in_bold_is_kept_though_its_first_word_is_lower(self):
        line = "**term**: the gloss of the term"
        items = projection.build(line)
        found = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual(1, len(found))
        self.assertEqual(line, found[0]["text"])

    def test_the_page_furniture_is_not_a_topic_item(self):
        items = projection.build("=== PRINTED PAGE 1 ===")
        self.assertEqual([], [item for item in items if item["kind"] == "topic"])

    def test_a_line_under_twenty_five_characters_is_not_a_topic_item(self):
        items = projection.build("A short line.")
        self.assertEqual([], [item for item in items if item["kind"] == "topic"])

    def test_a_line_written_in_capitals_is_not_a_topic_item(self):
        items = projection.build("THE CONSTITUTION OF IRELAND AND THE COURTS")
        self.assertEqual([], [item for item in items if item["kind"] == "topic"])

    def test_a_running_head_that_repeats_is_not_a_topic_item(self):
        items = projection.build(running_head_text())
        topics = [item for item in items if item["kind"] == "topic"]
        self.assertEqual(4, len(topics))
        self.assertNotIn(RUNNING_HEAD, [item["text"] for item in topics])

    def test_the_furniture_lines_find_the_running_head(self):
        furniture = projection.furniture_lines(running_head_text())
        self.assertIn(RUNNING_HEAD, furniture)

    def test_the_furniture_lines_find_the_page_furniture(self):
        furniture = projection.furniture_lines("=== PRINTED PAGE 1 ===")
        self.assertIn("=== PRINTED PAGE 1 ===", furniture)

    def test_the_strip_furniture_takes_the_running_head_out(self):
        text = running_head_text()
        stripped = projection.strip_furniture(text)
        self.assertNotIn(RUNNING_HEAD, stripped)
        self.assertIn("Paragraph 03 says something about the case at some length.",
                      stripped)

    def test_the_strip_furniture_keeps_the_text_it_is_given(self):
        text = "A paragraph of the book that says something.\n\n=== PRINTED PAGE 1 ==="
        stripped = projection.strip_furniture(text)
        self.assertTrue(stripped.startswith("A paragraph of the book that says something."))
        self.assertNotIn("=== PRINTED PAGE 1 ===", stripped)

    def test_a_line_that_stands_once_is_not_a_running_head(self):
        text = "A paragraph of the book that says something.\n\n" + RUNNING_HEAD
        furniture = projection.furniture_lines(text)
        self.assertNotIn(RUNNING_HEAD, furniture)

    def test_a_chapter_with_two_hundred_paragraphs_keeps_sixty_topic_items(self):
        paragraphs = ["Paragraph %03d says what the chapter is about, at some length."
                      % number for number in range(200)]
        items = projection.build("\n\n".join(paragraphs))
        topics = [item for item in items if item["kind"] == "topic"]
        self.assertEqual(60, len(topics))

    def test_the_sixty_topic_items_are_spread_over_the_chapter(self):
        paragraphs = ["Paragraph %03d says what the chapter is about, at some length."
                      % number for number in range(200)]
        items = projection.build("\n\n".join(paragraphs))
        topics = [item for item in items if item["kind"] == "topic"]
        self.assertTrue(topics[0]["text"].startswith("Paragraph 000"))
        self.assertTrue(topics[-1]["text"].startswith("Paragraph 196"))
        self.assertFalse(topics[-1]["text"].startswith("Paragraph 059"))

    def test_a_chapter_with_one_hundred_and_twenty_glossary_lines_keeps_eighty(self):
        lines = ["Term%03d: the gloss of the term number %d here" % (number, number)
                 for number in range(120)]
        items = projection.build("\n\n".join(lines))
        glossaries = [item for item in items if item["kind"] == "glossary"]
        self.assertEqual(80, len(glossaries))

    def test_the_eighty_glossary_items_are_spread_over_the_chapter(self):
        lines = ["Term%03d: the gloss of the term number %d here" % (number, number)
                 for number in range(120)]
        items = projection.build("\n\n".join(lines))
        glossaries = [item for item in items if item["kind"] == "glossary"]
        self.assertTrue(glossaries[0]["text"].startswith("Term000"))
        self.assertTrue(glossaries[-1]["text"].startswith("Term118"))

    def test_the_headings_the_captions_and_the_emphases_are_not_capped(self):
        parts = []
        for number in range(100):
            parts.append("## Heading %03d" % number)
            parts.append("Figure 1.%d The caption number %03d" % (number, number))
            parts.append("**Bold %03d** and some more text in the paragraph." % number)
        items = projection.build("\n\n".join(parts))
        self.assertEqual(100, len([i for i in items if i["kind"] == "heading"]))
        self.assertEqual(100, len([i for i in items if i["kind"] == "caption"]))
        self.assertEqual(100, len([i for i in items if i["kind"] == "emphasis"]))

    def test_the_same_item_twice_is_kept_once(self):
        items = projection.build(GARDEN)
        keys = [(item["kind"], item["text"]) for item in items]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(1, len([i for i in items if i["kind"] == "topic"]))
        self.assertEqual(1, len([i for i in items if i["kind"] == "definition"]))

    def test_the_items_come_in_the_order_of_the_text(self):
        items = projection.build(ORDERED)
        self.assertEqual(["heading", "topic", "topic", "emphasis", "caption"],
                         [item["kind"] for item in items])
        self.assertEqual(["A heading", "A first sentence here.",
                          "**emphasis** in a paragraph.", "emphasis", "A caption"],
                         [item["text"] for item in items])

    def test_the_projection_is_the_same_on_every_run(self):
        first = projection.build(ORDERED)
        second = projection.build(ORDERED)
        self.assertEqual(first, second)

    def test_the_chapters_that_are_not_named_from(self):
        self.assertTrue(projection.excluded_chapter("26 References.md"))
        self.assertTrue(projection.excluded_chapter("", "References"))
        self.assertTrue(projection.excluded_chapter("Bibliography.md"))
        self.assertTrue(projection.excluded_chapter("index.md"))
        self.assertTrue(projection.excluded_chapter("Works Cited.md"))
        self.assertTrue(projection.excluded_chapter("", "Further Reading"))
        self.assertFalse(projection.excluded_chapter("03 Attachment.md", "Attachment"))

    def test_the_packed_calls_never_go_over_the_limit(self):
        items = [{"kind": "topic", "text": "word " * 20} for _ in range(40)]
        calls = projection.pack(items, limit=100)
        self.assertTrue(calls)
        for call in calls:
            self.assertLessEqual(projection.tokens(call), 100)
        self.assertEqual(items, [item for call in calls for item in call])

    def test_the_packed_calls_never_go_over_the_new_limit(self):
        self.assertEqual(4000, projection.PACK_TOKENS)
        items = [{"kind": "topic", "text": "word " * 20} for _ in range(400)]
        calls = projection.pack(items)
        self.assertTrue(calls)
        for call in calls:
            self.assertLessEqual(projection.tokens(call), projection.PACK_TOKENS)
        self.assertEqual(items, [item for call in calls for item in call])

    def test_the_packed_calls_never_cut_an_item_in_half(self):
        items = [{"kind": "topic", "text": "x" * 400}]
        calls = projection.pack(items, limit=10)
        self.assertEqual(1, len(calls))
        self.assertEqual(items, calls[0])

    def test_the_packed_calls_keep_the_order_of_the_items(self):
        items = []
        for number in range(20):
            item = {"kind": "heading" if number % 2 == 0 else "topic",
                    "text": "piece %02d %s" % (number, "y" * 100)}
            if item["kind"] == "heading":
                item["level"] = 2
            items.append(item)
        calls = projection.pack(items, limit=60)
        self.assertEqual(items, [item for call in calls for item in call])
        for call in calls:
            self.assertLessEqual(projection.tokens(call), 60)

    def test_a_piece_too_big_is_cut_at_its_sub_headings(self):
        items = [
            {"kind": "heading", "level": 2, "text": "One"},
            {"kind": "heading", "level": 3, "text": "One a"},
            {"kind": "topic", "text": "x" * 200},
            {"kind": "heading", "level": 3, "text": "One b"},
            {"kind": "topic", "text": "y" * 200},
        ]
        calls = projection.pack(items, limit=60)
        self.assertEqual(2, len(calls))
        self.assertEqual(items, [item for call in calls for item in call])
        for call in calls:
            self.assertLessEqual(projection.tokens(call), 60)

    def test_the_tokens_of_a_list_of_items(self):
        self.assertEqual(2, projection.tokens([{"kind": "topic", "text": "abcde"}]))
        self.assertEqual(0, projection.tokens([]))

    def test_the_law_corpora_keep_their_defining_paragraphs_in_full(self):
        body = "means " + "x" * 400
        items = projection.law_projection([
            {"text": body, "chapter": "Chapter 1", "section_path": ["Part I", "Section 1"]},
        ])
        found = [item for item in items if item["kind"] == "definition"]
        self.assertEqual(1, len(found))
        self.assertEqual(body.strip(), found[0]["text"])

    def test_the_law_corpora_keep_their_sections_and_their_order(self):
        paragraphs = [
            {"text": "This term means a thing that is defined here, at some length.",
             "chapter": "Chapter 1", "section_path": ["Part I", "Section 1"]},
            {"text": "A paragraph that says nothing about anything in particular.",
             "chapter": "Chapter 1", "section_path": ["Part I", "Section 2"]},
        ]
        items = projection.law_projection(paragraphs)
        self.assertEqual(["heading", "heading", "definition", "heading"],
                         [item["kind"] for item in items])
        self.assertEqual(["Part I", "Section 1",
                          "This term means a thing that is defined here, at some length.",
                          "Section 2"],
                         [item["text"] for item in items])
        self.assertEqual([1, 1, 1], [item.get("level") for item in items
                                     if item["kind"] == "heading"])


if __name__ == "__main__":
    unittest.main()
