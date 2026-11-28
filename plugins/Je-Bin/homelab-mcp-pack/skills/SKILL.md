---
name: homelab-mcp-pack
description: Overview of the Homelab MCP Pack, which groups nine self-hosted homelab MCP servers - virtualisation, media, home automation, NAS, notifications, network inventory, download automation and torrents - behind one configurable MCP entry point. Use this when the user asks what the homelab pack can do, which upstream tool to call for a homelab task, or how the namespaced tool names are built.
---

# Homelab MCP Pack

One MCP entry point in front of nine self-hosted homelab servers. The pack
adds no policy of its own: it forwards each call to the upstream that owns it.

## What the pack is

The upstream servers are independent programs that each expose their own MCP
tools. A MiniMax Code plugin may declare at most eight MCP servers, and one of
the usual homelab servers is only reachable over a private HTTP address that
must not be written into a published package. The pack therefore runs one small
multiplexer, `server.mjs`, and reads the list of upstream servers from a
configuration file that the operator owns.

Nothing about the operator's infrastructure is compiled into the plugin. Every
host, port, key path, URL, and credential comes from the operator's own
configuration file.

## Tool naming

Upstream tools are exposed as `<server>__<tool>`:

- `proxmox__list_guests`
- `netalertx__get_all_devices`
- `homeassistant__ha_get_entity_state`
- `homeassistant-secondary__ha_get_entity_state`

The two Home Assistant instances keep distinct prefixes, so always check which
instance a tool belongs to before acting on a physical device.

The pack also publishes one tool of its own:

- `homelab_status` - reports, for every configured server, its transport,
  state, tool count, and the exact reason for any failure.

## Choosing a server

| The user wants to | Call |
| --- | --- |
| Manage virtual machines, containers, storage, backups | `proxmox__*` |
| Browse a media library, search a title, read watch history | `plex__*` |
| Control lights, sensors, scenes, automations, or edit YAML | `homeassistant__*` |
| Do the same at a second site | `homeassistant-secondary__*` |
| List NAS shares, inspect a file, read a system report | `qnap__*` |
| Send or read push notifications | `ntfy__*` |
| See network devices, open ports, topology, run a scan | `netalertx__*` |
| Manage series, movies, music, indexers, requests | `arrstack__*` |
| Manage torrents, peers, and transfers | `rusttorrent__*` |

For the full per-server reference - roles, tool lists, prerequisites, and
troubleshooting - read the `homelab-mcp-servers` Skill.

## How to work with the pack

1. Call `homelab_status` first when the user reports a missing server or a
   failure. It names the server and the reason.
2. Read the operator's configuration file when you need a host, a path, or a
   credential. Never guess one.
3. Call the upstream tool directly for the task. Do not re-implement an
   upstream's job in the conversation.
4. Confirm before any tool that changes infrastructure: guest power state,
   snapshots, backups, clones, migrations, library changes, device deletions,
   or network scans.

## Configuration

The operator's file is `config.json`, resolved from `$HOMELAB_MCP_CONFIG`,
then `$PLUGIN_DATA/config.json`, then
`~/.config/homelab-mcp-pack/config.json`, then the package directory. The
`homelab-mcp-config` Skill covers the file format, the environment variable
syntax, and the troubleshooting table.

## When the pack is not configured

The hub still starts and still answers `tools/list`. It publishes only
`homelab_status`, which reports that no configuration file was found and where
the operator is expected to put one. Do not treat that as an error to retry;
it is a setup step.
