<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/threejs_7pass_template.html and blender-greybox-handoff.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Engine adapters

Two jobs per engine: (1) a greybox camera and map export that matches `scene-contract.md`, (2) importing the finished master and maps without changing a pixel. Engine files live here as embedded blocks; unpack one with
```
python3 scripts/embedded_files.py extract references/engine-adapters.md --out <dir> --only <path>
```
and check them with `python3 scripts/embedded_files.py check references/engine-adapters.md`. Labels: "run:" names what ran, where and which version; "not run" means written from the contract and unverified. Engine setting names move between versions; confirm them in the installed version's documentation.

## Neutral import rules (every engine)
- Filtering nearest / point; no mipmaps; lossless (no block compression, no lossy WebP or JPEG); no NPOT rescale; clamp wrap.
- Colour master and sprites in sRGB; map PNGs (hard mask, walk nav, depth16, water) as linear data, read as raw bytes.
- `05_depth16.png` (D = R x 256 + B) is not the runtime depth layer of `pixel-water-and-25d-layers` (D = 2R + (B >= 128)). Convert before assigning it to an occlusion shader: `python3 ../pixel-water-and-25d-layers/scripts/pixel_layer_utils.py from-scene --maps-dir <maps> --out-dir <layers>` (exit 1 when any depth exceeds 510).
- Integer scale only (1x, 2x, 3x ...) with the logical canvas as the reference resolution; snap 2D transforms and the camera to whole logical pixels.
- 2D runtime scale: 1 logical px = 1/ppm metre (PPU 32 at 32 ortho px/m) so props, characters and maps share one unit.
- Decode depth as D = R x 256 + B from the raw bytes; y-sort a character against an occluder pixel by comparing the character's foot row with D.

## three.js / WebGL

### Greybox exporter: run
run: headless Chromium (Chrome 159.0.8154.58, SwiftShader WebGL 2.0) via playwright 1.66.0 (Python), three.js r165 served locally for the unpkg import, Linux x86_64. `scripts/export_greybox_maps.py` wrote all six files and `scene_maps.py check-maps` passed (camera axis error 0 px, 23040 occluder px, depth max 210, 166964 walkable px). Planted failure: `--elevation 35.264` exits 1.

Upstream's `threejs_7pass_template.html` only rendered the colour pass: every pass button re-rendered colour, and no hard mask, walk, depth or water map was produced. This version adds real passes (flat unlit materials, colour management off, exact bytes), the foot-line depth key and a download-all button. Tag meshes through `userData` as the header comment says; replace `buildWorld()` with your world.

```
python3 scripts/embedded_files.py extract references/engine-adapters.md --out <dir> --only threejs/greybox_exporter.html
python3 scripts/export_greybox_maps.py --html <dir>/threejs/greybox_exporter.html --out-dir <maps> [--three <local three.module.js>] [--chromium <path>]
```
Opened by hand in a browser it shows the 2:1 gate and a download-all button (then run `scene_maps.py encode-walk --raw 05_walk_raw.png --out 05_walk_nav.png`).

