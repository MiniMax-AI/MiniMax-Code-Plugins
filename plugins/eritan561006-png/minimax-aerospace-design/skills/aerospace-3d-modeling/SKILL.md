---
name: aerospace-3d-modeling
description: Build, verify and export non-weapon aerospace 3D geometry - parametric CAD parts and assemblies, engineering drawings, aerodynamic shells and print-ready meshes. Use when the user asks for a 3D model, CAD, parametric part, assembly, engineering drawing, STEP/STL/FCStd/SLDPRT output, or model verification in an aerospace context.
---

# Aerospace 3D Modeling

Non-weapon aerospace 3D modelling only: civil, academic and student projects.
Never model, optimise or improve weapons, munitions, targeting or strike systems.

## 1. Probe the toolchain first

Never assume an engine is reachable. Detect it, then name the toolchain you used.

| Engine | Detection | Best for | Platform reality |
| --- | --- | --- | --- |
| SolidWorks MCP | tools matching `mcp__solidworks__*` | parametric parts, assemblies, mates, drawings, STEP/STL/DWG/PDF export | drives SolidWorks on a **Windows seat only**; unreachable from macOS or Linux |
| Blender MCP | tools matching `mcp__blender__*` | lofted aerodynamic shells, mesh conditioning, rendered views | needs a local Blender instance running |
| CQ-Viewer MCP | tools matching `mcp__cq-viewer__*` | parametric surface inspection, printability, multi-view renders | local and cross-platform; the dependable 3D engine on macOS |
| Scripted CAD | `cadquery` / `build123d` / OpenSCAD available locally | parameter table plus a reproducible build script | works everywhere; the fallback whenever no MCP engine answers |

Pick in this order: an MCP engine that actually answers, then scripted CAD with
a local kernel, then a parameter table with no geometry at all. On macOS the
workable combination is the CQ-Viewer engine plus a CadQuery build script; on
Windows the SolidWorks engine is the strongest option.

If a tool name or argument shape is uncertain, list that server's tools first
(for example a tool search for `mcp__solidworks`) instead of guessing. Probe an
engine with one cheap call before planning a long sequence on it. If no engine
is reachable, deliver the parameter table plus the build script and mark the
geometry as **not verified**.

## 2. Intake before touching geometry

Collect these, or state each one as an explicit assumption:

- Mission and intended non-weapon application
- Governing dimensions and datum scheme
- Operating environment: temperature range, pressure or altitude, vibration, fluids
- Loads: operating cases with magnitude, direction and time history
- Materials: grade, condition, and the standard the property values come from
- Interfaces: mating parts, fasteners, fit class, required clearance
- Manufacturing process and the tolerances it can actually hold
- Target CAD or analysis software and version
- Deliverables: which files, which units, which formats

## 3. Units, coordinates and conventions

- SI by default. Declare every parameter's unit in the parameter table.
- State the coordinate system and origin before the first sketch. Use the
  aerospace body frame (X forward, Y right, Z down) or name the equivalent the
  target package uses.
- Declare sign conventions for rotation, deflection and load direction.
- Declare the reference conditions behind every derived quantity (temperature,
  pressure, density) used in mass or aerodynamic properties.

## 4. Drive geometry from a parameter table

Never hard-code dimensions inside the feature tree. Keep one source of truth:

| Parameter | Symbol | Value | Unit | Source | Status |
| --- | --- | --- | --- | --- | --- |
| Span | b | 1.20 | m | user | confirmed |
| Root chord | c | 0.25 | m | assumption | to confirm |

Mark every row **confirmed** (user-supplied), **derived** (computed from
confirmed values, with the formula shown) or **assumed** (flag it and state the
effect if it is wrong).

## 5. Feature tree and assembly sequence

1. Sketches first, fully constrained. Declare the driving dimensions and which
   are bound to expressions or equations.
2. Extrude, revolve, sweep, loft in that order, and keep every feature
   editable. A loft needs matched section count and orientation - say how you
   matched them.
3. Shell, fillet, chamfer, draft and ribs only after the primary solid is right.
4. Assemble with explicit mates (coincident, concentric, distance), never by
   raw coordinate placement. State the mate scheme and the remaining degrees
   of freedom.
5. Draw afterwards, export last.

For a lofted aerodynamic shape, fix the station definition (root, mid, tip),
the twist distribution, the chord distribution and the airfoil family per
station before building surfaces. A shape rebuilt from sections without those
four is not parametric.

## 6. Toolchain recipes

### SolidWorks MCP

The installed SolidWorks MCP drives a SolidWorks instance on a Windows seat. On
macOS or Linux its tools may be listed but never answer: probe with one cheap
call, then switch to CQ-Viewer or scripted CAD instead of retrying.

Common sequence:
`open_model` > `create_part` > `create_sketch` >
`add_sketch_constraint` / `add_sketch_dimension` >
`check_sketch_fully_defined` > `exit_sketch` >
`create_extrusion` / `create_revolve` / `create_sweep` /
`create_loft` > `add_fillet` / `add_chamfer` >
`create_assembly` > `insert_component` > `add_mate` >
`verify_model` > `check_interference` >
`get_mass_properties` > `create_technical_drawing` >
`export_step` / `export_stl` / `export_pdf`.

