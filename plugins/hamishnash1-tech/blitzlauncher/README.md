# Blitzlauncher

> **This is the portable build of Blitzlauncher.** The canonical source is
> https://github.com/hamishnash1-tech/blitzlauncher - see it for the history, the issues and the MiniMax-format
> package that the MiniMax Marketplace and local installs use.
>
> This copy uses the portable Agent Plugins 1.0 layout: a root
> `plugin.json`, an `mcp.json`, and mcode 0.4.0+ inline hooks in
> `.claude-plugin/plugin.json`. The code is identical to the canonical
> package; only the manifests differ.


A MiniMax Code plugin that takes an app from "it runs on my machine" to
shipped: it detects what the project actually is, scores it against a
39-item production checklist, runs the steps it can run, and hands the rest to
the human with exact instructions.

It follows the shape of **Launchpad**, the Claude Code plugin, with three
differences that matter:

- **No server, no licence key, no phone-home.** Launchpad's skills are thin
  shells that fetch the playbook from Launchpad's own server at runtime, so it
  cannot be copied. Here the whole playbook lives in this repository. It works
  offline.
- **No slash commands.** MiniMax Code does not expose Claude's `commands`
  capability, so there is no `/blitzlauncher:onboard`. The entry point is a Skill
  that activates on intent.
- **It runs on what you already have.** Every step drives the platform CLIs
  that ship with the tools - `vercel`, `wrangler`, `fastlane`, `xcodebuild`,
  `altool`, `notarytool`, `stripe`, `gh` - rather than bundling its own.

## Install

```bash
git clone https://github.com/hamishnash1-tech/blitzlauncher.git
cd blitzlauncher
./tools/install.sh
```

That copies the package into `~/.minimax/plugins/blitzlauncher/` and links
`~/.local/bin/blitzlauncher`. Restart MiniMax Code Desktop and ask it
*"Ship this app - what does it still need?"*

Use `--data-dir DIR` to install into another MiniMax Code data directory and
`--no-cli` to skip the launcher. There is nothing to compile and nothing to
`npm install` - the package is dependency-free Node.

## What it covers

Eight areas, 39 checks:

| Area | What it checks |
|---|---|
| Live on the web | hosting target, production URL, HTTPS, landing page, custom domain |
| App stores and downloads | iOS and Android builds, signing, TestFlight, Play, Firebase distribution, notarised macOS DMG |
| Security and data | committed `.env` files, `.env.example`, hard-coded credentials, row-level security, dependency audit |
| See how it is used | product analytics, crash reporting, uptime monitoring |
| Legal and trust | privacy policy, terms, support contact, store compliance |
| Payments and costs | Stripe account, products and prices, webhooks, In-App Purchase, paywall |
| Builds and releases | CI on every push, CI for mobile, lockfiles, staging |
| Mission control and safety | project state, dashboard, runbook, database backups |

## It works on any app

The plugin was written against one project, so the engine is tested against
twenty shapes of project that have nothing to do with each other:

```bash
node tools/generalise-test.mjs
```

The suite builds an empty directory, a hand-written static page, a Hugo site,
a Next.js app, a Vite React SPA, an Express API, a FastAPI service, a Go
service, a Cloudflare Worker, a `wrangler.toml` with no entry file, a native
iOS app, a native Android app, an Expo app, a Flutter app, a native macOS app,
a monorepo, a project with a committed secret, a project with state in an odd
place, a project with a non-ASCII name and a four-hundred-file tree - then
asserts that each one detects the right surfaces, produces a coherent
checklist, and scores inside the valid range.

Nothing in the checklist assumes a particular stack. A missing capability is a
scored gap, not a crash.

## What it will not do, and never pretends to

- **Create a Stripe, Apple Developer or Google Play account.** These are legal
  and financial acts for a named person or company. The plugin hands them over
  as human steps with the exact URL.
- **Buy a domain.**
- **Get an app past Apple or Google review.** It gets the build ready and
  submitted.
- **Publish anything without asking.** A production deploy and a store upload
  are public the moment they happen.

## Tools

| Tool | What it does |
|---|---|
| `blitzlauncher_status` | readiness score, detected surfaces, what is live |
| `blitzlauncher_plan` | the full checklist with every item's status and fix |
| `blitzlauncher_needs` | outstanding work plus the human steps |
| `blitzlauncher_run` | run one checklist step |
| `blitzlauncher_report` | redacted diagnostics, safe to paste |
| `blitzlauncher_dashboard` | write `.blitzlauncher/dashboard.html` |
| `blitzlauncher_manual` | track a step only a human can do |

The same engine is available as a CLI for environments where the MCP server is
not loaded:

```bash
blitzlauncher status                 # where this project stands
blitzlauncher plan                   # the full production checklist
blitzlauncher needs                  # only the outstanding work
blitzlauncher run builds.ci          # run one checklist step
blitzlauncher report                 # redacted diagnostics, safe to paste
blitzlauncher dashboard              # generate Mission Control
blitzlauncher --help                 # every command
```

It works on the current directory, or on any project with `--project <dir>`:

```bash
blitzlauncher status --project ~/code/other-app
```

The launcher is a symlink at `~/.local/bin/blitzlauncher` pointing at
`bin/blitzlauncher.mjs` in this package, so it stays in step with the plugin.

## Secret handling

Every value that looks like a credential is replaced before it can reach a
model, a log or a chat message. `blitzlauncher_report` is redacted by
construction, so it is safe to paste in public. The plugin names the **file**
and the **key name**, never the value - and it never opens a `.env` at all.

