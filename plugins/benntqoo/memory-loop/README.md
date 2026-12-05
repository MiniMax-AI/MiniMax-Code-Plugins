# Memory Loop

Close the **memory loop**: the facts a project taught you should still be there in the next session — not as a log nobody reads, but as context the agent actually starts with.

The gap this fills: a memory file that is written but never injected is a dead file. Memory Loop closes the loop in three stages — write the facts worth keeping, distil them when it matters, inject them at every session start — and keeps all of it **inside your repository**, so it travels with `git clone` instead of dying on one machine.

Version **1.1.0** · MIT · two Skills plus one Hook. Fully local: no network, no accounts, no data leaving the machine. Ported from the author's `zcode-plugin/plugins/memory-loop` (ZCode edition, MIT, 1.1.0 semantics).

## Try it

Install and enable the plugin, then open a new conversation in your project:

> Remember for this project: the release script only works from a clean checkout, because the lockfile has to match the tag. Write that down as a project fact.

Expected result: the agent condenses it into one fact, writes it into `<repo>/.agents/memory/inbox/` with the `memory-add` Skill, and answers in one line — "Recorded as a memory candidate (pitfall), N candidate(s) waiting to be distilled."

Then distil the inbox:

> Distill the memory candidates from this project into MEMORY.md — keep the conventions we will reuse and drop the one-off narration.

Expected result: the agent reads the inbox, keeps only the facts worth keeping for the long term, rewrites `MEMORY.md` grouped by topic, clears the inbox, and reports how many candidates it kept versus dropped.

At the start of the next conversation, the project memory is already in context — no recap needed:

> What are this project's conventions?

Expected result: the answer comes from the injected `MEMORY.md` block, not from re-reading files.

## What it installs

```text
plugins/benntqoo/memory-loop/
├── plugin.json                       # portable Agent Plugins 1.0 manifest
├── .claude-plugin/plugin.json        # mcode 0.4.0+ manifest, inline Hooks
├── io.minimax.mcode/
│   ├── hooks/
│   │   ├── hooks.json                # Hook document for the 0.3.x layout
│   │   ├── scripts/                  # Hook entry scripts (Node.js)
│   │   └── lib/                      # shared Hook I/O, project resolution, fact inbox
└── skills/
    ├── memory-add/SKILL.md           # write one durable fact into the candidate inbox
    └── memory-loop/SKILL.md          # distil the inbox into MEMORY.md
```

### The three stages

| Stage | Who | What happens |
|---|---|---|
| ① Write | `memory-add` Skill (on request) | The agent condenses one durable fact and writes it into this project's `inbox/<fingerprint>.json`. The file name is a fingerprint of type plus text, so the same fact never lands twice. |
| ② Distil | `memory-loop` Skill (on request) | The model reads the inbox, decides which facts deserve the long term, and rewrites `MEMORY.md`. |
| ③ Inject | `SessionStart` hook (automatic) | `MEMORY.md` is injected into the conversation, together with the plugin root the Skills need to reach the CLI and a one-line hint on how to record a new fact. |

**There is no Stop hook and no automatic capture.** Version 1.0.0 ended every turn by slicing the first 400 characters of the reply into a candidate file; across three repositories, 511 captured candidates yielded 3 usable facts, because nine out of ten were truncated status reports. Since 1.1.0 nothing is captured automatically — a candidate is written by the agent that understood it, through the `memory-add` Skill.

### What changed in 1.1.0

- **No automatic capture.** The `Stop` hook is gone; candidates are written by the agent itself with the `memory-add` Skill, which now ships as a second Skill.
- **The inbox replaced `candidates.jsonl`.** One fact per file (`inbox/<fingerprint>.json`), written to a temporary file and renamed, so several machines can share a private repository without merge conflicts.
- **The CLI changed shape**: `status` / `add` / `pending` / `clear-inbox`, and since 1.1.0 a positional path argument is **ignored** — use `--cwd <project-root>` instead.

### Where things live

```text
<repo>/.agents/memory/
├── MEMORY.md          ② the distilled long-term memory (this is what gets injected)
└── inbox/             ① the fact candidates, one file per fact
    └── <fingerprint>.json    {id, ts, type, fact, evidence?, files?}
```

The directory sits inside the repository, so the whole memory travels with `git clone` and is reviewable in a diff. A repository may relocate it through `memory.dir` in `.agents/guardrails.json`; the Hook and the Skills both resolve it the same way, and the resolved path is published in the session-start injection.

**What to commit:**

| File | Private repo | Public repo |
|---|---|---|
| `MEMORY.md` | commit | commit — it is the project memory you want to publish |
| `inbox/` | commit it: un-distilled facts survive a device switch, and one file per fact never conflicts on merge | **do not commit** — add `.agents/memory/inbox/` to `.gitignore` |

## The CLI behind the Skills

Both Skills call the same CLI, and the path comes from the session-start injection — it is never hard-coded:

```bash
ML="<plugin-root>/io.minimax.mcode/hooks/lib/project.mjs"
node "$ML" status                                   # {root, memoryDir, pending, memory}
node "$ML" add --type pitfall --evidence "abc1234" --fact "the fact text"
node "$ML" pending                                  # one candidate per line
node "$ML" clear-inbox                              # empty the inbox after distilling
```

Any subcommand accepts `--cwd <project-root>` to name the project explicitly; the default is the current working directory.

Fact types: `convention` (a project convention) · `pitfall` (a pitfall, with its root cause) · `fact` (an external system or environment fact) · `preference` (a user preference) · `pointer` (where the source of truth lives).
Length limits: fact ≤ 600 characters, evidence ≤ 300 characters, file path ≤ 200 characters.

## Requirements

- Node.js **22 or newer**, available as `node` on the host's `PATH`. The Hook is a plain `.mjs` script; nothing is bundled or installed.
- A MiniMax Code host that loads local Hooks. Hook configuration is snapshotted at session start — **start a new conversation after installing**.
- Windows, macOS, and Linux are all supported; the scripts only use Node built-ins.
- No account, no paid service, no network access, no credentials of any kind.

## Data and network

- **No network access.** The plugin never opens a socket.
- **No credentials, no accounts, no paid services.**
- **No telemetry is sent anywhere.** The Hook appends one line to `${PLUGIN_DATA}/telemetry.jsonl` (512 KB / 2000 lines, auto-rotated) so a silent failure is still diagnosable on your own machine. Set `PLUGIN_TELEMETRY=off` to disable it.
- **Files it reads or writes:**
  - reads the working directory of the current session;
  - writes only `<repo>/.agents/memory/` (the inbox and `MEMORY.md`) and `${PLUGIN_DATA}`;
  - never writes to `AGENTS.md`, source code, or anything outside the project.

## Compatibility notes

- The package ships **both** Hook layouts: `io.minimax.mcode/hooks/hooks.json` for the 0.3.x runtime, and inline `hooks` in `.claude-plugin/plugin.json` for mcode 0.4.0+. Runtime 0.4.0+ reads only the inline manifest, so the 0.3.x document alone would leave you with no Hook at all.
- Installing the package straight from GitHub exposes the **Skills** (`memory-add`, `memory-loop`); the Hooks travel with the package in both layouts described above, and the whole workflow still works on a host that loads neither, because the Skills are the primary channel.
- The plugin root reaches the Skills through the session-start injection, so no absolute path is hard-coded anywhere in the package. The same copy works in any install location and on any machine.

## Licensing

MIT, see [LICENSE](LICENSE). The Hook scripts are derived from the author's earlier `zcode-plugin` project (also MIT, Copyright (c) 2026 Jrtou).
