# MiniMax Code Firefox Browser Extension

A clean-room MiniMax Code plugin that lets the agent drive **your own Firefox**: task-grouped background tabs, snapshots with stable refs, clicking, typing, form filling, reading, screenshots, local file uploads, and explicit human handover for login, captcha, or 2FA.

It consists of an MCP stdio server, a native messaging host, and a Firefox MV2 extension. No cloud relay, no Chrome debugger dependency.

## Example prompts

- **"Use Firefox to open Hacker News and summarize today's top discussions."** — Expected: MiniMax Code opens a background tab in a task group, reads the page, returns a summary, and closes the group when finished (or leaves the tab open if you ask it to keep it).
- **"Fill in this form in my Firefox; stop and ask me if it needs a login or captcha."** — Expected: MiniMax Code fills each field and verifies its value; if a login, captcha, or 2FA step appears, it calls `need_human` and brings the tab to the front instead of guessing or bypassing it.
- **"Read the relevant pages already open in my Firefox."** — Expected: with your explicit approval, it adopts the matching tabs into the task group and summarizes them without changing your active tab unless needed.

## Features

- Task groups and controlled tabs: background tabs open without switching your active tab; only group tabs can be operated on; `group_done(keep=true)` leaves tabs to you.
- Page understanding: `snapshot` (interactive elements, states, headings, dialogs, same-origin iframes, open shadow DOM), `locate`, `read_text` with whole-page `find="a|b"` snippets, and viewport `screenshot`.
- Interaction: `click`, `hover`, `type`, `fill_form`, `press_key`, `scroll`, `wait_for`, `attach_files`.
- Human handover: `need_human` brings the tab to the front, flags the extension badge and sidebar, and can wait for the page to change.
- Password and one-time-code fields are refused in the content script (`NEEDS_HUMAN`); the agent never types or asks for them.
- Firefox popup and sidebar UI (`Alt+Shift+M`) with connection state, handover notice, task groups, tab focus buttons and activity log, in light and dark themes.

## Install

Requirements: Firefox 142+ desktop, Node.js 18+ (or MiniMax Code's bundled runtime), and Linux, macOS, or Windows. No account, API key, or paid service is required; the extension must be loaded in Firefox (temporary add-on or signed/developer install) before browser tools can be used.

1. Enable the plugin in MiniMax Code and keep the client running.
2. In Firefox open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `<plugin-dir>/extension/manifest.json`.
3. Click the MiniMax Code toolbar icon and confirm it shows **已连接** (ON); click **重新连接** if needed.
4. Ask MiniMax Code to use Firefox. The MCP server automatically registers the native messaging host in your user profile on first launch.

For a command-line pre-registration, run `node server/setup.mjs --build` in the plugin directory. The built `dist/mcode-firefox-1.0.0.xpi` is unsigned: Firefox Release rejects unsigned add-ons; Developer Edition / Nightly / ESR can install it with `xpinstall.signatures.required=false`, or submit the source to AMO for signing. Temporary add-ons must be loaded again after restarting Firefox.

## Architecture

```
MiniMax Code (MCP stdio client)
  -> server/mcp-server.mjs (20 tools, argument validation, chunked file upload)
  -> 127.0.0.1 random port + 256-bit token (JSON Lines)
  -> server/native-host.mjs (launched by Firefox)
  -> Native Messaging length-prefixed JSON
  -> Firefox extension (background page + content script)
```

## Tools

`group_status`, `tab_open`, `tab_close`, `group_done`, `tab_adopt`, `goto`, `snapshot`, `locate`, `click`, `hover`, `type`, `fill_form`, `press_key`, `scroll`, `read_text`, `screenshot`, `wait_for`, `attach_files`, `need_human`, `version`.

## Security

- Loopback-only bridge with random token (timing-safe check); native host manifest allows only extension ID `mcode-firefox@minimax.ai`.
- Restricted browser pages are rejected with guidance to hand over to the user.
- Password / OTP fields cannot be typed into by the extension.
- Page content is treated as untrusted data by the skill; irreversible actions require explicit user confirmation.
- `attach_files` reads local files only on this machine (max 10 files, 32 MiB each, 48 MiB total).

## Network and data

- Plugin IPC (MCP server, native host, and extension) uses a random port on `127.0.0.1` protected by a per-session token; there is no cloud relay, hidden telemetry, or third-party endpoint.
- Web traffic goes directly through your Firefox to the sites you ask about, using Firefox's normal network settings and logged-in sessions. Page snapshots, extracted text, and viewport screenshots are returned to MiniMax Code for the current task.
- `attach_files` reads only local files explicitly named in the task and passes them to a page's file input; nothing is uploaded to any service other than the target website's own upload form.
- The native host installer writes only launcher/manifest/log files in your user data directory and Firefox native-messaging profile directories; extension state lives in Firefox `storage.session`. Passwords and one-time codes are never typed by the agent or stored by the plugin.

## Limitations

- Firefox WebExtensions have no `chrome.debugger`/CDP. Clicks and typing are DOM-level synthetic events (`isTrusted=false`); some widgets or sites may need keyboard/native controls or human handover.
- Cross-origin iframe internals cannot be read or DOM-clicked; hand over or open the frame URL in its own tab.
- Browser-internal and restricted pages cannot be automated.
- Viewport screenshots only; no full-page capture.
- No JS evaluation, console/network logs, cookies, site-data clearing, native JS dialog handling, or clipboard shortcuts.

## Development

```bash
# Syntax check
for f in extension/*.js extension/lib/*.js extension/content/*.js server/*.mjs server/lib/*.mjs; do node --check "$f"; done

# Unit and integration tests (isolated temporary HOME / MCODE_FIREFOX_HOME)
node --test "tests/*.test.mjs"

# Rebuild XPI and register the native host (current user profile)
node server/setup.mjs --build

# Self-check and build the submission package dist/firefox-browser-1.0.0.zip
node dev/package.mjs

# Optional: web-ext lint
web-ext lint --source-dir extension

# Optional: real headless Firefox end-to-end test (Firefox 142+ and web-ext required)
MCODE_FIREFOX_E2E=1 FIREFOX_BIN=/path/to/firefox WEB_EXT_BIN=/path/to/web-ext \
  node --test tests/e2e.test.mjs
```

The e2e test launches a temporary Firefox profile, loads the extension via `web-ext run`, and drives it through the native messaging host and MCP server. It is skipped unless `MCODE_FIREFOX_E2E=1`.

### Verification summary (v1.0.0)

- `node --test "tests/*.test.mjs"`: protocol/bridge/host/MCP integration and UI static safety checks pass (e2e skipped by default).
- `web-ext lint --source-dir extension` (web-ext 10.10.0): 0 errors, 0 warnings, 0 notices.
- Real Firefox ESR 153.9.0esr (Linux arm64, headless) e2e passed: background task groups and tabs, snapshot/locate/read_text (same-origin iframes, open shadow DOM), click/hover/type/fill_form/press_key/scroll/wait_for/screenshot, local file upload, password/OTP field refusal, `need_human`, `goto` and restricted-page refusal, `tab_adopt` and `group_done`.
- Popup and sidebar UI were rendered and exercised against mocked Firefox WebExtension APIs in headless Chromium (light/dark screenshots checked); clicking them in a real Firefox browser window was not automated.

## License

MIT
