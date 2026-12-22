---
name: local-first-mobile-security
description: Load when changing local-first mobile trust boundaries. Deep links, files, restore, local storage and permissions, tested with hostile inputs.
---
<!-- AUTO-GENERATED from skills/local-first-mobile-security/SKILL.md — do not edit directly -->
# Local-first mobile security
1. Enumerate on-device boundaries: intents and deep links, shared files, backup and restore, database rows, provider output, calendar or cloud side effects, sync endpoints, the build pipeline.
2. Secrets on the device live in the platform keystore or keychain, never in plain preferences, bundled assets or logs. Local databases holding personal data are encrypted where the threat model needs it.
3. Request the fewest permissions the feature needs, at the moment it needs them; read back what the installed build actually declares.
4. Network: TLS everywhere; pin certificates only with a rotation plan; the offline-first sync boundary validates every server payload as untrusted.
5. Test hostile-but-parseable inputs: traversal, absolute paths, oversized counts, invalid row values, malformed containers, unauthenticated bytes.
6. Check scheme, containment and size before file reads; normalise paths before write or delete. Bound every count and loop before allocation or transaction work.
7. Render and confirm the actual action parameters, not only labels. Redact before truncation; test providers with absent prefixes.
8. Treat restored data as untrusted: validate row values and side effects before startup sweeps run.
9. Re-open every high-severity finding in source before reporting it, keeping a claim → locator → evidence ledger. Verify fixes on a real device build (`device-pass`).
10. Keep deterministic regressions in the product repo; never put project exploit details into shared pawstack text.

**Overlaps.** General PR/service audits and threat models go to `security-review` (verify-and-qa pack); credential vaulting and rotation go to `secret-handling` (meta-and-specialized pack).

**Reply:** boundaries tested, hostile fixtures, storage and permission read-back, source-reopened findings, regressions added, unverified paths.
