---
name: heavy-run
description: Load before heavy builds, suites or renders. One heavy job per machine, matched toolchain, background with a hard stop, stop what you start.
---
<!-- AUTO-GENERATED from skills/heavy-run/SKILL.md — do not edit directly -->
# Heavy run
1. Check what else runs on the machine (the project's lock or status command, other sessions' builds, emulators). One heavy job at a time; wait for the other, don't start alongside it.
2. Use the repo's build or test script and read its known-traps list first. No script yet: write one the first time it works and commit it.
3. Match the toolchain CI or the remote builder uses (runtime versions, scanners, lockfile).
4. Isolate what you use: your own database container on a free loopback port with synthetic credentials, never another session's.
5. Run it in the background with a hard stop. Wake on the exit code, not on a log line.
6. Test the files you touched while working; the full suite runs once, as the final gate. A timeout under load is re-run alone before it counts as a failure.
7. On failure, change one thing per rebuild and add the trap to the list.
8. Never run load or capacity tests on a shared production host.
9. Stop what you started: runners, servers, containers, daemons, emulators.

**Reply:** what ran on which head, results, failures re-run alone, what you stopped.
