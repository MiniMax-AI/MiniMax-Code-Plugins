# context-memory

Long-term memory for MiniMax Code: append-only session notes, compaction checkpoints, and
searchable topics organized by level. Cross-project preferences stay with MCode's built-in
memory; this Plugin covers what that memory does not, namely per-session facts you can search
later.

## What you get

- **MCP server `context-memory`** with nine tools: `memory_note`, `memory_notes`,
  `memory_search`, `memory_read`, `memory_topics`, `memory_topic_write`, `memory_promote`,
  `memory_checkpoint` and `memory_doctor`.
- **Skill `memory-dream`**: merges undistilled notes into topics when you ask to tidy the
  memory store.
- **Two command hooks** on mcode 0.4.0+:
  - `SessionStart` injects at most 4000 characters into the conversation: a summary of the
    current session's own undistilled notes (at most 8, with the total stated in the heading
    when there are more), the latest compaction checkpoint of the current session (only after
    a compaction or a resume; its heading line plus the newest messages are kept within 1800
    characters, and the section title is extra), the topic index and a short usage note. Notes and checkpoints
    are limited to the current session; the topic index (names, levels and sizes, at most 20
    topics) covers the whole store and is injected into every session. Notes written without
    a `session_id` are never injected; they can still be found with `memory_search`,
    `memory_notes` and `memory_read`.
  - `PreCompact` writes one checkpoint into the Plugin's own `mem.db` before the context is
    compacted, without asking: the last messages of the transcript, at most 14, each cut to
    500 characters and the whole body kept under 6000 characters (the oldest messages are
    dropped first). It calls no model and writes nothing to the host session store. It skips
    the write when the same session already has a checkpoint with the same trigger in the
    last 120 seconds; checkpoints without a `session_id` are de-duplicated by trigger alone.
    A transcript path that cannot be read leaves one diagnostic line on stderr and writes
    nothing. An unusual `trigger` from the host is normalized instead of dropping the
    checkpoint: control characters become spaces, the value is cut to 200 characters, and a
    blank value becomes `auto`. Set the environment variable `CONTEXT_MEMORY_AUTO_CHECKPOINT=0`
    to turn the automatic write off.

## Try it

Prompt:

> Save a note: the response fields of API MB1527 must not change.

Expected result: the agent calls `memory_note` and reports the id of the new note. Then ask:

> What did I note about the API constraint?

Expected result: `memory_search` returns the note and `memory_read` returns its full text.
Saying "tidy the memory store" runs the `memory-dream` Skill, which promotes undistilled notes
into topics and reports any topic that is over its size limit.

## Requirements

- Node.js 22.13 or newer on `PATH`. The server uses the built-in `node:sqlite`, and 22.13 is the
  first release that needs no `--experimental-sqlite` flag. On Node.js 22 the first load prints
  one `ExperimentalWarning` line to stderr; it is harmless.
- MiniMax Code with Agent Plugins 1.0 support for the MCP server and the Skill.
- mcode 0.4.0 or newer for the two hooks. They are declared inline in
  `.claude-plugin/plugin.json`, and the scripts sit in `io.minimax.mcode/hooks/scripts/`, the
  location `proposals/hooks-v0.4-spec.md` prescribes. Each hook has `timeout: 8`, in seconds:
  the unit and the shape follow the spec's example, which uses `timeout: 5`. Hooks are not part of the portable Agent Plugins 1.0 surface,
  so on mcode 0.3.x only the MCP server and the Skill load.
- No account, no paid service, no API key.

## Data and network

- Everything is stored in one local SQLite file, `mem.db` (plus `-wal` and `-shm` while it is
  open), under the Plugin data directory. The only other file the Plugin writes is the pointer
  file `dir.txt` described below. The directory is created with mode `0700` and the
  files with mode `0600`. Nothing is written to MiniMax Code's own session store or memory.
