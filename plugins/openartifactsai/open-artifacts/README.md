# Open Artifacts for MiniMax Code

[简体中文](README.zh-CN.md)

Ask MiniMax Code to build a slide deck, then edit a slide or leave a comment in your browser. The deck is a folder of local files you can keep. The same skill makes whiteboards, design canvases, dashboards, spreadsheets, documents and animated films.

## Try it

```text
/open-artifacts slides Make a three-slide onboarding deck for a neighborhood library. Cover getting a card, borrowing a book and finding events.
```

MiniMax should return a local link to an editable three-slide deck. Open it, change a title, or use **Send to agent** to ask for a revision. With a hook-enabled client, continue in the same session to receive the request. MiniMax Code Desktop 3.1.24 loads the portable Skill and MCP server. On that version, ask MiniMax to read the page's comments. For automatic delivery on Desktop 3.1.24, install the native edition with `open-artifacts agents install minimax` and keep only one edition enabled and installed.

To try visual feedback, circle a heading in a comment and ask MiniMax to shorten it. The comment includes the marks and a local image path. If MiniMax reads the image, its contents enter the agent session.

## Setup

Use MiniMax Code, Node.js 22.18 or later on PATH, and Open Artifacts 0.28.6 or a compatible newer runtime. Use Open Artifacts Desktop if it has already registered its runtime, or run these commands once in your terminal:

```sh
npm install --global @openartifactsai/cli
open-artifacts daemon restart
```

Install the **openartifactsai/open-artifacts** folder through the community registry. For a manual Desktop install, copy this whole folder, including its hidden files, to `~/.minimax/plugins/open-artifacts` (under your MiniMax data directory if customized). Use a single installed copy and start a new session. To see which runtime the launcher found, run this from the plugin folder:

```sh
node skills/open-artifacts/scripts/open-artifacts.mjs runtime-path
```

The launcher uses the newest compatible registered or shared runtime allowed by your Open Artifacts version pin. An empty `runtime` means you need to start a compatible runtime first. The package uses Node built-ins on macOS and Windows. It requires no additional account, API key or paid service for local artifacts.

## What runs and where data goes

- The portable skill and one stdio MCP server provide `Artifact`, `ArtifactData` and `ArtifactComments`. The launcher starts the local CLI and removes MiniMax credential variables from its child environment.
- Hook-capable clients can register the project and deliver page feedback on `SessionStart`, `UserPromptSubmit` and `Stop`. The package includes the namespaced hooks file and the mcode 0.4+ inline CLI hooks. The MCP bridge uses the most recently registered MiniMax session. Use one active session for reliable comment routing.
- By default, the local daemon serves the editable page over loopback. Artifact files go in the registered project's `artifacts/` folder, or the configured Open Artifacts location when there is no registered project. Open Artifacts stores its local library and session state under `~/.agents/open-artifacts`. Tool results and comments returned to MiniMax become part of the agent session.
- The plugin launcher makes no network requests. The manual npm install contacts your configured npm registry (normally `registry.npmjs.org`). If you configure an Open Artifacts remote, publishing sends the selected artifact files to that server. Model-backed actions and external assets can contact the providers or URLs you choose.

The skill, reference and runtime selection logic come from the [Open Artifacts 0.28.6 release](https://github.com/openartifactsai/open-artifacts/releases/tag/v0.28.6). The registry launcher uses an already installed runtime. [Source and Desktop integration notes](https://github.com/openartifactsai/open-artifacts/tree/v0.28.6/plugins/minimax).
