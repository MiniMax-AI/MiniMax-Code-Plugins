# MiniMax Code plugin compatibility

Hosted Skills and MCP packages require a root `plugin.json` in the portable Agent Plugins 1.0
format. A Plugin Extension executes only in MiniMax Code Desktop and uses
`.minimax-plugin/plugin.json` with a module declaration in a hook file. The mcode 0.4.0+ CLI
layout for command hooks is described separately below.

The full v0.4.0+ Hooks specification is in
[`proposals/hooks-v0.4-spec.md`](../proposals/hooks-v0.4-spec.md) and a working example is in
[`examples/hello-mcode-hooks-v04/`](../examples/hello-mcode-hooks-v04/).

## Portable package (Agent Plugins 1.0, mcode 0.3.x)

MiniMax Code reads the portable subset of Agent Plugins 1.0:

```text
plugin-root/
├── README.md                 # required by this community repository
├── LICENSE                   # required by this community repository
├── plugin.json
├── mcp.json                  # optional
└── skills/
    └── <skill-name>/
        └── SKILL.md
```

`plugin.json` must target:

```json
"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"
```

The only required manifest fields are `$schema` and `name`. Adding `version`, `description`,
`author`, `homepage`, `repository`, `license`, and `keywords` improves catalog quality. Client
`extensions` may be present but are ignored by MiniMax Code.

## Desktop Plugin Extension package

Use `.minimax-plugin/plugin.json` with `"schemaVersion": 1`. List contained `*.json` paths
relative to the package root in `hooks`. Exactly one declared hook file must contain a
`modules` array with a single relative module path. Resolve that path from the hook file's
directory and keep the target inside the package.

The scaffold defaults to `hooks/hooks.json`, beside `.minimax-plugin/` at the package root.
That file contains `{ "modules": ["./register.tsx"] }`.

MiniMax Code Desktop's `extension` `test` runner claims `*.test.{tsx,ts,jsx,js}`, so name
`node:test` suites inside an Extension package with `.test.mjs` or `.test.cjs` suffixes.

Omit the root `plugin.json` to prevent it from shadowing the Desktop manifest. Desktop gives a
valid root manifest precedence and does not load the Extension module through that track.
Use the portable package for Skills or MCP without an Extension.

Include a package README and a root `LICENSE`. Keep `.minimax-plugin/types/`, `node_modules/`,
`dist/`, `package.json`, and lockfiles out of the submitted Extension package.
See the [working Extension example](../examples/hello-mcode-extension/).

## Skills

MiniMax Code discovers immediate child directories under `skills/` and reads each `SKILL.md`. The
frontmatter `name` must match its directory, use lowercase letters, digits and single hyphens, and be
at most 64 characters. `description` is required and must explain what the Skill does and when it
should activate.

## MCP

`mcp.json` must target:

```json
"$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json"
```

Supported transports are:

- `stdio`, using an executable token plus optional arguments, environment, and contained working
  directory;
- `streamable-http`, using an HTTP(S) URL and optional headers; and
- `sse`, retained for compatible legacy HTTP+SSE servers.

MiniMax Code reserves `PLUGIN_ROOT` and `PLUGIN_DATA`. A plugin must not set those variables itself.
Do not embed tokens in environment values or headers. Generic OAuth configuration is not part of
this portable subset.

## v0.4.0+ plugin format (mcode 0.4.0+ runtime)

mcode 0.4.0+ uses the Claude Code compatible layout for CLI command hooks. Hosted portable
packages can ship `.claude-plugin/plugin.json` alongside the required root `plugin.json`.

```text
plugin-root/
├── README.md                                  # required by this community repository
├── LICENSE                                    # required by this community repository
├── .claude-plugin/
│   └── plugin.json                            # the v0.4.0+ manifest, with inline `hooks`
├── io.minimax.mcode/                          # hook scripts, same layout as the portable package
│   └── hooks/
│       └── scripts/
│           └── *.ps1 | *.mjs | *.sh            # one script per event handler
└── skills/
    ├── SKILL.md                               # top-level single Skill (preferred for a focused Plugin)
    └── <plugin-name>/                         # subdir copy, for the v0.3.x runtime and the validator
        └── SKILL.md
```

