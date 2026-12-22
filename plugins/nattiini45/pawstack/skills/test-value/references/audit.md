<!-- Adapted from test-value (MIT), github.com/tt-a1i/archify at fdca69d. Licence notice: NOTICE.md in this skill's folder. -->
# Auditing a suite
Read-only until the owner asks for changes. The goal is cheaper feedback with the same protection, not fewer tests.

1. **Map the cost.** Record the base commit, uncommitted changes, test entry points and CI selection rules. Reuse current logs before measuring again. Group tests by what they protect (core behaviour, shared rules, entry-point wiring, browser or OS, file and process safety, packaging, generated output) and name the groups you did not read.
2. **Count every cost:** run time, false-alarm triage, fixture upkeep, refactors blocked, flaky reruns, contention. No past failures does not mean low value; a rare corruption can justify a slow test.
3. **Pick candidates from evidence:** measured bottlenecks, repeated false alarms, friction in current work. No deletion quota, coverage target or universal time limit. In sharded CI, split the few files that dominate the tail before adding shards.
4. **Record each real cut** in the PR text: the measured burden; the mistake the test caught and through which path; the change (delete, merge, rewritten assertion, shared fixture, moved to a slower tier); the surviving check and the combinations no longer run; commands, results and timings.
5. **Run by risk.** Every change: core behaviour and affected regressions. Shared code: its consumers and integrations. Platform-sensitive edits: real browsers, operating systems, packaging. Infra changes, unclear impact, releases: the full suite. A platform matrix shrinks only while a native smoke stays required. Branch protection and release gates stay as they are unless the owner changes them.
6. **One group at a time:** change, verify, then the next. A selector that cannot classify a file runs it; an unknown never turns into a skip.
7. **Close** with candidates changed, kept and awaiting evidence. Timings compare like with like (runtime, cache, machine load), with runner start-up and setup subtracted before projecting CI gains.
