"""The stamp: the closure of the code that can change a reader."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import stamp

NEWLINE = chr(10)


def tool_copy(target):
    """A copy of the tool, so a file can be changed without changing the tool."""
    os.makedirs(os.path.join(target, "scripts"))
    shutil.copytree(os.path.join(HERE, "book2corpus"),
                    os.path.join(target, "book2corpus"),
                    ignore=shutil.ignore_patterns("__pycache__"))
    for name in stamp.BUILDERS:
        shutil.copy(os.path.join(HERE, "scripts", name),
                    os.path.join(target, "scripts", name))
    return target


class ClosureTest(unittest.TestCase):
    def test_the_walk_is_trusted(self):
        files, problem = stamp.tool_files(HERE)
        self.assertIsNone(problem,
                         "the closure cannot be trusted: %s" % problem)
        names = [os.path.relpath(path, HERE) for path in files]
        for expected in ("scripts/md_corpus2html.py",
                         "scripts/render_machine_reader.py",
                         "book2corpus/stamp.py",
                         "book2corpus/templates/reader.head.html"):
            self.assertIn(expected, names)

    def test_code_no_reader_depends_on_is_not_covered(self):
        """The term tokeniser is not a reader dependency."""
        names = [os.path.relpath(path, HERE)
                 for path in stamp.tool_files(HERE)[0]]
        for outside in ("book2corpus/terms.py", "book2corpus/judge.py",
                        "book2corpus/admission.py"):
            self.assertNotIn(outside, names)

    def test_a_covered_file_changes_the_hash_and_an_outer_one_does_not(self):
        with tempfile.TemporaryDirectory() as tmp:
            tool_copy(tmp)
            before = stamp.tool_hash(tmp)
            self.assertTrue(before)
            with open(os.path.join(tmp, "book2corpus", "notes.py"), "a",
                      encoding="utf-8") as fh:
                fh.write(NEWLINE)
            after = stamp.tool_hash(tmp)
            self.assertNotEqual(before, after)
            with open(os.path.join(tmp, "book2corpus", "terms.py"), "w",
                      encoding="utf-8") as fh:
                fh.write("x = 1" + NEWLINE)
            self.assertEqual(after, stamp.tool_hash(tmp))

    def test_a_dynamic_import_falls_back_to_the_whole_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            tool_copy(tmp)
            with open(os.path.join(tmp, "scripts", "md_corpus2html.py"), "a",
                      encoding="utf-8") as fh:
                fh.write("import importlib" + NEWLINE)
            files, problem = stamp.tool_files(tmp)
            self.assertIsNone(files)
            self.assertIn("dynamic import", problem)
            self.assertTrue(stamp.tool_hash(tmp))

    def test_the_stamp_carries_the_files_and_is_read_back(self):
        html = "<html><head></head><body>x</body></html>"
        tagged = stamp.stamp_html(html, "abc", "def", ["a.py", "b.py"])
        found = stamp.read_stamp(tagged)
        self.assertIsNotNone(found)
        self.assertEqual(found["index"], "abc")
        self.assertEqual(found["tool"], "def")
        self.assertEqual(found["files"], ["a.py", "b.py"])

    def test_every_module_the_builders_load_is_in_the_closure(self):
        """The walk must not miss a module the builder really loads."""
        child = os.path.join(tempfile.gettempdir(), "stamp_closure_child.py")
        code = NEWLINE.join([
            "import runpy, sys",
            "sys.path.insert(0, %r)" % HERE,
            "for name in (%r, %r):" % (os.path.join(HERE, "scripts", "md_corpus2html.py"),
                                       os.path.join(HERE, "scripts", "render_machine_reader.py")),
            "    try:",
            "        runpy.run_path(name, run_name='not_main')",
            "    except SystemExit:",
            "        pass",
            "print(chr(10).join(sorted(m for m in sys.modules",
            "                    if m.startswith('book2corpus'))))",
        ])
        with open(child, "w", encoding="utf-8") as fh:
            fh.write(code)
        out = subprocess.run([sys.executable, child], capture_output=True,
                             text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        loaded = [line.strip() for line in out.stdout.splitlines()
                  if line.strip()]
        covered = set()
        for path in stamp.tool_files(HERE)[0]:
            rel = os.path.relpath(path, HERE)
            if not rel.startswith("book2corpus/"):
                continue
            if rel.endswith("/__init__.py"):
                covered.add(rel[:-len("/__init__.py")].replace("/", "."))
            elif rel.endswith(".py"):
                covered.add(rel[:-3].replace("/", "."))
        self.assertTrue(loaded)
        for module in loaded:
            self.assertIn(module, covered,
                          "%s is loaded but not covered" % module)


if __name__ == "__main__":
    unittest.main()