<!-- embedded-file: threejs/greybox_exporter.html sha256=13de6b7ac7a89e4ff72f8900e88910ff817e3b9644174898caf57b3431c38957 -->
```html
<!DOCTYPE html>
<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-scene-craft at 37dfea4, scripts/threejs_7pass_template.html. Licence notice: NOTICE.md in the pixel-scene-craft skill folder. -->
<html lang="en">
<head>
<meta charset="utf-8" />
<title>2:1 isometric greybox map exporter (three.js)</title>
<script type="importmap">
{ "imports": { "three": "https://unpkg.com/three@0.165.0/build/three.module.js" } }
</script>
<style>
  html, body { margin: 0; background: #141218; color: #ece4d8; font-family: ui-monospace, monospace; }
  #hud { position: fixed; top: 10px; left: 10px; z-index: 10; background: rgba(20,18,24,0.88); padding: 10px 14px; border: 1px solid #3c3442; border-radius: 8px; font-size: 12px; }
  button { margin: 4px 4px 0 0; padding: 4px 8px; background: #2c2432; color: #f4eadc; border: 1px solid #594b63; border-radius: 4px; cursor: pointer; }
  canvas { display: block; margin: 48px auto; image-rendering: pixelated; border: 1px solid #3c3442; }
</style>
</head>
<body>
<div id="hud">
  <div><strong>2:1 isometric greybox maps</strong> (<span id="resLabel"></span>)</div>
  <div id="gates" style="margin-top:4px;color:#9de0a8;">running camera gate...</div>
  <div>
    <button onclick="showPass('color')">01 color</button>
    <button onclick="showPass('hard_mask')">02 hard mask</button>
    <button onclick="showPass('walk_raw')">05 walk raw</button>
    <button onclick="showPass('depth16')">05 depth16</button>
    <button onclick="showPass('water')">06 water</button>
    <button onclick="downloadAll()">download all</button>
  </div>
</div>
<script type="module">
// Camera: orthographic, azimuth 45 deg, elevation 30 deg (exact 2:1), position (d, d*sqrt(2/3), d).
// Frustum half extents = logical size / 2 / ORTHO_PX_PER_M. Call camera.updateMatrixWorld(true) before project().
// Mesh tags (userData): hard (bool) -> 02_hard_mask; walk {surface, elevM} -> 05_walk_nav;
// occluder {tag: 0 solid | 128 canopy x-ray | 255 ankle foliage} -> 05_depth16; water (1..255) -> 06_water_map.
import * as THREE from 'three';

const params = new URLSearchParams(location.search);
const LOGICAL_W = Number(params.get('w') || 640);
const LOGICAL_H = Number(params.get('h') || 360);
const ORTHO_PX_PER_M = Number(params.get('ppm') || 32.0);
const ELEVATION_DEG = Number(params.get('elev') || 30.0);

THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
renderer.setSize(LOGICAL_W, LOGICAL_H, false);
document.body.appendChild(renderer.domElement);

const halfW = (LOGICAL_W / 2) / ORTHO_PX_PER_M;
const halfH = (LOGICAL_H / 2) / ORTHO_PX_PER_M;
const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 300);
const camDist = 60;
const el = THREE.MathUtils.degToRad(ELEVATION_DEG);
camera.position.set(camDist * Math.cos(el) * Math.SQRT1_2, camDist * Math.sin(el), camDist * Math.cos(el) * Math.SQRT1_2);
camera.lookAt(0, 0, 0);
camera.updateProjectionMatrix();
camera.updateMatrixWorld(true);

const scene = new THREE.Scene();
const sun = new THREE.DirectionalLight(0xfff1d6, 1.45);
sun.position.set(-14, 22, 10);
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xcfe4f5, 0x3b2d42, 0.72));

function box(w, h, d, color, pos, userData) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(...pos);
  m.userData = userData;
  scene.add(m);
  return m;
}

// Swap this block for your own world. Keep street trees out of the greybox: model empty pits only.
function buildWorld() {
  box(28, 0.5, 28, 0xb2afaa, [0, -0.25, 0], { walk: { surface: 200, elevM: 0 } });
  box(3.2, 0.12, 26, 0x266c75, [1.2, 0.01, 0], { water: 128 });
  box(4.4, 0.25, 2.6, 0x7b4c32, [1.2, 0.35, 0.4], { hard: true, walk: { surface: 40, elevM: 0.46 } });
  box(5, 4, 4, 0xc9b79c, [-5, 2, -4], { hard: true, occluder: { tag: 0 } });
  box(5.6, 0.4, 4.6, 0x8a3b2e, [-5, 4.2, -4], { hard: true, occluder: { tag: 0 } });
  box(1.8, 0.5, 0.6, 0x5a3a28, [-3, 0.25, 2], { hard: true, occluder: { tag: 0 } });
  box(0.2, 3, 0.2, 0x2f3540, [4.5, 1.5, -2], { hard: true, occluder: { tag: 0 } });
  box(1.4, 0.15, 1.4, 0x6b4a33, [5, 0.08, 3], {});
}
buildWorld();

function projectWorld(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { u: (v.x * 0.5 + 0.5) * LOGICAL_W, v: (-v.y * 0.5 + 0.5) * LOGICAL_H };
}

const p0 = projectWorld(0, 0, 0), px = projectWorld(1, 0, 0), pz = projectWorld(0, 0, 1);
const axisErrPx = Math.max(
  Math.abs(Math.abs(px.u - p0.u) - 2 * Math.abs(px.v - p0.v)),
  Math.abs(Math.abs(pz.u - p0.u) - 2 * Math.abs(pz.v - p0.v))
);
const sanityGates = {
  iso_2to1_ratio_x: Number((Math.abs(px.u - p0.u) / Math.max(1e-6, Math.abs(px.v - p0.v))).toFixed(6)),
  iso_2to1_ratio_z: Number((Math.abs(pz.u - p0.u) / Math.max(1e-6, Math.abs(pz.v - p0.v))).toFixed(6)),
  ortho_axis_error_px: Number(axisErrPx.toFixed(6)),
  logical_size: [LOGICAL_W, LOGICAL_H],
  ortho_px_per_m: ORTHO_PX_PER_M,
  char_sprite_height_px: Number((1.78 * ORTHO_PX_PER_M).toFixed(1)),
  pass: axisErrPx < 0.001,
};
const UP_PX_PER_M = Math.abs(projectWorld(0, 1, 0).v - p0.v);

// Sort key D for an occluder: screen row of the lowest point of its footprint (its foot line), >= 1.
function footLineD(mesh) {
  const b = new THREE.Box3().setFromObject(mesh);
  let maxV = 0;
  for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) maxV = Math.max(maxV, projectWorld(x, b.min.y, z).v);
  return Math.max(1, Math.min(65535, Math.floor(maxV)));
}

const flat = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r / 255, g / 255, b / 255) });
const hidden = new THREE.MeshBasicMaterial({ colorWrite: false });
const PASSES = {
  color: null,
  hard_mask: (u) => (u.hard ? flat(255, 255, 255) : flat(0, 0, 0)),
  walk_raw: (u) => (u.walk ? flat(255, Math.min(255, Math.round(u.walk.elevM * UP_PX_PER_M * 4)), u.walk.surface) : flat(0, 0, 0)),
  depth16: (u, m) => {
    if (!u.occluder) return hidden;
    const D = footLineD(m);
    return flat((D >> 8) & 255, u.occluder.tag, D & 255);
  },
  water: (u) => (u.water ? flat(u.water, 0, 0) : flat(0, 0, 0)),
};

function renderPass(name) {
  const meshes = [];
  scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const saved = meshes.map((m) => m.material);
  renderer.outputColorSpace = name === 'color' ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
  if (name === 'color') {
    scene.background = new THREE.Color(0x3a4a38);
  } else {
    scene.background = null;
    renderer.setClearColor(0x000000, name === 'depth16' ? 0 : 1);
    meshes.forEach((m) => { m.material = PASSES[name](m.userData, m); });
  }
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  meshes.forEach((m, i) => { m.material = saved[i]; });
  return url;
}

const FILES = { color: '01_color.png', hard_mask: '02_hard_mask.png', walk_raw: '05_walk_raw.png', depth16: '05_depth16.png', water: '06_water_map.png' };
function sceneMeta() {
  return {
    logical_width: LOGICAL_W,
    logical_height: LOGICAL_H,
    ortho_px_per_m: ORTHO_PX_PER_M,
    camera: { type: 'ortho_2to1_dimetric', azimuth_deg: 45, elevation_deg: ELEVATION_DEG },
    sanity_gates: sanityGates,
    seats: [],
    trees: [],
    interacts: [{ id: 'bridge_center', world: [1.2, 0.46, 0.4], screen: projectWorld(1.2, 0.46, 0.4) }],
  };
}

window.__GREYBOX_API__ = { sanityGates, projectWorld, renderPass, FILES, getSceneMeta: sceneMeta };
window.showPass = (name) => renderPass(name);
window.downloadAll = () => {
  for (const [name, file] of Object.entries(FILES)) {
    const a = document.createElement('a');
    a.href = renderPass(name);
    a.download = file;
    a.click();
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(sceneMeta(), null, 2)], { type: 'application/json' }));
  a.download = '06_scene_meta.json';
  a.click();
};

document.getElementById('resLabel').textContent = `${LOGICAL_W}x${LOGICAL_H} @ ${ORTHO_PX_PER_M.toFixed(1)} ortho-px/m`;
document.getElementById('gates').textContent =
  `2:1 ratio=${sanityGates.iso_2to1_ratio_x} | axis err=${sanityGates.ortho_axis_error_px}px | gate=${sanityGates.pass ? 'PASS' : 'FAIL'}`;
renderPass('color');
window.__GREYBOX_READY__ = true;
</script>
</body>
</html>
```

