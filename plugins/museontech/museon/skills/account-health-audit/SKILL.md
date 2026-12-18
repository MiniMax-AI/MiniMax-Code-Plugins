---
name: account-health-audit
description: Run a 6-dimension first-party account health and growth audit (distribution and 200-view jail, hook vs retention cliff, format mix, posting cadence and peak window, buyer intent comments, and account/token hygiene) with Public Proxy Mode for public handles, Auto DM setup handoff, shareable report publishing, and next-step commands into research, reverse, brief, and API-only publish.
---

# Account Health Audit (账号健康诊断与增长处方)

Turn raw first-party social analytics into a concrete growth prescription in minutes. Instead of guessing why views stalled or which format to double down on, this skill audits an authorized account across **6 diagnostic dimensions**, flags **200-view jail**, **hook vs mid-roll retention cliffs**, **unmonetized buyer-intent comments (Auto DM opportunity)**, and **expiring OAuth tokens**—while degrading cleanly to **Public Proxy Mode** for `xiaohongshu` or unlinked accounts.

## Operating Rules & Cost Guardrails

1. **Telemetry Attribution**: Pass `--skill account-health-audit` on EVERY `museon` CLI call (or `skill_name: "account-health-audit"` on MCP tools).
2. **Credits Budget**:
   - `account.list`, `account.connect_status`, `account.data`, `report.publish`, and `publish.schedule` cost **0 credits**.
   - A connected account costs **5 credits a day** until it is disconnected, Auto DMs included; TikTok is free.
   - `account.check` costs **0 credits** for an account you connected, **1 credit** for a public handle.
   - `formats.search` / `formats.show` (the Instagram benchmark in Stage 2.1) cost **0 credits**.
   - Always check balance first (`museon credits --skill account-health-audit` / `ugc_credits_summary`). Preview with `--dry-run` and cap multi-account audits with `--max-credits 10`.
3. **Tenancy & Publish Guardrail**: Organization-only tenancy (`organization_id`). All publishing actions use **official/managed OAuth APIs only** (zero cloud phone / device automation; cloud-phone-only accounts are rejected with `API_PUBLISH_ONLY`). Zero video/image generation tools or claims.
4. **Provenance Labeling**: Always disclose `data_source` (`tiktok_business`, `managed_analytics`, `snapshot`, or `public_proxy`) at the top of the audit report so operators never confuse public estimates with first-party analytics.

---

## Stage 0: Discover Authorized Accounts or Connect / Fall Back

1. Check existing OAuth-authorized API accounts (`0 credits`):
   - CLI: `museon account list --type api --skill account-health-audit`
   - MCP: `ugc_account_list` with `account_type: "api"`
2. **If the target overseas account (`tiktok`, `instagram`, `youtube`, `facebook`, `linkedin`, `x`, `threads`) is not connected yet**:
   - Mint an OAuth connect link and poll until linked:
     ```bash
     museon account connect tiktok --skill account-health-audit
     museon account connect-status <link_id> --skill account-health-audit
     ```
   - MCP: `ugc_account_connect` -> `ugc_account_connect_status` (emits `account.connected`).
3. **If auditing `xiaohongshu` or an unlinked competitor/prospect handle on `tiktok`, `instagram`, `youtube` or `x`**:
   - Switch explicitly to **Public Proxy Mode** using `--handle <handle> --platform <platform>` in Stage 2 and label every metric as public proxy data.
   - `douyin` and `bilibili` handles cannot be audited yet. A `linkedin` handle cannot be read (LinkedIn posts are read for company pages only), and `reddit` posts carry no view counts to audit; research those with `museon research ... --platform linkedin|reddit` instead. Say so instead of guessing.

---

## Stage 1: Pull First-Party Data (`0 credits`)

For connected accounts, pull all 5 AI-ready sections (`profile,posts,trends,audience,comments`) with automatic token refresh and `data_source` provenance:

- CLI:
  ```bash
  museon account data <account_id> \
    --sections profile,posts,trends,audience,comments \
    --period last_30d \
    --limit 30 \
    --skill account-health-audit
  ```
- MCP: `ugc_account_data` (`account_id`, `sections: "profile,posts,trends,audience,comments"`, `period: "last_30d"`).

---

## Stage 2: Execute 6-Dimension Health Audit (`0 credits` connected, `1 credit` public handle)

Preview credit cost with `--dry-run` first, then run the 6-dimension diagnostic engine:

- **First-Party Mode (Overseas OAuth — `tiktok`, `instagram`, `youtube`, etc.)**:
  ```bash
  museon account check <account_id> --period last_30d --dry-run --skill account-health-audit
  museon account check <account_id> --period last_30d --max-credits 10 --skill account-health-audit
  ```
- **Public Proxy Mode (`xiaohongshu`, or an unlinked `tiktok` / `instagram` / `youtube` / `x` handle)**:
  ```bash
  museon account check --handle <handle> --platform xiaohongshu --dry-run --skill account-health-audit
  museon account check --handle <handle> --platform xiaohongshu --max-credits 10 --skill account-health-audit
  ```
