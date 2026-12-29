#!/bin/bash
#
# examples/build-example.sh [workdir]
#
# The example contains three coffee notes and a scan-style document.
# Its terms are bundled so it builds without a model or API key.
#
# The work directory is a copy: the package itself stays clean.
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
PLUGIN="$(cd "$HERE/.." && pwd)"
if [ "$#" -gt 0 ]; then
  WORK="$1"
  # Never replace an existing directory, even if it is a previous example.
  mkdir -- "$WORK" || { echo "Choose a new directory for the example." >&2; exit 1; }
else
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/document-library-example.XXXXXX")"
fi
cp -R "$HERE/coffee-library/." "$WORK/"
echo "== the library is scaffolded and built"
python3 "$PLUGIN/pipeline/tools/scaffold_library.py" --root "$WORK" --name coffee-library

echo "== the gates on their own"
export B2C_SETTINGS="$WORK/settings/pipeline.json"
python3 "$PLUGIN/pipeline/scripts/check_inventory.py" --corpus-root "$WORK"
python3 "$PLUGIN/pipeline/scripts/check_answers_reproduced.py" --corpus-root "$WORK"

echo "== the identities of the example"
python3 - "$WORK" <<'EOF'
import json, os, sys
root = sys.argv[1]
inventory = json.load(open(os.path.join(root, 'index', 'manifest', 'inventory.json'), encoding='utf-8'))
for item in inventory['identities']:
    state = item.get('state')
    if state == 'not_built':
        shown = 'not built yet'
    elif state == 'holds':
        shown = 'holds'
    else:
        shown = 'GAP %s vs %s' % (item.get('left'), item.get('right'))
    print('  %-58s %s' % (item['name'][:58], shown))
EOF