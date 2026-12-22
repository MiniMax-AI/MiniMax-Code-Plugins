---
name: ship-deploy
description: Manual-only. Load before deploying, releasing, or pushing migrations. Rollback line first, diff against what runs, gate the exact head, prove it live.
---
<!-- AUTO-GENERATED from skills/ship-deploy/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT) and gstack (MIT). Licence notices: THIRD_PARTY.md at the repo root. -->
# Ship and deploy
1. Quote the owner's go for this deploy and write the rollback line first. An approved order covers its deploy and verification; ask again only if scope, cost, target, account, risk or a fact changed.
2. Read the running release; never infer it from the last deploy note. Diff new against running: version and build code, prod against debug flags, config, migrations, privacy and legal URLs, companion overlays.
3. Migrations: list remote history against local files and dry-run first (`db-change` skill). Code that needs a migration ships after the migration is live.
4. Gate the exact head: the full suite with a non-zero test count (zero tests run is not green), python -B "~/.minimax/plugins/pawstack/hooks/shims/cli_gate.py" pre-pr (includes the gate-integrity scan), and a run receipt from `templates/run-receipt.json` (revision, artifact hash, expected postcondition, actual read-back, probe source, timestamp, per-task status). A failed or skipped required task blocks.
5. Deploy from a reproducible clone at the receipt's SHA. A shared server deploys through whoever owns it (lead agent). Health-check each changed component; preserve data volumes.
6. A thread that did not write the change runs one real user action that must work and one that must fail on the live thing, and reads the served bundle or live route back. A command that "succeeded" is not a read.
7. A finished release artifact is a delivery event even with no decision owed: report path, hash, version, ABI and signature where relevant, install-only or launch-smoked.

**Reply:** rollback line, approval used, what ran live at which SHA, the two results with where you read them, artifact provenance, what is still open.
