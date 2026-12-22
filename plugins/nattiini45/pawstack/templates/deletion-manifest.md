# Deletion manifest

Required before deleting user data, source, uncommitted work, shared worktrees, or any path not created as ephemeral scratch by the current run (3-class deletion authority; `E9`, `E12`).

- **Date / timestamp:**
- **Host / repo / HEAD SHA:**
- **Data class:** `user-data` | `source` | `uncommitted-work` | `shared-worktree` | `external-artifact`
- **Owner / source of files:**
- **Total size:**
- **Recovery method (backup, git ref, archive path, or irreversible):**
- **Owner approval receipt (quote + timestamp):**

## Target list

| Path | Size | Reason for removal | Protected-path check |
|---|---:|---|---|
| `<exact path>` | `<bytes>` | `<reason>` | Verified not in protected list |

## Protected paths verified untouched

- `<path>` — `<read-back confirmation>`

## Post-delete read-back

- Targets confirmed absent: `<command + output>`
- Protected paths confirmed intact: `<command + output>`
- Free space before / after: `<before>` -> `<after>`
