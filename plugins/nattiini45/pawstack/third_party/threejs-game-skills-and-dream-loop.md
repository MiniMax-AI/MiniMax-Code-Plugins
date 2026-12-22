# threejs-game-skills and dream-loop (MIT)

Read on 2026-12-21 from depth-1 clones with git hooks off; nothing from either repository was run. Every adapted file names its source in a header comment, and each skill that uses them ships the full licence text in its `NOTICE.md`.

| Source | Commit | Licence | pawstack files | Adapted | Not taken |
|---|---|---|---|---|---|
| `github.com/majidmanzarpour/threejs-game-skills` | `def2d5b2525bde4cfc1a4f4be33049f7a09c60c9` | MIT (Majid Manzarpour) | `skills/web3d-vfx/SKILL.md`; `skills/game-lookdev/references/premium-and-target.md` section 1 and 2; the `evidence` and `scorecard` subcommands of `skills/game-lookdev/scripts/lookdev_check.py` | From `skills/threejs-aaa-vfx-builder`: the effect brief, beat timing, shape before bloom, pooling, shader guards, the depth pre-pass rule, the desktop and mobile budgets. From `threejs-aaa-graphics-builder/references/visual-scorecard.md`: the ten categories, thresholds and automatic failures. From `threejs-game-director/scripts/check_evidence.py`: the per-format byte floors (idea only; the code is pawstack's). | The TypeScript VFX kit, the canvas inspector, the director and the eight other skills, the paid asset generators, `probe_asset_credentials.sh` |
| `github.com/achimala/dream-loop` | `9bddb901f7d071cfefdd21e264267c757177a9df` | MIT (Anshu Chimala) | `skills/game-lookdev/references/premium-and-target.md` section 3 | The generated target screenshot, the fresh-context judge and its rubric, the stall and exit rules | The agent choosing the target and finishing without the owner ("No need to confirm the art" in its README is routed through `look-change` instead), the subscription-tier logic, the Fal helper, the Blender MCP pointer |

`skills/web3d-vfx/scripts/vfx_check.py` is pawstack's own code.

### threejs-game-skills (MIT)

```
MIT License

Copyright (c) 2026 Majid Manzarpour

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

### dream-loop (MIT)

```
MIT License

Copyright (c) 2026 Anshu Chimala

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