The one place a secret has to land is the Stripe webhook signing secret, which
is written to `.blitzlauncher/stripe-webhook-secret` and added to `.gitignore`.

## Layout

```
.minimax-plugin/plugin.json   the manifest
blitzlauncher.mcp.json            the MCP server declaration
server.mjs                    the MCP server (stdio, no dependencies)
bin/blitzlauncher.mjs             the CLI
hooks/session-start.mjs       injects project status at session start
lib/
  engine.mjs                  the API both surfaces call
  detect.mjs                  what kind of app is this
  checklist.mjs               the 39 checks
  steps.mjs                   the runners
  templates.mjs               everything it writes
  dashboard.mjs               Mission Control
  state.mjs                   .blitzlauncher/state.json and STATUS.md
  exec.mjs                    safe command execution
  redact.mjs                  the secret choke point
skills/                       ship-app, release-to-stores, mission-control, ship-doctor
tools/install.sh              install into a MiniMax Code data directory
tools/selftest.mjs            package contract
tools/generalise-test.mjs     the twenty-shape generalisation suite
tools/mcp-test.mjs            MCP protocol smoke test
tools/hook-test.mjs           SessionStart hook test
tools/build-portable.mjs      build the portable twin
tools/build-marketplace.mjs   build the Marketplace package
```

## Package shapes

The code is the same in all three. Only the manifests differ, and they are
generated from this package's own manifest so they cannot drift.

| Shape | Manifests | Where it is used |
|---|---|---|
| Local | `.minimax-plugin/plugin.json` with `hooks` and `darkIcon` | the local install, and this repository |
| Marketplace | `.minimax-plugin/plugin.json` without `hooks` or `darkIcon` | the MiniMax Marketplace |
| Portable | `plugin.json`, `mcp.json`, `.claude-plugin/plugin.json` | the community plugin registry, and mcode 0.4.0+ |

The local and Marketplace shapes cannot live in one package: the Marketplace
intake does not accept the `hooks` manifest field, a Hook JSON file, or a
`darkIcon`, and it rejects files that depend on the executable bit.

```bash
node tools/build-marketplace.mjs ../blitzlauncher-marketplace.zip   # the Marketplace package
node tools/build-portable.mjs /tmp/blitzlauncher-portable            # the portable twin
```

Both scripts check their own output: the Marketplace builder refuses to emit
an archive with a hook, a dark icon or an executable file, and the portable
builder writes the three manifests from this package's manifest so the two
can never drift. The self-test understands all three shapes and checks
whichever contract applies.

## Tests

```bash
node tools/selftest.mjs            # package contract
node tools/mcp-test.mjs            # MCP stdio protocol
node tools/hook-test.mjs           # SessionStart hook
node tools/generalise-test.mjs     # twenty project shapes
```

The self-test checks that every runner maps to a real checklist item, every
skill's frontmatter matches its directory, every manifest reference exists,
and every JSON file parses. The MCP test speaks the real stdio protocol to
`server.mjs` and asserts that all seven tools answer and that the report is
redacted. The hook test drives `hooks/session-start.mjs` with real stdin and
asserts it stays silent without state, injects the summary with it, and fails
open on malformed input.

## Example prompt

> Ship this app - what does it still need?

## Expected result

A readiness score, the surfaces it found, and a short list of what is
missing - each with the exact command or URL that closes it:

```
sampleapp - 61% ready (17/28 checks)
Surfaces: iOS app, Android app
  done: 17
  missing: 2
  manual: 5
  blocked: 2
  unknown: 2
```

`blitzlauncher plan` gives the full 39-item checklist, `blitzlauncher needs` only
the outstanding work, and `blitzlauncher dashboard` writes a Mission Control
page with the score, what is live, and the six things that need a human.

## Requirements

Node 22 or newer. Nothing else is required to install it, and nothing is
fetched at run time.

Everything below is optional. The plugin probes for it and tells you what is
missing instead of failing.

| Executable | Used for |
|---|---|
| `vercel`, `netlify`, `wrangler`, `firebase` | hosting a web app |
| `xcodebuild`, `xcrun altool`, `xcrun notarytool` | iOS and macOS builds, signing, notarisation |
| `fastlane`, `gradle` | Android builds and store submission |
| `eas`, `expo` | Expo builds |
| `stripe` | products, prices and webhooks |
| `gh` | CI, releases and pull requests |

Accounts the plugin will never create for you, because they are legal and
financial acts for a named person or company: a hosting account, a Stripe
account, an Apple Developer Program membership, a Google Play Console
account, and a domain.

## Network and data

Blitzlauncher itself has no server, no account and no licence key. It talks to:

- **the platform CLIs you already have** - `vercel`, `wrangler`, `fastlane`
  and the rest. Those make their own network calls under your own accounts.
  Blitzlauncher never sees your credentials for them.
- **the npm registry** - only when you run the dependency-audit step, and
  only to fetch advisory data.

It sends nothing anywhere else. There is no analytics, no telemetry, no
crash reporting and no phone-home.

It reads your project's files: package manifests, lockfiles, CI workflows,
legal documents and Xcode projects. **It never opens a `.env` file** and
never reads a credential value - it names the file and the key.

It writes to `.blitzlauncher/` inside your project and nowhere else.

## State

State lives in the **user's project**, never in the plugin:

```
.blitzlauncher/state.json      machine-owned, written only by the engine
.blitzlauncher/STATUS.md       derived, regenerated on every write
.blitzlauncher/dashboard.html  derived, regenerated on demand
```

## Licence

MIT. See [LICENSE](LICENSE).
