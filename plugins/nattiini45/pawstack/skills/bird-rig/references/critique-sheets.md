<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird. Licence notice: NOTICE.md in this skill's folder. -->
# Critique sheets
rig_bird_blender.py renders seven PNG sheets into the output folder, all with motion blur off (blur hides frozen vertices and split feathers), the armature hidden. Open every sheet at full size, write down each defect, fix, re-run, re-open. A sheet you did not open is a sheet you cannot vouch for.

| Sheet | Source | Tiles |
|---|---|---|
| critique_6angles.png | Bird_Idle frame 1 | front, back, right, left, top, three-quarter; 400 px |
| critique_eye_blink.png | Bird_Idle 1, 17, 18 + Bird_Walk_And_Fly most-open beak in 15-95 | eye open, half, closed, open beak; 440 px macro |
| critique_takeoff.png | demo camera, frames 101, 103, 104, 107 | crouch, launch, mesh swap, first wingbeat; 640x360 |
| critique_landing.png | 226, 236, 239, 276 | flare, touchdown, swap back, settle |
| critique_eating.png | 279, 296, 328, 344 | crumbs spotted, peck contact, last peck, swallow |
| critique_flight.png | 108, 112, 116, 122, 130, 140, 152, 166, 180, 196, 212, 224 | climb, up and down strokes, glides, banking, approach; 480x270 |
| critique_wing_deform.png | 228, 231, 234, 236 | braking strokes at peak down and up; 640x360 |

## What each must show
- **Wing skinning** (wing_deform, flight): every leading-edge, shoulder, secondary and primary feather curves continuously from torso to tip at peak downstroke and upstroke. No rigid coat-hanger shelf at the shoulder, no V-split between primaries and secondaries, no feathers left behind. Check the report: `hijacked_by_head` 0, unweighted 0.
- **Flight posture** (flight): the body streamlines horizontally in climb and cruise rather than hovering upright; wings hold flat and wide in the glides (frames 166, 196), not frozen mid-stroke; legs tucked under belly and tail in flight and extending only for the flare.
- **Swaps** (takeoff 103 to 104, landing 236 to 239): body, head and feet stay in place across the mesh swap; no pop in size, height or facing. A jump means the foot alignment or one mesh's facing is off.
- **Eyes and beak** (eye_blink): lids centred on the real eyeball, no eyeball poking through when open, fully covered when closed; a clean, thick lower mandible; no hanging palate, no throat pinholes, no torn upper tip. Off-centre lids: `--eye-offset dx,dy,dz` in metres (x mirrors to the right eye) and `--eye-scale`; wrong lid colour: `--lid-color r,g,b` (linear).
- **Ground contact and eating** (6angles, landing, eating): feet planted with no leg splitting or floor penetration; the beak tip kisses the crumbs (beak about 10-20 mm above ground; the solver logs beakZ) instead of burying itself.
- **Facing** (6angles): the beak points along -Y in the front tile. If either mesh walks backwards or swaps facing at takeoff, re-run with `--rotate-open-z 180` or `--rotate-closed-z 180`.
- **Scale** (6angles, takeoff): if the bird reads too big or small against crumbs and camera, set `--height` (crown height in metres) and re-run.

Camera framing in the takeoff, landing and eating sheets follows the demo camera, so they show what the MP4 shows; a cropped foot there is a camera note, while one cropped in 6angles is a rig problem.

## After the sheets
Render the MP4, open `final_demo_contact.png` (frames 16, 56, 104, 232, 296, 344 for a full render, six evenly spaced frames otherwise) and review the MP4 at real speed. Motion faults that stills miss (popping keys, swap flashes, foot slide while walking) only show in the video.
