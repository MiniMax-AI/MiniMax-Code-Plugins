<!-- Adapted from MengTo/Skills (MIT), github.com/MengTo/Skills at b94a46d, review-video-scenes/SKILL.md and review-video-scenes/references/what-to-flag.md; rewritten by pawstack. Licence notice: NOTICE.md in this skill's folder. -->
# Reviewing a cut: timecoded fixes, approved one at a time

## What may change before approval
| Situation | Do |
|---|---|
| A scene, take or edit already exists | Inspect it, then send the issues with proposed fixes for approval **before changing anything**. Apply only approved fixes. Asking for a specific fix approves that fix. |
| The scene does not exist yet and making it is in scope | Build, check and correct it; keep its changes isolated. A review-only request stays a review. |
| A replacement, insert or shared asset touches existing work | List every affected shot for approval. A new file name, branch or export does not free the source. |
| The owner locked a passage, layout, timing or performance | Keep it. Flag a request that conflicts with it separately. |
| Status unclear | Check the timeline, project and earlier exports; keep uncertain material and carry on with independent work. |

First record the starting cut, script, frame rate, protected ranges and the best approved passage; that passage is the bar for the rest. Keep the source, current master and a rollback copy. Review material stays out of the edit.

## The pass
1. **Map every scene:** actual in and out, its line or intended silence, action and source. Mark missing evidence. With screenshots only, name the frames seen and leave motion and sound unverified.
2. **Watch at normal speed with sound** against the approved passage: usefulness, pacing, composition, voice.
3. **Listen without picture** for missing, doubled or clipped lines, dead air and music that stops abruptly. **Watch without sound:** does the action read? Step through entrances, contact, release, the largest crop, overlays, cuts and exits at delivery resolution.
4. **Both sides of every proposed cut:** speech at each boundary, stray frames, orphaned captions, and later lines that refer to something cut.
5. **Sort each finding** into **confirmed** (quote the line or point at the frame), **taste** or **needs evidence**, and state the consequence for the viewer. A score alone never clears a scene.

Flag: filler (remove it on paper; if the viewer still knows what to try and why, cut it), pointing at nothing ("here" while nothing changes), unverified claims (check numbers, quotes and versions against a primary source; never invent a replacement), repetition across the cut, padding to reach a runtime, careless zooms (displayed pixels over source pixels per axis: 960x540 shown at 3840x2160 is 4x), overlays hiding the action, soft sources, hands and props colliding, continuity breaks, and a mock shown as a live action.

## Hand back decisions
Use `templates/cut-review.md`. Put the most consequential row first; one row may cover a repeated problem if it lists every range. The ID cell carries the exact range the fix would touch and the evidence cell the moment that shows the problem. Stable IDs (scene.issue) let the owner answer "apply S1.1, keep S2.1, discuss S4.2". Approval binds to that exact change and range: if either changes, reopen only that row. A picture fix does not approve a new voice or take. Declined and pending rows stay out of the edit while independent work continues. Keep a coverage list with a verdict for every scene, passes and unverified moments included.

## After the edit
Compare each approved change with the same original moment at the same scale. Check the lead-in, the exit, reused assets, caption timing and the exported audio, and recheck the protected passage against its source. Report what changed, what stayed untouched, what was sampled and what is still open. A polished test clip does not clear the finished cut, and the owner's look gate still applies (`look-change`).
