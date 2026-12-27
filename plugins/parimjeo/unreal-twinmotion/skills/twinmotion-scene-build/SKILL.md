---
name: twinmotion-scene-build
description: Build and dress a Twinmotion 2027.1 scene through the Twinmotion MCP server - open or create a project, import and place assets, scatter vegetation, set environment, weather, time of day and materials, and organize objects. Use when the user asks to build, dress, populate, light, or reorganize a Twinmotion scene.
---

# Twinmotion Scene Build (2027.1)

Drives Twinmotion 2027.1 through its built-in MCP server.

## Preconditions

1. Twinmotion is running with its MCP server enabled (Preferences > Settings > MCP Server, default port 8100).
2. If the server is unreachable, say so and give the exact fix instead of guessing results.
3. Confirm the target project path before any write action such as create, open, merge, save or import.

## Workflow

1. **Project** - create, open, merge or save the project. Read the project path and scene name back before moving on.
2. **Assets** - import source files with the import options that match the file type (CAD/BIM, point cloud, mesh, texture). Search the Twinmotion Library for the models, materials and plants the scene needs, and download a pack only when the user asked for that content.
3. **Placement** - place objects, then scatter or paint vegetation along paths and around focal points. Set pivots on objects that must rotate or tile correctly.
4. **Environment** - set time of day, sky, weather, fog and lights. Match the settings to the requested mood and keep the sun angle consistent with the shadow direction the user described.
5. **Materials** - edit material properties, replace materials, and keep the material set consistent across the scene.
6. **Organization** - rename, group, hide, duplicate, move, rotate and scale. Do the organization pass before rendering so the exported hierarchy is clean.
7. **Verify** - report what changed, which objects were touched, and any step that failed.

## Rules

- Work in the order above. Do not scatter vegetation before the environment is set, because the wind and lighting presets depend on it.
- One action per tool call, and never assume a write succeeded - read the scene state back after each write.
- Keep the user's own naming and grouping conventions. Ask before renaming objects the user created.
- Save the project only when the user asked for it, and report the saved path.
- Discover the real tool names from the twinmotion-mcp server before calling anything. Never guess a tool name.

## Optional visual audit

When the scene cost has been measured, the audit is clearer as a dashboard than as prose. If the
user asks for a visual comparison, or if the cost score and the VRAM estimate decide whether to
start a render, compose with the runtime-qualified Skill
`unreal-twinmotion:twinmotion-scene-build-visualizer` and emit its Widget after every tool call has
finished. This workflow stays complete on its own - the visualizer is optional and the text answer
must stand without it.
