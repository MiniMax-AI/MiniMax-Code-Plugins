<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-cinematic/references/cinematography-and-atmospherics.md. Licence notice: NOTICE.md in this skill's folder. -->
# Game Cinematography, High-FPS Hybrid Lighting & Atmospherics

How to apply film-director cinematography (guiding the player's eye, emotional color scripting, hero three-point/rim separation, volumetric fog, godrays, and lens flares) while keeping real-time games locked at **60 to 120+ FPS**.

---

## 1. High-FPS Hybrid Lighting Architecture (30–120+ FPS)

Unlike offline film rendering, games split lighting across three tiers so static bounce costs almost zero GPU time while moving actors and weather stay fully responsive:

| System | Best for | Pros & Limits | High-FPS Real-Time Practice |
|---|---|---|---|
| **Baked Lighting** (lightmaps + directional SH probes) | Static architecture, rooms, alleys, multi-bounce color bleeding | Near-zero frame cost (`< 0.2 ms`), rich indirect bounce and deep crevice shadows; cannot move with dynamic walls/sun | Bake static bounce + ambient occlusion into lightmaps (or SH irradiance volumes/probes) and sample light probes on moving characters so actors inherit bounced wall color cheaply. |
| **Dynamic Real-Time Lighting** (CSM sun, local practicals, flashlights) | Moving characters, vehicles, flashlights, destructibles, time-of-day, weather | Fully reactive shadows & reflections; expensive if every light casts uncached shadows every frame | Use **Clustered / Tiled Deferred or Forward+** shading; cache static shadow maps for non-moving practicals (re-render only when a dynamic caster enters the frustum); cap shadow-casting local lights by screen coverage + distance LOD. |
| **Real-Time GI & Color Bleeding** (Lumen, RT-GI, SSGI, Ground Bounce) | Dynamic time-of-day, saturated wall/floor color bleed into shadows, dynamic bounce without baking | Bridges film and real-time; full-res multi-bounce RT kills FPS | Run GI at **half or quarter resolution** with temporal accumulation + edge-aware spatial denoising (SVGF / à-trous); pair cheap **multi-bounce albedo AO** + **sunlit ground-bounce / SH volumes** with short-range screen-space bounce (SSGI) when hardware RT exceeds the budget. |

### Performance Budget Tiers (Target Frame Allocation for Lookdev Passes)

Never turn on every cinematic pass at full resolution. Match technique fidelity to the project's FPS target (or the budget in the project's agent rules, which always wins):

| Target FPS (Total Frame) | Lookdev Lighting + GI + AO + Refl + Atmo + Post Budget | Recommended High-FPS Stack |
|---|---|---|
| **120+ FPS** (`≤ 8.3 ms`) | **~2.0–3.2 ms** | Baked lightmaps / SH volumes + CSM (3–4 cascades, cached far cascade) + half-res GTAO + multi-bounce albedo AO + distance-culled Hi-Z SSR (wet surfaces only) + coarse temporal froxel fog (`1/12`–`1/16` res) + single-pass AgX/H&D/vignette/grain/dither post. |
| **60 FPS** (`≤ 16.6 ms` / 10 ms engine cap) | **~3.5–5.5 ms** | Hybrid static irradiance/ground-bounce volumes + CSM with PCSS soft penumbra (near cascade only) + half-res GTAO + bent normals + 1-bounce SSGI or half-res denoised RT reflections + `160×90×64` temporal froxel fog with shadowed godrays + energy-conserving bloom/halation + AgX/H&D/LUT/grain. |
| **30 FPS / High-End Hero** (`≤ 33.3 ms`) | **~7–12 ms** | Hardware RT-GI / Lumen + VNDF RT reflections + full near-field contact shadows + higher-density temporal froxel volumetrics + full optical lens flare/DoF. |

### Universal High-FPS Guardrails
1. **Half/quarter-res + temporal accumulation** for every smooth-frequency pass (GTAO, SSGI, volumetric froxels, SSR/RT reflections, bloom/halation)—full resolution only for G-buffer/lighting, sharp mirrors, and final display/grain.
2. **Pack post-processing into minimal full-screen passes:** fuse exposure, optical vignetting, AgX + H&D tone mapping, 3D LUT lookup, post-TAA film grain, and triangular dither into **one** final fragment pass (`~0.25–0.45 ms` at 1080p) instead of 6 separate render-target round-trips.
3. **Compile out disabled features & guard shader complexity:** use specialization constants / preprocessor defines for toggleable features so off-switches cost `0.0 ms`, and monitor VGPR/register/Metal AGX IR pressure on uber-shaders.
4. **Distance LOD & roughness cutoffs:** skip POM, fine spall/wear micro-noise, puddle ripples, and SSR/RT rays beyond their visible screen-footprint or roughness cutoffs (`roughness > 0.50` falls back directly to probes/IBL; micro-wear fades cleanly to its spatial mean via pixel footprint `fw`).

