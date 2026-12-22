<!-- Adapted from blender-skills (MIT) and blender-agent-studio (MIT); check list and gate split condensed in pawstack wording. Licence notice: NOTICE.md in this skill's folder. -->
# Asset and export checks

Two checks run in plain headless Blender, never Baku and never MCP. `scripts/run_check.py` (Python 3 stdlib) validates the arguments, finds Blender (`--blender <path>`, else `BLENDER`, else `blender` on PATH; a named path that is not a file is an error) and starts exactly:

```
<blender> -b --factory-startup --python-exit-code 1 --python scripts/<check>.py -- <args> --report <file>
```

Factory startup loads no user add-ons or preferences, and the report records `online_access` (false on factory settings). Nothing in these scripts opens a network connection. Run from the skill folder with absolute paths, or any folder with the script's absolute path.

```
python3 scripts/run_check.py which
python3 scripts/run_check.py mesh --blend <asset.blend> [--objects Body Hat] [--report mesh.json]
python3 scripts/run_check.py roundtrip --blend <asset.blend> --format glb|fbx [--out <new.glb>] [--frames 1-24:4] [--tol 0.0001]
python3 scripts/run_check.py roundtrip --blend <asset.blend> --file <delivered.glb|.fbx>
```

Launcher options anywhere on the line: `--blender <path>`, `--timeout <seconds>` (default 1800; a run past it is exit 2). Blender writes a private report that the launcher then copies to `--report`; a `--report` path naming the `--blend`, `--file` or `--out` file, also through a symlinked folder or hard link, is a usage error (exit 2), checked again before publishing, and an existing `--report` file is replaced (atomically) only when it already holds a report of this schema, so a report can never overwrite an input, an export or any other file. Given twice, the last `--report` counts.

## Exit codes and report

| exit | meaning |
|---|---|
| 0 | every error-severity check passed (warnings may be listed) |
| 1 | at least one check failed or was skipped |
| 2 | no verdict: bad arguments, Blender missing, crash, timeout, exporter missing, or a report that is absent, is for the other check, or breaks the schema (it needs at least one check, unique check ids that belong to its kind, an explicit null `error`, skipped checks with null `count` and `limit`, and each check's `pass` must follow from its `count` and `limit`; `failed`, `warnings`, `pass` and `exit_code` must agree with `checks` and with Blender's exit code) |