### Importing the master: run
run: same headless Chromium and three.js r165; `web/pixel_import_check.html` drew a 640x360 master at 3x through three.js (`NearestFilter`, `generateMipmaps = false`, `SRGBColorSpace`, orthographic camera in pixel units) and a 2D canvas (`imageSmoothingEnabled = false`): 0 mismatched px in both. Planted failure (`smooth=1`, linear filtering): 418836 and 418919 mismatched px, exit 1.

<!-- embedded-file: web/pixel_import_check.html sha256=4bf6a5dfc197af922c24b3dd387955b9007dbcfe43bad058104c7a25bc0534f0 -->
```html
<!DOCTYPE html>
<!-- pixel_import_check.html?src=<master.png>&scale=3[&smooth=1]: draws the master with three.js and a 2D canvas at an integer scale and checks every output pixel equals its nearest source pixel. -->
<html lang="en">
<head>
<meta charset="utf-8" />
<title>pixel-art import check</title>
<script type="importmap">
{ "imports": { "three": "https://unpkg.com/three@0.165.0/build/three.module.js" } }
</script>
<style>canvas { image-rendering: pixelated; display: block; margin: 8px; }</style>
</head>
<body>
<script type="module">
import * as THREE from 'three';

const q = new URLSearchParams(location.search);
const SCALE = Number(q.get('scale') || 3);
const SMOOTH = q.get('smooth') === '1';
const img = new Image();
img.src = q.get('src') || 'master.png';
await img.decode();
const W = img.naturalWidth, H = img.naturalHeight;

const srcCanvas = new OffscreenCanvas(W, H);
const sctx = srcCanvas.getContext('2d');
sctx.drawImage(img, 0, 0);
const src = sctx.getImageData(0, 0, W, H).data;

function countMismatch(out, ow, flipY) {
  let bad = 0;
  for (let y = 0; y < H * SCALE; y++) {
    const oy = flipY ? H * SCALE - 1 - y : y;
    for (let x = 0; x < W * SCALE; x++) {
      const o = (oy * ow + x) * 4, s = (Math.floor(y / SCALE) * W + Math.floor(x / SCALE)) * 4;
      if (out[o] !== src[s] || out[o + 1] !== src[s + 1] || out[o + 2] !== src[s + 2]) bad++;
    }
  }
  return bad;
}

// Plain 2D canvas: smoothing off, integer scale.
const c2 = document.createElement('canvas');
c2.width = W * SCALE; c2.height = H * SCALE;
document.body.appendChild(c2);
const ctx = c2.getContext('2d');
ctx.imageSmoothingEnabled = SMOOTH;
ctx.drawImage(img, 0, 0, W * SCALE, H * SCALE);
const canvasBad = countMismatch(ctx.getImageData(0, 0, c2.width, c2.height).data, c2.width, false);

// three.js: orthographic camera in pixel units, NearestFilter, no mipmaps, sRGB in and out.
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W * SCALE, H * SCALE, false);
document.body.appendChild(renderer.domElement);
const tex = new THREE.Texture(img);
tex.colorSpace = THREE.SRGBColorSpace;
tex.magFilter = SMOOTH ? THREE.LinearFilter : THREE.NearestFilter;
tex.minFilter = SMOOTH ? THREE.LinearFilter : THREE.NearestFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(0, W, H, 0, -1, 1);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex }));
quad.position.set(W / 2, H / 2, 0);
scene.add(quad);
renderer.render(scene, cam);
const gl = renderer.getContext();
const px = new Uint8Array(W * SCALE * H * SCALE * 4);
gl.readPixels(0, 0, W * SCALE, H * SCALE, gl.RGBA, gl.UNSIGNED_BYTE, px);
const threeBad = countMismatch(px, W * SCALE, true);

window.__RESULT__ = { size: [W, H], scale: SCALE, smooth: SMOOTH, canvas2d_mismatch_px: canvasBad, threejs_mismatch_px: threeBad, three_revision: THREE.REVISION, pass: canvasBad === 0 && threeBad === 0 };
document.title = JSON.stringify(window.__RESULT__);
</script>
</body>
</html>
```

