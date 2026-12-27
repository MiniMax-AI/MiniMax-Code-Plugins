# NOTICE

This plugin (`miniskydive`) is a MiniMax Code port of the core ideas and features of
[MiniSkydive](https://github.com/MiG-NJU/MiniSkydive) by MiG-NJU (Chang Nie et al.), licensed under the Apache License 2.0.

Ported / re-implemented in this plugin:

- Computer-use action grammar (`parser.mjs` ported from `src/skydive_agent/actions/parser.py`)
- macOS Quartz-style input semantics (CGEvent mouse/keyboard/scroll/drag, Catmull-Rom strokes, app aliases and macOS key codes from `actions/executor.py`)
- Computer Memory chronology, time-window recall, keyword search and frame retention
  (re-implemented from `context/history_store.py`)
- Fast-execute + slow-reflection workflow and reflection JSON schema (from `agent/prompts.py` and `agent/reflector.py`)
- The bundled `skydive-computer-use` operating procedure and safety rules
- `computer_screenshot` / `computer_action` / `computer_open` / `computer_delegate` tool surface from `mcp_server.py`

Not ported: the SwiftUI macOS app, Metal ink overlay engine (replaced by a lightweight AppKit overlay helper),
global hotkeys, the full-duplex voice loop (local SenseVoice ASR/VAD, Realtime/Gemini Live websocket models),
Windows/Linux/Android ADB executors, the local HTTP API/console and the Skydive-Arena benchmark.

The original project is licensed under the Apache License, Version 2.0 (see `LICENSE`).
