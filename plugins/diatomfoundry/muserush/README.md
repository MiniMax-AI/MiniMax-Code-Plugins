# MuseRush (`diatomfoundry/muserush`)

![MuseRush logo](./assets/icon.png)

Portable Agent Plugin (Agent Plugins 1.0) for **MuseRush** ([`www.muserush.net`](https://www.muserush.net/)), connecting filmmakers, animators, designers, musicians, writers, game creators, and AI-assisted artists to **21 source-verified, read-only MCP tools** and **4 focused creator skills**.

## What Problem It Solves

Creative competitions, film festivals, grants, artist residencies, and winning AI-assisted production workflows change constantly, and official AI-use rules are often buried or ambiguous. MuseRush provides a primary-source verified, read-only lookup layer across four core creator workflows:

1. **Global Contests & Open Calls (`contest-opportunity-radar`)**: Search open competitions, film festivals, grants, and residencies with verified deadlines, entry fees, prizes, past winners, and explicit official AI-use policies (`unknown` is never coerced into "AI allowed").
2. **Award-Winning Production Workflows (`winning-workflows-radar`)**: Inspect documented tool chains behind winning works and creator agent pipelines, broken down into five reproducible production stages.
3. **Pre-Submission Mock Jury & Entry Check (`mock-jury-entry-check`)**: Run structured Entry Checks against verified contest rules and generate multi-perspective Mock Jury scaffolds executed locally by your own agent (**zero server-side AI inference on MuseRush**).
4. **Daily Radar Signals (`daily-creative-radar`)**: Follow dated global creative inspiration picks, creator trends, and curated signal sources.

## Setup (User-Supplied API Key)

This plugin connects to MuseRush's remote Streamable HTTP MCP server (`https://www.muserush.net/mcp`) using a user-supplied read-only Bearer API key (`mcp:read`). **No credentials are embedded in this package.**

1. Create a free MuseRush account at [`https://www.muserush.net/account/`](https://www.muserush.net/account/) (no credit card required).
2. Generate a read-only API key on your account page.
3. Export `MUSERUSH_API_KEY` in your local environment before launching MiniMax Code (without the `Bearer ` prefix; `mcp.json` injects `Authorization: Bearer ${MUSERUSH_API_KEY}`):
   ```bash
   export MUSERUSH_API_KEY="<your-muserush-api-key>"
   ```
4. Verify connectivity without spending quota by calling `muserush_playbook` with `{"topic": "overview"}`.

## Example Prompts & Expected Results

### 1. Find Open Contests & Check AI Rules
- **Prompt**: `"Find open global film, AI short, and design contests closing within 30 days, sorted by deadline, with entry fees, prizes, and official AI rules."`
- **Expected result**: Calls `get_deadlines` / `search_opportunities` (and `check_ai_policy` for top matches), returning a Sprint / Core / Exposure table with exact `deadline`, separate `rules_verified_at` date, fee, official URL, and explicit AI-use policy status.

### 2. Study Award-Winning Production Workflows
- **Prompt**: `"Show 2 award-winning creator production workflows using video or audio AI tools and break down their pipeline from concept to final cut."`
- **Expected result**: Calls `get_workflows` (and optionally `get_winners` / `get_agent_usecases`), returning a five-stage pipeline breakdown with source links and adaptation steps.

### 3. Pre-Submission Entry Check & Mock Jury
- **Prompt**: `"I made a 3-minute animated short about a lighthouse keeper using Runway and Suno. Check its eligibility for a target festival and run a Mock Jury critique."`
- **Expected result**: Calls `search_opportunities`, `check_ai_policy` / `entry_check`, and `mock_jury`, then executes the multi-perspective jury scaffold directly in MiniMax Code—stating `input_coverage` honestly, surfacing flaws first, and listing the Top 3 prioritized revisions.

### 4. Daily Radar Signals
- **Prompt**: `"Summarize today's MuseRush Daily Radar picks and highlight the most actionable creative signals."`
- **Expected result**: Calls `get_daily_picks`, returning the latest dated edition (`edition_date`), separated factual summaries with clickable primary citations, editorial takeaways, and the dated web link `https://www.muserush.net/daily/`.

## Disclosures (Dependencies, Accounts, Pricing, Platforms & Network)

- **Required local executables / runtimes**: None (pure remote Streamable HTTP MCP + Markdown skills; zero local binaries, installers, or lifecycle hooks).
- **Supported platforms**: macOS, Linux, and Windows (any platform running MiniMax Code with HTTPS outbound access).
- **Accounts & pricing**:
  - Public website (`https://www.muserush.net/`, 6 languages): 100% free, no login required.
  - Hosted MCP Free plan: **$0/month**, no credit card, **60 calls/month** (resets monthly on signup date), up to 10 results/call, latest Daily Radar edition, 12 general format Mock Jury panels, and zero-quota `muserush_playbook`.
  - Optional Pro plan: **$9.90/month** auto-renew or **$99/year** (tax included), 3,000 calls/month, up to 25 results/call, full Daily Radar archive, and contest-specific Mock Jury panels. See [`https://www.muserush.net/pricing/`](https://www.muserush.net/pricing/).
- **Network destinations & data handling**:
  - Sole remote endpoint: `https://www.muserush.net/mcp` (HTTPS only, strictly read-only scope `mcp:read`).
  - Only the user's explicit tool call parameters and `Authorization: Bearer ${MUSERUSH_API_KEY}` header are sent to `https://www.muserush.net/mcp`.
  - Zero background telemetry, zero third-party writes/submissions/payments, and zero server-side AI inference on user drafts.
  - Privacy Policy: [`https://www.muserush.net/privacy/`](https://www.muserush.net/privacy/) · Terms: [`https://www.muserush.net/terms/`](https://www.muserush.net/terms/) · Support: `support@muserush.net` / [`https://www.muserush.net/faq/`](https://www.muserush.net/faq/).

## License

MIT — see [`LICENSE`](./LICENSE).
