---
name: video-teardown-to-blueprint
description: Cost-checked reverse-engineering of winning videos or carousel images across overseas (TikTok, Instagram, YouTube) and domestic (Xiaohongshu, Douyin, Bilibili) platforms into a second-by-second structure audit, brand-safe script adaptation, and a live shareable Museon Creator Brief page URL.
---

# Video Teardown to Blueprint (爆款视频拆解转拍摄蓝图)

Handing a creator a raw TikTok or Douyin link with "shoot something like this" produces off-brand, low-converting videos. A senior UGC director reverse-engineers *why* the reference video holds attention second by second, injects the brand's `selling_points` and `forbidden_terms`, equips the creator with modular A/B opening hooks, and publishes a single clean **Timeline + Script + Reference Video Share Page** (`/share/brief/[token]`) via `museon brief create`.

## Operating Rules & Cost Guardrails

1. **Telemetry Attribution**: Pass `--skill video-teardown-to-blueprint` on EVERY `museon` CLI call (or `skill_name: "video-teardown-to-blueprint"` on MCP tools).
2. **Mandatory Cost Check & 24h Cache Leverage**:
   - `reverse.video` costs **2 credits per started minute** of the video (a 45-second video is 2, a 3-minute video is 6) and takes videos up to **10 minutes**; `reverse.image` costs **2 credits**; **24-hour URL cache hit costs 0 credits**!
   - `brief.create` costs **0 credits**.
   - **ALWAYS** run `--dry-run` (or `dry_run: true` in `ugc_reverse_media`) BEFORE executing a reverse job so you see whether it is a 0-credit cache hit or what the fresh run costs for this video's length, and verify balance via `museon credits --skill video-teardown-to-blueprint` (`ugc_credits_summary`).
   - Enforce `--max-credits 20` for single teardowns (the most a 10-minute video costs) and `--max-credits 25` for multi-video batches.
3. **Strict No-Generation Boundary**: This skill produces human-shootable director blueprints and shareable Creator Briefs ONLY. NEVER invoke or promise AI video/image generation.
4. **Compliance Redline**: Every spoken variant and `onscreen_text` MUST be scrubbed against `brand.forbidden_terms` before publishing the brief.

---

## Stage 0: Load Brand Context & Dry-Run Cost Gate

### 0.1 Load Brand Context
- CLI:
  ```bash
  museon brand list --skill video-teardown-to-blueprint
  museon brand show <brand_id> --skill video-teardown-to-blueprint
  ```
- MCP: `ugc_brand_list` -> `ugc_brand_get`.
- Lock in:
  - `selling_points` (must map directly into proof beats)
  - `forbidden_terms` (hard zero-tolerance scrub list)
  - `tone_notes` (e.g., candid peer review vs authoritative founder vs energetic TikTok native)
  - Target platform & aspect ratio (`tiktok`, `instagram`, `youtube` Shorts, `xiaohongshu`, `douyin`, `bilibili` — typically `9:16` vertical, or `16:9` for Bilibili/YouTube long-form, `3:4` for Xiaohongshu cover/图文).

### 0.2 Mandatory Dry-Run & Cache Check
- `museon reverse` reads the video file itself: pass a direct https link to the file (mp4, mov or webm) or a local file. A post page link (TikTok, Instagram, YouTube, Xiaohongshu) is refused with `VIDEO_LENGTH_UNREADABLE` at no cost, so ask the user for the file or have them download it first.
- CLI:
  ```bash
  # Video teardown dry-run (checks 24h URL cache + estimated credits)
  museon reverse "<media_url>" --type video --dry-run --skill video-teardown-to-blueprint

  # Or for static/carousel teardowns (e.g., Xiaohongshu 图文 / Instagram Carousel):
  museon reverse "<media_url>" --type image --dry-run --skill video-teardown-to-blueprint
  ```
- MCP: `ugc_reverse_media` with `{ "media_url": "<media_url>", "media_type": "video", "dry_run": true }`.
- Confirm: if `cache_hit: true`, cost is **0 credits**; if fresh, confirm `estimated_credits` (2 per started minute for a video, 2 for an image) is within `--max-credits`.

---

## Stage 1: Execute Reverse Teardown

- CLI:
  ```bash
  museon reverse "<media_url>" --type video --max-credits 20 --skill video-teardown-to-blueprint
  ```
