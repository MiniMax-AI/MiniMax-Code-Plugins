---
name: test-value
description: Load to judge whether a test earns its place. Which mistake fails it, does a valid refactor, what catches it already; add, reuse, merge or retire.
---
<!-- AUTO-GENERATED from skills/test-value/SKILL.md — do not edit directly -->
<!-- Adapted from test-value (MIT), github.com/tt-a1i/archify at fdca69d, and the determinism gate of e2e (Apache-2.0), github.com/e2e-inc/e2e at ef4aa3a. Licence notices: NOTICE.md in this skill's folder. -->
# Test value
A test earns its place by failing on a real mistake, passing every valid solution, and catching what no cheaper check does. Coverage and green runs are leads. Scope: changed behaviour; suite audits are read-only until asked (`references/audit.md`).

1. **Expected values come from outside the code:** a requirement, contract, worked example or real failure, never the code's own output. One agent wrote both? Look for the shared assumption.
2. **Three questions per new or changed test,** in commit/PR text:
   - Which mistake fails it, and who loses what?
   - Would a valid refactor fail it, or a better valid result? Only contract limits belong in the assertion.
   - What already catches it (test, type, lint, hook); is the extra catch worth its upkeep?
3. **Smallest move.** **Add** at the cheapest layer that shows an uncaught failure, keeping one real integration path. **Reuse** or extend a test that already fails on the mistake. **Consolidate** tests catching one mistake through one path; name the survivor. **Retire** a test whose contract ended, after checking consumers. **Keep** a test of unclear purpose; name the missing evidence. Pin properties or bounds, not internals. Copy edits and caught paths need no new test.
4. **Protected classes:** data loss, auth and trust boundaries, promised compatibility, essential accessibility, resource leaks, recovery. Loosening their checks needs a named surviving check. Skips, retries, looser tolerances or new snapshots never hide a regression.
5. **Discriminate check.** Every added test fails on the old code for the stated reason (red-first). A loosened assertion passes a valid alternative and still fails the old bad result. A cut traces the real call path to the survivor; names and coverage prove nothing. Plant faults in a temp copy.
6. **Determinism gate** for tests that wait, race or time out: wait on the asserted effect (event, promise, polled state), never a fixed sleep or frame count; fake clocks for timers; count events for incidental timing and measure a contractual rate under controlled load; timeouts sized for a loaded runner; status assertions print only safe error fields. Run each new or edited timing test 20 times in a row beside the suite; one failure means fix the root, not retry. Quarantine names its reason, stand-in check and restore condition.
7. **Prove it ran:** read the runner's count, filters and skips. Zero selected is not green. Speedups need like-for-like runs.

**Overlaps.** `tdd` writes the next failing test; `prune` deletes redundant suite tests via kill matrix on a branch; this skill judges which tests stay. None waive red-first.

**Reply:** per test: mistake caught, move, red-first or discriminate proof, 20/20 for timing tests, survivor per cut; audits list changed, kept, awaiting-evidence candidates.