The v0.4.0+ manifest is a single JSON object whose only strictly required field is `name`. The
full schema and the inline `hooks` shape are in
[`proposals/hooks-v0.4-spec.md`](../proposals/hooks-v0.4-spec.md); the short summary is:

- `name` (required): Plugin name; lowercase letters, digits, single hyphens.
- `version` (recommended): Semver; bump major for any breaking manifest change.
- `skills`: path or array of paths to Skill files, each relative to `.claude-plugin/` and
  starting with `./`. Top-level `skills/SKILL.md` is the recommended layout for a focused
  Plugin. A Plugin that ships a top-level Skill should also ship a `skills/<plugin-name>/SKILL.md`
  copy under a subdirectory whose name matches the Plugin's `name`, so the v0.3.x runtime and
  the current validator accept the package.
- `mcpServers`: same shape as the Agent Plugins 1.0 `mcpServers` field.
- `hooks`: inline hook definitions, replacing the v0.3.x `io.minimax.mcode/hooks/hooks.json`
  document. The 12 PascalCase event names (`SessionStart`, `SessionEnd`, `PreToolUse`,
  `PostToolUse`, `UserPromptSubmit`, `Stop`, `PreCompact`, `Notification`, `SubagentStart`,
  `SubagentStop`, `PermissionRequest`, `PermissionDenied`) and the per-event handler shape are
  identical to the v0.3.x spec; the layout change is the only difference. See the proposal for
  the full event table, the matcher rules, the `timeout` units, and the hook script conventions.

Three things bite Plugin authors migrating from the v0.3.x layout. The full lessons are in the
proposal; the short version is:

1. Put the inline CLI hooks in `.claude-plugin/plugin.json`. Keep the top-level `plugin.json`
   for hosted validation.
2. The `skills` field must point at a path the snapshot builder can resolve. A path into a
   nested subdirectory whose name does not match the SKILL.md frontmatter `name` is silently
   dropped; the Plugin does not load, no diagnostic is emitted. Use `./skills/SKILL.md` for
   a single-Skill Plugin, or rename the subdirectory to match the frontmatter `name`.
3. Hooks **must** be inlined on the manifest under the `hooks` key. The
   `io.minimax.mcode/hooks/hooks.json` document is ignored by mcode 0.4.0+.

A working example with one PowerShell hook script and one top-level Skill is in
[`examples/hello-mcode-hooks-v04/`](../examples/hello-mcode-hooks-v04/). It ships both
`skills/SKILL.md` (for the v0.4.0+ runtime) and `skills/hello-mcode-hooks-v04/SKILL.md` (for
the validator and the v0.3.x runtime) as byte-identical copies, per the recommended
cross-version layout.

## Limits and unsupported capabilities

The runtime accepts at most 64 Skill directories and 8 MCP servers per Agent Plugin. Invalid Skills
or MCP entries are omitted with diagnostics; an invalid root manifest rejects the package.

The following are not currently public MCode Plugin capabilities in either runtime:

- custom Agents and Commands
- LSP configuration
- Apps or UI extensions
- generic OAuth setup
- host-specific fields hidden in `extensions`

Hooks and lifecycle scripts are **not** a portable Agent Plugins 1.0 capability, but mcode
0.4.0+ accepts them via the inline `hooks` field on `.claude-plugin/plugin.json`. Plugins that
target mcode 0.3.x use the experimental `io.minimax.mcode/hooks/hooks.json` document; that
document is the right reference for the 0.3.x runtime. See
[`proposals/hooks-v0.4-spec.md`](../proposals/hooks-v0.4-spec.md) and
[`proposals/hooks-detailed-spec.md`](../proposals/hooks-detailed-spec.md) for the two specs.

Hosted contributions may contain extra assets, but documentation must not imply that MiniMax Code
loads unsupported components. TUI Extensions are a separate product extension system, not an Agent
Plugin capability.
