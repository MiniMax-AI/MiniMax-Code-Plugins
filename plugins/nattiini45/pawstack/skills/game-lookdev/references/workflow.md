<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-cinematic. Licence notice: NOTICE.md in this skill's folder. -->
# Lookdev workflow, step by step

## 1. Analyse the whole game first
1. Read the house rules: frame budget (120 fps = 8.3 ms, 60 = 16.6 ms, 30 = 33.3 ms), visual gates, switch convention (`--no-<feature>`, defines, quality tiers), GPU and shader limits (WebGL2, mobile bandwidth, shader IR limits). House rules win.
2. Map five axes: mood (high-key, low-key, natural, stylised); world content (interiors, stairs, wet streets, water, foliage, close-up characters, vehicles, night practicals); cameras; engine, RT support and current frame time; existing lighting/material inventory as HAVE / PARTIAL / MISSING. Tune what exists before stacking a duplicate pass.
3. Write a **tech selection matrix**: each candidate from the catalog as `NEEDED`, `TUNE EXISTING` or `SKIP + why`, with a GPU ms budget per addition that keeps the total under the frame budget. Example: no water, so skip caustics; no dialogue close-ups, so skip portrait rigs; WebGL2 at 120 fps, so baked lightmaps + SH probes + contact shadows + Hi-Z SSR instead of hardware RT.
4. **Baseline before any edit**: find the project's capture path (screenshot command, scripted camera, Blender script, browser capture) and record frame time on the bench path. Capture 3-6 matched shots: wide key-lit plus deep shadow; grazing close-up of hero surfaces; a wet frame if weather applies; a bright-source or night-practical frame; a character or foliage close-up if present.

## 2. Audit raw inputs before tuning
- **Fill decomposition:** list every term brightening shadows (constant ambient, unoccluded hemisphere, unshadowed world rim, shadow-lift hacks, veiling glare). Each unmotivated one is a removal candidate.
- **Materials:** flat roughness clamps (stone pinned at 0.75+), out-of-range albedo, razor 90° edges.
- **Tone map and pass order:** per-channel highlight clipping (saturated lights going flat yellow/magenta), lifted black floor, grain before TAA (a bug).
For an audit-only request, deliver the matrix, the file:line audit and the budgeted plan, then stop.

## 3. Implement only what was selected, each behind a kill switch
- **A. Lighting and GI:** match the hybrid tier to the budget (baked lightmaps/SH probes; clustered dynamic lights with cached shadows and 8-16 step screen-space contact shadows; RT or radiance-cache multi-bounce where hardware and budget allow, raster fallbacks where not). Remove unmotivated world fill and replace it with sky visibility plus real bounce so deep shadow sits 3-5 EV under key without crushing to 0.
- **B. Cinematography:** a three-level value hierarchy (focal anchor, navigation rhythm, quiet negative space); penumbra matched to source size; raking light on worn relief; gobos; every light motivated by a visible practical or opening; warm/cool separation with neutrals within ±4%. Three-point, Rembrandt, butterfly and short/broad rigs only on characters and cutscenes, never leaking rim onto the world.
- **C. Materials and wear:** remove flat roughness clamps; layer macro/meso/micro roughness and fold normal variance into GGX roughness so detail never shimmers; 4-8 mm bevels on hero edges; human-use wear from step-local coordinates (polished walking corridor, chipped nosings, riser scuffs, dusty coves) and detritus only where wind, water and people trap it. Wear changes albedo, roughness, normal and cavity AO only, never painted light.
- **D. Wetness and occlusion:** porosity darkening (porous dielectrics drop to roughly 0.45-0.60x albedo), roughness collapse into height-masked puddles (F0 0.02, flattened normal), metals and glass keep diffuse; near-field AO, bent normals and roughness-dependent specular occlusion so wet crevices do not glow; reflection hierarchy with probe fallback; ripples and drip streaks.
- **E. Atmosphere and lens:** height fog with forward scattering in a low-res temporal froxel grid; godrays and local cones carved by shadows in the same pass; lens flares only on extreme emitters, with a toggle.
- **F. Tone map and optical texture:** one fused post pass in the order `HDR + volumetrics -> TAA/upscale -> optional sharpen -> energy-conserving bloom/halation/flares -> cos^4 vignette -> exposure -> AgX or ACES 2 with toe/shoulder -> 3D LUT -> grain -> dither`. Grain runs after TAA and tone mapping.

## 4. Capture, critique, refine: at least two rounds, three by default
Re-capture the exact baseline shots after each round and run:
```
python3 scripts/lookdev_check.py compare --before base/wide.png --after r1/wide.png --json-out r1/wide.json
python3 scripts/lookdev_check.py squint r1/wide.png --out r1/wide-squint.png
python3 scripts/lookdev_check.py curve --toe-power 1.6 --contrast 1.35 --grey-display 0.20 --white-x 2.16
```
`compare` exits 1 when nothing changed (a no-op edit) and, with `--strict`, on regression warnings (lifted black floor, crush, single-channel clipping, highlight noise, lost contrast). `curve` exits 1 when your tone curve breaks f(0)=0, C1 joins, monotonicity, the grey anchor or the white point. Open every frame and thumbnail yourself; numbers rank, they never approve.
1. **Macro:** shadows milky or crushed? Does the eye land on the intended anchor in the squint thumbnail? Did any pass break the budget? Fix these before details. Sign off lighting in clay first; when a fault's owner is unclear, capture isolation views and rank the layers with `attribute` (`references/layer-attribution.md`).
2. **Close-up:** stairs still too perfect, corners scrubbed clean, feet or props floating, wet recesses glowing, emitters clipping flat, skin or leaves reading as plastic? Fix the top 2-4 and re-capture the same views.
3. **Motion and switches:** shimmer on bevels and ripples, grain smearing or locked to the screen, fog banding, cascade swimming, exposure pops. Run the camera-move suite (dolly, truck, pan, orbit, crane, slow sub-pixel push) on scripted paths with fixed seeds, watch each as a real-fps MP4 (never GIF, `media-qa`, verify-and-qa pack) and run `flicker` on a still and on the push (`references/layer-attribution.md` section 6). Toggle every new switch off and prove the baseline returns: `compare --expect-identical` on the switched-off capture, pass cost back to 0 ms. This compares unrounded pixels composited over black, including 16-bit inputs. An explicit nonzero `--threshold` or `--tolerance` allows drift and is not an exact check.

Settle by experiment what a measurement can (fill vs bounce method, RT vs raster fallback at the target fps, chamfer vs normal bevel, toe parameters, grain scale). Mood, wear intensity, warmth and grain/vignette strength are the owner's: matched A/B pairs, owner picks (`look-change`).

## Rules
- Whole game before shader code; only the tech the game needs and can afford.
- Subtract fake light before adding post effects; world fill and character rim stay separate.
- Every addition has a switch, a measured ms cost on the bench path and matched captures; first render is never final.
- Real-build before/after and the owner's pick before merge; regression numbers are not approval.
