# 四季 · Four Seasons

A MiniMax Code Desktop plugin extension that grows a seasonal pile on the strip above the prompt as the context fills up. When the context is compacted, a seasonal cleaner sweeps the pile away, the strip holds empty for a beat, and the pile settles back at the new, lower fill level.

![Four Seasons lifecycle](media/four-seasons-lifecycle.gif)

## What it solves

Context is invisible until you run out of it. Four Seasons turns the current context fill into a small scene above the input box that grows as the conversation gets longer and reacts when compaction frees space:

| Season | Pile | Cleaner |
| --- | --- | --- |
| 春 Spring | Grass slope with small flowers | Lawn mower |
| 夏 Summer | Watermelon pile | Watermelon cart |
| 秋 Autumn | Fallen-leaf pile | Leaf blower |
| 冬 Winter | Layered snowdrifts built from seeded random curves | Snowplow rolling a snowball |

Every season uses its own accumulation motion: grass sprouts, watermelons pop in, leaves drift down, and winter snow stacks layer by layer from bottom to top. Cleanup is also seasonal: grass, watermelons and leaves are removed piece by piece, while winter wipes the pile behind the snowplow.

## Try it in MiniMax Code Desktop

Install the plugin, enable it, and use this copyable prompt:

```text
用 /season 冬 把输入框上沿的四季堆积切到冬天，然后正常对话；上下文压缩时我想看到铲雪机清雪和按新占用比例回填。
```

Expected result:

- The strip above the prompt shows the winter snowdrifts, built from five overlapping random-curve layers.
- Right-clicking the strip cycles through spring, summer, autumn and winter with a toast.
- Single-clicking replays the current season's cleanup; double-clicking clears the pile and regrows it.
- When the context is compacted (manually with `/compact` or automatically), the current season's cleaner runs on its own, the strip holds empty for about 300 ms, then the pile regrows to the new, lower fill percentage.
- `/season 春|夏|秋|冬` switches seasons from the command line, and `/season bind 双击=clear` edits gesture bindings.

## What's in this Plugin

- `.minimax-plugin/plugin.json` — Desktop Extension manifest
- `hooks/hooks.json` — declares the single extension module `hooks/register.tsx`
- `hooks/register.tsx` — registers `/season`, polls context usage, computes the fill percentage and renders the above-prompt sites
- `hooks/drift.tsx` — Island surfaces for the art layer and the pointer hit area; drives the clear / hold / regrow timeline
- `hooks/engine.ts` — per-session state machine (`idle` / `clearing` / `regrowing`), fill level and deterministic SVG image generation
- `hooks/seasons/*.ts` and `hooks/bank.ts` — per-season piles, cleaners, accumulation and cleanup motion
- `hooks/state.ts`, `hooks/bindings.ts`, `hooks/timing.ts`, `hooks/profile.ts`, `hooks/ambient.ts`, `hooks/light.ts`, `hooks/scene.ts`, `hooks/season.ts` — shared state keys, gesture bindings, timings, ridge geometry, sky and cleaner shell helpers
- `hooks/register.test.tsx` — host-run tests (14 cases)

## How the automatic compaction trigger works

- The plugin polls `ctx.session.usage()` every 3 seconds and also watches `session.measure` events for context changes.
- A compaction is recognised when `context.tokens` falls below 70% of the last recorded value with an absolute drop of more than 2,000 tokens.
- On a detected drop, the current season's cleanup plays immediately, then the strip holds empty and regrows to the real, newly measured percentage. Small fluctuations do not trigger it.

## Requirements and platforms

- MiniMax Code Desktop with Plugin Extension / Island UI support. Verified on MiniMax Code Desktop on Windows.
- No extra executables, packages, accounts, API keys or paid services are required.

## Data, network, and privacy

- **No network access at runtime.** The plugin makes no HTTP requests and does not use `ctx.http.fetch`.
- **No credentials or telemetry.** It does not read, store or transmit tokens, cookies, analytics or usage data.
- **Local state only.** It stores the selected season, gesture bindings, the last measured token count and a compaction request timestamp in the plugin's per-session state. It reads context metrics only from `ctx.session.usage()` / `session.measure` and keeps them on the device.
- While this plugin draws its own row, the `above-prompt-list` hook tucks away the built-in `snowfall` row and the earlier `snow-train` row so two banks never stack. They return automatically if this plugin is disabled or withdrawn.

## Verification

- `extension test` on the development package: **14 passed / 0 failed**, with empty diagnostics.
- Preview in MiniMax Code Desktop confirmed the above-prompt pile, single-click cleanup, double-click clear, right-click season cycling and the `/season` command.
- Installed locally on MiniMax Code Desktop (Windows) and verified end to end, including a live context compaction that triggered the cleanup animation automatically.
- This package passes the community repository's static validation (`npm run validate`).
