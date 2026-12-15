# Higgsfield

Generate and edit images, videos, and audio with [Higgsfield AI](https://higgsfield.ai) from MiniMax Code through the official `@higgsfield/cli`. The Skill checks sign-in and plan credits first, discovers models and parameters from the live catalog, estimates cost for paid jobs, runs generations, and reports the resulting URLs.

## Try it

```text
Сгенерируй в Higgsfield картинку: уютная кофейня утром, мягкий свет
```

Expected result: the agent checks the CLI sign-in state and account credits, runs `higgsfield generate create` with a model from the live catalog and `--wait`, and returns the job id, final status, and the image URL(s). Other examples: `Сделай в Higgsfield видео 5 секунд по описанию: дрон летит над горами на рассвете` and `Покажи баланс кредитов и план Higgsfield`.

## Requirements

- Node.js and npm to install the CLI: `npm install -g @higgsfield/cli` (on Windows, `node` must be on PATH while npm runs the install script).
- A Higgsfield account with an active paid plan and credits. Generation spends plan credits; there is no API key.
- A one-time browser sign-in: `higgsfield auth login`, then `higgsfield workspace set <workspace_id>`.
- Platforms: Windows, macOS, and Linux (the CLI is distributed through npm).
- The plugin itself stores nothing. The CLI keeps its own OAuth tokens in its local credential store.

## Setup

```text
npm install -g @higgsfield/cli
higgsfield auth login
higgsfield workspace list
higgsfield workspace set <workspace_id>
```

## Data and network

- The Skill only runs the local `higgsfield` CLI. Network requests go to the Higgsfield service used by the official CLI: browser OAuth sign-in and the Higgsfield generation API, including model listing, job creation, job status, and uploads.
- Prompts, generation parameters, and any local media files passed to media flags are sent to Higgsfield. Job results are returned as Higgsfield-hosted URLs.
- No credentials, telemetry, or hidden data flows are included in this plugin.

## Compatibility

This package carries two manifests. MiniMax Code reads the portable root `plugin.json` and loads its Skill. When installed through the MiniMax manifest (`.minimax-plugin/plugin.json`), the additional presentation metadata applies: display name, light and dark icons, category `Studio`, and example queries. These declarations do not carry over when the package is installed directly from GitHub.

## License

Apache-2.0. Icons come from the MiniMax Code bundled plugin category icon set.
