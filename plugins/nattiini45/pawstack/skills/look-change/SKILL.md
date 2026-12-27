---
name: look-change
description: Load before changing anything the owner sees or hears. Mix/master included. Variants first, real-build before/after, best-so-far ratchet, owner picks.
---
<!-- AUTO-GENERATED from skills/look-change/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT). Licence notice: THIRD_PARTY.md at the repo root. -->
# Look change
1. Quote the owner's words in the brief; label your reading as a reading. If they name something that already looks right, diff against it first.
2. New look or sound: two or three cheap variants at real size. The owner picks; build that one (D2).
3. Existing look: capture the before from the real build first. No baseline, no before/after.
4. Inspect the real medium at real fidelity: PNG or real-fps MP4 from the user's viewpoint, never GIF (E25); lossless audio; desktop and 390/360 px mobile; light and dark; first-run, empty, error and keyboard focus. Open every frame yourself; never send one with a known defect and a note. Web page with `ui-gate` (web-ui pack), Node and Chromium: run it first; a green gate is a stand-in, never this review.
5. Iterate as a ratchet: one axis per round, tag each round, keep the best so far, revert any score drop or visible regression. An identical before and after is a failed fix: fix the cause, not the capture.
6. Two failed rounds on one idea: stop rendering. Write a one-page stall note (goal, fixed constraints, judge modalities and sampling, measured defect, smallest change and its predicted effect), get an independent read, then pivot or ask.
7. Metrics and judges rank; the owner picks. Verdicts and approval expire on any rebuild.
8. Before and after from the real build on the device the owner uses; merge only after they have seen them. A host that cannot screenshot says so, runs structural checks, and hands the owner the build.

**Overlaps.** Functional end-to-end user-path proof (any artifact class) is `verify-app` (verify-and-qa pack); automated pre-review web checks are `ui-gate` (web-ui pack).

**Reply:** variants shown, the owner's pick (quoted), before/after files, rounds kept and reverted, merge state read back.
