# mcode-repowiki

[简体中文](README.zh-CN.md) · [How it works (`DESIGN.md`)](DESIGN.md) · [Changelog](CHANGELOG.md) · [License (Apache-2.0)](LICENSE)

**`mcode-repowiki` has MiniMax Code read your repository once and write a local project Wiki. With it installed:**

- **People understand the project faster**: open the browser and you get an overview, the architecture, one chapter per module and a dependency graph; every code reference opens the real source, so there is no more clicking through folder after folder.
- **The AI uses fewer tokens and less time**: it checks the Wiki first and goes straight to the right files and lines instead of searching the whole repository. Measured on the 810k-line pi repository, tokens went down on all 6 everyday tasks; locating code across modules took **36% fewer tokens and 29% less time**, tracing a call chain **35% fewer tokens and 37% less time**.
- **The Wiki follows the code**: after every commit line numbers move with the code at no token cost, and chapters whose explanation may be out of date are flagged so the AI rewrites only those paragraphs.

![Dependency graph: coloured by module, neighbours highlighted on hover; clicking a file lists who imports it and what it imports](assets/graph-demo.png)

---

## What does it do?

When you open a large or unfamiliar repository, two things waste time:
- **For you**: clicking through folder after folder to find the main flow and how the modules relate.
- **For the AI**: searching and opening dozens of files to find one piece of logic, which is slow and burns tokens.

`mcode-repowiki` has MiniMax Code read your code once and write a project Wiki into `.repowiki/` inside the repository:
1. **For people**: a local web page with an overview, the architecture, one chapter per module, getting-started guides and a dependency graph. Every code reference in the text opens the real file from disk.
2. **For the AI**: when looking for code it calls `wiki_locate` and gets, in well under a second, the matching chapters, exact files and line ranges, and every file that imports a given function or type (followed through package entries and re-exports). On cross-module lookups and call tracing this cut tokens by about a third (see the measurements below).
3. **Follows the code**: after every `git commit`, line numbers in the Wiki move to where the code now is, with no model call and no tokens. If the cited code itself changed, the plugin lists the affected chapters and citations, and MiniMax Code can rewrite just the paragraphs that are out of date.

| One chapter per module, six fixed sections | Click a citation to read the real source |
|---|---|
| ![Module chapter](assets/reader-module.png) | ![Source drawer](assets/reader-source-drawer.png) |

