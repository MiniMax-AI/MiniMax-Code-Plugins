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

For Extensions, repository CI checks only static package contracts. Use Desktop's
`extension test` and `extension preview` to verify behavior in the host, and include the
results in the pull request.

Never commit credentials, private endpoints, or personal data. Use runtime-supported secret and
environment mechanisms. Maintainers may quarantine or remove a Plugin while a security report is
investigated.
