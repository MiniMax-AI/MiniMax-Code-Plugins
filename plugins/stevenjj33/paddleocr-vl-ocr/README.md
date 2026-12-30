# PaddleOCR-VL-1.8 Cloud OCR

Recognize scanned pages, photos, screenshots, receipts, invoices, and image-only documents through Baidu AIStudio's PaddleOCR-VL-1.8 cloud API. The plugin returns layout-aware Markdown, including HTML tables, and can save each page and its layout images to a directory.

This is the cloud API version. It is distinct from the marketplace `paddle-ocr` plugin, which runs PaddleOCR locally on the CPU.

## Try it

```text
Recognize the text in this scanned page and preserve any tables.
```

Expected result: a Markdown transcription with headings, paragraphs, and table structure preserved. For a multi-page scan, ask the Agent to save the output to a directory.

## Requirements

- MiniMax Code with Plugin and MCP support.
- `uv` on PATH. The server declares Python `>=3.10,<3.13` and `mcp>=1.9,<2` as inline dependencies.
- A Baidu AIStudio account and Access Token for PaddleOCR-VL-1.8. Register or sign in at <https://aistudio.baidu.com/paddleocr>, open your PaddleOCR application, and generate an Access Token there.
- Network access to Baidu AIStudio and the result-storage URLs returned by the OCR service.

Windows, macOS, and Linux are supported when `uv` and a compatible Python version are available.

## Configure your token

The package contains no credential. Store your own Access Token outside the plugin directory.

```bash
mkdir -p ~/.config/paddleocr-vl
printf '%s' '<YOUR_AISTUDIO_TOKEN>' > ~/.config/paddleocr-vl/token
chmod 600 ~/.config/paddleocr-vl/token
```

Replace the placeholder without including quotes or a `Bearer` prefix. Alternatively, set `PADDLEOCR_VL_TOKEN` in the environment or set `PADDLEOCR_VL_TOKEN_FILE` to a token file outside the package. The environment variable takes precedence over the file.

Never commit the token or paste it into a conversation. The MCP configuration deliberately ships with an empty `env` object.

## Tools

`paddleocr_vl_ocr` accepts:

| Parameter | Purpose |
| --- | --- |
| `input` | Required absolute local path or HTTP(S) image URL. |
| `output_dir` | Optional directory for per-page Markdown and layout images. |
| `return_images` | Append image URLs to the returned text. |
| `useDocOrientationClassify` | Correct rotated or upside-down pages. |
| `useDocUnwarping` | Process curved or wrinkled pages. |
| `useChartRecognition` | Recognize charts and figures. |

## Data and network

- Selected local files are uploaded to `https://paddleocr.aistudio-app.com/api/v2/ocr/jobs` for OCR.
- The Access Token is sent only to that API host. Result URLs are downloaded without the token because they are pre-signed.
- Do not upload confidential documents unless your organization permits sending them to Baidu's cloud service.
- The plugin contains no telemetry, installer, native binary, or bundled model.

## Compatibility

The repository's root `plugin.json` and `mcp.json` provide portable Skills and MCP support. Direct GitHub installs receive those capabilities. The companion `.minimax-plugin/plugin.json`, `servers.mcp.json`, icons, category, and example queries are MiniMax Desktop declarations used by the community Marketplace sync.

## License

Apache-2.0. See [LICENSE](LICENSE).
