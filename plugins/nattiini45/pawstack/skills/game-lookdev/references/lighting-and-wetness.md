<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-cinematic/references/lighting-and-wetness.md. Licence notice: NOTICE.md in this skill's folder. -->
# Lighting Ratios, Damp Ground, Rain Reflections & Multi-Scale Occlusion

Concrete engineering patterns for pillar A (lighting) and pillar D (wetness, rain reflections, occlusion).

---

## 1. Killing Unmotivated Fill (Negative Fill in Real-Time Engines)

Flat, artificial 3D lighting almost always comes from **unoccluded additive fill** stacked on top of direct lights. Before tuning exposure or grading, audit and gate off every unmotivated term:

| Unmotivated source | Symptom in the frame | Physically grounded replacement |
|---|---|---|
| Constant `ambient` color floor | Shadows look milky grey; deep pockets match open shade | `0.0` constant floor; use sky-visibility-modulated SH9 / irradiance probes + bounded bounce |
| Unoccluded `HemisphereLight` (`mix(ground, sky, n.y*0.5+0.5)`) | Ceilings, stair undersides, and alley floors glow uniformly | Modulate upper lobe by sky visibility (GTAO / sky-vis volume / probe occlusion) and lower lobe by sunlit ground bounce visibility |
| Unshadowed **world** `rim` / back-fill directional light | Fake bright edges inside shadowed alleys and false sun glints on wet puddles | Remove from environment geometry completely; directional sky hemisphere carries cool fill naturally. *(Reserve occlusion-gated silhouette rim strictly for hero characters/cutscenes—see `cinematography-and-atmospherics.md`.)* |
| Ad-hoc `shade_fill` / `night_indigo` shadow-lift hacks | Washes out contrast ratio; paints shadows flat blue/slate | Let physical sky irradiance + 1-bounce GI + sensitometric toe govern shadow brightness and tint |
| Post-process veiling-glare black floor or aggressive local shadow lift | Blacks never reach film density even when lighting is dark | Keep black floor at `0.0` before the H&D toe; restrict local exposure shadow compression so dark crevices stay dark |

### Warm-vs-Cool Physical Separation (Without Paint Hacks)
- **Key (Direct Sunlight):** Color shifts naturally with solar elevation via atmospheric transmittance (Rayleigh + Mie): ~5800 K neutral-warm at high noon → ~3500–4300 K golden afternoon → ~2200–2900 K low horizon.
- **Fill (Sky Hemisphere):** In shadow, surfaces see only the upper sky dome (Rayleigh blue ~9,000–14,000 K clear sky, neutral ~6,500 K overcast) plus warm diffuse bounce off sunlit walls/ground.
- **Lighting ratio sanity check (clear outdoor daylight):**
  - Open sunlit face vs. open sky-lit shadow: ~**4:1 to 8:1** (2–3 stops).
  - Sunlit face vs. deep urban canyon / recessed stair cove / covered entryway: ~**12:1 to 32:1** (3.5–5 stops).
  - If open shade sits within ~1.5:1 of sunlit surfaces, an unoccluded fill term is still active.

### Preventing Dead `0.0` Black Crushes When Fill Is Removed
Deleting fake ambient works *only* if real indirect light reaches shaded geometry:
- Verify sky-visibility occlusion is strictly > 0 wherever any sky solid angle is visible.
- Use **multi-bounce AO approximation** (Jimenez et al. 2016) on diffuse indirect light so bright walls/floors bounce light into crevices (`ao_multibounce(ao, albedo)`), preventing dark muddy occlusion halos.
- Ensure at least one real bounce source is active so saturated sunlit walls/ground transfer real **color bleeding** into adjacent shadows (baked static lightmaps/SH probes, screen-space diffuse bounce / SSGI, sunlit ground bounce, Lumen, or hardware RT-GI—always sized to the FPS tier in `cinematography-and-atmospherics.md`).

---

## 2. Porosity-Driven Wetness & Damp Ground

When water coats or soaks a surface, optical response depends on **porosity** (Sébastien Lagarde, *Physically Based Wet Surfaces*; Lekner & Dorf 1988):

1. **Porous dielectrics** (asphalt, concrete, stone, brick, plaster, bare earth, raw wood):
   - Water fills microscopic air voids, raising the local index of refraction around surface grains so light undergoes more internal scattering before escaping.
   - **Diffuse albedo darkens** strongly: roughly **0.45×** on rough dark asphalt and **0.52–0.60×** on concrete/stone at full saturation (`wetness = 1.0`), modulated by material `porosity` (`0.0` smooth metal/glass → `1.0` raw stone/concrete/asphalt):
     ```text
     wet_albedo = mix(albedo, pow(albedo, 1.0 + porosity * wetness) * mix(1.0, 0.50, porosity * wetness), wetness)
     ```
   - **Microfacet roughness collapses** in two regimes:
     - *Damp / saturated pores* (`0 < wet < 0.6`): roughness drops from dry (~0.80–0.92) down to ~**0.22–0.38**.
     - *Standing water film / puddle* (`wet ≥ 0.6`, driven by micro-height cavities & world flatness `ng.y > 0.85`): water levels out micro-geometry, flattening the surface normal toward geometric up `(0, 1, 0)` and dropping roughness to **0.01–0.08** with water `F0 = 0.02`.