Rules:
- Call `check_sketch_fully_defined` before exiting a sketch and report what it says.
- After every shape-changing call, rebuild and read the result back instead of
  assuming success.
- Use `get_mass_properties` as the primary mass check and compare it with
  your own density x volume estimate. Report the deviation, do not round it away.
- For drawings, add views, dimensions, datums and a title block, then run
  `check_drawing` and report what it flags.
- `generate_vba_code` and `execute_macro` suit repeatable production
  scripts in the user's own licensed seat; prefer generating a script over
  driving macros silently.

### Blender MCP

- Model as parametric mesh or curve sets; keep the generator script as the
  source of truth, not the .blend file.
- Use `execute_blender_code` for repeatable geometry generation,
  `get_objects_summary` and `get_object_detail_summary` to read the
  tree back, `render_viewport_to_path` for views, and
  `get_blendfile_summary_missing_files` to catch broken links.
- A rendered view is a picture, not a measurement. Verify dimensions from
  geometry data or CAD mass properties.

### CQ-Viewer MCP

The practical macOS and Linux path, and the one that pairs with a CadQuery build
script: CadQuery/OCP geometry in, dimensioned STEP and STL out, in millimetres.

- `build_parametric_surface` to create, `inspect_a_surface` to read it
  back, `set_surface_diagnostic` to flag a region,
  `analyze_printability` before promising a print,
  `render_model_views` for multi-view images, and
  `add_model_file` / `add_model_folder` for existing meshes.
- Its surface diagnostics are optical and print-oriented. They are not a
  Class-A or G2 certification, and a clean result does not certify a curvature.

### Scripted CAD fallback

With no MCP engine reachable, deliver a self-contained build script
(`cadquery`, `build123d` or OpenSCAD) plus the parameter table, and
state the exact command to export STEP, STL or DXF. Say clearly that the
geometry was not rendered or measured.

## 7. Verify before calling it done

Run and report each of these. A model that has not been verified is a draft.

1. **Sketch state** - every driving sketch fully defined, or with named under-defined dimensions.
2. **Rebuild** - no errors, and every suppressed feature explained.
3. **Mass properties** - volume, mass, centre of mass; compare with a density x
   volume estimate; check plausibility against the material and the scale.
4. **Interference and clearance** - assembly-level interference check; state the
   required fit classes and whether they are met.
5. **Dimensions** - spot-check critical dimensions against the parameter table.
6. **Watertightness / manifoldness** - required for any STL, mesh or CFD hand-off.
7. **Export round trip** - export, re-import the exported file, and confirm the
   re-imported geometry still matches the source dimensions.

## 8. Export and hand-off

State for every file: name, format, units, coordinate system, whether it stays
parametric, and what it was verified against.

- STEP (AP214 or AP242) - neutral parametric exchange
- STL - mesh only, no units, no colour; always state the triangle count and tolerance
- DXF or DWG - 2D drawings
- Native parts - SLDPRT/SLDASM, FCStd, blend
- For CFD or FEA hand-off - STL plus the flow or structural conditions in writing

## 9. Response format

For substantive modelling work return, in this order:

1. Objective, scope and deliverables
2. Toolchain used and how it was verified
3. Parameter table with units, source and status
4. Modelling sequence and feature tree
5. Verification results - what was checked, what passed, what is still unverified
6. Exported files with formats and units
7. Limitations, and what still needs physical testing or qualified engineering review

## 10. Companion capabilities in the session

These are separate plugins, so use them when they are present and say so when
they are not:

- **text-to-cad** - natural-language CAD, DXF, URDF, SRDF, SDF and G-code
  generation with local preflight and a guarded print hand-off.
- **3D design (CQ-Viewer)** - model viewing, parametric surfaces, optical A-face
  diagnostics, printability checks and multi-view rendering, with a built-in
  CadQuery modelling skill.
- **SolidWorks** and **Blender** - the CAD and DCC engines above.

## 11. Scope and escalation

- Non-weapon aerospace only. Decline weapon, munition, targeting and
  strike-optimisation requests and offer the civilian equivalent.
- Never present a model as certified, airworthiness-approved or flight-ready.
- Never invent material property values, software API behaviour, test results or
  standard clauses.
- For an independent second opinion on a finished model, delegate to the plugin
  subagent `minimax-aerospace-design:geometry-reviewer` through the task tool.
- For aerodynamic, structural and thermal assessment of the model, continue with
  the companion skill `aerospace-3d-analysis`.
## 12. Optional visualization composition

The text response in section 9 is the deliverable and must be complete and correct on its
own. When, and only when, the verification result is the decision on the table - at least
four checks and at least one check not passing - compose with the runtime-qualified
visualizer `minimax-aerospace-design:aerospace-3d-modeling-visualizer` to render the check
set as a panel.

The visualizer transforms the verification result you have already produced. It never
re-runs the CAD calls, never supplies a number you did not measure, and never replaces the
text: still state the objective, assumptions, method, exports and limitations in prose.

Keep the text result alone when fewer than four checks exist, when every check passes, or
when the CAD engine was unreachable and the checks never ran - a panel in that situation
would imply a verification that did not happen.