---

## 2. Game Cinematography Principles & Light-Shaping Craft (Acting as the DP)

Most of what makes film frames unmistakable costs **nearly 0 ms**—it is how light is *placed, shaped, contrasted, and motivated*.

### A. Light Quality, Direction & Shadow Shaping
- **Hard Light vs. Soft Light (Source Angular Size):**
  - *Hard light* (small angular source: clear sun, bare bulb, spotlight) carves crisp, dramatic shadows and high micro-contrast.
  - *Soft light* (large angular source: window, overcast sky, diffused bounce card, softbox) wraps gently across form with wide, smooth shadow penumbras.
  - Always match shadow softness to real source size (**contact-hardening penumbra** via PCSS or RT area shadows: crisp right at the contact point, progressively softer farther from the caster).
- **Side / Raking / Grazing Light (75–90° across surfaces):**
  - Skimming light sideways across worn stairs, brick, plaster, stone, and damp pavement exaggerates every chip, bevel, scratch, and pore—turning flat textures three-dimensional without adding geometry.
- **Gobos / Light Cookies (Projected Shadow Patterns):**
  - Project subtle shadow masks (window blinds, tree foliage canopy, iron railings, fire escapes, stained glass) through key or practical lights to break up sterile empty walls and flat floors for almost zero GPU cost.
- **Bounce Light vs. Ambient Light:**
  - Treat **ambient** strictly as real occluded sky/environment visibility—never an unoccluded flat brightness floor. Use real **bounce light** (light reflecting off lit walls, floors, ceilings, or ground onto shadowed surfaces) to give shadows natural fill and subtle color bleeding.

### B. Cinematic Contrast Styles & Motivation
- **High-Key vs. Low-Key (Chiaroscuro):**
  - *High-Key* (low 1.5:1–3:1 key-to-fill ratio, open soft shadows): bright, airy, upbeat, clean architectural clarity.
  - *Low-Key / Chiaroscuro* (high 6:1–16:1+ key-to-fill ratio, deep shadow pools, carved bright accents): moody, dramatic, suspenseful, noir, grounded realism.
- **Motivated & Practical Lights:**
  - Every artificial light must justify itself via a visible **practical** (streetlamp, table lamp, neon sign, candle, headlight, TV screen) or an off-frame logical opening (window, doorway, skylight).
  - Add subtle **temporal motivation** where real fixtures move or flicker (warm firelight flutter, passing car headlights sweeping across a wall, gentle TV color shift, faint fluorescent hum) so spaces feel alive rather than frozen.
- **Backlit Silhouettes & Top-Down Pools:**
  - Place bright fog, doorways, or wet streets behind characters/arches for bold **silhouettes**; use motivated **top-down practical pools** (stairwell lamps, streetlamps) to carve strong vertical depth down walls and step nosings.

### C. Guiding the Player's Eye (Value Hierarchy & Focal Anchors)
Because players control the camera, lighting is your primary silent wayfinding tool:
- **Establish a 3-level luminance hierarchy:**
  1. **Primary focal anchor** (brightest motivated pool: sunlit doorway at the end of a dark corridor, warm overhead pool on a stairwell landing, glowing storefront or landmark silhouette).
  2. **Secondary navigation path** (rhythm of softer lamp pools, wet reflection ribbons leading down a street, light spilling across a threshold).
  3. **Quiet negative space** (darkened framing margins, shaded alcoves, unlit walls kept deliberately quiet so focal points read instantaneously).
- **Squint / thumbnail test:** Shrink a capture to ~160 px wide in grayscale—if the intended destination or subject doesn't immediately pull the eye before details are readable, lighting hierarchy is too uniform.

### D. Color Theory for Narrative Mood (While Protecting Physical Plausibility)
Use color temperature deliberately to shape emotional read without destroying neutral materials or skin tones:
- **Warm palettes (2000–3500 K amber, sodium, tungsten, firelight, golden sun):** signal safety, interior refuge, human warmth, nostalgia, or active destinations.
- **Cool palettes (6500–12000 K moonlight, twilight sky, overcast cyan/slate, fluorescent shadow):** evoke tension, exposure, isolation, night chill, or industrial scale.
- **Complementary warm-vs-cool depth separation:** pair warm motivated practicals or low sun highlights against cool Rayleigh/indigo shadows so foreground and background separate cleanly in depth without cranking global saturation.
- **Color discipline:** reserve high-saturation color for **light sources, reflections, and focal accents**; keep broad architectural surfaces and ambient shadows lower-chroma so neutral greys stay believable (`±4%` balance on neutral cards) and skin hues stay natural.

