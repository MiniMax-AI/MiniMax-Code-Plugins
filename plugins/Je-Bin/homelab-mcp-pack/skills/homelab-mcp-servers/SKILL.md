---
name: homelab-mcp-servers
description: Reference for the nine homelab MCP servers grouped by the Homelab MCP Pack - what each server does, which tools it exposes, how it is reached, its prerequisites, and how to troubleshoot it. Use this when the user asks what a homelab server can do, which tools belong to which service, how to reach a specific appliance, or why a specific upstream failed.
---

# The nine homelab servers

The pack exposes every upstream tool under the name `<server>__<tool>`, for
example `proxmox__list_guests` or `netalertx__get_all_devices`. The `homelab_status`
tool lists the servers that are currently connected.

Tool counts below are what a full installation of each upstream exposes.

## 1. proxmox

**Role.** The Proxmox VE control plane: guests, nodes, storage, snapshots, and backups.

**Reach.** `stdio` over SSH to the container that hosts the Proxmox MCP server.

**Prerequisites.** An SSH key authorised on the target, `BatchMode=yes` so the connection never waits for an interactive prompt, and a Proxmox API token with the permissions the server needs.

**Tools (21).** `get_version`, `get_cluster_status`, `list_resources`, `list_nodes`, `get_node_status`, `list_storage`, `list_storage_content`, `list_guests`, `get_guest_status`, `get_guest_config`, `list_snapshots`, `list_tasks`, `get_task_status`, `get_next_vmid`, `start_guest`, `shutdown_guest`, `reboot_guest`, `clone_guest`, `create_snapshot`, `backup_guest`, `migrate_guest`.

**Caution.** `start_guest`, `shutdown_guest`, `reboot_guest`, `clone_guest`, `backup_guest`, and `migrate_guest` change running infrastructure. Confirm the target VMID and node before calling them.

**Troubleshooting.** `Permission denied (publickey)` means the wrong key or the wrong remote account. `PVEAuditor`-style API errors usually mean the token in the remote `.env` expired.

## 2. plex

**Role.** The Plex media server: libraries, search, playback state, playlists, and watch history.

**Reach.** `stdio` over SSH; the upstream reads its own Plex URL and token from a remote `.env` file.

**Prerequisites.** A reachable Plex URL, a valid `X-Plex-Token`, and the Plex server running.

**Tools (24).** `list_libraries`, `list_media`, `library_changes`, `search`, `get_item`, `get_extras`, `get_children`, `person_credits`, `library_stats`, `similar_items`, `random_pick`, `get_watchlist`, `continue_watching`, `watch_history`, `now_playing`, `list_users`, `set_watched`, `rate_item`, `manage_playlist`, `manage_collection`, `manage_watchlist`, `scan_library`, `tautulli_stats`, `tautulli_history`.

**Troubleshooting.** An empty `list_libraries` usually means the token is valid but the Plex URL points at a different server. `scan_library` returns nothing when the Plex server is offline.

## 3. homeassistant

**Role.** The primary Home Assistant instance: entities, areas, automations, scripts, and configuration files.

**Reach.** `stdio` over SSH; the upstream mints a short-lived token at start-up.

**Prerequisites.** Home Assistant running, the MCP server deployed on the target, and an account with a long-lived access token.

**Tools (84).** Covers the entity and state surface (`ha_get_*`, `ha_list_*`, `ha_set_*`), configuration files and YAML (`ha_config_get_*`, `ha_config_set_*`, `ha_config_remove_*`), areas and floors, automations, scripts, scenes, and helpers, services and calls, device registry, calendar and weather, camera images, and application management.

**Troubleshooting.** A tool timeout on start-up usually means the token was minted before Home Assistant finished loading. Restart the session rather than retrying the call.

## 4. homeassistant-secondary

**Role.** A second, off-site Home Assistant instance.

**Reach.** `stdio` over SSH to a different host, often behind a different network, with `ServerAliveInterval=30` to keep the tunnel open.

**Prerequisites.** Same as the primary instance, plus an SSH key that the off-site machine accepts and a `BatchMode` login that does not prompt.

**Tools (84).** The same surface as the primary instance.

**Troubleshooting.** `upstream exited (code=255)` on start-up usually means the off-site host is unreachable or asleep. `homeassistant-secondary__` and `homeassistant__` names are distinct: always check which instance a tool belongs to before acting on a real device.

## 5. qnap

**Role.** The QNAP NAS: shares, directory listings, file details, and a system report.

**Reach.** `stdio` over SSH to the container that hosts the QNAP MCP server, which talks to the NAS itself.

**Prerequisites.** The NAS reachable from that container, and QTS credentials that the server renews automatically.

