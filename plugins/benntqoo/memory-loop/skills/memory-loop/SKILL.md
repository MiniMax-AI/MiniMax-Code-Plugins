---
name: memory-loop
description: Distill the fact candidates waiting in this project's memory inbox into the project's long-term MEMORY.md. Use when the user says "distill the memory", "turn the candidates into memory", "this is worth remembering", or when a session starts with a [memory-loop] notice that the inbox holds candidates. The landing spot is the current project's .agents/memory/ directory.
---

# Memory Loop

Turn the fact candidates in the memory inbox into the project's long-term memory, `MEMORY.md`.

## Why this step exists

The inbox holds **single facts the agent wrote down at the end of a turn** — they may repeat, may be
outdated, or may not be worth keeping at all.
**Which ones to keep, how to merge them, and which have been superseded are semantic judgements** —
a script cannot make them, so you (the model) make them.

Nothing is collected automatically. The `Stop` hook of the 1.0.0 layout is gone; a candidate exists
only because the agent that understood it wrote it with the `memory-add` Skill.

## Where the paths come from (important: never guess them)

Both the memory directory and the plugin root are published in the **`[memory-loop]` block injected at
session start**:

```
[memory-loop] Project long-term memory (<memoryDir>/MEMORY.md): ...
[memory-loop] Plugin root (the Skills call the CLI from here): <plugin root>
[memory-loop] If this turn produced a fact worth keeping for the long term (a reusable convention /
a non-obvious pitfall and its root cause / an external system or environment fact / a user
preference), write it into the candidate inbox at the end of the turn with the memory-add Skill;
progress, numbers and one-off process are not recorded.
```

Plus one extra line **only when the inbox is not empty**:

```
[memory-loop] N fact candidate(s) waiting to be distilled (<memoryDir>/inbox).
```

**Take both absolute paths from that block** (plugin root → where the CLI lives, `memoryDir` → where
the memory lives). The block's wording follows the Hook script's own language; the two absolute
paths inside it are the part that matters. Do not assume a location and do not assemble one: a
repository may relocate the memory directory through `memory.dir` in `guardrails.json`, and the CLI
resolves it the same way.

The only source of truth for the paths is the CLI — always call it:

```bash
ML="<plugin-root>/io.minimax.mcode/hooks/lib/project.mjs"
node "$ML" status                        # → JSON: {root, memoryDir, pending, memory}
```

`memoryDir` is absolute; use its output for every read and write instead of a relative path (a
relative path misses when the Skill is triggered from a subdirectory). If the output contains an
`error` field the call failed — **stop and report it, do not fall back to a guessed path**.

Subcommands resolve the project from the **current working directory** (walking up to the nearest
`.git` / `.minimax` / `.agents` marker — the nearest one wins).
If the `memoryDir` reported by `status` is not the same directory as the one in the session-start
block, the current directory is not inside the target project: re-run with
`node "$ML" status --cwd "<project-root>"` and continue. **Do not** pass the path as a second
positional argument — positional arguments are ignored since 1.1.0 and silently land in the current
directory.

## Steps

1. **Get the current state.**

   ```bash
   node "$ML" status
   ```

   Note `memoryDir` (call it `$MEM` below). `pending` is 0 → nothing to distil; report and stop.

   And read the existing memory:

   ```bash
   cat "$MEM/MEMORY.md" 2>/dev/null || echo "(none)"
   ```

2. **Read all the candidates:**

   ```bash
   node "$ML" pending                    # one candidate (JSON) per line
   ```

3. **Judge each one:**
   - **Keep** — worth having for the long term: a reusable convention, a non-obvious pitfall (with
     its root cause), an external system or environment fact, a user preference, a pointer to where
     the source of truth lives.
   - **Drop** — already covered by `MEMORY.md`, `AGENTS.md` or the docs (when a pointer is worth
     keeping, keep only the pointer); obsolete, or superseded by a later fact; actually a progress
     note or a number; a one-off detail.
   - **Candidates contradict each other** — the one with the newer evidence wins, and the memory
     entry records the date.
   - Unsure whether a fact still holds → verify it in the repository (is the file still there, has
     the code changed), **do not rely on impression**.

4. **Write `$MEM/MEMORY.md`.** Rules:
   - **Group by topic, not by time** — chronological order helps nobody retrieve anything.
   - One short line per entry, scannable; every entry carries its date.
   - Duplicate of an existing entry → **merge** it in; obsolete entry → **delete** it.
   - Open with "one carrier per fact": rules live in `AGENTS.md`, to-dos in HANDOFF, details in the
     docs — the memory holds only what those do not.
   - Keep the whole file under ~200 lines. When it is too long, cut the emptiest entries, not the
     oldest.
   - Keep `<!-- memory-loop -->` as the first line so the file is recognisable and countable.

5. **Clear the inbox** (the batch you just read):

   ```bash
   node "$ML" clear-inbox
   ```

6. **Report**: how many candidates you read, how many you kept, how many you dropped (and the main
   reasons), and the new line count of `MEMORY.md`.

## Rules

- **Do not move the candidates into `MEMORY.md` wholesale** — that is a transcript, not a
  distillation, and it only makes the context more expensive.
- **`MEMORY.md` is injected into every session.** It only holds what the docs do not say but will
  recur; one more piece of noise is one more cost.
- **No secrets, no internal addresses, no accounts**; write paths relative to the repository.
- **Unsure about one candidate** → verify it or ask the user; do not keep it by default.
- **Only touch files under `memoryDir`.** Do not modify `AGENTS.md` and do not modify source code.
- **Trust only the output of `node "$ML" status`.** This document, the README and your own memory
  of the layout can all be stale; when the hook and the Skill read different directories the
  distillation fails **silently** (candidates are written to A, the Skill reads B, and neither side
  errors).
- If many candidates cover the same topic (the same thing explained five times) → merge them into
  one entry and say so in the report.
