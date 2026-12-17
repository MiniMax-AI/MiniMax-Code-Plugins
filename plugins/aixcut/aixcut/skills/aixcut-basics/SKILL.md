---
name: aixcut-basics
description: "Mandatory entry for every Aixcut task: context, intent routing, read-before-write, refs, idempotency, async jobs and host boundaries. Load before any MCP call. Do not use alone: pair with one specialist workflow. Chinese triggers: 项目、时间轴、字幕、配音、生成、导出、报错."
---

# Aixcut MCP Basics

For one source with simple cuts and titles follow the short path in [timeline editing](../aixcut-timeline-editing/SKILL.md). Preserve embedded original audio without extracting a second copy. Reuse returned refs and read only relevant sections of action references.

Follow [language](references/language.md), [conversation guidance](references/conversation-guidance.md), and [ownership](references/model.md). Select one main workflow with [intent routing](references/intent-routing.md); load specialist Skills only at their owned stages.

When no installed Aixcut Skill is available, call `aixcut_agent_bootstrap(action="start", intent=...)` before using other Aixcut tools. Installed plugin Skills take precedence and do not need that bootstrap call.

Resolve <plugin-root> from this installed Skill (two directories above its directory). Use helpers only from that package. If Aixcut tools are missing, check /mcp and follow the [setup guide](../../README.md). Stop until the user connects Aixcut. Never write client configuration or handle credentials for them.

Shared Core policy lives in [orchestration](../../references/core/orchestration.md) and [workflow boundaries](../../references/core/workflow-boundaries.md). Live schemas and current user authorization remain authoritative.

Inspect `active_project_id`. If empty, ask for a Project name or `project_id`; never choose the first listed Project.

For creator actions, use `aixcut_creator` only if listed by the host. Prefer an explicit confirmed `project_id`; omit it only if the active Project matches the intended target and the schema permits. On `MCP_PROJECT_CONTEXT_REQUIRED`, ask for a Project. Schedule creation and updates accept prompts up to 5000 characters, synthetic avatar previews up to 2000. Never truncate silently.

Before the first edit of a new standalone video or deliverable, do not assume `active_project_id` is the intended target. Unless the user says to continue it or provides a `project_id`, ask once: create a new Project or continue `<title/id>`? Recommend a new Project. Never silently reuse or overwrite it.

Read before writes; use returned refs. Reuse read evidence while Project, timeline, and revision are unchanged. A successful write invalidates `plan_context`; reread the affected Timeline, update `base_revision` from `revision_after`, and rebuild `plan_context` before the next mutation.

Keep independent read calls parallel. Structural writes on the same timeline stay serial. Group same-action items in one call and keep per-item timing, style, and highlight data inside each item. Only the live Tool Schema decides what may be combined. Read affected views after each atomic batch.

Reuse `idempotency_key` only for identical, explicitly permitted retries. For `status_unknown`, confirm the receipt before taking any dependent write. For `async`, follow `job_id` and `next_action` until terminal. Business fields are in `result`; `noop` is final, `applied_with_warning` requires reporting warnings.

The Host handles OAuth; do not call `aixcut_login` first. Never use curl, direct database writes, invented server paths or results, bypass permissions, or expose tokens. Verify responses before reporting success.

## Intent and recovery contract

For every request use `intent → inspect → plan → execute → verify → deliver`. Mechanical edits stay narrow: add voice, music, B-roll, Motion Graphics, or export only when requested. Heavyweight actions — export, generation or submission, deletion, and overwrite — require explicit user authorization and never serve as checkpoints. Assembly may expand scope only after `EditPlan` names the stages.

On `status_unknown`, keep the original `idempotency_key`/`mutation_id` and query `aixcut_read(view="mutation_receipt")`; `pending`, `unknown`, and `not_found` remain unresolved until `applied`, `duplicate`, `noop`, or `rejected`. Never create a new key for a lost response. Save a `Checkpoint` with Project, timeline, revision, mutation identity, and next action before leaving a recoverable stage.

Use packaged `node <plugin-root>/scripts/workflow-host.mjs`. Validate `EditPlan`, attach `plan_context` to every planned mutation, and follow [executable workflow](references/workflow-host.md). After each batch, save a Checkpoint; only `persisted: true` proves cross-turn storage. On resume, inspect Project/timeline/revision, then call `resume` with `{plan_id,current:{project_id,timeline_id,revision}}`. Follow `next_step`; never replay completed steps. Without a host directory, work is not durable.

Default repair budget: one schema correction, two revision-conflict read/replan cycles, and two provider attempts per generation target. Save a Checkpoint when exhausted and report the recoverable state.