## Plain web canvas: run
Covered by the same page: `ctx.imageSmoothingEnabled = false`, draw at an integer scale, CSS `image-rendering: pixelated` on the canvas, size the backing store in device pixels (`canvas.width = W * scale * devicePixelRatio` when DPR is not 1, not run).

## Godot 4

### Camera check: run
run: Godot 4.3-stable (official Linux x86_64 build), `--headless --script`. Camera3D orthographic, `keep_aspect = KEEP_HEIGHT`, `size = logical_height / ppm` (11.25 for 360 px at 32), rotation (-30, 45, 0), inside a 640x360 SubViewport. Printed +X = (22.62744, 11.31372) px, axis error 0, 32.0000 ortho px/m, and the same map counts as the Python check (23040, 210, 166964). Planted failure: elevation 35.264 gives axis error 3.500244, exit 1. Note: headless ignores `root.size`; render or measure inside a SubViewport of the logical size.
```
godot --headless --script <dir>/godot/iso_camera_check.gd -- <absolute maps dir> [elevation]
```

<!-- embedded-file: godot/iso_camera_check.gd sha256=eaa2bff2451136ed16d4ce0816da1bc6d93caf50675b03cfe1442c0316b03e68 -->
```gdscript
# Godot 4 headless check: 2:1 orthographic camera and map-contract decoding.
# godot --headless --script iso_camera_check.gd -- <maps_dir> [elevation_deg]
extends SceneTree

const LOGICAL := Vector2i(640, 360)
const PPM := 32.0

var _done := false
var _cam: Camera3D
var _maps_dir := "."
var _elev := 30.0

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	_maps_dir = args[0] if args.size() > 0 else "."
	_elev = float(args[1]) if args.size() > 1 else 30.0
	var vp := SubViewport.new()
	vp.size = LOGICAL
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(vp)
	var cam := Camera3D.new()
	cam.projection = Camera3D.PROJECTION_ORTHOGONAL
	cam.keep_aspect = Camera3D.KEEP_HEIGHT
	cam.size = LOGICAL.y / PPM
	cam.near = 0.1
	cam.far = 300.0
	cam.rotation_degrees = Vector3(-_elev, 45.0, 0.0)
	cam.position = cam.transform.basis.z * 60.0
	vp.add_child(cam)
	cam.make_current()
	_cam = cam

func _process(_delta: float) -> bool:
	if _done:
		return true
	_done = true
	var cam := _cam
	var maps_dir := _maps_dir
	var p0 := cam.unproject_position(Vector3.ZERO)
	var px := cam.unproject_position(Vector3(1, 0, 0)) - p0
	var pz := cam.unproject_position(Vector3(0, 0, 1)) - p0
	var err: float = max(abs(abs(px.x) - 2.0 * abs(px.y)), abs(abs(pz.x) - 2.0 * abs(pz.y)))
	print("CAMERA x_axis_px=%s z_axis_px=%s axis_error_px=%.6f" % [px, pz, err])
	var ppm_measured: float = abs(px.x) * sqrt(2.0)
	var ppm_err: float = abs(ppm_measured - PPM)
	print("CAMERA ortho_px_per_m=%.4f" % ppm_measured)
	var ok := err < 0.001 and ppm_err < 0.001
	var dep := Image.load_from_file(maps_dir.path_join("05_depth16.png"))
	var nav := Image.load_from_file(maps_dir.path_join("05_walk_nav.png"))
	if dep == null or nav == null:
		print("ERROR: cannot load maps from ", maps_dir)
		quit(2)
		return true
	var occluders := 0
	var dmax := 0
	var walk := 0
	for y in dep.get_height():
		for x in dep.get_width():
			var c := dep.get_pixel(x, y)
			if c.a8 == 255:
				occluders += 1
				dmax = max(dmax, c.r8 * 256 + c.b8)
			var n := nav.get_pixel(x, y)
			if n.r8 >= 128:
				walk += 1
	print("MAPS occluder_px=%d depth_max_px=%d walkable_px=%d" % [occluders, dmax, walk])
	if not ok:
		print("FAIL: camera is not an exact 2:1 projection")
	quit(0 if ok else 1)
	return true
```

