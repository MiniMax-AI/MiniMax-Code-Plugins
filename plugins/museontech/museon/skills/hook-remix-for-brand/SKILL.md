---
name: hook-remix-for-brand
description: Search Museon's library of analysed UGC posts for openings that work, study their breakdown, and rewrite 3 concrete brand-safe A/B/C 0-3s spoken, visual, and on-screen-text hooks across overseas (TikTok, Instagram, YouTube) and domestic (Xiaohongshu, Douyin, Bilibili) markets with zero media generation.
---

# Hook Remix for Brand (高转化 Hook 套壳改写)

In both organic short-form video and paid UGC (TikTok Spark Ads, Meta Reels, Douyin Dou+, Xiaohongshu 聚光), **~70% of creative performance variance happens in the first 3 seconds** (Thumbstop Rate / 3-second Hold Rate). Recording **one** core video body paired with **3 modular 0–3s hooks (A/B/C)** triples creative testing velocity at almost zero marginal creator cost. This skill pulls proven opening structures from Museon's Format library, links the original posts for your creators, and rewrites razor-sharp, brand-compliant 0–3s hooks.

## Operating Rules & Cost Guardrails

1. **Telemetry Attribution**: Pass `--skill hook-remix-for-brand` on EVERY `museon` CLI call (or `skill_name: "hook-remix-for-brand"` on MCP tools).
2. **Credits Budget**:
   - `formats.search` / `formats.show` = **0 credits**
   - `brief.create` = **0 credits**
   - Verify account status with `museon credits --skill hook-remix-for-brand` (`ugc_credits_summary`). If the user also asks to combine this with an upstream `research` or `reverse` lookup, ALWAYS enforce `--dry-run` and `--max-credits 15` before any paid call.
3. **Strict No-Generation Boundary**: Deliver human-shootable scripts, visual shooting directions, on-screen text specs, and links to the reference posts ONLY. NEVER invoke or promise AI video/image generation.
4. **Zero Forbidden Terms**: Every single word in every A/B/C hook (both spoken script and on-screen text) MUST pass a strict check against `brand.forbidden_terms` and platform ad policies.

---

## Stage 0: Load Brand Context & Awareness-Level Strategy

1. Load Brand Context:
   - CLI: `museon brand list --skill hook-remix-for-brand` -> `museon brand show <brand_id> --skill hook-remix-for-brand`
   - MCP: `ugc_brand_list` -> `ugc_brand_get`
2. Extract:
   - `selling_points` (pick 1 sharp hero proof per hook—never cram 4 USPs into 3 seconds!)
   - `forbidden_terms` (mandatory redline scrub list)
   - `tone_notes` & `category`
   - Target platform: overseas (`tiktok`, `instagram`, `youtube`) or domestic (`xiaohongshu`, `douyin`, `bilibili`)
3. Match **Buyer Awareness Level** to the 7 canonical Museon `hook_types`:
   - **Cold / Unaware Traffic**: `visual_shock`, `story_open`
   - **Problem-Aware Traffic**: `pain_point`, `contrarian`
   - **Solution / Competitor-Aware Traffic**: `comparison`, `result_first`, `social_proof`

---

## Stage 1: Find Reference Openings (`museon formats search`)

Search with **2–3 different keywords** (the category, the core pain, the promised result) so your final A/B/C test matrix tests genuinely different psychological triggers rather than 3 rewordings of the same line. Sort each candidate into one of the 7 `hook_types` yourself from its `hook_name` and `opening`:

- CLI:
  ```bash
  museon formats search "<category keyword>" --since 90d --sort outlier --limit 20 --skill hook-remix-for-brand
  museon formats search "<core pain keyword>" --since 90d --sort outlier --limit 20 --skill hook-remix-for-brand
  museon formats search "<promised result keyword>" --since 90d --sort outlier --limit 20 --skill hook-remix-for-brand
  ```
- MCP: `ugc_formats_search` (`query`, `since_days`, `sort`, `limit`).
- The library holds Instagram posts. For the other platforms take the structure and adapt its pacing and language.
- Select **Top 2–3 Reference Openings** that cover different `hook_types`, are shootable on an SMB smartphone budget, and fit our SKU structurally.

---

## Stage 2: Read Each Breakdown (`museon formats show`)

- CLI:
  ```bash
  museon formats show <format_id_1> --skill hook-remix-for-brand
  museon formats show <format_id_2> --skill hook-remix-for-brand
  ```
- MCP: `ugc_formats_search` with `format_id`.
- Use `three_second_description`, `opening.on_screen_text`, `opening.audio_and_speech` and `recreation.must_preserve`. There is no video file to download: give creators the `permalink` to watch.
- Extract the **0.0s–3.0s 3-Track Skeleton**:
  1. **Visual Beat (0.0s–1.5s)**: Exact motion/frame disruption that stops the thumb before audio even registers.
  2. **Spoken Cadence**: Strict breath/word budget—**≤ 12–15 English words** or **≤ 18–22 Chinese characters** so the hook completes cleanly inside 3.0 seconds without rushing.
  3. **On-Screen Text (OST)**: **≤ 6–8 English words** or **≤ 10 Chinese characters**, engineered for sound-off scrolling inside safe zones.

---

## Stage 3: Rewrite 3 Brand-Native A/B/C Modular Hooks

For the target campaign/product, craft **3 concrete, shoot-ready 0–3s variants** anchored to the selected winning structures:

- **Variant A — Direct Pain / Utility (`pain_point` / `result_first`)**:
  Calls out the exact buyer frustration + flashes visual relief within 1.5s.
- **Variant B — Contrarian / Pattern Interrupt (`contrarian` / `visual_shock`)**:
  Breaks an ingrained habit or category myth (`"Stop doing X..."` / `"别再这样用..."`) paired with an unexpected visual action.
