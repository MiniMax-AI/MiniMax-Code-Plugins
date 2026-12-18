# Karpathy Guidelines

Behavioral guidelines that reduce common LLM coding mistakes: think before coding, keep it
simple, change only what the task requires, and work to verifiable success criteria.

A MiniMax Code port of [multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills),
which packages four principles derived from
[Andrej Karpathy's observations](https://x.com/karpathy/status/2015883857489522876) on LLM
coding pitfalls.

## The problem

Coding agents tend to pick an interpretation silently and run with it, to overcomplicate code
and APIs, to leave dead code behind, and to rewrite code and comments they do not fully
understand as side effects of the real task. The four principles in this Plugin address those
failure modes directly:

| Principle | Addresses |
| --- | --- |
| Think Before Coding | Wrong assumptions, hidden confusion, missing tradeoffs |
| Simplicity First | Overcomplication, bloated abstractions |
| Surgical Changes | Orthogonal edits, touching code you should not |
| Goal-Driven Execution | Vague goals, unverifiable completion |

## Try it

```text
Apply the Karpathy guidelines while you refactor this module.
```

Expected result: the agent states its assumptions before editing, keeps the diff limited to
the lines that serve the request, does not add speculative abstraction or configuration, and
closes with the checks it actually ran - naming what it verified and what it could not.

## What's in this Plugin

- `skills/karpathy-guidelines/SKILL.md` - the four principles, a mapping of each principle
  onto MiniMax Code's own tools (`ask_user`, `edit`, `todowrite`, `task`), and a pre-flight
  checklist to run before finishing a non-trivial change.
- `skills/karpathy-guidelines/references/examples.md` - before/after code examples for each
  principle, ending in an anti-pattern summary table.
- `skills/karpathy-guidelines/references/project-instructions-template.md` - a drop-in
  `AGENTS.md` body for applying the guidelines to every session in a project, for anyone who
  prefers project-level instructions over an on-demand Skill.
- `.minimax-plugin/plugin.json` - the MiniMax manifest, carrying the icon, display name,
  category, and example queries.
- `icon.png`, `icon-dark.png` - the MiniMax Code Code-category icon assets referenced by the
  MiniMax manifest.

## The four principles

1. **Think Before Coding** - state assumptions explicitly, present multiple interpretations
   instead of picking silently, push back when a simpler approach exists, and stop to ask when
   something is unclear.
2. **Simplicity First** - minimum code that solves the problem: no features beyond the request,
   no abstractions for single-use code, no unrequested flexibility, no error handling for
   impossible scenarios.
3. **Surgical Changes** - touch only what you must, match existing style, do not refactor what
   is not broken, and clean up only the orphans your own change created.
4. **Goal-Driven Execution** - convert an imperative into verifiable success criteria, then
   loop until the check passes.

The guidelines deliberately bias toward caution over speed. For trivial work - a typo fix, an
obvious one-liner - use judgment and skip the ceremony.

## Requirements

- MiniMax Code with the `skill` tool, so the Skill can be loaded on demand.
- Nothing else. The Plugin is static Markdown: no executables, no scripts, no accounts, no paid
  services, no installation step.

## Supported platforms

- Any platform that runs MiniMax Code. The content is plain Markdown with no platform-specific
  code, paths, or shell commands.

## Data and network

- No network access at runtime.
- No telemetry, no analytics, no error reporting, no phone-home of any kind.
- No credentials: the Plugin reads, stores, and transmits nothing. It has no login flow, no
  `Authorization` header, and no environment variables of its own.
- No data is collected. The only files it touches are the ones the user already has in the
  project, because the Skill changes the agent's behavior rather than adding a runtime
  component.
- No installers, native binaries, or symlinks are bundled.

## Packaging and submission

This directory carries two manifests, and each is read by a different reader.

| Manifest | Reader | Purpose |
| --- | --- | --- |
| `plugin.json` (top level) | portable Agent Plugins 1.0 | The cross-runtime baseline. `scripts/validate.mjs` checks this layout by default, and mcode 0.3.x and 0.4.0+ both read it. |
| `.minimax-plugin/plugin.json` | MiniMax manifest | The Marketplace submission entry point, and the desktop app's richer manifest (icon, dark icon, displayName, category, exampleQueries). |

The two formats are not interchangeable and cannot both be *active* in one directory: a valid
portable root `plugin.json` wins over `.minimax-plugin/plugin.json`. So when both files are
present, the MiniMax manifest's `icon`, `darkIcon`, `displayName`, `category`, and
`exampleQueries` are not read by the runtime, and a locally installed copy shows the default
icon. Those declarations take effect only through the MiniMax manifest, for example when the
package is submitted to the Marketplace.

For a Marketplace submission, point the source at this directory and build the ZIP from a copy
with the portable manifest removed, so the MiniMax manifest is the one the runtime reads.

## License

Apache-2.0 for this package. See [LICENSE](./LICENSE).

The Skill content is derived from the MIT-licensed
[multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills)
project by forrestchang. The upstream copyright notice is preserved in [NOTICE.md](./NOTICE.md).
