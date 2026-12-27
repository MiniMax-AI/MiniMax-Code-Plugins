---
name: decision-lock
description: Load before coding work with open owner calls. Settle what reads can answer, ask the rest one at a time, write decisions to the repo.
---
<!-- AUTO-GENERATED from skills/decision-lock/SKILL.md — do not edit directly -->
<!-- Adapted in part from gstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Decision lock
1. Read code, configs, docs and `DECISIONS.md` first. Settle every question a read or a cheap experiment answers.
2. Attack the premise: state the problem in the owner's words, who hits it, and what happens if nothing is built. Name the narrowest version that proves value.
3. List only genuine owner calls: product direction, taste, scope, irreversible tradeoffs, spend.
4. Ask one decision per question with ask_user: options named by who does what, your pick first, evidence, risk, ids glossed. Resolve dependencies before the next question. Do not defer open items into code.
5. Write the locked decisions verbatim and dated into `DECISIONS.md` (or the brief), and reconcile stale contradictions in existing docs before coding.
6. Handing off to a fresh session: commit a clean branch naming the decision file and the first failing check.

**Overlaps.** Breaking a stuck or costly premise goes to `first-principles`; comparing module shapes and state ownership goes to `architect`; this skill locks open owner calls in `DECISIONS.md`.

**Reply:** decisions locked (count and file), stale docs reconciled, the starting check.
