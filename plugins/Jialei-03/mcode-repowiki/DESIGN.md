# How mcode-repowiki works

[简体中文](DESIGN.zh-CN.md) · [README](README.md)

This document explains what the plugin computes, what it stores, how it follows the code, and what we measured. The plugin runs entirely locally in Node.js with no third-party packages.

## 1. Pipeline

```mermaid
flowchart LR
  A["1 Index (no model)<br/>scan · symbols · import graph"] --> B["2 Plan (no model)<br/>modules · evidence per module"]
  B --> C["3 Write (MiniMax Code)<br/>wiki_write_page checks citations, records anchors, writing checks"]
  C --> D["4 Read and keep fresh (no model)<br/>local reader · line sync on commit · freshness check"]
  D -- "cited code changed" --> C
```

Only step 3 uses a model, and it is the model you already run in MiniMax Code. Steps 1, 2 and 4 are deterministic and cost no tokens.

### Step 1 — Index
- `scanner.mjs` lists source files (git-aware, skips build output and `node_modules`) and finds the project name from the git remote or `package.json`.
- `parser.mjs` extracts symbols (functions, classes, class methods, types, interfaces) with exact start and end lines for TypeScript/JavaScript, Python, Go, Rust, Java and other brace languages, using a comment- and string-aware scanner rather than a full compiler.
- `resolver.mjs` turns import statements into file paths, including monorepo package names.
- `graph.mjs` builds the import graph, ranks files with PageRank (heavily imported files rank higher) and finds import cycles with Tarjan's algorithm.
- `cache.mjs` keeps parse results in SQLite (`node:sqlite`, skipped when unavailable), keyed by file content, so re-indexing an 810k-line repo takes well under a second when little changed.

### Step 2 — Plan
- `planner.mjs` groups files by package or top-level folder and ranks the groups by how much the rest of the code depends on them. Product packages (CLIs, apps) are imported by nothing and would rank low, so any package holding at least 10% of the code also gets its own chapter. Up to 10 modules get chapters; the rest share one "other packages" chapter.
- For each module, `wiki_plan` with `module_id` returns its evidence: key files, their symbols with line ranges, who depends on the module and what it depends on.

### Step 3 — Write
The skill (`skills/SKILL.md`) tells the agent how to write; `wiki_write_page` checks the result when it saves.
- **Structure**: the overview has six sections (what the repository is, mental model, module map, where to change what, glossary, reading route). Module chapters have six too (what it does, where it sits, core concepts, one call step by step, how to change it, key files).
- **Written for two readers**: each section opens with a plain sentence before naming symbols; each `##` section must make sense alone, because `wiki_locate` returns sections one at a time to the AI; citations look like `[Symbol · file:Lx-Ly](path#Lx-Ly)` and cover the function being described, not a whole large class; no line counts, file counts or version numbers in prose; say so when something could not be confirmed in the code.
- **Citation check**: every citation is checked against the code; a missing file or out-of-range lines comes back as a warning for the agent to fix.
- **Anchors**: for each citation the plugin records the symbol it points into (the function, method or type that overlaps the range most) and a hash of the cited lines, in `manifest.json`. Step 4 uses them for line sync and freshness.
- **Writing checks** (`lint.mjs`): missing module sections, walkthrough steps without a citation, citations over 200 lines, citations that point at no declaration, exact counts in prose, very long paragraphs, an overview without chapter links or code citations, and Mermaid labels with unquoted parentheses are returned as warnings. The agent fixes them and saves the whole chapter again. The checks never block a save.
- The agent also writes `.repowiki/descriptions.json`: one sentence per file and module. `describe.mjs` falls back to chapter subtitles, leading doc comments and package manifests when an entry is missing.

### Step 4 — Read and keep fresh
- `site-builder.mjs` renders `.repowiki/` into one offline `index.html`: chapters, a source drawer that reads the real file, a dependency graph (`portal-graph.js`) and a sync page.
- `live-server.mjs` serves it on `127.0.0.1`, watches the repo and the Wiki, and pushes updates to the page over server-sent events.
- `wiki_serve` installs a git post-commit hook that runs `sync` after every commit.
- `sync.mjs` re-anchors citations after code moves: it re-parses the changed files, finds the anchored symbol's new position and rewrites the line range. A citation of a whole symbol follows the symbol's new range; a citation of part of a symbol keeps its length and shifts with it. Renamed files are followed through `git log -M`. Citations without an anchor fall back to symbol names in the nearby text.
- **Freshness check**: for each anchor, the hash of the cited lines now is compared with the hash recorded at write time:
  - same: unchanged.
  - different, but the same code is found where the symbol now is: it only moved; a line sync fixes it and the prose is fine.
  - different, and no identical code is found: the code changed, so the paragraph may be out of date; the chapter and the citation are reported.
  - the file is gone or the range is past its end: reported as "file gone" or "range gone".
