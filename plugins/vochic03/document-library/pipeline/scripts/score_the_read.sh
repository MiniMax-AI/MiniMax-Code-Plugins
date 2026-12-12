#!/bin/bash
# the read, scored: the two readers against each other, and each against the judge
set -u
CORPUS="${1:-/Users/vasilijemicic/Documents/GitHub/textbooks}"
READ="${2:-/Users/vasilijemicic/.minimax/sessions/mvs_20afcbb9507247ef9f8b758aa7dfd2a7/workspace/read-2026-11-30}"
cd "$(dirname "$0")/.."
CONVERGE="$CORPUS/index/manifest/link-read-2026-12-01.json"
python3 scripts/link_read.py pair --out "$READ" --a argon --b carbon
python3 scripts/score_read.py --corpus-root "$CORPUS" --read-dir "$READ/pair" --out "$CONVERGE"
python3 scripts/score_reread.py --corpus-root "$CORPUS" --read-dir "$READ/argon/final" --registration "$READ/registration.json" --converge-score "$CONVERGE" --out "$CORPUS/index/manifest/link-reread-2026-12-01-argon.json"
python3 scripts/score_reread.py --corpus-root "$CORPUS" --read-dir "$READ/carbon/final" --registration "$READ/registration.json" --converge-score "$CONVERGE" --out "$CORPUS/index/manifest/link-reread-2026-12-01-carbon.json"
echo "the read is scored"