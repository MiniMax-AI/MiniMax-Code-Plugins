# Thinking Effort

MiniMax Code does not expose a quick way to change the reasoning effort that new
conversations start with. **Thinking Effort** adds a small floating ball over the
conversation (drag it wherever you like) plus a **Thinking Effort** tab in the
side panel. Both write the chosen level to the local `config.yaml` as the
default for new sessions, and both remember the last choice.

## Try it

1. Install this package as a local MiniMax Code Desktop plugin extension (or
   preview it from the Desktop plugin folder).
2. Hover the small floating ball above the conversation: it expands to show the
   current level and five buttons (`low`, `medium`, `high`, `xhigh`, `max`).
3. Pick `high`. A toast confirms `Default thinking effort set to high` and the
   side panel's Thinking Effort tab shows the same choice.
4. Open the side panel's **Thinking Effort** tab to change the level or to hide
   and show the floating ball again. Use `/effort high` from the composer as a
   keyboard shortcut.

Example prompt / command:

```text
/effort high
```

Expected result: `defaultModelThinking.effort` in the MiniMax Code
`config.yaml` becomes `high` (a backup `config.yaml.bak-effort-band` is created
first), and new conversations that use the default model start at that level.

## How it works

- `hooks/hooks.json` registers `hooks/register.tsx`, which draws the floating
  ball (`floating` site), the `effort-panel` side-panel page, and the
  `/effort` slash command. A JSON-RPC stdio MCP server bundled with the package
  (`effort-server.mjs`, declared in `effort.mcp.json`) reads and writes the
  configuration.
- The floating ball is a compact circular chip that expands on hover into a
  320 px popover with the five levels; the `x` dismiss button hides it and the
  side panel can bring it back. The selected level is shared between both views
  through plugin state and stored in `ctx.store`.
- Effort levels are clamped to the current default model's declared
  `thinking.effortOptions`: if you pick a level the model does not declare
  (for example `max` on a model whose highest level is `high`), the plugin
  writes the highest declared level and reports it. Models without any
  `effortOptions` get the level stored as-is with a warning in the UI.

## Requirements

- MiniMax Code Desktop with Plugin Extension support for the floating ball and
  side panel (the bundled MCP server needs `node` on `PATH`; it has no npm
  dependencies).
- A MiniMax Code `config.yaml` in the active data directory (the server looks
  for `MINIMAX_CONFIG_PATH` / `MCODE_CONFIG_PATH`, then
  `MINIMAX_DATA_DIR` / `MCODE_DATA_DIR`, then `~/.minimax/config.yaml`).

## Supported platforms

Windows, macOS and Linux (MiniMax Code Desktop runs locally; the bundled server
is plain Node.js).

## Data and network

- No network requests. No telemetry.
- Reads `config.yaml`, reads and writes `defaultModelThinking.effort`, and
  writes a backup `config.yaml.bak-effort-band` beside it before each change.
- No credentials are read or stored; no paid service or account is required.

## Portability note

This package is a Desktop Plugin Extension: it ships
`.minimax-plugin/plugin.json`, `hooks/hooks.json` and the Extension module.
Its floating ball, side panel and `/effort` command run in MiniMax Code
Desktop. Installing the folder directly from GitHub as a portable Agent Plugins
package exposes only the bundled `effort` MCP server tools
(`get_status`, `set_default_effort`); the Desktop-only extension UI is ignored
by that track.
