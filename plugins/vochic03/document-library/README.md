# Document Library

Builds a document library: a folder of documents indexed into the terms they share, the
concepts those terms make, the cross-document links, and a browsable database - with an
inventory whose identities must hold, gates that stop the build, and a README that says what
the library does not know.

The problem: a pile of documents is not an index. Indexing one by hand loses rows, and the
loss is silent - the index still builds, it is just smaller than it should be, and every
number taken from it is quietly wrong. This plugin indexes a folder of documents with checks
that fail the build when a row is lost, and it is honest about what it does not know.

## Try it

```text
Build a document library from this folder of notes and tell me what it holds.
```

The expected result: the agent finds the folder, scaffolds the library, runs the stages that
ask no model, and reports the inventory: the documents, the book entries, the distinct names,
the forms, the concepts, the identities and their states, the gates, the cost, and the things
the library may not say.

```text
==> [1/9] the index
books: 4 | canonical forms: 11 | shared forms: 7 | held back: 0
==> [8/9] the inventory
the books: 4 | the book entries: 21 | the forms: 7 | the concepts: 0
  the term entries and the occurrence entries are the same set   holds
  the books grouped and the books unplaced are the books of every form   not built yet
  every form of the corpus has exactly one row in the manifest   not built yet
the README and the inventory agree: books 4, book entries 21, distinct names 11
==> done: the corpus is rebuilt and every gate passed
```

A stage that has not run says so, and the build does not fail for it: a library that has only
been indexed is not a broken library.

## What is in the package

| what | where |
|---|---|
| the procedure | `skills/document-library/SKILL.md`, with the document contract, the settings and the identities under `skills/document-library/references/` |
| the pipeline | `pipeline/` - the indexing, the judging, the concepts, the readers, the database, the inventory and the gates |
| the scaffold | `pipeline/tools/scaffold_library.py` - it makes a library, its settings and its build script |
| the example | `examples/coffee-library` - three short notes and one scanned-style document, and `examples/build-example.sh`, which builds it with no model and no key |
| the provenance | `PROVENANCE.md` and `pipeline/file-manifest.json` - the upstream commit and the hash of every vendored file |
| the doctor | `pipeline/tools/doctor.py` - one command that checks the Python, the vendored core, the settings and the caps, and says what is missing |
| the query surface | `server.py` - read-only tools that answer what a built library holds: `library_inventory`, `library_gates`, `library_search`, `library_concepts`, `library_documents` |

The pipeline is vendored from the tool repository `vochic03/book2corpus`, which is its upstream.
See `PROVENANCE.md` for packaging changes. `pipeline/tools/verify_vendored.py` checks
the packaged files against the recorded hashes.

## Requirements

Run the offline example from this plugin directory on macOS or Linux with
Bash, Git and Python 3.10 or later (including SQLite with full-text search).
On Windows, use a Linux environment such as WSL. The example uses no account,
API key or model. It prints the new library location. If you supply a
destination, use a new directory under an existing parent.

```bash
python3 pipeline/tools/verify_vendored.py
bash examples/build-example.sh
(cd pipeline && python3 -m unittest discover -s tests -t .)
```

The example contains three notes and a scan-style document. Expect four
documents, 21 entries, 11 distinct names and seven shared names. For the
text-quality tests, install an English word list (e.g. `wamerican` on
Debian) or set `BOOK2CORPUS_DICT` to a local dictionary. Eight checks use
additional reference corpora and calibration data and skip in a clean checkout.

Optional tools depend on the input. PDF extraction uses PyMuPDF, image
processing can use Pillow, and scan reprocessing uses Tesseract. Advanced
term extraction and scoring scripts can require spaCy, NumPy, scikit-learn
or JATE. The plugin does not install these tools.

## Data and network

- The offline build reads the selected folder and writes indexes, readers,
  settings and a database in the library. The local MCP server reads those
  outputs and can run the verification scripts.
- Model-assisted stages are optional and can incur charges. Check the
  configured model, rates and spending limits before enabling them.
  The term and link commands use the selected library's settings and refuse
  missing, invalid or zero budgets. Spending estimates rely on the configured
  rates and are not a provider-side billing limit.
  They can send prompts, selected document passages and, for image audits,
  figures to the chosen provider. The direct endpoints are
  `api.anthropic.com`, `generativelanguage.googleapis.com` and `openrouter.ai`.
  Supply only the relevant provider account and key via
  `~/claude-keys/<provider>.header` (`anthropic`, `gemini` or `openrouter`).
- The optional Antigravity route requires a separately installed, signed-in
  `agy` CLI. The standalone link reader's Gemini route expects a separate
  `gemini_ask.py` helper. Those tools handle their own connections and
  permissions. Neither is required by the offline example.
- Publishing is separate. Running the shipping script can send library
  files to the configured Git remote using your Git credentials. The example
  and standard library build do not publish anything.

## Compatibility

This is a portable Skill and MCP package. MiniMax Code Desktop gives the
root `plugin.json` priority. The additional `.minimax-plugin/plugin.json`
contains optional metadata for clients that read it, including a subagent,
icons and example queries. The portable package does not depend on these
fields or declare an Extension module.

## Licence

Apache-2.0. The vendored pipeline is the owner's own code, from the repository named above.
