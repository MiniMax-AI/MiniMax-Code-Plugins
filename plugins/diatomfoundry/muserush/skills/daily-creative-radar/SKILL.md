---
name: daily-creative-radar
description: Fetch MuseRush Daily Radar inspiration picks, search published creative signals, track dated creator trends, and surface curated signal sources so creators can stay current in three minutes a day.
---

# Daily Radar & Global Creative Signals

Use this skill when the user asks what is new in creative AI, film, design, music, or game creation today, wants MuseRush Daily Radar picks, or wants to track a specific tool or domain trend.

## Workflow

1. **Start cleanly**:
   - On a general "what can MuseRush do?" opener, call only zero-quota `muserush_playbook({"topic":"overview"})` rather than batch-probing metered tools.
   - For today's or a dated edition, call `get_daily_picks` (pass `lang` and optional `date`; Free accounts include the latest edition and Pro includes the full archive).
   - For topic/tool/domain filtering across published signals, call `search_signals` (`query`, `tool`, `domain`, `tags`, `since`) and `get_trends` (always preserve `as_of`). Call `get_sources` when the user wants high-signal creator accounts or communities to follow.
2. **Deliver a high-signal digest**:
   - Highlight 3–5 top items with: **What happened** (verified facts + primary source link + edition date), **Why it matters** (clearly separated editorial insight), and **Actionable takeaway** for creators.
   - Include the dated web link `https://www.muserush.net/daily/?d=YYYY-MM-DD` (or `/zh/daily/` for Chinese) when helpful.

## Guardrails

- Separate factual summaries from editorial judgment; never fabricate dates or claim an older edition is today's.
- MuseRush does not send push notifications; point users seeking self-subscribed updates to `https://www.muserush.net/feeds/all.rss` and `https://www.muserush.net/calendar.ics`.