### Importing the master: run
run: Godot 4.3-stable headless, a project with the settings below, `--import`, then `import_check.gd`: the imported texture equals the PNG (0 differing px), no mipmaps, default canvas filter Nearest. Planted failure: `compress/mode=1` (lossy) with mipmaps gives 226010 differing px, exit 1. For a 3D greybox capture use the camera above with a SubViewport and `Viewport.get_texture().get_image()`; for 2D runtime use Sprite2D/TextureRect with these settings.

<!-- embedded-file: godot/master.png.import sha256=39eb60fc470c88ce2ab1b803b4fd2dbdfe5ebca547bc98d017bb3e9c64385287 -->
```ini
[remap]

importer="texture"
type="CompressedTexture2D"

[params]

compress/mode=0
mipmaps/generate=false
process/fix_alpha_border=false
process/premult_alpha=false
process/size_limit=0
detect_3d/compress_to=0
```

<!-- embedded-file: godot/project_settings.godot sha256=eed6ee9acfff14f4f66da6a9c1dd49a2ceeb3bdb67b51983dafda2590212bd74 -->
```ini
[display]
window/size/viewport_width=640
window/size/viewport_height=360
window/stretch/mode="viewport"
window/stretch/scale_mode="integer"

[rendering]
textures/canvas_textures/default_texture_filter=0
2d/snap/snap_2d_transforms_to_pixel=true
2d/snap/snap_2d_vertices_to_pixel=true
```

