# Contributing

One folder is one Plugin. One pull request is one contribution.

## 1. Create your Plugin

Use Node.js >= 22.18.0. Fork this repository, install dependencies, and run:

```bash
npm install
npm run create -- <github-owner>/<plugin-name>
```

The command creates `plugins/<github-owner>/<plugin-name>` with a portable `plugin.json`, README,
Apache-2.0 license, and starter Skill.

## 2. Make it real

Replace every scaffold `TODO`. Your Plugin must:

- expose at least one Skill or MCP server in a portable package, or one Desktop Extension module;
- use the supported package shape in [`docs/plugin-compatibility.md`](docs/plugin-compatibility.md);
- include `README.md` and an open-source `LICENSE` that matches `plugin.json` for portable packages;
- explain the user problem, an example prompt, and the expected result;
- disclose required executables, accounts, paid services, platforms, network destinations, and data;
- contain no credentials, private endpoints, hidden telemetry, installers, native binaries, or symlinks.

Keep source and docs inside your Plugin directory. Do not edit another contributor's Plugin in the
same pull request.

### Choose a runtime layout

Hosted Skills and MCP packages require a root `plugin.json` in the portable Agent Plugins 1.0
format. For mcode 0.4.0+ CLI command hooks, add an optional companion `.claude-plugin/plugin.json`
with inline `hooks`. Keep the root manifest and the portable Skill or MCP entries for hosted
validation. See the [v0.4.0+ Hooks specification](proposals/hooks-v0.4-spec.md) and
[working example](examples/hello-mcode-hooks-v04/).

For a Desktop Extension, scaffold with `npm run create -- <github-owner>/<plugin-name> --extension`.
The scaffold places `hooks/hooks.json` beside the `.minimax-plugin/` directory at the package
root. The `.minimax-plugin/plugin.json` manifest points to the hook file, which declares
`"modules": ["./register.tsx"]`. For other hook paths, follow the
[Extension package contract](docs/plugin-compatibility.md#desktop-plugin-extension-package).
Omit the root `plugin.json` so Desktop reads the Extension manifest.

## 3. Check it

```bash
npm run check
```

The validator checks the hosted directory, Manifest, Skills, MCP transports, required docs,
placeholders, and path safety. CI runs the same command. The Ubuntu job also
installs Python 3.13, Pillow 12.3.0 and Noto CJK fonts for the Python smoke tests.
When Python is available locally, install Pillow before running the repository
suite; Linux rendering checks also need a CJK font (for example,
`fonts-noto-cjk`).

For Plugin Extensions, run the MiniMax Code Desktop `extension` actions `test` and `preview`
with your package folder.
Include the test result and what you verified in the preview in your pull request.

## 4. Open the pull request

Include:

- the problem your Plugin solves;
- a copyable example prompt;
- the expected result;
- dependencies and supported platforms;
- network and data behavior;
- automated and manual test evidence.

Review covers usefulness, reproducibility, clear ownership, data flow, dependency risk, and obvious
supply-chain issues. Acceptance means “available as community software”; it is not a MiniMax
endorsement or a complete security audit.

## Update or remove a Plugin

The owner directory identifies the maintainer. Submit changes under the same path and explain user
impact. A Plugin may be quarantined or removed if it becomes malicious, abandoned, misleading, or
unsafe.

## Improve the platform

Validator, documentation, example, and workflow changes are welcome. Open an issue before a
contract-breaking change, add focused tests, and describe migration impact.

Repository contributions are licensed under Apache-2.0. Each hosted Plugin carries its own license.