### E. Core Three-Point, Portrait Patterns & Rim Lighting — Environment vs. Hero Characters / Cutscenes
**Critical distinction so world lighting never breaks:**
- **Environments & World Geometry:** keep **zero** global unshadowed rim or flat fill lights. Unshadowed world rim lights ruin alley shadow ratios and paint fake white sun glints onto wet puddles.
- **Hero Characters, NPCs & Cutscenes:** apply **motivated, occlusion-aware three-point lighting** strictly to foreground characters/subjects when dramatic separation is needed:
  1. **Key Light:** primary brightest motivated light establishing facial/body modeling and grounded shadows.
  2. **Fill Light (or Negative Fill):** softer secondary bounce opposite the key reducing harsh shadows without erasing them—or negative fill on the shadow side to sculpt drama (2:1 to 8:1 ratio by mood).
  3. **Back / Rim Light (and Kicker):** separates dark hair, shoulders, and clothing from dark backgrounds via either a real backlit source/window or a **character-only, occlusion-gated grazing Fresnel rim** (`pow(1 - NdotV, 3..4) * sky_or_key_vis * character_mask`) that **never** fires inside pitch-black occluded spaces or onto world geometry/puddles.
- **Cutscene & Close-Up Portrait Lighting Recipes:**
  - **Rembrandt:** key ~45° off-axis and slightly high, carving a small lit triangle on the shadowed cheek under the eye (classic dramatic narrative).
  - **Butterfly (Paramount):** soft key centered in front and above the face, casting a small symmetrical butterfly shadow under the nose (glamour/heroic clarity).
  - **Short Lighting vs. Broad Lighting:** angle the key so the shadowed side of the face turns toward the camera (*Short* = sculpted, slimming, cinematic) vs. the lit side toward the camera (*Broad* = open, documentary).
  - **Kicker:** narrow grazing rim aimed at the rear jawline/cheek opposite the key in low-key scenes.

---

## 3. High-FPS Atmospherics & Restrained Lens Optics

Atmospherics separate foreground, midground, and background planes and give real-time lighting tangible air—without tanking FPS or turning shadows milky.

### A. Volumetric Fog & Aerial Perspective
- **Height-exponential fog + aerial scattering:** thin aerosol density exponentially with altitude (`exp(-h / scale_height)`) so valleys/streets hold crisp moisture and depth while upper skylines stay clear.
- **Directional phase function (Henyey–Greenstein, `g ≈ 0.65–0.80`):** scatter sunlight warmly forward around a low sun and cooler Rayleigh tones opposite the sun—never uniform flat grey distance fog.
- **Fast temporal froxel grid:** evaluate scattering and extinction in a camera-frustum 3D grid (e.g., `160×90×64` or `128×72×64` texels, exponential depth slices, reprojected temporally with 90–95% history weight + jittered slice depth), then integrate front-to-back in one compute pass (`~0.35–0.65 ms` at 1080p–1440p).

### B. Godrays, Volumetric Light Shafts & Local Light Cones
- **Physical shadow-carved shafts (preferred):** sample the sun's shadow cascade inside the froxel scattering pass. **Subtract shade from in-scatter** rather than adding a second glowing fog layer on top—this prevents milky grey double-haze and keeps shadowed pockets genuinely dark next to crisp shafts of sunlight through trees, windows, or building canyons.
- **Local volumetric light cones:** inject clustered local spotlights/practicals (streetlamps, flashlights, vehicle headlamps, doorway spill) with their shadow maps into the **same** temporal froxel grid (~0.1–0.3 ms extra) so beams cut through mist, dust, and rain cleanly.
- **Ultra-fast fallback (120 FPS / low-end GPUs):** when froxels exceed budget, use a half-res depth-occluded radial screen-space light-shaft pass gated strictly on the visible solar disc / window aperture (only when looking within ~50° of the source, attenuated softly so it never pops off-screen).

### C. Restrained Physical Lens Flares
- Apply subtle lens optics strictly in **scene-linear HDR space** (before tone mapping) and only for extreme emitters well above exposure white (sun peeking past an edge, intense oncoming headlamps, bright arc lights):
  - **Diffraction spikes / starburst:** aperture-blade count matching the camera lens (6–9 blades), fading smoothly below high luminance thresholds.
  - **Coated-prime ghosts:** ultra-faint, physically spaced opposing ghosts—never loud rainbow rings or screen-filling streaks that obstruct gameplay readability.
- Always expose a clean toggle (`--no-lens-flare` or gameplay/cutscene scaling) since aggressive flares hurt competitive/action readability.
