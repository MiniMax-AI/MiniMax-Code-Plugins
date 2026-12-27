<!-- Adapted from Pixel Barista (MIT; CC0-1.0 art), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, shaders/pixel_water_25d.gdshader, shaders/actor_depth_occlude.gdshader, templates/scene_layers.gd, templates/player_25d.gd and SKILL.md step 5. Licence notice: NOTICE.md in this skill's folder. -->
# Engine adapters

Every port renders the same thing as the Python reference: `render_water_frame` for water, `composite_actor` for occlusion. Files below are embedded; unpack the ones you need:

```
python3 scripts/embedded_files.py list references/engine-adapters.md
python3 scripts/embedded_files.py extract references/engine-adapters.md --out <project dir> --only web/canvas_pixel_water.js
```

**Port check, any engine** (the bar every "run" label below met): render the fixture (`scripts/make_fixture.py`) at a fixed time, save a lossless 640x360 capture, and compare:
```
python3 scripts/pixel_layer_utils.py frame fx/base_clean.png fx/water.png ref_t0.5.png --t 0.5
python3 scripts/pixel_layer_utils.py compare ref_t0.5.png engine_t0.5.png --mask fx/water.png --min-identical 99.9
python3 scripts/pixel_layer_utils.py compare ref_occlude.png engine_occlude.png --tolerance 1
```
fp32 GPUs flip a few sparkle pixels (the `px_hash` decision) against the fp64 reference: expect 99.95 % or more of water pixels, never a wrong palette colour elsewhere. Below 99.9 % look at the diff (`--diff-out`): a wrong coordinate origin, filtering, sRGB conversion or time quantisation shows as whole regions.

The fixture's occlusion reference draws six actors (`--at X Y --depth D`, chained, each on the previous output): 284 200 240, 296 245 284, 394 128 168, 424 128 168 `--npc`, 0 250 290, 214 284 323, all with `fx/actor.png`.

## Godot 4

Status: **run**: Godot 4.8-stable official Linux x86_64 build, `--rendering-driver opengl3` (Compatibility renderer, Mesa llvmpipe 25.2.8) under Xvfb, 2026-12-18. Both shaders compile and both scripts parse (a planted syntax error in each fails the check); five water frames match the Python reference on 99.974 to 99.984 % of water pixels (the rest, 8 to 13 px a frame, are isolated single-pixel fp32 threshold flips, almost all the ocean sparkle hash); the six-actor occlusion capture is 100 % identical; `logic_check.gd` passes 26 of 26.

Project setup: Compatibility renderer was the tested path (Forward+ and Mobile not run); Project Settings, Rendering, Textures, Canvas Textures, Default Texture Filter = Nearest. Scene `Sprite2D` at the origin, `centered = false`, scale 1. The checks load PNGs at runtime with `Image.load_from_file`, so these editor settings are advice, not run: import every layer PNG with Compress Mode Lossless, Mipmaps off, Fix Alpha Border off, Premult Alpha off; integer camera zoom; Snap 2D Transforms to Pixel on.

1. Water: put `pixel_water_25d.gdshader` on the scene `Sprite2D` (texture = `base_clean.png`), set `water_map`, `coast_tangent`, `creek_flow_dir`, `rapid_flow_dir` for the scene. `time_sec` (pawstack addition) stays -1 to use `TIME`, or set it to drive, pause or test the clock.
2. Actors: `actor_depth_occlude.gdshader` on every character `Sprite2D`, `depth_map` = `depth.png`; the script sets `actor_depth = position.y + elevation_z` each frame. The shader reads the sprite's world position, so the scene must sit at the origin with 1 unit per pixel.
3. `scene_layers.gd` (class `SceneLayers25D`: walk SDF queries, nav polygons from `scene_meta.json`, L key cycles walk, depth and water overlays on a `DebugOverlay` sprite) and `player_25d.gd` (8-direction WASD and click movement, SDF wall sliding, slope and surface speed, `z_index = round(D)`). Expected sheet rows: 0 N, 1 NE, 2 E, 3 SE, 4 S, 5 NW, 6 W, 7 SW.

Bugs fixed against upstream, each shown failing on the upstream file first (`logic_check.gd`, 7 failures upstream, 0 here): click-to-move picked the vertically mirrored sheet row (north faced south, NE faced SE) because the sector table assumed y up; the binary walk fallback and `get_elevation` counted R = 127 (blocked) as walkable (`>= 0.498`, now `>= 0.5`).

Checks (copy the files under `res://pixelwater/`; Linux without a display needs `xvfb-run`; Godot exits 0 on shader compile errors, so `scripts/godot_check.py` fails on the error lines instead):
```
godot --headless --path <project> --import
python3 scripts/godot_check.py --godot godot --project <project> --xvfb --script res://pixelwater/tests/load_check.gd --marker "LOAD_CHECK_DONE bad=0"
python3 scripts/godot_check.py --godot godot --project <project> --xvfb --script res://pixelwater/tests/logic_check.gd --marker "LOGIC_CHECK_DONE fails=0" -- <fixture dir>
python3 scripts/godot_check.py --godot godot --project <project> --xvfb --script res://pixelwater/tests/render_frames.gd --marker RENDER_FRAMES_DONE -- <fixture dir> <out dir>
```
`render_frames.gd` writes `godot_water_t0.0.png` to `godot_water_t2.3.png` and `godot_occlude.png` for the port check above. A planted syntax error in either shader or script must turn the load check into exit 1.

<!-- embedded-file: pixelwater/shaders/pixel_water_25d.gdshader sha256=94b919604da081a88462d88f01a6aba5255d3e63483ba13fe6ac7a17fff70406 -->
```glsl
// Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, shaders/pixel_water_25d.gdshader. Licence notice: NOTICE.md in this skill's folder.
shader_type canvas_item;
render_mode unshaded;

// Stepped pixel water for every water type in one shader, keyed by water_map.r:
//   0 dry (untouched), 32 wet-sand swash, 96 plunge pool or calm lake (B >= 208), 128 creek,
//   192 coastal ocean, 224 rapid, 255 waterfall. TEXTURE is the clean base layer.
// time_sec >= 0 drives the animation (tests, pause, replays); below 0 the shader uses TIME.

uniform sampler2D water_map : filter_nearest, repeat_disable;
uniform vec2 scene_size = vec2(640.0, 360.0);
uniform float calm_fps = 7.0;
uniform float fast_fps = 9.0;
uniform float time_sec = -1.0;

// Unit tangent and flow directions (defaults: 2:1 SW-NE coast, NE-to-SW creek)
uniform vec2 coast_tangent  = vec2(0.8944, -0.4472);
uniform vec2 creek_flow_dir = vec2(-0.8944, 0.4472);
uniform vec2 rapid_flow_dir = vec2(0.65, 0.76);

// Mountain / Creek / Waterfall Palette
uniform vec3 foam_hi   : source_color = vec3(0.910, 0.965, 0.961);
uniform vec3 foam_mid  : source_color = vec3(0.722, 0.878, 0.863);
uniform vec3 aqua_strm : source_color = vec3(0.518, 0.761, 0.745);
uniform vec3 aqua_deep : source_color = vec3(0.337, 0.604, 0.620);

// Coastal Ocean / Wet-Sand Swash Palette
uniform vec3 sea_foam_hi  : source_color = vec3(0.878, 0.941, 0.925);
uniform vec3 sea_foam_mid : source_color = vec3(0.737, 0.871, 0.839);
uniform vec3 aqua_swsh    : source_color = vec3(0.502, 0.729, 0.667);
uniform vec3 caust_hi     : source_color = vec3(0.573, 0.792, 0.729);
uniform vec3 caust_spk    : source_color = vec3(0.792, 0.910, 0.886);
uniform vec3 wet_sand     : source_color = vec3(0.800, 0.667, 0.471);
uniform vec3 wet_sand2    : source_color = vec3(0.878, 0.753, 0.549);

float px_hash(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float bayer2(vec2 ip) {
	int ix = int(ip.x) & 1;
	int iy = int(ip.y) & 1;
	if (iy == 0) return (ix == 0) ? 0.0 : 0.5;
	return (ix == 0) ? 0.75 : 0.25;
}

void fragment() {
	vec2 px = floor(UV * scene_size);
	vec2 snapped_uv = (px + 0.5) / scene_size;
	vec4 base_col = texture(TEXTURE, snapped_uv);
	vec3 wm = texture(water_map, snapped_uv).rgb;
	int wtype = int(round(wm.r * 255.0));

	if (wtype < 16) {
		COLOR = base_col;
	} else {
		float T = time_sec >= 0.0 ? time_sec : TIME;
		float t7 = floor(T * calm_fps) / calm_fps;
		float t9 = floor(T * fast_fps) / fast_fps;
		float t3 = floor(T * 3.0) / 3.0; // mirror pond runs at 3 FPS
		float bay = bayer2(px);
		vec3 out_rgb = base_col.rgb;

		if (wtype >= 240) {
			// === 1) CLIFF WATERFALL (wtype == 255) ===
			float h_above = wm.g * 255.0 * 0.4;
			float edge_d = wm.b * 255.0 * 0.25;
			float y_fast = px.y - floor(t9 * 48.0);
			float y_mid  = px.y - floor(t9 * 30.0);
			float y_slow = px.y - floor(t9 * 18.0);
			float jet1 = sin(px.x * 0.72 + sin(px.x * 0.19) * 1.4) * 0.55 + sin(y_fast * 0.11 + px.x * 0.37) * 0.45;
			float jet2 = sin(px.x * 0.44 + 1.7) * 0.50 + sin(y_mid * 0.085 - px.x * 0.21) * 0.50;
			float droplet = sin(px.x * 1.15 + y_fast * 0.24) * cos(px.x * 0.63 - y_slow * 0.16);
			float splash_wob = sin(px.x * 0.32 + t9 * 6.5) * 2.3 + cos(px.x * 0.78 - t9 * 8.5) * 1.3;

			if (h_above < 6.5 + splash_wob) {
				out_rgb = (h_above < 3.6 + splash_wob * 0.65 || droplet > 0.12) ? foam_hi : foam_mid;
			} else if (edge_d < 1.7 && (jet2 > -0.10 || droplet > 0.20)) {
				out_rgb = (jet1 > 0.25) ? foam_hi : foam_mid;
			} else if (jet1 > 0.52 || (jet1 > 0.28 && droplet > 0.35)) {
				out_rgb = foam_hi;
			} else if (jet2 > 0.22 || (jet1 > 0.05 && bay < 0.5)) {
				out_rgb = foam_mid;
			} else if (jet2 > -0.28 + bay * 0.35) {
				out_rgb = aqua_strm;
			} else {
				out_rgb = aqua_deep;
			}
		} else if (wtype >= 210) {
			// === 2) FROTHY RAPID DROP (wtype == 224) ===
			vec2 rf = normalize(rapid_flow_dir);
			vec2 rp = vec2(rf.y, -rf.x);
			float u_rap = dot(px, rf) - floor(t9 * 32.0);
			float v_rap = dot(px, rp);
			float f1 = sin(u_rap * 0.18 + sin(v_rap * 0.42) * 1.6) * 0.55 + cos(v_rap * 0.68 - u_rap * 0.12) * 0.45;
			float f2 = sin(px.x * 0.62 + px.y * 0.55 - t9 * 10.0) * cos(px.x * 0.48 - px.y * 0.72);
			if (f1 > 0.35 || (f1 > 0.05 && f2 > 0.25)) {
				out_rgb = (f1 > 0.62 || f2 > 0.48) ? foam_hi : foam_mid;
			} else if (f1 > -0.15 + bay * 0.35) {
				out_rgb = aqua_strm;
			} else {
				out_rgb = aqua_deep;
			}
		} else if (wtype >= 80 && wtype <= 150) {
			// === 3) PLUNGE POOL (96) & FLOWING CREEK (128) ===
			bool is_creek = (wtype >= 112);
			float sdf = (wm.g * 255.0 - 64.0) * 0.5;
			float plunge_d = wm.b * 255.0 * 0.25;
			vec2 cf = normalize(creek_flow_dir);
			vec2 cb = vec2(cf.y, -cf.x);
			float u_flow = is_creek ? dot(px, cf) : (-px.x * 0.6 + px.y * 0.8);
			float v_bank = is_creek ? dot(px, cb) : (px.x * 0.8 + px.y * 0.6);

			float ring1 = 3.0 + fract(t7 * 0.75) * 14.0;
			float ring2 = 3.0 + fract(t7 * 0.75 + 0.5) * 14.0;
			float wob = sin(px.x * 0.24 + px.y * 0.18 + t7 * 5.0) * 2.2;
			float shore_ring = 1.4 + fract(t7 * 0.40 + u_flow * 0.014) * 3.2;
			float edge_mod = sin(u_flow * 0.24 - t7 * 2.8) * 0.65 + cos(v_bank * 0.31 + t7 * 1.6) * 0.35;

			bool is_calm_lake = (!is_creek && plunge_d >= 52.0);
			if (is_calm_lake) {
				// === 5) MIRROR POND (calm lake, 3 FPS, mostly still glass) ===
				float edge_pond = sin(px.x * 0.22 - t3 * 1.1) * 0.6 + cos(px.y * 0.28 + t3 * 0.8) * 0.4;
				if (sdf < 1.25 && edge_pond > 0.68) {
					out_rgb = clamp(base_col.rgb + vec3(18.0, 24.0, 22.0) / 255.0, 0.0, 1.0);
				} else {
					bool drew_glint = false;
					if (sdf > 2.8) {
						float ly = px.y * 0.68 + sin(px.x * 0.055 + t3 * 0.45) * 1.15;
						float lx = px.x * 0.11 - t3 * 0.65 + sin(px.y * 0.21) * 1.4;
						float cg = sin(ly) * (0.5 + 0.5 * sin(lx)) * cos(px.x * 0.042 - px.y * 0.075 + t3 * 0.35);
						if (cg > 0.945) {
							vec3 boost = (cg > 0.978 && px_hash(px) > 0.55) ? vec3(44.0, 54.0, 50.0) : vec3(20.0, 28.0, 25.0);
							out_rgb = clamp(base_col.rgb + boost / 255.0, 0.0, 1.0);
							drew_glint = true;
						}
					}
					if (!drew_glint) {
						bool is_refl = (sdf >= 1.2 && sdf < 18.0 && (base_col.r + base_col.g + base_col.b) * 255.0 < 260.0);
						float breeze = sin(px.y * 0.34 - t3 * 0.95 + sin(px.x * 0.06 + t3 * 0.3) * 1.6);
						float dx = 0.0;
						if (is_refl) {
							dx = (breeze > 0.78) ? 1.0 : ((breeze < -0.82) ? -1.0 : 0.0);
						} else if (sdf >= 3.0 && breeze > 0.92) {
							dx = 1.0;
						}
						if (dx != 0.0) {
							vec2 s_uv = (vec2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
							int s_wt = int(round(texture(water_map, s_uv).r * 255.0));
							out_rgb = (s_wt == wtype) ? texture(TEXTURE, s_uv).rgb : base_col.rgb;
						}
					}
				}
			} else if (!is_creek && plunge_d < 4.5 + wob * 0.6) {
				out_rgb = (plunge_d < 2.5 + wob * 0.4) ? foam_hi : foam_mid;
			} else if (!is_creek && plunge_d < 22.0 && (abs(plunge_d - ring1) < 1.05 || abs(plunge_d - ring2) < 0.95) && sin(px.x * 0.35 + px.y * 0.25) > -0.15) {
				out_rgb = (plunge_d < 13.0) ? foam_mid : aqua_strm;
			} else if (sdf < 1.15 && edge_mod > 0.18) {
				out_rgb = (!is_creek && edge_mod > 0.55) ? foam_mid : aqua_strm;
			} else if (abs(sdf - shore_ring) < 0.60 && sdf < 4.5 && edge_mod > 0.38) {
				out_rgb = aqua_strm;
			} else {
				bool drew_dash = false;
				if (is_creek && sdf > 2.2) {
					float s_v = v_bank * 0.52 + sin(u_flow * 0.06 - t7 * 1.4) * 1.2;
					float s_u = u_flow * 0.12 - t7 * 2.8 + sin(v_bank * 0.20) * 1.5;
					float sv = sin(s_v) * (0.55 + 0.45 * sin(s_u));
					if (sv > 0.87) {
						out_rgb = (sv > 0.94) ? foam_mid : aqua_strm;
						drew_dash = true;
					}
				} else if (!is_creek && sdf > 3.0) {
					if (sin(plunge_d * 0.55 - t7 * 3.2) * cos(px.x * 0.14 + px.y * 0.12) > 0.84) {
						out_rgb = aqua_strm;
						drew_dash = true;
					}
				}
				if (!drew_dash) {
					float rip = is_creek
						? sin(u_flow * 0.26 - t7 * 4.2 + sin(v_bank * 0.18) * 1.6)
						: sin(plunge_d * 0.45 - t7 * 3.8 + px.x * 0.08);
					float dx = is_creek ? ((rip > 0.58) ? -1.0 : ((rip < -0.58) ? 1.0 : 0.0)) : ((rip > 0.62) ? 1.0 : ((rip < -0.62) ? -1.0 : 0.0));
					vec2 s_uv = (vec2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
					int s_wt = int(round(texture(water_map, s_uv).r * 255.0));
					out_rgb = (s_wt == wtype) ? texture(TEXTURE, s_uv).rgb : base_col.rgb;
				}
			}
		} else {
			// === 4) COASTAL OCEAN (192) & WET-SAND SWASH (32) ===
			float sdf = (wm.g * 255.0 - 64.0) * 0.5;
			float obs_d = wm.b * 255.0 * 0.25;
			vec2 ct = normalize(coast_tangent);
			vec2 cn = vec2(-ct.y, ct.x);
			float u = dot(px, ct);
			float v_perp = dot(px, cn);
			float wiggle = sin(u * 0.048 + t7 * 0.85) * 2.1 + sin(u * 0.125 - t7 * 0.55) * 1.05;
			float raw_phase = fract(t7 * 0.21 + sin(u * 0.018) * 0.07);
			float surge;
			if (raw_phase < 0.38) {
				float s = raw_phase / 0.38;
				surge = 1.0 - (1.0 - s) * (1.0 - s);
			} else if (raw_phase < 0.50) {
				surge = 1.0 - (raw_phase - 0.38) * 0.4;
			} else {
				float s = (raw_phase - 0.50) / 0.50;
				surge = 0.95 * (1.0 - s * s * (3.0 - 2.0 * s));
			}
			float edge_sdf = 2.5 - surge * 9.7 + wiggle;
			float wet_edge = -8.0 + wiggle * 0.65;
			float p2 = fract(t7 * 0.21 + 0.48 + sin(u * 0.024) * 0.06);
			float crest2_sdf = 34.0 - p2 * 33.0 + wiggle * 1.15;
			float p3 = fract(t7 * 0.21 + 0.14 + sin(u * 0.020) * 0.05);
			float crest3_sdf = 68.0 - p3 * 44.0 + wiggle * 1.3;
			float lace_val = (sin((px.x + floor(t7 * 2.5)) * 0.42 + px.y * 0.28)
				+ cos(px.x * 0.26 - (px.y + floor(t7 * 2.0)) * 0.48)) * 0.5;

			if (wtype < 64) {
				if (sdf >= edge_sdf) {
					float db = sdf - edge_sdf;
					if (db < 1.85) out_rgb = sea_foam_hi;
					else if (db < 3.6 && lace_val > -0.1 + bay * 0.5) out_rgb = sea_foam_mid;
					else if (db < 5.2 && lace_val > 0.38) out_rgb = sea_foam_hi;
					else out_rgb = aqua_swsh;
				} else if (sdf >= wet_edge) {
					float dry_t = (edge_sdf - sdf) / max(1.0, edge_sdf - wet_edge);
					if (dry_t < 0.55 + bay * 0.22) out_rgb = wet_sand;
					else if (dry_t < 0.85 + bay * 0.18) out_rgb = wet_sand2;
				}
			} else {
				float dist_edge = sdf - edge_sdf;
				float d2 = abs(sdf - crest2_sdf);
				float ring_r = 1.4 + fract(t7 * 0.45 + u * 0.012) * 4.2;
				if (dist_edge < 0.0) out_rgb = wet_sand;
				else if (dist_edge < 1.9) out_rgb = sea_foam_hi;
				else if (dist_edge < 5.5 && lace_val > 0.15 + (dist_edge - 1.9) * 0.12) out_rgb = (lace_val > 0.48) ? sea_foam_hi : sea_foam_mid;
				else if (p2 > 0.12 && p2 < 0.96 && d2 < 2.1 && ((d2 < 1.15 && lace_val > -0.35) || lace_val > 0.08)) out_rgb = (d2 < 1.15 && lace_val > -0.35) ? sea_foam_hi : sea_foam_mid;
				else if (p2 > 0.25 && (sdf - crest2_sdf) > 0.0 && (sdf - crest2_sdf) < 5.5 && lace_val > 0.45) out_rgb = sea_foam_mid;
				else if (obs_d < 6.5 && (obs_d < 1.35 || (abs(obs_d - ring_r) < 0.85 && lace_val > -0.10))) out_rgb = (obs_d < 1.6) ? sea_foam_hi : sea_foam_mid;
				else if (abs(sdf - crest3_sdf) < 1.15 && lace_val > 0.28) out_rgb = (lace_val > 0.52) ? caust_spk : caust_hi;
				else {
					float wave_u = u * 0.085 + sin(v_perp * 0.16) * 1.3;
					float wave_v = v_perp * 0.48 - t7 * 1.55 + sin(u * 0.05) * 1.15;
					float w_crest = sin(wave_v) * (0.52 + 0.48 * sin(wave_u + sin(wave_v * 0.35)));
					float w_crest2 = sin(v_perp * 0.29 - t7 * 1.05 + u * 0.025) * cos(u * 0.068 - t7 * 0.35);
					if (sdf > 5.0 && (w_crest > 0.86 || w_crest2 > 0.82)) {
						out_rgb = (w_crest > 0.94 && px_hash(px) > 0.45) ? caust_spk : caust_hi;
					} else {
						float rip = sin(px.y * 0.32 + t7 * 3.2 + px.x * 0.07);
						float dx = (rip > 0.55) ? 1.0 : ((rip < -0.55) ? -1.0 : 0.0);
						vec2 s_uv = (vec2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
						int s_wt = int(round(texture(water_map, s_uv).r * 255.0));
						out_rgb = (s_wt >= 160 && s_wt <= 205) ? texture(TEXTURE, s_uv).rgb : base_col.rgb;
					}
				}
			}
		}
		COLOR = vec4(out_rgb, base_col.a);
	}
}
```

