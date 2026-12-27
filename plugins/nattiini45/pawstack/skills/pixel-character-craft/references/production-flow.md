# Pixel game production flow

The order the three pixel skills fit together in, mapped from the Pixel Barista index (github.com/cayden970207/pixel-barista, read at 199f52b on 2026-12-18). Each step keeps the same 1 px outline weight and pixel scale so characters stand in scenes without resizing.

| Step | Skill | Input | Output | Gate before the next step |
|---|---|---|---|---|
| 1. Characters | `pixel-character-craft` | design + CC0 mannequin cards | PNG sheets + JSON atlas per cycle | `extract_strip.py`, `assemble_sheet.py` exit 0; owner approves the pilot |
| 2. World | `pixel-scene-craft` | 3D greybox maps or a 2D layout | 2:1 isometric master PNG (+ walk/depth maps from the greybox) | its seam, drift and alignment audits exit 0; a character sprite composited at 1:1 for scale |
| 3. Playable layers | `pixel-water-and-25d-layers` | scene master | base, water, walk SDF and depth PNGs; water and occlusion shaders | its walk/depth QA exits 0; animated water frames opened |
| 4. Engine | each skill's `references/engine-adapters.md` | the PNGs and JSON above | engine scene | nearest filtering, no mipmaps, no compression, integer scale |

Generation in steps 1 and 2 is paid or metered: `paid-spend` (ops-and-platform pack) and `../pixel-character-craft/references/image-generators.md`.

## Community picks (linked, not bundled)

Tools and asset sources the index recommends. Nothing from them is copied into pawstack; each keeps its own licence, so read it before use. Licence labels are what GitHub or the site reported on 2026-12-18.

| Resource | What it is | Licence as reported |
|---|---|---|
| Godot Engine, github.com/godotengine/godot | open-source 2D/3D engine | MIT |
| Aseprite, github.com/aseprite/aseprite | sprite and animation editor | no open-source licence (EULA; paid binaries) |
| LibreSprite, github.com/LibreSprite/LibreSprite | open fork of an older Aseprite | GPL-2.0 |
| Tiled, github.com/mapeditor/tiled | tilemap editor with isometric maps | mixed (GitHub: NOASSERTION) |
| LDtk, github.com/deepnight/ldtk | 2D level editor | MIT |
| Lospec palette list, lospec.com/palette-list | pixel-art palettes | per palette |
| Kenney assets, kenney.nl/assets | 2D, isometric and UI game assets | CC0 (per the site) |
| OpenGameArt, opengameart.org | sprites, tiles, music, sound | per asset |
| Agent Skills CLI, github.com/vercel-labs/skills | `npx skills add` installer for agent skills | MIT |

The upstream skills can also be installed directly with that CLI; in pawstack use the three skills above instead, which add the generator contracts, gates and engine adapters.
