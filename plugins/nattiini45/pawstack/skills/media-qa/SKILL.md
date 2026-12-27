---
name: media-qa
description: Load before approving audio, video or animation. Lossless audio, real-fps video, seam, sync and level checks, never GIF or compressed proxies.
---
<!-- AUTO-GENERATED from skills/media-qa/SKILL.md — do not edit directly -->
# Media QA
1. Get sign-off on the script, storyboard or cheap variants before spending generation credits. Read the free or subscription quota and name the API cost before switching to a paid route (`paid-spend`, ops-and-platform pack).
2. Record a capture manifest for every review artifact: tool and renderer version, resolution, frame rate, scaling, codec and quality.
3. Scrub narration scripts for cross-language homographs and awkward abbreviations before TTS. Generate multi-part narration in one continuous take or a locked seed so the voice never shifts across cuts.
4. Audition audio losslessly: download full-quality WAV or FLAC and measure loudness, peaks and clipping (`ffmpeg -af ebur128`). Never judge audio from a compressed inline preview.
5. Verify motion as video, not stills: real-fps MP4 plus high-fps clips at transition seams. A web or three.js build too slow for a screen recorder: from this skill's folder, `scripts/web_capture.py record` on a virtual clock, `verify` rate and frame count, `compare` for a labelled before/after (`references/virtual-clock-capture.md`). Check audio-video sync and lip-sync, and that reactions land after their event against real frame or word timestamps. Never send GIF for review (E25). Judge seams and motion grammar from frames against `references/motion-film.md`.
6. Composite cutouts and chroma keys over a dark background to catch halos and fringes before bundling.
7. Encoding invariants: convert to `rgba` before `pad` (odd heights crash `libx264`), end BT.709 filtergraphs with explicit `setparams`, disable limiter auto-makeup (`alimiter=level=disabled`).
8. A fallback renderer or encoder must pass the same duration, stream, audio and timing checks, or be labelled degraded.
9. Reviewing an existing cut: timecoded fixes the owner approves one at a time, nothing changed before approval (`references/cut-review.md`, `templates/cut-review.md`).
10. Re-run every check after any rebuild; earlier verdicts and approvals expire with the artifact.
11. A change the owner will hear or see (mix, master, grade, edit) also runs `look-change`: variants first, real-build before/after, the owner picks.
12. Before the owner watches a trailer or cut, `python3 scripts/trailer_tells.py <clip.mp4>` flags the machine-made tells: abrupt cuts near black (gradual fades below `--scene-threshold` are not counted), a flat or droning track, dead air, hot peaks, rushed or static shots, width under 1080 px. Metrics rank fixes; the owner's eye decides (`look-change`).

**Reply:** assets produced with their manifests, lossless and video checks read back (loudness, peaks, sync), defects caught and fixed, cost or quota used.
