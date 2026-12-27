---
name: tear-model-test
description: Load for stateful, concurrent or sync code. Model it with Tear, run seeded action orderings against invariants, shrink failures, keep the replay as a test.
---
<!-- AUTO-GENERATED from skills/tear-model-test/SKILL.md — do not edit directly -->
<!-- Upstream tool: https://github.com/anomalyco/tear (npm @anomaly/tear, MIT). Written for pawstack; no upstream text copied. -->
# Tear model test
Use when correctness depends on history or interleaving: state machines, queues and caches, offline sync and merge, server state with several clients, Firestore-style documents written by more than one writer, check-then-act or double-claim races. A rule that holds for one input with no history is a property test, not a model test. Plain CRUD stays in the project's unit tests.

1. **Install inside the project's own setup.** TypeScript: `npm i -D @anomaly/tear` (or the repo's package manager); model tests also need Bun on PATH. Rust: `cargo install --locked --git https://github.com/anomalyco/tear tear-cli`. Optional agent skill: `npx skills add anomalyco/tear --skill tear`. `tear doctor` checks toolchains.
2. **Model the system.** Wrap the real code in a host (`open` a fresh instance, `act`, `observe` a JSON snapshot, `close`). No shadow re-implementation; mock only outside services.
3. **Define actions and invariants.** Start with 2-4 actions, 1-2 invariants and about 10 steps. Allow overlap (`concurrency: 2`) when production can interleave.
4. **Run many seeded orderings**, e.g. `npx tear test <file>.tear.ts --runs 200`. Exit codes: 0 pass, 1 counterexample, 2 inconclusive, 3 setup error. Never call 2 or 3 green.
5. **Prove it can fail.** Plant a bug, see the failure, revert, see it pass again. A test never seen red proves nothing.
6. **Read the shrunk failure.** Tear cuts it to the shortest failing steps and prints a `tpbt1_` replay token. Reproduce with `--replay <token>` before diagnosing (load `diagnose`).
7. **Keep the seed as a regression test.** Commit the replay or the pinned minimal case beside the fix and wire the run into the repo's test script. Ignore `.tear-failures/`.
8. **Grow one addition per pass** (an action, an invariant, more steps or runs, a scheduler) and report each.

**Reply:** target and why it is stateful, actions and invariants, runs and seeds, planted-bug proof, any real counterexample with its replay command, the regression test path.
