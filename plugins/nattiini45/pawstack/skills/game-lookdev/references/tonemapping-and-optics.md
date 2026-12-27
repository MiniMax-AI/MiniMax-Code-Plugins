<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-cinematic/references/tonemapping-and-optics.md. Licence notice: NOTICE.md in this skill's folder. -->
# Filmic Tone Mapping & Photochemical Optical Texture

Concrete math and pipeline rules for pillar F (tone mapping and optical texture). `scripts/lookdev_check.py curve` checks a toe/shoulder curve's invariants numerically.

---

## 1. Why Tone Mapping Fixes "Solid Weird Light"

Naive tone mapping (linear clamp, basic Reinhard, or naive per-channel S-curves) produces the classic synthetic CG look:
- **Per-channel hue collapse ("Notorious Six"):** Bright warm lights (e.g., `[12.0, 3.0, 0.4]`) clip red at `1.0` while green climbs, turning orange sodium lamps and sunset highlights into flat neon yellow or magenta plateaus.
- **Milky grey highlights:** Curves with no real white point (reaching `0.99` only at `30×–50×` middle grey) make sunlit surfaces and light sources look dull and grey instead of luminous white.
- **Flat/grey shadows:** Lifted black floors or weak linear toes (`power ≈ 1.0`) drain shadow depth even when scene lighting has strong contrast.

### Required Solution: Chromaticity-Aware Image Formation (AgX / ACES 2.0 / OpenDRT)

Use an **inset-matrix filmic transform (AgX)** as the default real-time filmic image formation:

1. **Inset matrix (Rec.709 / sRGB linear → working AgX gamut):** Rotates and attenuates primaries slightly inward toward white *before* the nonlinear curve so bright saturated stimuli converge gracefully toward achromatic white instead of skewing to neon primaries:
   ```text
   // Rec.709 AgX inset matrix as rows: out = M_in * rgb (three.js / Blender AgX values)
   M_in = [
     [0.84247906, 0.07843360, 0.07922375],
     [0.04232824, 0.87846864, 0.07916613],
     [0.04237565, 0.07843360, 0.87914297]
   ]
   ```
2. **Log2 encoding + Sensitometric H&D shaping (see Section 2):** Map scene-linear `[min_ev, max_ev]` around middle grey (`0.18`) through a smooth C¹ toe–midtone–shoulder curve.
3. **Sigmoid + saturation punch + outset matrix (`M_out = inverse(M_in)`):** Return to display-linear Rec.709 (or P3/Rec.2020 for HDR displays) and soft-clip gamut edges rather than hard-clamping single RGB channels.

*(For offline/OCIO workflows like Blender, Nuke, Houdini, Unreal OCIO: select **AgX** — with Punchy / Medium High Contrast look — or **ACES 2.0 Output Transform** directly in Color Management rather than hand-rolling a shader curve.)*

---

## 2. Authentic Sensitometric Film Shadow Toe & Shoulder (H&D Curve)

Photographic film follows the **Hurter–Driffield (H&D / D-log E)** characteristic curve:

1. **Shadow Toe (low exposure, < -1.5 EV below middle grey):**
   - Slopes gently into rich black instead of hitting a linear cliff or sitting on a lifted grey floor.
   - **Piecewise C¹ power-toe / softplus-log formulation** (John Hable / sensitometric log-toe):
     - In linear-to-display space: `y = y0 * (x / x0)^toe_power` for `x < x0`, with `toe_power ≈ 1.45–1.75` (richer shadow density than linear `1.0` without crushing dark detail into mud).
     - In log2 space around middle grey (`u = log2(x / 0.18)`): smooth softplus transition from midtone gamma (`~1.15–1.35`) down to toe slope (`~0.55–0.85` at night/long-toe, steeper `~1.0–1.2` for punchy daylight print stock).
   - **Invariants to verify:**
     - `f(0) = 0` strictly (zero milky black-floor lift).
     - Strictly monotonic (`f'(x) > 0`) and C¹ continuous across toe → linear → shoulder joins.
     - Scene middle grey `0.18` maps stably to display-linear `~0.18–0.21` (sRGB ~`118–126 / 255`).
2. **Highlight Shoulder (high exposure, > +1.5 EV above middle grey):**
   - Rolls smoothly to display white (`≥ 0.995`) around **+3.2 to +4.2 EV over middle grey** (`~9×–18×` middle grey, i.e., scene `1.6–3.3`), keeping specular glints and sky gradients smooth while letting genuine light emitters reach clean white.
