<!-- Adapted from Pixel Barista (MIT; CC0-1.0 art), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, the upstream cheatsheet water-archetypes-cheatsheet.md, SKILL.md and shaders/pixel_water_25d.gdshader. Licence notice: NOTICE.md in this skill's folder. -->
# Water types: math and parameters

The reference implementation is `render_water_frame` in `scripts/pixel_layer_utils.py`; every engine port must match it (`frame` plus `compare`, see `references/engine-adapters.md`). This file names the parts so a port or a tweak keeps them.

## Shared rules

- **Integer grid:** `px = floor(uv * scene_size)`, sample every layer at `(px + 0.5) / scene_size` with point filtering. All math runs on integer pixel coordinates.
- **Stepped clocks:** `t7 = floor(t * calm_fps) / calm_fps` (calm_fps 7: ocean, swash, pools, creeks), `t9 = floor(t * fast_fps) / fast_fps` (fast_fps 9: waterfall, rapid), `t3 = floor(t * 3) / 3` (calm lake). Never smooth 60 FPS motion, soft edges or translucent fog.
- **2x2 Bayer:** `bayer2(x, y)` = 0, 0.5 on even rows and 0.75, 0.25 on odd rows (x even, x odd). Thresholds add `bay * k` so colour bands break into a fixed ordered dither.
- **Refraction:** shift the clean base lookup by -1, 0 or +1 px in x, and only take the neighbour when it has the same water type (ocean: any type 160..205); otherwise keep the pixel.
- **Hash:** `px_hash` is the fract-based hash `fract(p.xyx * 0.1031)`, `p3 += dot(p3, p3.yzx + 33.33)`, `fract((p3.x + p3.y) * p3.z)`. It decides sparkle colour only; fp32 GPUs flip a few of these pixels against the fp64 reference.
- **Directions** (unit vectors, scene pixels, y down): `coast_tangent` (0.8944, -0.4472) for a SW-NE beach, measured from two points on the mean waterline; `creek_flow_dir` (-0.8944, 0.4472) downstream; `rapid_flow_dir` (0.65, 0.76).

## Palettes (8-bit sRGB values, shader uniforms)

| Name | RGB | Name | RGB |
| :--- | :--- | :--- | :--- |
| foam_hi | 232, 246, 245 | sea_foam_hi | 224, 240, 236 |
| foam_mid | 184, 224, 220 | sea_foam_mid | 188, 222, 214 |
| aqua_strm | 132, 194, 190 | aqua_swsh | 128, 186, 170 |
| aqua_deep | 86, 154, 158 | caust_hi | 146, 202, 186 |
| wet_sand | 204, 170, 120 | caust_spk | 202, 232, 226 |
| wet_sand2 | 224, 192, 140 | | |

Sample real scene colours before changing a palette: the defaults suit a turquoise daytime scene. Keep daytime water free of extra Bayer lighting passes; reserve stepped 4x4 Bayer lighting for dusk, night and dim interiors.

## Coastal ocean (192) and swash (32), 7 FPS

- Project onto the coast: `u = dot(px, coast_tangent)`, `v_perp = dot(px, normal)`. Never use symmetric `sin(x) * cos(y)` (grid of dots) and never flip the sign of y (wavelets run perpendicular to the beach).
- Shoreline wiggle `2.1 sin(0.048 u + 0.85 t7) + 1.05 sin(0.125 u - 0.55 t7)`.
- Asymmetric surge on phase `fract(0.21 t7 + 0.07 sin(0.018 u))`: ease-out run-up below 0.38, crest hang to 0.50, smoothstep ebb to 1.0. Swash edge `2.5 - 9.7 surge + wiggle`, wet edge `-8 + 0.65 wiggle`.
- Three wave trains: swash edge, a mid-surf breaking line (`34 - 33 p2`) and an offshore crest (`68 - 44 p3`), each warped by the wiggle.
- Swash pixels behind the receding foam turn `wet_sand` then `wet_sand2` through Bayer-shifted thresholds.
- Open-water wavelets are anisotropic (frequency 0.48 across, 0.085 along the coast) so dashes lie parallel to the shore.
- Foam rings only around exposed obstacles (`obs_d < 6.5`). Submerged reef stays type 192 so it shimmers; putting it into `obs_d` paints a solid white blob (`obs_d < 1.8`).

## Waterfall (255), 9 FPS

- Carve every rock that sticks out of the chute to type 0 so the water splits into chutes.
- Ribbons scroll in y only: `y_fast = y - floor(48 t9)`, `y_mid = y - floor(30 t9)`, `y_slow = y - floor(18 t9)`; high x frequency (0.72, 0.44), low y frequency (0.11, 0.085). Equal diagonal `sin(x + y)` reads as knitted herringbone.
- Plunge base: where `h_above < 6.5 + splash_wob` it boils in `foam_hi`/`foam_mid`; edge mist where `edge_d < 1.7`.

## Plunge pool (96) and calm lake (96 with B >= 208)

- Pool: boil foam inside `plunge_d < 4.5 + 0.6 wob`; two staggered expanding rings (`3 + 14 fract(0.75 t7)` and the same plus 0.5) inside `plunge_d < 22`; bank contact ripples only where `sdf < 1.15` and `edge_mod > 0.18`, so shaded banks are not outlined in white; radial refraction `sin(0.45 plunge_d - 3.8 t7 + 0.08 x)`.
- Calm lake: a pool far from any waterfall has constant `plunge_d = 63.75`, where the ring term collapses into diagonal zebra stripes and 7 FPS distortion looks like boiling. The shader therefore branches to the mirror pond when `plunge_d >= 52`: 3 FPS, still glass, sparse relative-tint glints (`+20/28/25`, rare `+44/54/50`), +-1 px shimmer only on dark bank reflections (`R + G + B < 260`) or a rare breeze band. Event ripples (fish, leaves) are game-side effects on top.

## Creek (128) and rapid (224)

- Creek coordinates `u_flow = dot(px, creek_flow_dir)`, `v_bank` across; pebble refraction -1/0/+1 px along the flow; sparse 2:1 highlight dashes only inside `sdf > 2.2` and `sv > 0.87`.
- Rapid, 9 FPS: `u_rap = dot(px, rapid_flow_dir) - floor(32 t9)`, four stepped levels `foam_hi`, `foam_mid`, `aqua_strm`, `aqua_deep`.

## Clean base (`base_clean.png`)

1. Inside active water (192, 255, 224 and the plunge zone) find frozen painted foam: bright, desaturated pixels (`min(r, g, b) > 165` and `r > 180`, or `g > 185` inside chutes).
2. Replace only those with a depth-graded bed ramp sampled from clean open water nearby, broken by `bayer2`.
3. Leave deep water, shadows, pebbles, reflections and all dry land untouched. Gate: `python3 scripts/pixel_layer_utils.py compare scene.png base_clean.png --min-identical 95`.

Railings or glass in front of water: subtract their exact dry mask from the water map too (not only from the base), rebuild, render two `frame`s 0.65 s apart and gate them with `compare f0.png f1.png --mask rails.png --min-identical 100` (rails.png: R = 255 on the rails, 0 elsewhere).
