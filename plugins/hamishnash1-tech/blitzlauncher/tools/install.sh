#!/usr/bin/env bash
# Install Blitzlauncher into a MiniMax Code Desktop data directory.
#
#   ./tools/install.sh                 # install into ~/.minimax/plugins/blitzlauncher
#   ./tools/install.sh --data-dir DIR  # install into another data directory
#   ./tools/install.sh --no-cli        # skip the ~/.local/bin launcher
#
# The plugin is a plain directory: MiniMax Code Desktop scans
# <data-dir>/plugins/<name>/ and loads .minimax-plugin/plugin.json from it.
# There is no build step and no dependency to install - the package is
# dependency-free Node.

set -euo pipefail

PACKAGE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_NAME="blitzlauncher"
DATA_DIR="${MINIMAX_DATA_DIR:-$HOME/.minimax}"
INSTALL_CLI=1

while [ $# -gt 0 ]; do
  case "$1" in
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --no-cli)   INSTALL_CLI=0; shift ;;
    -h|--help)  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

TARGET="$DATA_DIR/plugins/$PLUGIN_NAME"

echo "Installing $PLUGIN_NAME"
echo "  from: $PACKAGE_DIR"
echo "  to:   $TARGET"

if [ -e "$TARGET" ] && [ ! -d "$TARGET" ]; then
  echo "error: $TARGET exists and is not a directory" >&2
  exit 1
fi

mkdir -p "$DATA_DIR/plugins"

# Copy the package, skipping anything the Desktop runtime rejects.
# A symlinked package directory is refused by the runtime, so this is a
# real copy rather than a link.
STAGE="$TARGET.tmp.$$"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE"
( cd "$PACKAGE_DIR" && tar --exclude='.git' --exclude='node_modules' --exclude='.DS_Store' -cf - . ) \
  | ( cd "$STAGE" && tar -xf - )
rm -rf "$STAGE/.git" "$STAGE/node_modules"

if [ -d "$TARGET" ]; then
  BACKUP="$TARGET.backup.$(date +%Y%m%d%H%M%S)"
  echo "  backing up the existing install to $BACKUP"
  mv "$TARGET" "$BACKUP"
fi
mv "$STAGE" "$TARGET"
trap - EXIT

if [ "$INSTALL_CLI" -eq 1 ]; then
  BIN_DIR="${BLITZLAUNCHER_BIN_DIR:-$HOME/.local/bin}"
  mkdir -p "$BIN_DIR"
  ln -sf "$TARGET/bin/blitzlauncher.mjs" "$BIN_DIR/blitzlauncher"
  echo "  linked $BIN_DIR/blitzlauncher"
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) echo "  note: $BIN_DIR is not on your PATH - add it to your shell profile" ;;
  esac
fi

echo
echo "Done. Restart MiniMax Code Desktop to load the plugin."
echo "Then try: \"Ship this app - what does it still need?\""
