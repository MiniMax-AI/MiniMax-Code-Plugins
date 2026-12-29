#!/usr/bin/env python3
"""tests/test_read_score.py - the statistics of a read, against a reference.

The first scoring of the convergence read reported an adjusted Rand of minus
0.017 beside a 95.8 per cent same-partition rate, which cannot both be true.
The implementation was wrong.  These tests fix it against hand-computed
values, including the degenerate cases where the formula divides by zero.
"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import readscore  # noqa: E402


class TheRandIndex(unittest.TestCase):
    """The adjusted Rand index, against values worked out by hand."""

    def test_two_identical_partitions_are_one(self):
        left = {"a": 0, "b": 0, "c": 1, "d": 1}
        right = {"a": 0, "b": 0, "c": 1, "d": 1}
        self.assertAlmostEqual(readscore.adjusted_rand(left, right), 1.0)

    def test_two_partitions_that_disagree_completely(self):
        # {a,b}{c,d} against {a,c}{b,d}: no pair is together in both, and
        # the index is minus one half
        left = {"a": 0, "b": 0, "c": 1, "d": 1}
        right = {"a": 0, "b": 1, "c": 0, "d": 1}
        self.assertAlmostEqual(readscore.adjusted_rand(left, right), -0.5)

    def test_a_trivial_partition_against_a_real_one(self):
        # one group against two: the index is zero
        left = {"a": 0, "b": 0, "c": 0, "d": 0}
        right = {"a": 0, "b": 0, "c": 1, "d": 1}
        self.assertAlmostEqual(readscore.adjusted_rand(left, right), 0.0)

    def test_two_trivial_partitions_that_agree(self):
        # both one group: the formula divides by zero, and the convention
        # says the readers agree
        left = {"a": 0, "b": 0, "c": 0}
        right = {"a": 0, "b": 0, "c": 0}
        self.assertEqual(readscore.adjusted_rand(left, right), 1.0)

    def test_two_trivial_partitions_that_do_not_agree(self):
        # one group against one group each: the formula reads zero, because
        # one partition says nothing and the other says everything
        left = {"a": 0, "b": 0, "c": 0}
        right = {"a": 0, "b": 1, "c": 2}
        self.assertAlmostEqual(readscore.adjusted_rand(left, right), 0.0)

    def test_one_thing_is_not_a_partition(self):
        self.assertIsNone(readscore.adjusted_rand({"a": 0}, {"a": 0}))


class TheKappa(unittest.TestCase):
    """The Cohen kappa, against a worked example."""

    def test_the_kappa_of_a_hand_worked_table(self):
        # twenty pairs: eight in agreement on x, eight on y, and four in
        # disagreement.  The observed agreement is 16 of 20, the chance
        # agreement is a half, and the kappa is 0.6
        pairs = ([("x", "x")] * 8 + [("y", "y")] * 8
                 + [("x", "y")] * 2 + [("y", "x")] * 2)
        self.assertAlmostEqual(readscore.cohen_kappa(pairs), 0.6)

    def test_no_pairs_no_kappa(self):
        self.assertIsNone(readscore.cohen_kappa([]))


class TheClasses(unittest.TestCase):
    """Where an unplaced book lands: not in the class at all."""

    def test_the_class_counts_the_groups_that_were_placed(self):
        row = {"groups": [["a", "b"]], "unplaced": [{"book": "c",
                                                    "reason": "a line"}]}
        self.assertEqual(readscore.class_of(row), "merged")
        self.assertEqual(readscore.unplaced_of(row), {"c": "a line"})

    def test_a_form_with_no_groups_is_unclear(self):
        self.assertEqual(readscore.class_of({"groups": [], "verdict": "unclear"}),
                         "unclear")


class TheKappaInterval(unittest.TestCase):
    """The interval of a kappa, by the bootstrap over the forms."""

    def test_the_interval_holds_the_estimate(self):
        pairs = ([('merged', 'merged')] * 100
                 + [('merged', 'split-into-two')] * 13
                 + [('split-into-two', 'split-into-two')] * 4
                 + [('split-into-two', 'merged')] * 3)
        kappa = readscore.cohen_kappa(pairs)
        low, high = readscore.kappa_interval(pairs)
        self.assertLessEqual(low, kappa)
        self.assertGreaterEqual(high, kappa)

    def test_a_small_read_has_a_wide_interval(self):
        pairs = ([('merged', 'merged')] * 13
                 + [('merged', 'split-into-two')] * 2
                 + [('split-into-two', 'split-into-two')] * 1
                 + [('split-into-two', 'merged')] * 1)
        low, high = readscore.kappa_interval(pairs)
        self.assertGreater(high - low, 0.5)

    def test_a_big_read_has_a_narrower_interval(self):
        small = ([('merged', 'merged')] * 13
                 + [('merged', 'split-into-two')] * 2
                 + [('split-into-two', 'split-into-two')] * 1
                 + [('split-into-two', 'merged')] * 1)
        big = ([('merged', 'merged')] * 130
                + [('merged', 'split-into-two')] * 20
                + [('split-into-two', 'split-into-two')] * 8
                + [('split-into-two', 'merged')] * 6)
        self.assertLess(readscore.kappa_interval(big)[1]
                         - readscore.kappa_interval(big)[0],
                     readscore.kappa_interval(small)[1]
                     - readscore.kappa_interval(small)[0])

    def test_the_same_seed_gives_the_same_interval(self):
        pairs = ([('merged', 'merged')] * 30
                 + [('merged', 'split-into-two')] * 3)
        self.assertEqual(readscore.kappa_interval(pairs),
                         readscore.kappa_interval(pairs))

    def test_too_few_pairs_have_no_interval(self):
        self.assertEqual(readscore.kappa_interval([]), (None, None))
