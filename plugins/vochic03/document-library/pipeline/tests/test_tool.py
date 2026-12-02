"""The tool's own rules, checked outside a build.

    python3 -m unittest discover -s tests -t .
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from book2corpus import selfcheck, structure


class TestTool(unittest.TestCase):
    def test_the_gates_check_themselves(self):
        """The floor rule and one deliberate corruption per gate."""
        failures = selfcheck.run()
        self.assertEqual([], failures)

    def test_the_marker_shapes(self):
        self.assertTrue(structure.self_test())


if __name__ == "__main__":
    unittest.main()
