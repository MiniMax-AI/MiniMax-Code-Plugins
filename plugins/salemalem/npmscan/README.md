# NPMScan

> Before you install, upgrade, or merge an npm dependency, you don't actually know whether it's
> malicious, vulnerable, typosquatted, or quietly taken over by a new maintainer. NPMScan answers
> that from inside the conversation, so the agent can check a package the moment it comes up instead
> of pointing you at a separate scanner.

NPMScan adds five Skills and a read-only MCP server that query npm package data and vulnerability
sources (OSV.dev, GitHub Security Advisories, NIST NVD, with CISA KEV and FIRST EPSS enrichment).
The agent can vet a single package, audit a whole `package.json` / lockfile / SBOM / GitHub repo
including transitive dependencies, compare candidates before you add one, turn a dependency-bump PR
into a PASS/WARN/FAIL merge gate, and produce remediation playbooks or a CycloneDX/SPDX SBOM.

## Try it

```text
Is the npm package left-pad safe to install?
```

```text
Audit this package.json for vulnerable or malicious dependencies, including transitive ones.
```

```text
Should this PR be blocked? It bumps axios from 1.6.0 to 1.7.2 — give me a CI pass/warn/fail verdict.
```

Expected result: the agent calls the npmscan tools and reports, per package, whether it is
vulnerable or malicious, the highest severity, the fixed version, any typosquat or maintainer-takeover
signals, and — for an audit or a PR gate — a prioritized list of what to fix and a single
mergeable verdict.

## Requirements

- No local executable, account, or paid service. The MCP server is hosted and free.

## Data and network

- The MCP server is remote: `https://npmscan.com/api/mcp` (Streamable HTTP).
- Package names, versions, and dependency manifests you ask about are sent to that endpoint so it
  can look them up. No source code is uploaded.
- Read-only: the tools return findings and never modify your project, install packages, or run
  scripts.
- No credentials, API keys, or OAuth required.
