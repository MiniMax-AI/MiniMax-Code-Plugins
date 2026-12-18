---
name: campaign-health-digest
description: Diagnose active UGC campaigns to surface creator fulfillment gaps (missing, untagged, or deleted posts), catch early 6h-24h outlier spikes (>3x baseline) for immediate Spark Ads or Dou+ paid boosting, configure ongoing watch alerts and event streams, and deliver an executive digest with Museon Web UI deep-links.
---

# Campaign Health Digest (Campaign 健康诊断与爆款复盘)

Launching a creator seeding or UGC campaign and reviewing results a month later leaves 80% of ROI on the table. High-performing growth teams operate on a tight diagnostic loop: **catching creator fulfillment leaks early**, **spotting 6h–24h Outlier Spikes while the organic algorithm window is still hot** for immediate paid boosting (TikTok Spark Ads / Meta Partnership Ads / Douyin Dou+ & 千川 / Xiaohongshu 薯条 & 聚光), and **wiring automated watches** so anomalies wake up the operator automatically.

## Operating Rules & Cost Guardrails

1. **Telemetry Attribution**: Pass `--skill campaign-health-digest` on EVERY `museon` CLI call (or `skill_name: "campaign-health-digest"` on MCP tools).
2. **Credits Budget**:
   - `campaign.diagnose` costs **0 credits**.
   - `campaign.list`, `watch.list`, `watch.create`, `events.pull`, and `telemetry.summary` all cost **0 credits**!
   - `campaign.track` costs **1 credit a day per creator, their posts included, and 0.3 per post added by link, even when its creator is tracked**, only on days they are refreshed. Tracking pauses when credits run out and resumes when there are credits again.
   - Always check balance first (`museon credits --skill campaign-health-digest` / `ugc_credits_summary`). When diagnosing a batch of campaigns (>3), run `--dry-run` first and enforce `--max-credits 10`.
3. **Tenancy & Scope**: Organization-only tenancy. Zero video/image generation tools or claims.
4. **No False Creator Accusations**: Always check data freshness (`last_synced_at`) before marking a creator overdue or deleted; separate confirmed fulfillment gaps from platform sync lag.

---

## Stage 0: Identify Target Campaign(s) & Pull Context

1. If `campaign_id` is not explicitly provided, list active campaigns (`0 credits`):
   - CLI: `museon campaign list --skill campaign-health-digest`
   - MCP: `ugc_campaign_list`
   *(If launching a brand-new campaign first, use `museon campaign create` / `ugc_campaign_create`, 0 credits. To enroll newly spotted creator handles or post URLs into tracking, run `museon campaign track <campaign_id> --creators "<urls>" --posts "<urls>" --skill campaign-health-digest` / `ugc_campaign_track`, priced per day as above.)*
2. Pull recent event history (`0 credits`) to inspect already-emitted alerts (`campaign.outlier_spike`, `campaign.hygiene_alert`, `quota.threshold`):
   - CLI: `museon events list --limit 50 --skill campaign-health-digest`
   - MCP: `ugc_events_pull`
3. Optionally review recent team skill/tool execution health (`0 credits`) via `museon telemetry summary --skill campaign-health-digest` (`ugc_telemetry_summary`).

---

## Stage 1: Execute Campaign Diagnostic (`museon campaign diagnose`)

Run the diagnostic engine on each target campaign (`0 credits`):

- CLI:
  ```bash
  museon campaign diagnose <campaign_id> --dry-run --skill campaign-health-digest
  museon campaign diagnose <campaign_id> --max-credits 10 --skill campaign-health-digest
  ```
- MCP: `ugc_campaign_diagnose` (`campaign_id`).

---

## Stage 2: Dual-Track Diagnostic Audit (履约排雷 × 爆款放大)

Audit the diagnostic output across **2 parallel operational tracks** covering both overseas (`tiktok`, `instagram`, `youtube`) and domestic (`xiaohongshu`, `douyin`, `bilibili`) channels:

