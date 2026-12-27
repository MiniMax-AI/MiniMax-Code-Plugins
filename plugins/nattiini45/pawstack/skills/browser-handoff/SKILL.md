---
name: browser-handoff
description: Load when a browser step needs the owner. Login, 2FA, CAPTCHA, upload or download walls. Finish the rest, park the tab, hand over one action.
---
<!-- AUTO-GENERATED from skills/browser-handoff/SKILL.md — do not edit directly -->
# Browser handoff
1. Stop on the first hard block: a permission prompt, an interrupted download with no path, a CAPTCHA or anti-bot gate, a 2FA or login wall, a missing DevTools port. Never loop, work around it, or solve a CAPTCHA.
2. Finish every automatable step first (forms, settings, copy, builds, asset prep) so the owner has one action left.
3. Park the tab on the exact drop zone, download item or login page.
4. Hand off in one short message: why it needs the owner, the URL or tab, the exact file paths or steps.
5. Once the owner confirms, find the downloaded file or read the uploaded or signed-in state back before continuing.
6. A write (submit, upload, payment, post) that timed out or ended unclear: read the page or account state back first; never resend it blindly.

**Reply:** what was done automatically, the blocker, the parked URL or tab, the one owner action.
