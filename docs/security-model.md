# Security model

Hosted Plugins use three layers of evidence:

1. **Package validation** checks the owner/name layout, Manifest, Skill and MCP contracts, required
   documentation, unfinished placeholders, and symlinks without executing Plugin code.
2. **Pull request evidence** makes every source change reviewable before it reaches `main`.
3. **Human review** evaluates usefulness, dependencies, data flow, suspicious code, maintenance
   ownership, and reproducible test evidence.

These checks reduce ambiguity but are not a sandbox or full audit. `stdio` MCP servers execute local
programs with the user's permissions. Remote MCP servers send data to configured destinations.
Skills can instruct an agent to use tools and change files.

## Plugin Extensions

MiniMax Code Desktop runs the Extension module inside its host VM. The module interacts with
Desktop through the host APIs exposed to it. Review those capabilities and the data they can
access separately from any bundled Skill or MCP server.

Disclose the Extension's capabilities and outbound requests made through `ctx.http.fetch`.
List destinations, what data is sent, and why. State when the Extension makes no network requests.

Repository CI runs `npm run check`, which includes two steps. `npm run validate` checks static
package contracts without executing Plugin code. `npm test` uses `scripts/run-tests.mjs`
to execute eligible Node tests, including `.mjs` and `.cjs` tests and other eligible Node
tests in Extension packages, while isolating Desktop VM tests.

Manually verify Desktop behavior with `extension test` and `extension preview` to check
TSX/TS compilation and execution in the host's runtime sandbox. Include the results in the
pull request.

Never commit credentials, private endpoints, or personal data. Use runtime-supported secret and
environment mechanisms. Maintainers may quarantine or remove a Plugin while a security report is
investigated.
