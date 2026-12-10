# Devin

Repository documentation, wikis and organization tools, served through the Devin
MCP server - for public repositories, private repositories, and the
organization-wide `devin_*` tools.

## Try it

```text
用 Devin 讲清楚这个私有仓库的鉴权流程：`<owner>/<repo>`
```

```text
facebook/react 的源码是怎么组织的？重点讲 reconciler 和调度。
```

Expected result: the Agent reads the repository's wiki topics or answers a
focused question from the wiki, and reports the organization it acted in when
the result depends on it. The Agent does not clone the repository or scrape
GitHub to answer a repository question.

## What it does

This Plugin ships one MCP connection and one Skill:

- `devin` MCP server - a small local stdio server (`server.mjs`) that forwards
  every request to the right upstream endpoint and injects the credential when
  one is configured.
- `devin` Skill - the tool workflow, the rule that these tools come before
  WebFetch, WebSearch, the GitHub API or `gh` for any repository question, and
  the authentication troubleshooting.

The upstream endpoint depends on the environment:

| Environment | Upstream | Tools |
|---|---|---|
| no `DEEVIN_API_KEY` | `https://mcp.deepwiki.com/mcp` (public, read-only) | `ask_wiki_question`, `read_wiki_structure`, `read_wiki_contents` |
| `DEEVIN_API_KEY` set | `https://mcp.devin.ai/mcp` | the same three plus `list_wiki_repos`, `generate_wiki` and the organization-wide `devin_*` tools |

Public repositories therefore work with no configuration at all; a Devin API key
unlocks private repositories, wiki generation and the organization tools.

## Requirements

- Internet access to `mcp.deepwiki.com` (public mode) or `mcp.devin.ai`
  (Devin mode).
- Node.js 22 or newer on `PATH`, because the bundled server runs on `node`.
- Optional: a Devin API key (create one at https://app.devin.ai/settings/api-keys)
  for private repositories, wiki generation and the organization tools.
- No account, no key and no login are needed for public repositories.

## Authentication

The Plugin contains no credentials and asks the user for none in chat. The key
is read from the environment MiniMax Code runs in:

| Variable | Sent as | Purpose |
|---|---|---|
| `DEEVIN_API_KEY` | `Authorization: Bearer <key>` | Switches the server to Devin mode and authenticates the session. |
| `DEEVIN_ORG_ID` | `X-Org-Id` | Selects the organization the organization-scoped tools act in. Unset resolves the first organization the key belongs to. |

```bash
export DEEVIN_API_KEY="your-key"
export DEEVIN_ORG_ID="your-org-id"
```

The Devin endpoint advertises an MCP OAuth 2.1 challenge, but its authorization
server publishes no dynamic client registration endpoint, so no browser login can
complete - the API key is the supported path.

The key must be present in the environment of the MiniMax Code process, because
that is where the bundled server reads it. A variable exported in a terminal only
reaches a terminal-started client; for the Desktop app, set it as a user or
system environment variable and restart the app. Public repositories need no key
at all, so this only matters for private repositories and the organization
tools.

If you prefer to keep the key out of the environment, add the server yourself in
the global MCP settings with the URL `https://mcp.devin.ai/mcp` and the header
`Authorization: Bearer <key>`, then use those tools directly. Never paste a key
into a chat.

## Data and network

- `mcp.deepwiki.com` - the public DeepWiki MCP server. A call sends the
  repository name and, for questions, the question text; the wiki content comes
  back.
- `mcp.devin.ai` - the Devin MCP server, used when a key is configured. The key
  travels only in the request header.
- `app.devin.ai` - where a user creates an API key, opened manually.
- No telemetry from this Plugin, no analytics, and no shipped credentials. The
  bundled server writes nothing to disk.

## Limitations

- Only repositories that have a wiki index can be read, unless a wiki is
  generated on explicit request (`generate_wiki`, Devin mode only).
- The public mode cannot read private repositories.
- Verify specifics (signatures, options, versions) against the actual source.

## License

Apache-2.0. See [LICENSE](LICENSE).