<!-- embedded-file: pixelwater/shaders/actor_depth_occlude.gdshader sha256=0f60fe8d929b3de4e47bdc65bd512314b430c3b88d5112a2c54469044b5c2858 -->
```glsl
// Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, shaders/actor_depth_occlude.gdshader. Licence notice: NOTICE.md in this skill's folder.
shader_type canvas_item;
render_mode unshaded;

// Per-pixel 2.5D occlusion for actor sprites over a pre-rendered scene drawn at the origin, 1 scene px = 1 unit.
// depth_map RGBA: A > 0.5 occluder, A = 0 floor; D = R * 510 + (B > 0.5 ? 1 : 0) (511 = always in front);
// G tag: 0 hard (hide), 0.5 overhead canopy (player 2x2 checker x-ray), 1.0 soft foliage (hide).

uniform sampler2D depth_map : filter_nearest, repeat_disable;
uniform vec2 scene_size = vec2(640.0, 360.0);
uniform float actor_depth = 0.0; // set every frame: foot y + elevation_z
uniform bool is_player = true;
uniform bool depth_v2 = true;
uniform vec3 xray_tint = vec3(0.518, 0.894, 0.847);

varying vec2 v_scene_uv;

void vertex() {
	vec2 world_pos = (MODEL_MATRIX * vec4(VERTEX, 0.0, 1.0)).xy;
	v_scene_uv = world_pos / scene_size;
}

void fragment() {
	vec4 col = texture(TEXTURE, UV);
	if (col.a < 0.01) {
		discard;
	}
	if (v_scene_uv.x >= 0.0 && v_scene_uv.x <= 1.0 && v_scene_uv.y >= 0.0 && v_scene_uv.y <= 1.0) {
		vec4 d = texture(depth_map, v_scene_uv);
		if (d.a > 0.5) {
			float d_px = d.r * 510.0 + ((depth_v2 && d.b > 0.5) ? 1.0 : 0.0);
			if (d_px > actor_depth) {
				if (depth_v2 && is_player && col.a > 0.55 && d.g > 0.35 && d.g < 0.70) {
					vec2 sp = floor(v_scene_uv * scene_size);
					int checker = (int(sp.x) ^ int(sp.y)) & 1;
					if (checker == 0) {
						COLOR = vec4(mix(col.rgb, xray_tint, 0.56), 0.86);
					} else {
						discard;
					}
				} else {
					discard;
				}
			} else {
				COLOR = col;
			}
		} else {
			COLOR = col;
		}
	} else {
		COLOR = col;
	}
}
```

<!-- embedded-file: pixelwater/scripts/scene_layers.gd sha256=0f8e19debb13ddbb7fadc41f4b946b29c602b9cda1f4e0b557c105c6d30c2cfa -->
```gdscript
# Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, templates/scene_layers.gd. Licence notice: NOTICE.md in this skill's folder.
extends Node2D
class_name SceneLayers25D

## Walk SDF and elevation queries, scene_meta.json loader and L-key layer inspector.
##   - walk R: signed distance field (R >= 128 walkable, 0.5 px steps); binary 0/255 maps still work
##   - NavigationRegion2D built from scene_meta.json nav_polygons (pixel_layer_utils.py nav-polys)

@export var walk_texture: Texture2D
@export var depth_texture: Texture2D
@export var water_texture: Texture2D
@export var scene_meta_path: String = "res://scene_meta.json"
@export var scene_size := Vector2i(640, 360)
@export var sdf_foot_clearance: float = 1.6

var _walk_img: Image
var _walk_is_sdf: bool = false
var _debug_mode: int = 0 # 0=Off, 1=Walk+SDF, 2=Depth+XRay, 3=Water SDF
var scene_meta: Dictionary = {}

@onready var _debug_overlay: Sprite2D = get_node_or_null("DebugOverlay")
@onready var _debug_label: Label = get_node_or_null("DebugHUD/InfoLabel")


func _ready() -> void:
	if walk_texture:
		_walk_img = walk_texture.get_image()
		if _walk_img.is_compressed():
			_walk_img.decompress()
		_detect_walk_sdf()
	_load_scene_meta()
	if _debug_overlay:
		_debug_overlay.visible = false
	_update_debug_ui()


func _detect_walk_sdf() -> void:
	if _walk_img == null:
		return
	for y in range(0, scene_size.y, 6):
		for x in range(0, scene_size.x, 6):
			var rv := int(round(_walk_img.get_pixel(x, y).r * 255.0))
			if (rv >= 4 and rv <= 124) or (rv >= 132 and rv <= 251):
				_walk_is_sdf = true
				return


func _load_scene_meta() -> void:
	if scene_meta_path.is_empty() or not FileAccess.file_exists(scene_meta_path):
		return
	var txt := FileAccess.get_file_as_string(scene_meta_path)
	var parsed = JSON.parse_string(txt)
	if parsed is Dictionary:
		scene_meta = parsed
		_build_nav_region_from_meta()


func _build_nav_region_from_meta() -> void:
	if not scene_meta.has("nav_polygons") or get_node_or_null("AutoNavRegion") != null:
		return
	var polys = scene_meta["nav_polygons"]
	if not (polys is Array) or polys.is_empty():
		return
	var nav_poly := NavigationPolygon.new()
	for loop in polys:
		if not (loop is Array) or loop.size() < 3:
			continue
		var pts := PackedVector2Array()
		for p in loop:
			pts.append(Vector2(float(p[0]), float(p[1])))
		nav_poly.add_outline(pts)
	nav_poly.make_polygons_from_outlines()
	var region := NavigationRegion2D.new()
	region.name = "AutoNavRegion"
	region.navigation_polygon = nav_poly
	add_child(region)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_L:
		_debug_mode = (_debug_mode + 1) % (4 if water_texture else 3)
		_update_debug_ui()


func _update_debug_ui() -> void:
	if _debug_overlay:
		if _debug_mode == 0:
			_debug_overlay.visible = false
		elif _debug_mode == 1:
			_debug_overlay.texture = walk_texture
			_debug_overlay.modulate = Color(1.0, 1.0, 1.0, 0.45)
			_debug_overlay.visible = true
		elif _debug_mode == 2:
			_debug_overlay.texture = depth_texture
			_debug_overlay.modulate = Color(1.0, 0.45, 0.95, 0.65)
			_debug_overlay.visible = true
		else:
			_debug_overlay.texture = water_texture
			_debug_overlay.modulate = Color(0.25, 0.95, 1.0, 0.55)
			_debug_overlay.visible = true
	if _debug_label:
		match _debug_mode:
			0: _debug_label.text = "WASD: Move | Shift: Sprint | Click: Walk | L: Layer Inspector"
			1: _debug_label.text = "[L] Walk SDF + Elevation (R=SDF@128, G=elev_z*4, B=Surface)"
			2: _debug_label.text = "[L] 2.5D Depth Map (R=D/2, G=Canopy X-Ray Tag, B=1px Parity)"
			3: _debug_label.text = "[L] Pixel Water SDF Map (R=Archetype, G=Shore SDF, B=Obstacle/Plunge Dist)"


func is_walk_sdf() -> bool:
	return _walk_is_sdf


func sample_walk_sdf(pos: Vector2) -> float:
	if _walk_img == null:
		return 10.0
	if pos.x < 2.0 or pos.x >= float(scene_size.x - 2) or pos.y < 4.0 or pos.y >= float(scene_size.y - 2):
		return -8.0
	var x0 := int(floor(pos.x))
	var y0 := int(floor(pos.y))
	var fx := pos.x - float(x0)
	var fy := pos.y - float(y0)
	var x1 := mini(scene_size.x - 1, x0 + 1)
	var y1 := mini(scene_size.y - 1, y0 + 1)
	var s00 := (_walk_img.get_pixel(x0, y0).r * 255.0 - 128.0) * 0.5
	var s10 := (_walk_img.get_pixel(x1, y0).r * 255.0 - 128.0) * 0.5
	var s01 := (_walk_img.get_pixel(x0, y1).r * 255.0 - 128.0) * 0.5
	var s11 := (_walk_img.get_pixel(x1, y1).r * 255.0 - 128.0) * 0.5
	return lerpf(lerpf(s00, s10, fx), lerpf(s01, s11, fx), fy)


func sample_walk_normal(pos: Vector2) -> Vector2:
	var gx := sample_walk_sdf(pos + Vector2(2.0, 0.0)) - sample_walk_sdf(pos - Vector2(2.0, 0.0))
	var gy := sample_walk_sdf(pos + Vector2(0.0, 2.0)) - sample_walk_sdf(pos - Vector2(0.0, 2.0))
	var v := Vector2(gx, gy)
	return v.normalized() if v.length() > 0.0001 else Vector2.ZERO


func _is_walk_pixel(x: int, y: int) -> bool:
	if _walk_img == null:
		return true
	if x < 2 or x >= scene_size.x - 2 or y < 4 or y >= scene_size.y - 2:
		return false
	return _walk_img.get_pixel(x, y).r >= 0.5


func is_walkable(pos: Vector2) -> bool:
	if _walk_img != null and _walk_is_sdf:
		return sample_walk_sdf(pos) >= sdf_foot_clearance
	var ix := int(round(pos.x))
	var iy := int(round(pos.y))
	return (
		_is_walk_pixel(ix, iy)
		and _is_walk_pixel(ix - 4, iy)
		and _is_walk_pixel(ix + 4, iy)
		and _is_walk_pixel(ix, iy - 2)
		and _is_walk_pixel(ix, iy + 2)
	)


func get_elevation(pos: Vector2) -> float:
	if _walk_img == null:
		return 0.0
	var ix := clampi(int(round(pos.x)), 0, scene_size.x - 1)
	var iy := clampi(int(round(pos.y)), 0, scene_size.y - 1)
	var c := _walk_img.get_pixel(ix, iy)
	if c.r < 0.5:
		return 0.0
	return (c.g * 255.0) * 0.25


func get_surface_id(pos: Vector2) -> int:
	if _walk_img == null:
		return 0
	var ix := clampi(int(round(pos.x)), 0, scene_size.x - 1)
	var iy := clampi(int(round(pos.y)), 0, scene_size.y - 1)
	return int(round(_walk_img.get_pixel(ix, iy).b * 255.0))
```

