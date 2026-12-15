# Visual Effects Actions

All mutation rows use `action` as the discriminator and require a UUID `idempotency_key`. The action tables below are the complete ownership map for this Skill.

| Tool | action | Input and effect |
|---|---|---|
| aixcut_effect | add | Add one effect (`owner`), same effect to many clips (`owners`), or an `items` batch. |
| aixcut_effect | update | Patch one or many effects (`target` / `targets`); omitted fields stay unchanged. |
| aixcut_effect | set | Replace the complete effect list for `owner`; empty items clears it. |
| aixcut_effect | delete | Delete one or many explicitly selected effects (`target` / `targets`). |
| aixcut_effect | reorder | Set the complete effect order for one owner with `ids`. |
| aixcut_transition | add | Add one transition (`from`/`to`) or an atomic batch (`items`) across contiguous cuts. |
| aixcut_transition | update | Patch one or many transitions (`target` / `targets`). |
| aixcut_transition | set | Define or clear the transition for one clip pair. |
| aixcut_transition | delete | Delete one or many explicitly selected transitions (`target` / `targets`). |
| aixcut_mask | add | Add a shape, path or clip-matte mask to a clip. |
| aixcut_mask | update | Patch one mask while preserving its explicit source. |
| aixcut_mask | set | Replace the complete mask list for one clip. |
| aixcut_mask | delete | Delete one explicitly selected mask. |
| aixcut_mask | reorder | Set the complete mask order for one clip. |
| aixcut_group | add | Create a clip group and its members atomically. |
| aixcut_group | update | Patch one group's metadata, anchor or payload. |
| aixcut_group | set | Replace the complete set of clip groups. |
| aixcut_group | delete | Delete one group while retaining its clips. |
| aixcut_node | add | Add an authored node under a composition group. |
| aixcut_node | update | Patch one existing authored node. |
| aixcut_node | set | Replace one authored node definition. |
| aixcut_node | delete | Delete one authored node and its descendants. |
| aixcut_node | move | Reparent or reorder a node without changing its definition. |
| aixcut_component | add | Add one complete clip or track component. |
| aixcut_component | update | Patch one component payload or schema metadata. |
| aixcut_component | set | Replace the complete component list for one owner. |
| aixcut_component | delete | Delete one explicitly selected component. |
| aixcut_generator | add | Add a source-free generated clip and its binding component. |
| aixcut_generator | update | Patch a generator binding, parameters or clip timing. |
| aixcut_generator | set | Replace all generators on one video track. |
| aixcut_generator | delete | Delete one generated clip. |
| aixcut_motion | set | Set one authored motion phase on one or many clips (`owner` / `owners`). |
| aixcut_motion | update | Patch an existing motion phase on one or many clips (`owner` / `owners`). |
| aixcut_motion | delete | Delete one motion phase on one or many clips (`owner` / `owners`). |
| aixcut_motion | reset | Remove phase overrides from one motion phase (`owner` / `owners`). |
| aixcut_motion | clear | Clear all authored object motion on one or many clips (`owner` / `owners`). |
| aixcut_keyframe | add | Add one keyframe and create its track when needed. |
| aixcut_keyframe | add_group | Capture several properties together, preserving existing points. |
| aixcut_keyframe | update | Patch one keyframe. |
| aixcut_keyframe | set | Replace all keyframes for one owner property. |
| aixcut_keyframe | delete | Delete one explicitly selected keyframe. |

| Tool | action | Input and effect |
|---|---|---|
| aixcut_frontend | capture_timeline_frames | Capture representative frames from the edited timeline. |
| aixcut_frontend | playback_check | Check the edited timeline plays through the requested range. |

## Read Views

Read `effect`, `transition`, `mask`, `group`, `node`, `component`, `generator`, `motion` and `keyframe` after writes. Read `effect_catalog`, `transition_catalog`, `mask_catalog`, `generator_catalog`, `motion_catalog` and `keyframe_catalog` before choosing capabilities.

## Keyframe coordinates and units

- For 57% → 40% scale, query `keyframe_catalog` with the clip ref and use `visual.transform.scale`, `vec2`, and values `[0.57,0.57]` and `[0.4,0.4]`. The times are relative to the clip's visible start. Keep the source extent when moving the clip. Read current visible times after trimming or splitting.
- For a two-axis value, use `[x,y]` or the `{ "x": ..., "y": ... }` returned by a read. To edit only one axis, carry over the other. Picture position and size use project canvas pixels. Mask and path coordinates use normalized ratios.
- When a visual point returns `pose_value`, pass `value_space: "pose"` to edit the two values shown in Studio. The returned `value` holds the track contribution for exact curve copies.
- Read `author_time_ms` to inspect what is stored. For `media.speed-weight`, `source_time_ms` is the original media position and `local_time_ms` is its visible position under the speed curve. Higher weights play faster while keeping clip duration. `audio.gain-db` uses decibels.
- For an animated mask, use the mask ref and its property catalog. `position` and `size` are pairs. `pathPoint.0` is the first point of a closed path. Effect strength and color grade parameters use the installed effect instance ref.
- For a text, caption, or image composition, read `node` to find the node ID. Pass `owner` and `node_id` to `keyframe_catalog` and `keyframe`. Pass the same owner, node, property, and visible time for point edits. A move supplies `previous_local_time_ms` and the new `local_time_ms`. Node position axes are `transform.offsetPx.x` and `transform.offsetPx.y`. Scale and opacity are ratios.
- Reserve `set` for a complete replacement. On a time with a saved relational point, edit its `kf:` ref and pass only the fields to change. A point outside the clip window still has an author time and can be referenced by its ID.
- `hold` belongs to the outgoing segment, from that point to the next one. When moving or changing the value of one point, omit interpolation and handles to preserve its curve.

## Editing a keyed inset after a split

An inset starting at timeline 1000 ms has a keyed scale at local 400 ms. Split at timeline 1375 ms, then read the right clip and its curves on the same timeline. The visible point is now at local 25 ms. Use that right-side point's ref for the edit. On a copy, read the destination owner and its frame refs again. In the same pass, check the inset's mask, effect strength and dB gain at the start, the changing interval and the end.
