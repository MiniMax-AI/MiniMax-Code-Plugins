---
name: memory-add
description: Write one fact worth keeping for the long term into this project's memory candidate inbox, called by the agent at the end of a turn. Use when this turn produced a reusable convention, a non-obvious pitfall with its root cause, an external system or environment fact, or a user preference that is not already written down in AGENTS.md, the docs or HANDOFF. The landing spot is the current project's .agents/memory/inbox/ directory.
---

# Memory Add

Write **one fact** into this project's memory candidate inbox. Distilling it into `MEMORY.md` is the
job of the `memory-loop` Skill; this Skill only writes.

## What is worth writing (any one of these)

- **Convention** (`convention`): how this project does a certain thing, a settled decision — it will
  be reused.
- **Pitfall** (`pitfall`): a non-obvious problem you hit and worked around. Write the **root cause**
  and the way around it, not just the symptom.
- **External system and environment fact** (`fact`): paths, ports, commands, interface behaviour,
  tool quirks — undocumented, and you will meet them again on another machine or in another session.
- **User preference** (`preference`): something the user stated explicitly that will stay valid.
- **Pointer** (`pointer`): where the source of truth for a class of facts lives (a document, a
  script, a configuration file).

## What not to write

- **Progress, status, numbers** (what got done, how many are left, how many lines) — that is
  HANDOFF's business, and in the memory it is expired the moment it is written.
- **The details of a one-off task**, the closing summary, anything `git log` already records.
- **Ways of working** — that is a Skill's business.
- **Content already written in `AGENTS.md`, the docs or HANDOFF** — do not repeat it; when a pointer
  helps, write only the pointer.
- **Secrets, internal addresses, accounts** — never. Write paths relative to the repository.

When in doubt, do not write it: the memory is read every session, and one more piece of noise is
one more cost.

## Where the paths come from (do not assemble them yourself)

The plugin root comes from the **`[memory-loop]` block injected at session start**:

```
[memory-loop] Plugin root (the Skills call the CLI from here): <plugin root>
```

The CLI's location depends on where the plugin was installed, so writing an absolute path into this
document is neither portable nor safe — it leaks a local path into the repository.
**Take the plugin root from the injected block**; do not assume it and do not assemble it.
The block's wording follows the Hook script's own language — the path inside it is the part that
matters.

If the injected block carries no plugin root (an older session, a truncated injection) → check the
current session context for the path of this Skill file (it looks like
`…/plugins/memory-loop/skills/memory-add/SKILL.md`) and go three levels up to reach the plugin
root. If neither is available → **stop and report it honestly**; do not guess a cache directory and
do not fall back to the repository source.

## Steps

1. **Condense what this turn produced into one sentence of fact** (600 characters at most): the
   conclusion first, with the root cause or the condition it applies to.
   When the user gave a narrative, you distill it; if no decent fact comes out of it, stop and say
   so instead of forcing one.
2. **Pick the type**: one of the five above.
3. **Write the evidence** (strongly recommended): the commit, file path or document location that
   backs this fact — so whoever reads it later can check it.
4. **Call the CLI** (the path is defined only by the hook module; nothing here hard-codes a
   directory):

   ```bash
   ML="<plugin-root>/io.minimax.mcode/hooks/lib/project.mjs"
   node "$ML" add --type <type> --evidence "<commit, file or document location>" --file <related file> --fact "<the fact>"
   ```

   When the text is long or contains line breaks, use standard input instead (omit `--fact` and the
   body is read from stdin):

   ```powershell
   @'
   The fact text, one line or several.
   '@ | node "$ML" add --type pitfall --evidence "abc1234"
   ```

   Repeat `--file` for several files. `add` reporting "unknown subcommand" means the installed copy
   is still the old one (< 1.1.0); update the plugin in the GUI first. When that happens **stop and
   report it**, do not switch to the repository source or to a path you assembled yourself.

   Subcommands resolve the project from the **current working directory**. If the memory directory
   in the session-start block is not the one `status` reports after the `add`, the current directory
   is not inside the target project: retry with `--cwd "<project-root>"`.
   **Do not** pass the path as a second positional argument — positional arguments are ignored since
   1.1.0.

## Reading the output

- `{"added":true,"id":"…","duplicate":false,"pending":N}` — newly written. Answer with one line:
  "Recorded as a memory candidate (type), N candidate(s) waiting to be distilled."
- `"duplicate":true` — the same fact is already in the inbox. `added:false` means nothing new came
  in and no file was touched; `added:true` means this time's evidence filled in the missing part.
  In both cases tell the user it is already there.
- An `error` field → **stop and report it honestly** (usually a wrong type or an over-long body);
  do not force it in another way.

## Commit policy

The inbox lives in `.agents/memory/inbox/` by default (the `memoryDir` reported by `status` is the
authority). A private repository may commit it, so that un-distilled facts survive a device switch.
A public repository should not commit it (see the plugin README). `MEMORY.md` is committed after it
has been distilled.