<!-- embedded-file: pixelwater/scripts/player_25d.gd sha256=e5fded98a26f06ba4ed3de4a96978ffc7a34fe64aa60a135a21ec9db309b277f -->
```gdscript
# Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, templates/player_25d.gd. Licence notice: NOTICE.md in this skill's folder.
extends Node2D

## 2.5D isometric character controller:
##   - 8-direction WASD + Shift sprint + left-click move
##   - Smooth 2:1 isometric multi-tangent wall sliding along diagonal railings, bridges & stairs
##   - Slope speed scaling (uphill heavier, downhill lighter)
##   - Per-pixel Depth Map Occlusion uniform (`actor_depth = position.y + elevation_z`)
##   - True 2.5D actor-vs-actor sorting via `z_index`

@export var layers_path: NodePath = NodePath("../..")
@export var walk_speed: float = 48.0
@export var run_speed: float = 84.0
@export var idle_sheet: Texture2D
@export var walk_sheet: Texture2D
@export var cell_size := Vector2i(64, 64)

# Sprite sheet row index mapping: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=NW, 6=W, 7=SW
const SHEET_DIR_VECS: Array[Vector2] = [
	Vector2(0.0, -0.78),      # 0: N
	Vector2(0.8944, -0.4472), # 1: NE (2:1 iso)
	Vector2(1.0, 0.0),        # 2: E
	Vector2(0.8944, 0.4472),  # 3: SE (2:1 iso)
	Vector2(0.0, 0.78),       # 4: S
	Vector2(-0.8944, -0.4472),# 5: NW (2:1 iso)
	Vector2(-1.0, 0.0),       # 6: W
	Vector2(-0.8944, 0.4472), # 7: SW (2:1 iso)
]

var _layers: SceneLayers25D
var _dir_idx: int = 3 # SE
var _anim_frame: int = 0
var _anim_timer: float = 0.0
var _moving: bool = false
var _has_target: bool = false
var _target_pos: Vector2 = Vector2.ZERO

@onready var _sprite: Sprite2D = $Sprite2D


func _ready() -> void:
	_layers = get_node_or_null(layers_path) as SceneLayers25D
	_sprite.region_enabled = true
	_update_sprite_frame()
	_sync_depth()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		var click_pos := get_global_mouse_position()
		if _layers == null or _layers.is_walkable(click_pos):
			_target_pos = click_pos
			_has_target = true


func _physics_process(delta: float) -> void:
	var ix := int(Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT)) - int(Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT))
	var iy := int(Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN)) - int(Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP))
	var is_running := Input.is_key_pressed(KEY_SHIFT)
	var spd := run_speed if is_running else walk_speed
	var vel := Vector2.ZERO
	var want_move := false

	if ix != 0 or iy != 0:
		_has_target = false
		want_move = true
		if ix == 0 and iy == -1: _dir_idx = 0
		elif ix == 1 and iy == -1: _dir_idx = 1
		elif ix == 1 and iy == 0: _dir_idx = 2
		elif ix == 1 and iy == 1: _dir_idx = 3
		elif ix == 0 and iy == 1: _dir_idx = 4
		elif ix == -1 and iy == -1: _dir_idx = 5
		elif ix == -1 and iy == 0: _dir_idx = 6
		elif ix == -1 and iy == 1: _dir_idx = 7
		vel = SHEET_DIR_VECS[_dir_idx] * spd
	elif _has_target:
		var diff := _target_pos - position
		var dist := diff.length()
		if dist < 2.5:
			_has_target = false
		else:
			want_move = true
			var ang := atan2(diff.y * 1.35, diff.x)
			var sector := int(round(((PI * 0.5 - ang) / (PI * 0.25)) + 8.0)) % 8
			var sector_to_row := [4, 3, 2, 1, 0, 5, 6, 7]
			_dir_idx = sector_to_row[sector]
			vel = diff.normalized() * min(spd, dist / max(delta, 0.0001))

	var moved := false
	if want_move:
		var surf_id := _layers.get_surface_id(position) if _layers else 0
		var surf_scale := 0.88 if surf_id == 240 else 1.0
		var cur_z := _layers.get_elevation(position) if _layers else 0.0
		var probe_z := _layers.get_elevation(position + vel * delta) if _layers else 0.0
		var dz := probe_z - cur_z
		var slope_scale := (0.84 if dz > 0.15 else (0.94 if dz < -0.15 else 1.0)) * surf_scale
		var step := vel * delta * slope_scale
		var next_pos := position + step

		if _layers == null or _layers.is_walkable(next_pos):
			position = next_pos
			moved = true
		elif _layers.is_walk_sdf():
			# SDF gradient-normal wall sliding, doorway corner assist, depenetration
			var mag := step.length()
			var n := _layers.sample_walk_normal(next_pos)
			if n == Vector2.ZERO:
				n = _layers.sample_walk_normal(position)
			if n != Vector2.ZERO:
				var vn := step.dot(n)
				var slide := step - (n * vn if vn < 0.0 else Vector2.ZERO)
				if slide.length() > mag * 0.18 and _layers.is_walkable(position + slide):
					position += slide
					moved = true
				elif mag > 0.01:
					var u := step / mag
					var perp := Vector2(-u.y, u.x)
					var l_sdf := _layers.sample_walk_sdf(next_pos + perp * 6.0)
					var r_sdf := _layers.sample_walk_sdf(next_pos - perp * 6.0)
					if l_sdf >= 2.2 or r_sdf >= 2.2:
						var sgn := 1.0 if l_sdf >= r_sdf else -1.0
						var cand := position + (u * 0.45 + perp * sgn * 0.85) * mag
						if _layers.is_walkable(cand):
							position = cand
							moved = true
				if not moved:
					var cur_sdf := _layers.sample_walk_sdf(position)
					if cur_sdf < 1.8:
						var pushed := position + n * 1.2
						if _layers.sample_walk_sdf(pushed) > cur_sdf:
							position = pushed
			if not moved:
				_has_target = false
		else:
			var mag := step.length()
			var cands: Array[Vector2] = [
				Vector2(next_pos.x, position.y),
				Vector2(position.x, next_pos.y),
				position + Vector2(step.x * 0.85, step.x * 0.425),
				position + Vector2(step.x * 0.85, -step.x * 0.425),
				position + Vector2(step.y * 1.4, step.y * 0.7),
				position + Vector2(-step.y * 1.4, step.y * 0.7),
				position + Vector2(mag * 0.65, mag * 0.325),
				position + Vector2(-mag * 0.65, -mag * 0.325),
				position + Vector2(mag * 0.65, -mag * 0.325),
				position + Vector2(-mag * 0.65, mag * 0.325),
			]
			var best_pos := position
			var best_dot := 0.08 * mag * mag
			for c in cands:
				var d := (c - position).dot(step)
				if d > best_dot and _layers.is_walkable(c):
					best_dot = d
					best_pos = c
					moved = true
			if moved:
				position = best_pos
			else:
				_has_target = false

	if not _moving and moved:
		_anim_frame = 0
		_anim_timer = 0.0
	_moving = moved

	var frame_dur := (0.08 if is_running else 0.12) if moved else 0.15
	_anim_timer += delta
	if _anim_timer >= frame_dur:
		_anim_timer -= frame_dur
		_anim_frame = (_anim_frame + 1) % 8

	_update_sprite_frame()
	_sync_depth()


func _update_sprite_frame() -> void:
	_sprite.texture = walk_sheet if (_moving and walk_sheet) else idle_sheet
	_sprite.region_rect = Rect2(_anim_frame * cell_size.x, _dir_idx * cell_size.y, cell_size.x, cell_size.y)


func _sync_depth() -> void:
	var elev := _layers.get_elevation(position) if _layers else 0.0
	var sort_d := position.y + elev
	z_index = int(round(sort_d))
	var mat := _sprite.material as ShaderMaterial
	if mat:
		mat.set_shader_parameter("actor_depth", sort_d)
		mat.set_shader_parameter("is_player", true)
		mat.set_shader_parameter("depth_v2", true)
```

Test scripts (pawstack, run with the status above):

<!-- embedded-file: pixelwater/tests/load_check.gd sha256=1a5a43eccfe65eabaccb1e29ad3a5f69afb1d54fee25c6216c9bd6a3e9c1fe7a -->
```gdscript
extends SceneTree

const SCRIPTS := ["res://pixelwater/scripts/scene_layers.gd", "res://pixelwater/scripts/player_25d.gd"]
const SHADERS := ["res://pixelwater/shaders/pixel_water_25d.gdshader", "res://pixelwater/shaders/actor_depth_occlude.gdshader"]

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	var bad := 0
	for p in SCRIPTS:
		var s = load(p)
		if s == null or not (s is GDScript) or not s.can_instantiate():
			print("LOAD_FAIL ", p)
			bad += 1
		else:
			print("LOAD_OK ", p)
	var vp := SubViewport.new()
	vp.size = Vector2i(64, 64)
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(vp)
	var img := Image.create(8, 8, false, Image.FORMAT_RGBA8)
	img.fill(Color(1, 1, 1, 1))
	var tex := ImageTexture.create_from_image(img)
	for p in SHADERS:
		var sh = load(p)
		if sh == null or not (sh is Shader):
			print("LOAD_FAIL ", p)
			bad += 1
			continue
		var spr := Sprite2D.new()
		spr.texture = tex
		spr.centered = false
		var m := ShaderMaterial.new()
		m.shader = sh
		spr.material = m
		vp.add_child(spr)
		print("LOAD_OK ", p, " uniforms=", sh.get_shader_uniform_list().size())
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
	print("RENDERED_FRAMES")
	print("LOAD_CHECK_DONE bad=", bad)
	quit(1 if bad else 0)
```

<!-- embedded-file: pixelwater/tests/render_frames.gd sha256=3c3d669170e5a3905e4c4f33674112630a7770751c72d6d537ad23c21a2ab9b2 -->
```gdscript
extends SceneTree

var fx := ""
var out := ""

func _initialize() -> void:
	var a := OS.get_cmdline_user_args()
	fx = a[0]
	out = a[1]
	DirAccess.make_dir_recursive_absolute(out)
	_run.call_deferred()

func _tex(name: String) -> ImageTexture:
	var img := Image.load_from_file(fx + "/" + name)
	if img == null or img.is_empty():
		print("TEX_FAIL ", name)
		quit(1)
	return ImageTexture.create_from_image(img)

func _grab(vp: SubViewport, name: String) -> void:
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
	var img := vp.get_texture().get_image()
	img.convert(Image.FORMAT_RGB8)
	img.save_png(out + "/" + name)
	print("SAVED ", name, " ", img.get_size())

func _run() -> void:
	var vp := SubViewport.new()
	vp.size = Vector2i(640, 360)
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	vp.canvas_item_default_texture_filter = Viewport.DEFAULT_CANVAS_ITEM_TEXTURE_FILTER_NEAREST
	root.add_child(vp)
	var base := _tex("base_clean.png")
	var bg := Sprite2D.new()
	bg.centered = false
	bg.texture = base
	var mat := ShaderMaterial.new()
	mat.shader = load("res://pixelwater/shaders/pixel_water_25d.gdshader")
	mat.set_shader_parameter("water_map", _tex("water.png"))
	bg.material = mat
	vp.add_child(bg)
	for t in [0.0, 0.5, 1.0, 1.5, 2.3]:
		mat.set_shader_parameter("time_sec", t)
		await _grab(vp, "godot_water_t%.1f.png" % t)
	bg.material = null
	var actor := _tex("actor.png")
	var depth := _tex("depth.png")
	var occ_shader: Shader = load("res://pixelwater/shaders/actor_depth_occlude.gdshader")
	for spec in [[284, 200, 240.0, true], [296, 245, 284.0, true], [394, 128, 168.0, true], [424, 128, 168.0, false], [0, 250, 290.0, true], [214, 284, 323.0, true]]:
		var s := Sprite2D.new()
		s.centered = false
		s.texture = actor
		s.position = Vector2(spec[0], spec[1])
		var m := ShaderMaterial.new()
		m.shader = occ_shader
		m.set_shader_parameter("depth_map", depth)
		m.set_shader_parameter("actor_depth", spec[2])
		m.set_shader_parameter("is_player", spec[3])
		s.material = m
		vp.add_child(s)
	await _grab(vp, "godot_occlude.png")
	print("RENDER_FRAMES_DONE")
	quit(0)
```