- MCP: `ugc_reverse_media` (`dry_run: false`, `max_credits: 20`). If resuming or inspecting an earlier teardown, call `ugc_reverse_get` with `reverse_id`.
- Capture the returned `reverse_id`, `reference_video_url`, `reference_poster_url`, `reference_duration_sec`, keyframes, transcript, and scene segments.

---

## Stage 2: Senior Director 6-Layer Structure Audit

Before rewriting a single line of copy, audit **why** the reference creative converts across 6 concrete layers:

1. **0–3s Scroll-Stop Hook**:
   - Identify the exact visual pattern interrupt (movement in first 0.5s, macro texture, split-screen problem, unexpected prop) AND spoken tension hook.
   - Measure **Time-to-Product / Time-to-Problem**: top-converting UGC shows the problem or product hero within **≤ 1.5 seconds**.
2. **Visual Pacing & Cut Density**:
   - Compute Average Shot Length (ASL) and visual reset cadence (e.g., A-roll talking head -> B-roll over-the-shoulder -> macro proof -> reaction close-up every 2–3.5 seconds).
3. **Persuasion Architecture**:
   - Name the exact arc: *Problem -> Agitation -> Demo -> Proof -> CTA*, *Skeptic-to-Believer*, *Us-vs-Them Side-by-Side*, or *Result-First Reverse Story*.
4. **Proof & Credibility Mechanism**:
   - What proves the claim visually so the viewer doesn't need to trust words? (live timer, water/stain test, weight comparison, unfiltered skin/surface macro, real comment screenshot).
5. **Platform-Native Audio, Captions & Safe Zones**:
   - **Overseas (`tiktok`, `instagram`, `youtube`)**: Native bold center-upper captions avoiding right-rail buttons and bottom 20% description zone; crisp conversational cadence without robotic ad voice.
   - **Domestic (`xiaohongshu`, `douyin`, `bilibili`)**: High-contrast top title banner + punchy 花字 (dynamic callout stickers) on pain points; keep bottom subtitle clearance for Douyin/XHS UI chrome; fast first-frame cover frame hook on Xiaohongshu/Bilibili.
6. **CTA & Friction Removal**:
   - Note how the close handles final buying hesitation (guarantee, easy setup, price comparison, soft native curiosity CTA vs direct shop cart cue).

---

## Stage 3: Brand Context Injection & Modular Segment Blueprint

Translate the reference skeleton into an original, brand-native shooting blueprint (never copy competitor wording verbatim—steal the *structure and pacing*, rebuild the *substance* around our brand):

