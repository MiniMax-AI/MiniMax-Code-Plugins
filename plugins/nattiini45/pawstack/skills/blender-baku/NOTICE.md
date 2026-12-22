# Licence notice

The check scripts in this skill (marked "Adapted from" in their first lines) are pawstack's own rewrite of checks from two MIT-licensed projects, used under the licences below. `scripts/make_test_asset.py` and the Baku workflow in `SKILL.md` are pawstack's own.

- adapted from blender-skills, github.com/EL4CTEO/blender-skills at commit 164b01d081a3a45920402b527c0dddb4b02a3b14 (`skills/blender-asset-qa`, `skills/blender-export-pipelines`, `skills/blender-game-optimization`, `skills/blender-core`)
- adapted from blender-agent-studio, github.com/ifBars/blender-agent-studio at commit 3f4fc0a26825806beee455b7831ca56b3b70f045 (`plugins/blender-agent-studio/skills/blender-asset-validation`)

## blender-skills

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

## blender-agent-studio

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

## Ideas credited, nothing copied

The "Bounds fit for a generated replacement" section of `references/asset-checks.md` and the bounds-fit sentence in `SKILL.md` are pawstack's own wording. Their numbers and method come from github.com/scenario-labs/blender-plugin at commit 18875b6b91d595aac491f9f1cc2556b7c8501e9e (`docs/MESH_APPLICATION.md`, "Bounds fit for remeshes and copied parts"), which is GPL-3.0-or-later: numbers and method only, no text or code is copied, so its licence text is not carried here. The "Measure the reference first" section takes the method (measure before modelling; without calibration an image gives proportions only) from github.com/sixtysevenlf/dsh-blender-plugin at commit c8d2475ddd301deaa9a3ec14a40f4b26d1f0069a (`skills/blender-modeling/SKILL.md` section 0.6.1), a repository with per-component licences (BSD-3-Clause, GPL-3.0-or-later, MIT): idea only, nothing copied. The THIRD_PARTY.md file in the pawstack repository says why.
