---
name: museon-ugc-ops
description: Master router and operational guardrails for the MuseOn Social Growth MCP server covering brand profiles, social and paid ads research, video/image teardown, library of analysed openings and creators, creator briefs, campaign diagnosis, first-party account audits, Auto DM, and API-only publishing.
---

# MuseOn Social Growth

Use the `museon` MCP server (`30` `ugc_*` tools) to execute real-world SMB and DTC social media growth workflows inside the single MuseOn organization the user authorized via OAuth. This plugin contains no AI image/video generation tools.

## Available Playbook Skills

Select the matching bundled skill when the user's request fits a workflow:

- `competitor-radar` — Brand anchor, 4-way social competitor recall, 2-hop expansion, tiered matrix
- `voc-painpoint-miner` — Buyer objections, unmet desires, and compliant UGC script angles from comments
- `viral-format-scout` — High-velocity outlier formats and visual templates in a niche
- `creator-overlap-finder` — Mid/long-tail niche creators reviewing multiple competitors
- `video-teardown-to-blueprint` — Timecoded teardown into a shareable MuseOn Creator Brief URL
- `hook-remix-for-brand` — Proven 0–3s opening search, breakdown, and A/B/C rewrites
- `campaign-health-digest` — Fulfillment diagnosis, outlier spikes to boost, watches, and concise digest
- `account-health-audit` — 6-dimension account health audit, Auto DM setup, and API-only publish handoff

## Tool Summary (30 Tools)

- **Brands**: `ugc_brand_list`, `ugc_brand_get`, `ugc_brand_upsert` (write)
- **Research (metered)**: `ugc_research_search` (`tiktok`, `instagram`, `youtube`, `xiaohongshu`, `x`, `reddit`, `linkedin`), `ugc_research_ads`
- **Teardown (metered, 24h URL cache free)**: `ugc_reverse_media` (write), `ugc_reverse_get`
- **Library of analysed openings and creators (free)**: `ugc_formats_search`, `ugc_creators_search`
- **Briefs (free)**: `ugc_brief_create` (write), `ugc_brief_list`, `ugc_brief_get`
- **Campaigns**: `ugc_campaign_list`, `ugc_campaign_create` (write), `ugc_campaign_track` (write), `ugc_campaign_diagnose` (metered)
- **Accounts & Auto DM**: `ugc_account_list`, `ugc_account_connect` (write), `ugc_account_connect_status`, `ugc_account_data`, `ugc_account_check` (metered), `ugc_account_disconnect` (write), `ugc_auto_dm_config` (write)
- **Publish & Reports**: `ugc_publish` (write, API-only), `ugc_report_publish` (write)
- **Watches & Events**: `ugc_watch_create` (write), `ugc_watch_list`, `ugc_events_pull`
- **Credits & Telemetry**: `ugc_credits_summary`, `ugc_telemetry_summary`

## Mandatory Guardrails

1. **Credits**: Check `ugc_credits_summary` before large runs. Pass `dry_run: true` first to report estimated credit cost, and set `max_credits` (default cap `25`). Tracked creators (their posts included) and posts added by link cost credits only on days they are refreshed; connected accounts cost credits every day (Auto DMs included, TikTok free). `ugc_credits_summary` has the prices.
2. **Two-step writes**: Never pass `confirmation_token` on the first call to any write tool. Show the returned `preview` to the user and invoke again with identical parameters plus `confirmation_token` only after explicit approval.
3. **Evidence & safety**: Never fabricate post links, metrics, or IDs. On `401`, instruct the user to re-authenticate via the OAuth browser flow; never ask for passwords, cookies, or tokens in chat.
