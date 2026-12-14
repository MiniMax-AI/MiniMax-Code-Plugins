---
name: mailgun-sending
description: Send transactional email through Mailgun and read its delivery data. Use when the user asks to send a Mailgun message, check whether a Mailgun email was delivered, opened or clicked, inspect a sending domain's DNS state, or read Mailgun counters. Never send without an explicit confirmation of recipient, account and content.
---

# Mailgun sending

The `mailgun` MCP server owns three sending accounts. Read them with
`mailgun_list_accounts` before choosing one: it returns the label, sending domain,
region, From address and whether a key is stored, never the key itself.

## Sending

1. Confirm the account, the From address, the exact recipients, the subject and the body
   with the user before the call. Sending is externally visible and cannot be undone.
2. Call `mailgun_send` with the confirmed values. Open and click tracking are on unless
   the user asks otherwise.
3. Report the returned Mailgun message id and the account used.

For a campaign or a list of recipients, prepare the message and the recipient count first,
state them, and send only after the user confirms that exact set.

## Reading

- `mailgun_list_events` with event types such as delivered, opened, clicked or failed, and
  optionally a recipient or message id.
- `mailgun_domain_status` for the domain state and its sending DNS records; an invalid
  record explains most deliverability failures.
- `mailgun_domain_stats` for delivered, opened, clicked and failed counters over a duration.
- `mailgun_check` to verify every stored key still authenticates and lists its domain.

## Composing with the visualizer

Produce the business result first with these tools. When the result is structured enough to be
clearer as a chart or a record list — several day buckets, several accounts, or a domain's DNS
records — use the sibling visualizer Skill `mailgun:mailgun-sending-visualizer` to render it. That
Skill consumes only the JSON returned here; it never sends mail, so a follow-up send still returns
to this Skill and still needs explicit confirmation.

## Configuration

Accounts live in `accounts.json` and keys in a separate 0600 `keys.json`, both under the
plugin data directory (`~/.minimax/mailgun` by default, override with
`MAILGUN_DATA_DIR`). Never print a key, and add an account by adding a row plus its key
file entry, not by pasting a key into the manifest or into chat.
