---
name: aixcut-known-errors
description: "Troubleshoot rejected Aixcut calls by stable error code. Use for Tool failures. Do not use for ordinary editing. Chinese triggers: 报错、失败、为什么报错、无法使用."
---

# Aixcut Error Recovery

## Conversation guidance

Explain what failed, whether work may have partially completed, and the next recovery step. Continue safe recovery when the error contract allows it. If user action is required, name it and state what to retry or inspect afterward. Never present an uncertain state as a success or a definite failure.

Use `error.code`, `error.type`, `error.retryable`, and `error.next_action` to choose recovery. Never branch on `error.message` text. A rejected response is not a successful edit.

## `next_action` kinds

| kind | Meaning |
| --- | --- |
| `none` | Recovery requires a user decision. |
| `resolve_input` | Correct the input or ref before retrying. |
| `retry` | Retry the same request after `after_seconds`. |
| `poll` | Poll the same `job_id`. |
| `receipt` | Confirm the original mutation with its original identity before dependent writes. |
| `open_editor` | Open the required page first. |
| `reauthorize` | Clear the host's stale local OAuth credential, complete OAuth once, then retry only when the live contract explicitly allows it. Do not repeat business calls with the inactive grant. |
| `run_helper` | Run the specified local helper first. |
| `wait_then_read` | The action was accepted but is still running. Wait `after_seconds`, then call the specified read endpoint. Do not report completion or resubmit the action. |

## Input and contract errors

- `MCP_ARGUMENTS_INVALID`, `MCP_ARGUMENT_UNKNOWN`: A field is missing, has the wrong type, or is not allowed. Send only fields declared by the selected Tool Schema.
- `MCP_ACTION_INVALID`, `MCP_VIEW_INVALID`, `MCP_OPEN_TARGET_INVALID`: Use a supported action or view.
- `MCP_IDEMPOTENCY_KEY_INVALID`: Generate a new UUID v4 for `idempotency_key`.
- `MCP_ACTION_UNSUPPORTED`: Choose a Tool that supports the requested action.
- `MCP_LAYOUT_CLIP_UNSUPPORTED`: The target has no visual content. Layout applies only to video and image clips, not audio or text.
- `MCP_MOTION_CLIP_UNSUPPORTED`: Object motion applies only to a real video clip without composition content. Do not retry it on text, image composition, or authored Composition clips; use that clip's own animation model instead.
- `MCP_CANVAS_PRESET_INVALID`: Use one of the returned `supported_presets` or explicit `width` and `height`. Do not guess aliases that are not in the live list.

## Authorization and project context

- `MCP_SCOPE_REQUIRED`: The current grant lacks a required scope. Let the MiniMax Code client reauthorize; do not bypass the scope with another Tool.
- `MCP_AUTH_GRANT_INACTIVE` (normalized from `CLIPOS_401001`): The OAuth grant was revoked or expired. Clear the local credential, let the MiniMax Code client reauthorize once, and do not retry the rejected business call with the old token.
- `MCP_PROJECT_CONTEXT_REQUIRED`: No Project is active. Ask the user to select one or use `aixcut_open(target="project")` to enter a Project.
- `MCP_PROJECT_NOT_FOUND`, `MCP_PROJECT_NOT_INITIALIZED`: Confirm the target Project before continuing.

## Mutation conflicts and uncertain state