### Track A — Early Outlier Spike Detection (6h–24h 早期爆款捕获 — 付费加推窗口)
Identify every post hitting **early breakout velocity**:
- **Primary Trigger**: **6h–24h view velocity > 3.0x campaign median baseline** (or **> 3.0x the creator's own rolling baseline**).
- **Quality Filter (Avoid Empty Clickbait)**: Confirm healthy secondary intent—Save/Share rate in the top quartile OR positive buyer questions in comments (`"link?"`, `"does it work for..."`, `"求链接"`, `"怎么买"`).
- **Immediate Paid-Boost Action Playbook** *(Act before the 48–72h organic decay cliff!)*:
  - **Overseas (`tiktok`, `instagram`, `youtube`)**:
    1. Immediately request **TikTok Spark Ads authorization code** (30-day or 60-day) or **Meta Partnership Ads / Whitelisting code** from the creator.
    2. Launch a fast validation boost ($50–$200/day targeting broad + high-intent lookalikes) while organic engagement velocity keeps CPM artificially low.
    3. Pin a top FAQ/offer comment under the viral post to capture organic spillover traffic.
  - **Domestic (`douyin`, `xiaohongshu`, `bilibili`)**:
    1. Trigger **Dou+ (豆荚) / 千川** (Douyin) or **薯条 / 聚光** (Xiaohongshu) optimized for conversion/detail-page clicks (or Bilibili 起飞推流 for high-retention reviews).
    2. Verify comment-section top-pin / 小蓝词 / 蓝链 / 挂车 status immediately so breakout traffic doesn't leak to competitors.
    3. Queue the winning video URL straight into **`video-teardown-to-blueprint`** to clone its winning hook/pacing across next week's creator cohort!

### Track B — Creator Fulfillment & Compliance Hygiene Audit (履约缺口与合规排查)
Categorize every hygiene issue by severity and concrete next action:
1. **Missing / Overdue Deliverables (P1)**: Creator accepted brief/product and passed deadline with zero published post -> Send structured 24h nudge; escalate to replacement creator at +48h.
2. **Untagged / Missing Disclosure or Tracking (P1)**: Live post lacks mandatory `#ad` / `#sponsored` / 报备 tag, campaign hashtag, brand `@mention`, or affiliate/UTM link -> Request immediate caption edit within 24h while post edit window is open.
3. **Deleted, Privated, or Visibility-Restricted Posts (P0/P1)**: Previously live post disappeared or froze at abnormal low views (possible community-guideline flag or early deletion) -> Hold milestone payout and verify reason with creator.
4. **Forbidden Claim Violation (P0)**: Post caption/audio includes `brand.forbidden_terms` or ad-policy violations -> Request immediate caption patch or takedown before platform penalty or ad-account rejection.

---

## Stage 3: Configure Ongoing Watch Alerts & Real-Time Event Streams

A watch is an alert rule on a Campaign. It is checked **each time the Campaign is diagnosed** (`museon campaign diagnose` / `ugc_campaign_diagnose`), against the same posts the diagnosis reads; each new finding becomes one event (and one signed webhook call, if the watch has a webhook). Museon does not diagnose on its own: to be alerted without asking, run this digest (or just the diagnose command) on a schedule. Inspect existing watches first (`0 credits`), then add the missing ones:

- CLI:
  ```bash
  # Check existing watches to avoid duplicates
  museon watch list --skill campaign-health-digest

  # 1. A post published in the last 24h that reaches 3x the campaign's median views
  museon watch create \
    --kind campaign_outlier \
    --name "<campaign_name> 3x Outlier Spike" \
    --target <campaign_id> \
    --threshold multiple_of_median=3 --threshold window_hours=24 --threshold min_views=1000 \
    --skill campaign-health-digest

  # 2. The Campaign has gone quiet: no new post for 5 days
  museon watch create \
    --kind campaign_hygiene \
    --name "<campaign_name> Quiet Campaign" \
    --target <campaign_id> \
    --threshold quiet_days=5 \
    --skill campaign-health-digest

  # 3. Check the rules now, then read what they raised
  museon campaign diagnose <campaign_id> --skill campaign-health-digest
  museon events list --skill campaign-health-digest
  museon events tail --skill campaign-health-digest
  ```
  The rule a watch really applies is the `effective_rule` in the answer of `watch create` / `watch list`: unknown threshold keys are ignored. `campaign_hygiene` only knows `quiet_days`; missing deliverables, untagged posts and deleted posts from Stage 2 are judged by you from the diagnosis, not by a watch.
- MCP: `ugc_watch_list` -> `ugc_watch_create` (`kind: "campaign_outlier"` / `"campaign_hygiene"`; `"competitor_pulse"` is saved but not checked yet) -> `ugc_campaign_diagnose` -> `ugc_events_pull`.
- For always-on MCP clients, note real-time push availability via **MCP SSE (`GET /mcp` with `Accept: text/event-stream` and `Last-Event-ID` resume)** delivering `notifications/message` and `notifications/resources/updated`.

---

## Graceful Degradation & Platform Sync Lag

- Social platforms periodically throttle analytics syncs (e.g., `instagram` Reels insights lag up to 24h; `douyin` and `xiaohongshu` rate-limit rapid scrape intervals):
  1. Inspect `last_synced_at` / sync status fields returned by `museon campaign diagnose`.
  2. Place posts on degraded/lagging platforms into a dedicated **`Pending Sync (Do Not Penalize Creator)`** bucket instead of falsely flagging them as missing or deleted.
  3. Fall back to the latest `ugc_events_pull` snapshots and clearly state the sync lag timestamp in the Executive Digest header.

---

## Deliverable Template

```markdown
# Campaign Health Digest — <Campaign Name> (`<campaign_id>`)

- **Reporting Window**: <Date / Last 24h or 7d> | **Platforms**: <Platforms>
- **Sync Health & Degradation Note**: <All platforms fresh / Instagram sync delayed by Xh — held from penalty>
- **Credits Spent**: `0` (diagnose, watches and events are free; tracking is charged per day)

## 1. Executive Scorecard
| Metric | Current | Target / Baseline | Status |
| :--- | :--- | :--- | :--- |
| Creator Fulfillment Rate | `<X / Y (Z%)>` | `≥ 85%` | Healthy / At Risk |
| Campaign Median Views (24h) | `<N>` | `<Baseline>` | ... |
| Early Outlier Spikes (>3x) | `<Count>` | — | **Action Required (Boost)** |
| Hygiene Alerts (Untagged / Deleted / Overdue) | `<Count>` | `0` | ... |
| Active Automated Watches | `campaign_outlier`, `campaign_hygiene` | Active | Armed |

## 2. P0 — Immediate Paid Boost Queue (6h–24h Outlier Spikes > 3x Baseline)

| Creator | Platform | Post Age | Views / Velocity vs Baseline | Engagement / Intent Signal | Immediate Boost Playbook | Deep-Link |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `@...` | tiktok | 11h | 84k (**4.6x** baseline) | High saves + `"link?"` comments | Request **Spark Ads code** today; launch $100/d test + pin FAQ | [Open in Museon](<deep_link_url>) |
| `@...` | douyin | 16h | 52k (**3.8x** baseline) | High完播 + 询价评论 | 立即加推 **Dou+ / 千川** 转化定向；核查挂车与置顶评论 | [Open in Museon](<deep_link_url>) |

## 3. P1 — Creator Fulfillment & Compliance Hygiene Gaps

| Creator | Platform | Issue Type | Confirmed vs Pending Sync | Required Action & SLA | Deep-Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@...` | instagram | Untagged (`#ad` missing) | Confirmed | Request caption edit within 24h | [Open in Museon](<deep_link_url>) |
| `@...` | xiaohongshu | Overdue (+36h) | Confirmed | Send 24h reminder; prep backup creator | [Open in Museon](<deep_link_url>) |
| `@...` | tiktok | Deleted post | Confirmed | Pause milestone payout; DM creator for status | [Open in Museon](<deep_link_url>) |

## 4. Armed Watches & Real-Time Event Feed
- `campaign_outlier` (`<watch_id>`) — Armed (`> 3.0x` within 24h)
- `campaign_hygiene` (`<watch_id>`) — Armed (Overdue / Untagged / Deleted)
- Recent Events Pulled (`ugc_events_pull`): `<Summary of latest 2–3 events with deep_link_url>`

## 5. P2 — Creative Iteration & Shareable Digest Handoff
1. Reverse-engineer Top Outlier `#1` into next week's scaling brief via **video-teardown-to-blueprint**:
   `museon reverse "<top_outlier_video_file>" --type video --dry-run --skill campaign-health-digest` (it needs the video file as a direct file link or a local file; a post page link is refused)
2. Save this digest as a report page (`0 credits`). Keep it private; add `--public --yes` only after the user agrees to a link anyone can open:
   `museon report create --title "<Campaign Name> Weekly Health Digest" --body-file ./digest.md --campaign <campaign_id> --skill campaign-health-digest`
   (MCP: `ugc_report_publish` with `public: false`; the tool's own default is a public link, so always pass it, and set `public: true` only after the user agrees)
3. Spin 3 fresh modular 0–3s hooks off the winning angle via **hook-remix-for-brand** (`0 credits`)
```
