# MuseOn Social Growth (MuseOn 社媒增长) — MiniMax Code Plugin

MuseOn connects your AI assistant to social media research, content creation, creator marketing, publishing, and analytics tools. Use it to understand your market, discover what content works, and turn insights into your next campaign.

With MuseOn, you can:

- **Market research** — Discover competitors, emerging content trends, and relevant creators across TikTok, Instagram, YouTube, and Xiaohongshu. Analyze audience comments to uncover customer needs, objections, and buying motivations.
- **Ad intelligence** — Research advertising creatives from Meta and TikTok, compare messaging and creative formats, and identify new angles for your campaigns.
- **Content creation** — Search a library of video hooks, break down reference videos into scenes and storytelling structures, and generate new hooks, scripts, and shot lists tailored to your brand.
- **Creator marketing** — Find creators in your niche and create shareable UGC production briefs with reference videos, timecoded scenes, talking points, visual directions, and creative guidelines.
- **Publishing and engagement** — Schedule or publish content on supported connected accounts, check publishing status, cancel upcoming posts, and configure automated direct messages on Instagram and Facebook.
- **Analytics and reporting** — Review account performance, track creator campaigns, identify standout posts, diagnose performance issues, and generate shareable reports.

Sign in with your MuseOn account to get started. Social media research does not require connecting your own social accounts. Publishing and account-specific operations require separate authorization. Actions are limited to your workspace permissions, and changes require your confirmation. Some research and analysis features consume MuseOn credits.

---

## 中文简介（MuseOn 社媒增长）

MuseOn 将社媒调研、内容创作、达人营销、账号运营和数据分析能力接入你的 AI 助手。通过自然语言对话，了解市场趋势、发现有效的内容形式，并将洞察转化为可执行的营销计划。

使用 MuseOn，你可以：

- **市场调研** — 覆盖 TikTok、Instagram、YouTube、小红书等社交平台，发现竞争品牌、热门内容趋势和相关创作者，分析用户评论，挖掘消费需求、购买动机与决策顾虑。
- **广告洞察** — 调研 Meta 和 TikTok 广告素材，对比竞品的营销卖点、创意形式和内容策略，寻找新的广告创意方向。
- **内容创作** — 搜索短视频开场素材库，拆解参考视频的镜头、节奏与叙事结构，结合品牌和产品特点生成创意开场、视频脚本及分镜清单。
- **达人营销** — 挖掘垂直领域创作者，生成可直接分享的 UGC 拍摄简报，包含参考视频、分镜时间轴、口播文案、画面指导和创作要求。
- **发布与互动** — 在已授权且支持发布的社媒账号上立即发布或定时发布内容，查看发布状态、取消待发布任务，并配置 Instagram 和 Facebook 自动私信。
- **数据分析与复盘** — 查看社媒账号表现，跟踪达人营销活动，识别表现突出的内容，诊断运营问题并生成可分享的数据报告。

登录 MuseOn 账号即可开始使用。社媒调研无需绑定个人社交账号，内容发布及账号相关操作需要单独授权。所有操作均受当前工作空间权限限制，涉及数据变更的操作需经用户确认。部分调研与分析功能会消耗 MuseOn 积分。

## What This Plugin Adds

- **MCP Server (`museon`)**: Bridges to MuseOn's hosted Streamable HTTP MCP endpoint (`https://mcp.museon.ai/mcp?toolset=ugc-ops`) via `mcp-remote` with browser-based **OAuth 2.0 DCR + PKCE (S256)** over local loopback — zero hardcoded tokens or credentials.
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
- A **MuseOn account** ([www.museon.ai](https://www.museon.ai)) — free signup supported directly during the first OAuth browser consent flow

## Quickstart Example

After installing this plugin in MiniMax Code:

1. On first MCP connection, `mcp-remote` opens your browser to `https://www.museon.ai/oauth/consent` where you sign in and select the MuseOn organization to authorize.
2. Paste this prompt into MiniMax Code:

```text
Use MuseOn to check my organization's remaining credits and brand profiles, then run a dry-run credit estimate for a TikTok competitor search on "portable espresso maker".
```

3. For write operations (creating brand profiles, creator briefs, watches, or scheduling API-only posts), MuseOn first returns a `preview` and `confirmation_token`; nothing executes until you explicitly approve.

## Network Access & Data Use Disclosure

- **Outbound network destinations**:
  - `https://mcp.museon.ai` — MuseOn Hong Kong edge proxy for MCP JSON-RPC calls, RFC 9728/8414 discovery, and OAuth 2.0 DCR/token exchange (`POST /mcp?toolset=ugc-ops`, `/oauth/*`)
  - `https://www.museon.ai` — Browser-based user sign-in and OAuth consent page (`/oauth/consent`)
  - `https://registry.npmjs.org` — Standard `npx -y mcp-remote` package resolution on first run
- **Data sent**: Only tool arguments you invoke during chat (such as search keywords, public post URLs, or brand profile fields) and your scoped OAuth access token managed locally by `mcp-remote`. No files from your local repository are uploaded unless you explicitly pass their contents in a tool call.
- **Credentials & privacy**: No static secrets are stored in this plugin. Tokens are bound to the single MuseOn organization you authorize and can be revoked anytime under **Settings → Connected Apps** on [www.museon.ai](https://www.museon.ai/settings/connected-apps). Privacy policy: [https://www.museon.ai/privacy](https://www.museon.ai/privacy).
- **Credits**: Read-only tools (brands, hooks, briefs, campaigns, account data, credits) cost `0` credits. Metered research/teardown/audit tools support `dry_run: true` estimation and `max_credits` caps (default `25`). Tracked creators (their posts included) and posts added by link cost credits only on days they are refreshed; connected accounts cost credits every day (Auto DMs included, TikTok free). `ugc_credits_summary` has the prices.

## Official Featured Marketplace Track

This package targets the **MiniMax Code Community Registry** (`github.com/MiniMax-AI/MiniMax-Code-Plugins` under `plugins/<owner>/museon/`, validated with `npm run check`). For the **MiniMax Official Featured Marketplace** (managed cloud OAuth without `mcp-remote`), MuseOn's native Streamable HTTP endpoint `https://mcp.museon.ai/mcp?toolset=ugc-ops` supports RFC 9728 / RFC 8414 / RFC 7591 DCR + PKCE S256 once MiniMax's cloud OAuth callback host is added to MuseOn's allowlist.

## License

MIT — see [`LICENSE`](./LICENSE).
