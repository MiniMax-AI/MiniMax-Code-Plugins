---
name: setup-pstack
description: Configure which models pstack uses per role and at what reasoning budget. Writes a config file that overrides the skill defaults. Use for /setup-pstack, "configure pstack models", "pstack budget", or changing pstack's model choices.
---

# Setup pstack

MiniMax Code port. Write `~/.minimax/pstack-mcode/models.md`, a small Markdown file that sets pstack's model or reasoning depth per role. Roles that inherit the parent session model need no model slug.

## Steps

### 1. Detect available models

Ask the user which `provider/model` values are available for `task` subagents in this MiniMax Code profile, or read them from the current session when the session already shows them. Never write a real slug you have not confirmed is available. The alias `inherit-parent` is always valid and is the default for every role. MCode's own model choices do not follow Cursor slugs such as `claude-opus-5-5-*`, `claude-fable-*`, `gemini-4-*`, or `grok-*`; if an existing config contains one of those, replace it with `inherit-parent` and tell the user.

### 2. Load current state

If `~/.minimax/pstack-mcode/models.md` already exists, read it and treat its `# budget` line and its role values as the current choices. Otherwise start from the defaults in step 5. Drop any line whose role is not one of the roles in step 5.

### 3. Budget, map, and confirm

**(a) Ask for a budget.** Prefer the `ask_user` tool over free text. Offer these three options with these labels, and name the current budget when the file records one. With no file, say that `large` matches the skill defaults.

- `large — deepest reasoning`
- `medium — balanced reasoning`
- `small — lighter reasoning`

**(b) Apply it.** Build the working table from step 5's defaults, and on a re-run keep any role the user changed. The budget sets each role's starting reasoning depth: `large` keeps the default depth, `medium` lowers it one step, and `small` lowers it two steps on the ladder `deepest` > `deep` > `balanced`. Roles that inherit the parent model do not change their model value; the depth is carried in the brief (decomposition, hypotheses, verification rounds) and in `effort` only when the role names a real `provider/model` and the task tool supports that level. For panel roles (`arena runners`, `interrogate reviewers`) the value is a comma-separated list; its length sets the fan-out seat count. `arena cross-judge pool` is also a list, but Arena runs one judge.

**(c) Show the roles and confirm.** Show every role with its model (or `inherit-parent`) and depth, and list any line step 2 dropped. Ask whether to accept as-is or change specific roles, offering confirmed models plus `inherit-parent` and `auto` (both mean: this role runs on the parent chat model; omit `model`) as the options. `arena cross-judge pool` accepts `fresh-judge`, meaning a fresh independent readonly subagent on the parent model, and real `provider/model` entries. Prefer `ask_user` over free text.

### 4. Validate

Every real slug written must be one the user confirmed is available. `inherit-parent`, `auto`, and `fresh-judge` always pass. If a chosen slug is not confirmed, stop and ask again.

### 5. Write the config

Write `~/.minimax/pstack-mcode/models.md` with the `# defaults: 3` line, a `# budget` line with the chosen label and depth, and one line per role. Overwrite the whole file so re-runs stay idempotent. Shape:

```markdown
# pstack-mcode model configuration (MiniMax Code local port of pstack)
# One line per role. Delete a line to fall back to the skill default.
# inherit-parent or auto: the role runs on the parent session model; omit `model` on the task call.
# fresh-judge: the arena judge is a fresh independent readonly subagent on the parent model.
# Panel lists: one seat per entry. A seat may be inherit-parent, auto, or a confirmed provider/model.
# defaults: 3
# budget: large (deepest)
feature, refactoring: inherit-parent
bug-fix: inherit-parent
perf-issue: inherit-parent
hillclimb: inherit-parent
judgment and prose: inherit-parent
arena runners: inherit-parent, inherit-parent, inherit-parent
arena cross-judge pool: fresh-judge
swarm workers: inherit-parent
interrogate reviewers: inherit-parent, inherit-parent, inherit-parent
```

### 6. Confirm

Tell the user the file was written and that it applies to new sessions. Re-running this skill updates it.

### 7. Offer a verification skill (optional)

Check whether the project has a way to drive the real app for proof (a `verify-*` skill, or an existing harness). If not, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with /create-verification-skill." On yes, invoke `/create-verification-skill`. On no, move on without pushing.

### 8. Offer a formal verification skill (optional)

Check whether the project already has a formal verification skill (a project skill that runs a model checker, a proof, or another verifier against the code). If not, offer once: "want a formal verification skill, so agents can prove a key property of your code holds in every case in scope, not only the cases tests reach? I can generate one with /create-formal-verification-skill." On yes, invoke `/create-formal-verification-skill`. On no, move on without pushing.