- `MCP_MUTATION_SERVER_REJECTED`: Read the latest snapshot and regenerate the operation. Do not replay the old payload unchanged.
- `MCP_PLAN_REQUIRED`: Attach the complete `plan_context` from `details.example`; use the current Project, Timeline and revision. Do not probe fields one at a time.
- `MCP_PLAN_SCOPE_CONFLICT`: Correct only the reported refs/actions. For deletion, use `details.missing_delete_refs` or `details.required_delete_refs`; never put the Timeline id in `delete_refs`.
- `MCP_ARGUMENT_UNKNOWN`: Use `details.accepted_fields` and retry with the declared field names only.
- `MCP_PLAN_REVISION_STALE`: Re-read once, then retry the same intended change with the current revision. If the prior response included `MCP_CAPTION_AUTO_REGENERATED`, its final `revision_after` is authoritative; never replay the root write.
- `MCP_CAPTION_AUTO_REGENERATED`: This is a derived-write warning, not a failed edit. Continue from the same response's `revision_after`; do not reuse the plan's pre-write revision.
- `NLE_IDEMPOTENCY_CONFLICT`: The key is already bound to a different project, timeline, or action. Read the timeline and confirm whether the earlier write already achieved the intent before redoing. A same-key retry against the same target is reported as a replay instead, not as this error.
- `MCP_TRACK_ENSURE_NOT_APPLIED`: Read-back found no track. Confirm the original receipt and current timeline before correcting anything; an absent projection alone does not authorize a new-key write.
- `TIMELINE_ACTIVATION_DEFERRED`: The timeline mutation succeeded, but the visible Project page was not switched to the new timeline. Bring the target Project page online if needed, call `aixcut_frontend(action="activate_timeline", timeline_id=...)`, and verify the returned `status` is `ready` before reporting that the new timeline is visible.
- `MCP_CANVAS_DEFAULTED`: This is a warning, not a failure. A `0×0` canvas was set to `1920×1080`. If portrait or another ratio is required, use `aixcut_project(action="canvas", project_id=..., timeline_id=...)` to override it.
- `MCP_MUTATION_LOCAL_REJECTED`: Local validation failed, usually because a ref is stale or a range is out of bounds. Read fresh data and correct the input.
- `MCP_PROJECTION_BARRIER_TIMEOUT`, `MCP_ZERO_QUERY_UNAVAILABLE`: The read did not finish before timeout. Retry the same read parameters.
- `MCP_MUTATION_STATUS_UNKNOWN`: Preserve the original identity and query `aixcut_read(view="mutation_receipt")`. Never treat a timeout or absent receipt as proof the write failed.

## Browser and local media errors

 - `MCP_FRONTEND_NOT_BOUND`: This grant has never been bound to a browser client. Call `aixcut_open(target="project", project_id=...)` once, immediately pass the complete `result.browser_handoff.url` to a private browser opener as described in aixcut-projects (stop page actions if unavailable), then call `page_status`. Do not compose a plain Project URL.
 - `MCP_FRONTEND_CLIENT_OFFLINE`: This is not an OAuth failure; the current MCP grant has no active browser connection. Call `aixcut_frontend(action="page_status")` first. Continue only when `presence_connections >= 1` and the requested Project appears in `pages` (use `requested_project_id` and `online_pages` to distinguish another Project). If the target is absent and this turn has not performed the formal handoff, call `aixcut_open(target="project", project_id=...)` once and immediately pass its complete handoff URL to a private browser opener as described in aixcut-projects (stop page actions if unavailable). The host result `queued` only means the request is queued. After the handoff, check `page_status` once; if the target remains offline, ask the user to open or switch to it in the same MCP session. Retry the original page action at most once; never resubmit imports or loop through opens.
- `MCP_FRONTEND_PAGE_NOT_ACTIVE`: The client is online, but the active page belongs to another Project or workspace. Use `details.online_pages` and `requested_project_id` to tell the user which Project to switch to.
- `MCP_FRONTEND_CAPABILITY_UNAVAILABLE`: The page and Project are online, but the page has not reported support for this action. Wait 15–30 seconds and retry once; if still unavailable, report it.
- `MCP_MEDIA_TYPE_MISMATCH`: The selected source is not compatible with the requested media operation. Read `aixcut_read(view="sources")` and choose a source whose media type matches the operation.
- If the browser failure is unclear, call the read-only probe `aixcut_frontend(action="page_status")`. It returns `bound_frontend_client_id`, `binding_error`, `presence_connections`, `online_project_pages`, `online_studio_pages`, and `pages` without throwing an offline error. Use the result to decide whether the user must open a page, switch Projects, or wait.
- Do not repeatedly resubmit the same request for any of the four browser states above. Do not loop through project opens while offline or use another Tool to pretend a page-only action succeeded.
- `MCP_FRONTEND_TIMELINE_STALE`: The timeline changed. Read it again before capturing frames.
- `playback_state=blocked_by_user_playback`: The user is controlling playback. Do not retry it as a tool failure and do not take over playback; keep the audio interval unjudgeable unless separate playback/listening evidence exists.
- `MCP_FRONTEND_EXPORT_INVALID`, `MCP_EXPORT_INVALID_INPUT`: Page export parameters are invalid (format, dimensions, or frame rate). Correct the parameters and retry once; do not replay unchanged input.
- `MCP_EXPORT_ALREADY_RUNNING`: Do not start another export and do not poll automatically. Tell the user an export is already active so they can finish or cancel it in the page.
- `MCP_EXPORT_FAILED`: Page rendering failed. Report `error_message`; do not replay unchanged input. If one corrected retry fails, stop and report it.
- `MCP_EXPORT_CANCELLED`: The user cancelled the page export. Report cancellation; do not retry it as a failure.
- `RENDER_SEQUENCE_NOT_FOUND`: The headless render job bound a `timeline_id` that does not exist in this Project. Re-read the Project, bind `timeline_id` to the timeline you actually inspected, and submit once; never replay the same id.
- `RENDER_CANVAS_SIZE_INVALID`: The bound timeline has no canvas size, so the render would produce a black frame. Report the timeline and ask the user to set its canvas size in the editor; do not submit the same export again.
- `CAPTURE_PERMISSION_REQUIRED`: Browser permission for local media expired after a refresh or browser change. Ask the user to click anywhere in the Project page (or use its “Fix now” control), then retry the original request. Do not re-import the media or bypass the page.
- `MCP_LOCAL_MEDIA_BRIDGE_UNREACHABLE`: The bridge URL cannot serve the file because the bridge stopped, expired, moved, or its allowed origin does not match the Project editor origin. Inspect the bridge state and compare `allowed_origin` with the target Project page/editor origin. If they differ, rerun the helper with `--no-reuse --allowed-origin <project-editor-origin>`, then retry the failed import once with the new URL. Ask for manual upload only after that bounded recovery fails. Never invent a URL.

