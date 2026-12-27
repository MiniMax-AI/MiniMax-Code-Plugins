---
name: incident-live
description: Load when something is down or broken right now. Declared severity, append-only timeline, recorded mitigation, verified recovery. Not for planned change.
---
<!-- AUTO-GENERATED from skills/incident-live/SKILL.md — do not edit directly -->
<!-- pawstack's own wording; adapted from oh-my-hermes (MIT), github.com/rlaope/oh-my-hermes at 9290cd3, agent-skills/omh-live-incident-response. Licence notice: NOTICE.md in this skill's folder. -->
# Live incident
For an outage that is open now (a service down, a forge refusing pushes, a gateway crash-looping). A planned change is `ops-change`; a bug with no live damage is `diagnose`. Keep the timeline with `scripts/incident_log.py` (run from this skill's folder, `--log` outside any public repo); it refuses edits, secrets, a backward clock and an early close, and holds a `<log>.lock` so concurrent responders never lose an entry.

1. **Open and declare.** `open` with the user-visible symptom, the observation behind the severity, and the commander. Solo operator: the owner commands and decides, the agent operates and keeps the log. SEV1: a core flow down or wrong for most users, or data being lost. SEV2: degraded, or down for some. SEV3: a workaround exists. Unknown reach: declare higher, lower later by a `severity` entry naming the measurement.
2. **Name the recovery signal first:** what you will read, its healthy value with unit and window, before touching anything.
3. **Log as it happens:** `add observation|action|decision`, each with who and the reason believed at the time. A correction is a new entry with `--corrects`; never edit or delete.
4. **Mitigate before fixing.** Ask what changed shortly before the onset (deploy, flag, config, migration, dependency, traffic); reverting it is the default first move, except a migration that already wrote data. Each mitigation is still a change: back up, know the rollback, read it back, as in `ops-change`. `mitigate --kind temporary` names its `--removal`.
5. **Owner calls:** data deletes, restores over live data, migrations, anything public. Page, status page and customer notice texts are `comms --state prepared` until the owner sends them; `observed` needs the returned result. Public text states only observed facts and the next update time.
6. **Recover by reading the signal,** never by inference from a mitigation: `recover` with signal, healthy value, observed value and verdict. Signal itself down: the incident stays open.
7. **Close** only on a `met` read after the last change. Temporary mitigations become follow-ups through `ops-change`; the root cause goes to `diagnose`, a repeat lesson to `session-learn`. Quote the head hash from `show` in the ops log.
8. **Hand over** across sessions with `hand-off`: severity, open mitigations, the log path and its head hash.

**Reply:** severity and why, roles, the recovery signal and last read, mitigations (temporary ones with their removal), prepared or sent comms, state (open or closed), log path and head hash, follow-ups.
