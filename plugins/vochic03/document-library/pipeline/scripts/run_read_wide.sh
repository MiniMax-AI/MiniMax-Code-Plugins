#!/bin/bash
# the wide pass: the books that came back with no sense, with more of the passage
set -u
READ="$1"
CORPUS="${2:-/Users/vasilijemicic/Documents/GitHub/textbooks}"
cd "$(dirname "$0")/.."
for reader in argon carbon; do
  python3 scripts/link_read.py wide-packets --corpus-root "$CORPUS" --packets "$READ" --verdicts "$READ/$reader/narrow"
done
python3 scripts/link_read.py run --packets "$READ" --out "$READ/argon" --model gemini-4-argon --door gemini-api --stage wide --workers 1 --timeout 2400
python3 scripts/link_read.py run --packets "$READ" --out "$READ/carbon" --model gemini-4-carbon --door gemini-api --stage wide --workers 1 --timeout 2400
for reader in argon carbon; do
  python3 scripts/link_read.py merge --out "$READ/$reader" --stage narrow
done
echo "the wide pass is done"