- MCP: `ugc_account_check` (emits `account.audit_completed`; emits `account.expiring` if token expires within 7 days).

### The 6-Dimension Diagnostic Rubric

| # | Dimension | What to Diagnose | Action Trigger |
| :--- | :--- | :--- | :--- |
| 1 | **Distribution & 200-View Jail** | Median views, `%` of posts stalled `< 300` views, breakout `>= 3x` count, `performance_tier` (`normal` / `limited` / `very_low`). | If `>= 40%` trapped under 300 views -> audit hook novelty & topic fit via `museon research`. |
| 2 | **Hook vs Retention Cliff** | Full-watch rate / completion vs account average (or engagement proxy when public). Separate **0–3s hook leak** from **mid-roll pacing drop**. | Tear down the #1 winning post's video file via `museon reverse` and compare its opening beat against stalled posts. |
| 3 | **Format Mix** | Video vs carousel/image median lift and duration buckets (`<15s`, `15–30s`, `30–60s`, `>60s`). | Rebalance next 2 weeks' mix toward the winning format + 1 controlled challenger format. |
| 4 | **Posting Cadence & Peak Window** | Posts/week, idle days, longest gap, highest-median publish hour (UTC) & weekday. | Lock a consistent 3–5x/week API schedule aligned with the peak hour window. |
| 5 | **Buyer Intent & Comments** | Comment rate + high-intent buyer phrases (`"link?"`, `"price?"`, `"求链接"`, `"怎么买"`). | If `instagram` or `facebook` has buyer comments and `0` Auto DM rules -> immediately hand off to Stage 3 Auto DM setup! |
| 6 | **Account & Token Hygiene** | OAuth `auth_status`, `token_days_remaining` (`<= 7d` warning), `publish_route == official_oauth`, messaging/posting scopes. | Reconnect expiring/revoked tokens immediately via `museon account connect <platform>`. |

### 2.1 Instagram Benchmark from the Format Library (`0 credits`)

For an `instagram` account, benchmark it against analysed Instagram UGC posts in the same niche before reaching for a paid `museon research viral` scan:

```bash
museon formats search "<account niche or product category>" --since 90d --min-followers <followers / 3> --max-followers <followers x 3> --sort outlier --limit 50 --skill account-health-audit
museon formats show <format_id> --skill account-health-audit
```
- MCP: `ugc_formats_search` with `{ "query": "<niche>", "since_days": 90, "min_followers": ..., "max_followers": ..., "sort": "outlier", "limit": 50 }`; `format_id` for one post.
- From the results, report the peer median `plays` and median `outlier_ratio` (plays ÷ followers) next to the account's own median views ÷ followers, and quote the top 3 peers' `archetype` / `three_second_description` as the opening to test against Dimension 2. Use only the returned numbers; with fewer than 10 peers, say the benchmark is thin.
- With 10 or more peers, skip the `museon research viral` handoff for Instagram in Stage 3.2. Other platforms are not in the library. If the call answers `FORMATS_NOT_AVAILABLE`, use the `research viral` handoff as before.
- Label the benchmark **Format library (Instagram, opening analysis)** in the report.

---

## Stage 3: Auto DM Lead-Capture Handoff & Downstream Execution

### 3.1 Auto DM Setup Check (Instagram & Facebook, included in the account's daily price)
Whenever Dimension 5 flags buyer-intent comments on an authorized `instagram` or `facebook` account:
1. Inspect existing rules and messaging scope (`instagram_business_manage_messages` / `pages_messaging`):
   - CLI: `museon account dm list <account_id> --skill account-health-audit`
   - MCP: `ugc_auto_dm_config` (`action: "list"`)
2. Preview a comment-to-DM rule with `--dry-run` before saving:
   ```bash
   museon account dm set <account_id> \
     --name "Buyer Link Auto DM" \
     --keywords "link,price,shop,info" \
     --match-mode contains \
     --message "Here is the link and current offer!" \
     --button-title "Shop Now" \
     --button-url "https://example.com/offer" \
     --comment-replies "Sent you the link!,Check your DMs!" \
     --dry-run \
     --skill account-health-audit
   ```
   - A rule that goes live DMs real people: show the user the keywords, the message and the button, and only after they agree run the same command without `--dry-run` and with `--yes` (or add `--paused` to save it switched off, which needs no confirmation). Without `--yes` the CLI does nothing and returns `CONFIRMATION_REQUIRED` with a preview.
   - MCP: `ugc_auto_dm_config` (`action: "upsert"`, `dry_run: true` -> confirm -> save; emits `account.auto_dm_updated`).

