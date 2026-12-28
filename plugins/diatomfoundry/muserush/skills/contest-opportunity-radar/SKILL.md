---
name: contest-opportunity-radar
description: Search open global creative contests, film festivals, AI competitions, grants, and artist residencies via MuseRush; verify upcoming deadlines, entry fees, prizes, past winners, and official AI-use rules; and build a multi-contest submission schedule.
---

# Global Creative Contest & Open Call Radar

Use this skill when the user wants to find open global film, AI, animation, design, music, writing, or game competitions, grants, or residencies, check upcoming deadlines, verify official AI-use rules, or plan a multi-contest submission calendar.

## Workflow

1. **Clarify scope briefly (or start with sensible defaults)**: medium (`video`, `music`, `game`, `photography`, `design`, `illustration`, `writing`, `comics`, `creative-coding`), deadline window (default 30 days), fee preference, and AI-use level.
2. **Query MuseRush read-only tools**:
   - Call `get_deadlines` (pass `days_ahead`, `category`, `country`, `lang`) for soonest-first closing calls, or `search_opportunities` for keyword/topic discovery (`query`, `category`, `country`, `free_only`, `open_only`, `ai_policy`, `lang`).
   - For shortlisted calls, call `check_ai_policy` to verify the official AI rule status (`yes`/`allowed`, `required`, `partial`, `unknown`), `rules_verified_at`, and primary source URL.
   - Optionally call `get_winners` (`opportunity_id`) or `get_related` to inspect past winners and linked production workflows, or call zero-quota `muserush_playbook({"topic":"multi_submit_schedule"})` to sequence world-premiere vs. auto-public contests safely.
3. **Deliver structured recommendations**:
   - Group into **Sprint (7–21 days)**, **Core (30–90 days)**, and **Exposure / No-Fee** tiers.
   - Always separate **deadline** from **rules_verified_at**, include entry fee, prizes/benefits, explicit AI rule status, and clickable official URLs.

## Guardrails

- Never coerce `unknown` or `partial` AI rules into "AI allowed." Flag `unknown` clearly and point the creator to the official rules page.
- Flag `rules_verification_stale` whenever present.
- All MuseRush tools are strictly read-only (`mcp:read`); never promise automatic registration, payments, or push notifications.
- Tool pricing/deals (`compare_tool_pricing`, `get_deals`) are supplementary only when the user asks about budget or tool licensing.
