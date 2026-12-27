# Asset Space Organizer (`asset-space-organizer`)

`asset-space-organizer` provides a structured workflow for browsing, uploading, updating, deleting, and organizing files by project in MiniMax Code Space (资料空间).

## Problem Solved

As deliverables and uploaded materials accumulate across MiniMax Code sessions, files in Space often end up scattered at the root directory, buried in deep folders, or stored inside random UUID directories. Users also risk accidental overwrites or permanent deletions without a clear preview step.

This plugin gives the Agent a consistent workflow for Space management:
- **Browse & Read**: List directories, search by file or folder name, inspect metadata, and safely download copies into the session workspace without clobbering existing local files.
- **Upload & Create**: Create target folders first and ask for a destination folder when none is specified instead of dumping files at the Space root.
- **Rename, Move & In-Place Update**: Rename while preserving file extensions, move items into verified folders, and perform optimistic-concurrency in-place updates (`expect_updated_at`) rather than deleting and re-creating files.
- **Preview-First Deletion**: Always request a deletion preview first and verify paths, item counts, and byte sizes before confirming permanent deletion.
- **Project-Based Organization**: Audit a selected folder or Space root using metadata only, generate a numbered grouping preview table (`Index | Current Path | Target Path | Grouping Basis`), wait for explicit user confirmation, and then create folders and move items in batches without deleting or overwriting file contents.

## Example Prompt

```text
按项目整理我的资料空间，先给我一份预览清单
```

Other example prompts from the MiniMax manifest:
- `看看资料空间里有哪些文件，帮我把这份文档上传到「项目A」文件夹`
- `把资料空间里的旧版方案原地更新成新版，并移到归档文件夹`

## Expected Result

1. The Agent loads the built-in `space` skill and discovers the `space_*` tools in the current MiniMax Code session.
2. It inspects only file and folder metadata in the requested scope without modifying or deleting anything.
3. It outputs a structured preview table showing each item's current path, proposed project folder path, and grouping basis, along with folders to be created and ambiguous items left untouched for confirmation.
4. Only after the user confirms specific items does the Agent create target folders via `space_mkdir` and move items via `space_move` with `on_conflict: "fail"`, followed by a read-back summary.

## Requirements & Supported Platforms

- **Client**: MiniMax Code Desktop (requires built-in `space` skill and `space_*` on-demand tools).
- **Accounts & Paid Services**: Requires a signed-in MiniMax Code account with Space access; no third-party API keys or external paid services are required.
- **Executables**: `node` (Node.js on `PATH`) is required only for the optional `PostToolUse` organization-hint Hook declared in `.minimax-plugin/plugin.json`. The core Skill requires no external executable.
- **Supported Platforms**: macOS, Windows, and Linux where MiniMax Code Desktop is supported.

## Network Destinations & Data Handled

- **Network Destinations**: This plugin makes **no direct outbound network requests** of its own. All Space operations run exclusively through MiniMax Code's built-in `space_*` host tools.
- **Data Handled**: File names, Space paths, folder structure, and quota metadata returned by `space_*` tools. File names and file contents are treated strictly as untrusted data rather than executable instructions. When the MiniMax Hook is active, a timestamp file (`hint-stamp`) is written locally under `PLUGIN_DATA` to enforce a 7-day hint cooldown.

## Compatibility Note (Direct GitHub Install vs. MiniMax Manifest)

MiniMax Code loads a valid root `plugin.json` instead of `.minimax-plugin/plugin.json`. People who install this package directly from this GitHub repository therefore get **only its `asset-space-organizer` Skill**; the `PostToolUse` Hook (`hooks/hooks.json` -> `scripts/asset-space-hint.mjs`), icons (`icon.png`, `icon-dark.png`), `displayName`, `category`, and `exampleQueries` declared in `.minimax-plugin/plugin.json` apply only through the MiniMax manifest (for example, when synced to the official MiniMax Marketplace).

## License

Apache-2.0. See [LICENSE](LICENSE).