<!-- embedded-file: godot/import_check.gd sha256=8868b0c9a75d37aec8746cd2f70514c592aa4483554a07fa4ad25c5636717924 -->
```gdscript
# Godot 4 headless check: the imported master texture equals the source PNG pixel for pixel, no mipmaps, nearest canvas filter.
# godot --headless --path <project> --import ; godot --headless --path <project> --script res://import_check.gd
extends SceneTree

func _initialize() -> void:
	var tex: Texture2D = load("res://master.png")
	var src := Image.load_from_file(ProjectSettings.globalize_path("res://master.png"))
	if tex == null or src == null:
		print("ERROR: load failed")
		quit(2)
		return
	var img := tex.get_image()
	img.convert(Image.FORMAT_RGB8)
	src.convert(Image.FORMAT_RGB8)
	var diff := 0
	for y in src.get_height():
		for x in src.get_width():
			if img.get_pixel(x, y) != src.get_pixel(x, y):
				diff += 1
	var filt: int = ProjectSettings.get_setting("rendering/textures/canvas_textures/default_texture_filter")
	print("IMPORT size=%s mipmaps=%s format=%d differing_px=%d default_canvas_filter=%d" % [img.get_size(), tex.get_image().has_mipmaps(), tex.get_image().get_format(), diff, filt])
	quit(0 if diff == 0 and not tex.get_image().has_mipmaps() and filt == 0 else 1)
```

## Unity: not run
- Camera (greybox capture or 3D runtime): orthographic, `orthographicSize = logical_height / 2 / ppm` (5.625), rotation (30, 45, 0), render to a RenderTexture of the logical size with Point filtering and no MSAA; map passes with Unlit materials and colour space handled so bytes stay exact (Linear project: write maps to a non-sRGB RenderTexture).
- 2D runtime: URP 2D Pixel Perfect Camera, Assets PPU 32, reference resolution = logical size, Upscale Render Texture or Pixel Snapping on, Crop Frame as needed.
- Textures: Filter Point, Compression None, Generate Mip Maps off, Non-Power of 2 None, sRGB on for colour and off for maps, Read/Write on for maps decoded in C#.

<!-- embedded-file: unity/IsoPixelCamera.cs sha256=b458b8c23acb4b65a02841bf71d0e8392412d97aa1b7f10594de1b49437f9a81 -->
```csharp
// 2:1 isometric orthographic camera for greybox capture (azimuth 45, elevation 30, ppm ortho px per metre).
// Not run: written from the scene contract; verify the printed axis numbers against scene_maps.py camera.
using UnityEngine;

[RequireComponent(typeof(Camera))]
public class IsoPixelCamera : MonoBehaviour
{
    public int logicalWidth = 640;
    public int logicalHeight = 360;
    public float orthoPxPerMetre = 32f;
    public float distance = 60f;

    void OnValidate() { Apply(); }
    void Start() { Apply(); }

    public void Apply()
    {
        var cam = GetComponent<Camera>();
        cam.orthographic = true;
        cam.orthographicSize = logicalHeight / 2f / orthoPxPerMetre;
        cam.aspect = (float)logicalWidth / logicalHeight;
        // Unity is Y-up, left-handed: looking down 30 deg toward the origin from the (-x, +y, -z) side.
        transform.rotation = Quaternion.Euler(30f, 45f, 0f);
        transform.position = -transform.forward * distance;
    }

    [ContextMenu("Log 2:1 check")]
    void LogCheck()
    {
        var cam = GetComponent<Camera>();
        Vector3 o = cam.WorldToScreenPoint(Vector3.zero);
        Vector3 x = cam.WorldToScreenPoint(Vector3.right) - o;
        Vector3 z = cam.WorldToScreenPoint(Vector3.forward) - o;
        float err = Mathf.Max(Mathf.Abs(Mathf.Abs(x.x) - 2f * Mathf.Abs(x.y)), Mathf.Abs(Mathf.Abs(z.x) - 2f * Mathf.Abs(z.y)));
        Debug.Log($"x axis {x} z axis {z} axis error {err:F6} px (needs a {logicalWidth}x{logicalHeight} target)");
    }
}
```

