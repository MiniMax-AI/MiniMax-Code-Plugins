# Cyber Wallfacer Plugin for MiniMax Code

Blue-team-first, white-box AI security agent for reverse attack-chain deduction, multi-layer verification, and proof-of-closure over a zero-dependency stdio MCP server.

## Prerequisites

- Python 3.10+
- Install the CLI/MCP server (zero third-party runtime dependencies):

```bash
pip install cyber-wallfacer
```

Optional scanners (`semgrep`, `trivy`, Docker, cloud/WAF/EDR snapshots) are not required. Missing planes degrade gracefully via `disabled_layers`.

## Included Capabilities

- **MCP Server (`mcp.json`)**: Launches `wallfacer mcp --allow-root .` over `stdio`, exposing 10 orthogonal tools:
  - `wallfacer_workspace`, `wallfacer_orient`, `wallfacer_graph_query`, `wallfacer_verify_anchor`, `wallfacer_graph_write`
  - `wallfacer_run_pipeline`, `wallfacer_plan_choke_points`, `wallfacer_sandbox_http`, `wallfacer_sandbox_probe`, `wallfacer_closure`
- **Skills (`skills/`)**:
  - `wallfacer`: White-box onboarding, Kill Chain reverse deduction, isolated verification, and proof-of-closure playbook.
  - `wallfacer-collect`: Read-only artifact export and open-standard ingestion playbook (`SARIF`, `CycloneDX`, `OCSF`, IaC/gateway IR).

## Example Prompt & Expected Result

Prompt:

```text
Use the wallfacer MCP server (or run `wallfacer onboard .`) to perform a read-only security audit of this repo. Degrade gracefully via `disabled_layers` if optional scanners or snapshots are absent. Verify every claim with LayeredAnchor before writing, and report noise reduction plus the Top 1 Choke Point.
```

Expected result:

- A read-only workspace summary with discovered layers and explicit `disabled_layers` for absent planes.
- Ranked attack-chain / corridor candidates with `LayeredAnchor` evidence, noise-reduction ratio, and the Top 1 Choke Point mitigation recommendation.

## Safety, Permissions & Secret Hygiene

- **Read-only collectors**: Never attacks production targets. Active probes run only inside isolated sandboxes (`local_rule`, `twin`, or explicitly authorized lab/staging targets).
- **Root confinement**: The stdio MCP server confines workspace and file reads to `--allow-root .`.
- **No embedded credentials**: No API keys, tokens, or secrets are bundled in this plugin. Use environment variable names (`UPPER_SNAKE_CASE`) when configuring optional live targets or BYOK LLM providers.
- **No outbound network calls by default**: Local onboarding, static alignment, and `local_rule` deduction run completely offline.

## Links

- Repository: https://github.com/kentzjh-cmd/cyber-wallfacer
- License: MIT