<!-- embedded-file: pixelwater/tests/logic_check.gd sha256=cee5358b69c3167288d5ac52d1615a3608f8e7481ccbb740560ac05ddff8356c -->
```gdscript
extends SceneTree

var fails := 0

func _initialize() -> void:
	_run.call_deferred()

func _check(name: String, ok: bool, detail = "") -> void:
	print(("PASS " if ok else "FAIL ") + name + " " + str(detail))
	if not ok:
		fails += 1

func _tex(path: String) -> ImageTexture:
	return ImageTexture.create_from_image(Image.load_from_file(path))

func _run() -> void:
	var fx: String = OS.get_cmdline_user_args()[0]
	var layers_script: GDScript = load("res://pixelwater/scripts/scene_layers.gd")
	var layers: Node2D = layers_script.new()
	layers.walk_texture = _tex(fx + "/walk.png")
	layers.depth_texture = _tex(fx + "/depth.png")
	layers.water_texture = _tex(fx + "/water.png")
	layers.scene_meta_path = ""
	root.add_child(layers)
	await process_frame
	_check("walk map detected as SDF", layers.is_walk_sdf())
	_check("spawn (330,300) walkable", layers.is_walkable(Vector2(330, 300)))
	_check("lake (470,100) blocked", not layers.is_walkable(Vector2(470, 100)))
	_check("pillar base (300,246) blocked", not layers.is_walkable(Vector2(300, 246)))
	var bridge_c := Vector2(352.0 + (178.0 - 352.0) * 0.72, 112.0 + (199.0 - 112.0) * 0.72)
	_check("bridge centre elevation 6.0", is_equal_approx(layers.get_elevation(bridge_c), 6.0), layers.get_elevation(bridge_c))
	_check("bridge surface id 40", layers.get_surface_id(bridge_c) == 40, layers.get_surface_id(bridge_c))
	var nrm: Vector2 = layers.sample_walk_normal(Vector2(300, 260))
	_check("SDF normal below pillar points down", nrm.y > 0.7, nrm)

	var img := Image.create(640, 360, false, Image.FORMAT_RGB8)
	img.fill(Color8(255, 0, 160))
	img.fill_rect(Rect2i(300, 170, 20, 20), Color8(127, 0, 0))
	var bin_layers: Node2D = layers_script.new()
	bin_layers.walk_texture = ImageTexture.create_from_image(img)
	bin_layers.scene_meta_path = ""
	root.add_child(bin_layers)
	await process_frame
	_check("binary map: not SDF", not bin_layers.is_walk_sdf())
	_check("binary map: R=127 square blocked", not bin_layers.is_walkable(Vector2(310, 180)))
	_check("binary map: R=255 walkable", bin_layers.is_walkable(Vector2(100, 100)))

	var player_script: GDScript = load("res://pixelwater/scripts/player_25d.gd")
	var names := ["N", "NE", "E", "SE", "S", "NW", "W", "SW"]
	var targets := [Vector2(0, -40), Vector2(40, -20), Vector2(40, 0), Vector2(40, 20), Vector2(0, 40), Vector2(-40, -20), Vector2(-40, 0), Vector2(-40, 20)]
	for k in range(8):
		var p: Node2D = player_script.new()
		var spr := Sprite2D.new()
		spr.name = "Sprite2D"
		p.add_child(spr)
		p.layers_path = NodePath("..")
		p.position = Vector2(330, 300)
		layers.add_child(p)
		await process_frame
		p._target_pos = p.position + targets[k]
		p._has_target = true
		p._physics_process(1.0 / 60.0)
		_check("click-move toward " + names[k] + " faces sheet row " + str(k), p._dir_idx == k, "got row " + str(p._dir_idx))
		_check("click-move toward " + names[k] + " moved", p.position != Vector2(330, 300), p.position)
		p.queue_free()
	print("LOGIC_CHECK_DONE fails=", fails)
	quit(1 if fails else 0)
```

## three.js / WebGL

Status: **run**: three.js r187 in headless Chrome 159 (WebGL2 on ANGLE/SwiftShader), 2026-12-18: five water frames 99.968 to 99.982 % of water pixels identical to the Python reference, occlusion capture 100 % identical, no console errors.

`three_pixel_water.js` exports `createWaterMaterial`, `createActorMaterial`, `loadPixelTexture` and `pixelTexture`. World units are scene pixels with y down: `new THREE.OrthographicCamera(0, 640, 0, 360, -10, 10)`, scene quad `PlaneGeometry(640, 360)` at (320, 180), actor quads at their pixel position (centre = top-left + half size). Textures: `createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })`, `flipY = false`, nearest filters, no mipmaps, `NoColorSpace`. Renderer: `antialias: false`, `setPixelRatio(1)` on the backing canvas (scale with CSS `image-rendering: pixelated`), `outputColorSpace = THREE.LinearSRGBColorSpace` so the shader's sRGB values pass through unchanged, `toneMapping = NoToneMapping`. Per frame set `time_sec` from a clock; per actor set `actor_depth` and `renderOrder`. The fragment shaders are plain GLSL ES 3.00 strings (`WATER_FRAG`, `ACTOR_FRAG`) for other WebGL engines (Babylon.js, PixiJS filters, raw WebGL2): feed `v_scene` (scene pixel position) and `v_uv`.

