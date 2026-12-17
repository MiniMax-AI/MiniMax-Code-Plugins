# ARIS Research (aris-research)

ARIS (Auto-Research-In-Sleep) packaged for MiniMax Code: literature search, idea
generation, experiment planning and execution, paper writing, and multi-round
cross-model peer review, delivered as Skills plus four small MCP servers.

This is a trimmed port of the MIT-licensed upstream project
[Auto-claude-code-research-in-sleep](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep).
The hosted Plugin format allows at most 64 Skill directories, so this package ships
59 of the upstream Skills plus one shared reference library; see "What is not
included".

## The problem it solves

A research project is a chain of small, easy-to-skip steps: find related work, check
novelty, plan experiments, run them, draft the paper, verify every citation and every
number, then survive review. ARIS turns that chain into Skills you can run one at a
time or as a pipeline, and it routes the work through an independent reviewer model
so the same model never both writes and approves an artifact.

## Try it

```text
Run research-lit on "retrieval-augmented generation for long documents", then use
idea-creator to propose three feasible ideas and novelty-check the best one.
```

```text
Use paper-writing to turn the results in results/ into a submission-ready PDF, then
run citation-audit and paper-claim-audit on it.
```

## Expected result

The first prompt produces a literature review artifact, a ranked list of ideas with
the reasoning behind the ranking, and a novelty report for the top idea.

The second produces a LaTeX draft compiled to PDF, plus `CITATION_AUDIT.md` and
`PAPER_CLAIM_AUDIT.md` with a verdict per entry and per claimed number.

## Requirements

- MiniMax Code Desktop with Plugin support.
- `python3` 3.9 or newer on PATH. The helper scripts and all four MCP servers use only
  the Python standard library, except `minimax-chat`, which needs `httpx`
  (`pip3 install httpx`).
- `mcp.json` starts the servers with `python3`. On a Windows install where the
  interpreter is named `python`, change `python3` to `python` in `mcp.json`.
- One reviewer backend. The Skills report which ones are available and never switch
  silently:
  - `codex` needs the codex CLI installed and logged in
    (`npm install -g @openai/codex`, then `codex login`).
  - `minimax-chat` needs `httpx` and `MINIMAX_API_KEY` exported before MiniMax Code
    starts.
  - `manual-review` needs nothing: it opens a local page where you paste the prompt
    into any model and paste the answer back.
- Paper writing needs a LaTeX toolchain (`latexmk`, `pdfinfo`).
- Running experiments needs a GPU machine reachable over key-based SSH with `tmux`;
  `run-experiment` and `experiment-queue` drive it.
- Some search sources need their own key (`EXA_API_KEY`, `FIRECRAWL_API_KEY`,
  `GEMINI_API_KEY`, `DEEPXIV_TOKEN`); the Skill for each source states what it needs.
  arXiv works without a key.

## Data and network

- No telemetry, no bundled credentials, no installers, no native binaries, no symlinks.
  `mcp.json` carries no environment variables or headers.
- Network calls happen only when you run a Skill that needs them. Destinations include
  arxiv.org, api.openalex.org, api.semanticscholar.org, api.crossref.org, dblp.org,
  www.alphaxiv.org, Exa, Firecrawl, Gemini, Overleaf (only for `overleaf-sync`),
  Weights & Biases (optional), and the reviewer backends: the MiniMax chat API, and
  OpenAI through the codex CLI.
- `manual-review` opens a local page on 127.0.0.1 and sends nothing over the network.
  `aris-env` only reports paths inside the installed Plugin.
- Everything a Skill writes (drafts, trackers, audit reports, wiki nodes) stays in your
  project directory.

## What is included

- 59 Skills covering literature search, ideation, review loops, theory and proofs,
  experiments, paper writing, paper visuals, and submission.
- `skills/shared-references` — the shared convention documents the Skills cite. It is
  a documentation library, not a workflow.
- Four MCP servers: `codex`, `minimax-chat`, `manual-review`, `aris-env`.
- `tools/` — the ARIS helper scripts (Python standard library plus a few bash
  helpers).
- `skills/paper-write/templates` — IEEE, ICLR, ICML and NeurIPS LaTeX templates
  (third-party, see `NOTICE.md`).

## What is not included

The upstream project ships more than this package: the patent pipeline, the poster and
slide generators, the meta-optimization pair, and a set of peripheral utilities are
removed here to fit the 64-Skill cap. `NOTICE.md` lists every removed Skill and file.

## Supported platforms

Linux and macOS are the primary targets: the Skills call `python3` and `bash`. Windows
is not verified for the Skill shell steps; Git Bash plus a `python3` on PATH is the
expected setup.

## License

MIT, matching upstream. See `LICENSE` and `NOTICE.md`.
