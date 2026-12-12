---
name: document-library
description: Build a document library - a folder of documents indexed into terms, shared names, concepts and a browsable database - with an inventory whose identities must hold, gates that stop the build, and a README that says what the library does not know. Use when asked to index a set of documents, make a library out of a folder of notes, PDFs or scans, judge which documents share a sense, or check the inventory of an existing library.
---

# Document library

A document library is a folder of documents, indexed: every term the documents
share, the documents each term is in, the cross-document links - which documents
mean the same thing by one term - and an inventory that says what the library
holds, what it refuses and what it cannot say.

This skill is the procedure. The machine that carries it out is in `pipeline/`:
the same pipeline that builds the corpus of forty-two textbooks, with the
corpus's own values taken out.

## The layout of a library

```text
<library>/
  <document>/               one folder per document
    chapters/*.md           a document read from text or notes
    paragraphs.jsonl        a document read from a scan
  index/                    the machine index, generated
  settings/pipeline.json    the settings of this library
  build.sh                  the one command that builds it
  README.md                 the inventory, and what the library cannot say
```

The two input forms and the schema of `paragraphs.jsonl` are in
`references/document-contract.md`.

## The procedure

### 1. Scaffold

```bash
python3 <plugin>/pipeline/tools/scaffold_library.py --root <library> --name <name>
```

It writes the settings from the template, the build script, the README, and it
runs the first build - the stages that ask no model. It prints what is left.

### 2. The terms

The model proposes the names of a document and the code proves them: a name is
admitted only if it occurs verbatim in the text it was proposed from.

```bash
python3 <plugin>/pipeline/scripts/make_terms.py --corpus-root <library>
```

This stage asks a model and it spends money. It reads the cap from the
settings and it stops when the cap is reached.

### 3. The links

The judge asks a model which documents use a shared name in the same sense.

```bash
python3 <plugin>/pipeline/scripts/judge_forms.py --corpus-root <library> --with-links
```

This stage asks a model and it spends money. The rule it applies is the prompt
in `pipeline/scripts/judge_forms.py`, and the library registers the hash of that
prompt in its settings; run `pipeline/tools/register_prompt.py` after changing it.

### 4. The build

```bash
bash <library>/build.sh
```

One command: the index, the links, the assemble, the page, the search index, the
readers, the database, the inventory, and every gate. It stops on any drift.

The first build stops at the inventory gate, because the README does not yet
say what the inventory says. Write the section from the inventory it produced:

```bash
python3 <plugin>/pipeline/tools/write_readme.py --corpus-root <library>
```

and build again. The build never writes the README: the gate is there to catch a
README that says something the inventory does not.

### 5. The read

The links are provisional until somebody who has not seen the judge reads them
again and disagrees in a measured number of cases. `build_read_packets.py`
writes the packets and `score_reread.py` scores them. A library that has not
been read says so; it does not say the links are right.

## The rules that do not move

- **A money cap is mandatory, and there is no unlimited default.** The cap is in
  the settings (`money.cap_usd` and the stage caps under `index`). A library
  that has not set one is stopped before the first call. Say what the run costs
  before it starts and what it cost after it ends.
- **The judge reads its key from the key store of the machine**,
  `~/claude-keys/<provider>.header`. The plugin carries no key, and a library
  must never carry one.
- **The identities are counted against the sources, not against the manifest.** A
  check built on the manifest cannot see a row the manifest has lost. See
  `references/identities-and-claims.md`.
- **A stage that has not run yet is not a failure.** The inventory says which
  parts of the library are not there yet, and the README has to say so too.
- **The corpus's own values stay with the corpus**: its term codes, its rule,
  its windows, its measured accuracy, its calibration and its gold set. A new
  library either measures its own rule or claims no accuracy at all.

## Is this machine ready?

Before a build, ask the doctor. It checks the Python, the vendored core against its own
hash manifest, the key store and the key of the provider the settings name, the
settings of the library, and the stages that have run:

```bash
python3 <plugin>/pipeline/tools/doctor.py --corpus-root <library>
```

It changes nothing and it says what is missing.

## Reading a library that is built

The plugin carries a read-only query surface, so that a library can be asked what it holds
without a build:

| tool | what it answers |
|---|---|
| `library_inventory` | the totals, every identity with its state, and the stages that have not run |
| `library_gates` | the verdict of a gate that only reads: inventory, answers, readers or traces |
| `library_search` | the terms and the concepts that match a query |
| `library_concepts` | the concepts of a name |
| `library_documents` | the documents of the library and what each one holds |

It never writes.

## What the library may not say

The README of a library says what it holds and what it cannot say. It claims no
accuracy, no ground truth and no validation, unless a read has measured the
agreement and the measurement is in the library. It does not say that the
concept count is a bound on the shared senses: that is a different claim, and
nothing in the pipeline measures it.

## What it needs

| what | why | how to check |
|---|---|---|
| Python 3.10 or later | the pipeline is the standard library and nothing else | `python3 --version` |
| the key store of the machine | the stages that ask a model read their key from `~/claude-keys/<provider>.header` | `ls ~/claude-keys` |
| a key in that store | the judge and the terms stage ask a model | `ls ~/claude-keys/<provider>.header` |
| a folder of documents | the library itself | the contract below |
| nothing else | the pipeline installs nothing and asks no package manager | |

The key never comes from the settings and never enters the library. On a machine
that has no key store yet, one is made with the owner's own script:
`~/claude-keys/set-key.sh <provider>`.

What is not needed: no database server (the library is a file and the database is
SQLite), no network except for the stages that ask a model, and no package
manager: `pip install` is never part of a build.

The terms, the links and the read are three different stages, and the library says
which of them have run.

## The example

`examples/coffee-library` is three short notes about coffee: three documents that
share seven names. It ships with its terms, so it builds with no model and no
key:

```bash
bash <plugin>/examples/build-example.sh
```

It is the proof that the pipeline builds a library that is not books.