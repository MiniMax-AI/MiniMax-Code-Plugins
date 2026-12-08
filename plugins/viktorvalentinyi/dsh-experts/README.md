# DSH Experts

DeepSeek Harness ships a large local roster of expert personas, but reaching them from a coding
agent normally means knowing the roster exists and hand-writing the lookup. This Plugin gives
MiniMax Code a Skill that browses that roster, resolves an expert persona, and delegates the
assignment to a subagent that adopts the persona.

## Try it

```text
Use dsh-experts to list the available expert divisions.
```

Expected result: the agent runs the bundled roster reader and reports the divisions with their
expert counts, for example Engineering, Design, Finance, Legal, Security, and Research.

```text
Ask a DSH security expert to review this authentication flow.
```

Expected result: the agent resolves the best matching security expert, reads its persona, starts one
subagent with that persona and the assignment, then reports the findings with the source of each
one. Asking for several experts starts one subagent per expert in parallel.

## Requirements

- **Node.js 18 or newer** on `PATH`. The Skill runs `skills/dsh-experts/scripts/experts.mjs`.
- **A local DeepSeek Harness install.** The script reads the `dsh-expert` roster module from that
  install and the expert data in the user's home directory. Without it the script reports that it
  cannot find its roster reader and the agent says so instead of inventing a persona.
- **No account, no paid service, no credential.** Nothing is authenticated or billed by this Plugin.

Supported platforms: Windows, macOS, and Linux, wherever DeepSeek Harness is installed. The script
uses `os.homedir()` and `path.join`, so it carries no platform-specific path.

## Data and network

- **No network access.** The Skill only reads local files and runs a local Node script.
- **Data read:** the expert roster installed by DeepSeek Harness and the expert data in the user's
  home directory. Reading is limited to what the roster reader exposes.
- **Data sent:** the resolved persona text and the assignment go into the current conversation and
  to the subagent, like any other prompt in the session. Nothing is uploaded by this Plugin.
- **No telemetry, no installers, no native binaries, no symlinks, no credentials.**

## Compatibility

MiniMax Code loads a valid root `plugin.json` instead of `.minimax-plugin/plugin.json`. People who
install this package directly from GitHub therefore get **the Skill only**. The subagent
(`dsh-experts:expert`), the icons, the display name, the category, and the example queries are
declared in `.minimax-plugin/plugin.json` and apply only when the package is installed through the
MiniMax manifest, which requires a MiniMax Code version with Plugin subagent support. The Skill
falls back to whatever spawn tool the host provides when that subagent is not available.

## Attribution

`icon.png` and `icon-dark.png` are the Productivity category icons bundled with the MiniMax Code
Plugin creator. The roster reader is a small Node script that reads an existing local DeepSeek
Harness install; it bundles no DeepSeek Harness code.
