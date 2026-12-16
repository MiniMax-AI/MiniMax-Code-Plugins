---
name: mock-jury-entry-check
description: Run a pre-submission Entry Check against verified contest rules and execute a structured multi-perspective Mock Jury critique locally in your agent to surface weak spots and prioritized revisions before submitting a creative work.
---

# Pre-Submission Mock Jury & Entry Check

Use this skill when a creator has a concept, script, rough cut, track, visual series, or prototype and wants a pre-submission eligibility check plus candid jury-style critique before entering a contest or festival.

## Workflow

1. **Verify target contest rules first**:
   - If the user named a festival without an ID, call `search_opportunities` to resolve the exact `opportunity_id`.
   - Call `check_ai_policy` to inspect official AI rules, `rules_verified_at`, and primary source links.
   - Call `entry_check` (when available on the user's tier) to evaluate eligibility, region, premiere restrictions, disclosure requirements, and concrete fixes.
   - Optionally call `get_winners` to calibrate taste against past winners.
2. **Pull and run the Mock Jury review scaffold**:
   - Call `mock_jury` with `concept`, `format`, `tools`, optional `script`, and `contest_id` (Pro) or `mode: "general"` (Free includes 12 general format panels).
   - Execute the returned `scaffold`, weighted criteria, and juror personas **directly in this agent**—MuseRush runs zero LLM inference on its servers.
   - For iterative cut polishing, consult zero-quota `muserush_playbook({"topic":"iterative_cut_doctor"})`.
3. **Deliver an honest two-part review**:
   - **Part 1 — Rules Pre-Check**: Pass / Needs Disclosure or Material / Risk / Unknown (`unknown` is never treated as allowed), with `rules_verified_at` and official URLs.
   - **Part 2 — Multi-Perspective Mock Jury**: State `input_coverage` and `not_provided` honestly, lead with real flaws from each juror persona, and end with **Top 3 Prioritized Revisions** ranked by festival impact vs. effort.

## Guardrails

- Explicitly disclose that Mock Jury is a simulated multi-perspective critique run by the user's own AI model—never official contest judges and never a binding eligibility ruling.
- Official organizer rules always govern.
