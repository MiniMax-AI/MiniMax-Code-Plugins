<!-- Adapted from Pixel Barista (MIT), github.com/cayden970207/nb3-pixel-character-craft at 519beae, engine-import-guide.md (upstream references folder). Licence notice: NOTICE.md in this skill's folder. -->
# Engine adapters: sprite sheets

Input for every engine: `<char>_<cycle>.png` (lossless RGBA, cells in rows by direction) and `<char>_<cycle>.atlas.json` from `scripts/sheet_atlas.py`. Unpack the code below with `python3 scripts/embedded_files.py extract references/engine-adapters.md --out <project>/pixel_atlas` (it checks each file's sha256 first). Engine setting names move between versions: confirm them in the installed version and label unconfirmed ones `unverified`.

## Neutral settings (every engine)

| Setting | Value | Why |
|---|---|---|
| Filtering | nearest / point, both min and mag | bilinear blurs 1 px outlines |
| Mipmaps | off | mip levels average neighbouring cells and bleed across frames |
| Compression | none (lossless RGBA8) | block compression bands flat pixel colours |
| Colour space | sRGB texture, unlit or flat material | lighting the sprite again shifts the palette |
| Pixels per unit | `meta.pixelArt.pixelsPerUnit` (default 32, set with `--ppu`); match the scene tiles | one source pixel = one screen pixel at 1x |
| Pivot | `frames[*].pivot` = (0.5, footY / cell); `pivotPx` in pixels | the node origin sits between the feet for Y-sorting |
| Frame time | `frames[*].duration` ms; loop unless `pixelArt.loop` is false | |
| Animations | `meta.frameTags` (Aseprite style, from/to frame index) or `animations` (name lists) | one tag per direction row, named `<cycle>_<DIR>` |
| Camera | integer zoom, position snapped to whole screen pixels | half-pixel offsets shimmer |
| Sorting | by the pivot's world y (2D), or by depth with the quad facing the camera | |

## Godot 4

Run: Godot 4.5.1-stable (official Linux x86_64 build, zip sha256 `02ec53d1cc7dbb9cc6355393c61b9ab43d1244751a124f10248a4802830788cd`), `--headless --script res://check_atlas.gd -- hero_walk.atlas.json` on an 8-direction `studio_64` walk sheet built from the mannequin cards: `ATLAS_OK animations=8 offset=(0.0, -26.0)`, exit 0. A frame moved outside the texture and a planted GDScript parse error each exit 1. Headless Godot does not draw, so pixel output was checked in the web ports below, not in Godot.

Project Settings > Rendering > Textures > Canvas Textures > Default Texture Filter = Nearest (or `texture_filter` on the node). Import the PNG with Compress Mode = Lossless and Mipmaps off. Use `AnimatedSprite2D` with `sprite_frames = PixelAtlas.load_sprite_frames(path)`, `centered = true`, `offset = PixelAtlas.foot_offset(path)`, and Y Sort Enabled on the parent. Without code: Hframes = cols and Vframes = rows on a `Sprite2D`, Offset y = -(footY - cell / 2).

<!-- embedded-file: godot/pixel_atlas.gd sha256=5c4be0659f9da9c134590cf33dd3739f1dc3cedb334462266bfe50561053dc72 -->
```gdscript
class_name PixelAtlas
extends RefCounted
## Builds SpriteFrames from a pawstack sheet atlas (TexturePacker JSON Hash + frameTags + pixelArt).
## Use with AnimatedSprite2D: sprite.sprite_frames = PixelAtlas.load_sprite_frames(path)
## sprite.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST; sprite.offset = PixelAtlas.foot_offset(path)


static func read_atlas(atlas_path: String) -> Dictionary:
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(atlas_path))
	if typeof(parsed) != TYPE_DICTIONARY or not parsed.has("frames") or not parsed.has("meta"):
		push_error("PixelAtlas: %s is not a JSON Hash atlas" % atlas_path)
		return {}
	return parsed


static func load_sprite_frames(atlas_path: String, texture: Texture2D = null) -> SpriteFrames:
	var atlas := read_atlas(atlas_path)
	if atlas.is_empty():
		return null
	if texture == null:
		var image := Image.load_from_file(atlas_path.get_base_dir().path_join(atlas["meta"]["image"]))
		if image == null:
			push_error("PixelAtlas: cannot load %s" % atlas["meta"]["image"])
			return null
		texture = ImageTexture.create_from_image(image)
	var size: Vector2 = texture.get_size()
	var loop: bool = atlas["meta"].get("pixelArt", {}).get("loop", true)
	var frames := SpriteFrames.new()
	frames.remove_animation("default")
	for tag in atlas["meta"]["frameTags"]:
		var anim: String = tag["name"]
		var names: Array = atlas["animations"][anim]
		frames.add_animation(anim)
		frames.set_animation_loop(anim, loop)
		frames.set_animation_speed(anim, 1000.0 / float(atlas["frames"][names[0]]["duration"]))
		for frame_name in names:
			var r: Dictionary = atlas["frames"][frame_name]["frame"]
			var region := Rect2(r["x"], r["y"], r["w"], r["h"])
			if region.end.x > size.x or region.end.y > size.y:
				push_error("PixelAtlas: %s lies outside the %s texture" % [frame_name, size])
				return null
			var tex := AtlasTexture.new()
			tex.atlas = texture
			tex.region = region
			frames.add_frame(anim, tex)
	return frames


static func foot_offset(atlas_path: String) -> Vector2:
	## Offset for a centered AnimatedSprite2D so the node origin sits on the foot pivot.
	var atlas := read_atlas(atlas_path)
	var art: Dictionary = atlas["meta"]["pixelArt"]
	return Vector2(art["cell"][0] / 2.0 - art["pivotPx"][0], art["cell"][1] / 2.0 - art["pivotPx"][1])
```

<!-- embedded-file: godot/check_atlas.gd sha256=4427dde3f7f0d57d19e2e5e8c938bb082fb7f5410c2b266eb2d11965a8ac9312 -->
```gdscript
extends SceneTree
## godot --headless --path <project> --script res://check_atlas.gd -- <atlas.json>
## Prints ATLAS_OK and exits 0 when every tag becomes an animation with the right regions and speed.


func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 1:
		printerr("usage: -- <atlas.json>")
		quit(2)
		return
	var path: String = args[0]
	var atlas := PixelAtlas.read_atlas(path)
	var frames := PixelAtlas.load_sprite_frames(path)
	if atlas.is_empty() or frames == null:
		quit(1)
		return
	var bad := 0
	for tag in atlas["meta"]["frameTags"]:
		var anim: String = tag["name"]
		var names: Array = atlas["animations"][anim]
		if not frames.has_animation(anim) or frames.get_frame_count(anim) != names.size():
			printerr("missing or short animation ", anim)
			bad += 1
			continue
		for i in names.size():
			var r: Dictionary = atlas["frames"][names[i]]["frame"]
			var got: Rect2 = frames.get_frame_texture(anim, i).region
			if got != Rect2(r["x"], r["y"], r["w"], r["h"]):
				printerr(anim, " frame ", i, " region ", got)
				bad += 1
		var want := 1000.0 / float(atlas["frames"][names[0]]["duration"])
		if absf(frames.get_animation_speed(anim) - want) > 0.001:
			printerr(anim, " speed ", frames.get_animation_speed(anim))
			bad += 1
	if bad:
		quit(1)
		return
	print("ATLAS_OK animations=", frames.get_animation_names().size(), " offset=", PixelAtlas.foot_offset(path))
	quit(0)
```

## three.js / WebGL

Run: three.js r180 in headless Chromium 143 (SwiftShader WebGL) through Playwright: one frame of the same sheet drawn at 4x with an orthographic camera matched the source cell on all 942 opaque pixels (0 mismatches). With `LinearFilter` planted instead, 397 pixels differed and the check failed.

<!-- embedded-file: web/pixel_atlas_three.js sha256=a99e0948e3c3ec66868a304c3055cd55818cff1543ddeb4720664db226d81931 -->
```js
// three.js sprite for a pawstack sheet atlas: nearest filtering, no mipmaps, sRGB, foot pivot at the origin.
import * as THREE from 'three';

export async function loadAtlasTexture(atlasUrl) {
  const atlas = await (await fetch(atlasUrl)).json();
  const url = new URL(atlas.meta.image, new URL(atlasUrl, location.href)).href;
  const texture = await new THREE.TextureLoader().loadAsync(url);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return { atlas, texture };
}

// A quad sized cell / pixelsPerUnit with the foot pivot at its local origin.
export function makePixelSprite({ atlas, texture }, pixelsPerUnit = atlas.meta.pixelArt.pixelsPerUnit) {
  const [cw, ch] = atlas.meta.pixelArt.cell;
  const [px, py] = atlas.meta.pixelArt.pivotPx;
  const geometry = new THREE.PlaneGeometry(cw / pixelsPerUnit, ch / pixelsPerUnit);
  geometry.translate((cw / 2 - px) / pixelsPerUnit, (py - ch / 2) / pixelsPerUnit, 0);
  const map = texture.clone();
  map.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.5 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.setFrame = (name) => {
    const r = atlas.frames[name].frame;
    const { w, h } = atlas.meta.size;
    map.repeat.set(r.w / w, r.h / h);
    map.offset.set(r.x / w, 1 - (r.y + r.h) / h);
  };
  return mesh;
}
```

Keep `renderer.setPixelRatio` an integer and snap camera and sprite positions to whole pixels (`Math.round(x * ppu) / ppu`). For many sprites, share one texture and move the frame into a per-instance UV offset attribute.

## Plain web canvas

Run: same page, canvas 2D at 4x: 0 mismatches on 942 opaque pixels. With smoothing on and a half-pixel source offset planted, 334 differed and the check failed.

<!-- embedded-file: web/pixel_atlas_canvas.js sha256=d9759cbb97a5363c2e11ca2c8ee987098429dd8c5d6473c891be0f9fbd1f269a -->
```js
// Plain canvas 2D player for a pawstack sheet atlas (TexturePacker JSON Hash + frameTags + pixelArt).
export async function loadAtlas(atlasUrl) {
  const atlas = await (await fetch(atlasUrl)).json();
  const image = new Image();
  image.src = new URL(atlas.meta.image, new URL(atlasUrl, location.href)).href;
  await image.decode();
  return { atlas, image };
}

// Name of the frame to show for animation `tag` at time `ms` (loops unless meta.pixelArt.loop is false).
export function frameAt(atlas, tag, ms) {
  const names = atlas.animations[tag];
  const per = atlas.frames[names[0]].duration;
  let i = Math.floor(ms / per);
  i = atlas.meta.pixelArt.loop === false ? Math.min(i, names.length - 1) : i % names.length;
  return names[i];
}

// Draw a frame with its foot pivot at (x, y), integer scale, no smoothing.
export function drawFrame(ctx, sheet, name, x, y, scale = 1) {
  const f = sheet.atlas.frames[name];
  const r = f.frame;
  ctx.imageSmoothingEnabled = false;
  const dx = Math.round(x - f.pivot.x * r.w * scale);
  const dy = Math.round(y - f.pivot.y * r.h * scale);
  ctx.drawImage(sheet.image, r.x, r.y, r.w, r.h, dx, dy, r.w * scale, r.h * scale);
}
```

Set CSS `image-rendering: pixelated` on a canvas that CSS scales. Phaser 3: `this.load.atlas(key, png, atlasJson)` reads the JSON Hash directly; set `pixelArt: true` in the game config and `sprite.setOrigin(pivot.x, pivot.y)` (not run). PixiJS: `Assets.load(atlasJson)` reads `frames` and `animations`; set the texture source's scale mode to nearest (not run).

## Unity (2D, URP or built-in)

Not run. Texture import: Texture Type = Sprite (2D and UI), Sprite Mode = Multiple, Pixels Per Unit = `pixelsPerUnit`, Filter Mode = Point (no filter), Compression = None, Generate Mip Maps off. Sprite Editor > Slice > Grid By Cell Size = cell, Pivot = Custom (0.5, 1 - footY / cell) (Unity's y runs upward). Add a Pixel Perfect Camera (URP 2D) with the same PPU. Editor script that applies the atlas (not run; needs a JSON parser such as Newtonsoft Json.NET, `com.unity.nuget.newtonsoft-json`):

```csharp
// Assets/Editor/PixelAtlasImporter.cs (not run): slices <sheet>.png using <sheet>.atlas.json
using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEditor;
using UnityEngine;

public static class PixelAtlasImporter {
  [MenuItem("Assets/Pixel Atlas/Slice From Atlas JSON")]
  static void Slice() {
    var png = AssetDatabase.GetAssetPath(Selection.activeObject);
    var atlas = JObject.Parse(System.IO.File.ReadAllText(png.Replace(".png", ".atlas.json")));
    var ti = (TextureImporter)AssetImporter.GetAtPath(png);
    ti.textureType = TextureImporterType.Sprite;
    ti.spriteImportMode = SpriteImportMode.Multiple;
    ti.filterMode = FilterMode.Point;
    ti.textureCompression = TextureImporterCompression.Uncompressed;
    ti.mipmapEnabled = false;
    ti.spritePixelsPerUnit = (float)atlas["meta"]["pixelArt"]["pixelsPerUnit"];
    int texH = (int)atlas["meta"]["size"]["h"];
    var sheet = new List<SpriteMetaData>();
    foreach (var kv in (JObject)atlas["frames"]) {
      var r = kv.Value["frame"]; var p = kv.Value["pivot"];
      int x = (int)r["x"], y = (int)r["y"], w = (int)r["w"], h = (int)r["h"];
      sheet.Add(new SpriteMetaData {
        name = kv.Key, rect = new Rect(x, texH - y - h, w, h),
        alignment = (int)SpriteAlignment.Custom, pivot = new Vector2((float)p["x"], 1f - (float)p["y"]) });
    }
    ti.spritesheet = sheet.ToArray();  // newer versions: ISpriteEditorDataProvider
    ti.SaveAndReimport();
  }
}
```

Build one `AnimationClip` per `frameTags` entry with `duration` as the keyframe spacing.

## Unreal Engine 5 (Paper2D)

Not run. Texture: Compression Settings = UserInterface2D (RGBA), Filter = Nearest, Mip Gen Settings = NoMipmaps, Texture Group = 2D Pixels (unfiltered), sRGB on (right-click the texture > Sprite Actions > Apply Paper2D Texture Settings sets most of these). Slice: right-click > Sprite Actions > Extract Sprites, Sprite Extract Mode = Grid, cell width and height = cell; set each sprite's Pivot Mode = Custom at (cell / 2, footY) in pixels. Paper2D's sprite-sheet importer reads TexturePacker JSON; whether it accepts this file's `frames` hash as written is `unverified`. Flipbooks: one per `frameTags` entry at 1000 / duration frames per second. Set Paper2D's pixels-per-unit to match `pixelsPerUnit`.

## Other engines

Map the neutral table: load the PNG without filtering, mipmaps or compression; cut cells from `frames[*].frame` (top-left origin, y down: use `H - y - h` in y-up engines); put the origin at `pivotPx`; play each `frameTags` range at `duration` ms per frame; scale world units by `pixelsPerUnit`; snap to whole pixels. Importers that read Aseprite JSON (`frames` + `meta.frameTags`) take the file as it is.