2. **Non-porous surfaces** (painted car bodies, glass, bare metal):
   - Diffuse albedo stays **unchanged** (`porosity = 0`).
   - Add a thin water clearcoat / micro-bead normal perturbation (`F0 = 0.02`, low roughness) on upward and windward faces.

### Height-Driven Puddle & Damp Recess Masking
Never paint puddles as soft blurry blobs across flat roughness:
- Drive puddle filling from **height map + low-frequency surface drainage noise + flatness (`smoothstep(0.85, 0.98, ng.y)`)**: water fills low cavities (grooves, worn stair depressions, cracked mortar, kerb gutters) first, leaving high aggregate peaks damp-rough around the rim.
- Keep a narrow **damp capillary margin** (higher darkness, medium roughness ~0.25–0.40) ringing every standing puddle so water transitions organically into dry stone.

---

## 3. Multi-Scale Occlusion, Bent Normals & Specular Occlusion

Damp ground and recessed stairs look fake whenever glossy reflections glow brightly inside dark crevices. Fix all three scales together:

1. **Macro/mid-scale occlusion (GTAO / HBAO / RT-AO):**
   - Typical half-res GTAO with a fixed `3 cm` tangent bias misses **5–25 mm** stair coves, kerb lips, and damp stone recesses.
   - Scale the tangent bias with camera distance (`~3–6 mm` up close, tapering to `~2–3 cm` at mid-distance) or pair a short contact horizon pass (0.3–0.6 m radius) with the scene-scale pass (4–30 m).
2. **Micro-scale cavity AO:**
   - Multiply material height/cavity AO (mortar joints, stone pores, stair riser coves) with screen-space AO—applying multi-bounce energy compensation to diffuse so light surfaces don't turn charcoal grey.
3. **Bent Normals & Specular Occlusion (Mandatory for Damp/Glossy Recesses):**
   - Compute the **bent normal** (mean unoccluded direction inside the horizon search) to bias indirect diffuse and specular environment lookups out of occluding walls.
   - Apply **roughness-dependent specular occlusion** (Lagarde & de Rousiers / Filament):
     ```text
     spec_occ = clamp(pow(NdotV + ao, exp2(-16.0 * roughness - 1.0)) - 1.0 + ao, 0.0, 1.0)
     ```
     At low roughness (wet puddle inside a dark doorway or under a stair overhang), `spec_occ` cleanly extinguishes leaked sky reflections where geometric occlusion blocks the reflection cone.

---

## 4. Real-Time Rain & Wet Reflections

When the scene has rain or a wet-weather state:

1. **Reflection hierarchy:**
   - **Primary:** Hardware ray-traced reflections (VNDF GGX importance sampled, temporal + edge-aware à-trous denoised) or hierarchical screen-space reflections (Hi-Z SSR, 24–32 steps, thickness-checked, fading smoothly at screen edges) or planar reflections for flat hero floors/plazas.
   - **Fallback:** Local reflection probes / parallax-corrected cubemaps → sky radiance dome (strictly attenuated by `spec_occ` and sky visibility).
2. **Anisotropic wet-pavement light streaks:**
   - Wet rough asphalt and stone stretch bright light reflections (streetlamps, headlamps, shop signs, windows) vertically toward the camera at grazing angles.
   - Model via view-aligned anisotropic GGX lobe (`alpha_along > alpha_across`, e.g., `0.12–0.18` along view vs. `0.015–0.03` across) or multi-tap vertical SSR convolution on rough wet films (`roughness 0.08–0.45`), tightening to crisp mirror reflections (`alpha ~ 0.006`) inside puddles.
3. **Rain animation cues (motion & vertical surfaces):**
   - **Standing puddles:** 2–3 layered expanding concentric ripple rings (time-staggered Voronoi cells) perturbing the flattened puddle normal, fading with distance to avoid aliasing.
   - **Vertical surfaces (walls, risers, columns):** gravity-aligned wet drip streaks narrowing roughness along downward flow lines, plus splash-back darkening on the bottom 25–45 cm above wet horizontal ground.
4. **Preventing reflection ringing & fireflies:**
   - Clamp extreme single-sample specular spikes before temporal accumulation/bloom (exposure-relative clamp, never a flat low clamp that kills highlights).
   - Filter high-frequency ripple/normal derivatives into effective GGX roughness (NDF specular AA) so distant rain ripples soften into sheen instead of sparkling white noise.
