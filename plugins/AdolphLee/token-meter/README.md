# Token Meter Plugin

Shows what a MiniMax Code conversation actually costs, in the place where you are already working: one line above the composer for the current round, and a panel that breaks the session down by model and by round.

## The problem

MiniMax Code reports token usage per model request, but not in a form you can read at a glance: there is no per-round total, no session total, and no way to see which rounds were expensive. The figure under the composer is one total; it does not split by round or by model.

## What you get

- A permanent line above the composer: the current round's input, output and cache reads, plus what the whole session comes to at the public API rates (the same figure as the panel's totals row; hover it to see what it covers — how many child sessions, how many tokens in total).
- A panel with three pages:
  - **本会话 (This session)**: session totals, per-model rows, and every round of the main session with your own prompt text (hover for the full text), the tools each round used, and its token cost.
  - **原理 (How it works)**: where every number comes from, and the host limits this Plugin works around.
  - **收藏 (Favourites)**: sessions you starred, with their usage and a note per session.
- A **备忘录 (Memo)** block on top of the totals: write Markdown, it is rendered as Markdown, and it survives restarts.
- An **estimated cost** on the totals row: the session's input, output and cache reads priced at MiniMax's public API rates, with off-peak tokens at half price (MiniMax: 23:00–09:00 daily; DeepSeek-Flash: outside working hours). It is an equivalent cost for comparing sessions and models, not a bill — MiniMax Code runs on a subscription. Hover it to see the per-model breakdown. The totals row and every favourites entry also carry an off-peak / busy tag, set by which side holds more than half of the session's tokens.
- A **同步 (Sync)** button that lines the Plugin folder up with a git remote you configure yourself.

The extension never calls a model, so opening it costs no tokens.

## Requirements

- MiniMax Code Desktop with the local runtime (`~/.minimax/v2/`).
- `node` on `PATH`: the Plugin bundles two local MCP servers, started by the host.
- `sqlite3` on `PATH`: the ledger reader shells out to `sqlite3 -readonly`.
- Read access to `~/.minimax/v2/sqlite/runtime-state.sqlite`.
- `git` on `PATH` only if you use the Sync button.

No account, no API key, no paid service.

## Example

```text
How many tokens has this conversation used so far? Break it down by round.
```

```text
Which rounds of this session were the most expensive, and what did I ask in each one?
```

## Expected result

The model calls the Plugin's `usage` `report` tool and answers with the session total, the per-model split and the per-round list, each round carrying your prompt text and its token cost. The panel shows the same numbers: the totals row, one row per model, and one row per round of the main session.

## Supported platforms

- macOS, Linux and Windows, wherever MiniMax Code Desktop runs and `node` and `sqlite3` are available on `PATH`.

## Network access

The Plugin makes no network requests of its own, and it has no telemetry.

The only outbound connection is the optional Sync button: it runs `git` against a remote **you** set up (`git remote add origin <your remote>` inside the Plugin folder). No remote URL ships with the Plugin. The sync is bounded to 7.5 seconds; when the network is slow it stops and says so instead of hanging, and the local commit is kept either way.

## Data use

- Reads one file: `~/.minimax/v2/sqlite/runtime-state.sqlite`, opened with `sqlite3 -readonly`. It is never written to, and nothing is uploaded anywhere.
- The memo and the favourites list live in the MiniMax Code local store on your own machine.
- The Plugin stores no credentials and no private endpoints. The Sync button uses whatever git credential helper your machine already has.

## License

Apache-2.0. See [LICENSE](LICENSE).
