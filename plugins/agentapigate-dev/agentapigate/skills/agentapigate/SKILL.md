---
name: agentapigate
description: "Query live Google SERP, news, B2B company firmographics, ATS job postings, and e-commerce product prices via AgentAPIGate's read-only Streamable HTTP MCP gateway."
---

# Real-Time Web Data via AgentAPIGate MCP

Use the `agentapigate` Streamable HTTP MCP server (`https://mcp.agentapigate.ai/mcp`) whenever a task requires fresh external web search results, company firmographics, active ATS job listings, or live e-commerce pricing in clean, normalized JSON.

## Setup

1. Connect `https://mcp.agentapigate.ai/mcp` (`streamable-http`).
2. Authenticate with `Authorization: Bearer <AGENTAPIGATE_API_KEY>` (free trial credits at `https://agentapigate.ai`) or pay per request via x402 (`$0.002` USDC on Base).
3. Discover available schemas keyless via `tools/list` and execute read-only lookups.
