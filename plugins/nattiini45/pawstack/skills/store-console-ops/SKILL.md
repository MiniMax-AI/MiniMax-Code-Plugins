---
name: store-console-ops
description: Manual-only. Load before app store console or release submission work. Declarations read from code, signed artifact proof, owner go before anything public.
---
<!-- AUTO-GENERATED from skills/store-console-ops/SKILL.md — do not edit directly -->
# Store console ops
1. Read the live codebase first so factual declarations (ads, auth, data collection, privacy URL, SDKs) come from verified code, not memory.
2. Separate factual declarations from legal and policy calls (age rating, data-safety answers, content rating, export compliance). Confirm each call with the owner, one decision per question via ask_user, before submitting.
3. Prove the artifact: source SHA, version name and code above the live store version, package or bundle id, ABI, signing certificate fingerprint, artifact hash, release not debug (`testMode` and debug flags off). Check store compatibility warnings such as 16 KB page alignment.
4. Keystores, signing keys, upload keys and billing secrets never appear in chat, logs or commits (`secret-handling`).
5. Listing assets: screenshots from the real release build at each required size, privacy policy URL that resolves, localized text checked.
6. Bulk country pricing pages: apply in one script step, then filter to one verification country before capturing; verify VAT-on-top math on that row before activating prices.
7. Anything public (submission, rollout, price change, listing edit) needs the owner's explicit go for that action. Start staged rollouts at the percentage they named and read the rollout state back.
8. Hard-blocked uploads go through `browser-handoff`; never retry a blocked upload in a loop.
9. Store specifics: Steam builds, branches and the AI disclosure in `references/steam.md`; the App Store Connect CLI, telemetry off, in `references/app-store-connect.md`.

**Reply:** artifact proof, declarations verified versus pending the owner, prices and listing read back, submission or rollout state, parked uploads.