### 3.2 Publish Shareable Report & Trigger Next-Step Loop (`0 credits` for report/brief/publish)
1. Save the final Markdown audit as a report page (`0 credits`). Keep it private; a public link is the user's decision:
   - CLI (private): `museon report create --title "<Handle> Account Health Audit" --body-file ./audit.md --skill account-health-audit`
   - CLI (public, only after the user agrees to share it): add `--public --yes`
   - MCP: `ugc_report_publish` with `public: false` (the tool's own default is a public link, so always pass it; set `public: true` only after the user agrees). Emits `report.published`.
2. Hand off directly into the next UGC Ops workflow:
   - **Scout winning formats**: `museon research viral "<niche> viral format" --platform <platform> --dry-run --skill account-health-audit` (`ugc_research_search`); for Instagram only when the Stage 2.1 benchmark was thin
   - **Tear down top-performing post**: `museon reverse "<top_post_video_file>" --type video --dry-run --skill account-health-audit` (`ugc_reverse_media`; it needs the video file as a direct file link or a local file, a post page link is refused)
   - **Turn teardown into a shootable Brief**: `museon brief create --reverse <reverse_id> --title "<Next Sprint Brief>" --skill account-health-audit` (`ugc_brief_create`)
   - **Schedule next validated asset via API-only publish**:
     ```bash
     museon publish schedule \
       --account <account_id> \
       --media "<https_video_url_or_local_file>" \
       --caption "<caption_with_cta>" \
       --at <ISO_8601_time_with_zone> \
       --dry-run \
       --skill account-health-audit
     ```
     `--dry-run` posts nothing. A real post is public: show the user the account, caption, media and time, and add `--yes` only after they agree (`museon publish now` posts immediately; `museon publish cancel <job_id>` stops a scheduled one).
     (`ugc_publish`, strictly API-only — zero cloud phone).

---

## Graceful Degradation & Platform Sync Lag

- **`xiaohongshu`** and unlinked accounts lack first-party OAuth analytics (`douyin`, `bilibili` and public `linkedin` / `reddit` handles cannot be audited at all yet):
  1. Never block the audit—immediately run **Public Proxy Mode** (`--handle` + `--platform`).
  2. Label `data_source: public_proxy` prominently and mark retention/demographics as `Unavailable in Public Proxy Mode` rather than inventing numbers.
- **Platform rate limits or sync lag** (e.g., Instagram Reels insights delayed up to 24h, TikTok API transient throttling):
  1. `ugc_account_data` automatically refreshes expired TikTok Business tokens and falls back cleanly from live API to snapshot or public data while reporting the exact `data_source` provenance.
  2. Do not retry in a tight loop; present available dimensions and note any degraded metric explicitly.

---

## Deliverable Template

```markdown
# Account Health Audit — @<handle> (`<platform>`)

- **Account ID**: `<account_id or Public Proxy>` | **Data Source**: `<tiktok_business / managed_analytics / snapshot / public_proxy>`
- **Overall Score**: `<XX / 100>` (**Grade `<A/B/C/D>`**) | **Performance Tier**: `<normal / limited / very_low / insufficient>`
- **Coverage & Degradation Note**: `<First-party verified / Public Proxy Mode / Sync lag on X>`
- **Credits Spent**: `<0 or 1>` (`account.check` = 0 cr connected / 1 cr public handle; data/report/publish = 0 cr; connected accounts 5 cr a day each, Auto DMs included, TikTok free)

## 1. 6-Dimension Scorecard
| Dimension | Score | Status | Key Finding |
| :--- | :---: | :--- | :--- |
| 1. Distribution & 200-View Jail | `<S>` | Healthy / Watch / Critical | `<Median views, % <300 views, breakouts>` |
| 2. Hook vs Retention Cliff | `<S>` | ... | `<Completion rate / engagement proxy>` |
| 3. Format Mix | `<S>` | ... | `<Leading format vs under-tested format>` |
| 4. Cadence & Peak Window | `<S>` | ... | `<Posts/wk, idle days, peak UTC hour>` |
| 5. Buyer Intent & Comments | `<S>` | ... | `<High-intent comments + Auto DM status>` |
| 6. Account & Token Hygiene | `<S>` | ... | `<OAuth status, expiry countdown, API-ready>` |

## 2. Top Benchmark Post & Leak Diagnosis
- **Top Post**: `<Title / URL>` (`<Views>` views) — clone its opening 0–3s structure.
- **Instagram Peer Benchmark** (Format library, `<N>` peers, last 90d): peer median `<plays>` plays, `<x>`x plays per follower vs this account `<y>`x; openings to test: `<archetype / 3-second description of top 3>`
- **Primary Bottleneck**: `<200-view jail / 0-3s hook leak / mid-roll cliff / inconsistent cadence / uncaptured buyer comments>`

## 3. Prioritized 14-Day Growth Prescription
1. **P0 (Immediate)**: `<Token reconnect or Auto DM setup command>`
2. **P1 (This Week)**: `<Reverse top post -> Brief creation command>`
3. **P2 (Next 2 Weeks)**: `<API-only publish schedule at peak window command>`

## 4. Shareable Report & Deep-Links
- **Shareable Report URL**: `<share_url from museon report create --public>` (omit when the user kept the report private)
- **Account Dashboard**: [Open in Museon](<ui_url>)
```
