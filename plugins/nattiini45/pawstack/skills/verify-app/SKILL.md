---
name: verify-app
description: Load to prove done on the real user path. Drive the shipped thing, check the check with a planted failure, keep it as a repo verify step.
---
<!-- AUTO-GENERATED from skills/verify-app/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT) and gstack (MIT). Licence notices: THIRD_PARTY.md at the repo root. -->
# Verify app
1. Name the user path and the artifact class. Runtime: the shipped or live build on the owner's browser, device and form factor. Docs: rendered, links checked. Config or data: applied state read back, plus the rollback.
2. Look for the repo's verify skill or script first (`.agents/skills/verify-*`, `scripts/verify*`, CI end-to-end jobs). None: write one the first time it works and commit it (E7). Agent-driven E2E for web or mobile: e2e (github.com/e2e-inc/e2e@ef4aa3a254ea4db9373f9946fc4aa293722d3496, Apache-2.0; spends model calls, `paid-spend`, ops-and-platform pack); adding it is the owner's call.
3. Drive the real thing: at least one unmocked end-to-end slice under real runtime defaults. Name every stand-in (mocks, emulator, debug build, CI subset, judge score) and what it cannot show.
4. Check the check. Feed it one input that must fail and read the failure. Fixtures use real bytes (colour codes, CRLF, encoding). A parser that matches nothing exits non-zero; cross-check a count a second way; "0 of 0" proves nothing; an exact expected number is a reason to look again.
5. Capture evidence a reviewer can open: PNG or MP4 at real resolution, logs, exit codes, test counts. Copy it to the repo's evidence path before scratch is deleted.
6. Fix loop: red first, one change per round. Two reverts on one idea: stop and use `diagnose`.
7. A thread that did not write the change runs the final check.
8. Record the result in a run receipt (`templates/run-receipt.json`).

**Overlaps.** Automated Playwright web UI checks before visual review are `ui-gate` (web-ui pack); owner visual/audio approval ratchets are `look-change`.

**Reply:** path and artifact checked, stand-ins named, the planted failure and how it failed, evidence paths, the verifier and whether they authored the change.
