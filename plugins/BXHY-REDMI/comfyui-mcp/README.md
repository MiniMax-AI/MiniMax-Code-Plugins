# ComfyUI MCP

Drive a local [ComfyUI](https://github.com/comfyanonymous/ComfyUI) install from MiniMax Code through the
official [Comfy-Org comfy-mcp](https://github.com/Comfy-Org/comfy-mcp) server. Generate images, video,
audio and 3D, search the models, nodes and templates your install actually has, and build, validate
and run workflows - in natural language.

This Plugin ships two Skills:

| Skill | What it does |
| --- | --- |
| `comfyui-mcp` | The business workflow: how to drive ComfyUI through the MCP tools, in plain text. |
| `comfyui-mcp-visualizer` | Optional layer that renders generation results, queue and VRAM state, and the local model inventory as interactive dashboards. |

The MCP server is started by the client, not bundled here. There are no native binaries, no
installers and no credentials in this package.

## Try it

```text
Use ComfyUI to generate a futuristic space cat in neon cyberpunk lighting.
```

Expected result: the agent calls `generate_image`, waits for the job, fetches the output and shows
the generated image inline. For a batch comparison, ask for a dashboard instead:

```text
Generate four space cat variations and show me a dashboard comparing them.
```

Other prompts that work:

```text
List the models and custom nodes my local ComfyUI has installed.
Run this ComfyUI workflow and fetch the generated files.
Show me the current job queue and how much VRAM is left.
```

## Requirements

- **MiniMax Code** with Agent Plugin support.
- **[uv](https://docs.astral.sh/uv/)** on `PATH`, providing the `uvx` executable. The MCP server is
  launched as `uvx comfy-mcp`, which resolves and runs the `comfy-mcp` package from PyPI.
- **[comfy-cli](https://github.com/Comfy-Org/comfy-cli)** 1.14.0 or newer on `PATH`. The MCP server
  shells out to the `comfy` command; without it the server still starts and completes the MCP
  handshake, but every tool call fails with `comfy not found on PATH`. Install it with
  `pip install comfy-cli`.
- **A running ComfyUI instance**, by default on `http://127.0.0.1:8188`. The server can also launch
  one for you through the `launch_comfyui` tool.

Supported platforms: Windows, macOS and Linux, wherever `uvx`, `comfy` and a ComfyUI install are
available.

## Accounts and paid services

None required. The local ComfyUI server runs on your own hardware and uses your own models.

Some tools reach hosted **Comfy partner models** (Flux, Ideogram, Kling and similar) through
`partner_generate`. Those calls run on partner infrastructure and **spend Comfy credits**, so they
require `confirm_spend: true` and a prior heads-up. Every other tool in this Plugin is free and
local.

## Data and network

- The MCP server runs locally over stdio. The client spawns it as a subprocess.
- It talks to your ComfyUI instance over HTTP. The default target is the loopback address
  `http://127.0.0.1:8188`; set `COMFYUI_URL` to reach a ComfyUI install on another machine you
  control.
- It reads the ComfyUI install on disk: model files under `models/`, workflow files, and the
  installed node catalog.
- It writes generated files to the ComfyUI output directory, or to a directory you name.
- `partner_generate` and the partner-model tools contact the Comfy partner API and send the prompt
  and any uploaded media to that provider.
- `uvx` downloads the `comfy-mcp` package from PyPI on first launch.

No telemetry, no analytics, and no credentials are stored in this package. The Comfy Cloud API key,
if you use partner models, stays in your own environment and never enters the Plugin.

## A note on what carries over

MiniMax Code loads the portable root `plugin.json` in this package, so installing it directly from
GitHub gives you the two Skills and the MCP server. The additional MiniMax Desktop declarations in
`.minimax-plugin/plugin.json` - the category, the light and dark icons, the display name and the
example queries - apply only through the MiniMax Desktop manifest and are not part of the portable
package contract.

## License

Apache-2.0. See [LICENSE](LICENSE).
