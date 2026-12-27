# MiniSkydive — Computer Use & Computer Memory for MiniMax Code (macOS)

`miniskydive` brings the core ideas of [MiniSkydive](https://github.com/MiG-NJU/MiniSkydive) (Apache-2.0) to MiniMax Code as a local plugin: pixel-grounded macOS desktop control, on-screen ink/label/caption overlays, a persistent cross-app "Computer Memory" with OCR and time-window recall, a background screen-change watcher, and a fast-execute + slow-think verification workflow.

## What problem it solves

MiniMax Code can edit files and run commands, but it cannot see the current desktop, click a button picked out of a screenshot, draw on screen, or remember what any application showed ten minutes ago. `miniskydive` adds those abilities through one zero-dependency MCP stdio server named `miniskydive` plus three Skills.

## Example prompt

```text
打开 Chrome 访问 github.com/MiG-NJU/MiniSkydive 然后截图
```

(English: "Open Chrome, go to github.com/MiG-NJU/MiniSkydive, and take a screenshot.")

**Expected result:** Chrome opens the MiniSkydive repository and the assistant returns a fresh screenshot with its pixel resolution plus frontmost app/window context; the screenshot and the action are appended to Computer Memory.

More example prompts from the manifest:

- `看看我屏幕上现在是什么，并帮我圈出左上角的那个按钮` — take a screenshot, then draw a coral ellipse/label over the button with the transparent overlay (without stealing the mouse).
- `我刚才在浏览器里看到的那个页面，帮我回忆一下内容` — `memory_recall` with a time window and keyword returns OCR lines plus evenly sampled historical screenshots.
- `开启屏幕记忆，记录我接下来的屏幕变化` — start the background watcher (`memory_watch`), which records only visually changed frames (screenshot + Vision OCR + app/window metadata).
- `在 Freeform 画板里画一朵花` — open Freeform and stream overlay circle/ellipse/pen shapes.
- `帮我打开计算器算一下 42×7` — `computer_open` plus `press`/`hotkey` using real key codes.

## Capabilities

### MCP server `miniskydive` (stdio, Node.js, zero npm dependencies)

| Tool | Purpose |
| --- | --- |
| `computer_screenshot` | Capture the current screen as JPEG; returns exact pixel `W x H`, app/window context, optional OCR. |
| `computer_action` | Execute the MiniSkydive action grammar in latest-screenshot pixel coordinates: `move/click/double_click/right_click/drag/scroll/mouse_down/mouse_up`, `type`, `press`, `hotkey`, `open_app`, `open_url`, `wait`, `say`, `stroke/circle/ellipse` (mouse-drawn), `pen/marker/label/caption/clear` (transparent HUD overlay), `done`, `escalate`, `noop`; `dry_run` supported. |
| `computer_open` | Open an application (aliases such as 微信 / 浏览器 / 终端 / VS Code) or URL and return a new screenshot. |
| `computer_delegate` | Compatibility bridge to an already-running MiniSkydive desktop daemon on `http://127.0.0.1:8790` (optional; returns a clear message when absent). |
| `skydive_status` | Native helper, macOS permissions, displays, cursor, frontmost app, memory stats, watcher and voice configuration report. |
| `skydive_slow_think` | Archive a slow-think reflection and return the recent Computer Memory digest. |
| `memory_capture` | Screenshot + Vision OCR + app/window metadata snapshot. |
| `memory_record` | Append a text event (`note`, `user_goal`, `observation`, `reflection`, `task`). |
| `memory_recall` | Recall by time window (`last 5m`, `HH:MM:SS HH:MM:SS`, date ranges, `today`/`yesterday`, `seq` range), keyword (OCR/notes/actions) and event kinds; attaches evenly sampled historical screenshots. |
| `memory_digest` | Compact digest of the last N minutes (event counts, top apps, recent lines). |
| `memory_watch` | Start/stop/status/once for the detached background screen watcher (changed-frame diff threshold + OCR). |
| `voice_speak` | Speak text with macOS `say` (non-blocking by default). |
| `voice_transcribe` | Transcribe an audio file via a user-configured OpenAI-compatible `/v1/audio/transcriptions` endpoint. |

### Skills

- `skydive-computer-use` — observe → ground in pixel coordinates → act one step → verify loop, full command grammar, overlay vs mouse-drawn drawing, safety rules.
- `skydive-computer-memory` — capture/record/recall/digest/watch workflows, time-window syntax, privacy and retention.
- `skydive-fast-slow` — fast execution + independent slow-think verification via the `miniskydive:slow-thinker` sub-agent.

## Requirements, platforms and permissions

- **Platform:** macOS only (tested on macOS 27 / Apple Silicon). The system-control backend is macOS-specific; the Windows, Linux and Android ADB executors from the upstream project are not ported.
- **Executables:** `node` on `PATH` (tested with Node.js 26; uses built-in `fetch`, `FormData` and `AbortSignal.timeout`, so Node.js 18+ is expected), macOS system tools `screencapture`, `open`, `say` and `swiftc` (Xcode Command Line Tools). The plugin bundles one Swift source file (`server/helper.swift`) and compiles it on first use into the plugin data directory; no prebuilt native binary is shipped. If `swiftc` is missing, system-control tools return an actionable error and `skydive_status` explains what is missing.
- **Permissions:** Screen Recording (screenshots, window titles) and Accessibility (mouse/keyboard/keycode input) must be granted to MiniMax Code in System Settings → Privacy & Security. `skydive_status` reports both and prints guidance when missing.
- **Accounts / paid services:** none required. `voice_transcribe` is optional and only runs when the user configures their own endpoint (see below).

## Network destinations and data handled

- **Local only by default.** Screenshots, OCR text, action logs and notes are stored under the plugin data directory (`PLUGIN_DATA`, or the MiniMax Code plugin-data folder when unset; override with `SKYDIVE_DATA_DIR`): `memory/events.jsonl` plus `memory/frames/YYYYMMDD/*.jpg`. Frame retention defaults to 4,000 files / 1 GiB (oldest 85% water-mark, at least the newest 64 kept). Nothing is uploaded by the plugin.
- **Optional outbound requests:**
  - `voice_transcribe` posts the chosen audio file as multipart form data to the OpenAI-compatible endpoint configured through `SKYDIVE_ASR_URL` (optional `SKYDIVE_ASR_KEY`, `SKYDIVE_ASR_MODEL`, or the `asr` section of `config.json` in the plugin data directory). No default endpoint is baked in.
  - `computer_delegate` only contacts the loopback address `http://127.0.0.1:8790` (or a URL the caller passes) where an original MiniSkydive daemon may be running.
- **Data handled:** screenshots (may contain sensitive on-screen content), Vision OCR text, frontmost app and window titles, action commands, spoken text and reflections. Enable the watcher or OCR only when you want this history recorded.

## Installation and compatibility

The package keeps two manifests:

- **MiniMax Code Desktop local plugin** (`.minimax-plugin/plugin.json`): Skills + MCP server + sub-agent `miniskydive:slow-thinker` (read-only slow-think verifier), icons, category `Tools` and example queries.
- **Portable Agent Plugins 1.0** (root `plugin.json` + `mcp.json` + `skills/`): required by this community repository and read by MiniMax Code when the package is installed directly from GitHub.

**Compatibility note:** MiniMax Code gives a valid root `plugin.json` precedence over `.minimax-plugin/plugin.json`. People who install this package directly from the GitHub repository therefore get the **3 Skills and the `miniskydive` MCP server (13 tools)**; the sub-agent `miniskydive:slow-thinker`, icons, category and example-query declarations take effect only through the MiniMax manifest (for example the community sync to the Marketplace).

## Upstream, attribution and license

This plugin is a MiniMax Code port of the core ideas of [MiniSkydive](https://github.com/MiG-NJU/MiniSkydive) by MiG-NJU (Chang Nie et al.), licensed under Apache-2.0. The action-grammar parser, macOS input semantics, Computer Memory recall model, fast/slow workflow and tool surface were re-implemented; see `NOTICE.md` for details. The Metal overlay engine, SwiftUI desktop app, full-duplex voice loop (VAD, local SenseVoice ASR, Realtime / Gemini Live), global hotkeys, local HTTP API/console, Windows/Linux/Android executors and the Skydive-Arena benchmark are not ported.

Licensed under the Apache License, Version 2.0 (`LICENSE`).