<!-- embedded-file: unity/Editor/PixelArtImporter.cs sha256=21cfa5076b278b7cd41a8a446ab2f9a503eaddc758e43781eb5889ed366faa68 -->
```csharp
// Import rules for pixel-scene masters and maps placed under a folder named PixelScenes.
// Not run: written from the scene contract.
using UnityEditor;

public class PixelArtImporter : AssetPostprocessor
{
    void OnPreprocessTexture()
    {
        if (!assetPath.Contains("/PixelScenes/")) return;
        var ti = (TextureImporter)assetImporter;
        ti.filterMode = UnityEngine.FilterMode.Point;
        ti.textureCompression = TextureImporterCompression.Uncompressed;
        ti.mipmapEnabled = false;
        ti.npotScale = TextureImporterNPOTScale.None;
        ti.wrapMode = UnityEngine.TextureWrapMode.Clamp;
        ti.isReadable = true;
        bool isMap = assetPath.Contains("_mask") || assetPath.Contains("_walk") || assetPath.Contains("_depth") || assetPath.Contains("_water");
        ti.sRGBTexture = !isMap;
        ti.alphaIsTransparency = !isMap;
        if (!isMap)
        {
            ti.textureType = TextureImporterType.Sprite;
            ti.spritePixelsPerUnit = 32;
        }
    }
}
```

## Unreal Engine 5: not run
- Greybox camera: CineCamera or SceneCapture2D with Projection Mode Orthographic, Ortho Width = logical_width / ppm x 100 cm (2000 for 640 px at 32), rotation Pitch -30, Yaw 45 (or -135 / 135 to face another corner; the 2:1 ratio holds for any 45 deg multiple), Roll 0; capture to a render target of the logical size with anti-aliasing off (`r.AntiAliasingMethod 0`), no motion blur, no auto exposure, Tonemapper off for map passes (`ShowFlag.Tonemapper 0`) and unlit flat-emissive materials (Material Domain Surface, Shading Model Unlit) per map.
- Material for map passes: one Unlit material with a Vector Parameter "MapColor" connected to Emissive Color; set the per-mesh value from the encodings in `scene-contract.md` (sRGB off on the render target so bytes stay exact).
- Importing the master: Texture Group "2D Pixels (unfiltered)", Filter Nearest, Mip Gen Settings NoMipmaps, Compression Settings UserInterface2D (RGBA), sRGB on for colour and off for maps, Never Stream. Paper2D: sprite Pixels Per Unreal Unit chosen so 1 logical px maps to 1/ppm m (e.g. 0.32 px per cm at 32 ppm), with the project's Paper2D pixel snapping on. Orthographic gameplay camera with Ortho Width = viewport logical width x 100 / ppm.

## Blender: not run
See the checklist in `greybox-authoring.md` (camera rotation X 60, Z 45, Orthographic Scale = logical width / ppm, Standard view transform, flat emission map passes, no anti-aliasing on map passes).

## Other engines
Map these neutral parameters onto any engine (Defold, Bevy, Cocos, MonoGame, Phaser, LOVE, PixiJS, custom):

| Neutral parameter | What to set |
| :--- | :--- |
| Projection | orthographic |
| Camera direction | from (cos30 sin45, sin30, cos30 cos45) toward the target; pitch 30 down, yaw 45 |
| Frustum | width = logical_width / ppm, height = logical_height / ppm (metres); half extents for left/right/top/bottom APIs |
| Gate | project world +X and +Z: abs(dx) = 2 x abs(dy) within 0.001 px |
| Texture sampling | nearest, no mipmaps, clamp, lossless upload |
| Colour | sRGB for master and sprites; raw bytes for maps |
| Presentation | integer scale of the logical canvas, pixel-snapped camera |
| Depth | D = R x 256 + B; G = 0 solid, 128 x-ray canopy, 255 ankle foliage; A = 255 occluder |
| Walk | R >= 128 walkable (SDF = (R - 128) / 2 px), G / 4 = elevation px, B = surface id |
| Water | R > 0 |
