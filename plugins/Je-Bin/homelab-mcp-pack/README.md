# Homelab MCP Pack

One installable MiniMax Code plugin that puts nine self-hosted homelab MCP
servers behind a single, configurable MCP entry point.

| Upstream | Role |
| --- | --- |
| `proxmox` | Proxmox VE: guests, nodes, storage, snapshots, backups |
| `plex` | Plex: libraries, search, playback, watch history |
| `homeassistant` | Home Assistant: entities, automations, configuration files |
| `homeassistant-secondary` | A second, off-site Home Assistant instance |
| `qnap` | QNAP NAS: shares, directory listings, file details |
| `ntfy` | ntfy: push notifications and the cached topic feed |
| `netalertx` | Network inventory: devices, topology, open ports, scans |
| `arrstack` | Sonarr, Radarr, Lidarr, Prowlarr, Seerr |
| `rusttorrent` | BitTorrent client: torrents, peers, transfers |

The nine servers are independent programs that each publish their own MCP
tools. Two constraints make a plain nine-entry manifest unusable: a MiniMax
Code plugin may declare at most **eight** MCP servers, and one of the usual
homelab servers is reachable only over a private HTTP address that must never
appear in a published package.

This plugin therefore ships a small dependency-free multiplexer. It exposes
**one** MCP server, `homelab-mcp-pack`, which reads the list of upstreams from
a configuration file the operator owns and forwards each call to the right
upstream.

## Try it

```text
List the Proxmox guests and their resource usage.
```

```text
Which devices does NetAlertX see on the local network, and which ones are
new since yesterday?
```

```text
Show me the Sonarr queue and anything with an error.
```

The expected result is a plain answer, built from the real upstream data. The
first request may take a few seconds while the hub connects to each upstream.

## Tool naming

Upstream tools are exposed as `<server>__<tool>`:

```text
proxmox__list_guests
netalertx__get_all_devices
homeassistant__ha_get_entity_state
homeassistant-secondary__ha_get_entity_state
```

The two Home Assistant instances keep distinct prefixes. Always check which
instance a tool belongs to before acting on a physical device.

The plugin also publishes one tool of its own:

```text
homelab_status
```

It reports, for every configured server, its transport, state, tool count, and
the exact reason for any failure. Call it first whenever something does not
work.

## Configuration

The plugin contains **no** host, port, key path, URL, or credential. Each
operator describes their own infrastructure in a JSON file.

Copy `config.example.json` to `config.json` and edit it, or point the
`HOMELAB_MCP_CONFIG` environment variable at your own file. The hub reads the
first file it finds:

1. `$HOMELAB_MCP_CONFIG`
2. `$PLUGIN_DATA/config.json`
3. `~/.config/homelab-mcp-pack/config.json`
4. `<package directory>/config.json`

```json
{
  "mcpServers": {
    "proxmox": {
      "type": "stdio",
      "command": "ssh",
      "args": [
        "-i",
        "~/.ssh/id_ed25519_proxmox",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "BatchMode=yes",
        "root@192.0.2.10",
        "/opt/mcp/servers/proxmox-mcp/.venv/bin/proxmox-mcp"
      ],
      "description": "Proxmox VE control plane."
    }
  }
}
```

- `type` is `stdio`, `sse`, or `streamable-http`.
- `stdio` takes `command`, optional `args`, `env`, `cwd`, and `timeoutMs`.
- `sse` and `streamable-http` take `url`, optional `headers`, and `timeoutMs`.
- `enabled: false` keeps an entry in the file but skips it at start-up.
- `description` is optional and is shown in the tool descriptions.

### Credentials

Keep every credential in an environment variable. Any string in the file may
reference the environment:

- `${NAME}` - required. The hub refuses to start that upstream when the
  variable is unset, and names the missing variable.
- `${NAME:-fallback}` - optional, with a default.
- `~` at the start of a path expands to the operator's home directory.

```json
"headers": {
  "Authorization": "Bearer ${NETALERTX_TOKEN}"
}
```

Export the variable in the shell that launches MiniMax Code, or in the
service unit that runs it. The plugin never writes a credential to disk and
never logs a header value.

## Requirements

- **Node.js 22 or newer** on the machine that runs MiniMax Code. The hub is
  plain ESM with no dependencies and no install step.
