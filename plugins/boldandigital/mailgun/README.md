# Mailgun

Send transactional email through the Mailgun HTTP API and read what happened to it afterwards,
without a dashboard tab or a curl command.

## What it solves

Mailgun's API is small but awkward to use from a conversation: two regional endpoints, basic auth
with the literal user name `api`, form-encoded arrays for recipients, and separate endpoints for
events, domain state and counters. This plugin wraps all of it as six MCP tools plus two Skills, one
for sending and reading, one for rendering the result as a widget.

## Example prompt

```text
Show Mailgun delivery and open events for a sending account over the last 7 days.
```

Expected result: the tools return per-day delivered, opened, clicked and failed counters plus recent
delivery events, the plugin answers in text, and — when several day buckets or accounts are involved
— the visualizer renders a themed dashboard with four KPI counts, a daily chart, an account
comparison and clickable failure rows.

A second example prompt:

```text
Check whether the sending domain's SPF and DKIM records are still valid.
```

## Requirements

- Node.js 18 or newer on `PATH` (the MCP server is plain Node with no dependencies).
- A Mailgun account and at least one verified sending domain. Mailgun is a paid service; this plugin
  only calls its API and does not include an account.
- An API key with sending permission, stored locally as described below.

## Configuration

The plugin never ships credentials. It reads two files from its data directory, which defaults to
`~/.minimax/mailgun` and can be overridden with the `MAILGUN_DATA_DIR` environment variable:

```text
accounts.json   the account list, no secrets
keys.json       one API key per account id, file mode 0600
```

`accounts.json`:

```json
{
  "accounts": [
    {
      "id": "primary",
      "label": "Primary",
      "domain": "mg.example.com",
      "region": "us",
      "from": "contact@example.com",
      "senderName": "Support"
    }
  ],
  "defaultAccount": "primary"
}
```

`keys.json` maps each account id to its Mailgun API key:

```json
{ "primary": "<your mailgun api key>" }
```

`region` selects the endpoint: `us` for `api.mailgun.net`, `eu` for `api.eu.mailgun.net`. The tools
report when a key is missing or rejected; they never print a key.

## Tools

| Tool | Purpose |
|---|---|
| `mailgun_list_accounts` | Configured accounts, domains, regions and whether a key is stored |
| `mailgun_send` | Send one message with open and click tracking; real mail, needs user confirmation |
| `mailgun_list_events` | Delivery and engagement events, by type, recipient or message id |
| `mailgun_domain_status` | Domain state and its sending and receiving DNS records |
| `mailgun_domain_stats` | Delivered, opened, clicked and failed counters over a duration |
| `mailgun_check` | Verify each stored key authenticates and lists its domain |

## Skills

- `mailgun-sending` — the sending and reading workflow, including the confirmation rule before any
  real send.
- `mailgun-sending-visualizer` — renders the tool result as a `mavis.widget.v1` widget: a
  deliverability dashboard or a domain health inspector. It reads only the JSON the tools returned,
  never sends mail, and its bundled `references/genui-widget/` foundation is forked from MiniMax's
  GenUI authoring material, recorded in `genui.json`.

## Network and data

- Outbound requests go only to `https://api.mailgun.net` or `https://api.eu.mailgun.net`.
- Message content, recipients, From addresses and tags are sent to Mailgun because that is the point
  of the plugin. Delivery events, domain state and counters come back.
- API keys stay in the local `keys.json` file and are never placed in tool arguments, tool output,
  widget data or logs.
- No telemetry, no analytics endpoint, no third-party service besides Mailgun.

## Platforms

Any platform where MiniMax Code runs and Node.js is on `PATH`: macOS, Windows and Linux. The MCP
entry sets a `PATH` covering common Node locations; if Node lives elsewhere, adjust that `PATH`
value.

## Installing directly from this repository

This package carries two manifests. MiniMax Code reads the root `plugin.json` (Agent Plugins 1.0)
when the package is installed from this repository, so the Skills and the MCP server load. The
`displayName`, icon, category and example queries live only in `.minimax-plugin/plugin.json`, so
they apply when the package is installed through the MiniMax manifest path, not through the root
one. Capability behavior is the same either way.

## License

Apache-2.0. See `LICENSE`.
