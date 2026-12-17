# NOTICE

This package is a MiniMax Code port of ARIS (Auto-Research-In-Sleep).

- Upstream: https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep
- Upstream license: MIT (see LICENSE, copyright notice retained)
- Port: aris-research 1.1.0, packaged for the portable MiniMax Code Agent Plugins
  1.0 format

## What changed relative to upstream

1. Portable `plugin.json` and `mcp.json` replace the Desktop Extension manifest. The
   reviewer MCP servers are `codex`, `minimax-chat` and `manual-review` (named
   `manual_review` upstream), plus a read-only `aris-env` server that reports the
   Plugin path.
2. `aris-setup` Skill added; the upstream `/aris:setup` command and the
   `tools/install_aris*.sh` / `smart_update*` installers are not shipped.
3. Every SKILL.md frontmatter is reduced to `name` + `description`. The upstream
   Claude-specific keys `argument-hint`, `allowed-tools` and
   `disable-model-invocation` are dropped.
4. Body text rewrites, applied mechanically: `CLAUDE.md` -> `AGENTS.md`;
   `~/.claude/feishu.json` -> `~/.aris/feishu.json`; installer hints -> `aris-setup`;
   `claude mcp add ...` lines -> comments stating the Plugin already bundles them; the
   `llm-chat` example config is key-free and points at `~/.minimax/mcp.json`.
5. A short MCode host note is inserted at the top of every Skill, and
   `skills/shared-references/mcode-host.md` documents the full mapping.
6. Executable bits removed (call scripts through `python3` / `bash`); the
   Codex-specific Skill mirrors (`skills/skills-codex*`) are not shipped.

## Trimmed for this contribution

The hosted Plugin format allows at most 64 Skill directories. This package ships 59
Skills plus `skills/shared-references`, so the following upstream Skills are not
included:

- Patent pipeline: `patent-pipeline`, `invention-structuring`, `claims-drafting`,
  `embodiment-description`, `figure-description`, `jurisdiction-format`,
  `patent-review`, `prior-art-search`, `patent-novelty-check`,
  `specification-writing`
- Posters, slides and talks: `paper-poster`, `paper-poster-html`, `paper-slides`,
  `paper-talk`, `slides-polish`, `pixel-art`
- Meta tools: `meta-optimize`, `meta-apply`, `feishu-notify`,
  `interview-cheatsheet`
- Peripheral utilities: `system-profile`, `web-debug-search`, `webrouter-search`,
  `keenable-search`, `comm-lit-review`, `wiki-enrich`, `writing-systems-papers`,
  `idea-discovery-robot`, `research-implement-feature`, `proof-orchestrator`,
  `grant-proposal`

Also not shipped: the five patent-only documents under `skills/shared-references`
(`patent-format-cn.md`, `patent-format-ep.md`, `patent-format-us.md`,
`patent-writing-principles.md`, `prior-art-databases.md`), `tools/meta_opt/`, and
`tools/check_skills_inventory.py` (it reads files that exist only in the upstream
repository layout). `tools/skill-groups.tsv` lists only the Skills in this package.
The search helpers whose entry-point Skills were removed
(`tools/keenable_search.py`, `tools/webrouter_search.py`) are retained and remain
runnable on their own.

Every reference to a removed Skill inside the shipped documents was rewritten, so no
shipped document instructs the agent to invoke a Skill that this package does not
contain.

## Third-party content retained

- `skills/paper-write/templates` contains LaTeX templates and style files from IEEE
  (`IEEEtran.cls`, `IEEEtran.bst`), ICLR, ICML and NeurIPS. They are redistributed
  unmodified for use with the `paper-write` Skill and remain under their own terms.
- The anti-pattern taxonomy in `skills/shared-references/capture-antipatterns.md` and
  the provenance pattern in `tools/provenance.py` are adapted from
  NousResearch/hermes-agent (MIT).

Everything else — Skill bodies, helper scripts, reviewer servers — is upstream content,
unmodified except for the rewrites listed above.
