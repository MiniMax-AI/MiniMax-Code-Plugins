# MiniMax Code adapter

This local plugin (`pstack-mcode`, version 0.15.51) ports upstream
[`cursor/plugins/pstack`](https://github.com/cursor/plugins/tree/main/pstack) (MIT, Lauren Tan) to
MiniMax Code's local Plugin V1 format. Upstream targets Cursor and ships a generated Claude Code
tree; this document maps the names those harnesses use to MiniMax Code tools, paths, and limits.

## Name mapping

| Upstream (Cursor / Claude Code) | MiniMax Code |
| --- | --- |
| `Task` tool, `subagent_type: "poteto-agent"` | `task` tool with `agent_name: "pstack-mcode:poteto-agent"` |
| `subagent_type: "comment-sicko"` | `task` tool with `agent_name: "pstack-mcode:comment-sicko"` |
| `subagent_type: generalPurpose`, `readonly: true` | `agent_name: "explore"` (read-only) or `"worker"` (general) or `"verifier"` (acceptance check) |
| `run_in_background: true` | Omit. Parallel `task` calls in one message run in the background and wake the parent when they finish. |
| `AskQuestion` / `AskUserQuestion` | `ask_user` |
| `TodoWrite` / todolist tool | `todowrite` |
| `create-skill` (Cursor built-in) | `skill-creator` |
| `~/.cursor/rules/pstack-models.mdc` | `~/.minimax/pstack-mcode/models.md` |
| `.cursor/skills/`, `~/.cursor/skills/` | `.minimax/skills/`, `~/.minimax/skills/` |
| `~/.cursor/plugins/<plugin>` | `~/.minimax/plugins/<plugin>` |
| `~/.cursor/projects/<slug>/agent-transcripts/<uuid>/<uuid>.jsonl` | `~/.minimax/v2/sessions/<YYYY>/<MM>/<DD>/<session-dir>/messages.jsonl` |
| `/add-plugin pstack` | Local plugin already installed at `~/.minimax/plugins/pstack-mcode/` |
| Custom Mode (pin `/poteto-mode` across turns) | Not available. Load `poteto-mode` per message or per task. |
| `/loop` | MiniMax Code scheduled tasks, or a watcher subagent. |
| Cursor cloud agents | Background `task` subagents in the local workspace. |
| `cursor-team-kit` (`/deslop`, `control-cli`, `control-ui`) | Not bundled. Use `unslop` and `no-comments`, and drive the real surface with project verification skills. |

## Model routing

`/setup-pstack` writes `~/.minimax/pstack-mcode/models.md`. Its defaults set every role to
`inherit-parent`, so every delegate runs on the parent session model and no `model` argument is
passed to `task`. Panels (`arena runners`, `interrogate reviewers`) default to three seats on
`inherit-parent`; `arena cross-judge pool` defaults to `fresh-judge`, a fresh independent read-only
subagent on the parent model.

A role line may name a real `provider/model` the user confirmed exists in this MiniMax Code
profile. Never invent a model slug. If `task` rejects a model, omit `model` and fall back to the
parent model.

The budget (`large`, `medium`, `small`) sets each role's starting reasoning depth. For roles that
name a real model, pass `effort` when the tool supports that level. For inherited roles, adjust the
brief instead: more decomposition, hypotheses, and verification rounds for harder work.

## Skill frontmatter

Upstream marks almost every skill `disable-model-invocation: true` (slash-only). MiniMax Code's
local plugin contract reads `name` and `description` only, so this port removes the Cursor-only
keys (`disable-model-invocation`, `paths`, `icon`, `color`). As a result every skill is
model-discoverable and invocable by name; `/poteto-mode` still routes work deliberately, and the
skills' own instructions remain authoritative.

## Not part of this port

- `automations/` (Cursor Routines Slack triage pack) is omitted.
- Cursor `/loop`, Custom Modes, Cursor cloud environments, Automations, and `cursor-team-kit` are
  Cursor features and are unavailable. Affected skills say so inline and offer the closest
  MiniMax Code mechanism.
- `make-bot-ui` can still build a UI for an existing Cursor automation webhook, but creating the
  routine through Cursor's `update_state` tool is skipped.
- Bugbot references in `poteto-mode/references/bugbot-triage.md` and the Babysit playbook remain:
  Bugbot is a GitHub PR bot and can comment on PRs regardless of which harness opened them.
- Upstream `docs/guide/` is bundled as-is for reference. Where it mentions Cursor UI, this adapter
  and the per-file port notes win.
- Bundled scripts under `skills/*/scripts/` are upstream tools kept byte-for-byte unless
  `PORTING.md` lists a change; they were not executed during the port.