<!-- embedded-file: web/three_pixel_water.js sha256=3ebcb29d9b7e3154d403c3ade109d447c2f59ac3d1839438a522ab7321acc0ab -->
```javascript
// Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, shaders/pixel_water_25d.gdshader and shaders/actor_depth_occlude.gdshader. Licence notice: NOTICE.md in this skill's folder.
// three.js port: ShaderMaterial on WebGL2 (GLSL ES 3.00). World units are scene pixels with y down:
//   const camera = new THREE.OrthographicCamera(0, 640, 0, 360, -10, 10);
// The scene quad covers (0,0)-(640,360); actor quads sit at their scene pixel position.
import * as THREE from 'three';

export const WATER_PALETTE = {
  foam_hi: [0.910, 0.965, 0.961],
  foam_mid: [0.722, 0.878, 0.863],
  aqua_strm: [0.518, 0.761, 0.745],
  aqua_deep: [0.337, 0.604, 0.620],
  sea_foam_hi: [0.878, 0.941, 0.925],
  sea_foam_mid: [0.737, 0.871, 0.839],
  aqua_swsh: [0.502, 0.729, 0.667],
  caust_hi: [0.573, 0.792, 0.729],
  caust_spk: [0.792, 0.910, 0.886],
  wet_sand: [0.800, 0.667, 0.471],
  wet_sand2: [0.878, 0.753, 0.549]
};

export function pixelTexture(image) {
  const t = new THREE.Texture(image);
  t.flipY = false;
  t.premultiplyAlpha = false;
  t.generateMipmaps = false;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export async function loadPixelTexture(url) {
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  return pixelTexture(bitmap);
}

const VERT = `out vec2 v_scene;
out vec2 v_uv;
void main() {
  v_scene = (modelMatrix * vec4(position, 1.0)).xy;
  v_uv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const WATER_FRAG = `precision highp int;
uniform sampler2D base_tex;
uniform sampler2D water_map;
uniform vec2 scene_size;
uniform float time_sec;
uniform float calm_fps;
uniform float fast_fps;
uniform vec2 coast_tangent;
uniform vec2 creek_flow_dir;
uniform vec2 rapid_flow_dir;
uniform vec3 foam_hi;
uniform vec3 foam_mid;
uniform vec3 aqua_strm;
uniform vec3 aqua_deep;
uniform vec3 sea_foam_hi;
uniform vec3 sea_foam_mid;
uniform vec3 aqua_swsh;
uniform vec3 caust_hi;
uniform vec3 caust_spk;
uniform vec3 wet_sand;
uniform vec3 wet_sand2;
in vec2 v_scene;
out highp vec4 out_color;

float px_hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float bayer2(vec2 ip) {
  int ix = int(ip.x) & 1;
  int iy = int(ip.y) & 1;
  if (iy == 0) return (ix == 0) ? 0.0 : 0.5;
  return (ix == 0) ? 0.75 : 0.25;
}

void main() {
  vec2 px = floor(v_scene);
  vec2 snapped_uv = (px + 0.5) / scene_size;
  vec4 base_col = texture(base_tex, snapped_uv);
  vec3 wm = texture(water_map, snapped_uv).rgb;
  int wtype = int(round(wm.r * 255.0));

  if (wtype < 16) {
    out_color = base_col;
  } else {
    float T = time_sec;
    float t7 = floor(T * calm_fps) / calm_fps;
    float t9 = floor(T * fast_fps) / fast_fps;
    float t3 = floor(T * 3.0) / 3.0; // mirror pond runs at 3 FPS
    float bay = bayer2(px);
    vec3 out_rgb = base_col.rgb;

    if (wtype >= 240) {
      // === 1) CLIFF WATERFALL (wtype == 255) ===
      float h_above = wm.g * 255.0 * 0.4;
      float edge_d = wm.b * 255.0 * 0.25;
      float y_fast = px.y - floor(t9 * 48.0);
      float y_mid  = px.y - floor(t9 * 30.0);
      float y_slow = px.y - floor(t9 * 18.0);
      float jet1 = sin(px.x * 0.72 + sin(px.x * 0.19) * 1.4) * 0.55 + sin(y_fast * 0.11 + px.x * 0.37) * 0.45;
      float jet2 = sin(px.x * 0.44 + 1.7) * 0.50 + sin(y_mid * 0.085 - px.x * 0.21) * 0.50;
      float droplet = sin(px.x * 1.15 + y_fast * 0.24) * cos(px.x * 0.63 - y_slow * 0.16);
      float splash_wob = sin(px.x * 0.32 + t9 * 6.5) * 2.3 + cos(px.x * 0.78 - t9 * 8.5) * 1.3;

      if (h_above < 6.5 + splash_wob) {
        out_rgb = (h_above < 3.6 + splash_wob * 0.65 || droplet > 0.12) ? foam_hi : foam_mid;
      } else if (edge_d < 1.7 && (jet2 > -0.10 || droplet > 0.20)) {
        out_rgb = (jet1 > 0.25) ? foam_hi : foam_mid;
      } else if (jet1 > 0.52 || (jet1 > 0.28 && droplet > 0.35)) {
        out_rgb = foam_hi;
      } else if (jet2 > 0.22 || (jet1 > 0.05 && bay < 0.5)) {
        out_rgb = foam_mid;
      } else if (jet2 > -0.28 + bay * 0.35) {
        out_rgb = aqua_strm;
      } else {
        out_rgb = aqua_deep;
      }
    } else if (wtype >= 210) {
      // === 2) FROTHY RAPID DROP (wtype == 224) ===
      vec2 rf = normalize(rapid_flow_dir);
      vec2 rp = vec2(rf.y, -rf.x);
      float u_rap = dot(px, rf) - floor(t9 * 32.0);
      float v_rap = dot(px, rp);
      float f1 = sin(u_rap * 0.18 + sin(v_rap * 0.42) * 1.6) * 0.55 + cos(v_rap * 0.68 - u_rap * 0.12) * 0.45;
      float f2 = sin(px.x * 0.62 + px.y * 0.55 - t9 * 10.0) * cos(px.x * 0.48 - px.y * 0.72);
      if (f1 > 0.35 || (f1 > 0.05 && f2 > 0.25)) {
        out_rgb = (f1 > 0.62 || f2 > 0.48) ? foam_hi : foam_mid;
      } else if (f1 > -0.15 + bay * 0.35) {
        out_rgb = aqua_strm;
      } else {
        out_rgb = aqua_deep;
      }
    } else if (wtype >= 80 && wtype <= 150) {
      // === 3) PLUNGE POOL (96) & FLOWING CREEK (128) ===
      bool is_creek = (wtype >= 112);
      float sdf = (wm.g * 255.0 - 64.0) * 0.5;
      float plunge_d = wm.b * 255.0 * 0.25;
      vec2 cf = normalize(creek_flow_dir);
      vec2 cb = vec2(cf.y, -cf.x);
      float u_flow = is_creek ? dot(px, cf) : (-px.x * 0.6 + px.y * 0.8);
      float v_bank = is_creek ? dot(px, cb) : (px.x * 0.8 + px.y * 0.6);

      float ring1 = 3.0 + fract(t7 * 0.75) * 14.0;
      float ring2 = 3.0 + fract(t7 * 0.75 + 0.5) * 14.0;
      float wob = sin(px.x * 0.24 + px.y * 0.18 + t7 * 5.0) * 2.2;
      float shore_ring = 1.4 + fract(t7 * 0.40 + u_flow * 0.014) * 3.2;
      float edge_mod = sin(u_flow * 0.24 - t7 * 2.8) * 0.65 + cos(v_bank * 0.31 + t7 * 1.6) * 0.35;

      bool is_calm_lake = (!is_creek && plunge_d >= 52.0);
      if (is_calm_lake) {
        // === 5) MIRROR POND (calm lake, 3 FPS, mostly still glass) ===
        float edge_pond = sin(px.x * 0.22 - t3 * 1.1) * 0.6 + cos(px.y * 0.28 + t3 * 0.8) * 0.4;
        if (sdf < 1.25 && edge_pond > 0.68) {
          out_rgb = clamp(base_col.rgb + vec3(18.0, 24.0, 22.0) / 255.0, 0.0, 1.0);
        } else {
          bool drew_glint = false;
          if (sdf > 2.8) {
            float ly = px.y * 0.68 + sin(px.x * 0.055 + t3 * 0.45) * 1.15;
            float lx = px.x * 0.11 - t3 * 0.65 + sin(px.y * 0.21) * 1.4;
            float cg = sin(ly) * (0.5 + 0.5 * sin(lx)) * cos(px.x * 0.042 - px.y * 0.075 + t3 * 0.35);
            if (cg > 0.945) {
              vec3 boost = (cg > 0.978 && px_hash(px) > 0.55) ? vec3(44.0, 54.0, 50.0) : vec3(20.0, 28.0, 25.0);
              out_rgb = clamp(base_col.rgb + boost / 255.0, 0.0, 1.0);
              drew_glint = true;
            }
          }
          if (!drew_glint) {
            bool is_refl = (sdf >= 1.2 && sdf < 18.0 && (base_col.r + base_col.g + base_col.b) * 255.0 < 260.0);
            float breeze = sin(px.y * 0.34 - t3 * 0.95 + sin(px.x * 0.06 + t3 * 0.3) * 1.6);
            float dx = 0.0;
            if (is_refl) {
              dx = (breeze > 0.78) ? 1.0 : ((breeze < -0.82) ? -1.0 : 0.0);
            } else if (sdf >= 3.0 && breeze > 0.92) {
              dx = 1.0;
            }
            if (dx != 0.0) {
              vec2 s_uv = (vec2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
              int s_wt = int(round(texture(water_map, s_uv).r * 255.0));
              out_rgb = (s_wt == wtype) ? texture(base_tex, s_uv).rgb : base_col.rgb;
            }
          }
        }
      } else if (!is_creek && plunge_d < 4.5 + wob * 0.6) {
        out_rgb = (plunge_d < 2.5 + wob * 0.4) ? foam_hi : foam_mid;
      } else if (!is_creek && plunge_d < 22.0 && (abs(plunge_d - ring1) < 1.05 || abs(plunge_d - ring2) < 0.95) && sin(px.x * 0.35 + px.y * 0.25) > -0.15) {
        out_rgb = (plunge_d < 13.0) ? foam_mid : aqua_strm;
      } else if (sdf < 1.15 && edge_mod > 0.18) {
        out_rgb = (!is_creek && edge_mod > 0.55) ? foam_mid : aqua_strm;
      } else if (abs(sdf - shore_ring) < 0.60 && sdf < 4.5 && edge_mod > 0.38) {
        out_rgb = aqua_strm;
      } else {
        bool drew_dash = false;
        if (is_creek && sdf > 2.2) {
          float s_v = v_bank * 0.52 + sin(u_flow * 0.06 - t7 * 1.4) * 1.2;
          float s_u = u_flow * 0.12 - t7 * 2.8 + sin(v_bank * 0.20) * 1.5;
          float sv = sin(s_v) * (0.55 + 0.45 * sin(s_u));
          if (sv > 0.87) {
            out_rgb = (sv > 0.94) ? foam_mid : aqua_strm;
            drew_dash = true;
          }
        } else if (!is_creek && sdf > 3.0) {
          if (sin(plunge_d * 0.55 - t7 * 3.2) * cos(px.x * 0.14 + px.y * 0.12) > 0.84) {
            out_rgb = aqua_strm;
            drew_dash = true;
          }
        }
        if (!drew_dash) {
          float rip = is_creek
            ? sin(u_flow * 0.26 - t7 * 4.2 + sin(v_bank * 0.18) * 1.6)
            : sin(plunge_d * 0.45 - t7 * 3.8 + px.x * 0.08);
          float dx = is_creek ? ((rip > 0.58) ? -1.0 : ((rip < -0.58) ? 1.0 : 0.0)) : ((rip > 0.62) ? 1.0 : ((rip < -0.62) ? -1.0 : 0.0));
          vec2 s_uv = (vec2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
          int s_wt = int(round(texture(water_map, s_uv).r * 255.0));
          out_rgb = (s_wt == wtype) ? texture(base_tex, s_uv).rgb : base_col.rgb;
        }
      }
    } else {
      // === 4) COASTAL OCEAN (192) & WET-SAND SWASH (32) ===
      float sdf = (wm.g * 255.0 - 64.0) * 0.5;
      float obs_d = wm.b * 255.0 * 0.25;
      vec2 ct = normalize(coast_tangent);
      vec2 cn = vec2(-ct.y, ct.x);
      float u = dot(px, ct);
      float v_perp = dot(px, cn);
      float wiggle = sin(u * 0.048 + t7 * 0.85) * 2.1 + sin(u * 0.125 - t7 * 0.55) * 1.05;
      float raw_phase = fract(t7 * 0.21 + sin(u * 0.018) * 0.07);
      float surge;
      if (raw_phase < 0.38) {
        float s = raw_phase / 0.38;
        surge = 1.0 - (1.0 - s) * (1.0 - s);
      } else if (raw_phase < 0.50) {
        surge = 1.0 - (raw_phase - 0.38) * 0.4;
      } else {
        float s = (raw_phase - 0.50) / 0.50;
        surge = 0.95 * (1.0 - s * s * (3.0 - 2.0 * s));
      }
      float edge_sdf = 2.5 - surge * 9.7 + wiggle;
      float wet_edge = -8.0 + wiggle * 0.65;
      float p2 = fract(t7 * 0.21 + 0.48 + sin(u * 0.024) * 0.06);
      float crest2_sdf = 34.0 - p2 * 33.0 + wiggle * 1.15;
      float p3 = fract(t7 * 0.21 + 0.14 + sin(u * 0.020) * 0.05);
      float crest3_sdf = 68.0 - p3 * 44.0 + wiggle * 1.3;
      float lace_val = (sin((px.x + floor(t7 * 2.5)) * 0.42 + px.y * 0.28)
        + cos(px.x * 0.26 - (px.y + floor(t7 * 2.0)) * 0.48)) * 0.5;

      if (wtype < 64) {
        if (sdf >= edge_sdf) {
          float db = sdf - edge_sdf;
          if (db < 1.85) out_rgb = sea_foam_hi;
          else if (db < 3.6 && lace_val > -0.1 + bay * 0.5) out_rgb = sea_foam_mid;
          else if (db < 5.2 && lace_val > 0.38) out_rgb = sea_foam_hi;
          else out_rgb = aqua_swsh;
        } else if (sdf >= wet_edge) {
          float dry_t = (edge_sdf - sdf) / max(1.0, edge_sdf - wet_edge);
          if (dry_t < 0.55 + bay * 0.22) out_rgb = wet_sand;
          else if (dry_t < 0.85 + bay * 0.18) out_rgb = wet_sand2;
        }
      } else {
        float dist_edge = sdf - edge_sdf;
        float d2 = abs(sdf - crest2_sdf);
        float ring_r = 1.4 + fract(t7 * 0.45 + u * 0.012) * 4.2;
        if (dist_edge < 0.0) out_rgb = wet_sand;
        else if (dist_edge < 1.9) out_rgb = sea_foam_hi;
        else if (dist_edge < 5.5 && lace_val > 0.15 + (dist_edge - 1.9) * 0.12) out_rgb = (lace_val > 0.48) ? sea_foam_hi : sea_foam_mid;
        else if (p2 > 0.12 && p2 < 0.96 && d2 < 2.1 && ((d2 < 1.15 && lace_val > -0.35) || lace_val > 0.08)) out_rgb = (d2 < 1.15 && lace_val > -0.35) ? sea_foam_hi : sea_foam_mid;
        else if (p2 > 0.25 && (sdf - crest2_sdf) > 0.0 && (sdf - crest2_sdf) < 5.5 && lace_val > 0.45) out_rgb = sea_foam_mid;
        else if (obs_d < 6.5 && (obs_d < 1.35 || (abs(obs_d - ring_r) < 0.85 && lace_val > -0.10))) out_rgb = (obs_d < 1.6) ? sea_foam_hi : sea_foam_mid;
        else if (abs(sdf - crest3_sdf) < 1.15 && lace_val > 0.28) out_rgb = (lace_val > 0.52) ? caust_spk : caust_hi;
        else {
          float wave_u = u * 0.085 + sin(v_perp * 0.16) * 1.3;
          float wave_v = v_perp * 0.48 - t7 * 1.55 + sin(u * 0.05) * 1.15;
          float w_crest = sin(wave_v) * (0.52 + 0.48 * sin(wave_u + sin(wave_v * 0.35)));
          float w_crest2 = sin(v_perp * 0.29 - t7 * 1.05 + u * 0.025) * cos(u * 0.068 - t7 * 0.35);
          if (sdf > 5.0 && (w_crest > 0.86 || w_crest2 > 0.82)) {
            out_rgb = (w_crest > 0.94 && px_hash(px) > 0.45) ? caust_spk : caust_hi;
          } else {
            float rip = sin(px.y * 0.32 + t7 * 3.2 + px.x * 0.07);
            float dx = (rip > 0.55) ? 1.0 : ((rip < -0.55) ? -1.0 : 0.0);
            vec2 s_uv = (vec2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
            int s_wt = int(round(texture(water_map, s_uv).r * 255.0));
            out_rgb = (s_wt >= 160 && s_wt <= 205) ? texture(base_tex, s_uv).rgb : base_col.rgb;
          }
        }
      }
    }
    out_color = vec4(out_rgb, base_col.a);
  }
}
`;

export const ACTOR_FRAG = `precision highp int;
uniform sampler2D sprite_tex;
uniform sampler2D depth_map;
uniform vec2 scene_size;
uniform float actor_depth;
uniform bool is_player;
uniform bool depth_v2;
uniform vec3 xray_tint;
in vec2 v_scene;
in vec2 v_uv;
out highp vec4 out_color;

void main() {
  vec2 scene_uv = v_scene / scene_size;
  vec4 col = texture(sprite_tex, v_uv);
  if (col.a < 0.01) {
    discard;
  }
  if (scene_uv.x >= 0.0 && scene_uv.x <= 1.0 && scene_uv.y >= 0.0 && scene_uv.y <= 1.0) {
    vec4 d = texture(depth_map, scene_uv);
    if (d.a > 0.5) {
      float d_px = d.r * 510.0 + ((depth_v2 && d.b > 0.5) ? 1.0 : 0.0);
      if (d_px > actor_depth) {
        if (depth_v2 && is_player && col.a > 0.55 && d.g > 0.35 && d.g < 0.70) {
          vec2 sp = floor(scene_uv * scene_size);
          int checker = (int(sp.x) ^ int(sp.y)) & 1;
          if (checker == 0) {
            out_color = vec4(mix(col.rgb, xray_tint, 0.56), 0.86);
          } else {
            discard;
          }
        } else {
          discard;
        }
      } else {
        out_color = col;
      }
    } else {
      out_color = col;
    }
  } else {
    out_color = col;
  }
}
`;

export function createWaterMaterial({ base, water, size = [640, 360], calmFps = 7, fastFps = 9,
  coastTangent = [0.8944, -0.4472], creekFlowDir = [-0.8944, 0.4472], rapidFlowDir = [0.65, 0.76], palette = {} }) {
  const uniforms = {
    base_tex: { value: base }, water_map: { value: water },
    scene_size: { value: new THREE.Vector2(...size) }, time_sec: { value: 0 },
    calm_fps: { value: calmFps }, fast_fps: { value: fastFps },
    coast_tangent: { value: new THREE.Vector2(...coastTangent) },
    creek_flow_dir: { value: new THREE.Vector2(...creekFlowDir) },
    rapid_flow_dir: { value: new THREE.Vector2(...rapidFlowDir) },
  };
  for (const [k, v] of Object.entries({ ...WATER_PALETTE, ...palette })) uniforms[k] = { value: new THREE.Vector3(...v) };
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, fragmentShader: WATER_FRAG,
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false });
}

export function createActorMaterial({ sprite, depth, size = [640, 360], actorDepth = 0, isPlayer = true, xrayTint = [0.518, 0.894, 0.847] }) {
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: ACTOR_FRAG,
    uniforms: { sprite_tex: { value: sprite }, depth_map: { value: depth }, scene_size: { value: new THREE.Vector2(...size) },
      actor_depth: { value: actorDepth }, is_player: { value: isPlayer }, depth_v2: { value: true },
      xray_tint: { value: new THREE.Vector3(...xrayTint) } },
    transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false });
}

// Per frame: water.uniforms.time_sec.value = clock.getElapsedTime();
// Per actor: mesh.position.set(x + w / 2, y + h / 2, 0); mat.uniforms.actor_depth.value = footY + elevZ;
// mesh.renderOrder = Math.round(footY + elevZ) sorts actors against each other.
```

## Plain web canvas (CPU)

Status: **run**: headless Chrome 159, 2026-12-18: five water frames 100 % identical to the Python reference, occlusion 100 % identical.

`renderWaterFrame(base, water, out, w, h, t)` is a line-for-line port of the Python reference on `ImageData` RGBA buffers (fp64, so it matches exactly); `drawActorOccluded` applies the occlusion rule; `waterTick(t)` changes only when one of the 7, 9 or 3 FPS clocks steps, so recompute only then. About 15 to 55 ms per 640x360 frame in headless Chrome on the test machine, roughly 9 recomputes a second. JavaScript's `%` keeps the sign of negative numbers; the port uses `fract(v) = v - floor(v)` like GLSL and Python.

<!-- embedded-file: web/canvas_pixel_water.js sha256=dca0152d3e41fe45e73c187c28bc51812c2d32aea1549b401fb695693d8d4cf7 -->
```javascript
// Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, scripts/pixel_layer_utils.py (render_water_frame) and shaders/actor_depth_occlude.gdshader. Licence notice: NOTICE.md in this skill's folder.
// Plain canvas 2D port, CPU only, no dependencies. Buffers are ImageData.data (RGBA, row-major, y down).
// Recompute water only when the stepped tick changes (7, 9 or 3 FPS), then putImageData once.

const FOAM_HI = [232, 246, 245], FOAM_MID = [184, 224, 220], AQUA_STRM = [132, 194, 190], AQUA_DEEP = [86, 154, 158];
const SEA_FOAM_HI = [224, 240, 236], SEA_FOAM_MID = [188, 222, 214], AQUA_SWSH = [128, 186, 170];
const CAUST_HI = [146, 202, 186], CAUST_SPK = [202, 232, 226], WET_SAND = [204, 170, 120], WET_SAND2 = [224, 192, 140];
export const XRAY_TINT = [132, 228, 216];

const fract = (v) => v - Math.floor(v);
const bayer2 = (x, y) => ((y & 1) === 0 ? ((x & 1) === 0 ? 0.0 : 0.5) : ((x & 1) === 0 ? 0.75 : 0.25));

function pxHash(x, y) {
  let p3x = fract(x * 0.1031), p3y = fract(y * 0.1031), p3z = fract(x * 0.1031);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d; p3y += d; p3z += d;
  return fract((p3x + p3y) * p3z);
}

function unit(v) {
  const l = Math.hypot(v[0], v[1]) || 1.0;
  return [v[0] / l, v[1] / l];
}

export function waterTick(t, calmFps = 7, fastFps = 9) {
  return `${Math.floor(t * calmFps)}:${Math.floor(t * fastFps)}:${Math.floor(t * 3)}`;
}

