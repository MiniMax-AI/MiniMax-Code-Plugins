# CAD Drawing (3D to 1:1 printable drawings)

Turn a 3D engineering file into a **1:1 printable A4 drawing**: top / front / left orthographic
views, overall dimensions, hole positions and pitches, and a per-hole verdict on whether it is
visible in those three views.

Supported inputs: **STL**, **STEP** (.step/.stp), **IGES** and **3MF** (.3mf) — including
Bambu Studio, PrusaSlicer and Cura project packages. The plugin ships two MCP tools and one Skill.
Everything runs locally; the geometry never leaves the machine.

## The problem it solves

A mechanical part arrives as an STL or STEP export. Before cutting a prototype or measuring a
sample, someone needs to know the overall size, where the screw holes are, what their pitch is,
and — the part people usually forget — **which holes cannot be seen in the usual three views**.
A blind hole opening on the bottom face is invisible in a top view, and missing it means drilling
the wrong place.

This plugin answers all of that in one pass and writes the answer to a printable PDF plus a
machine-readable hole table.

## Try it

```text
把这个 STL 转成 1:1 打印图，标出螺丝孔距
```

```text
Convert this STEP file into an A4 1:1 drawing and list every hole that is not visible in the top, front and left views
```

## Expected result

Three files next to the input file:

| File | Content |
| --- | --- |
| `<name>_打印图.pdf` | Overview page, then one **1:1** page per view (top / front / left, plus bottom / rear / right when a hole needs them), then a hole table with the visibility verdict. Views larger than A4 are tiled at 1:1 with alignment marks and a scaled overview page. |
| `<name>_孔位明细.csv` | One row per hole: id, type, diameter, depth, X/Y/Z, owning view, visibility verdict. UTF-8 with BOM, opens directly in Excel. |
| `<name>_特征.json` | Full geometry and feature report: bounding box, orientation transform, every hole, bosses, hole-pitch groups. |

On a 200 × 60 × 21 mm board the result is a 6-page PDF: 34 holes detected, 20 visible in the
top view, 14 opening on the bottom face and therefore moved to an extra bottom-view page with an
explicit "look from the bottom" verdict.

## Tools

### `convert_to_drawing`

Writes the three output files.

| Parameter | Type | Required | Meaning |
| --- | --- | --- | --- |
| `file_path` | string | yes | Path to a `.stl` / `.3mf` / `.step` / `.stp` / `.iges` / `.igs` file |
| `output_dir` | string | no | Output directory; defaults to the input file's directory |
| `name` | string | no | Part name used for file names; defaults to the input file name |
| `orient` | `auto` \| `none` | no | `auto` (default) puts the thinnest axis on Z and the longest on X, and moves the bounding-box minimum corner to the origin, so drawing coordinates can be measured with calipers |

### `inspect_holes`

Geometry analysis only, writes nothing: the hole list with diameters, depths, axis coordinates,
through/blind classification, owning view, visibility verdict, and the hole-pitch groups.

## How the judgement is made

| Verdict | Meaning |
| --- | --- |
| Visible | The hole mouth faces that view and nothing blocks it |
| Needs bottom / rear / right view | The hole mouth faces a direction the three views do not cover. The plugin adds that view page and lists the hole separately |
| Blocked, needs a section | The hole mouth is covered by the part's own structure |
| Internal cavity, needs a section | The hole mouth is completely enclosed by material; no orthographic view can show it |
| Slanted hole, needs a local view | The hole axis is not parallel to any of the three view directions |

Hole pitch is grouped by owning view, axis direction, height layer and diameter, so holes of
different sizes are never measured as one pattern.

## Requirements

- **Node.js 18 or newer** (the MCP server and the geometry engine run on Node).
- **Network**: none. The plugin never contacts a remote service.
- **Accounts / paid services**: none.
- **Platforms**: Windows, macOS and Linux. The drawing engine is pure JavaScript; PDF output uses
  the bundled `pdfkit` dependency. STEP/IGES import uses the bundled `occt-import-js`
  (OpenCascade compiled to WebAssembly), so no native CAD installation is needed.
- **One-time setup**: install the engine dependencies once per checkout:

  ```bash
  cd scripts/cad2pdf
  npm install
  ```

  Alternatively point the environment variable `CAD2PDF_TOOL_DIR` at an existing engine
  installation and the plugin will use it instead of the bundled copy.

- **Font**: the drawing page uses a Chinese-capable system font (`simhei.ttf`, `msyh.ttc` or
  `simsun.ttc` on Windows). Without one, Chinese labels fall back to boxes. Any CJK font works;
  the list is configurable in `scripts/cad2pdf/src/pdfout.js`.

## Data and network

- **Input**: the geometry file you pass in, read from disk.
- **Output**: the three files listed above, written to the output directory.
- **Network access**: none. The plugin makes no HTTP request and uploads nothing.
- **Telemetry**: none.
- **Credentials**: none are read, stored, or required.

## What the drawings are and are not

The drawing reports the geometry as measured from the file: overall dimensions, hole diameters,
hole depths, hole positions, hole pitches, and the visibility verdict. It does **not** infer
thread types, drill-point depth, material, tolerances, or surface finish — a threaded hole is
reported as a hole of its measured diameter.

STL is a triangle mesh, so visible edges are reconstructed from facet creases and silhouettes. On
a faceted or noisy mesh the edge reconstruction can be imperfect; check the PDF visually before
using it as a machining reference.

## Compatibility note

This package ships three manifests on purpose:

- `plugin.json` + `mcp.json` — the portable Agent Plugins 1.0 layout, read by MiniMax Code 0.3.x
  and by other compatible runtimes.
- `.claude-plugin/plugin.json` — the MiniMax Code 0.4.0+ layout.
- `.minimax-plugin/plugin.json` — the MiniMax layout. It carries the extra fields
  (`displayName`, `icon`, `darkIcon`, `category`, `exampleQueries`).

**Installers that read only the portable `plugin.json` get the Skill and the MCP server, but not
the display name, icon, category or example queries** — those exist only in the MiniMax manifest.

`skills/SKILL.md` is a byte-identical copy of `skills/cad-drawing/SKILL.md`, so both the 0.3.x
runtime and the 0.4.0+ runtime load the same instructions.

## License

Apache-2.0. See [LICENSE](LICENSE).