The report is JSON with `"schema": "pawstack-blender-check/1"`: `check` (`mesh` or `roundtrip`), `ok` (false only with exit 2, then `error` says why and `log_tail` holds Blender's last lines), `pass`, `exit_code`, `failed` and `warnings` (check ids), `checks` (one entry per check: `id`, `pass`, `severity`, `count`, `limit`, `detail`, `where`, `skipped`), `stats`, `blender` (version) and `command`. `run_check.py` exits 2 when Blender's own exit code disagrees with the report. Quote `failed`, `warnings` and the exit code; never summarise a report you did not read.

## Mesh check (`mesh_check.py`)

Reads the evaluated meshes in world space with every armature in its rest pose. Bone custom shapes and the glTF importer's `glTF_not_exported` helpers are skipped. Severity: **gate** fails always, **contextual** fails only when the flag asks for it, **warning** never fails.

| id | severity | finds |
|---|---|---|
| `finite_geometry` | gate | NaN or infinite vertices or object transforms (that object is not analysed further) |
| `faces_present` | gate | a mesh with no faces |
| `normals_inside_out` | gate | closed parts with negative signed volume |
| `normals_inconsistent` | gate | edges walked the same way by both faces: one face flipped against its neighbours |
| `non_manifold_edges` | gate | edges shared by three or more faces |
| `loose_geometry` | gate | vertices or edges outside any face |
| `zero_area_faces` | gate | faces with area below 1e-10 (`where` names face and position) |
| `uv_missing`, `uv_zero_area`, `uv_non_finite` | gate | no UV map; faces collapsed in UV space; NaN or infinite UVs (left out of the other UV checks) |
| `uv_overlap` | gate over `--max-uv-overlap` (5%) | used UV area covered twice, 128x128 cells per tile over every UDIM tile; faces filled as polygons, so concave faces keep their notches, and shared edges count once; a UV face whose bounding box covers more than 65,536 sample cells (four tiles' worth) makes the check skipped (fail); 100 turns it off for mirrored, stacked or tiling UVs |
| `unweighted_verts` | gate | skinned vertices without a deform-bone weight above 1e-4 |
| `negative_scale` | gate | mirrored objects (flip normals on export) |
| `z_fighting` | gate | coplanar triangles facing the same way whose overlap has positive area within `--eps` (0.001, plus 1e-12 of the face size for rounding, so `--eps 0` still catches coincident faces), found by projecting each candidate pair along either face's normal and clipping, so face order never matters (a patch counts when its longest chord and its width, twice its area over that chord, both measured in the face plane, exceed 1e-9 of the face size), including duplicate faces and faces that share a vertex or edge; neighbours that only touch along an edge or at a corner do not count |
| `floating_parts` | gate | parts not touching anything connected to the largest part (a vertex near a face or an edge near an edge within `--contact-tol`, 0.002, or an edge piercing a face), unless a closed part they do not touch encloses them |
| `open_boundary` | contextual: `--watertight` | edges with one face |
| `weight_influences` | warning | more than `--max-influences` (4) bones on a vertex |
| `zero_length_edges`, `material_slots`, `unapplied_scale` | warning | collapsed edges; faces on empty or missing material slots; scale not 1 |
| `back_to_back_faces`, `enclosed_parts` | warning | hidden coplanar faces; parts inside one closed part, by ray parity from one of their vertices (eyes, internals); open surfaces never enclose |

Triangle checks (`zero_area_faces`, `z_fighting`, `floating_parts`, enclosure) use Blender's own triangulation of each face (`loop_triangles`), so a concave n-gon keeps its notch. `uv_overlap` compares the unrounded percentage against the limit; only `stats` and `where` round it.

`stats` holds per-object and total verts, edges, faces, tris, n-gons, islands, UV maps, UV overlap (null when `--max-uv-overlap 100` turns it off or `uv_unmeasured_faces` is above 0), materials and dimensions. Above `--max-tris` (100000) `z_fighting` and `floating_parts` are skipped and fail; raise it or pass fewer `--objects`.

## Round trip (`roundtrip_check.py`)

Samples every mesh's evaluated world-space vertices on each frame (`--frames 1,12,24` or `1-24:4`, which always includes its last frame; default scene start to end), records deform bones, actions and their frame ranges, exports with Blender's bundled glTF (`.glb`) or FBX exporter (FBX: no leaf bones, baked animation) or takes `--file`, resets to an empty factory scene at the source frame rate, imports and samples the same frames.

| id | severity | finds |
|---|---|---|
| `objects` | gate | source meshes missing by name after import |
| `positions` | gate | any vertex further than `--tol` (0.0001 m) from its source vertex on any sampled frame, a non-finite position, an imported vertex outside the source bounds, or a source vertex nothing maps to. Imported vertices map to their nearest source vertex on the first sampled frame, so seam splits and reordering are fine; coincident source vertices are told apart by their motion over all sampled frames |
| `bones` / `extra_bones` | gate / warning | source deform bones missing; bones the file adds (compared by name across the scene, counting duplicates; armature ownership is not checked) |
| `actions`, `frame_range` | gate | source actions missing; each imported action pairs with one source action, exact name first, then FBX's `Rig\|Rig\|Wave` for `Wave`; ranges apart by more than `--frame-tol` (0.5) |
| `motion` | warning | the source has actions but no mesh moves on the sampled frames, so `positions` proved little |

An exporter or importer that is not available is exit 2, not a pass. `--out` must be a new path ending in `.glb` or `.fbx` to match `--format` (`.gltf` is read as `--file` input only); without it the export lives in a temporary folder. Only the active action of each armature drives the comparison: check other actions by making each active in a copy of the file.

## Bounds fit for a generated replacement

A remeshed or generated mesh that stands in for an existing one is a different mesh of the same surface, so faces cannot be matched. Measure it by surface distance in the source mesh's local units: one uniform scale and offset taken from the axis-aligned bounding boxes, never a rotation. Sample evenly both ways (result surface against the source, source surface against the placed result), up to 20,000 points per side. Sample face interiors, not vertices alone: a hole has no vertex to sample, so vertex-only distance passes it. Distances are fractions of the source's bounding-box diagonal:

- at most 5% of either side's sampled points may lie farther than 2%;
- none may lie farther than 10%.

One exception, result-to-source pass only: a point that lies behind the nearest source face inside a closed source volume passes, because copied parts are closed with hidden contact or cap faces. Only such verified hidden contact or cap samples are exempt; every other point keeps both bounds, and the source-to-result check stays complete. A result outside either bound is not a replacement for that mesh: fix it, or get the owner's call before using it.

## Measure the reference first

Before modelling from a reference image, measure it. Without a known edge, a ruler or a calibration point, the image gives proportions only: never write a size in millimetres or metres from pixels alone, and record where each number came from.

## Prove the install first

`scripts/make_test_asset.py` writes a small rigged asset (`TestRig`, skinned `Body` tube and `Hat` box, action `Wave`, frames 1-24) that passes both checks. `--defect flipped-normal|missing-uv|unweighted-vertex|floating-part|z-fighting|zero-area-face` plants one fault; each must exit 1 naming its check. For the round trip, move one vertex in the exported GLB's position buffer and re-run with `--file`: `positions` must fail.

```
blender -b --factory-startup --python-exit-code 1 --python scripts/make_test_asset.py -- --out <new>/asset.blend [--defect flipped-normal]
```

Checked on Blender 5.3.1 (Linux x64, official build): the clean asset passes both checks, glTF and FBX round trips match within 2.6e-7 m over 24 frames, and every planted fault fails its check. The geometry checks are pure Python: about 1.3 s for a 10k-triangle mesh on one cloud core.
