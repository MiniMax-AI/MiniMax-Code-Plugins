---
name: comfyui-mcp
description: Drive a local ComfyUI install through the official Comfy-Org comfy-mcp server - generate images, video, audio and 3D, search models, nodes and templates, and build, validate and run workflows. Use when the user asks to generate media with ComfyUI, run a ComfyUI workflow, list available models or custom nodes, or inspect generation results.
---

# ComfyUI MCP workflow

This Skill pairs with the official `comfy-mcp` MCP server (github.com/Comfy-Org/comfy-mcp). The server
runs over stdio - the client launches it as a subprocess - and drives ComfyUI through `comfy-cli`.
By default it targets a ComfyUI instance on `http://127.0.0.1:8188`; set `COMFYUI_URL` to point at a
remote install you control.

This Skill is a complete text-capable workflow. Every request can be answered in plain text;
visualization is an optional layer.

## Before you start

Call `server_info` first. It reports the Python version, the ComfyUI workspace path, the ComfyUI
version, the GPU and its VRAM, and whether the server is actually running. If `server.running` is
false, start it with `launch_comfyui`, or point `COMFYUI_URL` at a running instance.

## Choosing a path

| Goal | Tool |
| --- | --- |
| Text to image, fastest route | `generate_image(prompt, checkpoint?, wait?, timeout_seconds?)` |
| Run your own workflow JSON | `run_workflow(workflow_path, wait?, timeout_seconds?)` |
| Use a gallery template | `run_template(name, params?, confirm_spend?, wait?)` |
| Run a hosted partner model | `partner_generate` plus `list_partner_models` |

## Standard job order

1. **Survey** - `discover` for the comfy-cli command surface, `search_models` for local models,
   `nodes` and `search_templates` for nodes and templates.
2. **Build** - write the workflow JSON in ComfyUI API format, then pre-flight it with
   `validate_workflow(workflow_path)`. Do not skip this step and run an unvalidated graph.
3. **Submit** - `run_workflow` or `generate_image`. Pass `wait: false` for slow jobs so they
   return a `prompt_id` immediately.
4. **Wait** - `job(action: "wait", prompt_id, timeout_seconds)` blocks until the job is terminal;
   `action: "watch"` streams progress; `action: "cancel"` stops it. When a job fails, call
   `action: "error"` to get the normalized error code and the failing node.
5. **Collect** - `fetch_outputs(prompt_id, out_dir?, inline_images?)` writes the artifacts to disk
   and can inline the images. Use `preview_media(media_path)` to turn a video into a contact sheet
   or audio into a waveform you can actually inspect.

## Constraints that matter

- `run_workflow` and `run_template` take a `workflow_path`. Write the workflow JSON to a file
  first and pass that path; never invent a path.
- Billed calls (partner models, some templates) need `confirm_spend: true`. Tell the user what the
  call will cost before running it.
- GPU- or install-affecting actions (`install_node`, `download_model`, `update_comfyui`,
  `switch_comfyui_version`) change the user's install. Tell the user what will change first.
- When a job needs an input image, use `upload_file(paths)` to place it in the ComfyUI input
  directory.
- `system_stats` returns `system.argv`, the full ComfyUI launch command line. It can contain
  secrets. Never echo it, quote it, or write it into any file.
- `job(action: "queue")` lists known jobs; `system_stats` reports live VRAM per device and system
  RAM. Use both together before queueing heavy work on a small GPU.

## Optional visualization

When the user explicitly asks for a chart, dashboard or visualization, load
`comfyui-mcp:comfyui-mcp-visualizer` and hand it the structured result this workflow already
produced - generation records, the job queue with VRAM, or the local model inventory.

Rules:

- **Collect first, render second.** This Skill always does the business calls; the visualizer only
  transforms results and never issues its own MCP calls.
- **Text stays the default.** Without an explicit request for visualization, answer in plain text.
- Read the visualizer's `references/genui-widget/SKILL.md` and the linked references before
  rendering, and follow its theme-token, security, renderer and language rules.
- The widget must be the final part of your message. Do not call tools after emitting it.
