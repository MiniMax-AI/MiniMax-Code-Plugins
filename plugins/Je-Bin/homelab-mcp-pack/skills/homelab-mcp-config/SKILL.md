---
name: homelab-mcp-config
description: Configure the Homelab MCP Pack - create or edit the operator-owned config.json that maps each upstream homelab MCP server to its command, host, key path, URL, and credential environment variable. Use this when the pack reports no upstream servers, when a server fails to connect, when the user asks how to add or change a homelab server, or when the user asks which environment variables carry their credentials.
---

# Configure the Homelab MCP Pack

The pack ships no host, port, key path, URL, or credential. Every upstream is
described by a JSON file that the operator owns and keeps outside version
control.

## Where the configuration lives

The hub reads the first file it finds:

1. `$HOMELAB_MCP_CONFIG` — explicit path, highest priority.
2. `$PLUGIN_DATA/config.json` — the per-plugin data directory, when the host provides one.
3. `~/.config/homelab-mcp-pack/config.json` — recommended location.
4. `<package root>/config.json` — convenient for a local checkout.
5. `<package root>/config.json` — last resort.

`~/.config/homelab-mcp-pack/config.json` is the recommended location: it
survives a plugin update and keeps operator data out of the package.

## First-time setup

1. Copy `config.example.json` to `~/.config/homelab-mcp-pack/config.json`.
2. Replace every placeholder with the operator's own value.
3. Put every credential in an environment variable, never in the file.
4. Call the `homelab_status` tool to confirm each server connects.

## File shape

```json
{
  "mcpServers": {
    "<server-name>": {
      "type": "stdio",
      "command": "ssh",
      "args": ["-i", "~/.ssh/id_ed25519_example", "-o", "BatchMode=yes", "user@192.0.2.10", "/path/to/server"],
      "description": "What this server does."
    }
  }
}
```

- `type` is `stdio`, `sse`, or `streamable-http`.
- `stdio` takes `command`, optional `args`, optional `env`, optional `cwd`, optional `timeoutMs`.
- `sse` and `streamable-http` take `url`, optional `headers`, optional `timeoutMs`.
- `enabled: false` keeps an entry in the file but skips it at start-up.
- `description` is optional and is echoed in the tool descriptions.

## Environment variables

Any string in the file may reference the environment:

- `${NAME}` — required. The hub refuses to start that server when the variable is unset, and reports the missing name.
- `${NAME:-fallback}` — optional, with a default.
- `~` at the start of a path expands to the operator's home directory.

Keep credentials out of the file:

```json
"headers": {
  "Authorization": "Bearer ${NETALERTX_TOKEN}"
}
```

Export `NETALERTX_TOKEN` in the shell that launches MiniMax Code, or in the
service unit that runs it. The pack never writes a credential to disk and
never logs a header value.

## Adding a server

1. Add an entry under `mcpServers` with a unique, lowercase name.
2. Name it for the role, not the host: `proxmox`, `homeassistant`, `netalertx`.
3. Call `homelab_status`. The new server appears with its tool count or with the exact reason it failed.
4. Call one of its tools to confirm end-to-end behaviour.

## Removing a server

Delete the entry from the file and restart the session. The hub reconnects on
the next `tools/list` call.

## Troubleshooting

Call `homelab_status` first. It reports, for every server: transport, state,
tool count, and the failure reason.

| Symptom | Cause | Fix |
| --- | --- | --- |
| `no configuration file found` | No `config.json` in any search location | Copy `config.example.json` and edit it |
| `environment variable X is not set` | A `${X}` reference has no value | Export `X`, or use `${X:-default}` |
| `cannot start "ssh"` | `ssh` is not on PATH | Install OpenSSH, or use an absolute path to the executable |
| `upstream exited (code=255)` | SSH refused the connection | Check the host, the user, and the key |
| `Permission denied (publickey)` | Wrong key or wrong remote user | Check `-i`, `IdentitiesOnly=yes`, and the account |
| `SSE endpoint returned HTTP 401` | Missing or expired bearer token | Refresh the token and restart the session |
| `timed out waiting for the SSE endpoint` | Wrong URL or the server needs a fresh session | Confirm the URL path and restart the session |
| Server connects but exposes 0 tools | The upstream answered `tools/list` with an empty list | Check the upstream's own logs and configuration |

## Safety

- The pack calls `homelab_status` before anything else when a user reports a
  missing server; never guess a host or a path.
- Never write a real host, IP, key path, or credential into the package, a
  Skill, or a pull request.
