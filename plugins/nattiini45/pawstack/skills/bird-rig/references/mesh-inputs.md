<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird. Licence notice: NOTICE.md in this skill's folder. -->
# Mesh inputs
## What the rigger needs
- Two meshes of the same individual bird: open-wing (wings straight out sideways at shoulder height, leading edge flat, primaries and secondaries fanned, not raised in a V, not folded) and closed-wing (natural standing pose, both wings folded flush along the body toward the tail).
- Same plumage, markings, eye, beak and leg colour, and the same proportions in both; scale and position do not matter (both are normalised).
- Z up, standing on its feet, either facing -Y or +Y (auto-flipped; `--rotate-*-z` for anything else). .glb, .gltf, .fbx or .obj; multiple parts are joined.
- A basecolor image texture with UVs on the closed mesh, so the eyelids match the head plumage. Without it the lids fall back to a dark slate colour (listed in `landmark_fallbacks`).
- Dense enough that legs, beak and eyes have vertices at the measured heights (a few thousand vertices or more); multi-million-vertex meshes are fine headless.
- Nothing else in the file: ground planes, turntables or stray islands either distort the normalisation or fail the bind.
- Original or owner-authorized only, with the licence recorded. Paid mesh generation goes through `paid-spend` (ops-and-platform pack).

## If you make reference images first
Mesh generators that take turnaround sheets drift unless every view is conditioned on an approved anchor. Open and check each image before using it.
- Studio rules for all eight views: one locked style, pure white background, soft even light, no shadows, ground plane, border or text, upright stance on an invisible baseline, 5-8% margin, strict orthographic front (0), back (180), left profile (beak points left, tail right) and right profile (beak right, tail left).
- Open set: generate the open front first as the anchor (wings fully outstretched at 90 degrees). Condition open back and open left only on the approved open front; a closed-wing image here causes phantom folded wings on the flank. Open left shows the near wing foreshortened toward the camera and a clean flank. Condition open right on open left.
- Closed set: condition closed left on open front and open back (same individual), wings folded flush with species-accurate bars. Condition closed right, front and back on closed left plus open front.
- Align each set into pixel-matched squares before 3D generation; keep crown, eye, wing leading edge and foot baselines level across the four panels.
