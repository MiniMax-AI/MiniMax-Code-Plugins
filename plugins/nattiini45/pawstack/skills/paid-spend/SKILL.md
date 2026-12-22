---
name: paid-spend
description: Load before paid API calls or metered compute. Cap on file first, estimate, ask once with the numbers, pilot one, keep the ledger.
---
<!-- AUTO-GENERATED from skills/paid-spend/SKILL.md — do not edit directly -->
# Paid spend
1. Read the balance and the owner's cap for this project from `.pawstack/spend.json` (E17). No cap on file: ask for one before the first call.
2. Estimate per call (provider estimate, CI minutes per run, tokens per agent). Pick the smallest size, length and count that covers what the user will see.
3. Ask once with ask_user and the numbers: count × cost, balance after, what it buys. The go covers that batch only.
4. Pilot one, check it on the real build, then run the rest.
5. Log each call in the ledger (id, what, cost) and report spend against the cap at each step. Keep a provenance sidecar per generated asset (job id, provider, model, prompt, parameters, cost) in a private store outside served and packaged folders, keyed by asset path or hash: a prompt can hold a brief that was never meant to ship. Beside the asset only for private working files, never in a public or shipped asset folder.
6. Quota, credit or rate-limit error: classify it (invalid key, exhausted plan, transient limit, model unavailable). An exhausted plan is not transient. Stop: no retry loop, and no model, provider or account switch without the owner. Report the reset time.
7. Metered fallbacks come last, in an explicit order the owner set. Auxiliary and vision routes spend the same quota.

**Reply:** ledger delta, balance read back, what is left of the cap, any limit hit and its reset time.
