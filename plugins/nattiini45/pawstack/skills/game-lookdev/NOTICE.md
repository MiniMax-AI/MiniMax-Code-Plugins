# Licence notice

Parts of this skill (marked "Adapted from z-stack" in each file) are adapted from z-stack, github.com/duolahypercho/z-stack at commit 61d28532ea82012162a5fc0ed82072b0542caf56, folder plugins/z-stack/skills, and are used under the MIT License below.

```
MIT License

Copyright (c) 2026 duola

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

## Ideas credited, nothing copied

`references/layer-attribution.md`, the motion round in `references/workflow.md` and the `flicker`, `attribute`, `ref` and `sunsky` subcommands of `scripts/lookdev_check.py` are pawstack's own wording and code. Their ideas (per-layer isolation views, a symptom-to-layer table, clay sign-off, sub-pixel flicker sweeps, a camera-move suite, the sun-to-shade ratio, reading a reference before measuring) are credited to github.com/scottstts/Threejs-Awesome-Graphics-Agent-Skills at commit 9384ecd3073733427b21748eb07d10b288142392. No text, table, code, shader, example or asset from it is copied, so no licence from it applies here; the THIRD_PARTY.md file in the pawstack repository says why.

## threejs-game-skills and dream-loop (MIT)

`references/premium-and-target.md` and the `evidence` and `scorecard` subcommands of `scripts/lookdev_check.py` (marked in each file) adapt two more MIT projects, rewritten in pawstack's words:

- adapted from threejs-game-skills, github.com/majidmanzarpour/threejs-game-skills at commit def2d5b2525bde4cfc1a4f4be33049f7a09c60c9: the ten-category visual scorecard, its premium and showcase thresholds and automatic failures (skills/threejs-aaa-graphics-builder/references/visual-scorecard.md), and the per-format evidence byte floors (skills/threejs-game-director/scripts/check_evidence.py; the code is not copied).
- adapted from dream-loop, github.com/achimala/dream-loop at commit 9bddb901f7d071cfefdd21e264267c757177a9df: the generated target screenshot, the fresh-context judge with its rubric, and the stall and exit rules (its SKILL.md and its pro-mode workflow file). Not taken: letting the agent pick the target or finish without the owner, the subscription-tier logic, the Fal helper and the Blender MCP pointer.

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