export function renderWaterFrame(base, water, out, w, h, tSec, opts = {}) {
  const calmFps = opts.calmFps ?? 7.0, fastFps = opts.fastFps ?? 9.0;
  const [ctx, cty] = unit(opts.coastTangent ?? [0.8944, -0.4472]);
  const [cnx, cny] = [-cty, ctx];
  const [cfx, cfy] = unit(opts.creekFlowDir ?? [-0.8944, 0.4472]);
  const [cbx, cby] = [cfy, -cfx];
  const [rfx, rfy] = unit(opts.rapidFlowDir ?? [0.65, 0.76]);
  const [rpx, rpy] = [rfy, -rfx];
  const t7 = Math.floor(tSec * calmFps) / calmFps;
  const t9 = Math.floor(tSec * fastFps) / fastFps;
  const t3 = Math.floor(tSec * 3.0) / 3.0;
  const sin = Math.sin, cos = Math.cos, abs = Math.abs, floor = Math.floor;
  out.set(base);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = (row + x) * 4;
      const wt = water[i];
      if (wt < 16) continue;
      const bay = bayer2(x, y);
      let col = null;
      const sample = (dx, ok) => {
        const sx = Math.max(0, Math.min(w - 1, x + dx));
        const si = (row + sx) * 4;
        return ok(water[si]) ? [base[si], base[si + 1], base[si + 2]] : null;
      };
      if (wt >= 240) {
        const hAbove = water[i + 1] * 0.4, edgeD = water[i + 2] * 0.25;
        const yFast = y - floor(t9 * 48.0), yMid = y - floor(t9 * 30.0), ySlow = y - floor(t9 * 18.0);
        const jet1 = sin(x * 0.72 + sin(x * 0.19) * 1.4) * 0.55 + sin(yFast * 0.11 + x * 0.37) * 0.45;
        const jet2 = sin(x * 0.44 + 1.7) * 0.50 + sin(yMid * 0.085 - x * 0.21) * 0.50;
        const droplet = sin(x * 1.15 + yFast * 0.24) * cos(x * 0.63 - ySlow * 0.16);
        const splashWob = sin(x * 0.32 + t9 * 6.5) * 2.3 + cos(x * 0.78 - t9 * 8.5) * 1.3;
        if (hAbove < 6.5 + splashWob) col = (hAbove < 3.6 + splashWob * 0.65 || droplet > 0.12) ? FOAM_HI : FOAM_MID;
        else if (edgeD < 1.7 && (jet2 > -0.10 || droplet > 0.20)) col = jet1 > 0.25 ? FOAM_HI : FOAM_MID;
        else if (jet1 > 0.52 || (jet1 > 0.28 && droplet > 0.35)) col = FOAM_HI;
        else if (jet2 > 0.22 || (jet1 > 0.05 && bay < 0.5)) col = FOAM_MID;
        else if (jet2 > -0.28 + bay * 0.35) col = AQUA_STRM;
        else col = AQUA_DEEP;
      } else if (wt >= 210) {
        const uRap = x * rfx + y * rfy - floor(t9 * 32.0), vRap = x * rpx + y * rpy;
        const f1 = sin(uRap * 0.18 + sin(vRap * 0.42) * 1.6) * 0.55 + cos(vRap * 0.68 - uRap * 0.12) * 0.45;
        const f2 = sin(x * 0.62 + y * 0.55 - t9 * 10.0) * cos(x * 0.48 - y * 0.72);
        if (f1 > 0.35 || (f1 > 0.05 && f2 > 0.25)) col = (f1 > 0.62 || f2 > 0.48) ? FOAM_HI : FOAM_MID;
        else if (f1 > -0.15 + bay * 0.35) col = AQUA_STRM;
        else col = AQUA_DEEP;
      } else if (wt >= 80 && wt <= 150) {
        const isCreek = wt >= 112;
        const sdf = (water[i + 1] - 64.0) * 0.5, plungeD = water[i + 2] * 0.25;
        const uFlow = isCreek ? x * cfx + y * cfy : -x * 0.6 + y * 0.8;
        const vBank = isCreek ? x * cbx + y * cby : x * 0.8 + y * 0.6;
        const ring1 = 3.0 + fract(t7 * 0.75) * 14.0, ring2 = 3.0 + fract(t7 * 0.75 + 0.5) * 14.0;
        const wob = sin(x * 0.24 + y * 0.18 + t7 * 5.0) * 2.2;
        const shoreRing = 1.4 + fract(t7 * 0.40 + uFlow * 0.014) * 3.2;
        const edgeMod = sin(uFlow * 0.24 - t7 * 2.8) * 0.65 + cos(vBank * 0.31 + t7 * 1.6) * 0.35;
        if (!isCreek && plungeD >= 52.0) {
          const br = base[i], bg = base[i + 1], bb = base[i + 2];
          const edgePond = sin(x * 0.22 - t3 * 1.1) * 0.6 + cos(y * 0.28 + t3 * 0.8) * 0.4;
          if (sdf < 1.25 && edgePond > 0.68) {
            col = [Math.min(255, br + 18), Math.min(255, bg + 24), Math.min(255, bb + 22)];
          } else {
            if (sdf > 2.8) {
              const ly = y * 0.68 + sin(x * 0.055 + t3 * 0.45) * 1.15;
              const lx = x * 0.11 - t3 * 0.65 + sin(y * 0.21) * 1.4;
              const cg = sin(ly) * (0.5 + 0.5 * sin(lx)) * cos(x * 0.042 - y * 0.075 + t3 * 0.35);
              if (cg > 0.945) {
                col = (cg > 0.978 && pxHash(x, y) > 0.55)
                  ? [Math.min(255, br + 44), Math.min(255, bg + 54), Math.min(255, bb + 50)]
                  : [Math.min(255, br + 20), Math.min(255, bg + 28), Math.min(255, bb + 25)];
              }
            }
            if (col === null) {
              const isRefl = sdf >= 1.2 && sdf < 18.0 && br + bg + bb < 260;
              const breeze = sin(y * 0.34 - t3 * 0.95 + sin(x * 0.06 + t3 * 0.3) * 1.6);
              let dx = 0;
              if (isRefl) dx = breeze > 0.78 ? 1 : (breeze < -0.82 ? -1 : 0);
              else if (sdf >= 3.0 && breeze > 0.92) dx = 1;
              if (dx !== 0) col = sample(dx, (v) => v === wt);
            }
          }
        } else if (!isCreek && plungeD < 4.5 + wob * 0.6) {
          col = plungeD < 2.5 + wob * 0.4 ? FOAM_HI : FOAM_MID;
        } else if (!isCreek && plungeD < 22.0 && (abs(plungeD - ring1) < 1.05 || abs(plungeD - ring2) < 0.95) && sin(x * 0.35 + y * 0.25) > -0.15) {
          col = plungeD < 13.0 ? FOAM_MID : AQUA_STRM;
        } else if (sdf < 1.15 && edgeMod > 0.18) {
          col = (!isCreek && edgeMod > 0.55) ? FOAM_MID : AQUA_STRM;
        } else if (abs(sdf - shoreRing) < 0.60 && sdf < 4.5 && edgeMod > 0.38) {
          col = AQUA_STRM;
        } else {
          if (isCreek && sdf > 2.2) {
            const sV = vBank * 0.52 + sin(uFlow * 0.06 - t7 * 1.4) * 1.2;
            const sU = uFlow * 0.12 - t7 * 2.8 + sin(vBank * 0.20) * 1.5;
            const sv = sin(sV) * (0.55 + 0.45 * sin(sU));
            if (sv > 0.87) col = sv > 0.94 ? FOAM_MID : AQUA_STRM;
          } else if (!isCreek && sdf > 3.0) {
            if (sin(plungeD * 0.55 - t7 * 3.2) * cos(x * 0.14 + y * 0.12) > 0.84) col = AQUA_STRM;
          }
          if (col === null) {
            const rip = isCreek ? sin(uFlow * 0.26 - t7 * 4.2 + sin(vBank * 0.18) * 1.6) : sin(plungeD * 0.45 - t7 * 3.8 + x * 0.08);
            const dx = isCreek ? (rip > 0.58 ? -1 : (rip < -0.58 ? 1 : 0)) : (rip > 0.62 ? 1 : (rip < -0.62 ? -1 : 0));
            col = sample(dx, (v) => v === wt);
          }
        }
      } else {
        const sdf = (water[i + 1] - 64.0) * 0.5, obsD = water[i + 2] * 0.25;
        const u = x * ctx + y * cty, vPerp = x * cnx + y * cny;
        const wiggle = sin(u * 0.048 + t7 * 0.85) * 2.1 + sin(u * 0.125 - t7 * 0.55) * 1.05;
        const rawPhase = fract(t7 * 0.21 + sin(u * 0.018) * 0.07);
        let surge;
        if (rawPhase < 0.38) { const s = rawPhase / 0.38; surge = 1.0 - (1.0 - s) * (1.0 - s); }
        else if (rawPhase < 0.50) surge = 1.0 - (rawPhase - 0.38) * 0.4;
        else { const s = (rawPhase - 0.50) / 0.50; surge = 0.95 * (1.0 - s * s * (3.0 - 2.0 * s)); }
        const edgeSdf = 2.5 - surge * 9.7 + wiggle;
        const wetEdge = -8.0 + wiggle * 0.65;
        const p2 = fract(t7 * 0.21 + 0.48 + sin(u * 0.024) * 0.06);
        const crest2 = 34.0 - p2 * 33.0 + wiggle * 1.15;
        const p3 = fract(t7 * 0.21 + 0.14 + sin(u * 0.020) * 0.05);
        const crest3 = 68.0 - p3 * 44.0 + wiggle * 1.3;
        const lace = (sin((x + floor(t7 * 2.5)) * 0.42 + y * 0.28) + cos(x * 0.26 - (y + floor(t7 * 2.0)) * 0.48)) * 0.5;
        if (wt < 64) {
          if (sdf >= edgeSdf) {
            const db = sdf - edgeSdf;
            if (db < 1.85) col = SEA_FOAM_HI;
            else if (db < 3.6 && lace > -0.1 + bay * 0.5) col = SEA_FOAM_MID;
            else if (db < 5.2 && lace > 0.38) col = SEA_FOAM_HI;
            else col = AQUA_SWSH;
          } else if (sdf >= wetEdge) {
            const dryT = (edgeSdf - sdf) / Math.max(1.0, edgeSdf - wetEdge);
            if (dryT < 0.55 + bay * 0.22) col = WET_SAND;
            else if (dryT < 0.85 + bay * 0.18) col = WET_SAND2;
          }
        } else {
          const distEdge = sdf - edgeSdf, d2 = abs(sdf - crest2);
          const ringR = 1.4 + fract(t7 * 0.45 + u * 0.012) * 4.2;
          if (distEdge < 0.0) col = WET_SAND;
          else if (distEdge < 1.9) col = SEA_FOAM_HI;
          else if (distEdge < 5.5 && lace > 0.15 + (distEdge - 1.9) * 0.12) col = lace > 0.48 ? SEA_FOAM_HI : SEA_FOAM_MID;
          else if (p2 > 0.12 && p2 < 0.96 && d2 < 2.1 && ((d2 < 1.15 && lace > -0.35) || lace > 0.08)) col = (d2 < 1.15 && lace > -0.35) ? SEA_FOAM_HI : SEA_FOAM_MID;
          else if (p2 > 0.25 && sdf - crest2 > 0.0 && sdf - crest2 < 5.5 && lace > 0.45) col = SEA_FOAM_MID;
          else if (obsD < 6.5 && (obsD < 1.35 || (abs(obsD - ringR) < 0.85 && lace > -0.10))) col = obsD < 1.6 ? SEA_FOAM_HI : SEA_FOAM_MID;
          else if (abs(sdf - crest3) < 1.15 && lace > 0.28) col = lace > 0.52 ? CAUST_SPK : CAUST_HI;
          else {
            const waveU = u * 0.085 + sin(vPerp * 0.16) * 1.3;
            const waveV = vPerp * 0.48 - t7 * 1.55 + sin(u * 0.05) * 1.15;
            const wCrest = sin(waveV) * (0.52 + 0.48 * sin(waveU + sin(waveV * 0.35)));
            const wCrest2 = sin(vPerp * 0.29 - t7 * 1.05 + u * 0.025) * cos(u * 0.068 - t7 * 0.35);
            if (sdf > 5.0 && (wCrest > 0.86 || wCrest2 > 0.82)) col = (wCrest > 0.94 && pxHash(x, y) > 0.45) ? CAUST_SPK : CAUST_HI;
            else {
              const rip = sin(y * 0.32 + t7 * 3.2 + x * 0.07);
              col = sample(rip > 0.55 ? 1 : (rip < -0.55 ? -1 : 0), (v) => v >= 160 && v <= 205);
            }
          }
        }
      }
      if (col !== null) { out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; }
    }
  }
  return out;
}

// Depth occlusion: draw an RGBA sprite with top-left (ax, ay) into out (scene RGBA). Same rule as the shader.
export function drawActorOccluded(out, depth, w, h, sprite, sw, sh, ax, ay, actorDepth, isPlayer = true, tint = XRAY_TINT) {
  for (let j = 0; j < sh; j++) {
    for (let i = 0; i < sw; i++) {
      const so = (j * sw + i) * 4;
      const sa = sprite[so + 3];
      if (sa < 3) continue;
      const x = ax + i, y = ay + j;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      let r = sprite[so], g = sprite[so + 1], b = sprite[so + 2], a = sa / 255;
      const d = (y * w + x) * 4;
      if (depth[d + 3] >= 128 && depth[d] * 2 + (depth[d + 2] >= 128 ? 1 : 0) > actorDepth) {
        if (!(isPlayer && sa >= 141 && depth[d + 1] >= 90 && depth[d + 1] <= 178 && ((x ^ y) & 1) === 0)) continue;
        r = r * 0.44 + tint[0] * 0.56; g = g * 0.44 + tint[1] * 0.56; b = b * 0.44 + tint[2] * 0.56; a = 0.86;
      }
      out[d] = Math.floor(r * a + out[d] * (1 - a) + 0.5);
      out[d + 1] = Math.floor(g * a + out[d + 1] * (1 - a) + 0.5);
      out[d + 2] = Math.floor(b * a + out[d + 2] * (1 - a) + 0.5);
    }
  }
}

// Usage: const tick = waterTick(t); if (tick !== lastTick) { renderWaterFrame(base, water, frame.data, 640, 360, t); lastTick = tick; }
// then copy frame, drawActorOccluded(...) per actor in depth order, ctx.putImageData(...), and draw the canvas
// scaled with ctx.imageSmoothingEnabled = false and CSS image-rendering: pixelated.
```

## HLSL (shared by Unity and Unreal)

Status: **run as a stand-in, not run in either engine**: compiled with glslangValidator 15.1.0 (HLSL front end) to SPIR-V, cross-compiled by SPIRV-Cross 2021.01.15 to GLSL ES 3.00 and rendered in headless Chrome 159 WebGL2 (SwiftShader) with `gl_FragCoord` flipped to the top-left origin HLSL uses, 2026-12-18: water 99.968 to 99.982 % of water pixels, `PixelActorOcclude` (six actors blended in one pass) 100 % identical.

`PixelWater(baseTex, waterTex, pointSamp, px, T, scene_size, calm_fps, fast_fps, coast_tangent, creek_flow_dir, rapid_flow_dir)` returns the final RGBA; `PixelActorOcclude(depthTex, pointSamp, col, scene_pos, actor_depth, is_player, scene_size, xray_tint)` returns the colour to blend, alpha 0 meaning drop the fragment. `px = floor(scene pixel)` with y down; define `PW_UV_BOTTOM_UP` before the include where texture v = 0 is the bottom row.

<!-- embedded-file: hlsl/PixelWater.hlsl sha256=7344f13bd459fb0366156af84a1cfe1519737762b9d7ec0ce34b9ec69ffb35b9 -->
```hlsl
// Adapted from Pixel Barista (MIT), github.com/cayden970207/pixel-water-and-25d-layers at d6106a2, shaders/pixel_water_25d.gdshader and shaders/actor_depth_occlude.gdshader. Licence notice: NOTICE.md in this skill's folder.
// HLSL port for Unity (URP shader or Shader Graph Custom Function) and Unreal (Custom node via an included .ush).
// Textures are sampled with uv in 0..1, v = 0 at the top image row; define PW_UV_BOTTOM_UP first where v = 0 is the
// bottom row (Unity). px = floor(scene pixel position), y down. T = seconds. Returns the final RGBA.
#ifndef PIXEL_WATER_HLSL
#define PIXEL_WATER_HLSL

