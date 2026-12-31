# Porting notes

- Upstream: `cursor/plugins` → `pstack/`, version 0.15.51, MIT, Copyright (c) 2026 Lauren Tan.
- Local package: `pstack-mcode`, MiniMax Plugin V1 manifest at `.minimax-plugin/plugin.json`.
- Local port version history: `0.15.51` (initial port), `0.15.52` (adds `show-me-your-work-visualizer`).
- Source snapshot fetched 2026-12-31 from `https://github.com/cursor/plugins` (main).

## Files copied unchanged

- `LICENSE`
- `skills/**` except the edits listed below
- `docs/guide/**`
- `docs/harness/claude-code.md` (kept as upstream reference)
- `docs/upstream-README.md` (upstream README)

## Visualizer enhancement (0.15.52)

- `skills/show-me-your-work-visualizer/`: derived GenUI Visualizer for the `show-me-your-work`
  decision trail. Fork metadata and copied-foundation digest in `genui.json`; complete copied
  foundation under `references/genui-widget/`; domain docs `references/components.md`,
  `references/data-schema.json`, `references/examples.md`.
- `skills/show-me-your-work/SKILL.md`: added an optional "Visual summary" composition section;
  the text trail workflow is unchanged.
- `.minimax-plugin/plugin.json`: version bumped to `0.15.52`, added the visualizer skill path.
- `README.md`: lists the visualizer and the new version.

## Excluded upstream content

- `automations/` (Cursor Routines Slack bug-triage pack)
- `assets/logo.png` (the packaged `icon.png` / `icon-dark.png` come from the MiniMax Code
  plugin-creator `Code` category icon pool)
- `.cursor-plugin/plugin.json`, `plugin.json`, `.gitignore` (Cursor/Agent Plugins manifests;
  replaced by `.minimax-plugin/plugin.json`)

## Modified files

- `.minimax-plugin/plugin.json`: new MiniMax manifest listing all 60 skills and 2 agents.
- `README.md`, `PORTING.md`, `docs/harness/minimax-code.md`: written for this port.
- `agents/poteto-agent.md`: MiniMax frontmatter (removed `is_background`, `model`); preloads
  `poteto-mode` through `skills`; prompt points at `${PLUGIN_ROOT}/skills/poteto-mode/` instead of
  searching `~/.cursor/plugins/`.
- `agents/comment-sicko.md`: MiniMax frontmatter; `/why` wording changed to the `why` skill.
- `skills/*/SKILL.md` (all 60): frontmatter reduced to `name` and `description` (removed
  Cursor-only keys `disable-model-invocation`, `paths`, `icon`, `color`).
- `skills/poteto-mode/SKILL.md`: harness note; subagent section rewritten for `task` /
  `agent_name: "pstack-mcode:poteto-agent"`, `~/.minimax/pstack-mcode/models.md`, `inherit-parent`
  defaults, `todowrite`; `cursor-team-kit` steps replaced.
- `skills/setup-pstack/SKILL.md`: rewritten for MiniMax Code; writes
  `~/.minimax/pstack-mcode/models.md`, defaults all roles to `inherit-parent`, uses `ask_user`.
- `skills/arena/SKILL.md`, `skills/swarm/SKILL.md`, `skills/interrogate/SKILL.md`: model seat
  selection, `fresh-judge`, worker/explore roles, local workspace instead of cloud environment.
- `skills/poteto-help/SKILL.md`: install, cost, mode, table rows, Cursor-only list, and
  troubleshooting rows adapted.
- `skills/recall/SKILL.md`, `skills/show-me-your-work/SKILL.md`, `skills/automate-me/SKILL.md`,
  `skills/reflect/SKILL.md`: MiniMax Code transcript paths and skill authoring tool names.
- `skills/no-comments/SKILL.md`, `skills/how/SKILL.md`: `task` / `agent_name` wording.
- `skills/no-prose/SKILL.md`: `.minimax/**` scope instead of `.cursor/rules/**`.
- `skills/make-bot-ui/SKILL.md`: restored folded description as a single-line scalar; port note
  that routine creation via `update_state` is Cursor-only.
- `skills/poteto-mode/playbooks/`: `autonomous-run.md`, `authoring-a-skill.md`, `session-pickup.md`,
  `eval.md`, `opening-a-pr.md`, `autopilot-full.md`, `shipping.md`, `bug-fix.md`,
  `bug-fix.md` / `hillclimb.md` / `feature.md` / `perf-issue.md` / `refactoring.md` model default
  wording, `no-comments` handoffs.
- `skills/poteto-mode/scripts/worktree-audit.sh`: transcript directory switched from
  `~/.cursor/projects/<slug>/agent-transcripts` to `~/.minimax/v2/sessions`.

## Community contribution copy

- Added the root portable `plugin.json` (Agent Plugins 1.0) and rewrote `README.md` in English for
  the community repository. `.minimax-plugin/plugin.json` is unchanged from the local package.
- Upstream script test suites (`skills/poteto-mode/scripts/watch-pr/*.test.ts`,
  `skills/poteto-mode/scripts/watch-pr/fakes.test-helper.ts`, and
  `skills/statechart/scripts/test/`) are omitted from this contribution copy because the community
  repository's Node test runner discovers them automatically and they require bun, `fast-check`, or
  native toolchains not present in that runner. The local installed package keeps them. No Skill
  instruction, manifest entry, or runtime script imports these tests.
- No credentials, private endpoints, personal absolute paths, or runtime residue were found in the
  package scan.

## Verification status

- Manifest/schema/frontmatter checks: see the creation report.
- Bundled script tools under `skills/*/scripts/` are upstream code kept for parity. They were not
  executed during the port; `worktree-audit.sh` passes `bash -n`.
