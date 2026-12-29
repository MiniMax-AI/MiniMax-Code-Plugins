import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import terms  # noqa: E402


class SingularTest(unittest.TestCase):
    def test_the_regular_plurals(self):
        cases = [("policies", "policy"), ("biases", "bias"),
                 ("classes", "class"), ("processes", "process"),
                 ("losses", "loss"), ("synapses", "synapse"),
                 ("responses", "response"), ("exercises", "exercise"),
                 ("practices", "practice"), ("causes", "cause"),
                 ("phases", "phase"), ("senses", "sense"),
                 ("clauses", "clause"), ("approaches", "approach"),
                 ("boxes", "box"), ("reflexes", "reflex"),
                 ("searches", "search"), ("gazes", "gaze"),
                 ("sizes", "size"), ("bases", "basis")]
        for plural, singular in cases:
            self.assertEqual(terms.singular(plural), singular, plural)

    def test_the_irregular_plurals(self):
        cases = [("analyses", "analysis"), ("theses", "thesis"),
                 ("criteria", "criterion"), ("phenomena", "phenomenon"),
                 ("ganglia", "ganglion"), ("strata", "stratum"),
                 ("mitochondria", "mitochondrion"), ("ova", "ovum"),
                 ("cortices", "cortex"), ("vertices", "vertex"),
                 ("indices", "index"), ("stimuli", "stimulus"),
                 ("nuclei", "nucleus"), ("leaves", "leaf"),
                 ("selves", "self"), ("echoes", "echo"),
                 ("scrapies", "scrapie"), ("dicta", "dictum")]
        for plural, singular in cases:
            self.assertEqual(terms.singular(plural), singular, plural)

    def test_the_words_that_are_not_plurals(self):
        for word in ("bias", "analysis", "stimulus", "hypothesis",
                     "adenovirus", "corpus callosum", "atlas", "process",
                     "class", "sense", "exercise", "approach"):
            self.assertEqual(terms.singular(word), word, word)

    def test_the_phrase(self):
        self.assertEqual(terms.canonical_form("dorsal root ganglia"),
                         "dorsal root ganglion")
        self.assertEqual(terms.canonical_form("conditioned reflexes"),
                         "conditioned reflex")


if __name__ == "__main__":
    unittest.main()