- **Variant C — Proof / Side-by-Side Contrast (`comparison` / `social_proof`)**:
  Immediate visual contrast (old messy method vs brand hero, or real social proof trigger) at frame `0.0s`.

### Mandatory Quality & Localization Rules
1. **Native Cultural Register (Never Machine-Translate!)**:
   - **TikTok / Instagram Reels / YouTube Shorts**: Natural first-person peer tone (`"Nobody talks about..."`, `"I wasted $200 before realizing..."`, `"POV: you finally fixed..."`).
   - **Xiaohongshu (`xiaohongshu`)**: Candid peer-sharing tone (`"姐妹们听劝，别再..."`, `"实话实说，用了两周..."`, `"早八人真的相见恨晚"`).
   - **Douyin (`douyin`)**: Crisp, high-energy value-first punch (`"别再花冤枉钱买..."`, `"3秒看懂为什么都换了它"`).
   - **Bilibili (`bilibili`)**: Skeptical, evidence-first test framing (`"花真金白银测了5款，直接说结论..."`).
2. **Forbidden Terms Audit**:
   - Cross-check EVERY word of Variant A, B, and C (Spoken + OST) against `brand.forbidden_terms` and platform ad policies.
   - Explicitly list what forbidden terms were checked and confirm `0 violations`.
3. **Shoot-Once Modularity**:
   - Ensure all 3 hooks cleanly bridge into the **exact same 3.0s transition sentence** so a creator films 3 hooks + 1 body in a single 20-minute session!

---

## Stage 4: Optional Bundle into Shareable Creator Brief (`museon brief create`)

If the user wants to hand these hooks directly to creators (or attach them to an existing body script):
- CLI:
  ```bash
  museon brief create \
    --brand <brand_id> \
    --platform <platform> \
    --title "<Brand> Modular A/B/C Hook Test Brief" \
    --from-json <hook_brief_payload.json> \
    --skill hook-remix-for-brand
  ```
  The brief is private until shared. After the user agrees that anyone with the link may read it: `museon brief share <brief_id> --yes --skill hook-remix-for-brand`.
- MCP: `ugc_brief_create` — put Variants A/B/C into `segments[0].spoken_variants` (`start_sec: 0`, `end_sec: 3`, `role: "hook"`), attach `selling_points` and `forbidden_terms`, and return the live **`/share/brief/<share_token>`** URL!

---

## Graceful Degradation & Sparse Hook Results

- If `museon formats search` returns sparse or zero hits for an ultra-niche category:
  1. Broaden the search query to the parent category or problem archetype (e.g., `"acne serum"` -> `"skincare routine"`, `"portable espresso maker"` -> `"desk setup"`), or drop `--since`.
  2. Pull a proven structure from a neighbouring category and explicitly mark **`Cross-Category Structural Adaptation`** in the deliverable.
- If the call answers `FORMATS_NOT_AVAILABLE` or is rate-limited, say so and write the variants from brand context alone, marked **`No Reference Opening`**.

---

## Deliverable Template

```markdown
# Modular 0–3s Hook Remix Pack — <Brand Name>

- **Brand Context**: <Brand> (<Category>) | **Target Platform**: `<platform>`
- **Credits Spent**: `0 credits` (Format Library + Optional Brief)
- **Reference Openings**:
  - `<format_id_1>` (`<hook_type>`) -> `<permalink>`
  - `<format_id_2>` (`<hook_type>`) -> `<permalink>`
- **Optional Live Brief Share URL**: `<base_url>/share/brief/<share_token>` *(if created)*

## Modular A/B/C 0–3s Hook Cards (Film All 3 + 1 Shared Body)

### Variant A — <Angle Name> (`<hook_type>`, Based on `<format_id_1>`)
- **Spoken Line (0.0–3.0s)**: `"<Native brand-safe spoken line, ≤15 EN words / ≤22 ZH chars>"`
- **Visual Direction (0.0–3.0s)**: <Exact opening frame, hand motion, prop/product timing, cut at 1.2s>
- **On-Screen Text (OST)**: `<≤8 EN words / ≤10 ZH chars, safe-zone placement>`
- **Director Do / Don't**: **Do**: <...> | **Don't**: <...>

### Variant B — <Angle Name> (`<hook_type>`, Based on `<format_id_2>`)
- **Spoken Line (0.0–3.0s)**: `"<...>"`
- **Visual Direction (0.0–3.0s)**: <...>
- **On-Screen Text (OST)**: `<...>`
- **Director Do / Don't**: **Do**: <...> | **Don't**: <...>

### Variant C — <Angle Name> (`<hook_type>`, Based on `<format_id_3 or cross-structure>`)
- **Spoken Line (0.0–3.0s)**: `"<...>"`
- **Visual Direction (0.0–3.0s)**: <...>
- **On-Screen Text (OST)**: `<...>`
- **Director Do / Don't**: **Do**: <...> | **Don't**: <...>

## Shared 3.0s Bridge Into Video Body
- **Bridge Line (3.0–4.5s)**: `"<Single smooth transition line all 3 hooks cut cleanly into>"`

## Forbidden Terms & Compliance Audit
- **Checked Against `brand.forbidden_terms`**: `<term1>, <term2>, ...` -> **`PASS` (0 Violations)**
- **Platform Policy Check**: `PASS` (No absolute superlatives, no unverified clinical claims)

## Recommended Next Actions
1. Bundle these 3 hooks into a live Creator Brief page via `museon brief create --skill hook-remix-for-brand` (0 credits)
2. Need a full 30s body blueprint from a winning video? Run **video-teardown-to-blueprint**
```
