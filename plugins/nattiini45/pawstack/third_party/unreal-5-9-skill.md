# unreal-5.9-skill (MIT)

`skills/game-headless-qa/references/unreal.md` is pawstack's wording. It adapts one MIT text, read on 2026-12-21 from a depth-1 clone with git hooks off; nothing from it was run. The skill's `NOTICE.md` carries the licence in full, and `skills/game-headless-qa/scripts/unreal_gate.py` is pawstack's own code.

| Source | Commit | Licence | Adapted | Not taken |
|---|---|---|---|---|
| `github.com/chongdashu/unreal-5.9-skill` | `a19e1c71594f2d084d0c20cc92904c7d9f8890d0` | MIT (Chong-U Lim) | From `.agents/skills/unreal-5-9` (sharing-an-editor, packaging, setup-and-lifecycle and capture notes): never take over an editor or play session the agent did not start, tagging what it starts, the build lock, BuildCookRun and commandlet facts, all labelled [observed M] in `references/unreal.md` | The MCP client and relaunch scripts, the 33 KB skill body, the platform notes (iOS, web), the images and clips (CC BY-NC 4.0) |

Unreal facts labelled [source] in `references/unreal.md` come from Epic Games' documentation (automation tests, Python editor scripting, packaging, engine versioning, read 2026-12-21), and [observed W] and [observed W2] from runs in one of the owner's projects; no text from either is copied, and no MCP server is configured.

### unreal-5.9-skill (MIT)

```
MIT License

Copyright (c) 2026 Chong-U Lim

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
