---
name: devin
description: Use when the user asks how a GitHub repository works - its architecture, module layout, main components, or "what does this repo do" - or asks a question about the code of a public or private repository, wants a repository wiki, wants to know which repositories are indexed, or needs the Devin organization tools (sessions, automations, code scans, billing tags, integrations). Prefer these MCP tools over WebFetch, WebSearch, the GitHub API, gh CLI, or cloning a repository to read its code. Also use when a Devin tool call fails with an authentication, 401, or missing-organization error.
---

# Devin wiki

The Devin MCP server answers repository-level questions from a generated wiki:
architecture, package layout, component responsibilities, and behaviour of a
specific repository.

## When this Skill must be used

Use these tools **first** whenever the question is about a repository's code or
its design:

- "how is <owner>/<repo> organised", "what does this repo do", "where is the
  scheduler implemented";
- "explain the auth flow of <owner>/<repo>";
- a question about a **private** repository the user has access to;
- "which repositories do you know", "generate a wiki for <owner>/<repo>";
- any Devin organization task (sessions, automations, code scans, billing tags,
  integrations, MCP server management).

Do **not** answer these by cloning the repository, running `gh api`/`gh search`,
reading raw files from `raw.githubusercontent.com`, scraping a GitHub or DeepWiki
web page with WebFetch, or searching the web for a summary. Those paths cost
many round trips and return a partial view of the code. Read the wiki first; read
local files only when the wiki does not cover the detail the user asked about.

## Tools

| Tool | Purpose | Required arguments |
|---|---|---|
| `ask_wiki_question` | Ask a question about the repository and get an answer grounded in the wiki. | `question`; `repoName` is optional only in authenticated Devin mode, otherwise give `owner/repo`. |
| `read_wiki_structure` | List the documentation topics of a repository. | `repoName` |
| `read_wiki_contents` | Read the wiki pages of a repository. | `repoName` |
| `list_wiki_repos` | List the repositories that have a wiki index. | none |
| `generate_wiki` | Build a wiki for a repository. **Only on explicit request.** | `repoName` |

The organization-wide `devin_*` tools come from the same server. Read the live
tool list for their exact names and arguments; do not guess them.

## Workflow

1. **Pick the tool.** For "what does this repo do" and "how is it organised",
   call `read_wiki_structure` first to see the topics, then
   `read_wiki_contents` for the pages that matter. For one focused question,
   `ask_wiki_question` is usually the better first move - it returns an answer
   directly.
2. **Name the repository.** Use `owner/repo`. If the user did not say which
   repository, and the tools are in authenticated Devin mode, call
   `list_wiki_repos` and confirm with the user before asking about one.
3. **Answer.** Ground the answer in the wiki. Name the repository it came from,
   quote the concrete file and component names the wiki gives, and keep the
   answer to what was asked.
4. **Fall back carefully.** If the wiki does not cover the specific detail, say
   so and then read the local checkout (if the repository is already cloned in
   the workspace) or the upstream source. Do not silently present a memory-based
   guess as a wiki finding.

## Quality rules

- Never invent file paths, class names, or behaviour. The wiki is the source; if
  it does not mention it, verify it in the code before claiming it.
- Distinguish "the wiki says X" from "X is how it works" - the wiki can be
  outdated for a fast-moving repository.
- `generate_wiki` is expensive and changes server-side state. Call it only when
  the user explicitly asks for a wiki to be generated or regenerated.
- The `devin_*` organization tools act on a whole organization. Confirm the
  target before running one, and report which organization was affected.

## Authentication and modes

The bundled server picks its upstream endpoint automatically:

- **No `DEEVIN_API_KEY` in the environment** - public mode. The public DeepWiki
  endpoint, read-only, public repositories only, no credentials. `tools/list`
  then shows the three wiki tools (`ask_wiki_question`, `read_wiki_structure`,
  `read_wiki_contents`).
- **`DEEVIN_API_KEY` set** - Devin mode. The Devin endpoint, which adds private
  repositories, `generate_wiki`, `list_wiki_repos` and the organization-wide
  `devin_*` tools. Set `DEEVIN_ORG_ID` as well when the key belongs to an
  organization with more than one organization scope; the server sends it as
  the `X-Org-Id` header.

Never ask the user to paste a key into the chat. If a call fails with an
authentication or organization error, tell the user which environment variable
to set and where, then let them restart the client.

## Scope

Repository documentation and Devin organization tasks. This Skill does not
replace reading the code in the current workspace when the user is asking about
their own local changes.
