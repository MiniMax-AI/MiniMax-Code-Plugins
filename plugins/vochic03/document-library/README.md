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
| the doctor | `pipeline/tools/doctor.py` - one command that checks the Python, the vendored core, the key store, the settings and the caps, and says what is missing |
| the query surface | `server.py` - read-only tools that answer what a built library holds: `library_inventory`, `library_gates`, `library_search`, `library_concepts`, `library_documents` |

The pipeline is vendored from the tool repository `vochic03/book2corpus`, which is its upstream.
A change goes there first and is copied here, and `pipeline/tools/verify_vendored.py` checks
that the copy is the copy.

## Requirements

| what | why |
|---|---|
| Python 3.10 or later | the pipeline is the standard library and nothing else |
| an Anthropic, Google or OpenRouter key in `~/claude-keys/<provider>.header` | the stages that ask a model read it from there |
| macOS, Linux or Windows with a shell | the build is one command |

The Plugin carries no key, no endpoint of its own and no installer, and it never writes a
credential into a library.

## Data and network

- The stages that ask no model never touch the network.
- The stages that ask a model send the passages that carry the term to the provider named in the
  settings: `api.anthropic.com`, `generativelanguage.googleapis.com` or
  `openrouter.ai`, and nothing else.
- The documents themselves are never uploaded anywhere else, and the library records the document,
  not the copy it was read from.
- Every stage that asks a model has a money cap in the settings, and a stage with no cap is
  refused before the first call.

## Compatibility

The package carries both manifests. MiniMax Code reads `.minimax-plugin/plugin.json`, which
also declares the subagent `agents/library-builder.md`, the query surface, the icons, the category
and the example queries. A reader that uses the portable `plugin.json` at the root of the package
gets the Skill, the pipeline and the MCP server, and not the subagent: the subagent, the icons and
the example queries are declarations of the MiniMax manifest only.

## Licence

Apache-2.0. The vendored pipeline is the owner's own code, from the repository named above.