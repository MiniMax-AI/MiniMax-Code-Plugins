"""The matcher: the claims, the settling, and the refusals.

These are the rules that decide whether a picture is shown, so each one
is proved on its own: a tie is a coin toss and is left unclaimed, a
contested picture goes to the stronger evidence, a rival that is too
close silences the description, a description too short to be compared
says nothing, and two panels of one figure may share one picture.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import figures


def figure(label, caption="none", content="", page="c1", pdf_page="1", stem="chapter-01"):
    """One figure block, as the notes write it."""
    return {"kind": "figure", "label": label, "page": page, "pdf_page": pdf_page,
            "stem": stem, "fields": {"CAPTION": caption, "CONTENT": content}}


def picture(identifier, figure_label="none", caption="none", description="", page="c1", printed_page="c1", chapter="chapter-01", filename=None):
    """One catalogue record, as the library holds it."""
    return {"id": identifier, "figure": figure_label, "caption": caption,
            "caption_clean": caption, "description": description, "page": page,
            "printed_page": printed_page, "chapter": chapter,
            "file": filename or ("%s/chapters/page-0001/fig_p0001_%s.jpeg" % (chapter, identifier))}


LONG = "a photograph of a red bicycle leaning against a brick wall beside a green metal door"
RIVAL = "a photograph of a blue bicycle leaning against a stone wall beside a red metal door"


class TestMatching(unittest.TestCase):
    def test_the_number_of_the_figure_names_the_picture(self):
        blocks = [figure("3.2", content=LONG)]
        records = [picture("p1", figure_label="Fig. 3.2")]
        figures.match(blocks, records)
        self.assertEqual("numbered", blocks[0]["tier"])
        self.assertEqual("p1", blocks[0]["image"]["id"])

    def test_a_tie_is_left_unclaimed(self):
        blocks = [figure("1.1", content=LONG), figure("1.2", content=LONG)]
        records = [picture("p1", description=LONG), picture("p2", description=LONG)]
        figures.match(blocks, records)
        for block in blocks:
            self.assertIsNone(block.get("image"))
            self.assertEqual("candidate", block["tier"])

    def test_the_stronger_evidence_wins_a_contested_picture(self):
        blocks = [figure("1.1", content=LONG), figure("1.2", content=LONG)]
        records = [picture("p1", figure_label="1.1", description=LONG), picture("p2", description=LONG)]
        figures.match(blocks, records)
        self.assertEqual("p1", blocks[0]["image"]["id"])
        self.assertEqual("numbered", blocks[0]["tier"])
        self.assertIsNone(blocks[1].get("image"))

    def test_a_rival_that_is_too_close_silences_the_description(self):
        blocks = [figure("1.1", content=LONG)]
        records = [picture("p1", description=LONG), picture("p2", description=RIVAL)]
        figures.match(blocks, records)
        self.assertIsNone(blocks[0].get("image"))

    def test_a_description_too_short_to_be_compared_says_nothing(self):
        blocks = [figure("1.1", content="red bicycle wall door")]
        records = [picture("p1", description="red bicycle wall door")]
        figures.match(blocks, records)
        self.assertNotEqual("description-match", blocks[0]["tier"])

    def test_two_panels_of_one_figure_may_share_one_picture(self):
        blocks = [figure("3.2a", content=LONG), figure("3.2b", content=LONG)]
        records = [picture("p1", figure_label="3.2")]
        figures.match(blocks, records)
        self.assertEqual("p1", blocks[0]["image"]["id"])
        self.assertEqual("p1", blocks[1]["image"]["id"])
        self.assertIsNotNone(blocks[1].get("shared_with"))

    def test_two_figures_that_are_not_panels_do_not_share(self):
        blocks = [figure("3.2", content=LONG), figure("3.3", content=LONG)]
        records = [picture("p1", figure_label="3.2")]
        figures.match(blocks, records)
        self.assertEqual("p1", blocks[0]["image"]["id"])
        self.assertIsNone(blocks[1].get("image"))

    def test_a_picture_reached_by_two_keys_is_claimed_once(self):
        # the same picture can be found by the PDF page and by the printed
        # page, so two figures in different pools can want it; only one
        # may have it
        blocks = [figure("1.1", content=LONG, page="c1", pdf_page="1"),
                  figure("1.1", content=LONG, page="c1", pdf_page="2")]
        records = [picture("p1", figure_label="1.1", page="1", printed_page="c1")]
        figures.match(blocks, records)
        claimed = [b for b in blocks if b.get("image")]
        self.assertEqual(1, len(claimed))
        losers = [b for b in blocks if not b.get("image")]
        self.assertEqual("candidate", losers[0]["tier"])
        self.assertEqual("p1", losers[0]["candidates"][0]["id"])

    def test_the_order_of_the_catalogue_does_not_change_the_answer(self):
        blocks = [figure("1.1", content=LONG), figure("1.2", content=LONG)]
        records = [picture("p1", figure_label="1.1", description=LONG), picture("p2", description=LONG)]
        figures.match(blocks, records)
        first = [(b.get("image") or {}).get("id") for b in blocks]
        other = [figure("1.1", content=LONG), figure("1.2", content=LONG)]
        figures.match(other, list(reversed(records)))
        second = [(b.get("image") or {}).get("id") for b in other]
        self.assertEqual(first, second)


if __name__ == "__main__":
    unittest.main()