1. **Segment Map (`segments[]`)**:
   Break the timeline into 4–7 crisp segments (`role`: `hook`, `problem`, `demo`, `proof`, `objection_handle`, `cta`), each containing:
   - `id`, `start_sec`, `end_sec`, `label`, `role`
   - `spoken_variants`: Provide **2–3 A/B/C spoken variants on Segment 1 (`hook`)** so the creator records 3 testable openings in a single shoot (huge paid-social ROI!); 1–2 crisp variants on body/CTA segments.
   - `visual_direction`: Concrete camera angle, framing, hand movement, lighting, and cut timing (e.g., *"Handheld macro close-up at 0.0s comparing bulky old device vs sleek hero product; cut at 1.2s to one-hand operation"*).
   - `onscreen_text`: Sound-off scannable headline (≤ 8 English words or ≤ 12 Chinese characters).
   - `keyframe_url`: Carry forward reference keyframe URL from the teardown when available.
   - `do_items` & `dont_items`: Concrete director coaching (e.g., Do: *"Keep product in frame within 0.8s; speak at brisk natural pace"*; Don't: *"No 'Hey guys welcome back' intro; no cluttered background"*).
2. **Mandatory Compliance Scrub**:
   - Verify EVERY `spoken_variants[].text`, `onscreen_text`, and `notes` field has **ZERO** occurrences (exact or paraphrased) of `brand.forbidden_terms`.
3. **Production Delivery Notes (`notes`)**:
   - Specify raw deliverable specs (e.g., `1080x1920 60fps, clean uncaptioned version + native captioned cut, raw hook A/B/C takes, Spark Ads / Dou+ authorization readiness`).

---

## Stage 4: Publish Live Creator Brief Share Page (`museon brief create`)

Save the structured blueprint as a brief (`0 credits`). It is private until shared; sharing makes it readable by anyone with the link, so ask the user first:

- CLI:
  ```bash
  museon brief create \
    --brand <brand_id> \
    --reverse <reverse_id> \
    --platform <platform> \
    --title "<Concise Shoot Title>" \
    --from-json <brief_payload.json> \
    --skill video-teardown-to-blueprint
  ```
  (Verify/inspect anytime with `museon brief show <brief_id> --skill video-teardown-to-blueprint`.)
  After the user agrees to share it: `museon brief share <brief_id> --yes --skill video-teardown-to-blueprint` (undo with `museon brief unshare <brief_id>`).
- MCP: `ugc_brief_create` with full contract fields (`title`, `subtitle`, `brand_id`, `reverse_id`, `platform`, `aspect_ratio`, `reference_video_url`, `reference_poster_url`, `reference_duration_sec`, `selling_points`, `forbidden_terms`, `segments`, `notes`, `is_public: true`), and `ugc_brief_get` to inspect if needed.
- Once shared, **highlight the live shareable URL** (`/share/brief/<share_token>`) at the very top of your response; if the user kept it private, say so and give the `museon brief share` command instead.

---

## Graceful Degradation & Platform Fetch Failures

- If `museon reverse` cannot read the reference (a post page link instead of the file, or a file that is **geo-blocked, private, deleted, or rate-limited**):
  1. Surface the exact error code and `suggested_action` immediately—do NOT hallucinate timestamps, transcript lines, or unseen visual cuts.
  2. Offer 2 clean fallbacks:
     - Ask the user for a direct https link to the video file (mp4, mov or webm) or the downloaded local file. A mirror on another platform does not help: its post page link is refused too.
     - If the user has keyframe screenshots or Xiaohongshu carousel images, run an image teardown instead (`museon reverse "<image_url>" --type image --dry-run --skill video-teardown-to-blueprint`, 2 credits) and still publish a clean Creator Brief via `museon brief create`.

---

## Deliverable Template

```markdown
# Creator Shooting Blueprint — <Title>

> **Live Shareable Creator Brief URL**: `<base_url>/share/brief/<share_token>`
> *(Send this single link directly to creators—includes synced reference video, timecoded shot list, A/B hooks, and forbidden-term guardrails.)*

- **Brand**: <Brand Name> | **Platform**: `<platform>` (`<aspect_ratio>`) | **Target Duration**: `<X>s`
- **Reverse ID**: `<reverse_id>` | **Cache Hit**: `<Yes (0 credits) / No (<credits charged>)>`
- **Forbidden Terms Compliance**: `PASS` (Blocked: `<brand.forbidden_terms>`)

## 1. Why the Reference Works (6-Layer Director Audit)
- **0–3s Hook Mechanic**: <Exact visual + spoken scroll-stop>
- **Pacing & Cut Density**: <ASL & shot transitions>
- **Persuasion Arc & Proof Anchor**: <How skepticism is defeated visually>
- **Platform Safe-Zone & Audio Notes**: <Overseas vs Domestic native adjustments>

## 2. Timecoded Shooting Script & Shot List

| Time | Role | On-Screen Text (OST) | Spoken Script (A/B Variants) | Visual Direction | Do / Don't |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 0.0–3.0s | `hook` | `<Short punchy OST>` | **A (Pain)**: `"..."`<br>**B (Contrarian)**: `"..."` | <Camera angle, action, cut timing> | **Do**: ...<br>**Don't**: ... |
| 3.0–8.5s | `problem` | `...` | `"..."` | `...` | ... |
| 8.5–17.0s | `demo` | `...` | `"..."` | `...` | ... |
| 17.0–24.0s | `proof` | `...` | `"..."` | `...` | ... |
| 24.0–28.5s | `cta` | `...` | `"..."` | `...` | ... |

## 3. Production & Delivery Specs
- <Resolution, frame rate, clean/no-subtitle master + captioned export, modular hook takes, paid-boost authorization code>

## Recommended Next Actions
1. Need 3 extra opening hook variants for paid testing? Run **hook-remix-for-brand** (`0 credits`)
2. Ready to track creators filming this brief? Monitor live posts via **campaign-health-digest**
```
