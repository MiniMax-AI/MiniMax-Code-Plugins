# Blender asset-check sources (MIT)

The headless checks in `skills/blender-baku/scripts/` (`check_core.py`, `mesh_check.py`, `roundtrip_check.py`, `run_check.py`) and `references/asset-checks.md` are pawstack's own rewrite of checks from two projects, pinned to the commits read on 2026-12-20. Per check, the smaller and clearer approach of the two was kept and restructured: the bpy side only extracts plain lists, and every judgement runs in stdlib Python that tests drive without Blender. Each adapted file names its sources in its first lines, and `skills/blender-baku/NOTICE.md` carries both licences in full. `scripts/make_test_asset.py`, the round-trip vertex mapping, the `motion` warning, the report schema and the exit codes are pawstack's own. Nothing from either project runs at build or install, and neither project's MCP server, installer or plugin is used.

| Source | Commit | Licence | Adapted | Not taken |
|---|---|---|---|---|
| `github.com/EL4CTEO/blender-skills` | `164b01d081a3a45920402b527c0dddb4b02a3b14` | MIT (root `LICENSE`; `license: MIT` in every skill) | From `skills/blender-asset-qa/scripts/qa_check.py`: inconsistent winding by directed edges, inside-out closed parts by signed volume, non-manifold and open-boundary edges, zero-area faces, faces on empty or missing material slots, z-fighting and back-to-back faces by sampled points on coplanar triangles, floating and enclosed parts by contact and ray parity, UV overlap on a 128-cell raster, unweighted and over-influenced skinned vertices, negative and unapplied scale. From `skills/blender-export-pipelines/scripts/check_export.py`: meshes with no faces, a missing active UV map and non-finite UVs; export, reset to an empty factory scene, re-import and compare evaluated vertices per frame against a first-frame vertex mapping. From `skills/blender-game-optimization/scripts/mesh_stats.py`: per-object stats. From `skills/blender-core/scripts/run_in_blender.py`: a stdlib launcher that finds Blender and maps results to exit codes. From `shared/_bpyx.py`: the `1-24:4` frame syntax whose stride still samples the last frame | `.hermes-plugin` (always-on prompt text), lookdev, render, compositing and the other skills, `check_addon.py` and the add-on template (GPL default), the docs site and its OFL font, installers, the rest of `_bpyx.py`, texture-file and colour-space checks, platform budgets |
| `github.com/ifBars/blender-agent-studio` | `3f4fc0a26825806beee455b7831ca56b3b70f045` | MIT (root `LICENSE`; `"license": "MIT"` in the plugin manifest) | From `plugins/blender-agent-studio/skills/blender-asset-validation`: the gate, contextual-check and warning split and the timeout gate (`references/quality-gates.md`); non-finite vertices and transforms as a gate, zero-length edges and faces on empty material slots as warnings, skipping the glTF importer's `glTF_not_exported` helpers (`scripts/inspect_asset.py`); names, actions and frame ranges kept after re-import; evaluated per-frame sampling of explicit mesh targets (`scripts/inspect_motion.py`) | The MCP server (Bun), Rust runtime, live-viewport add-on, the network asset scripts (Pixabay, Poly Haven, Mixamo), render-evidence, likeness and reference-camera scripts and their tests, `diagnose_topology.py` (its zero-area and zero-length findings are folded into the mesh check), the docs site and its OFL font |

### blender-skills licence (MIT)

```
MIT License

Copyright (c) 2026 EL4CTEO

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### blender-agent-studio licence (MIT)

```
MIT License

Copyright (c) 2026 Bars

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
