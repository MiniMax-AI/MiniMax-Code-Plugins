# Claude Code Theme

Claude Code Theme is a MiniMax Code plugin that brings Claude Code's warm orange terminal look to MiniMax Code and adds a deterministic theme-preview Skill.

## What problem it solves

Users who like Claude Code's terminal aesthetic want a matching theme, monospace code font, startup screen, and pixel desktop pet without rebuilding them by hand. They also want a repeatable way to inspect the theme's color tokens and contrast ratios before applying it. This plugin packages those appearance declarations in one plugin and adds two Skills that produce a clear theme preview.

## What's included

- Theme `claude-code-terminal` ("Claude Code 终端"): dark and light modes, each with 46 semantic color tokens, 9 code-highlighting tokens, and a backdrop; flat elevation and compact radii.
- Font `claude-code-mono` ("Claude Code Mono"): Consolas-based monospace stack for UI and code.
- Startup screen `pages/boot/index.html` and desktop pet `pages/pet/index.html` (Clawd pixel crab).
- Four plugin settings: `boot-title`, `boot-cwd`, `boot-tips`, and `pet-bubble`.
- Skill `claude-code-theme-preview`: reads `appearance/appearance.json` and the plugin version, then reports color tokens, fonts, pages, settings, and seven contrast checks for dark and light modes as text.
- Skill `claude-code-theme-preview-visualizer`: renders the structured preview as an interactive `mavis.widget.v1` widget with dark/light switching, a mock UI, eight swatches, and seven contrast rows. It consumes only the upstream Skill result, uses no `sendPrompt`, and reads no files itself.

## Try it

```text
预览 Claude Code 主题的配色与对比度
```

**Expected result:** a text summary of the theme declaration and seven contrast checks per mode, followed by an interactive preview card when the host supports GenUI widgets. In text-only environments the summary is still complete.

To apply the appearance, open `minimax-cn://plugin/details?name=claude-code-theme` in MiniMax Code Desktop and use the Plugin settings to apply or toggle the theme, font, startup screen, and pet. Installing the plugin does not apply anything automatically.

## Requirements

- MiniMax Code. Appearance declarations (theme, font, startup screen, desktop pet, and plugin settings) apply only on local MiniMax Code Desktop installs.
- No external executables, Node.js runtime, accounts, or paid services are required for the Skills or the appearance data.
- Supported platforms: local MiniMax Code Desktop on Windows, macOS, and Linux for appearance; Skills run in any MiniMax Code runtime that loads plugin Skills and can read the plugin package files.

## Data and network

- No network access and no telemetry.
- No credentials, tokens, or accounts are used.
- The Skills read only the local plugin files `appearance/appearance.json` and `.minimax-plugin/plugin.json` and do not modify MiniMax Code settings or user files.
- The Visualizer generates a self-contained local widget using the host `mavis.widget.v1` protocol; it does not call external services or read files at render time.

## Compatibility note

This package keeps `.minimax-plugin/plugin.json` (the MiniMax manifest) for its appearance declarations. The community repository also requires a portable root `plugin.json`. MiniMax Code gives a valid root `plugin.json` precedence over `.minimax-plugin/plugin.json`. When the package is installed directly from this GitHub repository, only the two Skills are activated; the theme, font, startup screen, desktop pet, plugin settings, icon, category, display name, and example queries are not loaded through that installation path because those declarations live in `.minimax-plugin/plugin.json`.

## License

Apache-2.0. See `LICENSE`.