Screenshots come from the Wiki MiniMax Code generated with this plugin for [earendil-works/pi](https://github.com/earendil-works/pi) (810k lines of TypeScript).

How it fits together: only the writing step calls a model; everything else is computed locally.

![Architecture: indexing and planning run locally; writing uses your MiniMax Code model; the resulting .repowiki/ feeds both the local reader and wiki_locate; after every git commit line numbers are fixed and stale chapters are flagged](assets/architecture-en.svg)

---

## Install

**From the official plugin marketplace (once the plugin is listed)**

```bash
mcode plugin add mcode-repowiki
```

**From source**

Copy this folder into MiniMax Code's local plugin folder, then enable it. On macOS or Linux:

```bash
cp -R plugins/Jialei-03/mcode-repowiki ~/.minimax/plugins/mcode-repowiki
```

On Windows (PowerShell):

```powershell
Copy-Item -Recurse plugins\Jialei-03\mcode-repowiki "$env:USERPROFILE\.minimax\plugins\mcode-repowiki"
```

Then, on any system:

```bash
mcode plugin enable mcode-repowiki@local
```

Start a new MiniMax Code session; `mcode plugin list` should show `mcode-repowiki` as enabled. Only Node.js `>= 22.5` is needed — no `npm install`.

---

## Getting started

### 1. Generate the Wiki

Ask MiniMax Code:
```text
Analyze this repository with mcode-repowiki, generate a project Wiki, and open the local reading page.
```

You get:
- Markdown chapters in `.repowiki/`: overview, architecture, core flows, module dependencies, one chapter per module, getting started, extension recipes.
- A local web page (default `http://127.0.0.1:4321`) with search, the graph and clickable citations; chapters appear as they are written.
- A git post-commit hook that re-syncs line numbers after every commit.
- A clean `git status`: `.repowiki/` is hidden through the local `.git/info/exclude`, and the team's `.gitignore` is untouched.

One-time cost for reference: on pi, 17 chapters plus 108 file descriptions took about 9.5 minutes (255k input, 49k output, 9.2M cache-read tokens).

### 2. Find code and see what a change affects

Ask MiniMax Code:
```text
Find where session storage is implemented in this repo, and which other files depend on it before I change it.
```

The AI calls `wiki_locate` first and gets the matching chapter, the exact file and line range, the current code, and the files that import it, instead of searching the whole repository.

When the AI asked who a change to the `Schema` type affects on pi, `wiki_locate` answered in 289 ms with where `Schema` is defined, which two package entries export it, where each of the 31 files that really import it does so (across 5 packages, 2 of them tests), and how to run each package's tests. The 13 files that merely contain the word `Schema` without importing it are left out.

### 3. Update the Wiki after the code has moved on

Ask MiniMax Code:
```text
Update the out-of-date Wiki chapters with mcode-repowiki.
```

The AI fixes line numbers first, then checks each citation the plugin flagged as changed and edits only the paragraphs that are now wrong. See "When the code changes" below.

---

## Tools

MiniMax Code calls these four MCP tools; you do not need to remember them — just ask in plain words.

| Tool | What it does | Used when |
|---|---|---|
| `wiki_locate` | Looks up code by question, file or symbol: matching chapters, live code with line ranges, a file's or folder's outline with its package and test scripts, or one symbol's full body plus every file that imports it, grouped by package | before answering a code question or changing code |
| `wiki_plan` | No arguments: the repository blueprint and a freshness report. `module_id`: the evidence for one module (key files, symbols, who depends on it). `sync: true`: fix line numbers. `mark_reviewed`: confirm a chapter is still correct | generating or updating the Wiki |
| `wiki_write_page` | Saves a chapter: checks every citation, records the symbol each one points at, and returns writing checks for the AI to fix | generating or updating the Wiki |
| `wiki_serve` | Builds the offline page `.repowiki/index.html`, starts the local reader, installs the commit hook | after writing |

---

## When the code changes

| What changed | What the plugin does | What you do |
|---|---|---|
| Code moved (lines inserted above it, functions reordered) | The post-commit hook moves citations to the new lines, 0 tokens | nothing |
| A file was renamed | Followed through `git log -M` | nothing |
| The cited code itself changed | The chapter and the exact citation are flagged "code changed" | ask the AI to update it, or mark it as checked |
| A cited file was deleted | The citation is flagged "file gone" | ask the AI to update it |

How: when a chapter is saved, the plugin records, for each citation, the function or type it points at and a hash of those lines. If the code only moved, the symbol leads to the new lines; if the hash no longer matches, the paragraph may be out of date.

**Seeing what is out of date**: in the reader, an affected chapter shows a banner listing the changed citations, with "copy update prompt" and "mark as checked" buttons:

![Stale banner: lists the citations whose code changed, with "copy update prompt" and "mark as checked" buttons](assets/reader-stale.png)

You can also just ask MiniMax Code "which Wiki chapters are out of date?" and it lists the changed citations in each affected chapter. If you read a chapter and it is still right, click "mark as checked" on the banner, or ask MiniMax Code to mark that chapter as checked.

**Tested** on a copy of pi with three commits:
1. Insert 14 lines into `agent-session.ts`: 7 citations in 2 chapters moved to the new lines; nothing was reported as out of date.
2. Change `CURRENT_SESSION_VERSION` from 3 to 4, edit the body of `markRuntimeStreamFunction`, rename `theme-tokens.ts`: exactly those two citations were reported (the chapter said "version 3"), and the rename was followed.
3. Delete `mcp/runtime.ts`: the 3 chapters citing it were reported as "file gone".

We then pasted the plugin's update prompt into MiniMax Code. It fixed line numbers, checked each flagged citation and edited 4 chapters (about 10.6 minutes, 112k input and 49k output tokens), after which all 17 chapters matched the code again. It corrected the version number, rewrote the paragraphs about the deleted file to describe the current implementation, updated the renamed file everywhere, and also fixed a description that had been wrong from the start. It pointed out that the test commits left stale imports, without touching the source.

**Without the hook** (for example outside git), ask MiniMax Code to "sync the Wiki line numbers with mcode-repowiki".

---

## Measured: MiniMax Code with vs. without the plugin

On [earendil-works/pi](https://github.com/earendil-works/pi) (810k lines, 137 packages) we ran 6 everyday tasks through local MiniMax Code (model MiniMax-M3.1-Flash), 66 runs in total, and compared average tokens and time with and without the plugin. Prompts were identical and never told the AI to use the plugin.

![Token and time change with the plugin installed: locate code −36% / −29%, trace a call chain −35% / −37%, architecture overview −25% / +4%, impact of a change −14% / 0%, small edit −6% / −14%, rename a shared type −7% / −53%](assets/measured-en.svg)

| Task | Without plugin | With plugin | Change (tokens · time) |
|---|---|---|---|
| Locate code: how sessions are saved and restored | 1.23M · 100s | 0.79M · 71s | **−36% · −29%** |
| Trace a call chain: from a message to the streamed model reply | 1.68M · 151s | 1.09M · 96s | **−35% · −37%** |
| Architecture overview in 12 lines | 0.19M · 36s | 0.14M · 37s | −25% · +4% |
| Impact of changing the `Schema` type | 0.51M · 93s | 0.44M · 93s | −14% · 0% |
| Small edit: add a `uuid()` builder | 1.02M · 146s | 0.96M · 125s | −6% · −14% |
| Rename a shared type: which files `SessionEntry` touches (27) | 0.40M · 146s | 0.37M · 69s | −7% · **−53%** |

Cells are average total tokens (including cache reads) · average time.

**What this shows**
- **Tokens went down on all 6 tasks**, by about 20% on average; time went down by about 21% on average.
- **The biggest savings are on finding code and tracing calls across modules**: about 35% fewer tokens and 29–37% less time. Tool calls went from 32 to 25 (locate) and from 51 to 36 (trace).
- **The AI stops wandering**: without the plugin the same locate task took 22 to 72 tool calls and 0.61M to 3.0M tokens; with it, a steady 22 to 27 calls and at most 0.95M tokens. Trace narrowed from 31–84 calls to 28–46.
- **Impact analysis in one step**: the AI gets the list of importers grouped by package (31 files) instead of searching for each one.
- **Answers are just as correct**: every locate run found `session-manager.ts`, every rename run listed 27/27 files, every edit added `uuid()` and exported it.

> Note: results vary somewhat from run to run (4–6 runs per group). All runs were made on 1–2 December 2026 with the same MiniMax Code version (0.7.7), model and repository commit.

---

## Regenerate or uninstall

- **Regenerate**: ask MiniMax Code to "regenerate the whole Wiki with mcode-repowiki". To refresh only what changed, ask it to "update the out-of-date Wiki chapters" — faster and cheaper.
- **Delete the Wiki**: delete `.repowiki/` in the repository; to remove every trace, also delete `~/.repowiki/` and the parse cache folder.
- **Remove the hook**: delete the lines between `# >>> repowiki auto-sync >>>` and `# <<< repowiki auto-sync <<<` in `.git/hooks/post-commit`; the rest of that file is yours and stays as it is.
- **Uninstall the plugin**: `mcode plugin remove mcode-repowiki` (`mcode-repowiki@local` if installed from source).

---

## Requirements and privacy

- **Requirements**: Node.js `>= 22.5`, no third-party npm packages. `git` is needed for automatic line sync and for hiding `.repowiki/`.
- **Platforms**: macOS, Linux and Windows. Tested by hand on macOS (Apple Silicon) and Windows 11 (MiniMax Code 0.7.7 installed with npm, Git for Windows): generating the Wiki, the reader, the post-commit sync and the freshness report all work the same. Linux is covered by the automated tests only.
- **Accounts and cost**: no extra account or API key. Writing the Wiki uses the model you already use in MiniMax Code and is billed like any conversation; line sync, freshness checks and `wiki_locate` call no model.
- **Files outside the repository**: `~/.repowiki/registry.json` maps each repository to its Wiki folder; the parse cache lives in `$PLUGIN_DATA`, or `mcode-repomap-cache/` in the system temp folder, and is safe to delete. Plus the marked block the hook adds to `.git/hooks/post-commit`.
- **Network and privacy**: the plugin itself runs entirely locally — no external requests, no telemetry, no code uploaded; the reader only listens on `127.0.0.1`. (MiniMax Code goes online to call its model, as it always does.)

---

How it indexes code, keeps line numbers right and where its limits are, plus the command line and tests for developers: see [`DESIGN.md`](DESIGN.md).

## License

Apache-2.0 — see [`LICENSE`](LICENSE).
