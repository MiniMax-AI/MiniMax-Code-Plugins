# Linux Server Monitor

Monitor your Linux servers from MiniMax Code Desktop: **CPU, memory and IO usage**, plus **per-disk space usage** (`sda`, `sdb`, `sdc`, `vda`, `nvme0n1`, ...). Each server is sampled every 5 minutes into a local SQLite database and shown in a side-panel dashboard as line charts of the latest 100 points. Supports multiple servers, three card detail levels, 12 eye-friendly color themes named after NIO ET5T paint colors, character-by-character credential masking with click-to-reveal, and an optional 24/7 collector daemon that keeps sampling after MiniMax Code is closed.

> Version 1.0.0 · Platform: Windows 10/11 (MiniMax Code Desktop) · All data stays on the local machine

![Dashboard: stratosphere blue theme, full 3-level cards, two servers](docs/images/hero.png)

## Try it in MiniMax Code Desktop

Send this prompt in a conversation:

> 打开 Linux 服务器性能监控面板，看看各服务器的 CPU、内存和磁盘使用率

(English: "Open the Linux server performance monitor panel and check CPU, memory and disk usage for each server.")

**Expected result:** a `服务器性能监控` (Server Performance Monitor) status band appears above the composer. Click **打开监控面板** (Open monitor panel) to open the **Linux 服务器监控** (Linux Server Monitor) tab in the conversation side panel. After adding servers (or asking the agent to list the snapshot), each server appears as a card with its CPU / memory / IO charts, disk usage, thresholds and sampling time. You can also ask:

> Add a new Linux server to the performance monitor panel

and the agent will use the `save_server` tool to store the server (or you can fill in the **新增服务器** form in the panel).

## Screenshots

### 12 eye-friendly themes, one-click switch

The selected theme is synced to the current conversation window (panel, inputs, selects and the left chat area) so every host control stays readable. **All buttons keep a black background with white text in every theme.** Theme selection is persisted in the local database.

![Theme switching demo](docs/images/themes.gif)

Light theme example (Cloud White):

![Cloud White theme](docs/images/theme-cloud-white.png)

### Three card detail levels: 1 compact / 2 charts / 3 full

- **Level 1 – Compact:** one-line cards showing alias and current CPU / memory / IO values.
- **Level 2 – Charts:** alias, status tags and CPU + memory charts.
- **Level 3 – Full:** masked credentials, CPU / memory / IO charts, disk usage, thresholds, read/write rates, swap and sampling time.

The active level is marked with `●` on its button.

![Card level demo: full → charts → compact → full](docs/images/card-levels.gif)

### Credentials masked per character, revealed by clicking the eye

Host, port, username and password are rendered as one `*` per character in the cards. Clicking the eye button 👁 reveals the plaintext for 15 seconds (configurable), then masks it again automatically. When editing a server these fields are left blank; leaving them blank keeps the stored value.

![Click the eye to reveal and click again to mask (demo data)](docs/images/reveal.gif)

### Add or edit a server

Create or edit servers directly in the panel: alias, host/IP, port, username, password and CPU / memory / IO thresholds. You can **test the connection** before saving.

![Add server form](docs/images/add-server.png)

## Features

