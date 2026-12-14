---
name: mailgun-sending-visualizer
description: Render Mailgun sending results as a themed widget instead of prose. Use after mailgun_list_accounts, mailgun_domain_stats, mailgun_domain_status or mailgun_list_events has returned data and the user wants to see deliverability, engagement or domain DNS health. Consumes only that tool result, never fetches, and never sends mail.
---

# Mailgun result visualizer

This Skill renders the business result the `mailgun` MCP server already produced. It does not call
Mailgun, does not read the account store, and never sends mail. The sending workflow stays in
`mailgun:mailgun-sending`.

## Input, and where it comes from

Call the business tools first, then read only their returned JSON:

| Tool | Fields used here |
|---|---|
| `mailgun_list_accounts` | `accounts[].id,label,domain,region,from,hasKey`, `defaultAccount` |
| `mailgun_domain_stats` | `account`, `domain`, `duration`, `stats[].time,delivered,opened,clicked,failed` |
| `mailgun_domain_status` | `domain`, `state`, `type`, `sendingDns[].record,name,valid,value`, `receivingDns[]` |
| `mailgun_list_events` | `events[].event,recipient,timestamp,message,messageId,country,reason` |

No API key, SMTP credential, `dataDir` path or raw error text may appear in the widget, in
`<mavis-data>`, in `<mavis-meta>`, or in a `sendPrompt` payload. `hasKey` may only become a
boolean badge such as "key stored".

Before authoring anything, read `references/genui-widget/SKILL.md` and its linked
`color-system.md`, `visual-rules.md`, `widget-patterns.md` and `widget-recipes.md`. Those files are
this Skill's rendering contract; `genui.json` records their provenance.

## Choose the component

Read `references/components.md` for the full recipes.

| Business question | Recipe | Kind | Renderer |
|---|---|---|---|
| How is sending performing per account and per day? | `deliverability-dashboard` | `dashboard` | Chart.js when 6+ days or 6+ buckets, CSS bench bars for the 3-account comparison |
| Is this domain's SPF, DKIM and tracking setup actually valid? | `domain-health-inspector` | `interactive` | CSS/SVG only, never Chart.js |
| What happened to one recipient or one message? | event list inside the dashboard's insight table | `dashboard` | plain table, 5 rows maximum |

Keep the business Skill's text answer when any of these holds: one account and one number, no
per-day series, an empty `stats` array, a domain with no DNS records returned, or a user who asked a
yes/no question. A single yes/no deliverability answer is clearer as one sentence than as a widget.

## Render once, at the end

Produce exactly one `<mavis-widget>` in the final message, after every tool call has finished. Its
envelope, data blocks, script, theme tokens and fallback follow the copied foundation exactly:
`version="mavis.widget.v1"`, `theme="app"`, `token-set="mavis.semantic.v1"`, `streaming="html-first"`,
`capabilities="resize,sendPrompt"` for a dashboard, and sub-blocks in the order style, html, data,
script, fallback.

Data goes into `<mavis-data name="...">` and is read only from `window.__mavisData`. Never re-fetch,
never parse the DOM for values, never hardcode a second copy of the dataset.

## Interactions

Local only: switching which day's events are shown, toggling delivered versus opened series,
expanding a DNS record to its expected value.

`sendPrompt` for reasoning only, at most three targets:

- an anomalous day, carrying that day's counters;
- an invalid DNS record, carrying its record type, name and expected value;
- a failed-event row, carrying recipient, event and reason.

Every `text` and `userIntent` value uses the conversation language.

## States

- Working: the populated layout.
- Loading: the KPI row shows `--`, chart containers show a muted surface, no spinner.
- Empty: keep the frame, one centered line saying Mailgun reported no data for this duration.
- Error: a short inline line such as "Mailgun did not return counters for this duration" — never the
  raw HTTP text, never a key, never a path.
- Auth or permission: when `mailgun_check` reports a key that is not accepted, say the account needs
  its API key in the plugin data file and render nothing; the fix is configuration, not a chart.
- Non-visual fallback: the business Skill's text answer, plus the widget's own `<mavis-fallback>`.

## Send review boundary

This Skill never sends. If a user asks to resend or follow up after reading the widget, hand back to
`mailgun:mailgun-sending`, which requires explicit confirmation of account, recipients, subject and
body before `mailgun_send`.
