# Pawstack for MiniMax Code

Pawstack is a set of on-demand engineering playbooks for a coding agent that works for one owner, plus native hooks for MiniMax Code. It targets the failure modes that recur in agent-assisted work: claims that were never verified, "done" that was only checked against a stand-in, changes to what you see or hear that were never compared, remarks treated as approvals, briefs that drift, and secrets or destructive commands reaching chat, repositories or the shell.

Each skill loads when the task matches it and tells the agent what to check, what to record and when to stop. Skills are instructions, not proof that a check ran.

## Try it

Before a change lands, send:

> Use Pawstack review to verify this change with evidence.

Expect findings tied to evidence, untested paths called out, and nothing reported as verified unless it was actually run.

| When you need to… | Ask for | What to look for |
| --- | --- | --- |
| Reproduce a regression | `diagnose` | A failing case before a proposed fix |
| Resume a repository | `pickup` | Branch, revision and outstanding work read from the repository |
| Stop for the day | `hand-off` | A checkpoint someone else can pick up |
| Check a build | `verify-app` | The user path tested, including any stand-ins |

Browse [all 64 skills](skills/) for workflows covering Git, databases, UI, games, audio and more.

This package ships 64 of the 65 skills in the upstream MCode bundle. `harness-audit` is left out because MiniMax Code caps a plugin at 64 skill directories; it stays available in the [upstream repository](https://github.com/nattiini45/pawstack).

## Choose one installation

- **Direct GitHub install:** use the community package at `plugins/nattiini45/pawstack`. Its portable root `plugin.json` takes precedence. You get the skills, not automatic hooks, native icons, category or example prompts. Treat hook-dependent safeguards as manual instructions.
- **Native Desktop:** review [the commands](hooks/hooks.json) first. Copy the contents of this package, including hidden directories **except the root `plugin.json`**, into a fresh `~/.minimax/plugins/pawstack/`. Keep [the native manifest](.minimax-plugin/plugin.json). Back up an existing install first. Check Pawstack under Plugins and start a fresh chat. Disable the plugin there to stop the hooks.

The native version loads working rules at session start, checks prompts and tool calls, records continuity information before compaction and checks for unfinished work at stop. It can block a tool call. Hooks can fail open; they are not a security boundary. These rules apply across projects, not just the checkout used for testing.

## Requirements and privacy

MiniMax Code on Windows, macOS or Linux. Repository workflows need Git. Native hooks require Python 3.10+ on PATH as `python` (standard library only). No separate account, API key or paid service is required for basic use.

Some skills need more than that base install, and each one states its own requirements before you run it:

- `ui-gate` drives a headless browser through Playwright.
- `game-sfx` sources sound effects from a pinned Lumina SFX commit.
- `store-console-ops` needs Steam or App Store Connect access.
- `security-review` can consult pinned Cloudflare audit guidance.
- `music-model-colab-run` needs a Colab GPU, which may cost money.
- `blender-baku`, `bird-rig` and other 3D skills need Blender, and some need a device or a GitHub login via `gh`.
- `mcp-dependency-review` only reads MCP configuration and never starts a server.

Hooks process local session identifiers, prompts, tool inputs and results, workspace paths and Git metadata. Context can enter the model conversation. Local state includes session checkpoints; review it before sharing. There is no Pawstack cloud account. Requested workflows may contact configured Git remotes, github.com, model or asset providers, or your project's services and send relevant code, prompts or assets. Review commands and destinations before granting access.

## Source and credits

Packaged by @nattiini45 (and contributors) from [Pawstack 565cedb](https://github.com/nattiini45/pawstack/tree/565cedb9fb8d95dfb8b5ea457ccc84d51fef583b), MCode target, all packs. [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md), with per-source files in [third_party/](third_party/). Community software, not an official MiniMax endorsement.
