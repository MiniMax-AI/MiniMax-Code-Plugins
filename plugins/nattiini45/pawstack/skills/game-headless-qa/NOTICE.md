# Licence notice

Parts of `references/godot.md` (marked "Adapted from godogen" and "gai" in its header) and `references/unreal.md` (marked "Adapted from unreal-5.9-skill") are adapted from three projects and used under the MIT licences below:

- adapted from godogen, github.com/htdt/godogen at commit 07eaa1d11e82dc15bfdee1fcda994ec09cb6d965, file skills/engine-guide/godot-gdscript.md: the build gate order, the scene-builder traps and the timeout rule.
- adapted from gai, github.com/godot-fun/gai at commit 757f927dce53f4abe0a5cd9ef48da9505b691234, file .agents/skills/godot-warning-fix/SKILL.md: the leak-hunt procedure.
- adapted from unreal-5.9-skill, github.com/chongdashu/unreal-5.9-skill at commit a19e1c71594f2d084d0c20cc92904c7d9f8890d0, folder .agents/skills/unreal-5-9 (its sharing-an-editor, packaging, setup-and-lifecycle and capture notes): the shared-editor rules, the build lock, the packaging and commandlet facts labelled [observed M]. Its images and clips are under a separate non-commercial licence and none is used.

All three are rewritten in pawstack's words; no code is copied. `scripts/godot_gate.py` and `scripts/unreal_gate.py` are pawstack's own code.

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

## Facts credited, nothing copied

These projects are named for facts about their own behaviour, read from their documentation and linked at the commit read on 2026-12-21; no text or code from them is copied:

- gdUnit4 (exit 103 when v6 runs headless): github.com/godot-gdunit-labs/gdUnit4 at 0cd4eb79228fb36f61200905fa4c02afc8cfee10 and github.com/godot-gdunit-labs/gdUnit4-action at 8e8dca499a36b1df25752efd0ae4134b0e419d2e (README; `version: latest` default; `wget` install with no checksum).
- godot_doctor (CLI run ends at `--quit-after` when the plugin never starts): github.com/codevogel/godot_doctor at 6ded179ae47098fe6bf0f31e83f05aeb94e93584 (addons/godot_doctor/README.md).
- gdstyle (rules set to error reported as warnings with exit 0, issue 29): github.com/atelico/gdstyle at e4cd50636ef59eb4a1053ef14cb23e94c1ad6880 (tests/fixtures/issue29/README.md).
- GDScript-formatter (the alternative linter): github.com/GDQuest/GDScript-formatter at fe9cfe47bcc0c1bfdad2b1695c67491b11340e2c.
- Epic Games' Unreal Engine documentation (automation tests, Python editor scripting, packaging, engine versioning), read on 2026-12-21: facts labelled [source] in `references/unreal.md`; no text is copied.
- Facts labelled [observed W] in `references/unreal.md` come from runs in one of the owner's own projects (UE 5.9.0 build 60738873, Windows, last on 2026-12-04); no third-party text.
