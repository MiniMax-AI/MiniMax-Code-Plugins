# Quota Guard

Token Plan windows are finite: when a MiniMax Code account burns through the current
quota window, an agent mid-task simply stops being able to work, and the remaining
weekly quota goes unused until the user notices. Quota Guard makes the agent window-
aware: it watches the Token Plan window usage, refuses to start heavy work once the
current window is exhausted (while weekly quota still remains), and guides the agent
to pause cleanly and resume automatically after the window refresh — so each window
is used to the full without stranding half-finished tasks.

## Try it

Example prompt (also listed as an example query of the MiniMax Desktop manifest):

```text
查看当前套餐窗口额度还剩多少
```

In English: "Check how much of my current Token Plan window quota is left."

Expected result: the agent reports the remaining window quota, the remaining weekly
quota, and the exact refresh times of both windows. When the window quota is used up
while the weekly quota still has balance, the agent pauses, records the current task
progress into a one-time scheduled task bound to the conversation, and continues
automatically right after the window refresh.

## What is inside

- `skills/SKILL.md` and `skills/quota-guard/SKILL.md` (byte-identical copies): the
  pause / resume workflow the agent follows — how to read quota state, when to wrap
  up, how to schedule the automatic continuation, and how to use windows efficiently
  (heavy work right after a refresh, awareness of weekly boost periods).
- `io.minimax.mcode/hooks/hooks.json` plus
  `io.minimax.mcode/hooks/scripts/quota-guard-gate.mjs`: a `PreToolUse` gate for the
  mcode 0.3.x hook layout. The gate queries `mmx quota show`, and when the window
  quota is exhausted while weekly quota remains it denies heavy work tools
  (`bash`, `write`, `edit`, `task`, `web_fetch`, `web_search`) with a reason that
  tells the agent to run the pause workflow. The gate fails open: when the quota
  state is unknown, it never blocks.
- `.claude-plugin/plugin.json`: the mcode 0.4.0+ manifest with the same gate inlined
  as `hooks` (the hook script is shared with the 0.3.x layout).
- `plugin.json`: the portable Agent Plugins 1.0 manifest (Skills entry point).
- `.minimax-plugin/plugin.json`, `hooks/hooks.json`, `scripts/quota-guard.mjs`,
  `icon.png`, `icon-dark.png`: the MiniMax Desktop local-plugin manifest and the
  files it references, kept so the official Marketplace sync can read the package as
  is. The MiniMax-format hook script additionally injects quota status text into the
  conversation and supports Windows via `commandWindows`.

## Requirements

- Node.js 18+ to run the hook scripts (developed and tested on Node.js 22).
- The `mmx` CLI (MiniMax Code CLI) on `PATH`, and a MiniMax account with a Token Plan;
  the gate reads quota state via `mmx quota show`.
- Supported platforms: macOS, Linux, and Windows, wherever `mmx` and `node` run.
- No paid services beyond the MiniMax Token Plan itself.

## Data and network

- The hook runs `mmx quota show --region <region> --output json` on demand (at most
  once per 60 seconds, cached under the plugin data directory). This contacts the
  MiniMax Token Plan usage API and reads quota percentages and window timestamps.
- No credentials are stored in the Plugin; the `mmx` CLI uses its own login.
- No telemetry, no analytics, no other network destinations, and no data leaves the
  machine except the `mmx quota show` usage query described above.
- Region defaults to `cn`; override with the `QUOTA_GUARD_REGION` environment
  variable. The `mmx` executable can be overridden with `QUOTA_GUARD_MMX`.

## Compatibility notes

- mcode 0.3.x reads the top-level `plugin.json`, `skills/<name>/SKILL.md`, and the
  experimental `io.minimax.mcode/hooks/hooks.json` hook document.
- mcode 0.4.0+ reads `.claude-plugin/plugin.json` (Skills via the `skills` field,
  Hooks inlined under `hooks`) and ignores `io.minimax.mcode/hooks/hooks.json`.
- Direct installs from this repository therefore load the Skills and (per the runtime
  version) the hook gate; the icon, category, and example-query declarations only
  apply through the MiniMax Desktop local manifest under `.minimax-plugin/`.
- The status-injection behavior (quota text added to the conversation) is specific
  to the MiniMax Desktop local-plugin hook contract in `hooks/hooks.json` +
  `scripts/quota-guard.mjs`; the portable `io.minimax.mcode` hook contract only
  supports the deny gate, which is what `quota-guard-gate.mjs` implements.
- The Skill text is written in Chinese, matching the plugin as its author uses it.

## License

Apache-2.0. See `LICENSE`.