static const float3 pw_foam_hi = float3(0.910, 0.965, 0.961);
static const float3 pw_foam_mid = float3(0.722, 0.878, 0.863);
static const float3 pw_aqua_strm = float3(0.518, 0.761, 0.745);
static const float3 pw_aqua_deep = float3(0.337, 0.604, 0.620);
static const float3 pw_sea_foam_hi = float3(0.878, 0.941, 0.925);
static const float3 pw_sea_foam_mid = float3(0.737, 0.871, 0.839);
static const float3 pw_aqua_swsh = float3(0.502, 0.729, 0.667);
static const float3 pw_caust_hi = float3(0.573, 0.792, 0.729);
static const float3 pw_caust_spk = float3(0.792, 0.910, 0.886);
static const float3 pw_wet_sand = float3(0.800, 0.667, 0.471);
static const float3 pw_wet_sand2 = float3(0.878, 0.753, 0.549);

float4 pw_sample(Texture2D t, SamplerState s, float2 uv) {
#ifdef PW_UV_BOTTOM_UP
  uv.y = 1.0 - uv.y;
#endif
  return t.SampleLevel(s, uv, 0);
}

float pw_px_hash(float2 p) {
  float3 p3 = frac(p.xyx * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return frac((p3.x + p3.y) * p3.z);
}

float pw_bayer2(float2 ip) {
  int ix = int(ip.x) & 1;
  int iy = int(ip.y) & 1;
  if (iy == 0) return (ix == 0) ? 0.0 : 0.5;
  return (ix == 0) ? 0.75 : 0.25;
}

float4 PixelWater(Texture2D baseTex, Texture2D waterTex, SamplerState pointSamp, float2 px, float T, float2 scene_size,
                  float calm_fps, float fast_fps, float2 coast_tangent, float2 creek_flow_dir, float2 rapid_flow_dir) {
  float2 snapped_uv = (px + 0.5) / scene_size;
  float4 base_col = pw_sample(baseTex, pointSamp, snapped_uv);
  float3 wm = pw_sample(waterTex, pointSamp, snapped_uv).rgb;
  int wtype = int(round(wm.r * 255.0));

  if (wtype < 16) {
    return base_col;
  } else {
    float t7 = floor(T * calm_fps) / calm_fps;
    float t9 = floor(T * fast_fps) / fast_fps;
    float t3 = floor(T * 3.0) / 3.0; // mirror pond runs at 3 FPS
    float bay = pw_bayer2(px);
    float3 out_rgb = base_col.rgb;

    if (wtype >= 240) {
      // === 1) CLIFF WATERFALL (wtype == 255) ===
      float h_above = wm.g * 255.0 * 0.4;
      float edge_d = wm.b * 255.0 * 0.25;
      float y_fast = px.y - floor(t9 * 48.0);
      float y_mid  = px.y - floor(t9 * 30.0);
      float y_slow = px.y - floor(t9 * 18.0);
      float jet1 = sin(px.x * 0.72 + sin(px.x * 0.19) * 1.4) * 0.55 + sin(y_fast * 0.11 + px.x * 0.37) * 0.45;
      float jet2 = sin(px.x * 0.44 + 1.7) * 0.50 + sin(y_mid * 0.085 - px.x * 0.21) * 0.50;
      float droplet = sin(px.x * 1.15 + y_fast * 0.24) * cos(px.x * 0.63 - y_slow * 0.16);
      float splash_wob = sin(px.x * 0.32 + t9 * 6.5) * 2.3 + cos(px.x * 0.78 - t9 * 8.5) * 1.3;

      if (h_above < 6.5 + splash_wob) {
        out_rgb = (h_above < 3.6 + splash_wob * 0.65 || droplet > 0.12) ? pw_foam_hi : pw_foam_mid;
      } else if (edge_d < 1.7 && (jet2 > -0.10 || droplet > 0.20)) {
        out_rgb = (jet1 > 0.25) ? pw_foam_hi : pw_foam_mid;
      } else if (jet1 > 0.52 || (jet1 > 0.28 && droplet > 0.35)) {
        out_rgb = pw_foam_hi;
      } else if (jet2 > 0.22 || (jet1 > 0.05 && bay < 0.5)) {
        out_rgb = pw_foam_mid;
      } else if (jet2 > -0.28 + bay * 0.35) {
        out_rgb = pw_aqua_strm;
      } else {
        out_rgb = pw_aqua_deep;
      }
    } else if (wtype >= 210) {
      // === 2) FROTHY RAPID DROP (wtype == 224) ===
      float2 rf = normalize(rapid_flow_dir);
      float2 rp = float2(rf.y, -rf.x);
      float u_rap = dot(px, rf) - floor(t9 * 32.0);
      float v_rap = dot(px, rp);
      float f1 = sin(u_rap * 0.18 + sin(v_rap * 0.42) * 1.6) * 0.55 + cos(v_rap * 0.68 - u_rap * 0.12) * 0.45;
      float f2 = sin(px.x * 0.62 + px.y * 0.55 - t9 * 10.0) * cos(px.x * 0.48 - px.y * 0.72);
      if (f1 > 0.35 || (f1 > 0.05 && f2 > 0.25)) {
        out_rgb = (f1 > 0.62 || f2 > 0.48) ? pw_foam_hi : pw_foam_mid;
      } else if (f1 > -0.15 + bay * 0.35) {
        out_rgb = pw_aqua_strm;
      } else {
        out_rgb = pw_aqua_deep;
      }
    } else if (wtype >= 80 && wtype <= 150) {
      // === 3) PLUNGE POOL (96) & FLOWING CREEK (128) ===
      bool is_creek = (wtype >= 112);
      float sdf = (wm.g * 255.0 - 64.0) * 0.5;
      float plunge_d = wm.b * 255.0 * 0.25;
      float2 cf = normalize(creek_flow_dir);
      float2 cb = float2(cf.y, -cf.x);
      float u_flow = is_creek ? dot(px, cf) : (-px.x * 0.6 + px.y * 0.8);
      float v_bank = is_creek ? dot(px, cb) : (px.x * 0.8 + px.y * 0.6);

      float ring1 = 3.0 + frac(t7 * 0.75) * 14.0;
      float ring2 = 3.0 + frac(t7 * 0.75 + 0.5) * 14.0;
      float wob = sin(px.x * 0.24 + px.y * 0.18 + t7 * 5.0) * 2.2;
      float shore_ring = 1.4 + frac(t7 * 0.40 + u_flow * 0.014) * 3.2;
      float edge_mod = sin(u_flow * 0.24 - t7 * 2.8) * 0.65 + cos(v_bank * 0.31 + t7 * 1.6) * 0.35;

      bool is_calm_lake = (!is_creek && plunge_d >= 52.0);
      if (is_calm_lake) {
        // === 5) MIRROR POND (calm lake, 3 FPS, mostly still glass) ===
        float edge_pond = sin(px.x * 0.22 - t3 * 1.1) * 0.6 + cos(px.y * 0.28 + t3 * 0.8) * 0.4;
        if (sdf < 1.25 && edge_pond > 0.68) {
          out_rgb = clamp(base_col.rgb + float3(18.0, 24.0, 22.0) / 255.0, 0.0, 1.0);
        } else {
          bool drew_glint = false;
          if (sdf > 2.8) {
            float ly = px.y * 0.68 + sin(px.x * 0.055 + t3 * 0.45) * 1.15;
            float lx = px.x * 0.11 - t3 * 0.65 + sin(px.y * 0.21) * 1.4;
            float cg = sin(ly) * (0.5 + 0.5 * sin(lx)) * cos(px.x * 0.042 - px.y * 0.075 + t3 * 0.35);
            if (cg > 0.945) {
              float3 boost = (cg > 0.978 && pw_px_hash(px) > 0.55) ? float3(44.0, 54.0, 50.0) : float3(20.0, 28.0, 25.0);
              out_rgb = clamp(base_col.rgb + boost / 255.0, 0.0, 1.0);
              drew_glint = true;
            }
          }
          if (!drew_glint) {
            bool is_refl = (sdf >= 1.2 && sdf < 18.0 && (base_col.r + base_col.g + base_col.b) * 255.0 < 260.0);
            float breeze = sin(px.y * 0.34 - t3 * 0.95 + sin(px.x * 0.06 + t3 * 0.3) * 1.6);
            float dx = 0.0;
            if (is_refl) {
              dx = (breeze > 0.78) ? 1.0 : ((breeze < -0.82) ? -1.0 : 0.0);
            } else if (sdf >= 3.0 && breeze > 0.92) {
              dx = 1.0;
            }
            if (dx != 0.0) {
              float2 s_uv = (float2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
              int s_wt = int(round(pw_sample(waterTex, pointSamp, s_uv).r * 255.0));
              out_rgb = (s_wt == wtype) ? pw_sample(baseTex, pointSamp, s_uv).rgb : base_col.rgb;
            }
          }
        }
      } else if (!is_creek && plunge_d < 4.5 + wob * 0.6) {
        out_rgb = (plunge_d < 2.5 + wob * 0.4) ? pw_foam_hi : pw_foam_mid;
      } else if (!is_creek && plunge_d < 22.0 && (abs(plunge_d - ring1) < 1.05 || abs(plunge_d - ring2) < 0.95) && sin(px.x * 0.35 + px.y * 0.25) > -0.15) {
        out_rgb = (plunge_d < 13.0) ? pw_foam_mid : pw_aqua_strm;
      } else if (sdf < 1.15 && edge_mod > 0.18) {
        out_rgb = (!is_creek && edge_mod > 0.55) ? pw_foam_mid : pw_aqua_strm;
      } else if (abs(sdf - shore_ring) < 0.60 && sdf < 4.5 && edge_mod > 0.38) {
        out_rgb = pw_aqua_strm;
      } else {
        bool drew_dash = false;
        if (is_creek && sdf > 2.2) {
          float s_v = v_bank * 0.52 + sin(u_flow * 0.06 - t7 * 1.4) * 1.2;
          float s_u = u_flow * 0.12 - t7 * 2.8 + sin(v_bank * 0.20) * 1.5;
          float sv = sin(s_v) * (0.55 + 0.45 * sin(s_u));
          if (sv > 0.87) {
            out_rgb = (sv > 0.94) ? pw_foam_mid : pw_aqua_strm;
            drew_dash = true;
          }
        } else if (!is_creek && sdf > 3.0) {
          if (sin(plunge_d * 0.55 - t7 * 3.2) * cos(px.x * 0.14 + px.y * 0.12) > 0.84) {
            out_rgb = pw_aqua_strm;
            drew_dash = true;
          }
        }
        if (!drew_dash) {
          float rip = is_creek
            ? sin(u_flow * 0.26 - t7 * 4.2 + sin(v_bank * 0.18) * 1.6)
            : sin(plunge_d * 0.45 - t7 * 3.8 + px.x * 0.08);
          float dx = is_creek ? ((rip > 0.58) ? -1.0 : ((rip < -0.58) ? 1.0 : 0.0)) : ((rip > 0.62) ? 1.0 : ((rip < -0.62) ? -1.0 : 0.0));
          float2 s_uv = (float2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
          int s_wt = int(round(pw_sample(waterTex, pointSamp, s_uv).r * 255.0));
          out_rgb = (s_wt == wtype) ? pw_sample(baseTex, pointSamp, s_uv).rgb : base_col.rgb;
        }
      }
    } else {
      // === 4) COASTAL OCEAN (192) & WET-SAND SWASH (32) ===
      float sdf = (wm.g * 255.0 - 64.0) * 0.5;
      float obs_d = wm.b * 255.0 * 0.25;
      float2 ct = normalize(coast_tangent);
      float2 cn = float2(-ct.y, ct.x);
      float u = dot(px, ct);
      float v_perp = dot(px, cn);
      float wiggle = sin(u * 0.048 + t7 * 0.85) * 2.1 + sin(u * 0.125 - t7 * 0.55) * 1.05;
      float raw_phase = frac(t7 * 0.21 + sin(u * 0.018) * 0.07);
      float surge;
      if (raw_phase < 0.38) {
        float s = raw_phase / 0.38;
        surge = 1.0 - (1.0 - s) * (1.0 - s);
      } else if (raw_phase < 0.50) {
        surge = 1.0 - (raw_phase - 0.38) * 0.4;
      } else {
        float s = (raw_phase - 0.50) / 0.50;
        surge = 0.95 * (1.0 - s * s * (3.0 - 2.0 * s));
      }
      float edge_sdf = 2.5 - surge * 9.7 + wiggle;
      float wet_edge = -8.0 + wiggle * 0.65;
      float p2 = frac(t7 * 0.21 + 0.48 + sin(u * 0.024) * 0.06);
      float crest2_sdf = 34.0 - p2 * 33.0 + wiggle * 1.15;
      float p3 = frac(t7 * 0.21 + 0.14 + sin(u * 0.020) * 0.05);
      float crest3_sdf = 68.0 - p3 * 44.0 + wiggle * 1.3;
      float lace_val = (sin((px.x + floor(t7 * 2.5)) * 0.42 + px.y * 0.28)
        + cos(px.x * 0.26 - (px.y + floor(t7 * 2.0)) * 0.48)) * 0.5;

      if (wtype < 64) {
        if (sdf >= edge_sdf) {
          float db = sdf - edge_sdf;
          if (db < 1.85) out_rgb = pw_sea_foam_hi;
          else if (db < 3.6 && lace_val > -0.1 + bay * 0.5) out_rgb = pw_sea_foam_mid;
          else if (db < 5.2 && lace_val > 0.38) out_rgb = pw_sea_foam_hi;
          else out_rgb = pw_aqua_swsh;
        } else if (sdf >= wet_edge) {
          float dry_t = (edge_sdf - sdf) / max(1.0, edge_sdf - wet_edge);
          if (dry_t < 0.55 + bay * 0.22) out_rgb = pw_wet_sand;
          else if (dry_t < 0.85 + bay * 0.18) out_rgb = pw_wet_sand2;
        }
      } else {
        float dist_edge = sdf - edge_sdf;
        float d2 = abs(sdf - crest2_sdf);
        float ring_r = 1.4 + frac(t7 * 0.45 + u * 0.012) * 4.2;
        if (dist_edge < 0.0) out_rgb = pw_wet_sand;
        else if (dist_edge < 1.9) out_rgb = pw_sea_foam_hi;
        else if (dist_edge < 5.5 && lace_val > 0.15 + (dist_edge - 1.9) * 0.12) out_rgb = (lace_val > 0.48) ? pw_sea_foam_hi : pw_sea_foam_mid;
        else if (p2 > 0.12 && p2 < 0.96 && d2 < 2.1 && ((d2 < 1.15 && lace_val > -0.35) || lace_val > 0.08)) out_rgb = (d2 < 1.15 && lace_val > -0.35) ? pw_sea_foam_hi : pw_sea_foam_mid;
        else if (p2 > 0.25 && (sdf - crest2_sdf) > 0.0 && (sdf - crest2_sdf) < 5.5 && lace_val > 0.45) out_rgb = pw_sea_foam_mid;
        else if (obs_d < 6.5 && (obs_d < 1.35 || (abs(obs_d - ring_r) < 0.85 && lace_val > -0.10))) out_rgb = (obs_d < 1.6) ? pw_sea_foam_hi : pw_sea_foam_mid;
        else if (abs(sdf - crest3_sdf) < 1.15 && lace_val > 0.28) out_rgb = (lace_val > 0.52) ? pw_caust_spk : pw_caust_hi;
        else {
          float wave_u = u * 0.085 + sin(v_perp * 0.16) * 1.3;
          float wave_v = v_perp * 0.48 - t7 * 1.55 + sin(u * 0.05) * 1.15;
          float w_crest = sin(wave_v) * (0.52 + 0.48 * sin(wave_u + sin(wave_v * 0.35)));
          float w_crest2 = sin(v_perp * 0.29 - t7 * 1.05 + u * 0.025) * cos(u * 0.068 - t7 * 0.35);
          if (sdf > 5.0 && (w_crest > 0.86 || w_crest2 > 0.82)) {
            out_rgb = (w_crest > 0.94 && pw_px_hash(px) > 0.45) ? pw_caust_spk : pw_caust_hi;
          } else {
            float rip = sin(px.y * 0.32 + t7 * 3.2 + px.x * 0.07);
            float dx = (rip > 0.55) ? 1.0 : ((rip < -0.55) ? -1.0 : 0.0);
            float2 s_uv = (float2(clamp(px.x + dx, 0.0, scene_size.x - 1.0), px.y) + 0.5) / scene_size;
            int s_wt = int(round(pw_sample(waterTex, pointSamp, s_uv).r * 255.0));
            out_rgb = (s_wt >= 160 && s_wt <= 205) ? pw_sample(baseTex, pointSamp, s_uv).rgb : base_col.rgb;
          }
        }
      }
    }
    return float4(out_rgb, base_col.a);
  }
}

// Actor occlusion. scene_pos = the fragment's position in scene pixels (not floored), col = sprite texel.
// Returns the colour to blend (straight alpha); alpha 0 means drop the fragment (clip or discard it).
float4 PixelActorOcclude(Texture2D depthTex, SamplerState pointSamp, float4 col, float2 scene_pos,
                         float actor_depth, bool is_player, float2 scene_size, float3 xray_tint) {
  if (col.a < 0.01) return float4(0.0, 0.0, 0.0, 0.0);
  float2 suv = scene_pos / scene_size;
  if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) return col;
  float4 d = pw_sample(depthTex, pointSamp, suv);
  if (d.a <= 0.5) return col;
  float d_px = d.r * 510.0 + (d.b > 0.5 ? 1.0 : 0.0);
  if (d_px <= actor_depth) return col;
  if (is_player && col.a > 0.55 && d.g > 0.35 && d.g < 0.70) {
    float2 sp = floor(suv * scene_size);
    if (((int(sp.x) ^ int(sp.y)) & 1) == 0) return float4(lerp(col.rgb, xray_tint, 0.56), 0.86);
  }
  return float4(0.0, 0.0, 0.0, 0.0);
}

#endif
```

## Unity (URP)

Status: **not run** (no Unity on the test machine). `PixelWaterSG.hlsl` compiled with glslangValidator 15.1.0 against stub `UnityTexture2D` and `UnitySamplerState` structs only; the two `.shader` files were not compiled.

- Import every layer: Texture Type Default, sRGB (Color Texture) off, Filter Mode Point, Compression None, Generate Mip Maps off, Wrap Clamp, Non-Power of 2 None; Read/Write on for `walk.png` when C# queries it. Sprites: Pixels Per Unit 1 (or one integer for everything), Pixel Perfect Camera (URP 2D) with reference resolution 640x360.
- The shaders keep the math in 8-bit sRGB values and convert once at the end (`SRGBToLinear`) when the project uses Linear colour space. `PixelActorURP` maps world position to scene pixels with `_SceneOrigin` (scene top-left) and `_PixelsPerUnit`; drive `_ActorDepth` from C# and sort with the same value (sorting order or Z).
- Shader Graph: Custom Function node, Type File, Source `PixelWaterSG.hlsl` (with `PixelWater.hlsl` beside it), Name `PixelWaterSG`; Sampler State node set to Point and Clamp; feed `Time` or a script-driven float into T. Unity's UV origin is bottom-left, which `PW_UV_BOTTOM_UP` and the `1 - uv.y` handle.
- Walk queries in C#: read `walk.png` with `Texture2D.GetPixel` (y flipped: `GetPixel(x, height - 1 - y)`) and port `sample_walk_sdf`, `is_walkable` and `get_elevation` from `scene_layers.gd` as written.

<!-- embedded-file: unity/PixelWaterURP.shader sha256=5e4a1e9f5000fabbbb3c7718f84465bf458eda0c928879648978fd341ebbffd5 -->
```hlsl
// URP unlit shader for the scene quad. Put hlsl/PixelWater.hlsl beside this file.
// Textures: sRGB (Color Texture) off, Filter Point, Compression None, no mipmaps, Wrap Clamp.
Shader "Pawstack/PixelWaterURP"
{
    Properties
    {
        [NoScaleOffset] _MainTex ("Clean base", 2D) = "white" {}
        [NoScaleOffset] _WaterMap ("Water map", 2D) = "black" {}
        _SceneSize ("Scene size (px)", Vector) = (640, 360, 0, 0)
        _TimeSec ("Time override, below 0 uses _Time.y", Float) = -1
        _CoastTangent ("Coast tangent", Vector) = (0.8944, -0.4472, 0, 0)
        _CreekFlow ("Creek flow direction", Vector) = (-0.8944, 0.4472, 0, 0)
        _RapidFlow ("Rapid flow direction", Vector) = (0.65, 0.76, 0, 0)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            #define PW_UV_BOTTOM_UP
            #include "PixelWater.hlsl"

            Texture2D _MainTex;
            Texture2D _WaterMap;
            SamplerState sampler_PointClamp;
            CBUFFER_START(UnityPerMaterial)
                float4 _SceneSize;
                float _TimeSec;
                float4 _CoastTangent;
                float4 _CreekFlow;
                float4 _RapidFlow;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };

            Varyings vert(Attributes i)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(i.positionOS.xyz);
                o.uv = i.uv;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float2 px = floor(float2(i.uv.x, 1.0 - i.uv.y) * _SceneSize.xy);
                float t = _TimeSec >= 0.0 ? _TimeSec : _Time.y;
                float4 c = PixelWater(_MainTex, _WaterMap, sampler_PointClamp, px, t, _SceneSize.xy, 7.0, 9.0,
                                      _CoastTangent.xy, _CreekFlow.xy, _RapidFlow.xy);
            #if !defined(UNITY_COLORSPACE_GAMMA)
                c.rgb = SRGBToLinear(c.rgb);
            #endif
                return c;
            }
            ENDHLSL
        }
    }
}
```

<!-- embedded-file: unity/PixelActorURP.shader sha256=96f46bf2480098c506d5eec16e3bb47afd79cab8544ce9596c91dac4372cb7a0 -->
```hlsl
// URP shader for actor sprites. Put hlsl/PixelWater.hlsl beside this file.
// _SceneOrigin = world position of the scene's top-left corner; _PixelsPerUnit = sprite import PPU.
// Set _ActorDepth every frame to foot y + elevation in scene pixels; sort actors by the same value.
Shader "Pawstack/PixelActorURP"
{
    Properties
    {
        [NoScaleOffset] _MainTex ("Sprite", 2D) = "white" {}
        [NoScaleOffset] _DepthMap ("Depth map", 2D) = "black" {}
        _SceneSize ("Scene size (px)", Vector) = (640, 360, 0, 0)
        _SceneOrigin ("Scene top-left (world)", Vector) = (0, 0, 0, 0)
        _PixelsPerUnit ("Pixels per unit", Float) = 1
        _ActorDepth ("Actor depth", Float) = 0
        _IsPlayer ("Is player (x-ray)", Float) = 1
        _XrayTint ("X-ray tint", Vector) = (0.518, 0.894, 0.847, 0)
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            #define PW_UV_BOTTOM_UP
            #include "PixelWater.hlsl"

            Texture2D _MainTex;
            Texture2D _DepthMap;
            SamplerState sampler_PointClamp;
            CBUFFER_START(UnityPerMaterial)
                float4 _SceneSize;
                float4 _SceneOrigin;
                float _PixelsPerUnit;
                float _ActorDepth;
                float _IsPlayer;
                float4 _XrayTint;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; float3 positionWS : TEXCOORD1; };

            Varyings vert(Attributes i)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(i.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.uv = i.uv;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float4 col = _MainTex.Sample(sampler_PointClamp, i.uv);
                float2 scenePos = float2(i.positionWS.x - _SceneOrigin.x, _SceneOrigin.y - i.positionWS.y) * _PixelsPerUnit;
                float4 o = PixelActorOcclude(_DepthMap, sampler_PointClamp, col, scenePos, _ActorDepth, _IsPlayer > 0.5,
                                             _SceneSize.xy, _XrayTint.rgb);
                clip(o.a - 0.001);
            #if !defined(UNITY_COLORSPACE_GAMMA)
                o.rgb = SRGBToLinear(o.rgb);
            #endif
                return o;
            }
            ENDHLSL
        }
    }
}
```

<!-- embedded-file: unity/PixelWaterSG.hlsl sha256=a9cc125c755ab62b9f9c69d021a93abfb4904c5438072daf832276afc3399a02 -->
```hlsl
// Shader Graph Custom Function (Type File, Name PixelWaterSG). Inputs: Base, Water (Texture2D),
// Samp (Sampler State, Filter Point, Wrap Clamp), UV (UV0), T (Time), SceneSize (Vector2). Output: Out (Vector4).
#define PW_UV_BOTTOM_UP
#include "PixelWater.hlsl"

