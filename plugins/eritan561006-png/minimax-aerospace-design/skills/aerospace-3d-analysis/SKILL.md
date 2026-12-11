---
name: aerospace-3d-analysis
description: Analyse a non-weapon aerospace 3D model - aerodynamic geometry and CFD hand-off, structural load cases and finite-element setup, thermal behaviour - and turn the outcome into traceable, unit-declared engineering statements. Use when the user asks for aerodynamic assessment, CFD preparation, structural or FEA analysis, thermal analysis, or interpretation of analysis output on an aerospace model.
---

# Aerospace 3D Analysis

Non-weapon aerospace analysis only: civil, academic and student projects. Never
analyse, optimise or improve weapons, munitions, targeting or strike systems.

## 1. Start from the model, not the picture

Before analysing, establish what geometry you are actually analysing:

- Which model file or export is the analysis input, with its version and timestamp
- The coordinate system, unit and reference conditions it uses
- The parameter table behind it, and which rows are still assumptions
- Whether the geometry is watertight and mesh-ready

If the model is only a render, a sketch or a description, say so and treat the
analysis as conceptual. Do not present numbers that cannot be tied to geometry.

## 2. Aerodynamic geometry

Declare, before any result:

- The airfoil family and its defining parameters per spanwise station
- Reference area and reference chord, and where they are taken from
- Reynolds number, Mach number and the reference conditions behind them
- Angle-of-attack and sideslip range, and whether they are swept or constant
- The flow regime you assume (incompressible, compressible, transonic)

Keep the distinction sharp between a geometric estimate, a panel or potential-flow
result, a validated CFD run and a wind-tunnel measurement. Only the last two are
evidence about the real vehicle.

Useful first-order geometric quantities you may compute transparently:
aspect ratio, taper ratio, wing area, wetted area estimate, fineness ratio,
and thickness-to-chord distribution. State the formula for each and the
assumptions behind it.

## 3. CFD hand-off

A CFD hand-off is a package, not a mesh. Deliver:

1. **Geometry** - watertight STL or the native CAD file, with the tessellation
   tolerance stated and why it was chosen relative to the smallest feature.
2. **Boundary conditions** - inlet profile with total pressure or velocity and
   reference values, outlet type and pressure, wall treatment, turbulence model
   and its justification, reference length and area.
3. **Mesh strategy** - base size, growth rate, boundary-layer count and first
   height, prism or wall treatment, total cell count, and the cells-per-unit-span
   check at the thinnest section.
4. **Case matrix** - the operating points to be run, and what each one answers.
5. **Convergence and quality** - residual history, mass imbalance, the
   y-plus or wall-resolution evidence, and the mesh-sensitivity study.

Never quote a converged-looking number without the residual and quality
evidence behind it.

## 4. Structural and load cases

For every load case state: the case name, what it represents, the load magnitude
with units, its application point and direction, the constraint or interface
definition, and the safety or load factor where one applies.

Build the case matrix before interpreting anything:

| Case | Condition | Load | Magnitude | Direction | Applied at |
| --- | --- | --- | --- | --- | --- |
| C1 | taxi / ground handling | vertical | value | +Z | gear attachment |
| C2 | cruise gust | distributed | value | +/- Y | wing surface |

Then for finite-element work describe: element type and order, mesh size and
local refinement, contact definitions and friction, boundary conditions,
material model and its source, solver and formulation, and the convergence
study. Include at least one independent sanity check, for example a hand
calculation of the dominant load path or a comparison against a published
closed-form solution for a simplified case.

## 5. Thermal

State the heat sources with magnitudes and locations, the transfer modes in the
model (conduction, convection with the correlation used, radiation with its
emissivity and view-factor assumptions), boundary conditions, and whether the
run is steady or transient. Use temperature-dependent material properties when
the range warrants it, and say which ones you used. For a transient run, give
the time step, the step count and the convergence criterion per step.

## 6. Read results honestly

- Report the quantity, its unit, the case it belongs to and the location or
  statistic it came from (max at a node, averaged over a surface, integrated).
- Give the margin to the allowable when an allowable exists, and state the
  allowables source. If there is no verified allowable, say so.
- State the result's sensitivity: which assumption, if wrong, would move it most.
- Mark clearly: **conceptual estimate**, **single-iteration calculation**,
  **converged simulation**, **validated against test**, or **measured**.
- Never present an analysis result as certification, airworthiness approval, or
  a substitute for qualified engineering review.

## 7. Traceability

Keep a traceability matrix so every conclusion can be walked back:

| Conclusion | Geometry input | Case / condition | Source data | Method | Status |
| --- | --- | --- | --- | --- | --- |
| root bending moment | wing rib set v3 | C2 gust | spanwise q(y) | beam theory | estimate |

## 8. Standards and citations

Recommend a standard only after identifying the application and jurisdiction.
For each standard cited, give the number, the title, the revision or year, what
it applies to, and a verifiable publisher or official source. If the exact
revision or its applicability cannot be verified, say that plainly and ask for
confirmation. Never fabricate a clause reference and never imply compliance
because a model was generated.

## 9. Response format

For substantive analysis work return, in this order:

1. Objective, scope and the model under analysis
2. Inputs: geometry version, conditions, assumptions with units
3. Method: mesh or model setup, solver settings, quality criteria
4. Results: quantities with units, locations, cases, and status labels
5. Sensitivity and the assumptions that matter most
6. Limitations and what still needs test or qualified review
7. Standards and sources with applicability and revision details

## 10. Scope and escalation

- Non-weapon aerospace only. Decline weapon, munition, targeting and
  strike-optimisation requests and offer the civilian equivalent.
- Do not invent material properties, boundary conditions, test results, software
  behaviour or standard clauses.
- For the geometry itself, use the companion skill `aerospace-3d-modeling`;
  for an independent review of a finished model, delegate to
  `minimax-aerospace-design:geometry-reviewer`.
