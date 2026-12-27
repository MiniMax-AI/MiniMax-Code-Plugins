---
name: shared-references
description: Documentation library shared by the ARIS Skills in this Plugin. Read a file here when a Skill points at it; this directory is not a workflow and must not be run as one.
---

# shared-references

This directory is a **reference library**, not a workflow. The ARIS Skills in this
Plugin cite these documents when they need a shared convention: acceptance gates,
citation discipline, experiment integrity, output composition, reviewer routing, and
the host mapping for MiniMax Code.

## How to use it

- Do not invoke this as a Skill and do not run it as a procedure.
- When a Skill points at `shared-references/<file>.md`, read that file and follow the
  convention it defines for the step you are on.
- When you change a shared convention, update the file here and keep the citing
  Skills consistent with it.

## Files in this package

- `acceptance-gate.md`
- `assurance-contract.md`
- `capture-antipatterns.md`
- `citation-discipline.md`
- `compute-env-contract.md`
- `effort-contract.md`
- `evidence-precheck.md`
- `experiment-integrity.md`
- `external-cadence.md`
- `fan-out-pattern.md`
- `injection-hygiene.md`
- `integration-contract.md`
- `mcode-host.md`
- `output-composition.md`
- `output-language.md`
- `output-manifest.md`
- `output-versioning.md`
- `resumable-runs.md`
- `review-scope-limits.md`
- `review-tracing.md`
- `reviewer-backends.md`
- `reviewer-independence.md`
- `reviewer-routing.md`
- `skill-governance.md`
- `taste-calibration.md`
- `venue-checklists.md`
- `wiki-helper-resolution.md`
- `writing-principles.md`