void PixelWaterSG_float(UnityTexture2D Base, UnityTexture2D Water, UnitySamplerState Samp, float2 UV, float T,
                        float2 SceneSize, out float4 Out)
{
    float2 px = floor(float2(UV.x, 1.0 - UV.y) * SceneSize);
    Out = PixelWater(Base.tex, Water.tex, Samp.samplerstate, px, T, SceneSize, 7.0, 9.0,
                     float2(0.8944, -0.4472), float2(-0.8944, 0.4472), float2(0.65, 0.76));
}
```

## Unreal Engine

Status: **not run** (no Unreal on the test machine). Notes only.

- Textures: Compression Settings UserInterface2D (RGBA), sRGB off, Filter Nearest, Mip Gen Settings NoMipmaps, Texture Group Pixels2D or UI, Never Stream.
- Shader file: copy `hlsl/PixelWater.hlsl` to a plugin or project `Shaders` folder as `PixelWater.ush` and map it with `AddShaderSourceDirectoryMapping` in a module's startup (for example `/PixelWater`). Unreal UVs have v = 0 at the top, so do not define `PW_UV_BOTTOM_UP`.
- Water material: Unlit, Opaque. Custom node, Include File Paths `/PixelWater/PixelWater.ush`, inputs `BaseTex` and `WaterTex` (Texture Object), `UV` (TexCoord 0), `T` (Time, or a parameter to pause), `SceneSize` (640, 360), output Float4 into Emissive Color:
```hlsl
return PixelWater(BaseTex, WaterTex, BaseTexSampler, floor(UV * SceneSize), T, SceneSize, 7.0, 9.0,
                  float2(0.8944, -0.4472), float2(-0.8944, 0.4472), float2(0.65, 0.76));
```
  (not run; a Texture Object input named `BaseTex` also provides `BaseTexSampler`, which uses the texture's Nearest filter.)
- Actor material: Unlit, Translucent (or Masked without the x-ray). Scene position from Absolute World Position for sprites in the XZ plane: `scene_pos = float2(WP.x - Origin.x, Origin.z - WP.z) * PixelsPerUnit`; call `PixelActorOcclude`, Opacity = alpha (Opacity Mask = alpha > 0 when Masked), Emissive = rgb. Set the actor depth parameter from Blueprint or C++ every tick and sort translucency by the same value.
- Colour pipeline: the shader returns 8-bit sRGB values. Convert to linear before output and keep tone mapping, auto exposure, bloom, motion blur and TSR/TAA off for the pixel-art view (Paper2D-style setup); exact settings vary by engine version: verify with a capture against the reference, labelled unverified until done.

## Other engines

Map these neutral pieces; nothing else is engine-specific.

| Piece | Value |
| :--- | :--- |
| Inputs | `base_clean` RGB, `water` RGB, `depth` RGBA, `walk` RGB, all W x H, 8-bit, lossless |
| Sampling | point filter, clamp, no mipmaps, no sRGB decode, no premultiplied alpha, texel centre `(px + 0.5) / size` |
| Coordinates | `px = floor(scene pixel)`, x right, y down, origin top-left; flip v once where the engine's v = 0 is the bottom row |
| Clocks | `floor(t * 7) / 7`, `floor(t * 9) / 9`, `floor(t * 3) / 3` from one seconds value the game can override |
| Water parameters | calm_fps 7, fast_fps 9, coast_tangent, creek_flow_dir, rapid_flow_dir, 11 palette colours (`references/water-archetypes.md`) |
| Actor parameters | actor_depth = y_foot + elev_z, is_player, xray_tint (132, 228, 216); actor fragment needs its scene pixel position |
| Blending | water opaque; actors straight alpha (`src * a + dst * (1 - a)`), x-ray alpha 0.86 |
| Output | write the 8-bit sRGB values; convert to linear first only if the engine encodes to sRGB at output |
| Walk queries | bilinear SDF from walk R, clearance 1.6 px, gradient over +-2 px, elevation G / 4, surface B |

Port the GLSL (`WATER_FRAG`, `ACTOR_FRAG` in `three_pixel_water.js`), the HLSL or the JavaScript CPU version, whichever is closest, then run the port check. Engines without custom shaders (some 2D frameworks) can run the CPU version into a texture at 7 to 9 updates a second.
