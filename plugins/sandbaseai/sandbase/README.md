# SandBase for MiniMax Code

Connect your SandBase account to discover AI models and data APIs, inspect their inputs and prices, and run a selected tool from MiniMax Code.

## Requirements and setup

Use MiniMax Code with Agent Plugin support on macOS, Linux or Windows, Node.js 22+, and a SandBase account. Install the tested open-source MCP transport once with `npm install --global mcp-remote@0.17.2`. The `mcp-remote` executable must be on the PATH available to MiniMax Code.

Create a dedicated key in the [SandBase console](https://www.sandbase.ai/console/keys). Supply it to the MiniMax Code process and its MCP subprocess through your secret manager as `SANDBASE_API_KEY`. Launch the client from that environment. GUI launchers can have a different environment from your terminal.

Install the SandBase plugin in MiniMax Code and open a new agent session. If authentication fails, check that the key is active and the MCP subprocess inherits the variable. If the process cannot start, check that `mcp-remote` is on the client's PATH.

## Try it

> Find data APIs for TikTok ad research and show the input requirements and current price for one result. Only use discover and inspect.

Expect matching catalog entries, the selected tool's input schema, and its published price. Discovery and inspection are free. When asking the agent to run a tool, review the price and requested inputs first. A paid run uses your SandBase account balance.

## Network and data

The plugin starts the local transport to connect to `https://api.sandbase.ai/v1/mcp` over HTTPS. The transport reads the key from the process environment and adds it as a bearer header. SandBase receives the tool names, user-supplied inputs and account authorization needed for each request. Requested executions may send their inputs to the underlying provider. Installing the transport downloads software from the npm registry. See [privacy](https://www.sandbase.ai/privacy) and [pricing](https://www.sandbase.ai/pricing).
