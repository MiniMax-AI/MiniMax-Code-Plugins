# Audio tool licences

Read 2026-12-20 from each project's licence file or GitHub's licence field (SPDX id). Licences change: re-read the linked file before a release and update the date here. Not legal advice.

## Copyleft: run as a separate program, never import, link or vendor into the MIT core

| Tool | Licence | Source | How pawstack projects use it |
|---|---|---|---|
| JUCE | AGPL-3.0 or the commercial JUCE 9 licence | https://github.com/juce-framework/JUCE/blob/master/LICENSE.md | Not in an MIT core. Only with a JUCE commercial licence the owner holds, recorded as `--allow juce=...` |
| pedalboard | GPL-3.0 | https://github.com/spotify/pedalboard | Optional, user-installed tool called as a subprocess |
| matchering | GPL-3.0 | https://github.com/sergree/matchering | Optional, user-installed tool called as a subprocess |
| LMMS (command-line render) | GPL-2.0 | https://github.com/LMMS/lmms | Separate program in CI or on the owner's machine |
| pluginval | GPL-3.0 | https://github.com/Tracktion/pluginval | Separate validator in CI; link only, never vendored |
| Ardour (and its experimental MCP HTTP surface) | GPL-2.0 (COPYING) | https://github.com/Ardour/ardour, https://github.com/Ardour/ardour/blob/master/libs/surfaces/mcp_http/README.md | Link only; drive the running app over its own interface |

## Weak copyleft: dynamic linking with the licence notice, or a separate program

| Tool | Licence | Source | Note |
|---|---|---|---|
| FluidSynth | LGPL-2.1 | https://github.com/FluidSynth/fluidsynth | `fluidsynth -F out.wav font.sf2 song.mid` as a program, or dynamic linking |
| libsndfile | LGPL-2.1 | https://github.com/libsndfile/libsndfile | Dynamic linking; ship its notice |
| FFmpeg | LGPL-2.1-or-later; GPL-2.0-or-later when built with `--enable-gpl` | https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md | Call the `ffmpeg` program; check which build you bundle |

## Permissive: may be bundled or linked with their notice

| Tool | Licence | Source |
|---|---|---|
| CLAP headers | MIT | https://github.com/free-audio/clap |
| clap-validator | MIT | https://github.com/free-audio/clap-validator |
| sfizz (library and `sfizz_render`) | BSD-2-Clause | https://github.com/sfztools/sfizz |
| nih-plug | ISC | https://github.com/robbert-vdh/nih-plug |
| DPF | ISC | https://github.com/DISTRHO/DPF |
| iPlug2 | zlib-style (LICENSE.txt; GitHub reports NOASSERTION) | https://github.com/iPlug2/iPlug2 |
| mido | MIT | https://github.com/mido/mido |

## Music models: code and weights differ

| Model | Code | Weights | Source |
|---|---|---|---|
| ACE Music V1 Flash | Apache-2.0 | ACE Music v1 Flash Community License | https://github.com/ACE-Music/ACE-Music-V1-Flash, https://huggingface.co/ACE-Music/ACE-Music-V1-Flash |
| ACE-Step 1.5 | MIT | MIT | https://github.com/ACE-Music/ACE-Step-1.5, https://huggingface.co/ACE-Music/Ace-Step1.5 |
| YuE2 | Apache-2.0 | CC BY-NC 4.0 with an additional creator permission | https://github.com/multimodal-art-projection/YuE (README, MODEL_LICENSE) |
