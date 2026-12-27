---
name: ops-change
description: Load before changing a service, server or config. Also user-level agent setup. Log, back up, prove safety by run, read back. Not for live outages.
---
<!-- AUTO-GENERATED from skills/ops-change/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Ops change
1. Read the last ~30 entries of the box's shared ops log and inventory what runs there. On a shared box, append a START line before long work and an END line after: time, agent, change, rollback, reference. No secrets.
2. Back up what you edit (`<file>.bak-<date>-<reason>`) and know the restore command. A backup counts once a restore was tested.
3. Find the one fact the change is safe because of, and prove it as far down this ladder as is cheap, saying where it stopped: you said so (worthless), you cited `file:line`, you walked the failure and it cannot reach, you ran a script against the real code, you reproduced it in the running system. No proof, no irreversible step.
4. Box-owner calls: migrations, decommissions, new services, firewall and SSH changes, capacity. Check sibling projects before changing machine-wide env vars or toolchains; prefer project-scoped wrappers.
5. Config: find the consuming process, active profile, scope precedence and generator first. Edit the generator, not its output.
6. Network: establish consumer path, bind address, namespace, route and protocol; probe from the consumer's side. After two falsified hypotheses, capture packets instead of mutating again. Every network call has a timeout and a retry cap.
7. Never kill by raw PID or process tree. Identify command line, parent and hosted sessions; use the approved restart path; read health and the next real request back.
8. User-level agent config goes through the host's settings tool or CLI; one out-of-workspace refusal means switch route, not retry. A broken hook or check: ask the owner to keep, fix or remove it; never invent a substitute ritual.
9. Change, read the result back, log it with its rollback, then replay the incident or check that prompted it.

**Overlaps.** Something down or broken right now goes to `incident-live` (ops-and-platform pack); this skill is for planned changes.

**Reply:** what changed, the proof rung reached, the read-back, the rollback, the ops-log line, what is still open.