- **Remote collection:** a single SSH command collects CPU, memory, swap, IO read/write and disk usage; 5 s connect timeout, 8 s command timeout, at most 4 concurrent connections.
- **Schedule and history:** every 5 minutes (300 s) by default, stored in local SQLite, history kept for 30 days (adjustable); charts show the latest 100 points (about 8.3 hours).
- **Real time-axis charts:** SVG line charts use real timestamps; failed samples leave gaps instead of plotting zero. The Y axis adapts to the peak (5/10/20/25/50/100 steps).
- **Multi-server cards:** card width adapts between 280 and 560 px and wraps to multiple cards per row.
- **24/7 collector:** `collector.mjs` is a standalone daemon (single-instance lock, 15 s heartbeat, aligned to 5-minute boundaries). An optional Windows scheduled task starts it at boot under the SYSTEM account without a desktop login, so sampling continues after MiniMax Code is closed.
- **10-second burst sampling:** clicking **采集** (Sample) on a card samples immediately and then every 10 seconds until paused. This works only while the panel is open and does not change the 5-minute schedule.
- **Threshold alerts:** CPU / memory / IO default threshold 85%; disk ≥85% warning, ≥95% critical.
- **Collector status:** the panel shows whether the collector is online and its last heartbeat, with a **启动采集器** (Start collector) button when offline.
- **12 eye-friendly themes:** Cloud White, Star Gray, Deep Space Black, Stratosphere Blue (default), Sunbathe Yellow, First Light Kiss, Moonlight Silver, Distant Violet, Sunset Orange, Arctic Green, E-Drive Violet, Pearl Shell.
- **Credential security:** passwords are encrypted with AES-256-GCM before storage; `snapshot` returns only masked values and plaintext is read one field at a time on demand.

## Requirements and supported platforms

- **Client:** Windows 10/11 with MiniMax Code Desktop (uses Windows PowerShell scheduled tasks, `MachineGuid`, and `C:\ProgramData`). The UI is currently in Simplified Chinese.
- **Runtime:** a `node` executable on PATH, **Node.js ≥ 22.5** (Node.js 24 LTS recommended; the built-in `node:sqlite` module is required). No `npm install` is needed at runtime: `ssh2` is bundled into `server/ssh-bundle.mjs`.
- **Target servers:** Linux machines reachable over SSH with **password authentication enabled** (`PasswordAuthentication yes`); SSH key authentication is not supported yet. Each target needs `sh`, `/proc/stat`, `/proc/meminfo`, `/proc/diskstats` and `df`.
- **Accounts and paid services:** none required beyond SSH credentials for your own servers. The plugin itself has no sign-up, subscription or paid tier.

## Installation

1. Install and enable **Linux Server Monitor** from the MiniMax Code plugin marketplace (after acceptance), or copy the plugin folder to `%USERPROFILE%\.minimax\plugins\linux-server-monitor\` for a local install. For development, load this folder with the Desktop `extension preview` action.
2. After enabling, the **服务器性能监控** entry band appears above the composer. Click **打开监控面板** to open the side-panel dashboard.
3. Add your first server in the panel: click **新增服务器**, fill in alias, host/IP, port (default 22), username and password, adjust thresholds if needed, optionally click **测试连接**, then **保存**.
4. Optional 24/7 sampling: in an elevated PowerShell, run

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\server\install-task.ps1
   # If node is not found by the host, pass it explicitly:
   powershell -ExecutionPolicy Bypass -File .\server\install-task.ps1 -NodePath "C:\Program Files\nodejs\node.exe"
   ```

   This registers the scheduled task `MiniMaxLinuxServerMonitor`, which runs `collector.mjs` at startup under SYSTEM. To remove the task while keeping history, run `.\server\uninstall-task.ps1`.

Without the scheduled task, the panel shows the collector as offline when it is not running; click **启动采集器** to start it as a standalone process for the current user.

## Extension capabilities and outbound network

This is a MiniMax Code Desktop Extension (`.minimax-plugin/plugin.json` + `hooks/hooks.json` with module `hooks/register.tsx`):

- Adds a status band above the composer and a side-panel tab (`ctx.ui.open`) that renders the dashboard, forms and SVG charts.
- Calls `ctx.theme.set` when the user switches themes, so host controls in the current conversation window stay readable.
- Persists panel state in the extension state store; the durable state (servers, samples, settings) lives in local SQLite.
- **No `ctx.http.fetch` calls. The extension frontend makes no network requests at all.**

All network traffic originates from the bundled local processes below and goes **only** to Linux servers configured by the user:

