# Museon UGC Ops Plugin for MiniMax Code

Connect **MiniMax Code** to **Museon UGC Ops v2** (`30` MCP tools + `9` operational skills) for end-to-end SMB and DTC social media growth across TikTok, Instagram, YouTube, and Xiaohongshu.

## What This Plugin Adds

- **MCP Server (`museon`)**: Bridges to Museon's hosted Streamable HTTP MCP endpoint (`https://mcp.museon.ai/mcp?toolset=ugc-ops`) via `mcp-remote` with browser-based **OAuth 2.0 DCR + PKCE (S256)** over local loopback — zero hardcoded tokens or credentials.
- **Bundled Skills**:
  - `museon-ugc-ops` — Master router, tool reference, credit guardrails, and two-step write confirmation rules
  - `competitor-radar` — Multi-hop social competitor discovery matrix
  - `voc-painpoint-miner` — Buyer objection & comment mining across overseas and domestic platforms
  - `viral-format-scout` — High-velocity outlier format discovery
  - `creator-overlap-finder` — Mid/long-tail competitor creator reverse-lookup
  - `video-teardown-to-blueprint` — Timecoded video/image teardown into shareable creator briefs
  - `hook-remix-for-brand` — 0–3s spoken + visual hook search and brand-safe remixing
  - `campaign-health-digest` — UGC campaign fulfillment diagnosis & outlier boosting digest
  - `account-health-audit` — 6-dimension first-party account health audit, Auto DM setup, and API-only publish handoff

## Requirements

- **Node.js 18+** (provides `npx` to run `mcp-remote`)
- A **Museon account** ([www.museon.ai](https://www.museon.ai)) — free signup supported directly during the first OAuth browser consent flow

## Quickstart Example

After installing this plugin in MiniMax Code:

1. On first MCP connection, `mcp-remote` opens your browser to `https://www.museon.ai/oauth/consent` where you sign in and select the Museon organization to authorize.
2. Paste this prompt into MiniMax Code:

```text
Use Museon to check my organization's remaining credits and brand profiles, then run a dry-run credit estimate for a TikTok competitor search on "portable espresso maker".
```

3. For write operations (creating brand profiles, creator briefs, watches, or scheduling API-only posts), Museon first returns a `preview` and `confirmation_token`; nothing executes until you explicitly approve.

## Network Access & Data Use Disclosure

- **Outbound network destinations**:
  - `https://mcp.museon.ai` — Museon Hong Kong edge proxy for MCP JSON-RPC calls, RFC 9728/8414 discovery, and OAuth 2.0 DCR/token exchange (`POST /mcp?toolset=ugc-ops`, `/oauth/*`)
  - `https://www.museon.ai` — Browser-based user sign-in and OAuth consent page (`/oauth/consent`)
  - `https://registry.npmjs.org` — Standard `npx -y mcp-remote` package resolution on first run
- **Data sent**: Only tool arguments you invoke during chat (such as search keywords, public post URLs, or brand profile fields) and your scoped OAuth access token managed locally by `mcp-remote`. No files from your local repository are uploaded unless you explicitly pass their contents in a tool call.
- **Credentials & privacy**: No static secrets are stored in this plugin. Tokens are bound to the single Museon organization you authorize and can be revoked anytime under **Settings → Connected Apps** on [www.museon.ai](https://www.museon.ai/settings/connected-apps). Privacy policy: [https://www.museon.ai/privacy](https://www.museon.ai/privacy).
- **Credits**: Read-only tools (brands, hooks, briefs, campaigns, account data, credits) cost `0` credits. Metered research/teardown/audit tools support `dry_run: true` estimation and `max_credits` caps (default `25`).

## Official Featured Marketplace Track

This package targets the **MiniMax Code Community Registry** (`github.com/MiniMax-AI/MiniMax-Code-Plugins` under `plugins/<owner>/museon/`, validated with `npm run check`). For the **MiniMax Official Featured Marketplace** (managed cloud OAuth without `mcp-remote`), Museon's native Streamable HTTP endpoint `https://mcp.museon.ai/mcp?toolset=ugc-ops` supports RFC 9728 / RFC 8414 / RFC 7591 DCR + PKCE S256 once MiniMax's cloud OAuth callback host is added to Museon's allowlist.

## License

MIT — see [`LICENSE`](./LICENSE).
