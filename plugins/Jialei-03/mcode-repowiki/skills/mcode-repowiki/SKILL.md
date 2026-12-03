---
name: mcode-repowiki
description: Local project Wiki & fast code router (`.repowiki/`). In a repo that has `.repowiki/`, call `wiki_locate` FIRST for any question about the code AND before any code change — adding a feature, fixing a bug, refactoring, or asking what a change would affect — even when the user already named the package or folder. One call returns the exact file and line range, the existing sibling code to copy, where it is exported, and every file that imports it; it replaces 5–20 rounds of grep/glob/read. Use `wiki_plan`, `wiki_write_page`, and `wiki_serve` to generate the Wiki, and to update only the chapters whose cited code changed when the user asks to update it.
---

# RepoWiki — Local Project Wiki & Fast Code Router

Always match the user's conversation language (write all Wiki chapters and Mermaid labels in **Simplified Chinese** when the user asks in Chinese). Always pass the absolute target repository path as `repo_path`.

## 1. Daily Coding: `wiki_locate` Before Reading or Editing

Whenever a `.repowiki/` exists in the workspace, make `wiki_locate` your first tool call for **every** code task — questions *and* changes. Skip it only when the user gave an exact file **and** line number.

| Task | First call |
|---|---|
| "How does X work?" / "Where is X?" | `wiki_locate` with `query` (or `queries: [...]` for 2–4 subsystems at once) |
| Add a feature next to existing code ("add a `uuid()` like `str()`") | `wiki_locate` with `file` + `symbol` of the sibling to copy (or `query` if you don't know the file yet) — you get its exact current body, the line where it is exported from the package entry, and the files that import it |
| Change or rename a shared type/function, or "what would this change affect?" | `wiki_locate` with `file` + `symbol` — returns every importer and the exact reference lines |
| A big file you only need part of | `wiki_locate` with `file` alone — a symbol outline with line ranges instead of reading the whole file |

Then:
1. Read only the `Lstart-Lend` windows you still need; the returned slices are live from disk.
2. When editing, also update the places `wiki_locate` listed: the package entry that re-exports the symbol, and the importers/tests that use it.
3. Targets marked `[AST-REANCHORED]` or `[LIVE-NEW-FILE]` are already resolved against live disk files and Git deltas.

## 2. Building or Updating the Local Project Wiki

### Step 1 — Inspect Architecture & Freshness (`wiki_plan`)
Call `wiki_plan` (`repo_path`) first.
- **A Wiki already exists** → do not regenerate it. The result starts with a **Wiki Freshness** report: which chapters cite code that has changed since they were written, citation by citation. Follow Step 4 for those chapters only.
- **No Wiki yet, or the user asked for a full rebuild** → follow the blueprint:
  - **Level 1 (`README.md`)** — overview, see "Overview chapter" below.
  - **Level 2 (`01-architecture/`)** — `01-system-overview.md` (layers, one `flowchart TD`), `02-core-workflows.md` (the 2–3 main runtime flows, `sequenceDiagram`, every step cited), `03-dependencies-and-boundaries.md` (which package may depend on which, cycles).
  - **Level 3 (`02-modules/<module-id>.md`)** — one chapter per module, see "Module chapter" below.
  - **Level 4 (`03-guides/`)** — `01-getting-started.md` (install, build, test, run — commands copied from the repo's own scripts) and `02-extension-playbook.md` (recipes: "to add an X, touch these files in this order", with citations).
- Call `wiki_serve` early so the user can watch chapters appear in the browser while you write.

### Step 2 — Gather Evidence (`wiki_plan` with `module_id`) and Write (`wiki_write_page`)
1. Call `wiki_plan` with `module_id: "architecture"` for Levels 1, 2 and 4, and `module_id: "<id>"` for each module. Read the key files it lists before writing; never write a chapter from the file list alone. On large repos, delegate modules to `worker` subagents in parallel when available.
2. Save each chapter with `wiki_write_page`. Its result ends with **Writing Checks**; fix every item and save the whole chapter again until they pass.

### Write for two readers
Every chapter is read by a person in the browser **and** returned section by section to an AI by `wiki_locate`. Both need the same things:
- **Plain language first.** Open each chapter and each `##` section with what it is for, in one or two sentences, before any symbol names. Explain a project term the first time it appears. Short paragraphs (≤ 5 sentences); use a numbered list for a sequence and a table for a lookup.
- **Self-contained sections.** `wiki_locate` returns one `##` section at a time, so each section must make sense alone: name the package and the exact symbols it talks about instead of "it" / "this module" / "see above".
- **Precise citations.** Cite the specific function, method or type you describe, as `[Symbol · file.ts:L10-L45](path/to/file.ts#L10-L45)`, using the repo-relative path. Keep ranges under ~200 lines — cite `AgentSession.prompt`, not the whole 4,000-line class. Citations are re-anchored to their symbol when code moves, so prefer ranges that cover a declaration.
- **No numbers that go stale.** Do not write line counts, file counts or version numbers in prose ("4,579 lines", "269 files", "version 3"); the reader shows live counts, and a cited line shows the current value. Describe size in words ("the largest package").
- **Say what you could not confirm.** If a step or behaviour is not visible in the code you read, write "(not confirmed in code)" rather than guessing.
- **Titles are plain names**: use the `title` from `wiki_plan` as the H1 (`# 项目概览`, `# pi-schema`). No repo-name prefix, numbers, file paths or adjectives ("零开销", "新一代", "全景") in titles.
- **Diagrams**: one small Mermaid diagram where it helps; quote labels with parentheses (`A["pi-tui (UI)"]`).
- Match the user's language (Simplified Chinese when the user writes Chinese), including headings and diagram labels.

### Overview chapter (`README.md`)
Sections, in order:
1. **What this repository is** — the problem it solves and who uses it, in 3–4 sentences.
2. **Mental model** — the layers, bottom to top, one line each.
3. **Module map** — a table: module · one-line purpose · link to its chapter (`[pi-ai](02-modules/01-ai.md)`).
4. **Where to change what** — a table of 5–10 common tasks ("add an LLM provider", "add a CLI command") → the chapter and the entry file to open, with a citation.
5. **Glossary** — 5–12 project terms a newcomer will meet, one line each.
6. **Reading route** — what to read first for "run it", "understand the core", "change it".

### Module chapter (`02-modules/`)
A module chapter teaches a newcomer the module well enough to change it. Use these six `##` sections, in this order (headings in the user's language):
1. **What it does** — 2–3 plain sentences: the problem it solves and what would break without it.
2. **Where it sits** — who calls it and what it depends on (from the evidence pack's upstream/downstream lists), with one small `flowchart`.
3. **Core concepts** — the 3–5 types/classes/functions a reader must know. For each: what it represents, how it is used, one citation.
4. **One call, step by step** — follow one real, typical call through the module (entry → internal steps → result) as a numbered list. **Every step names the function that runs and cites it.**
5. **How to change it** — recipes for the 2–4 most likely changes (which files, in which order), the invariants that must hold, and the tests that cover it (cite the test file).
6. **Key files** — a table: file · one-line responsibility · main symbols.
Aim for roughly 80–160 lines.

### Before you save a chapter, check
- [ ] Each `##` section opens with a plain sentence and makes sense on its own.
- [ ] Every walkthrough step and every core concept has a citation; no citation spans a whole large class or file.
- [ ] No line counts, file counts or version numbers in prose.
- [ ] Module chapters have the six sections; the overview links every module chapter.

### Step 2b — One-Line File & Module Descriptions (no extra tool)
The graph view shows a one-sentence description next to each file and module. After writing the chapters, use your normal file-write tool to create `.repowiki/descriptions.json`:
```json
{ "modules": { "packages/schema": "用普通对象描述 JSON Schema，并推导出 TypeScript 类型" },
  "files": { "packages/schema/src/builders.ts": "导出 str/num 等构建函数，返回带静态类型的普通 JSON Schema" } }
```
Keys are repo-relative paths; module keys are the graph groups (`packages/<name>`, `apps/<name>`, top-level folder). One plain sentence each, in the user's language, saying what the file is for — no adjectives. Cover every module and the files you cited; skip files you have not read. The reader hot-reloads this file.

### Step 3 — Compile and Open the Reader (`wiki_serve`)
Call `wiki_serve` (`repo_path`). It builds `.repowiki/index.html`, hides `.repowiki/` from `git status` via `.git/info/exclude`, installs a post-commit hook that re-syncs line numbers after every commit (0 tokens), and starts the reader at `http://127.0.0.1:<port>`. Pass `build_only: true` to build without starting a server.

### Step 4 — Keeping the Wiki Current
Line numbers follow the code automatically (post-commit hook, or `wiki_plan` with `sync: true`). Prose does not, so when `wiki_plan` reports chapters whose cited code changed:
1. `wiki_plan` with `sync: true`, so every line number is current.
2. For each changed citation it lists, `wiki_locate` with `file` + `symbol` to read the code as it is now, and compare it with the paragraph that cites it.
3. Edit only what is now wrong (a renamed function, a new step, a removed option, a deleted file); keep every other sentence as it was. Save the whole chapter with `wiki_write_page`.
4. If a flagged chapter is still correct, call `wiki_plan` with `mark_reviewed: ["<chapter path>"]` instead of rewriting it.
5. Tell the user which chapters you changed and what changed in each.
