<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird. Licence notice: NOTICE.md in this skill's folder. -->
# Actions and timeline
All actions run at 24 fps and key every Bird_Rig bone they touch. Wing-flap actions key on half frames.

## The six actions
| Action | Frames | Content |
|---|---|---|
| Bird_Idle | 1-72 | breathing (1.8 s cycle, chest scale +-1.5%), look-around yaw 16 degrees (3 s), head tilt 5 degrees (2.2 s), blinks at 18 and 54 |
| Bird_Walk | 1-24 | one gait cycle: thigh swing 20 degrees, foot lift, head bob (neck -14/+8 degrees at twice the step rate), pelvis roll 3.5 degrees, tail sway |
| Bird_Fly | 1-7 | looping flap, 3-frame period (8 Hz), legs tucked |
| Bird_Land | 1-48 | flapping approach, flare from 7 to 27, touchdown blend 28-33, crouch recovery to idle by 43 |
| Bird_Eat | 1-96 | three zero-slip pecks (full dip at local frames 25, 41, 57), yaw and head roll between pecks, chew and swallow nods 64-86 |
| Bird_Walk_And_Fly | 1-396 | the 16.5 s demo below; the active action in the rigged blend (`--demo-action` picks another) |

## Demo timeline (Bird_Walk_And_Fly)
| Frames | Beat |
|---|---|
| 1-26 | idle on the spot with the opening call (beak sync from frame 1, fades out 96-103) |
| 27-96 | walk along a 2.6 S radius arc, 20-frame gait cycle, amplitude ramps in over 8 and out over 6 frames |
| 97-103 | pre-takeoff crouch: pelvis -3 to -21 degrees, thighs and shins 16, tarsus 12 |
| 104 | swap: Idle mesh and its lids and mouth hide, Fly set shows (keys at 103/104) |
| 104-238 | flight: 1.12 orbits of radius max(1.35 S, 3.15 x half-span); climb to 1.15 S over the first 28%, cruise with a 0.16 S bob to 64%, then descend; bank ramps to 18 degrees over 108-128, holds to 198, levels by 224; body pitch clamped -9 to +6 degrees and levelled from 214 |
| 156-178, 192-208 | glides: wings ease to the flat flight plane, phase advances 0.2 pi per knot |
| 212-237 | braking flaps; flare blends in over 212-232, touchdown blend 233-238 |
| 239 | swap back to the Idle set |
| 239-270 | touchdown cushion over 7 frames, then a short runout walk (0.28 S) |
| 271-364 | eating; pecks land at 296, 312 and 328, where the crumb under the beak vanishes the next frame |
| 365-396 | idle with the closing call (call audio 360-396) |
Blinks: 16, 46, 78, 101, 150, 204, 254, 276, 352, 382. A blink is fully closed within 0.6 frames of its centre and eased over 2 frames either side; upper lids rotate -75 degrees, lower lids +73.

## Wingbeats
- Base cadence from span: min_beat = max(3, 5.2 x half-span / (0.45 S)) frames. Takeoff knots every max(2.8, 0.92 x min_beat) frames from 104.5 to 156 (so at most about 8.6 Hz procedurally, about 5 Hz for a 0.45 m half-span), cruise every max(3.4, 1.08 x min_beat), braking every max(3.0, 0.88 x min_beat).
- With `takeoff_peaks`, the flap clip is trimmed to start 0.095 s before its first clap and placed at frame 102, so the first clap lands near frame 104.3, the first open-wing frame; each peak inside 103.5-156 becomes a downstroke knot, keeping peaks at least 0.85 x min_beat apart. The analyser keeps peaks at least 75 ms apart (13.3 Hz ceiling). The upstream skill quotes "9.5 Hz takeoff wingbeats"; the code caps procedural takeoff near 8.6 Hz and only audio peaks drive it faster.
- Pose per phase: Wing_Upper 28 degrees, forearm 11, hand 9, tip 5.5, with lags of 0.28, 0.52 and 0.72 rad so the wing whips as one airfoil; upstrokes scaled 0.72, downstrokes 1.05-1.12. Rest dihedral is offset onto a +6 degree flight plane (clamped -30 to +10). A ground-clearance guard shrinks the downstroke and lifts the wing when the root is low, so long wings never scrape.
- Flight body: pelvis -34 degrees (streamlined), neck and head +16/+12/+12 to keep the gaze level, tail +12 with a fan of 8-14 degrees; legs tucked (thigh -48, shin -24, tarsus -32, foot -36, toes curled -32). Flare: pelvis to +4, tail -16 with a 24-degree fan, legs reach forward. Touchdown: crouch pelvis -8 with bent legs.

## Call sync
Frames 1-103 and 360-396 drive the beak from `coo_frames` (3-tap smoothed RMS and centroid). Volume = (rms / max_rms - 0.07) / 0.93; pitch = (centroid - 345) / 155, both clamped 0-1. Shaped volume v = volume^0.72 gives lower jaw up to about 34 degrees (wider at high pitch), upper beak lift up to 11 degrees, neck puff up to 13% scale and head lift up to 8 degrees. Without audio a procedural phrase (30-frame swell, 9-frame flutter) drives the same channels.

## Sound strips
With `--coo-audio`/`--flap-audio` the rigged blend carries VSE strips: the call at frame 1 (fade out 96-106) and again from 360; the flap clip with the same trim (fade 198-216) and again for the landing flaps 212-241. render_bird_demo.py muxes them as 192 kbps stereo AAC. Its `--coo-audio`/`--flap-audio` overrides use a fixed 24-frame flap trim instead, so prefer the strips saved in the blend.

## Custom actions
`--custom-anim-script file.py` must define `build_custom_actions(arm, ctx)`; ctx holds key_bone, key_blink, key_neutral_wings, reset_pose, local_off, landmarks, peck_cfg and eval_blink. Create actions with `bpy.data.actions.new`, set `use_fake_user`, key through ctx helpers.