- **OpenSSH** on the `PATH` for any upstream reached over `ssh`.
- The upstream MCP servers themselves, already deployed and reachable. This
  plugin does not deploy them.
- Accounts and credentials for each upstream, owned by you. The plugin never
  creates or stores them.

Supported platforms: Linux, macOS, and Windows, wherever Node.js 22+ and the
operator's upstream tools run. The plugin itself performs no platform-specific
operation.

## Network destinations and data handled

All destinations are operator-defined. The plugin adds no destination of its
own and makes no outbound request other than the ones the operator configured:

- `stdio` upstreams are child processes the operator names. A typical
  deployment runs them over `ssh`, so traffic travels to that SSH host.
- `sse` and `streamable-http` upstreams are the URLs the operator names,
  including their `Authorization` headers.

The hub reads the operator's configuration file and passes the operator's
credentials to those upstreams. It does not log credentials, does not cache
upstream data on disk, and sends no telemetry anywhere.

## Skills

| Skill | Use it for |
| --- | --- |
| `homelab-mcp-pack` | Overview: what the pack exposes and which upstream to call |
| `homelab-mcp-config` | Writing the configuration file, environment variables, troubleshooting |
| `homelab-mcp-servers` | Per-server reference: role, tools, prerequisites, troubleshooting |

## Compatibility note

This package ships two manifests:

- `plugin.json` and `mcp.json` at the package root are the portable Agent
  Plugins 1.0 manifest and the MCP server list. They are what a client reads
  when the package is installed from this repository, and they are what the
  repository validator checks.
- `.minimax-plugin/plugin.json` is the MiniMax Code manifest. It carries the
  display name, the icon and dark icon, the category, and the example
  queries.

MiniMax Code reads the root `plugin.json` when both are present, so a package
installed straight from this repository gets the Skills and the MCP server.
The icon, the category, and the example queries apply only through the
MiniMax manifest.

## Layout

```text
homelab-mcp-pack/
├── plugin.json             # portable Agent Plugins 1.0 manifest
├── mcp.json                # the single MCP entry point
├── .minimax-plugin/
│   └── plugin.json         # MiniMax Code manifest: icon, category, example queries
├── servers.mcp.json        # the same MCP entry point in MiniMax manifest format
├── server.mjs              # the multiplexer
├── config.mjs              # configuration loading and variable expansion
├── config.example.json     # annotated template, placeholders only
├── skills/                 # the Skills
├── fixtures/               # mock upstream used by the self-test
├── test/                   # offline self-test and package validation
└── icon.png, icon-dark.png
```

Run the offline self-test, which starts the hub against a local mock upstream
and asserts on tool aggregation, routing, and error handling:

```bash
node test/selftest.test.mjs
```

Run the package validation, which checks the manifest, the declared
capabilities, the path rules, and the absence of any credential:

```bash
node test/validate-package.mjs
```

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `no configuration file found` | No `config.json` in any search location | Copy `config.example.json` and edit it |
| `environment variable X is not set` | A `${X}` reference has no value | Export `X`, or use `${X:-default}` |
| `cannot start "ssh"` | `ssh` is not on `PATH` | Install OpenSSH |
| `upstream exited (code=255)` | SSH refused the connection | Check host, user, and key |
| `Permission denied (publickey)` | Wrong key or wrong remote account | Check `-i`, `IdentitiesOnly=yes`, and the account |
| `SSE endpoint returned HTTP 401` | Missing or expired bearer token | Refresh the token, restart the session |
| Server connects but exposes 0 tools | The upstream returned an empty tool list | Check the upstream's own logs |

`homelab_status` reports the same information per server, at runtime.

## Security notes

- The plugin ships no credential and no private endpoint. Real values live only
  in the operator's own configuration file and environment.
- Credentials belong in environment variables, never in the configuration file
  and never in version control. `config.json` is git-ignored by this package.
- The multiplexer forwards calls; it adds no authorization of its own. Reach
  and permissions are exactly those of the upstream the operator configured.
- Several upstream tools change state: guest power operations, snapshots,
  backups, clones, migrations, media library edits, device deletions, and
  network scans. Confirm the target before calling them.

## License

Apache-2.0. See [LICENSE](LICENSE).