3. **Neutrality check:**
   - Neutral grey cards must stay within `±4%` channel balance through the curve + grade, and mid-tone skin hues must not shift green/magenta.

---

## 3. Exact Post-Processing Pass Order

Pass ordering bugs silently destroy optical realism. Enforce this order:

1. **Scene-linear HDR lighting, reflections & volumetric froxel fog/godrays** (unclamped `RGBA16F` / `R11G11B10F`).
2. **TAA / Temporal Upscaling** (must happen *before* film grain and ideally before non-linear display encoding, using luminance-weighted / Reinhard-tonemapped neighborhood clamping internally).
3. **Contrast-Adaptive Sharpen (RCAS, optional)** — subtle, luminance-only, gated off in flat skies so it never sharpens noise.
4. **Energy-conserving Bloom, Physical Halation & Restrained Lens Flares** (scene-linear HDR):
   - Subtract the bloomed fraction from the source pixel before adding the blurred pyramid back so bloom spreads energy instead of brightening the whole frame.
   - **Halation:** isolate intense bright-to-dark transitions (high local bloom excess adjacent to dark scene luminance `< 1.0` exposed) and inject a tightly bounded warm red-orange halo (`~(1.0, 0.28, 0.08)`), capped so it never tints open highlights or bright walls.
   - **Restrained lens flares:** threshold strictly on extreme emitters well above exposure white (aperture diffraction spikes + faint coated-prime ghosts; toggleable for gameplay clarity).
5. **Natural Optical Vignetting** (scene-linear, pre-tone-map, fused into final post pass for high FPS):
   - Physical `cos⁴(θ)` lens falloff from camera FOV:
     ```text
     a  = (uv * 2.0 - 1.0) * tan_half_fov_xy
     c2 = 1.0 / (1.0 + dot(a, a))
     vig = 1.0 - strength * (1.0 - c2 * c2)   // strength ~ 0.06..0.14
     ```
6. **Exposure (manual or physically metered EV100)** — avoid aggressive local shadow lifting that fights pillar A's lighting ratio.
7. **Filmic Tone Mapping (AgX + H&D toe/shoulder) → Creative Grade / 3D LUT** (soft gamut edge after LUT).
8. **Post-Tone-Map Stochastic Film Grain** (display space, *after* TAA and tone mapping).
9. **Triangular Display Dither (`±1 / 255` step)** to eliminate 8-bit shadow banding in dark toes and smooth skies.

---

## 4. Photochemical Film Grain (Not Digital White Noise)

Raw per-pixel uniform random noise looks like cheap webcam static, aliases at 4K, and gets smeared by TAA. Authentic silver-halide / color-negative film grain has four properties (Newson, Delon & Galerne 2017):

1. **Exposure-density envelope (luminance bell curve):**
   - Grain is **strongest in dark-to-mid tones** (display luma `~0.10–0.45`), fades to zero in pure black (`< 0.02`, keeping deep toes clean), and rolls off smoothly in bright highlights/clear skies (`> 0.65–0.85`):
     ```text
     grain_weight = smoothstep(0.02, 0.14, y) * (1.0 - smoothstep(0.38, 0.72, y))
     ```
2. **Resolution-independent organic cluster size:**
   - Scale the grain sampling lattice relative to a fixed vertical reference (e.g., `1080p–1440p`) using smooth 2-octave variance-normalized interpolation so 4K renders show soft organic grain clumps (~1.2–1.6 px at 1080p equivalent) instead of sub-pixel digital sparkle.
3. **Subtle dye-cloud RGB correlation:**
   - Real color film has three stacked emulsion layers (C/M/Y) whose grains are partially correlated in luminance and weakly independent in chroma:
     ```text
     g_luma = sample_grain(p, seed, 0u)
     g_rgb  = vec3(g_luma) * 0.85 + vec3(
         sample_grain(p, seed, 1u),
         sample_grain(p, seed, 2u),
         sample_grain(p, seed, 3u)
     ) * 0.15   // keep chroma fraction subtle (0.08..0.20); 0.0 for pure monochrome stock
     ```
4. **Temporal refreshment without screen-door lock:**
   - Advance the RNG seed cleanly every rendered frame (or at 24 fps cadence in cinema mode) so grain lives in the emulsion rather than sticking to the glass when the camera pans.
   - Typical subtle gameplay amplitude: `0.008–0.018` in daylight, scaling up slightly (`~0.018–0.032`) in low-light night exposure.
