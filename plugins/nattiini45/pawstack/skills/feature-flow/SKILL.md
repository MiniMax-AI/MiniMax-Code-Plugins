---
name: feature-flow
description: Load to take a feature from idea to reviewed code. Clarify, spec, test-first slices, two-axis review, retro, via pinned upstream skills or fallback.
---
<!-- AUTO-GENERATED from skills/feature-flow/SKILL.md — do not edit directly -->
<!-- pawstack's own wording. Routes to github.com/mattpocock/skills@5863806dd4e15c63174bee4e7515a4256792ecfa (MIT) without bundling it; see THIRD_PARTY.md. -->
# Feature flow
**Find the guidance, in this order; say which one you used.**
1. The upstream skill is in your skill list: read its SKILL.md and the files it links.
2. Else `python -B "~/.minimax/plugins/pawstack/scripts/upstream_refs.py" status`. If `engineering` is verified, get each file below with `python -B "~/.minimax/plugins/pawstack/scripts/upstream_refs.py" path engineering <file>` and read the printed path. Links inside a file are relative to its folder; resolve them with `path` too.
3. Else use the fallback column and label the step `fallback: upstream unavailable`. Fetching is opt-in setup (`python -B "~/.minimax/plugins/pawstack/scripts/upstream_refs.py" fetch engineering`); run it only when the owner or brief asked.

Upstream steps marked *manual* are the user's commands: suggest them, never run a manual-only skill yourself, and when you only read its file, use it as reference. Never spawn agents, write to a tracker or post issues unless the brief asks; a local file is the default.

| Step | Upstream file | Fallback |
|---|---|---|
| 1. Clarify | `engineering/grill-with-docs/SKILL.md` (*manual*; no repo: `productivity/grill-me/SKILL.md`) | Settle by reads, ask only owner calls, one at a time (ask_user) |
| 2. Spec | `engineering/to-spec/SKILL.md`, multi-session: `engineering/to-tickets/SKILL.md` (both *manual*, publish to a tracker) | Local `SPEC.md`: problem in the owner's words, checkable behaviours, seams to test, out of scope |
| 3. Build | `engineering/tdd/SKILL.md` with `tests.md` and `mocking.md` | Per behaviour: one failing test at a public seam, seen failing for the right reason, minimal code, repeat; refactor after green |
| 4. Review | `engineering/code-review/SKILL.md` against a fixed base | `review`: diff since base, each spec bullet has a passing test, findings proved by run |
| 5. Retro | `engineering/retro/SKILL.md` (*manual*, same session) | Turn repeated mistakes into a check or test, not a new rule line |

**Other entry points.** Stubborn bug: `engineering/diagnosing-bugs/SKILL.md`, else `diagnose`. Module shape: `engineering/codebase-design/SKILL.md`, else `architect`. A clear behaviour with a test: start at step 3. Web UI: `ui-route` first. User-path proof: `verify-app`.

**Overlaps.** The upstream file runs its step; pawstack's contracts still bind (evidence labels, red-first proof, owner gates, the brief). Upstream handoff files differ from `hand-off`; use the format the next reader expects. `decision-lock`, `architect`, `diagnose`, `session-learn`, `ui-route` and `verify-app` ship in opt-in packs; the fallback text works without them (no `ui-route`: the platform's web guidance; no `verify-app`: drive the real user path yourself).

**Reply:** source per step (skill list, verified checkout, or fallback), spec file, red-then-green proof per slice, review result.