Read `export_timeline_status` only if the user explicitly asks to inspect an export they already started. The default export flow ends when the user-facing prompt opens.

## Server and rate-limit errors

- `MCP_RATE_LIMITED`: Wait `retry_after_seconds`, then retry the same request.
- `MCP_CLIPOS_UNAVAILABLE`, `MCP_CLIPOS_REQUEST_FAILED`, `MCP_INTERNAL_ERROR`: These indicate a server failure and may be retried. Stop and report after repeated failures.

## Generation errors

- `MCP_PROVIDER_TIMEOUT`, `MCP_PROVIDER_TASK_FAILED`: Report the Job's `error_code`. Do not submit a replacement job automatically.

## Speech generation errors

Read the current draft before correcting unavailable paragraph numbers or changed order. Refresh the speech catalog for unavailable voice identities. A rejected or changed quote needs a new accepted quote; an uncertain submit keeps its original frozen recovery and per-paragraph operation identities. Query known Jobs first and resume only the original recovery when needed; never regenerate successful children to repair an unknown sibling.

## Transcript and source-analysis errors

- `MCP_CAPTION_TRANSCRIPT_PENDING`: Voice audio exists or is on the timeline, but transcription is still running. Do not render voice again or fabricate captions. Reread the source later; run caption `regenerate` only when its status is `available`.
- `MCP_SOURCE_TRANSCRIPT_MISSING`, `MCP_SOURCE_TRANSCRIPT_OUTDATED`, `MCP_SOURCE_TRANSCRIPT_EMPTY`: The source is already in the Project, but its transcript is missing, stale, or empty. Follow `transcript_status` in the error details; re-importing is not the remedy.
- `MCP_SOURCE_WORD_TIME_LIMIT_INVALID`: A `source_lines` request for word-level timing has more than 50 rows. Lower `limit` or narrow the request with `selectors`.
- `MCP_SOURCE_LINES_RESPONSE_TOO_LARGE`: A single transcript record exceeds the safe response size. Do not repeat the request. Continue any steps that can use text and timing, then report the oversized record.

## User-facing reports

When a call fails, state which Tool failed, the exact error code, and what the user needs to do next. Explain in the user's current conversation language. Never present a failed action as successful or claim a fix without read-back evidence.

### Unknown mutation recovery

For `MCP_MUTATION_STATUS_UNKNOWN`, do not replay the payload or mint a new UUID. Preserve the returned `mutation_id`/`idempotency_key`, query `aixcut_read(view="mutation_receipt")`, and follow its `next_action`. `pending`, `unknown`, and `not_found` remain unresolved; only the receipt's authoritative `applied`, `duplicate`, `noop`, or `rejected` status permits a dependent write. A same-identity retry is allowed only when the live contract explicitly returns that recovery action.
