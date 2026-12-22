<!-- pawstack's own wording. Ideas credited in NOTICE.md in this skill's folder; no code, shader, example or asset is copied. -->
# Layer attribution: find which layer makes the look bad

A bad frame is the sum of layers: geometry, materials, direct light, sky and indirect light, occlusion, reflections, fog and volumetrics, then post. Fix the layer that causes the fault. A grade or an exposure nudge that hides a lighting fault holds for one camera and breaks every other shot. Run commands from this skill's folder; numbers rank, your eye on the matched frames decides.

## 1. Isolation views
Capture every view from the same build, camera bookmark, seed, time and resolution, switched by the kill switches from step 3, never by hand-editing the scene.

| View | What is on | What it answers |
|---|---|---|
| Clay, key only | every material one matte neutral grey, front faces only; key light and its shadows | Is the shape, camera, key direction or shadow wrong? |
| Clay, all lighting | clay plus sky, GI, AO and practicals | Is the lit-to-shade ratio, the bounce or the recess darkness wrong? |
| Albedo only | unlit base colour | Is the hue or value wrong in the material itself? |
| Indirect only, AO only | one indirect term at a time | Do recesses glow, does light leak through walls? |
| Specular and reflections only | direct specular plus probes, SSR or planar | Sparkle, wrong reflections, wet surfaces glowing? |
| Fog and volumetrics off, then only | atmosphere pass | Is a grey veil or a halo from the atmosphere? |
| Post off | before tone map, then tone map only, then the full stack | Does the fault exist before post? |
| Each kill switch off | one new feature off at a time | Which addition caused the change? |

## 2. Symptom to layer
| Symptom | Isolate first | Then check |
|---|---|---|
| Milky shadows, lifted blacks | fog, bloom or flare, constant ambient | `stats` p01 per view, `attribute` black floor column |
| Recesses and doorways too bright | indirect only, AO only | probe leaks, AO radius, sky visibility in crevices |
| Detailed surface still reads flat | clay key only at a grazing angle | relief smaller than a shadow texel or a few pixels; `ref` local contrast |
| Colour wrong in light and shade alike | albedo only | material value and hue, not the lights |
| Wrong only in sun or only in shade | clay all lighting | `sunsky` on one material |
| Plastic or glowing highlights | specular only | roughness floor, missing specular occlusion |
| Halo or glow too wide | fog only, then bloom only | which pass owns the falloff |
| Colour shifts only in the final | post off | grade, LUT or tone map per-channel clipping (`compare`) |
| Banding in sky or fog | fog only, post off | dither after the tone map, froxel resolution |
| Shimmer, swimming or popping only while moving | motion round, section 6 | one pass off at a time on the same clip |

## 3. Bisect a bad look
1. Write the symptom and the region in normalised coordinates (`x0,y0,x1,y1`, top left 0,0).
2. Capture the base frame, one frame per switched-off layer and, when matching a target, the reference.
3. Rank the layers:
```
python3 scripts/lookdev_check.py attribute --base shots/final.png --off fog=shots/no-fog.png \
  --off ao=shots/no-ao.png --off post=shots/no-post.png --ref ref/target.png --region 0.1,0.5,0.4,0.9 --json-out r3/attr.json
```
   With `--ref` the ranking is how much of the gap to the reference each switch-off closes ; a layer whose switch-off closes a positive share is a candidate to tune. A negative share only says that removing the whole layer moves away from the reference: the layer can still be too strong or too weak by part of its contribution. If the region already matches, stop. If no full switch-off improves the match, try intermediate strengths of the layers with the largest contribution before switching more layers or looking at how they interact. Without `--ref`, the ranking is how much each layer changes the region and only orders what to inspect first. Exit 1 names a dead switch: a switch-off frame identical to the base proves nothing.
4. Open the top-ranked pair, fix that layer, re-capture, rerun. Two tuning passes that do not narrow the gap mean a missing mechanism, not wrong numbers.
5. Prove the switch restores the baseline: `compare --expect-identical`.

