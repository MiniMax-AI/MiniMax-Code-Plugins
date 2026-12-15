---
name: higgsfield
description: Generate and edit images, videos, audio, and 3D assets with Higgsfield AI, inspect models and costs, upload media, and check account credits or plan. Use when the user mentions Higgsfield, HF, or asks to create media with Higgsfield models (Nano Banana, Soul, Seedance, Kling, FLUX, Veo and similar) through the official higgsfield CLI.
---

# Higgsfield (official CLI)

Higgsfield is a generative media service. This Skill drives the official `@higgsfield/cli` installed on the user's computer. It uses the user's own Higgsfield account, OAuth sign-in, and subscription credits. The plugin holds no API key and opens no remote MCP connection.

## Requirements

- Node.js and npm to install or update the CLI: `npm install -g @higgsfield/cli`. On Windows, `node` must be on PATH while npm runs the package install script.
- The `higgsfield` launcher on PATH (aliases: `higgs`, `hf`). If the command is not found, ask npm where global launchers are installed with `npm prefix -g` and call the launcher from that folder, or reinstall the CLI.
- A Higgsfield account with an active paid plan: generation spends plan credits.
- A billing workspace selected after sign-in.

## Step 1: Check CLI and sign-in state before any generation

1. Run `higgsfield version`. If the command is missing, install the CLI:
   ```text
   npm install -g @higgsfield/cli
   ```
2. Run `higgsfield workspace list --json` (or `higgsfield account status --json`).
   - Success: the user is signed in and a billing workspace is selected.
   - `No workspace selected` or an authentication/session error: sign-in or workspace choice is missing. Stop and tell the user to run these commands themselves in their own terminal (the first opens a browser for OAuth 2.0 PKCE sign-in):
     ```text
     higgsfield auth login
     higgsfield workspace list
     higgsfield workspace set <workspace_id>
     ```
   - Never ask the user to paste credentials or tokens into the chat, and never print the output of `higgsfield auth token`.

## Step 2: Check plan and credits

Run `higgsfield account status --json` to read the account email, subscription plan, and available credits. Higgsfield generation requires an active paid plan and spends plan credits.

- If the plan is not active or credits are zero, say so plainly instead of creating a job.
- Before a paid or expensive job (any video, audio, or batch of images), estimate the cost with `higgsfield generate cost <job_type> [parameters] --json` and confirm the spend with the user when the request does not already state the model and scope.

## Step 3: Choose the model from the live catalog

Never guess model ids. Query the catalog first:

```text
higgsfield model list --json
higgsfield model list --video --json
higgsfield model get <job_type>
```

`model get <job_type>` prints the parameter schema and enum values for that model; pass parameters as `--name value` flags to `generate create`.

## Step 4: Create a generation

```text
higgsfield generate create <job_type> --prompt "..." --wait --json
```

- `--wait` blocks until the job finishes and prints the result URL(s). Use `--wait-timeout 20m --wait-interval 5s` for slow video jobs (defaults: 10m timeout, 3s interval).
- Without `--wait`, the command returns a `job_id`; then use `higgsfield generate wait <job_id> --json`, `higgsfield generate get <job_id> --json`, or `higgsfield generate list --json`.
- Media inputs (`--image`, `--video`, `--audio`, `--image-references`, `--video-references`, `--audio-references`, `--start-image`, `--end-image`) accept a UUID or a local file path; local paths are uploaded automatically. `higgsfield upload <file>` uploads explicitly.
- Workflows (reframe, dubbing, voice-change, draw-to-video and others): `higgsfield workflow list --json` and `higgsfield generate workflow <name> ...`. Voices: `higgsfield voices list --json`. Soul ID: `higgsfield soul-id ...`. Always check `--help` on the subcommand before composing unusual flags.
- All commands accept `--json` for machine-readable output and `--no-color`.

## Step 5: Report the result

From the JSON output, give the user the job id, final status, and the result URL(s). State clearly when a job failed or was canceled and include the error text the CLI returned. If the user wants a file saved locally, download the returned URL to the requested folder and report the path.

## Troubleshooting

- `Session expired` / `Not authenticated`: tokens are short-lived; the user must run `higgsfield auth login` again.
- `Unknown model "<name>"`: run `higgsfield model list` for the current catalog.
- `No workspace selected`: run `higgsfield workspace set <workspace_id>`.
- Do not modify or copy the CLI's credential files and do not echo tokens.
