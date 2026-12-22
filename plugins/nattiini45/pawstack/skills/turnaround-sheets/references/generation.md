<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/tpose-turnaround and skills/bird (turnaround sets). Licence notice: NOTICE.md in this skill's folder. -->
# Generating the views

## 1. Brief and rights
1. Parse `[<style>] <subject>`; style defaults to photorealistic. Presets: *photorealistic* (studio reference render, fine micro-detail, soft even daylight), *stylized / hand-painted* (simplified forms, painted PBR, readable silhouettes), *low-poly* (planar facets, flat colour blocks, even density), *anime / cel* (uniform ink lines, flat cel bands), *clay* (matte grey sculpt, no albedo), *voxel / pixel* (constant grid scale). A custom phrase is followed verbatim.
   Game sprite sheets (walk cycles, 4 or 8 directions, NPC actions) are not turnarounds: use `pixel-character-craft` (pixel-art pack).
2. Subject must be original or owner-authorised: never reproduce a named commercial character or feed reference images you have no right to use. A generator that costs money goes through `paid-spend` (ops-and-platform pack) first.
3. Fix identity before generating: species or character, outfit or plumage, colours, markings, accessories, proportions. Ask only if genuinely ambiguous.

## 2. Pose and camera rules
- **Biped, humanoid, robot:** T-pose: upright, head level, feet slightly apart and parallel on one baseline, arms straight out at 90° at shoulder height, palms down, fingers straight.
- **Bird or winged creature:** feet side by side on the baseline, wings fully out at 90° at shoulder height, flat leading edge, fanned flight feathers, not folded, not raised in a V.
- **Quadruped:** never a T-pose. Symmetric standing bind pose: four legs straight and planted (front under shoulders, hind naturally angled), head level, mouth closed, tail centred, no harness unless asked.
- **Cameras:** front 0° dead centre; back 180° (face fully hidden); left = the subject's left side to camera, head pointing image-LEFT, tail RIGHT; right = mirror, head pointing image-RIGHT.
- **Every view:** pure #FFFFFF background, soft even neutral light, no cast shadow, no ground plane, no border, no text, 5-8% white margin beyond the widest extremity, nothing cropped, 1:1.

## 3. Generate anchor-first, inspecting each image before the next
1. **Anchor variants first.** Make 2-3 cheap anchor candidates (front for T-pose subjects, left profile for quadrupeds) at real size; the owner picks one (`look-change`). Everything else conditions on the pick.
2. **T-pose order:** FRONT (anchor: sets span, style, identity) -> BACK and LEFT in parallel, conditioned only on the approved FRONT -> RIGHT conditioned on the approved LEFT.
3. **Quadruped order:** LEFT (anchor: sets body length, topline, legs, tail, markings) -> RIGHT, FRONT, BACK conditioned on LEFT.
4. Side views of a T-pose: state that the near arm or wing points straight at the camera, foreshortened end-on at shoulder height, flank fully visible.
5. **Failure modes to reject on sight:** a phantom folded wing or arm on the flank (regenerate conditioned only on T-posed views; never pass a folded-pose image into T-pose side views); a limb swept back behind the body (stress end-on foreshortening); style, posture or tail-angle drift (restate the anchor's style and dorsal slope); cropped tips; text or shadows.

## 4. Two-pose sets (for rigs that swap meshes)
When a rig needs two bind meshes (a bird's open-wing flight mesh and closed-wing idle mesh, a character with and without a cape), make two full sets of the **same individual**. Set A is the T-pose set above. Set B anchors on a side view conditioned on Set A's front and back (wings folded flush, overlapping toward the tail), then the remaining three views condition on that anchor plus Set A's front. Identical palette, eye colour, markings and style across all eight. Align each set separately.
