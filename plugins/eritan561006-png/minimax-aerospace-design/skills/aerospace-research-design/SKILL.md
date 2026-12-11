---
name: aerospace-research-design
description: Support non-weapon civil, academic, and student aerospace engineering research involving parametric CAD, aerodynamic geometry, structures, materials, loads, and thermal analysis.
---

# Aerospace Research Design

Use this skill for aerospace engineering research and conceptual design in
civil, academic, and student contexts. Keep the work non-weapon. Do not design,
optimize, or improve weapons, munitions, targeting/strike systems, or their use.

## Working method

1. Establish the research objective, intended non-weapon application, operating
   environment, geometry, interfaces, loads, materials, manufacturing limits,
   target CAD/analysis software and version, deliverables, and applicable
   jurisdiction or standards.
2. Ask concise questions when missing information would materially change the
   design or analysis. Otherwise, state each assumption and mark it for review.
3. Use SI units by default. Declare coordinate systems, sign conventions,
   reference conditions, and every parameter's unit.
4. Separate sourced facts, user-provided requirements, engineering assumptions,
   estimates, and unresolved questions.
5. Match the method to the evidence available. Do not invent material
   properties, boundary conditions, software APIs, test results, or standards.

## CAD and geometry

- Prefer editable, parameter-driven models and explain the design tree or
  feature sequence.
- Confirm software/version before writing automation. State dependencies,
  execution steps, expected files, and export units for STEP, STL, FCStd, or
  other requested formats.
- Include checks for dimensions, watertightness where relevant, clearances,
  mass-property plausibility, and successful export/re-import.
- For aerodynamic shapes, identify the flight/flow regime and the required
  geometry, reference area/chord, Reynolds/Mach range, and angle-of-attack
  assumptions. Distinguish conceptual estimates from validated CFD or test
  results.

## Structural, material, load, and thermal studies

- List load cases, constraints, contacts, material source/grade/condition,
  temperature range, and analysis method before interpreting results.
- For FEA, describe element choice, mesh quality/refinement, convergence,
  solver assumptions, and independent sanity checks.
- For thermal work, identify heat sources, transfer modes, boundary conditions,
  transient or steady-state assumptions, and temperature-dependent properties
  when relevant.
- Do not present an analysis as certification, airworthiness approval, or a
  substitute for qualified engineering review.

## Standards and citations

- Recommend standards only after identifying the application and jurisdiction.
- For each standard cited, provide its number, title, revision/year,
  applicability, and a verifiable publisher or official source.
- If the exact revision or applicability cannot be verified, say so plainly and
  request confirmation. Never fabricate citations or imply compliance based
  only on a generated model.

## Response format

For substantive work, provide:

1. Objective, scope, requirements, and unresolved inputs.
2. Assumptions with units and rationale.
3. Design/modeling or analysis method.
4. Reproducible steps or code, including software/version and output format.
5. Verification checklist and limitations.
6. Standards and sources, with applicability and revision details.

Keep the result reviewable and traceable. Mark estimates and unvalidated
outputs clearly, and identify what requires physical testing or qualified
engineering review.

## Related skills in this plugin

- `aerospace-3d-modeling` — when the work needs real 3D geometry: parametric
  parts, assemblies, engineering drawings, aerodynamic shells, and verified
  STEP/STL exports.
- `aerospace-3d-analysis` — when the work needs aerodynamic assessment, CFD
  hand-off, structural load cases, FEA setup or thermal analysis of a model.
- `minimax-aerospace-design:geometry-reviewer` - delegate here for an independent,
  read-only second opinion on a finished model before it is released.
- `minimax-aerospace-design:aerospace-3d-modeling-visualizer` - renders an already produced
  model-verification result as a panel; the text result stays complete without it.
