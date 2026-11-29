"""The debris: the furniture taken out, and the one way of asking whether a
phrase is in a text.

These are the rules that decide what the corpus calls a term, so each one
is proved on its own: the dashes are spaces, the words of a phrase stand
together or the phrase is not in the text, the apparatus at the end of a
book goes with the heading that opens it, and the furniture of a figure
never survives as a concept.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import debris


BOOK = """# The duty of care

A duty of care is owed to anyone who comes on the premises. It is the
standard of care that the law expects of the occupier.

## The three duties

Care, loyalty and honesty are the duties of the fiduciary.

## References

Smith, J. (2019). The law of tort. London: Routledge.
"""


class TestDebris(unittest.TestCase):
    def test_the_dashes_are_spaces(self):
        self.assertEqual("colour blind vision", debris.normalise("Colour-Blind  Vision"))

    def test_nothing_at_all_normalises_to_nothing(self):
        self.assertEqual("", debris.normalise(None))
        self.assertEqual("", debris.normalise(""))

    def test_the_words_of_a_phrase_are_its_runs_of_letters_and_digits(self):
        self.assertEqual(["duty", "of", "care", "2"], debris.tokenise("duty of care, 2!"))

    def test_the_words_of_nothing_are_nothing(self):
        self.assertEqual([], debris.tokenise(None))

    def test_a_phrase_occurs_when_its_words_stand_together(self):
        self.assertTrue(debris.occurs("the duty of care owed", "duty of care"))

    def test_a_phrase_that_ends_in_another_word_does_not_occur(self):
        self.assertFalse(debris.occurs("the duty of caring", "duty of care"))

    def test_a_phrase_occurs_through_the_dashes(self):
        self.assertTrue(debris.occurs("the Duty-of-Care", "duty of care"))

    def test_an_empty_phrase_occurs_nowhere(self):
        self.assertFalse(debris.occurs("the duty of care", ""))
        self.assertFalse(debris.occurs("the duty of care", None))

    def test_the_trailing_references_section_goes_with_its_heading(self):
        text = debris.clean(BOOK)
        self.assertNotIn("References", text)
        self.assertNotIn("Smith", text)
        self.assertNotIn("Routledge", text)
        self.assertIn("The three duties", text)

    def test_the_last_references_heading_opens_the_apparatus(self):
        text = "Body one.\n\nReferences\n\nA, B (2019).\n\nMore body.\n"
        self.assertEqual("Body one.", debris.clean(text).strip())

    def test_the_citations_go(self):
        text = debris.clean("The duty of care (London: Routledge, 1998) is owed.\n"
                            "And (2019) says so.\n"
                            "Smith et al. agree.\n")
        self.assertNotIn("(London: Routledge, 1998)", text)
        self.assertNotIn("(2019)", text)
        self.assertNotIn("et al.", text)
        self.assertIn("The duty of care is owed.", text)

    def test_the_furniture_of_a_figure_goes(self):
        text = debris.clean("Bottom right: an arrow pointing to the photo.")
        self.assertNotIn("bottom right", text.lower())
        self.assertNotIn("arrow pointing", text.lower())

    def test_a_word_that_merely_starts_with_the_furniture_is_left_alone(self):
        text = debris.clean("The graphics of the tablecloth")
        self.assertIn("graphics", text)
        self.assertIn("tablecloth", text)

    def test_the_headings_and_the_order_of_the_paragraphs_stay(self):
        text = debris.clean(BOOK)
        lines = [line for line in text.split("\n") if line.strip()]
        self.assertEqual("# The duty of care", lines[0])
        self.assertIn("## The three duties", lines)
        self.assertLess(text.index("# The duty of care"),
                        text.index("## The three duties"))
        self.assertLess(text.index("A duty of care is owed"),
                        text.index("Care, loyalty and honesty"))

    def test_a_single_letter_is_not_debris(self):
        text = debris.clean("The duty of care (J.) is owed by R. Smith.")
        self.assertIn("(J.)", text)
        self.assertIn("R. Smith", text)

    def test_the_sentences_of_a_paragraph(self):
        self.assertEqual(["The duty of care is owed to a visitor.",
                          "It is owed to everyone."],
                         debris.sentences("The duty of care is owed to a visitor. "
                                           "It is owed to everyone."))

    def test_a_fragment_without_a_terminator_is_one_sentence(self):
        self.assertEqual(["a fragment of a paragraph"],
                         debris.sentences("a fragment of a paragraph"))

    def test_the_topic_of_every_paragraph(self):
        text = "First one.\n\nSecond two is here.\n\nThird three."
        self.assertEqual(["First one.", "Second two is here.", "Third three."],
                         debris.topic_sentences(text))

    def test_a_paragraph_without_a_terminator_gives_its_first_line(self):
        text = "a line with no terminator at all\nand a second line"
        self.assertEqual(["a line with no terminator at all"],
                         debris.topic_sentences(text))

    def test_the_headings_of_a_markdown_text(self):
        text = "# One\n\n## Two\n\n### Three\n\nnot a heading\n"
        self.assertEqual([{"level": 1, "text": "One"},
                          {"level": 2, "text": "Two"},
                          {"level": 3, "text": "Three"}],
                         debris.headings(text))

    def test_the_boilerplate_is_the_list_the_corpus_observed(self):
        for phrase in ("bottom right", "top right", "bottom left", "top left",
                       "centre", "center", "arrow pointing", "arrow points",
                       "arrow point", "arrows", "audio narration", "photograph",
                       "diagram", "graph", "figure", "table", "plate", "caption",
                       "source", "adapted from", "courtesy of", "see also",
                       "continued", "overleaf", "above", "below", "left", "right",
                       "illustration", "image", "photo", "page"):
            self.assertIn(phrase, debris.FIGURE_BOILERPLATE)

    def test_the_same_text_gives_the_same_answer(self):
        self.assertEqual(debris.clean(BOOK), debris.clean(BOOK))
        self.assertEqual(debris.occurs(BOOK, "duty of care"), debris.occurs(BOOK, "duty of care"))
        self.assertEqual(debris.sentences(BOOK), debris.sentences(BOOK))

    def test_the_text_of_nothing_is_nothing(self):
        self.assertEqual("", debris.clean(None))
        self.assertEqual([], debris.sentences(None))
        self.assertEqual([], debris.topic_sentences(None))
        self.assertEqual([], debris.headings(None))



    def test_a_word_broken_across_lines_is_one_word(self):
        self.assertEqual(debris.normalise("work-\ning memory"), "working memory")
        self.assertTrue(debris.occurs("the work-\ning memory", "working memory"))

    def test_a_hyphen_inside_a_line_is_a_space(self):
        self.assertEqual(debris.normalise("Colour-Blind Vision"),
                         "colour blind vision")


if __name__ == "__main__":
    unittest.main()
