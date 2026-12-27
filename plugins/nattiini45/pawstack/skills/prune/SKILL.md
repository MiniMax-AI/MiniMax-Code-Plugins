---
name: prune
description: Manual-only. Use to delete dead code, complexity or redundant tests. Pin behaviour, cut on a branch with before/after tables; tests mode needs an owner go.
---
<!-- AUTO-GENERATED from skills/prune/SKILL.md — do not edit directly -->
<!-- Adapted from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/prune-dead, skills/prune-complexity and skills/prune-tests (three modes; no fixed targets; branch, tables and owner gate added). Licence notice: NOTICE.md in this skill's folder. -->
# Prune
Delete what earns no place, proving nothing a test or user sees changes. One mode per run: `dead`, `complexity` or `tests`. No fixed target: report what you reached and what blocks more.

**Every mode**
1. Work on a new branch from a fresh base, never the default branch. Stage by name, one commit per deletion group.
2. Pin behaviour first: record the full test run, build output and size, and for `complexity` characterisation tests at the public boundary. Re-run after each group; revert build failures, regressions in retained tests or unexpected behavioural changes, and record intended size, runtime and count changes separately.
3. Measure before and after with a tool: lines, files, dependencies, build size, cyclomatic complexity, test count, test runtime, as the mode needs.
4. Keep what only looks dead (reflection, plugin loading, public API, generated code, config read by name); list each with why.

**dead**: whatever no real entry point reaches: code, dependencies, constant flags, duplicate helpers, unused config, assets and strings. Find it with whole-program reachability, as a linker drops unused code, not by grepping names.

**complexity**: inline indirection that hides nothing, delete speculative generality, model state as discriminated unions with exhaustive matching, parse input into precise types once at the boundary. Turn on the strictest lint and type settings; fix what they flag, never suppress it. Public API that callers depend on stays (name it).

**tests**: needs an owner go per run through ask_user before any test is deleted, naming the suite and the expected cut.
- Build a full kill matrix: every mutant against every test that reaches it, every killer recorded (PIT: `fullMutationMatrix`). No tool: plant faults by hand (flip conditions, drop calls, shift bounds, return early).
- Build it twice and drop kills that differ (flaky tests). A kill is a failure the mutant causes: a failed assertion or a product exception or crash. A timeout counts only when the mutant causes it; runner or infrastructure errors never count. Record the stable baseline killed mutant IDs.
- Solve a set cover weighted by runtime to nominate candidates: keep each mutant's only killer (name it), cover the rest greedily or exactly when small, preferring the faster of two equal tests. Before deleting each candidate, identify retained tests covering its input cases and behavioural assertions; keep it when any coverage is unique or uncertain, and never rewrite candidates.
- Tests of what the tool cannot mutate (config, SQL, templates, concurrency, performance, real services) are out of scope, not redundant.
- Run the kept suite in random order and each test alone. After each deletion group, rebuild the matrix twice over the same mutants under the same stability rules and revert if any baseline killed mutant ID is missing; keep the mutation score for reporting. List surviving mutants as gaps (mark likely equivalents).
- Run `review`'s gate-integrity scan; a deleted test is reported, never hidden.
- Judging new or edited tests in a change (or a read-only suite audit) is `test-value`; this skill deletes on a branch.

**Reply:** mode, branch, commits, before/after table (plus mutation score for `tests`), what stays and why, gaps, the quoted owner go for `tests`.