- **MCP server `linuxmonitor`** (`monitor.mcp.json`, stdio): command `node`, args `./server/monitor-server.mjs`. It reads and writes local SQLite, tests SSH connections, samples on demand and can start the collector.
- **Collector daemon** (`server/collector.mjs`): schedules samples every 5 minutes and writes history; started by the panel or the Windows scheduled task.

Both open outbound **SSH connections over TCP to the host and port stored for each server** (default port 22), using the bundled `ssh2` client. The sampling command runs POSIX `sh` and `awk` only and reads `/proc/stat`, `/proc/meminfo`, `/proc/diskstats` and `df -P -k`; the connection test runs `echo lsm-ok; uname -sr`. No files are uploaded to or installed on the target, and the plugin never writes to the target server. There are no other outbound destinations, no telemetry, no analytics, and no data sent to MiniMax or any third party.

## Data and privacy

- **Local storage:** data lives in `C:\ProgramData\MiniMaxLinuxMonitor\` (override with the `LSM_DATA_DIR` environment variable; set it consistently for both the MCP server and the collector):
  - `monitor.db` – SQLite database (WAL) with the `servers` configuration table and the `samples` history table
  - `collector.lock` – single-instance lock containing the PID
  - `collector.log` – collector log (failure reasons, etc.)
- **Password encryption:** passwords are encrypted with AES-256-GCM using a key derived from the local Windows `MachineGuid`. Moving the data directory to another machine makes old passwords undecryptable; re-enter them.
- **Masked output:** the `snapshot` MCP tool returns only masked fields (`*` per character). Plaintext is returned only by `reveal_field`, which the UI calls for one field when the eye button is clicked. The MCP server never prints passwords to stdout.
- **Permissions:** `install-task.ps1` tightens the data directory ACL to SYSTEM, Administrators and the current user.
- **Screenshots and GIFs in this README use demo data:** aliases `web-01` and `db-01`; the reveal demo uses RFC 5737 documentation host `192.0.2.10` with user `monitor` and a fake password. No real server details are shown.

## Bundled MCP server

`monitor.mcp.json` declares one stdio MCP server named `linuxmonitor` with 12 tools:

| Tool | Description |
| --- | --- |
| `snapshot` | Full dashboard snapshot: settings, collector status, masked fields per server, latest values and the latest 100 sample points |
| `reveal_field` | Return one plaintext sensitive field for a server (called when the eye is clicked) |
| `save_server` | Add or update a server (blank password or blank fields on update keep stored values) |
| `delete_server` | Delete a server and all of its history |
| `set_enabled` | Enable or disable scheduled sampling for a server |
| `test_connection` | Test an SSH connection (saved server id or raw form fields) |
| `sample_now` | Sample immediately and store history: by `id`, `ids`, or all enabled servers |
| `set_settings` | Change theme, retention days, sampling interval or reveal timeout |
| `start_collector` | Start the collector as a standalone process if it is not running |
| `collector_status` | Collector online status, last heartbeat and log tail |
| `clear_history` | Clear history for one or all servers |
| `export_csv` | Export one server's history as CSV and return the file path |

## How metrics are collected

| Metric | Source and formula |
| --- | --- |
| CPU usage | Two reads of `/proc/stat` 1 s apart: `1 - Δ(idle+iowait) / Δtotal` |
| Memory usage | `1 - MemAvailable / MemTotal` (falls back to `MemFree+Buffers+Cached`); swap is stored too |
| IO usage | `/proc/diskstats` whole-disk `io_ticks` (ms) delta ÷ window duration ÷ disk count → `%util`; read/write KB/s are also stored |
| Disk usage | `df -P -k`, grouped by whole-disk device (`/dev/sda1`→`sda`, `/dev/nvme0n1p1`→`nvme0n1`); the highest Capacity % among partitions of the same disk is stored in `samples.disks` (JSON) |

- Failures (timeout, auth error, parse error) are stored with `ok=0` and an error reason; charts break at that point instead of plotting zero.
- Card disk area: when `sda`/`sdb`/`sdc` exist they are shown as `磁盘 sda/sdb/sdc` (missing ones show `--`); otherwise only the disks that actually exist are shown (for example `vda`, `nvme0n1`).
- Settings and limits: `cpuThreshold` / `memThreshold` / `ioThreshold` (1–100, default 85); `intervalSec` (30–86400, default 300); `retentionDays` (1–3650, default 30); `revealTimeoutSec` (3–600, default 15).

## Themes

Theme names follow NIO ET5T official exterior/interior color names (NIO does not publish official color codes; the HEX values are approximations sampled from screen):

| Name | Theme ID | Light/Dark |
| --- | --- | --- |
| Cloud White | `cloud-white` | Light |
| Star Gray | `star-gray` | Light |
| Deep Space Black | `deep-space-black` | Dark |
| Stratosphere Blue | `stratosphere-blue` | Dark (default) |
| Sunbathe Yellow | `sunbathe-yellow` | Light |
| First Light Kiss | `first-light-kiss` | Light |
| Moonlight Silver | `moonlight-silver` | Light |
| Distant Violet | `distant-violet` | Dark |
| Sunset Orange | `sunset-orange` | Light |
| Arctic Green | `arctic-green` | Dark |
| E-Drive Violet | `e-drive-violet` | Dark |
| Pearl Shell | `pearl-shell` | Light |

## Package layout

```
.minimax-plugin/plugin.json   Extension manifest (declares hooks and mcpServers)
monitor.mcp.json              Bundled stdio MCP server: linuxmonitor
icon.png                      Plugin icon
hooks/hooks.json              Hook entry configuration (modules: ./register.tsx)
hooks/register.tsx            Status band + side-panel dashboard
hooks/themes.ts               12 themes and host theme anchor mapping
hooks/chart.ts                SVG line chart (latest 100 points, real time axis)
hooks/state.ts                Panel state definitions
hooks/types.ts                Frontend types
hooks/register.test.tsx       Extension host tests (extension test)
server/monitor-server.mjs     MCP server: SQLite access, connection test, sampling, collector start
server/collector.mjs          24/7 collector daemon (lock + heartbeat + 5-minute alignment)
server/ssh-bundle.mjs         Single-file bundle of ssh2 (no node_modules required)
server/lib/db.mjs             SQLite schema, queries, password encryption
server/lib/ssh.mjs            ssh2 connection and command execution
server/lib/collect.mjs        POSIX sh collection script and parser
server/lib/crypto.mjs         AES-256-GCM using MachineGuid-derived key
server/lib/paths.mjs          Data directory resolution
server/install-task.ps1       Register the Windows scheduled task
server/uninstall-task.ps1     Remove the scheduled task
docs/images/                  README screenshots and GIF demos
```

## Development and testing

- Run `extension test` against this folder to execute `hooks/register.test.tsx` in the Desktop Extension host (6 tests: masking and reveal, add form save, three card levels, 10-second burst sampling, chart scaling/gaps, empty and offline states).
- Run `extension preview` against this folder to load the extension in a conversation and verify the band, panel, themes and charts.

## Known limitations

- Target Linux servers must use SSH **password** authentication; SSH keys are not supported yet.
- Client is Windows-only (PowerShell scheduled task, `MachineGuid`, `C:\ProgramData`); the MCP server requires Node.js ≥ 22.5.
- The 10-second burst sampling from a card's **采集** button works only while the panel/session is active; after closing it, the collector resumes 5-minute sampling.
- Switching theme also updates the host theme of the current conversation window (including the left chat area) so host controls remain readable in every theme.
- The data directory is designed for a single local user; there is no multi-user isolation or remote access interface.
- UI copy is Simplified Chinese in this version.
- Third-party component distributed with the package: `ssh2` (MIT license, bundled into `server/ssh-bundle.mjs`; `cpu-features` / `sshcrypto` are optional external dependencies not required at runtime).

## License

Apache-2.0. See [LICENSE](LICENSE).
