# Community Plugins

This directory is the source of truth for community Agent Plugins published through this repository.

```text
plugins/
└── <github-owner>/
    └── <plugin-name>/
        ├── plugin.json
        ├── README.md
        ├── LICENSE
        ├── mcp.json          # optional
        └── skills/           # optional
```

Create a contribution from the repository root:

```bash
npm run create -- <github-owner>/<plugin-name>
```

For a Desktop Extension, run `npm run create -- <github-owner>/<plugin-name> --extension`.
The scaffold puts `hooks/` beside `.minimax-plugin/` at the package root.

```text
<plugin-name>/
├── .minimax-plugin/plugin.json
├── hooks/hooks.json
├── hooks/register.tsx
├── icon.png
├── README.md
└── LICENSE
```

The scaffold hook file `hooks/hooks.json` declares `"modules": ["./register.tsx"]`.
For other hook paths, see the [Extension package contract](../docs/plugin-compatibility.md#desktop-plugin-extension-package).
Omit the root `plugin.json` so Desktop
reads the Extension manifest. In MiniMax Code Desktop, use the `extension` actions `test` and
`preview` against the package folder before submitting.

Replace every `TODO`, run `npm run check`, and open one pull request for one Plugin. See
[`CONTRIBUTING.md`](../CONTRIBUTING.md) for review and security requirements.
