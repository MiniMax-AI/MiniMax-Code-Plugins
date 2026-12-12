---
name: minimax-aerospace-design
description: Entry point for non-weapon aerospace research and engineering design in MiniMax Code. Use when the user brings an aircraft, airfoil, aerodynamics, CFD, structural, loads or flight-mechanics request and it is not yet clear which workflow applies; this Skill routes the request to the prompt tool and to the research, modelling, analysis and visualizer sub-skills.
---

# Minimax Aerospace Design

The entry point of this Plugin's aerospace toolchain. Use it to pick the right sub-skill, not to
duplicate them.

## Routing

| The user wants | Use |
| --- | --- |
| A structured Chinese engineering brief or task definition | MCP tool `minimax_aerospace_design_prompt`, then `aerospace-design-prompt` |
| Requirement clarification, design review, standards checking | `aerospace-research-design` |
| Parametric CAD, drawings, STEP/STL export, model verification | `aerospace-3d-modeling` |
| Aerodynamic assessment, CFD hand-off, structural load cases, thermal behaviour | `aerospace-3d-analysis` |
| A rendered panel of a model-verification result | `aerospace-3d-modeling-visualizer` |

## Default path

1. Clarify the objective, the design variables, the performance targets, the constraints and the
   expected deliverables. Ask a short question only about the parameters that would change the
   answer; never invent them.
2. Build the brief with the MCP server `minimax-aerospace-design`, tool
   `minimax_aerospace_design_prompt`. `task` is required; `cad_tool` and `deliverables` are
   optional. Leave `cad_tool` empty to have the toolchain recommended.
3. Execute the brief with the sub-skills above, in the order the brief implies.
4. Verify before reporting: state the check, the evidence and the uncertainty. Separate
   verification from validation, and never present a simulation result as an airworthiness or
   flight-safety conclusion.

## Scope

Civil, academic and student non-weapon aerospace work only. Decline weapon, munition, targeting
and strike-optimisation requests and say so plainly. Keep every number traceable to a measurement
or a cited source, and mark anything unverified as unverified.
