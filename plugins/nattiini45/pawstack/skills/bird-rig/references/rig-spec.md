<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird. Licence notice: NOTICE.md in this skill's folder. -->
# Bird_Rig spec
What scripts/rig_bird_blender.py builds and checks. Distances are in units of S = height / 0.551727 (S = 1 at the default 0.5517 m crown height, a pigeon-sized bird), so "30 mm" means 0.030 x S.

## Alignment and landmarks
- Each mesh is joined into one object, transforms applied, scaled to the crown height, put on Z = 0 and centred in X. A mesh whose upper 22% sits more than 4% of height behind its lower 40% is flipped 180 degrees about Z so the bird faces -Y.
- The open mesh is centred in Y; the closed mesh is then shifted in Y so the two foot centroids (vertices below 28 mm, |x| > 15 mm) coincide. Feet sharing one ground contact is what makes the swap and the peck free of jumps.
- Beak tip: the most -Y vertex above 0.72 H. Beak base: scanning back from the tip, the first 4 mm slice above 0.78 H wider than 28 mm (99th percentile |x|). The bill profile (z min/max at 16 stations) drives the mouth seam, placed 43% up the bill.
- Eyes: 29 mm behind the beak base, height chosen inside 0.928-0.948 H where the head bulges most sideways; lid radius 12.8 mm (lateral) by 14.2 mm (fore-aft) times `--eye-scale`, centre 1 mm inside the surface apex, plus `--eye-offset` (mirrored for the right eye). Measured on both meshes separately.
- Legs: mean of both meshes' +X leg slices at 12, 30, 95 and 155 mm high (hip 10 mm behind the knee). Toes: the closed mesh's foot extents below 25 mm.
- Wing spar: on the open mesh at 20, 40, 62, 83 and 97% of the half-span (|x - x0| < 22 mm, z > 0.16 H): median Y and 58th-percentile Z, so bones sit in the leading-mid chord.
- Head colour: median basecolor texel of closed-mesh vertices at 0.945-0.985 H within 35 mm of the eye plane, converted to linear, mixed 70/30 with its luminance and darkened to 48% (clamped 0.012-0.75). The eyelid rim is 25% of that.
- Plausibility: the open half-span must be at least 0.25 H and wider than the closed mesh, else the run stops.

## Bones (52; 47 deform)
| Group | Bones | Parent chain | Deform |
|---|---|---|---|
| Root | Root | none | no |
| Spine | Pelvis, Spine, Chest, Neck_01, Neck_02, Head | Root > Pelvis > ... > Head, connected | yes |
| Beak | Beak_Upper, Beak_Lower | Head | yes |
| Eyelids | Eyelid_Upper.L/.R, Eyelid_Lower.L/.R | Head, hinge at the idle eye centre | no |
| Tail | Tail_Base > Tail_Mid > Tail_Tip, Tail_Feather.L/.R | Pelvis; feathers on Tail_Base | yes |
| Wing (x2) | Clavicle > Wing_Upper > Wing_Forearm > Wing_Hand > Wing_Tip | Chest; along the measured spar | yes |
| Wing feathers (x2) | Feather_Sec_01, Feather_Sec_02 on Wing_Forearm; Feather_Pri_01, Feather_Pri_02 on Wing_Hand | reach the trailing edge | yes |
| Leg (x2) | Thigh > Shin > Tarsus > Foot | Pelvis; inside the measured shafts | yes |
| Toes (x2) | Toe_Inner, Toe_Mid, Toe_Outer on Foot; Toe_Back on Tarsus | 4-toe perching foot | yes |

Spine joints sit at 195, 265, 335, 400, 450, 490 and 502 mm high, blended in Y from hip to head. Rolls come from `calculate_roll(GLOBAL_POS_Z)`; all pose bones use XYZ Euler. Envelope head/tail radius and distance: torso 64/64/115 mm, neck and head 45/45/100, beak 20/12/50, wing 40/34/95, tail 38/32/110, feet and toes 16/14/45, other legs 30/24/70. The run stops unless the count is exactly 52 / 47. The skeleton with all actions is exported mesh-free as `S_skeleton.blend` and `S_skeleton.glb` for reuse on other birds.

## Binding rules
1. Closed mesh first, with every Clavicle, Wing_* and Feather_* bone set to non-deform, so folded wings ride the torso instead of bending at the shoulder. Envelope bind (`ARMATURE_ENVELOPE`).
2. Every vertex with total weight under 0.01 goes to its nearest deform-bone segment at weight 1.0. A vertex farther than `--max-bind-distance` (0.30) from every bone stops the run instead.
3. Beak split, per mesh: faces forward of the beak base, within max(24 mm, 1.25 x base half-width) of the midline and inside the bill's Z band are labelled upper or lower by the seam; the front 9% of the bill (at least 10 mm) is always upper so a hooked tip never tears. Only seam edges forward of the gape corner are split (no chin pinholes). Lower faces weight to Beak_Lower and upper to Beak_Upper, each fading into Head over min(18 mm, 28% of the bill) (upper x 1.2).
4. Rigid cranium: non-beak vertices above 0.875 H inside the head cylinder (|x| < max(80 mm, 1.28 x skull half-width), y < head centre + 95 mm) are 100% Head; 0.815-0.875 H blends into Head with a smoothstep, so eyelid shells never drift from the eye and the cheek has no seam.
5. Open mesh: wing bones back on, envelope bind, step 2, beak split and cranium lock again, then wing cleanup: vertices beyond max(125 mm, 1.15 x shoulder x) and above 0.16 H keep only same-side wing groups; Clavicle is stripped beyond max(175 mm, 0.9 x elbow x); step 2 again. `hijacked_by_head` (outer wing vertices still on Head) must be 0.
6. Final read-back: unweighted count 0 on both meshes, else the run stops.

## Eyelids and mouth
- Four lid shells per mesh (Idle and Fly sets), each a spherical cap: upper 72-148 degrees, lower -148 to -72 degrees (lower 0.3 mm smaller so they never z-fight), 76 degrees either side fore-aft, 24 x 16 quads, 0.6 mm solidify inward, matte with fine noise bump. Parented to their Eyelid bone at the bone tail; Fly lids parent to Head when the fly eye sits more than 15 mm from the idle hinge. Shells swap visibility with their mesh.
- Inner mouth per mesh: a throat plug sphere 10 mm behind the beak base on Head, a dark palate taper on Beak_Upper (to 62% of the bill), a lower trough (65%) and a tongue (50%) on Beak_Lower, all sized from the measured bill so nothing pokes through when closed.

## Zero-slip peck solver
Sweeps a pitch scale k from 0.34 to 1.28 in 0.02 steps: pelvis -48k, spine -9k, chest -7k, neck -13k and -11k, head -7k degrees; thighs counter-rotate the pelvis plus 14 degrees of crouch, shin 16, tarsus 20 (signs read from each bone's local X). For each k the foot pitch is swept -90 to 90 degrees to keep the rest foot slope, then the pelvis is translated so Foot.L's head returns to its rest position: the feet never slide. It keeps the k whose beak tip lands nearest 16 mm above the ground and logs `Solved zero-slip peck: ... beakZ=`. Crumbs are placed under the beak tip at the three peck frames.
