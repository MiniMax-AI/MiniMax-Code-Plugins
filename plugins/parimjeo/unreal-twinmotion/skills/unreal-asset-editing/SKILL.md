---
name: unreal-asset-editing
description: Edit an Unreal Engine 5.9 project through Epic's Unreal MCP server - spawn and edit actors, build Blueprints and Widget Blueprints, author materials and material instances, create MetaSounds, PCG and Niagara content, inspect Slate widgets, run automation tests and profile. Use when the user asks to change level content, build assets, or debug inside the Unreal editor.
---

# Unreal Engine 5.9 Asset and Level Editing

Drives the editor through Epic's Unreal MCP server (plugin name Unreal MCP, engine identifier ModelContextProtocol).

## Preconditions

- Unreal Editor 5.9 running on the target project with the Unreal MCP plugin and the toolsets you need enabled (Edit > Plugins).
- The server auto-starts at http://127.0.0.1:8000/mcp. If it is not running, the console command ModelContextProtocol.StartServer 8000 starts it on that port.
- Port and path are editable under Edit > Editor Preferences > Agentic Workflows > Model Context Protocol. If a call fails to connect, read the current port there before assuming the default.

## Workflow

1. **Discover tools** - list the Unreal MCP tools and toolsets available in the running editor. Toolsets are plugin-controlled, so the live tool list is the source of truth, not this document.
2. **Inspect first** - read the level, its actors and the existing assets before changing anything.
3. **Edit** - spawn and transform actors, create Blueprints and Widget Blueprints, author materials and instances, create MetaSounds, set up PCG graphs and configure Niagara systems.
4. **Validate** - use the available automation tests and profiling tools to confirm the change behaves as intended.
5. **Report** - list the assets and actors created or modified, with their full content paths.

## Rules

- The Unreal MCP server runs tool calls one at a time on the game thread. Never send overlapping Unreal tool calls - wait for each result first.
- Save the level or an asset only when the user asked, and report the saved path.
- Do not delete or overwrite assets without explicit confirmation.
- The server has no authentication and accepts local connections only. Treat every tool call as a local-trust action and never expose the port beyond this machine.
- Commandlets do not start the server automatically; pass -ModelContextProtocolStartServer when a commandlet must serve MCP.
