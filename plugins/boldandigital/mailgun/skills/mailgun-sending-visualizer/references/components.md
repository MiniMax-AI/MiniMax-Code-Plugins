# Component recipes

Two domain-specific recipes. Both consume only the JSON the Mailgun tools returned; neither calls
Mailgun, reads `keys.json`, or shows a filesystem path.

## 1. deliverability-dashboard

**Business question.** Across the accounts and the days in this window, where is mail being
delivered, read, clicked or rejected — and which single day or account deserves attention before the
next send?

**Selection rule.** Use when `mailgun_domain_stats` returned one account with 6 or more day buckets,
or when the user asked to compare two or three accounts over the same duration. With 5 or fewer
buckets, replace the chart with CSS bench bars; with one bucket, answer in text.

**Required input.** `accounts[].id,label`, `defaultAccount`, and per account
`stats[].time,delivered,opened,clicked,failed` from `mailgun_domain_stats`. Optional
`events[]` from `mailgun_list_events` for the insight table. Timestamps are Unix seconds in UTC;
label days in the user's locale, keep the UTC day boundary, and say so when the timezone matters.

**Units and null policy.** All measures are message counts per bucket, never percentages of an
unknown base. Treat `null` and a missing key as zero but mark the bucket as partial in the table
rather than silently plotting an invented number. Do not compute a rate when `delivered` is zero.

**Widget kind and layout.** `kind="dashboard"`, `capabilities="resize,sendPrompt"`, height around
780, min-height 520, max-height 1000. Order: KPI row of four counts, the daily chart in an
explicit-height `.chart-wrap`, a three-account bench comparison in CSS, then the insight table.

**Renderer.** Chart.js line or grouped bar for the daily series because it is a standard analytical
chart with 6 or more points. The three-account comparison is CSS bench bars, not a second chart.

**Local interactions.** Toggle delivered versus opened in the chart legend (local JS only), sort the
insight table by event type, highlight the selected day. None of these call the model.

**Reasoning follow-ups.** Two targets at most: the flagged day, carrying
`{date, delivered, opened, clicked, failed}`; and the weakest account row, carrying
`{id, label, delivered, failed}`. Both payloads carry only those fields.

**States.** Loading: KPI values render `--` and the chart wrapper keeps its height with a muted
surface. Empty: keep the frame, one centered line, "Mailgun returned no counters for this duration".
Error: one inline sentence naming the account whose counters failed, no HTTP body. Auth: when
`mailgun_check` reports a rejected key, render nothing and say that account needs its API key in the
plugin data file. Text fallback: the business Skill's sentence plus the widget's `<mavis-fallback>`.

## 2. domain-health-inspector

**Business question.** For one sending domain, are the SPF, DKIM, CNAME and tracking records the way
Mailgun expects — and which record is the reason mail is being filtered?

**Selection rule.** Use when `mailgun_domain_status` returned a non-empty `sendingDns` array and the
user asked about deliverability, DNS, or "why is this landing in spam". One record with `valid`
already answers the question in text.

**Required input.** `domain`, `state`, `type`, `smtpLogin` (optional), and
`sendingDns[].record,name,valid,value`. `valid` is Mailgun's own string, not a boolean; render
`valid` as a healthy mark, anything else as an attention mark, and never translate the raw value
into a claim Mailgun did not make.

**Units and null policy.** No measures. A record without `value` can still be listed but its
expansion shows "expected value not returned".

**Widget kind and layout.** `kind="interactive"`, `capabilities="resize,sendPrompt"`, height around
460, min-height 320, max-height 700. Order: domain header with state badge, a record list where each
row expands to its expected value, then one action row.

**Renderer.** CSS and inline SVG only. Four to six records never justify a chart, and
`kind="interactive"` does not load Chart.js — a `new Chart(...)` call here fails.

**Local interactions.** Expand and collapse a record, filter to attention records only, copy-safe
display of the expected value as text.

**Reasoning follow-ups.** One target per invalid record, carrying `{record, name, valid}` and asking
what the record should be. Cap the payload at the record identity, never the site's credentials or
the full zone file.

**States.** Loading: header shown, record rows as muted placeholders. Empty: "Mailgun returned no DNS
records for this domain", which usually means the domain is not yet verified. Error: one inline
sentence. Auth: as in recipe 1. Text fallback: a list of records with their validity.