- **Updating**: `wiki_plan` (no arguments) and `repowiki status` list the affected chapters and citations with the steps to update them: sync line numbers, read the current code for each citation with `wiki_locate`, edit only what is now wrong, save with `wiki_write_page` (which re-records the anchors). If a chapter is still correct, `wiki_plan` with `mark_reviewed` or `repowiki status --reviewed` re-records its anchors against the current code. The reader's "mark as checked" button does the same.
- `wiki_locate` answers code questions from the Wiki and the index: matching chapters and citations, live code slices, a symbol outline for one file, or the full body of one symbol plus every file that imports it. Importers come from `importers.mjs`, which resolves import statements: relative paths, workspace package names (reading `exports` in `package.json` and mapping `dist/*.js` back to `src/*.ts`), re-exports and `export *`, followed to the end and grouped by package with the import line. Files that merely contain the same word are counted, not listed. A folder returns its package, entry and each file's symbols; a folder plus a symbol first finds the file in it that declares the symbol.

### An example
The `pi-coding-agent` chapter contains:

> The session file format has a version, `CURRENT_SESSION_VERSION`: [session-manager.ts:L41-L41](packages/coding-agent/src/core/session-manager.ts#L41-L41)

1. On save, the anchor records the symbol `CURRENT_SESSION_VERSION`, line 41, and the hash of `export const CURRENT_SESSION_VERSION = 3;`.
2. Someone adds five lines at the top of the file and commits: the hook runs `sync`, finds the symbol on line 46 and rewrites the link to `#L46-L46`. The hash still matches, so nothing is reported.
3. Someone changes 3 to 4 and commits: the line stays, but the hash differs, and `repowiki status` reports `CURRENT_SESSION_VERSION · session-manager.ts:L46-L46` as changed in that chapter.
4. Given the update prompt, MiniMax Code reads the new value, changes "version 3" to 4 in the prose and saves with `wiki_write_page`; the anchors are re-recorded and the chapter is current again.

## 2. What is stored

Everything lives in `.repowiki/` inside the repo and is hidden through `.git/info/exclude`, so `git status` stays clean and the team's `.gitignore` is untouched.

| File | Contents |
|---|---|
| `README.md`, `01-architecture/`, `02-modules/`, `03-guides/` | the chapters, plain Markdown |
| `descriptions.json` | one-line descriptions of files and modules |
| `manifest.json` | each chapter's citation anchors (symbol, lines, content hash), hashes of cited files, sync history |
| `impact.json` | for each file, how many files import it and the main importers |
| `delta-index.json` | symbols changed since the Wiki was written, used by `wiki_locate` |
| `index.html` | the offline reader |

Outside `.repowiki/` the plugin writes: a marked block in `.git/hooks/post-commit` (removed by `repowiki hook remove`); `~/.repowiki/registry.json`, mapping repositories to their Wiki folder; and the parse cache in `$PLUGIN_DATA`, or `mcode-repomap-cache/` in the system temp folder.

## 3. Measured results

The measurements of MiniMax Code with and without the plugin — 66 runs on earendil-works/pi — are in the [README](README.md#measured-minimax-code-with-vs-without-the-plugin). In short: tokens went down on all 6 tasks, by about 20% on average, and time by about 21%; finding code and tracing calls across modules saved the most, about 35% of tokens and 29–37% of time, and the number of tool calls per task became much steadier.

The test of the Wiki following code changes (move, edit, rename, delete, then MiniMax Code updating from the report) is in the [README](README.md#when-the-code-changes) too.

### Writing checks in practice
With the current skill and writing checks, MiniMax Code wrote pi's overview and `pi-coding-agent` chapters (about 8 minutes, 157k input and 31k output tokens). After the first save of the module chapter the writing checks reported two problems (a step without a citation; two citations pointing at a file-header comment rather than a declaration); the agent fixed them and the second save passed.

| | Overview | pi-coding-agent |
|---|---|---|
| Code citations | 10 | 29 |
| Citations over 200 lines | 0 | 0 |
| Line or file counts in prose | 0 | 0 |
| Walkthrough steps without a citation | — | 0/8 |
| Writing-check warnings | 0 | 0 |

The overview has "where to change what" (10 common tasks, each with an entry file and a citation) and a glossary (11 terms). In the module chapter every step names the function that runs and cites it, and "how to change it" is a set of step-by-step recipes.

### Windows
On Windows 11 (MiniMax Code 0.7.7 installed with npm, Node 24, Git for Windows with `core.autocrlf=true`), on the same pi commit:
- The plugin's tests pass (20/20); the repository's `npm run check` fails only in other plugins' tests that need `bash` or Pillow.
- Installing from source as the README says, then asking MiniMax Code to generate the Wiki: 16 chapters and 424 citations in about 9 minutes, `git status` clean, the post-commit hook installed and run by Git for Windows.
- Inserting 5 lines above cited code and committing: the hook moved both citations into the file (L43→L48, L183→L188) and nothing was reported. Adding a field to `SessionHeader` and committing: exactly that citation was reported. Pasting the update prompt from `repowiki status` into MiniMax Code: it saved the chapter twice with `wiki_write_page` (the first save reported 7 citations pointing at no declaration) and the Wiki was 17/17 current again, in about 6 minutes.
- The reader listens on `127.0.0.1` only, and its source endpoint refused `..\`, `../`, drive-letter, `.git` and UNC paths.

## 4. Known limits
- The agent decides whether to call `wiki_locate`. MiniMax Code 0.7.7 does not load hooks for locally installed plugins and does not use MCP server instructions, so the plugin cannot make the agent consult the Wiki first.
- Prose is not rewritten automatically. The plugin points at citations whose code changed; an agent or a person updates the text.
- Freshness compares the cited lines verbatim, so a comment or formatting change is reported as "code changed"; conversely, a behaviour change in code that no citation covers goes unnoticed.
- A citation that covers no declaration (an import, a top-level statement) has no symbol to follow; after the code moves it can only be found through symbol names in the nearby text.
- Symbol extraction is a fast scanner, not a type checker: it finds declarations and their line ranges, not overloads, inferred types or dynamic imports.
- Import tracing reads `import` and `export … from` statements only, not `require()` or dynamic `import()`; for languages other than JavaScript/TypeScript it falls back to a whole-word search, which also matches unrelated symbols with the same name.
- Chapters are only as good as the agent that wrote them. The writing checks catch structural and citation problems, not whether an explanation is right.
- Citation checks and writing checks run in `wiki_write_page`. If the agent skips the skill and writes chapters as plain files (seen once in four generation runs), anchors are still recorded at build time, but nobody reports the writing problems until the chapter is saved through `wiki_write_page`.

## 5. For developers: command line, minimal tool mode and tests

In everyday use you just ask MiniMax Code in plain words; the following is for debugging and automation.

**Command line**: run `node scripts/install-local.mjs` once in the plugin folder to install the `repowiki` command (`~/.local/bin/repowiki`, or `repowiki.cmd` on Windows), or use `node server/cli.mjs` instead.

| Command | What it does |
|---|---|
| `repowiki /path/to/repo --open` | Start the local reader and open it; if there is no Wiki yet, first write a basic one without a model (structure and symbols only) |
| `repowiki locate /path/to/repo "session storage"` | Look up code from the terminal |
| `repowiki status /path/to/repo` | Which chapters cite changed code, plus a prompt to update them |
| `repowiki status /path/to/repo --reviewed <chapter\|all>` | Confirm chapters are still correct |
| `repowiki sync /path/to/repo` | Fix line numbers by hand (0 tokens) |
| `repowiki hook install\|remove /path/to/repo` | Install or remove the post-commit hook |

**Minimal tool mode**: with `REPOWIKI_MCP_MODE=router` only `wiki_locate` and `wiki_plan` are exposed to the AI. Lookups and freshness checks still work; it cannot write chapters or start the reader.

**Tests**:

```bash
node --test ./test/*.test.mjs
node ./scripts/validate-plugin.mjs
```
