---
name: db-change
description: Load before a hosted database schema change. Migration file in the repo, local proof in a rolled-back transaction, owner-named apply, read back.
---
<!-- AUTO-GENERATED from skills/db-change/SKILL.md — do not edit directly -->
# Database change
1. Fetch and fast-forward the checkout; a stale checkout shows drift that is not there.
2. Read the project ref the repo pins and the one your CLI or connector is linked to. If they differ, stop and say so.
3. List remote migration history against local files before anything else.
4. Back up the migration-history table to a file before any repair.
5. Write the change as a migration file in the repo. Prove it on a local stack inside a transaction you roll back.
6. Apply it only the way the owner named (usually their own `db push`), with their go. Never through ad-hoc SQL or a connector's apply (E23).
7. Read back: the history row exists under the file's version, and live definitions match the file (fingerprint functions and indexes). Rename the file if the tool recorded another version.
8. Never mark a version reverted while its SQL is live. Recover a missing file from the history table's stored statements instead.
9. Code that needs the migration ships after the migration is live.

**Reply:** project ref read back, file and version, how it was applied and on whose go, local against remote history afterwards.
