# Unreal & TwinMotion

Connect MiniMax Code to the official MCP servers built into Unreal Engine 5.9 and Twinmotion 2027.1. The plugin adds workflow Skills for building and dressing Twinmotion scenes, round-tripping scenes into Unreal through Datasmith, rendering and exporting, and editing Unreal assets and levels.

Both applications ship their own MCP server. This plugin connects to them over loopback HTTP and adds the workflow knowledge on top.

## Try it

```text
Build a residential courtyard scene in Twinmotion with oak trees along the path and sunset lighting.
```

Expected result: a Twinmotion scene with a planted courtyard path, oak vegetation scattered along it, a sunset environment, and a report of the objects, vegetation and materials that were changed. The Agent confirms the target project path before the first write, and reads the scene state back after each write.

## Requirements

- MiniMax Code with Plugin and MCP support.
- Unreal Engine 5.9 with the Model Context Protocol plugin enabled (Edit > Plugins > ModelContextProtocol). The server auto-starts at `http://127.0.0.1:8000/mcp`. The console command `ModelContextProtocol.StartServer 8000` starts it manually on that port, and the port is editable under Edit > Editor Preferences > Agentic Workflows > Model Context Protocol.
- Twinmotion 2027.1 with its MCP server enabled (Preferences > Settings > MCP Server, default port 8100).
- Node.js 18 or newer, used by the SessionStart connectivity probe.

Windows, macOS and Linux are supported. The Skills, the MCP transports and the probe are platform independent.

## Skills

| Skill | What it does |
| --- | --- |
| `twinmotion-scene-build` | Build and dress a Twinmotion scene: project, assets, placement, vegetation, environment, materials, organization. |
| `twinmotion-scene-build-visualizer` | Render the scene-cost and optimization audit as a dashboard widget. Optional; the scene-build Skill stays complete without it. |
| `twinmotion-unreal-roundtrip` | Export a scene to Datasmith, import it into Unreal, enable Direct Link, reimport changes, export BCF. |
| `render-export` | Set the camera, pick the output, set quality, render, measure scene cost, verify the exported file. |
| `unreal-asset-editing` | Spawn and edit actors, build Blueprints and Widget Blueprints, author materials, create MetaSounds, PCG and Niagara content, run automation tests. |

## Data and network

- Both MCP servers are reached over loopback HTTP only: `http://127.0.0.1:8000/mcp` and `http://localhost:8100/mcp`. The plugin never contacts a remote host.
- The Unreal MCP server has no authentication and accepts local connections only. The plugin never exposes the port beyond this machine.
- The package ships no credentials, no tokens, no telemetry, no installer and no native binary.
- The SessionStart hook sends two local HTTP `initialize` requests and writes the result into the session context. It fails open: an unreachable server is reported, never fatal.
- Twinmotion and Unreal may reach their own vendors' services, for example Fab, Epic online services or asset libraries. That traffic comes from those applications, not from this plugin.

## Compatibility

| File | Runtime |
| --- | --- |
| `plugin.json`, `mcp.json` | Portable Agent Plugins 1.0. Skills and MCP servers for hosted installs and the CLI. |
| `.claude-plugin/plugin.json` | mcode 0.4.0+ CLI: Skills, MCP servers and inline command hooks. |
| `io.minimax.mcode/hooks/hooks.json` | mcode 0.3.x CLI command hooks. |
| `.minimax-plugin/plugin.json`, `servers.mcp.json`, icons, category, example queries | MiniMax Code Desktop declarations used by the community Marketplace sync. |

`agents/scene-builder.md` is a MiniMax Code Desktop subagent. Custom Agents are not part of the portable Agent Plugins subset, so the portable runtime uses the `twinmotion-scene-build` Skill as its entry point.

## Verify

From the repository root, `npm run check` validates this package: the hosted directory, the manifest, the Skills, the MCP transports, the required docs, placeholders and path safety.

## License

Apache-2.0. See [LICENSE](LICENSE).
