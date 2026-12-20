# Status Bar Counter

Press **Add one** in the status band above the prompt to count presses in the
current session. Select **Open counter panel** to see the same count in the
conversation side panel, where **Reset count** sets it back to zero.

## Try it in MiniMax Code Desktop

Use the Desktop `extension preview` action with this folder, then try the
buttons in a conversation. Use `extension test` with the same folder to run
`hooks/register.test.tsx` inside the Desktop Extension host.

The Desktop host loads `.minimax-plugin/plugin.json`, which points to the
module list in `hooks/hooks.json`. Keep the package root free of `plugin.json`
so Desktop can load the Extension manifest.

## Data and network

The counter uses session state. It makes no network requests and needs no
credentials, MCP servers, or external services.
