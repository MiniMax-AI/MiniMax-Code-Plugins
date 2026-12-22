<!-- Adapted from HyperFrames (Apache-2.0), github.com/heygen-com/hyperframes at 690fe87, .agents/skills/motion-doctrine/SKILL.md and skills/hyperframes/references/motion.md; rewritten and changed by pawstack. Licence notice: NOTICE.md in this skill's folder. -->
# Motion in a film: defaults to review against

These are defaults, not law. A reference the owner gave, a brand rule, or a beat that breaks one on purpose wins for that beat, and taste calls stay the owner's (`look-change`). A finding names the rule it breaks and the frame that shows it.

## Across a cut
- **One vector across the cut.** How a scene leaves sets how the next one arrives: same axis (x stays x, depth stays depth), same direction, matched speed. On the depth axis the direction is the sign of the scale change: growing is a push, shrinking a pull. A pull-out answered by a grow-in is a mirrored vector, the most common fault, because grow-in is the default entrance.
- **Cut mid-motion on both sides.** Settling to rest before the cut, or starting from rest after it, leaves a dead beat. Cut near the fastest frame and mirror the eases (accelerate out, decelerate in) so the speed carries over.
- **Hand over a carrier.** The eye follows objects: a cursor in mid-path, a card that docks into the next layout, a mark flying into its slot. A crossfade carries nothing; two worlds never crossfade into each other.
- **No accidental dissolve:** unless the transition is meant as one, no frame shows both scenes. A stray frame with both is a fault; remove it or make the dissolve deliberate.
- **Edits reopen the seam.** Any change within about a second of a cut, including re-timing to new voice-over, voids that seam's earlier check.

## Direction across the film
- **Pick one current:** one dominant direction means "next". Spend the other vectors on meaning: rising for a conclusion, a push for going deeper, a pull for an arrival, a burst for leaving a world.
- **No ping-pong:** consecutive seams never run in opposite directions without a visible cause (a click, an impact) or a chapter boundary.
- **Small vocabulary:** two to five kinds of transition per film, repeated, each caused by something on screen.

## Inside a scene
- **Pause test:** stop at any second and something meaningful is mid-flight: a reveal landing, the camera travelling with intent, the UI doing what the narration says. Breathing, floating or pulsing loops are not motion. A scene that runs out of story needs story, not wobble. A character's idle is acting and is fine.
- **Feedback on the same frame:** direct feedback (a press state, a ripple, a recoil) starts on the frame of its cause, never a few frames later. Big masses rebound slower than small ones.
- **Stillness before the payoff:** a separate dramatic result the beat builds to (the reveal, not the click's own feedback) lands 0.3-0.75 s after the action, then plays at normal speed.
- **Titles land and hold still;** the motion moves on to the next element or the camera.

## Timing defaults
| Thing | Default |
|---|---|
| Single entrance | up to about 0.8 s; a longer build is a stagger |
| Exit | shorter than its entrance, about half to three quarters of it |
| Overlap | the next element starts when the previous one is 30-50% done |
| Stagger | letters a frame apart, words 60-120 ms, list items 40-80 ms; a cascade of a few items finishes within about 0.5 s, and longer runs tighten the per-item delay |
| Ease by role | arrivals decelerate on a long tail; camera moves ease both ways; exits and zoom-throughs accelerate; linear only for rotation, progress and deliberate constant speed |
| Avoid | bounce or elastic on UI; one identical ease and duration on every element |
| Reading hold | about 0.5 s plus 0.3 s a word; the film's last line at least 2 s |
| Beat grid | origin = the first beat's time in the cut. Constant rate: frame = round((origin + index x 60 / BPM) x fps), zero-based, rounded once at the end, never by adding a rounded beat (that drifts). Variable rate: the frame whose timestamp is nearest to origin + index x 60 / BPM |

## Check it on the delivered file
Judge seams from frames at the real rate, not from a scrub. Give each cut and each version of the film its own new, empty folder, so no frame from another cut is mistaken for a flash: `mkdir seams-v3-00m12s400 && ffmpeg -ss <cut - 0.2> -i film.mp4 -t 0.4 -fps_mode passthrough -vf showinfo seams-v3-00m12s400/%03d.png 2> seams-v3-00m12s400/frames.log` (passthrough keeps every source frame of variable-rate footage, so a one-frame flash survives), then open every frame in that folder. Each frame's `pts_time` in `frames.log` is its offset from the window start: find the cut by time and judge speed by elapsed time between frames, not by file number, since variable-rate frames are not evenly spaced. With fewer than three frames on either side of the cut, widen the window, but never past the neighbouring cut: a shorter shot is judged on all of its frames. If a side still has fewer than two frames, its motion is unverified: one frame can show a flash or both scenes, but not speed or direction. Check that both sides move at the cut, on the same axis and in the same direction, that the scale signs match, that no frame shows both scenes unless the transition means to, and that there is no flash frame. Write findings as `seam 00:12.400: exit moves left, entry starts from rest -> dead beat`.
