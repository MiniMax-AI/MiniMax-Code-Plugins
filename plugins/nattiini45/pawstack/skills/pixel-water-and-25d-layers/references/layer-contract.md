<!-- Adapted from Pixel Barista (MIT; CC0-1.0 art), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, SKILL.md and the upstream cheatsheet water-archetypes-cheatsheet.md (sections 1 and 4). Licence notice: NOTICE.md in this skill's folder. -->
# Layer contract

Four lossless PNG layers share one canvas: the scene's native pixel grid (upstream: 640x360, 2:1 isometric). One scene pixel is one engine unit. Every value below is the 8-bit channel value (0-255); a shader reading a normalised channel multiplies by 255 first.

| Layer | Channels | Contract |
| :--- | :--- | :--- |
| `base_clean.png` | RGB | The artwork with only the frozen white surf or waterfall foam repainted as plain water bed, so animated foam never doubles painted foam. At least 95 % of pixels stay identical to the source scene. |
| `water.png` | RGB | R = water type, G and B per type (table below). Values outside the type set are a contract break. |
| `walk.png` | RGB | R = walk signed distance field, G = elevation, B = surface material. |
| `depth.png` | RGBA | A = occluder mask, R and B = depth, G = occluder tag. |

## Water map (`water.png`)

| R | Type | Clock | G | B |
| :---: | :--- | :---: | :--- | :--- |
| 0 | Dry land, bridge decks, exposed boulders, boats, lily pads, foliage | none | 0 | 0 |
| 32 | Wet-sand swash on a beach | 7 FPS | `clamp(64 + sdf * 2)`, sdf < 0 = inland distance from the mean waterline | `clamp(obs_d * 4)` |
| 96 | Plunge pool, pond, lake | 7 FPS (calm lake 3 FPS) | `clamp(64 + sdf * 2)`, distance to banks, islets, lily pads | `clamp(plunge_d * 4)`, distance to the waterfall impact; 255 (any value >= 208) on a lake with no waterfall = calm lake |
| 128 | Creek, stream | 7 FPS | `clamp(64 + sdf * 2)`, distance to banks, piers | `clamp(obs_d * 4)` |
| 192 | Coastal ocean | 7 FPS | `clamp(64 + sdf * 2)`, sdf >= 0 = seaward distance from the waterline | `clamp(obs_d * 4)`, exposed dry rocks and hulls only |
| 224 | Rapid, step cascade | 9 FPS | 0 | 0 |
| 255 | Waterfall chute | 9 FPS | `clamp(h_above / 0.4)`, pixels above the plunge line | `clamp(edge_d * 4)`, distance to the cliff edge or a rock inside the chute |

Decoding in the shader: `sdf = (G - 64) * 0.5`, `obs_d = plunge_d = edge_d = B * 0.25`, `h_above = G * 0.4`. The shader routes by range (`R < 16` dry, `>= 240` waterfall, `>= 210` rapid, `80..150` pool or creek with `>= 112` creek, everything else ocean or swash with `< 64` swash), so anti-aliased or resampled maps silently change water type at every edge. Build every distance with `edt_2d` and gate the map with `python3 scripts/pixel_layer_utils.py check-water water.png` (exit 1 on any R outside 0, 32, 96, 128, 192, 224, 255 or a map with no water).

## Walk map (`walk.png`)

- **R, signed distance field** (`encode_walk_sdf`, CLI `encode-walk`): `R >= 128` walkable with `dist_in = (R - 128) * 0.5` px; `R < 128` blocked with `dist_out = (128 - R) * 0.5` px. A binary 0/255 map still answers "walkable?" but gives no wall normals; `qa_walk_depth.py` fails it.
- **G, elevation:** `G = round(elev_z * 4)`, 0 to 63.75 px (stairs, bridges, decks). Arched bridge: `elev_z = peak_z * 4 * t * (1 - t)` for span position `t` in 0..1.
- **B, surface:** 40 wood, 80 sand, 120 carpet or stairs, 160 trail, 200 stone, 240 wet swash (slows by 0.88 in the controller).
- **Runtime queries:** walkable when the bilinear SDF at the foot is at least 1.6 px (foot clearance); wall normal = SDF gradient over +-2 px. Binary fallback: five-point 2:1 foot ellipse `(0,0) (+-4,0) (0,+-2)` all walkable.
- Make open shore walkable up to the water edge (clearance handles the margin) and block only real footprints (boulders, trunks, lantern bases, bamboo clumps). Narrow corridors far from the bank read as invisible walls.

## Depth map (`depth.png`) and occlusion

- **Sort depth:** `D = y_foot + elev_z` in scene pixels, for actors and occluders alike.
- **Encoding** (`encode_depth_v2`): `A = 255` occluder, `A = 0` floor (floors, stairs, bridge decks never occlude feet); `R = floor(D / 2)`, `B = 255` when `floor(D)` is odd, so `D = 2R + (B >= 128)`; `R = 255, B = 255` (D = 511) is always in front. Occluder pixels take the ground-contact depth of the object they belong to, not their own y.
- **G tag:** 0 hard (walls, rails, pillars, trunks, props), 128 overhead (canopies, roof eaves), 255 soft (ankle-high foliage).
- **Occlusion rule** per actor sprite pixel at scene position p: drop the pixel when its sprite alpha is below 0.01; when `depth(p).A >= 128` and `D(p) > actor_depth`, the pixel is hidden, except for the player over an overhead tag (`90 <= G <= 178`) with sprite alpha above 0.55: there it draws on a 2x2 checker (`(x ^ y) & 1 == 0`) as `mix(colour, xray_tint, 0.56)` at alpha 0.86, `xray_tint = (132, 228, 216)`. NPCs never get the x-ray. Reference: `composite_actor`, CLI `occlude`.
- **Actor against actor:** draw order or z-index `round(D)`.
- Seated actors: make chair backs and table lips solid hard occluders (tag 0) so no x-ray checker shows on a visible seat.

## Import settings, any engine

- Point (nearest) filtering, no mipmaps, no lossy or block compression, clamp wrap, no premultiplied alpha on data maps.
- Data maps (water, walk, depth) are linear data: no sRGB decode, no colour management. Sample the clean base the same way and keep the shader math in the image's own 8-bit values, then convert once at output if the engine renders in linear space.
- Keep the source size; never resample a layer. Pixels per unit 1 (or one integer factor for the whole scene), integer camera zoom, pixel snapping on, no anti-aliasing or TAA over the scene.
- Texture coordinates: the formulas use image rows with y down (row 0 = top). Engines with v = 0 at the bottom flip v once in the sampler.
