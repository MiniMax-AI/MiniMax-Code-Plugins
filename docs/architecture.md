# Hosted Plugin architecture

MiniMax Code Plugins keeps contribution and review in one repository.

```text
plugins/<owner>/<plugin>
  portable manifest + Skills and/or MCP, or Desktop manifest + Extension module
  README + LICENSE on both tracks
          |
          v
local validation -> pull request CI -> human review
          |
          v
main branch -> catalog consumers / MiniMax Code discovery
```

The hosted directory is the publication unit. Reviewers inspect the exact files that enter `main`;
contributors do not create a second repository or maintain a separate catalog record.

Static validation reads package metadata and text contracts without executing Plugin code. Human
review covers usefulness, dependencies, data flow, and reproducibility. MCP runtime behavior and
external service quality still require explicit test evidence.

`scripts/lib/validation.mjs` dispatches between the portable root `plugin.json` and the
Desktop `.minimax-plugin/plugin.json`. `scripts/lib/minimax-extension.mjs` checks the Desktop
manifest and module entry. Both tracks share hosted directory and path checks.

Repository checks require Node.js >= 22.18.0. CI runs `npm run check`, which combines
static package validation (`npm run validate`) and Node test execution (`npm test`).
In default discovery, `scripts/run-tests.mjs`
isolates Desktop VM files matching `*.test.{tsx,ts,jsx,js}` inside Extension packages and
excludes other files under their `hooks/` directories unless they end in `.mjs` or `.cjs`.
It runs eligible `.mjs` and `.cjs` tests and other discovered Node tests. Explicit positional
file paths go directly to `node --test`. Run Desktop VM tests in the Desktop host.

The first version intentionally optimizes for a low-friction community path. External source
registries, release mirroring, and Marketplace publishing interfaces can be proposed later without
changing the portable Agent Plugin package itself.
