# Minimax Aerospace Design

Non-weapon aerospace research and engineering design for MiniMax Code. It turns a vague
aerospace requirement into a structured, reproducible Chinese engineering brief, and then
carries that brief through parametric CAD, aerodynamic, structural and thermal analysis.

## Try it

```text
帮我生成一段小型民用无人机巡航段机翼设计的工程提示词。
```

Expected result: the `minimax_aerospace_design_prompt` tool returns one complete Chinese
prompt that fixes the task, the constraints, the toolchain policy, the deliverables and the
output format for the engineering work. Paste it into the composer, or let the agent execute
it with the Skills below.

## What is included

- **MCP server `minimax-aerospace-design`** - one tool, `minimax_aerospace_design_prompt`.
  It takes a `task` (required), an optional `cad_tool` (leave it empty or pass
  `recommend one` to have the toolchain recommended) and optional `deliverables`.
  The server is a single standard-library Python script: no dependencies, no build step.
- **Skill `minimax-aerospace-design`** - the entry point that routes a request to the right
  workflow.
- **Skill `aerospace-design-prompt`** - when to call the tool and how to run the workflow the
  generated brief defines.
- **Skill `aerospace-research-design`** - requirement clarification, design review, standards
  checking, and the boundary between concept work, simulation and certification.
- **Skill `aerospace-3d-modeling`** - parametric CAD parts and assemblies, engineering drawings,
  STEP/STL/FCStd/SLDPRT export, and model verification.
- **Skill `aerospace-3d-analysis`** - aerodynamic geometry and CFD hand-off, structural load
  cases and finite-element setup, thermal behaviour, and traceable engineering statements.
- **Skill `aerospace-3d-modeling-visualizer`** - optional panel that renders an existing
  model-verification result. The business Skill stays complete on its own.

## Requirements

- `python3` (Python 3.9 or newer) on `PATH`. The MCP server uses only the standard library.
- No account, no API key, no paid service, no install script, no native binary.

## Supported platforms

macOS, Linux and Windows, wherever `python3` is available. On Windows, expose the launcher as
`python3` if the default name differs.

## Data and network

- The MCP server runs locally over stdio and makes no network requests.
- No credentials are read, stored or required; no telemetry is sent.
- The generated brief stays on the machine that produced it.

## Scope

Civil, academic and student non-weapon aerospace work only. The Skills decline weapon,
munition, targeting and strike-optimisation requests, and never present a simulation result as
an airworthiness, structural-safety or flight-safety conclusion.

## Compatibility note

This package ships two manifests: the portable Agent Plugins 1.0 one (`plugin.json` and
`mcp.json`) and the MiniMax one (`.minimax-plugin/plugin.json`). MiniMax Code reads the valid
root `plugin.json` first, so **installing this package directly from GitHub gives you the
Skills and the MCP server only**.

The following declarations live in the MiniMax manifest and therefore apply only to installs that
keep `.minimax-plugin/plugin.json`: the composer band and designer panel (the `hooks/`
extension), the `geometry-reviewer` subagent, the icons, the category and the example queries.
See `docs/plugin-compatibility.md` in the repository for the two runtime layouts.

## License

Apache-2.0. See `LICENSE`.
