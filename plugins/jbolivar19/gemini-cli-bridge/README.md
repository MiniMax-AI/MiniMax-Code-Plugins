# Gemini CLI Bridge

Use Google's Gemini CLI as a chat model inside MiniMax Code, and let the agent delegate
reviews, plans, and file edits to Gemini without leaving the conversation.

MiniMax Code cannot talk to the Gemini CLI directly: the CLI is a local binary, not an
HTTP API. This Plugin bridges the two. It ships an MCP server that speaks the Gemini CLI
and exposes it as tools, plus a local OpenAI-compatible proxy so the CLI models can also
appear in the MiniMax Code model picker.

## Try it

```text
Usa Gemini para revisar este archivo PHP y dime qué falla.
```

Or, to compare models by cost and latency before choosing one:

```text
Muéstrame el coste y la latencia de cada nivel de esfuerzo de Gemini.
```

## What it does

**As a model in the picker.** Running `node scripts/register-provider.mjs` registers a
`gemini-cli-bridge` provider in your MiniMax Code `config.yaml`. The provider exposes
the models the CLI actually offers, for example `gemini-4-hydrogen` with a
`low`/`medium`/`high`/`xhigh`/`max` effort selector. Requests travel through a local
proxy that translates the OpenAI chat-completions call into a CLI invocation.

**As MCP tools.** The `gemini-bridge` server exposes:

| Tool | Purpose |
| --- | --- |
| `gemini_status` | Check that the CLI is installed, its version, and whether the Google sign-in is active. |
| `gemini_models` | List the model identifiers the CLI currently exposes. |
| `gemini_prompt` | Send a prompt to Gemini and return the answer. |
| `gemini_usage` | Return aggregated usage per model and effort: calls, latency, and tokens. |

`gemini_prompt` accepts a `mode`:

| Mode | Behaviour |
| --- | --- |
| `consult` | Answers only. Gemini may read project files for context, but is instructed not to modify anything. |
| `plan` | Produces a plan without editing files. |
| `edit` | Applies changes to files in the working directory. |
| `auto` | Runs autonomously, including edits. |

The CLI executes its own tools and auto-approves them in print mode, so `consult` and
`plan` carry an explicit instruction to leave the disk alone. Use `edit` and `auto` only
when you want files changed.

## Requirements

- **Node.js 22 or newer**, on `PATH`.
- **The Gemini CLI** (the Antigravity CLI binary, `antigravity`). The bridge looks for it
  in this order: the `ANTIGRAVITY_CLI` or `GEMINI_CLI_PATH` environment variable, a
  managed OpenBot runtime under
  `%APPDATA%\OpenBot\provider-runtimes\antigravity\<platform>\<version>\bin`, and
  finally `PATH`.
- **A signed-in Google account** for the Gemini CLI. This Plugin never handles Google
  credentials: the CLI owns its own sign-in state, and the bridge only launches it.
- **Windows, macOS, or Linux.** The CLI binary name and the managed-runtime lookup are
  resolved per platform.

## Accounts and paid services

The Gemini CLI uses the account you signed into the CLI. That account's own plan and
quotas apply, because the CLI is what talks to Google. This Plugin adds no billing of its
own and does not proxy model traffic through any third-party service.

## Data and network

- **The Gemini CLI** connects to Google's own endpoints to serve model requests. The
  Plugin does not send data anywhere else.
- **The bridge listens on `127.0.0.1:8789`** and accepts connections from the local
  machine only. It is started automatically by the `SessionStart` hook and exits quietly
  if it is already running.
- **Prompts and file contents** go from MiniMax Code to the CLI, and the CLI sends them to
  Google under its own terms. Anything the agent puts in a prompt is sent to Google.
- **Usage records are written locally** to the plugin's own data directory
  (`usage.jsonl`): model, effort, mode, latency, token counts, and the conversation ID.
  No prompt text, no file contents, and no credentials are recorded.
- **No telemetry** is collected by this Plugin. It makes no network request of its own.

## Optional: the model picker

`scripts/register-provider.mjs` writes a `gemini-cli-bridge` block into your MiniMax
Code `config.yaml` so the CLI models appear in the model picker. Run it once:

```bash
node scripts/register-provider.mjs
```

It creates a timestamped backup of `config.yaml` first. To undo it:

```bash
node scripts/register-provider.mjs --remove
```

The MCP tools work without this step; the picker entry is what makes Gemini selectable as
the conversation model.

## Compatibility

This package ships both runtime layouts. The top-level `plugin.json` and `mcp.json` are
the portable Agent Plugins 1.0 layout, which is what MiniMax Code 0.3.x reads. The
`.claude-plugin/plugin.json` manifest carries the same Skills, MCP server, and the
`SessionStart` hook in the inline format used by 0.4.0+.

The `.minimax-plugin/` directory keeps the original MiniMax manifest, including the
icon, the category, the example queries, and the `gemini` subagent. Those declarations
apply when the package is installed through MiniMax Code; a copy installed directly from
GitHub gets the Skills and the MCP server.

## License

Apache-2.0. See [LICENSE](LICENSE).