- `<data root>` is `MINIMAX_DATA_DIR`, or `MAVIS_DATA_DIR` when that is unset, or `~/.minimax`.
- The data directory is resolved in this order: `PLUGIN_DATA` (or
  `MINIMAX_PLUGIN_DATA`) when the host provides it; otherwise the path in
  `<data root>/plugin-data/context-memory/dir.txt`, which a process that has `PLUGIN_DATA`
  keeps up to date for processes that do not; when no pointer is usable, the host convention
  directory `<data root>/v2/plugin-data/hooks/context-memory` if it exists and the fallback
  directory holds no database yet; otherwise the fallback directory
  `<data root>/plugin-data/context-memory`. The pointer is written only after the target
  directory is confirmed usable, it is not rewritten when the value is unchanged, and a
  failed write leaves one diagnostic line on stderr. It is written through a temporary file
  and an atomic rename, and a failed write deletes that temporary file. A `PLUGIN_DATA` outside the data root,
  or whose real path is outside it through a symbolic link, is used as given and never
  written to the pointer. The pointer is compared by real path, so a data root that is a
  symbolic link works; on Windows a path on another drive, or a UNC path, counts as outside
  the data root and is never written to the pointer. If the pointer names a directory inside
  the data root that no longer exists, the tools report an error instead of silently using a
  different database; when both the fallback and the convention directory hold a database,
  the fallback one is used and one line is written to stderr.
- When the pointer is created or changed while another directory (the fallback or the
  convention directory) already holds a database, one line is written to stderr: content
  written there earlier is not visible in the new location.
- The five read-only tools (`memory_notes`, `memory_search`, `memory_read`, `memory_topics`,
  `memory_doctor`) resolve the directory without creating anything. They never create a
  directory, a database or the pointer, and on a data directory that has no database yet they
  answer as an empty store. Opening an existing database may still let SQLite create its own
  `-wal` and `-shm` sidecars.
- Search uses an FTS5 trigram index when the SQLite build provides one and falls back to a
  substring match otherwise. The fallback prints one diagnostic line to stderr, and
  `memory_doctor` reports the active mode as `search_mode` (`fts5-trigram`, `like`, or `none`
  when there is no database yet).
- Argument errors (wrong type, empty text, a limit outside 1-50, an unknown tool or an unknown
  argument, an empty string for an optional argument, text or a query containing NUL, a topic
  name, a note's `topic` label, a `parent` or a `trigger` with control characters, `memory_read`
  for a topic without `name` or `id`, a blank `expect_updated_at`) come back as JSON-RPC error
  `-32602`; an argument the chosen `kind` does not use is validated all the same. Runtime
  failures (no such note, a CAS conflict, a locked database, a `level` or `parent` that differs
  from an existing topic's) come back as a tool result with `isError: true`.
- No network access, no telemetry, no third-party service, no credentials.

## Layout

```text
context-memory/
├── README.md
├── README.zh-CN.md
├── LICENSE
├── plugin.json                  # portable Agent Plugins 1.0 manifest (validator, mcode 0.3.x)
├── mcp.json                     # portable MCP declaration
├── .claude-plugin/plugin.json   # mcode 0.4.0+ manifest: skills, mcpServers, inline hooks
├── server/                      # MCP server and storage layer (node:sqlite, no dependencies)
├── io.minimax.mcode/hooks/scripts/   # SessionStart and PreCompact hook scripts
├── skills/memory-dream/SKILL.md
└── tests/                       # node:test suites
```

## Development and verification

```bash
node --test "tests/*.test.mjs"
```

The 65 tests cover the storage layer, the MCP protocol boundary, both hook scripts and concurrent
writers. They use temporary data directories and never touch your real one. From a clone of this
repository, `npm run check` runs the validator and the same suites.

Verified locally on macOS 15 (arm64) with Node.js 22.24 and 26.7: all 65 tests pass on both. The
hook scripts were also exercised by real events in MiniMax Code Desktop on macOS through the
Desktop-local manifest `hooks/hooks.json`, which exists only in the local full version of this
Plugin and not in this package (the same scripts at another path): real compactions wrote
checkpoints extracted from the real transcript file, and the `SessionStart` injection was
consumed by the host. Not verified: Linux and Windows; running this package's
`.claude-plugin/plugin.json` layout, including its inline hooks, in a real mcode 0.4.0+ host.
The manifest and the hook script location follow `proposals/hooks-v0.4-spec.md` and
`examples/hello-mcode-hooks-v04/`; the Skill uses the per-Skill subdirectory layout, whose
directory name matches the frontmatter `name`.

## License

Apache-2.0. See [LICENSE](LICENSE).
