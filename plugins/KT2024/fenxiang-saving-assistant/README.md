# Fenxiang Saving Assistant (粉象购物省钱管家)

Version 1.1.6 by Fenxiang Life (杭州粉象家科技有限公司). License: MIT.

## Problem it solves / 解决的问题

Shopping queries like "is this a good price now, or should I wait?" require historical prices, coupon-adjusted prices, and cross-platform comparison instead of generic web search. This plugin connects MiniMax Code to Fenxiang's read-only MCP tools and a focused Skill, and also ships an A2A client script for Fenxiang's A2A agent.

购物比价不能靠网页搜索猜价格。本插件接入粉象只读 MCP（淘宝/天猫、京东、唯品会同款比价、历史最低价、优惠券、省钱方案、按预算选品），并附 Skill 路由规范和 A2A 客户端脚本。

## Example prompts / 示例提问（可直接复制）

1. `iPhone 17 Pro 256GB 现在哪里买更便宜？帮我看看值不值得现在入手`
2. `500 元以内，送妈妈什么生日礼物比较实用？`
3. `帮我看看这个淘宝商品链接是不是好价，历史最低价是多少`

## Expected result / 预期结果

The agent calls the Fenxiang MCP tools (via the plugin's `mcp.json` connection, or the bundled `scripts/fenxiang_mcp.py` fallback) and answers with current price, platform/store, historical low comparison, and purchase links in Markdown. It does not place orders. Queries are answered read-only within roughly 5–20 seconds.

模型调用粉象只读工具后，用 Markdown 给出到手价、平台与店铺、历史价对比和购买链接；不下单、不支付。

## Capabilities included

- **MCP**: `mcp.json` declares `fenxiang-saving-assistant` (`streamable-http`, `https://api.fenxianglife.com/njia/mcp`), exposing 9 read-only tools: `buy_advice`, `batch_analyze`, `compare_by_name`, `recommend_goods`, `goods_search`, `history_price`, `compare_price`, `saving_plan`, `waimai_coupon`.
- **Skill**: `skills/fenxiang-saving-assistant/SKILL.md` with `references/tools.md`, `references/examples.md`, `references/a2a.md`, and scripts `scripts/fenxiang_mcp.py` and `scripts/fenxiang_a2a.py`.
- **A2A access**: A2A JSON-RPC endpoint `https://api.fenxianglife.com/njia/open/a2a` and public Agent Card `https://api.fenxianglife.com/njia/open/a2a/.well-known/agent.json`. `scripts/fenxiang_a2a.py` works both as a CLI (`agent-card` / `ask`) and as an MCP stdio bridge (`mcp`, tools `fenxiang_a2a_ask` and `fenxiang_a2a_agent_card`). It reads the user's own API key from environment variable `FENXIANG_A2A_API_KEY` or `--api-key` at runtime; no API key is embedded anywhere in this package. Users apply for a key at https://ai.fenxianglife.com.

## Dependencies and supported platforms

- MCP transport: HTTPS only, works on macOS, Windows, and Linux without local dependencies.
- Bundled scripts: Python 3.8+ standard library only (`urllib`, `json`, `ssl`); no pip packages, no native binaries, no executable-bit requirements (invoked explicitly via `python3`).

## Network and data behavior

- Network destinations: only `https://api.fenxianglife.com` (`/njia/mcp`, `/njia/open/a2a`, and the public Agent Card path).
- Data sent: the product query text, product links, or budget/requirements typed by the user. No login, no cookies, no local files uploaded, no telemetry, no background processes.
- Local file writes: scripts do not write business files; Python may create standard `__pycache__` bytecode.
- Privacy policy: https://ai.fenxianglife.com/legal/assistant-privacy ｜ Terms: https://ai.fenxianglife.com/legal/assistant-terms

## Verification evidence

- Remote MCP endpoint verified with MCP `initialize`, `tools/list` (9 tools returned), and `tools/call`.
- `fenxiang_a2a.py` verified for `agent-card` (HTTP 200), MCP stdio `initialize` / `tools/list`, and live A2A `message/stream` calls returning Markdown price tables.
- Package checked with `MiniMax-AI/MiniMax-Code-Plugins` `npm run check`.

## Third-party materials and license

All code, prompts, and documentation in this directory are original work by Fenxiang Life and licensed under MIT (see `LICENSE`). No third-party code is bundled.