**Tools (4).** `qnap-connect`, `qnap-report`, `qnap-dir`, `qnap-file-info`.

**Troubleshooting.** `qnap-connect` failing means the NAS refused the login. `qnap-dir` on a missing path returns an empty listing rather than an error, so confirm the share name with `qnap-report` first.

## 6. ntfy

**Role.** ntfy push notifications: publish to a topic and read the cached feed.

**Reach.** `stdio` over SSH; the topic and access token come from a remote `.env`.

**Prerequisites.** The ntfy server running and the topic name and token set in the remote environment.

**Tools (2).** `ntfy_me`, `ntfy_me_fetch`.

**Troubleshooting.** Publishing succeeds but the phone never shows it: check the topic subscription on the device, not the server. `ntfy_me_fetch` returns cached messages only, so an empty result may simply mean nothing was published yet.

## 7. netalertx

**Role.** Network inventory and monitoring: discovered devices, topology, open ports, scans, and wake-on-lan.

**Reach.** `sse` over HTTPS to the NetAlertX MCP bridge, authenticated with a bearer token.

**Prerequisites.** The bridge exposed over HTTPS, a valid API token in the `Authorization` header, and NetAlertX itself able to reach the network it monitors.

**Tools (73).** Device inventory (`get_all_devices`, `get_device_info`, `update_device`, `delete_device`, `set_device_alias`, `get_latest_device`, `get_favorite_devices`, `list_devices_by_status_api`, `search_devices_api`), history and totals, open ports, network topology, diagnostics (`perform_traceroute`, `run_speedtest`, `run_nslookup`, `run_nmap_scan`, `get_internet_info`, `get_network_interfaces`), scan control (`trigger_network_scan`, `pause_scan_scheduler`, `resume_scan_scheduler`), events and sessions, notifications, settings, and plugin management.

**Caution.** `delete_devices`, `delete_device_events`, `dbquery_write`, `dbquery_update`, and `dbquery_delete` modify or remove inventory data. `run_nmap_scan` puts traffic on the network. Confirm before running either.

**Troubleshooting.** `SSE endpoint returned HTTP 401` means the bearer token expired; refresh it in the environment file. A device that disappears from the inventory is often a change in how it presents its MAC address rather than a real removal.

## 8. arrstack

**Role.** The Arr family: Sonarr, Radarr, Lidarr, Prowlarr, and Seerr.

**Reach.** `stdio` over SSH; the upstream reads its configuration from a remote TOML file and environment file.

**Prerequisites.** The Arr applications running, and the MCP server configured with each instance URL and API key.

**Tools (59).** Per-application series, queue, quality profile, custom format, tag, and search operations, for example `sonarr_list_series`, `sonarr_queue`, `sonarr_search_missing`, `radarr_*`, `lidarr_*`, `prowlarr_*`, and `seerr_*`.

**Caution.** Add, remove, and delete operations change a media library. The upstream can be configured to refuse destructive tools entirely.

**Troubleshooting.** A single application missing while the others respond means that instance's URL or API key is wrong, not that the MCP server is down.

## 9. rusttorrent

**Role.** The BitTorrent client: torrent list, progress, peers, files, and transfer limits.

**Reach.** `stdio` over SSH to the container running the custom server.

**Prerequisites.** The BitTorrent daemon running and reachable from the container, with the client configured in the remote environment file.

**Tools (10).** `rtbit_global_stats`, `rtbit_list_torrents`, `rtbit_get_torrent`, `rtbit_torrent_stats`, `rtbit_peer_stats`, `rtbit_torrent_files`, `rtbit_limits`, `rtbit_pause`, `rtbit_start`, `rtbit_add_magnet`.

**Troubleshooting.** `rtbit_global_stats` reporting zero peers means the daemon is up but not connected to the swarm. Adding a magnet does not start the transfer; call `rtbit_start` afterwards.

## Choosing the right server

| Need | Server |
| --- | --- |
| Virtual machines, containers, backups, storage | `proxmox` |
| Media library, search, watch history | `plex` |
| Lights, sensors, scenes, automations, YAML | `homeassistant` |
| The same, at a second site | `homeassistant-secondary` |
| NAS shares and files | `qnap` |
| Push notifications | `ntfy` |
| Network devices, ports, topology, scans | `netalertx` |
| Series, movies, music, indexers, requests | `arrstack` |
| Torrents, peers, transfers | `rusttorrent` |

## General rules

- Call `homelab_status` before diagnosing a failure; it names the server and the reason.
- Every upstream tool is read-only or mutating according to its own server. The pack adds no policy of its own.
- The pack never invents a host or a credential. If a value is missing, ask the operator or read it from their configuration file.
