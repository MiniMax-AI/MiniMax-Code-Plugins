<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-cinematic/references/lighting-and-tech-catalog.md. Licence notice: NOTICE.md in this skill's folder. -->
# Real-Time Lighting & Light-Transport Tech Catalog (High-FPS Selection Guide)

Never bolt every rendering technology onto every project. During **step 1 (whole-game analysis)**, match what the game actually contains (interiors, wet streets, characters, foliage, water, night neon, dynamic sun) against the hardware/FPS tier, then select only the highest-ROI technologies.

---

## 1. Whole-Game Tech Selection Matrix

| Technology | What it visibly fixes | Pick when the game has… | Typical Cost (1080p–1440p) | High-FPS Fallback (120 FPS / Non-RT) |
|---|---|---|---|---|
| **Hardware Ray Tracing (RT tier on)**: RT Shadows, RT Reflections, RTAO, ReSTIR DI/GI | Off-screen wet/glass reflections, true contact-hardening soft shadows without shadow acne, hundreds of shadowed neon/practical lights | RT-capable GPU (Metal RT, DXR, Vulkan RQ, UE5 HWRT) + wet/reflective architecture, dense night practicals, or dynamic sun | **0.8–2.5 ms** (half-res 1 spp + temporal/SVGF denoise) | Cached CSM + PCSS, Hi-Z SSR + local probes, GTAO, clustered/tiled lights |
| **Real-Time Multi-Bounce GI (Radiance-Cache / DDGI / Surfels / Lumen Surface Cache)** | True 2+ bounce **color bleeding** (brick warming stairs, grass tinting eaves, warm wood ceilings) reacting live to sun/doors/lamps | Dynamic time-of-day, open-world canyons, indoor-outdoor transitions, or destructible spaces | **0.8–1.8 ms** (1-ray trace or amortized probe update reading *previous* frame's lit cache → infinite bounces at 1-bounce cost) | Baked multi-bounce lightmaps + directional SH light probes + multi-bounce albedo AO + sunlit ground-bounce |
| **Screen-Space Contact Shadows & Height Self-Shadowing** | Grounds 1–10 cm details (shoes on stairs, curbs, eyelashes, gravel, mortar, overhanging stair nosings) so objects never float | **Almost every 3D game** (highest visual ROI per millisecond) | **0.15–0.30 ms** (8–16 short depth steps near camera) | Tight cascade near-plane + micro-cavity AO |
| **Area & Emissive Lights (`LTC` — Linearly Transformed Cosines)** | Broad realistic rectangular/tube specular bars from windows, storefronts, neon tubes, ceiling panels, and TVs on wet ground/stone/skin | Interiors, night streets, sci-fi corridors, showrooms, wet pavement under signs | **0.20–0.50 ms** (analytical LTC lookup table for key rect/tube lights; emissives feed GI cache) | Representative-point sphere/tube approximation + stretched anisotropic wet highlights |
| **Subsurface Scattering (`SSSS`) & Thin Translucency** | Live skin/ears/marble/wax glow under strong key/back light; sunlit tree leaves, curtains, paper, and cloth glowing warmly from behind | Characters/portraits, trees/parks/foliage, cloth/curtains, snow/wax | **0.20–0.40 ms** (separable screen-space SSS on skin mask + wrap/backlit foliage term) | Pre-integrated skin LUT + cheap backlit foliage wrap (`pow(saturate(dot(-L, V)), k)`) |
| **Micro-Surface BRDF Layers (Clearcoat, Anisotropy, Cloth Sheen)** | Car paint/lacquer/rain film (**clearcoat**), brushed metal handrails/escalators/hair/wet streaks (**anisotropy**), velvet/dust/fabric (**sheen**) | Vehicles, wet weather, hero characters/hair, architectural metal, upholstery | **~0.05–0.15 ms** (analytical GGX lobe extensions in main PBR shader) | Single GGX lobe with tuned F0 & roughness map |
| **Light Portals & Sky Visibility Volumes** | Guides sky/sun cleanly through doorways, windows, and subway entrances into dark rooms without leaking outdoor light through roofs/walls | Enterable interiors, tunnels, covered garages, subway wells, archways | **0.10–0.30 ms** (coarse 3D sky-vis clipmap/volume or analytical portal cards) | Baked indoor/outdoor enclosure mask + interior reflection/irradiance probes |
| **Water/Glass Caustics & Beer–Lambert Media Absorption** | Dancing focused light ribbons on wet seawalls/underwater floors + physical depth-based RGB extinction in water/heavy mist | Oceans, pools, harbors, rivers, aquariums, glass facades | **0.15–0.30 ms** (dual-layer projected caustic + `exp(-depth * sigma_rgb)`) | Animated projected caustic decal on shallow beds only |
| **Physical Auto-Exposure (`EV100` Histogram Adaptation)** | Natural eye/camera adjustment walking from dark stairwells into bright sun (~0.5–1.5 s smooth adaptation) | Mixed indoor/outdoor traversal or wide day/night luminance swings | **0.08–0.15 ms** (256-bin compute luminance histogram + weighted center metering) | Smooth time-of-day exposure curve (manual EV table) |
| **Local Volumetric Cones (Froxel Light Injection)** | Streetlamps, flashlights, vehicle headlamps, and doorway spill carving crisp lit cones through mist, dust, and rain | Night streets, stealth/horror flashlights, dusty interiors, foggy/rainy weather | **0.10–0.30 ms** (injected into the existing temporal froxel fog grid) | Soft additive depth-faded cone meshes on hero lamps only |

---

## 2. Real-Time Ray Tracing & Multi-Bounce GI Deep-Dive (RT tier)

When the target hardware has ray queries / RT cores and the RT tier is on, stay inside 60–120 FPS by combining **cheap 1-bounce tracing** with **persistent temporal caching**:

1. **Multi-Bounce Without Recursive Rays (Radiance-Cache Feedback):**
   - Tracing 3–4 bounces per pixel in real time destroys FPS.
   - Instead, maintain a **world-space radiance cache** (DDGI irradiance probe grid, surfel cache, voxel/clipmap surface cache, or screen-space history) storing each surface's *previous* frame lit radiance (`direct + previous_indirect`).
   - Trace **1 short/medium bounce ray** (at half/quarter res or amortized across probes over 4–8 frames). When the ray hits a surface, read `direct_at_hit + cached_indirect_at_hit`. Over 3–5 frames, bounce 1 feeds bounce 2 → 3 → ∞, producing rich multi-bounce color bleeding at 1-bounce GPU cost.
2. **Half-Res VNDF RT Reflections (`roughness ≤ 0.50`):**
   - Sample microfacet normals using Heitz VNDF GGX; trace 1 ray per half-res pixel (full-res only for mirror architectural glass `roughness < 0.06`).
   - Reproject temporally (depth + normal + roughness rejection, zero history on mirrors) and run 1–2 edge-aware à-trous spatial passes scaled by roughness.
   - Above `roughness > 0.50`, skip RT rays completely and read local reflection probes / sky dome attenuated by specular occlusion.
3. **RT Contact/Area Shadows & ReSTIR DI:**
   - For the primary sun or hero area light, trace 1–2 jittered cone rays toward the source disc/rect (using blue-noise / spatiotemporal reuse) to get exact **contact-hardening soft shadows** with zero cascade seams or peter-panning.
   - In scenes with dozens or hundreds of emissive/practical lights (neon streets, interiors), use **ReSTIR DI** (temporal + spatial reservoir resampling) to evaluate shadowed direct lighting from many emitters with only 1–2 shadow rays per pixel.
4. **Clean Degradation (RT tier off, non-RT GPU or 120 FPS cap):**
   - Never leave a scene broken without RT. Automatically map each RT effect to its high-FPS raster equivalent:
     - RT Shadows → Cached CSM + near-cascade PCSS + 8–16 step Screen-Space Contact Shadows
     - RT Reflections → Hi-Z SSR (roughness-gated) + parallax-corrected Reflection Probes
     - RT-GI / Multi-Bounce → Baked Lightmaps / SH Irradiance Probes + Sunlit Ground-Bounce Volume + Half-Res 1-Bounce SSGI + Multi-Bounce Albedo AO.

---

## 3. Real-Time Shader Light Quality Rules

1. **Physical light units & inverse-square falloff:** Author local lights in lumens/candela/nits with windowed smooth inverse-square falloff (`(1 - (d/R)^4)^2 / (d^2 + r_source^2)`), never linear falloff or unbounded point singularities.
2. **Source radius specular clamping (no pinpoint fireflies):** Widen GGX roughness analytically by each fixture's physical radius (e.g., streetlamp lens ~0.25 m, headlamp ~0.09 m, bare bulb ~0.03 m) or use LTC area shapes so wet streets and glossy floors show broad realistic light bars instead of aliasing 1-px white dots.
3. **Shadow-map hygiene:** Cache static light shadow maps (re-render only when dynamic casters move inside the frustum); scale normal bias smoothly at grazing sun angles (`dot(N, L) < 0.3`) to kill both shadow acne and peter-panning; back up CSM with short-range screen-space contact shadows so small geometry stays firmly grounded.
4. **Always pair emissive materials with light transport:** Any visible bright practical (window, neon tube, lamp shade, TV screen) should either emit into the GI cache or carry a matched motivated local/LTC light so nearby walls, stairs, and wet ground actually respond to it.
