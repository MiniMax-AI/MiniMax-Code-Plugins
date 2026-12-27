---
name: secret-handling
description: Load before handling credentials or privileged access. Vault not chat, least privilege tested, rotate on exposure, expire temporary access.
---
<!-- AUTO-GENERATED from skills/secret-handling/SKILL.md — do not edit directly -->
# Secret handling
1. Never request, repeat, paste or log a secret in chat, prompts, command arguments, skill text or commits. Use the harness vault, an OAuth or device flow, or a protected secret file; config references the file, not the value.
2. Grant each agent only the credentials and scopes it needs. Test the effective identity on the intended target and on a non-target.
3. Never search disks or other profiles for credentials beyond the approved scopes. Calling one missing names the scopes searched and a read-only probe.
4. On exposure: stop, name the affected secret and its consumers without printing it, rotate or revoke, remove temporary copies, and state what remains in history. Redaction is not deletion.
5. Temporary credentials and privileged accounts get an expiry and a verified cleanup step.
6. Before executing a downloaded binary or script, verify its source, signature where available and checksum. Run it in an isolated folder with minimal permissions and no network unless it needs one.
7. Read back permissions, effective identity and cleanup. A transfer or an account creation is not proof of least privilege.

**Overlaps.** Diff/PR security audits and threat models go to `security-review` (verify-and-qa pack); on-device mobile storage and intent boundaries go to `local-first-mobile-security` (mobile-and-store pack).

**Reply:** secret class, storage and scope, identity probe result, exposure and rotation state, cleanup done.
