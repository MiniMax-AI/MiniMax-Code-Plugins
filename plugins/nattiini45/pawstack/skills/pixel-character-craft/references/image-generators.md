# Image generators across harnesses

Shared by `pixel-character-craft`, `pixel-scene-craft` and `pixel-water-and-25d-layers`. A generator contract (`G-...` in each skill's references) fixes the inputs, the request, the pixel constraints and the gate; this file maps a contract onto the tool a harness actually has. Upstream Pixel Barista was built and measured on Nano Banana 3 (NB3) only; nothing here was run against any provider (no paid calls were made while writing it).

## Rules for every provider

1. **Spend first.** Every call is paid or metered. Load `paid-spend` (ops-and-platform pack): cap on file, count x unit price, the owner's go, then one pilot call. Never loop generations unattended.
2. **Look second.** A new character, style or scene is the owner's pick (`look-change`): pilot one image, show it at 300 % zoom, then batch.
3. **Send the contract, not the provider's magic words.** References in the stated order, the requested aspect and size, the flat key colour, and the constraint list. Name references by their order ("image 1", "image 2") when the tool takes several.
4. **Keep the raw output** losslessly beside the project (PNG; WebP lossless is fine). If the tool only returns JPEG or WebP lossy, keep it and expect the gates to report more leak and seam error.
5. **Gate before use.** Run the contract's script on the raw output. A failed gate means regenerate or fix the prompt, never loosen the threshold.
6. **Label results.** Record provider, model, size, seed if any, and the gate output. Numbers from upstream are "NB3 only"; anything else is what you measured.

## Request mapping

| Contract asks for | What to send |
|---|---|
| aspect 4:3, about 2K | 2048x1536 where sizes are free (multiples of 16 work everywhere listed); else the tool's 4:3 preset at 2K |
| aspect 16:9, about 2K | 2048x1152, 2560x1440 or the tool's 16:9 2K preset |
| aspect 1:1, about 1K | 1024x1024 |
| a block grid (e.g. 180x135) | any size works if each block covers at least 10 output pixels; more is safer |
| flat `#FF00FF` background | ask for it literally; do not request a transparent background (the scripts key magenta and some tools add soft alpha edges) |
| several reference images | upload in contract order; say what each one controls |

## Harness and provider map (read 2026-12-18; check the provider's current docs before relying on a detail)

| Harness | Native image tool | References | Notes for these contracts |
|---|---|---|---|
| Antigravity | built-in image-generation subagent, Nano Banana 3 (Antigravity blog, 2026-12-08) | yes | upstream baseline. Downloads can be JPEG; the scene tools have a median extract mode for that. Billing follows the Google account plan |
| Codex | built-in `image_gen` tool, `gpt-image-2`; CLI/API fallback needs `OPENAI_API_KEY` (Codex image-generation docs) | yes, edit mode | counts toward Codex usage limits. API sizes: both edges multiples of 16, longest edge <= 3840, ratio <= 3:1, 655,360 to 8,294,400 pixels |
| MiniMax Code | H3 Image (`MiniMax-H3-Image`, also `-Highspeed`) (MiniMax Code tools page, MiniMax API guide) | 1-16 | API defaults to JPEG: ask for PNG. No transparent backgrounds. Exact `WIDTHxHEIGHT` or ratio + area (1K/2K/4K); 655,360 to 20,000,000 pixels, ratio 1:3 to 3:1 |
| Capy | `tools.image.generate` / `tools.image.edit`, default `gemini-nano-banana-3`; also `nano-banana-2`, `gpt-image-1.5` | up to 14 | spends Capy credits; aspect presets incl. 4:3 and 16:9, tiers 1K-8K or custom size |
| Claude Code, Qoder, ZCode, WorkBuddy, Hark, Hermes, Devin | none built in | via the tool | use an image API or MCP server the owner installs and approves; same contract, same gates. Hark's own approval rules apply on top |

Direct APIs, for hosts without a native tool: Google Gemini API `gemini-nano-banana-3` (paid tier only; about $0.05 per 2K image on 2026-12-18), OpenAI Images API (`gpt-image-2`), MiniMax `/v1/images/generations` and `/v1/images/edits`.

## Other providers

Any generator that takes one or more reference images and a size can fill the contracts. Before the first real job, run one pilot per contract and read the gate numbers: models that resample, sharpen or add soft shadows fail the block-grid gates (`leak_pct`, `var_score`, alignment shift, seam ratio) and need a stronger prompt or a different model. Text-only generators (no reference input) cannot follow a mannequin or guide card; use them only for the design reference step.
