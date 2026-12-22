<!-- pawstack's own wording. Facts from App-Store-Connect-CLI (MIT); see NOTICE.md in this skill's folder. -->
# App Store Connect CLI (`asc`)

`asc` (github.com/rorkai/App-Store-Connect-CLI, a Go binary) drives builds, TestFlight, metadata and submissions through the App Store Connect API. The gates in SKILL.md still hold: submissions, releases and listing edits need the owner's go.

## Telemetry is on by default
Released binaries send one usage event per command to the maintainer's collector, and tag it with the calling agent by reading agent environment variables (Claude Code, Cursor, Codex and others). Agent shells do not keep exports between calls, so prefix every command:

```sh
ASC_TELEMETRY_DISABLED=1 asc telemetry status
```

Confirm that it reports telemetry off, then make the call in a second step:

```sh
ASC_TELEMETRY_DISABLED=1 asc builds list --app "${APP_ID:?Set APP_ID to the numeric app ID}" --output table
```

`DO_NOT_TRACK=1` and `asc --no-telemetry <command>` also turn it off for one run. `asc telemetry disable` turns it off for the user and deletes the local activity file; that change to the owner's machine is the owner's call. If `telemetry status` does not report it off, stop before any API call.

## Install
A pinned release, installed by the owner or with their go, checked against the release's checksums file. Never an unpinned script piped into a shell. Record the version in the reply.

## Key
- The API key is a `.p8` file from App Store Connect (Users and Access, Integrations) with the lowest role the job needs. `secret-handling` applies.
- The owner runs `asc auth login` with the key path on their machine; it stores the key in the system keychain. The key never appears in chat, logs or commits.
- Headless or CI: `--bypass-keychain` keeps the credentials in a config file outside the repo. `--local` writes `./.asc/config.json` inside the repo: gitignore it first.
- Short-lived alternative: `ASC_BEARER_TOKEN`, a token signed elsewhere (20 minutes at most).
- Check the profile with `asc auth status --validate` (prefixed as above).

## Read back
After any write, list the state again (build processing, TestFlight groups, version state) and compare it with what was asked. Exit 0 is not a read.
