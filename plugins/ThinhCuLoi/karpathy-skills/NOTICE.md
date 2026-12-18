# NOTICE

## Upstream project

The Skill content in this package is a port of
[multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills),
an MIT-licensed project by forrestchang that packages four behavioral guidelines derived from
[Andrej Karpathy's observations](https://x.com/karpathy/status/2015883857489522876) on LLM
coding pitfalls.

The upstream project declares the MIT License in its README. Its MIT copyright notice and
permission notice are reproduced below, as the MIT License requires when the material is
redistributed.

```text
MIT License

Copyright (c) forrestchang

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

## Changes made in this port

The four principles themselves are unchanged. The port:

- replaces the upstream Claude Code `.claude-plugin/` manifest with the portable Agent
  Plugins 1.0 `plugin.json` plus the MiniMax `.minimax-plugin/plugin.json`;
- adds a section mapping each principle onto MiniMax Code's own tools, and a pre-flight
  checklist;
- repackages the upstream `CLAUDE.md` body as
  `skills/karpathy-guidelines/references/project-instructions-template.md`, the MiniMax
  equivalent for project-level instructions;
- carries the upstream `EXAMPLES.md` verbatim as
  `skills/karpathy-guidelines/references/examples.md`.

## Third-party assets

`icon.png` and `icon-dark.png` are the MiniMax Code bundled Code-category icon assets
referenced by `.minimax-plugin/plugin.json`. They are not part of the upstream project.
