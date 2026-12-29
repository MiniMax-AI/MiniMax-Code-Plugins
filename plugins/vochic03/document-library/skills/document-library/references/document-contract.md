# The document contract

A library is a folder of documents, and a document is a folder. There are two
forms of document, and the pipeline reads both.

## Form one: a document read from text or notes

```text
<document>/chapters/*.md
```

The chapters are read in filename order and joined. The file name carries the
order: `01 Cover.md`, `02 Chapter one.md`, `10 Chapter ten.md`. The text inside
is the text of the document, and the pipeline finds the sentences in it and
where the terms are used.

The corpus's own notes carry their page markers in the text:

```text
# Cover

Source: Kalat, Biological Psychology (Cengage, 14th ed. 2024, loose-leaf).
ISBN 9780357798126, PDF pages 1 to 1 (printed page Cover).

=== PAGE Cover (PDF page 1) ===

Biological Psychology
```

The page markers are how a passage is traced back to a page of the book, and the
`Source:` line is the bibliographic record. A library whose documents are
notes may carry neither, and the trace gate then says so instead of pretending.

## Form two: a document read from a scan

```text
<document>/paragraphs.jsonl
```

One JSON object per line, one line per paragraph of the document, in reading
order. The pipeline reads the `text` of each row and joins them with a blank
line. The fields the corpus carries are:

| field | what it is |
|---|---|
| `id` | the paragraph id, unique in the document |
| `seq` | the position of the paragraph in the document |
| `kind`, `block_kind` | what the paragraph is: body, heading, caption |
| `text` | the text of the paragraph, and the only field the pipeline needs |
| `section_path` | the headings above it |
| `chapter` | the chapter it is in |
| `page_start`, `page_end` | the printed pages |
| `quality` | the grade the reader gave it and the flags it raised |
| `flags` | front matter, and the other kinds |
| `bboxes` | where it is on the page, in leaf coordinates |

A row may carry only `text`. A library that has no scans does not need the
other fields; a library that has scans wants them, because the trace gate
uses the pages and the boxes to say where a passage came from.

## What the pipeline writes

Everything under `index/` is generated, and the build writes it again:

```text
index/terms/<document>.jsonl      the admitted terms of a document
index/occurrences/<document>.jsonl the same terms with their occurrences
index/links/forms.jsonl            the names two or more documents share
index/links/held-back.jsonl        the names held back, and why
index/links/form-judgments.jsonl   the ledger: every answer the judge gave
index/links/form-answers.jsonl     the cache: the raw answers of the model
index/concepts.jsonl               the groups of two or more documents
index/manifest/link.jsonl          one row per judged form
index/manifest/inventory.json      the inventory of the library
index/manifest/link-run.json       the record of the run that judged
index/search.sqlite3               the search index
index/corpus.db                    the library as a database
```

The readers, the page and the database are generated and are not committed by
the build that writes them.

## The terms, and where they come from

The terms are admitted, not guessed: the model proposes a name and the code
checks that it occurs verbatim in the text it was proposed from. A library that
has its own list of names may write `index/terms/<document>.jsonl` itself, with
one object per term:

```json
{"canonical": "extraction", "definition": null, "kind": "named",
 "label": "extraction", "scope": "", "term_id": "filter-2025:extraction"}
```

`term_id` is `<document>:<canonical>`, and `scope` is the book's own index
when the name came from one.