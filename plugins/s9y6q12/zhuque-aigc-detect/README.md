# Zhuque AIGC Detect

Detect whether a piece of text was written by AI, using the Zhuque model built into Tencent Cloud EdgeOne Makers.

## Try it

```text
用朱雀检测这段文字是不是 AI 生成的。
```

Expected result: the Agent calls the `detect_ai_text` tool and reports the human / AI / suspected-AI ratio together with the overall confidence values. When you ask where the risk is, it lists the suspicious segments with their confidence. The result is a model judgement, not proof.

Another prompt:

```text
帮我看看这份文档里哪些段落疑似 AI 生成。
```

## Requirements

- Node.js 18 or newer on `PATH`. The MCP server is a dependency-free Node script.
- A Tencent Cloud EdgeOne Makers API Key, exported as `MAKERS_MODELS_KEY` (or `ZHUQUE_API_KEY`) in the environment that starts MiniMax Code. Create the key in the EdgeOne console under Makers -> Models -> API Key. No key is bundled with this Plugin.
- A MiniMax Code account. Calls consume the Makers monthly free quota and any paid quota beyond it.

Supported platforms: any platform where MiniMax Code and Node.js run, including Windows, macOS and Linux.

## Data and network

- The Plugin sends only the text you ask it to check, to `https://ai-gateway.edgeone.link/v1/providers/zhuque-text/classify` over HTTPS, with your API key in the `Authorization` header.
- The response contains the ratio of human / AI / suspected-AI content, per-segment labels and confidences, and token usage.
- No telemetry, no other network destinations, and no local storage. The server reads the API key from the environment and never writes it to its output.

## Skills

- `zhuque-aigc-detection` runs the detection and explains the result in text.
- `zhuque-aigc-detection-visualizer` renders an already produced detection result as a widget: per-segment highlighting, or a ratio summary card.

## Compatibility note

Installing this package directly from GitHub gives you the Skills and the MCP server. The display name, icons, category and example queries are declared in `.minimax-plugin/plugin.json` and apply only when the package is installed as a MiniMax Code local Plugin.

## License

Apache-2.0
