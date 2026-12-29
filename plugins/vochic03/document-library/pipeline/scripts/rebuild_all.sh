#!/bin/bash
#
# scripts/rebuild_all.sh - one command that rebuilds the whole corpus and fails
# on any drift.
#
# The stages, in the order the corpus is built:
#
#   1. the index      - the terms of every book, and the evidence for each
#   2. the links      - the judge, which spends money and only runs with
#                       --with-links; without it the stage is left alone
#   3. the assemble   - the slices, the concepts and the review queue
#   4. the page       - the corpus index
#   5. the search     - the full-text index over the terms and the concepts
#   6. the readers    - the offline HTML of every book, and the three machine
#                       corpora
#   7. the database   - the corpus as a database, with the evidence indexed
#   8. the inventory  - what the corpus holds, and the identities that must
#                       add up
#   9. the gates      - the answers read again, the readers, the minimality,
#                       the traces and the inventory; any of them failing
#                       stops the run
#
#   bash scripts/rebuild_all.sh --corpus-root <corpus> [--with-links]
#
# The corpus is the source of truth and the database is derived from it, so a
# rebuild that changes the corpus without the sources changing is drift, and
# the minimality gate says so.
set -eu

CORPUS=""
WITH_LINKS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --corpus-root) CORPUS="$2"; shift 2 ;;
    --with-links) WITH_LINKS=1; shift ;;
    *) echo "unknown argument: $1"; exit 2 ;;
  esac
done
if [ -z "$CORPUS" ]; then
  echo "the corpus root is needed"
  exit 2
fi
CORPUS="$(cd "$CORPUS" && pwd)"
TOOL="$(cd "$(dirname "$0")/.." && pwd)"
PY="${B2C_PYTHON:-python3}"
cd "$TOOL"

# the settings of this library: a build that reads the template of the tool
# has no library to build, and it says so before it starts
"$PY" scripts/check_settings.py --corpus-root "$CORPUS"
LIB="${B2C_LIBRARY:-}"
if [ -z "$LIB" ]; then
  LIB="$("$PY" -c 'from book2corpus.pipeline import Settings; print(Settings().path_for("library"))')"
fi

echo "==> [1/9] the index"
"$PY" scripts/make_index.py --corpus-root "$CORPUS"

if [ "$WITH_LINKS" = "1" ]; then
  echo "==> [2/9] the links: this spends money"
  "$PY" scripts/judge_forms.py --corpus-root "$CORPUS"
else
  echo "==> [2/9] the links: left alone, and --with-links would judge them"
fi

echo "==> [3/9] the assemble"
"$PY" scripts/assemble_index.py --corpus-root "$CORPUS"

echo "==> [4/9] the page"
"$PY" scripts/make_corpus_index.py --corpus-root "$CORPUS"

echo "==> [5/9] the search index"
"$PY" scripts/make_search_index.py --corpus-root "$CORPUS"

echo "==> [6/9] the readers"
"$PY" scripts/md_corpus2html.py --corpus-root "$CORPUS" --library "$LIB" --jobs 4
# the machine corpora: the books that carry their own paragraphs are read
# by their own reader, and the list is the books that have one, and not a
# list of the names one corpus happened to have
for book in $("$PY" - "$CORPUS" <<EOF
import os, sys
root = sys.argv[1]
for name in sorted(os.listdir(root)):
    path = os.path.join(root, name)
    if os.path.isdir(path) and os.path.exists(os.path.join(path, "paragraphs.jsonl")):
        print(name)
EOF
); do
  args=()
  while IFS= read -r line; do
    args+=("$line")
  done < <("$PY" - "$CORPUS/$book/manifest.json" <<EOF
import json, sys
data = json.load(open(sys.argv[1], encoding="utf-8"))
b = data.get("book") or {}
authors = b.get("authors") or [""]
print("--title"); print(b.get("title", ""))
print("--author"); print(authors[0])
print("--year"); print(b.get("year", ""))
print("--edition"); print(b.get("edition", ""))
print("--isbn"); print(b.get("isbn", ""))
EOF
)
  "$PY" scripts/render_machine_reader.py --corpus "$CORPUS/$book" "${args[@]}" --source-type scan
done

echo "==> [7/9] the database"
"$PY" scripts/build_database.py --corpus-root "$CORPUS"

echo "==> [8/9] the inventory"
FIRST_BUILD=0
if [ ! -e "$CORPUS/index/manifest/inventory.json" ]; then
  FIRST_BUILD=1
fi
"$PY" scripts/build_inventory.py --corpus-root "$CORPUS"
if [ "$FIRST_BUILD" -eq 1 ]; then
  "$PY" tools/write_readme.py --corpus-root "$CORPUS" --if-empty
fi

echo "==> [9/9] the gates"
"$PY" scripts/check_answers_reproduced.py --corpus-root "$CORPUS"
"$PY" scripts/check_readers.py --corpus-root "$CORPUS"
"$PY" scripts/check_minimal.py --corpus-root "$CORPUS" --ref HEAD
"$PY" scripts/check_source_traces.py "$CORPUS"
"$PY" scripts/check_inventory.py --corpus-root "$CORPUS"

echo "==> done: the corpus is rebuilt and every gate passed"
