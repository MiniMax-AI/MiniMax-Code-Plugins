# Frp Manager

Manage the frp client (`frpc`) on your own machine: read the real service and tunnel state, preview configuration
changes before anything is written, back up and restore `frpc.toml`, start/stop/restart the launchd service, and
check connectivity to the frp server. Several frp server instances can be managed side by side.

The package ships two Skills and a MiniMax Code Mini App panel:

| Part | Runtime name | What it does |
| --- | --- | --- |
| `skills/frp-status` | `frp-manager:frp-status` | Read-only snapshot of local frp state plus a preview of configuration changes, reported as text. |
| `skills/frp-status-visualizer` | `frp-manager:frp-status-visualizer` | Renders an already collected snapshot as an in-chat card. |
| `miniapp/` | Mini App panel | Visual console for status, instance registration, form-based configuration editing, service control, logs and connectivity checks. |

## Try it

```text
看看 frp 服务和隧道的状态
```

Expected result: the agent runs the read-only snapshot script and reports, in text, whether the frp service is
running (with its PID), which tunnels are configured and whether their local ports are listening, and — only when you
ask about connectivity — whether the frp server and the public entry point are reachable.

Other prompts that work:

```text
打开本机 FRP 管理
我有两个 frp 服务端，帮我分别看一下
把 frp 状态画成一张卡片
```

## Requirements

- macOS with `launchd`: the panel and the Skills read and control LaunchAgents under `~/Library/LaunchAgents`.
- A working `frpc` binary and its `frpc.toml`; the plugin discovers both from the LaunchAgent plist.
- Node.js 22 or newer when you run the scripts or the panel outside MiniMax Code (`npm start`).
- No account, no paid service and no API key. The plugin does not call any MiniMax service.

## Data and network

- Reads local files only: the LaunchAgent plist, `frpc.toml`, the tail of the frpc log, and the plugin's own registry
  and backups. Secrets (auth token, tunnel secret keys) are masked in every snapshot and in the panel; the panel
  reveals one secret only when you explicitly ask to show that field.
- Writes only under the plugin data directory assigned by the host: the instance registry, per-instance backups
  (`instances/<id>/backups/`, at most 30 per instance, mode 0600), settings and temporary files. Saving a
  configuration always creates a backup first and runs `frpc verify` on a temporary copy.
- The Skills are read-only: they never write configuration, never start or stop the service and never touch
  LaunchAgents. Saving and service control happen only in the panel, behind a confirmation dialog.
- Network access happens only during a connectivity check: one TCP connection to the frp server address from your own
  `frpc.toml`, one local port probe per tunnel, and one HTTP request to the public entry point. The public entry
  point has no default: set it in the panel or through `FRP_MANAGER_PUBLIC_URL`. The Skills run the check only when
  you ask about connectivity.
- No telemetry, no remote resources, no credentials in the package.

## Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `FRP_MANAGER_PLIST` | LaunchAgent plist path | `~/Library/LaunchAgents/local.multica.frpc.plist` |
| `FRP_MANAGER_LABEL` | launchd service label | the plist `Label`, otherwise `local.multica.frpc` |
| `FRP_MANAGER_BINARY` | frpc executable | parsed from the plist |
| `FRP_MANAGER_CONFIG` | frpc configuration file | parsed from the plist |
| `FRP_MANAGER_LOG` | frpc log file | parsed from the plist |
| `FRP_MANAGER_PUBLIC_URL` | public entry point used by the connectivity check | empty |
| `FRP_MANAGER_DATA_DIR` | backup and settings directory (Skills and `npm start` only) | the host-assigned plugin data directory |
| `PORT` | port used by `npm start` | 4399 |

The variables apply only while no instance registry exists, or when an instance does not register its own paths;
registered instances always resolve their paths from the registry.

## Compatibility note

MiniMax Code loads a valid root `plugin.json` in preference to `.minimax-plugin/plugin.json`. Installing this
package directly from this repository therefore gives you the two Skills only. The Mini App panel, the display name,
the icons, the category and the example queries are declared in `.minimax-plugin/plugin.json` and take effect only
when the package is installed as a MiniMax Code plugin, for example from the plugin directory or the packaged zip.

## Development

```bash
npm start                # start the local server that serves the panel
npm run check:roundtrip  # read-only round-trip check against a real configuration
```

The icons come from the built-in category icon pair (`icon.png` + `icon-dark.png`). `scripts/make-icon.mjs` is
disabled unless `FRP_MANAGER_ALLOW_ICON_OVERRIDE=1` is set.
