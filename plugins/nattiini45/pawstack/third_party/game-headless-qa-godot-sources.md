# Godot sources for `game-headless-qa` (MIT; facts credited)

`skills/game-headless-qa/references/godot.md` is pawstack's wording. It adapts two MIT texts, read on 2026-12-21 from depth-1 clones with git hooks off; nothing from them was run. The skill's `NOTICE.md` carries both licences in full. `skills/game-headless-qa/scripts/godot_gate.py` is pawstack's own code.

| Source | Commit | Licence | Adapted | Not taken |
|---|---|---|---|---|
| `github.com/htdt/godogen` | `07eaa1d11e82dc15bfdee1fcda994ec09cb6d965` | MIT (Alex Ermolov) | From `skills/engine-guide/godot-gdscript.md`: build gate order, `SCRIPT ERROR` with exit 0, the owner chain and node counts around `pack()`, script before exports, builder nodes outside the tree, the save-time quirks, `timeout` on every call | Its note that headless exit leaks are benign (pawstack baselines them), the capture recipe, the other engine guides, `asset-gen` (paid APIs) |
| `github.com/godot-fun/gai` | `757f927dce53f4abe0a5cd9ef48da9505b691234` | MIT (godot-fun) | From `.agents/skills/godot-warning-fix/SKILL.md`: the leak hunt (fresh process per scene, separate ObjectDB and RID counts, orphan snapshots, fix ownership at the source) | Its scripts (Windows paths, a bundled interpreter), the app and its other 44 skills |

Facts credited, nothing copied (each named in the skill's `NOTICE.md` with its commit): `github.com/godot-gdunit-labs/gdUnit4` (`0cd4eb79228fb36f61200905fa4c02afc8cfee10`) and `github.com/godot-gdunit-labs/gdUnit4-action` (`8e8dca499a36b1df25752efd0ae4134b0e419d2e`) for exit 103 and the unpinned defaults; `github.com/codevogel/godot_doctor` (`6ded179ae47098fe6bf0f31e83f05aeb94e93584`) for the `--quit-after` run; `github.com/atelico/gdstyle` (`e4cd50636ef59eb4a1053ef14cb23e94c1ad6880`) for issue 29; `github.com/GDQuest/GDScript-formatter` (`fe9cfe47bcc0c1bfdad2b1695c67491b11340e2c`). All five are MIT by their `LICENSE` files.

### godogen (MIT)

```
The MIT License

Copyright 2026 Alex Ermolov

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### gai (MIT)

```
MIT License

Copyright (c) 2026 godot-fun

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
