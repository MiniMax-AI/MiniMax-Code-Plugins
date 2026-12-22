# sonilo-skills (MIT)

One more `audio-dev` source, pinned to the commit read on 2026-12-21; the four in `THIRD_PARTY.md` section 8 were read on 2026-12-20. `skills/game-sfx` ships the full licence text in its `NOTICE.md`, and `scripts/action_map.py` is pawstack's own code.

| Source | Commit | Licence | pawstack files | Adapted | Not taken |
|---|---|---|---|---|---|
| `github.com/sonilo-ai/skills` | `d903cb4683da25af6f53bf17eb75f37a546e0123` | MIT | `skills/game-sfx` (SKILL.md steps 1-2, the rules `scripts/action_map.py` checks) | The time-segmented action map from `references/sfx-prompting.md`: beats on cuts and actions, one event per segment, source + material + action, no mix words, one or two hero beats; rewritten, the checker is pawstack's code | The 13 vendor skills, the Sonilo API, MCP server and CLI, the plugin manifests, evals |

Linked at a pinned commit, not bundled: Lumina SFX (`github.com/LuminaBench/lumina-sfx` at `81939e56b880532b2cb094954a50c5aa7a2ea302`, read 2026-12-21). `skills/game-sfx` tells the agent to clone it into its own folder and run it from there. Its code and documentation are MIT and its `engine/hrtf/` data Apache-2.0, but its sound library (recipes, sources and the catalog selection) is under the Lumina Open Game Audio License 1.0, which forbids redistributing the bank or a collection of its rendered sounds as a sound pack, sample library, training dataset or agent skill. So pawstack copies none of its text, code, recipes, recordings or catalog.

### sonilo-skills (MIT)

```
MIT License

Copyright (c) 2026 Sonilo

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