## 4. Clay sign-off
Judge lighting before materials. With every surface the same matte grey and front faces only (double-sided clay hides flipped normals and missing backs), the frame must read: one clear key direction, readable forms, shade neither crushed nor milky, the focal anchor first in the `squint` thumbnail. Log "clay signed off" with the camera bookmarks in the critique log before tuning materials or post. A look that only works with textures on is a lighting fault wearing a material.

## 5. Sun to shade ratio
Daylight reads crisp or overcast mostly from how much brighter sunlit surfaces are than shaded ones on the same material. Pick a patch in direct sun and one in shade on one material, ideally in clay with tone mapping off. `sunsky` decodes the PNG as sRGB, so the capture must still be sRGB-encoded with tone mapping off, and opaque in both boxes (it refuses translucent pixels); save the engine's sRGB output, or convert a linear export to sRGB with a colour-managed tool first:
```
python3 scripts/lookdev_check.py sunsky shots/clay-lit.png --lit 0.10,0.60,0.30,0.80 --shade 0.55,0.60,0.75,0.80 --json-out r1/sunsky.json
```
It reports the ratio in EV and whether the shade is cooler than the lit side (sky-filled shade is bluer outdoors). The default band of 1 to 5 EV only catches broken frames: under it the scene reads overcast or over-filled, over it the shade gets no sky or bounce. Set `--min-ev` and `--max-ev` from the mood; on a tone-mapped PNG the result is the displayed ratio, not the scene's.

## 6. Motion round: camera-move suite
Some faults exist only between frames. Render each move as a scripted camera path with fixed seeds, fixed time step and fixed exposure (or adaptation on, logged), at the shipping resolution and frame rate. Keep two outputs: PNG frames for the tools and a real-fps MP4 for watching (`media-qa`, verify-and-qa pack: never GIF).

| Move | What it exposes |
|---|---|
| Dolly in and out | LOD and mip pops, shadow-cascade boundaries sliding, AO and fog changing with distance |
| Truck sideways | parallax errors, disocclusion trails, screen-space reflections cut at the frame edge |
| Pan in place | shadow swimming, TAA smear on thin detail, edge-of-screen streaks |
| Orbit the subject | specular sparkle, normal-map shimmer, reflections sliding wrongly |
| Crane up and down | horizon and height-fog bands, floor or underside gaps, cascade swaps |
| Slow push, about 0.3 px per frame | sub-pixel aliasing, z-fighting, unseeded or screen-locked noise and grain |

Then measure:
```
python3 scripts/lookdev_check.py flicker still/*.png --json-out r3/still.json
python3 scripts/lookdev_check.py flicker push/*.png --heatmap r3/push-heat.png --json-out r3/push.json
```
`flicker` counts pixels whose brightness steps over `--threshold` and reverses on the next frame, and exits 1 when any grid region reverses more than `--max-pct` of its pixel-steps; it names the worst region and warns when a frame step's mean change is over both 1/255 and four times the median step (exposure pop, cascade or LOD switch; `--strict` fails on it, smaller steps never warn). A still camera with fixed seeds should read near 0. The slow push must move in one direction only: a back-and-forth path reverses every moving edge. Shell globs sort by name, so number frames with leading zeros. On a fail, rerun the same clip with one pass off at a time; the pass whose removal clears the region owns the fault. Watch the MP4 at real speed too: `flicker` cannot see smear or stepped updates that never reverse.

## 7. Reference against render
Read the reference before measuring: where the light comes from (cast shadows), what is lit and what is in shade, how dark the darkest area is, where the eye lands. Then compare cell by cell at one resolution: resize the reference once to the render size (for a 1920x1080 render, `ffmpeg -i ref.png -vf scale=1920:1080:flags=area ref/target.png`) and compare every render against that copy; `ref` refuses two sizes, because resampling one side changes its texture and floors:
```
python3 scripts/lookdev_check.py ref --ref ref/target.png --render r2/wide.png --grid 4x3 --json-out r2/ref.json
```
Each flagged cell names the gap: brighter or darker, black floor lifted or crushed, highlights dulled or hotter, saturation, and local contrast in windows up to 8x8 (flat or busier; cells smoother than `--min-local` are never called flat). Matching means while local contrast says flat is not a match. Fix the cell's gap at its layer (section 2), not with a global grade; `--strict` exits 1 on any flagged cell for regression use.
