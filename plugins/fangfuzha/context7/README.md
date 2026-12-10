# Context7

Current, version-accurate documentation for libraries, frameworks, SDKs and cloud
services, served by the Context7 MCP server.

## Try it

```text
Next.js 15 的 middleware 里怎么读 cookie？
```

```text
React 19 的 `use` hook 现在稳定了吗？官方迁移说明是什么？
```

Expected result: the Agent resolves the library through Context7, queries the
focused question, and answers from the returned documentation instead of from
memory or from a web search. Version-specific behavior and setup steps come from
the docs, and the Agent says so when the docs do not cover a question.

## What it does

This Plugin ships one MCP connection and one Skill:

- `context7` MCP server — the official Context7 endpoint
  `https://mcp.context7.com/mcp`, which exposes `resolve-library-id` and
  `query-docs`.
- `context7` Skill — the resolution and query workflow, and the rule that these
  tools come before WebSearch, WebFetch, the GitHub API, or reading a package's
  source for any library-specific question.

## Requirements

- Internet access to `mcp.context7.com`.
- No account, no API key, no OAuth sign-in, no local runtime, no extra
  executable.

## Authentication

None. The MCP entry carries no `Authorization` header, and the endpoint answers
anonymous `tools/list` and `tools/call` requests. The Plugin contains no
credentials and asks the user for none.

Context7 also publishes an OAuth-protected variant of the endpoint
(`https://mcp.context7.com/mcp/oauth`). This Plugin does not use it: a hosted
Plugin cannot rely on the host performing a generic OAuth flow for a
plugin-provided server, and the public endpoint already serves the same two
tools without credentials.

## Data and network

- `mcp.context7.com` — the Context7 MCP server. A query sends the library name
  or library ID and the question text; Context7 returns documentation content.
- No telemetry from this Plugin, no analytics, and no shipped credentials.

## License

Apache-2.0. See [LICENSE](LICENSE).
