#!/usr/bin/env -S uv run --quiet --script
# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["mcp>=1.9,<2"]
# ///
"""stdio MCP server exposing PaddleOCR-VL-1.8 cloud OCR (Baidu AIStudio app).

The bearer token is NEVER stored in this package. It is read at call time from
the first source that exists:

  1. the PADDLEOCR_VL_TOKEN environment variable (highest precedence);
  2. the token file at $PADDLEOCR_VL_TOKEN_FILE, if set;
  3. the default token file ~/.config/paddleocr-vl/token (mode 600).
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any

from mcp.server.fastmcp import FastMCP

MODEL = "PaddleOCR-VL-1.8"
JOBS_ENDPOINT = "https://paddleocr.aistudio-app.com/api/v2/ocr/jobs"
DEFAULT_TOKEN_FILE = Path.home() / ".config" / "paddleocr-vl" / "token"
TOKEN_ENV_VARS = ("PADDLEOCR_VL_TOKEN",)
TOKEN_FILE_ENV_VAR = "PADDLEOCR_VL_TOKEN_FILE"

POLL_INTERVAL_SECONDS = 3.0
POLL_TIMEOUT_SECONDS = 600.0
HTTP_TIMEOUT_SECONDS = 120.0

TOOL_DESCRIPTION = """Recognize text in scans, photos, screenshots and image-based documents using the PaddleOCR-VL-1.8 cloud OCR service (Baidu AIStudio app).

Use this tool when the source is an image or a scanned/image-only document: scanned pages, photographed paper, screenshots of text, invoice or receipt photos, charts and tables captured as pictures. It returns layout-aware Markdown, so tables keep their structure and Chinese/English text is transcribed as-is.

Do NOT use this tool for a normal PDF that already has a text layer: extract that text directly with a PDF reader instead, which is faster and lossless. Also not needed for plain text files.

Input is either a local file path or an http(s) image URL.

Output behaviour:
- Without output_dir: the per-page Markdown is concatenated and returned directly as the text content.
- With output_dir: each page is written as its own Markdown file and the images are downloaded next to them; the call returns only a short summary (output directory, page count, elapsed time, file list) so the body text does not flood the conversation.
"""

mcp = FastMCP("paddleocr-vl-ocr")


class PaddleOcrError(RuntimeError):
    """Any failure that should be reported back to the caller verbatim."""


def _read_token() -> str:
    """Resolve the bearer token from the environment or the out-of-package token file."""
    for name in TOKEN_ENV_VARS:
        value = os.environ.get(name, "").strip()
        if value:
            return value

    token_file = os.environ.get(TOKEN_FILE_ENV_VAR, "").strip()
    path = Path(token_file).expanduser() if token_file else DEFAULT_TOKEN_FILE
    try:
        raw = path.read_text(encoding="utf-8")
    except FileNotFoundError as exc:
        raise PaddleOcrError(
            f"PaddleOCR-VL token not found. Expected it at {path} (mode 600) or in the "
            f"{TOKEN_ENV_VARS[0]} environment variable. Create it with: "
            f"mkdir -p {path.parent} && printf '%s' '<TOKEN>' > {path} && chmod 600 {path}"
        ) from exc
    except OSError as exc:
        raise PaddleOcrError(f"Cannot read the PaddleOCR-VL token file {path}: {exc}") from exc

    token = raw.strip()
    if not token:
        raise PaddleOcrError(f"The PaddleOCR-VL token file {path} is empty.")
    return token


def _request(
    url: str,
    *,
    token: str | None,
    data: bytes | None = None,
    content_type: str | None = None,
    method: str = "POST",
) -> str:
    # The result URL is a pre-signed BOS link: sending our own Authorization
    # header there breaks the signature, so only the API host gets the bearer.
    headers = {"Authorization": f"bearer {token}"} if token else {}
    if content_type:
        headers["Content-Type"] = content_type
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
            return response.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:2000]
        raise PaddleOcrError(f"PaddleOCR-VL HTTP {exc.code} on {method} {url}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise PaddleOcrError(f"Network error while calling {method} {url}: {exc.reason}") from exc
    except TimeoutError as exc:
        raise PaddleOcrError(f"Network timeout after {HTTP_TIMEOUT_SECONDS}s on {method} {url}.") from exc
    except OSError as exc:
        raise PaddleOcrError(f"Network error while calling {method} {url}: {exc}") from exc


def _multipart_body(fields: dict[str, str], filename: str, content: bytes) -> tuple[bytes, str]:
    boundary = "----paddleocr" + uuid.uuid4().hex
    parts: list[bytes] = []
    for key, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
        )
    parts.append(
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n"
        ).encode()
    )
    parts.append(content)
    parts.append(f"\r\n--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _submit(
    *,
    token: str,
    optional_payload: dict[str, Any],
    local_path: Path | None,
    file_url: str | None,
) -> str:
    fields = {"model": MODEL, "optionalPayload": json.dumps(optional_payload, ensure_ascii=False)}

    if local_path is not None:
        try:
            content = local_path.read_bytes()
        except OSError as exc:
            raise PaddleOcrError(f"Cannot read the input file {local_path}: {exc}") from exc
        body, content_type = _multipart_body(fields, local_path.name, content)
        raw = _request(JOBS_ENDPOINT, token=token, data=body, content_type=content_type)
    else:
        payload = {"fileUrl": file_url, "model": MODEL, "optionalPayload": optional_payload}
        raw = _request(
            JOBS_ENDPOINT,
            token=token,
            data=json.dumps(payload).encode("utf-8"),
            content_type="application/json",
        )

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise PaddleOcrError(f"The PaddleOCR-VL submit response was not JSON: {raw[:500]}") from exc

    if parsed.get("code") not in (0, None):
        raise PaddleOcrError(
            f"PaddleOCR-VL submit failed (code={parsed.get('code')}): {parsed.get('msg') or raw[:500]}"
        )

    data = parsed.get("data") or {}
    job_id = data.get("jobId")
    if not job_id:
        raise PaddleOcrError(f"PaddleOCR-VL submit returned no jobId: {raw[:500]}")
    return str(job_id)


def _poll(token: str, job_id: str) -> dict[str, Any]:
    url = f"{JOBS_ENDPOINT}/{job_id}"
    deadline = time.monotonic() + POLL_TIMEOUT_SECONDS
    last_state = None
    while True:
        raw = _request(url, token=token, method="GET")
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise PaddleOcrError(f"The PaddleOCR-VL poll response was not JSON: {raw[:500]}") from exc

        data = parsed.get("data") or {}
        state = data.get("state")
        last_state = state

        if state == "done":
            return data
        if state == "failed":
            message = data.get("errorMsg") or parsed.get("msg") or "no errorMsg returned"
            raise PaddleOcrError(f"PaddleOCR-VL job {job_id} failed: {message}")

        if time.monotonic() >= deadline:
            raise PaddleOcrError(
                f"PaddleOCR-VL job {job_id} timed out after {int(POLL_TIMEOUT_SECONDS)}s "
                f"(last state: {last_state})."
            )
        time.sleep(POLL_INTERVAL_SECONDS)


def _fetch_pages(token: str, data: dict[str, Any]) -> list[dict[str, Any]]:
    result_url = data.get("resultUrl") or {}
    json_url = result_url.get("jsonUrl")
    if not json_url:
        raise PaddleOcrError(f"PaddleOCR-VL returned no resultUrl.jsonUrl: {json_url!r} in {data}")

    raw = _request(json_url, token=None, method="GET")
    pages: list[dict[str, Any]] = []
    for line in raw.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            parsed = json.loads(line)
        except json.JSONDecodeError:
            continue
        for item in (parsed.get("result") or {}).get("layoutParsingResults") or []:
            markdown = item.get("markdown") or {}
            pages.append(
                {
                    "markdown": markdown.get("text") or "",
                    "images": markdown.get("images") or {},
                    "output_images": item.get("outputImages") or {},
                }
            )
    if not pages:
        raise PaddleOcrError("PaddleOCR-VL returned a result with no layoutParsingResults pages.")
    return pages


def _safe_name(value: str, fallback: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("._-")
    return cleaned[:80] or fallback


def _download(url: str, target: Path) -> bool:
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "paddleocr-vl-mcp/1.0"})
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
            target.write_bytes(response.read())
        return True
    except (urllib.error.URLError, urllib.error.HTTPError, OSError):
        return False


def _collect_images(page: dict[str, Any]) -> list[tuple[str, str]]:
    """Return (name, url) pairs for the page's images and layout output images."""
    pairs: list[tuple[str, str]] = []
    images = page.get("images") or {}
    if isinstance(images, dict):
        items: list[tuple[str, Any]] = list(images.items())
    elif isinstance(images, list):
        items = [(str(index), value) for index, value in enumerate(images)]
    else:
        items = []
    for name, value in items:
        if isinstance(value, str) and value:
            pairs.append((str(name), value))
        elif isinstance(value, dict):
            for inner_name, inner_value in value.items():
                if isinstance(inner_value, str) and inner_value:
                    pairs.append((f"{name}_{inner_name}", inner_value))
                elif isinstance(inner_value, list):
                    for index, inner in enumerate(inner_value):
                        if isinstance(inner, str) and inner:
                            pairs.append((f"{name}_{inner_name}_{index}", inner))

    for name, value in (page.get("output_images") or {}).items():
        if isinstance(value, str) and value:
            pairs.append((f"output_{name}", value))
    return pairs


@mcp.tool(
    name="paddleocr_vl_ocr",
    description=TOOL_DESCRIPTION,
)
def paddleocr_vl_ocr(
    input: str,
    output_dir: str | None = None,
    return_images: bool = False,
    useDocOrientationClassify: bool = False,
    useDocUnwarping: bool = False,
    useChartRecognition: bool = False,
) -> str:
    """Recognize text with the PaddleOCR-VL-1.8 cloud OCR service.

    Args:
        input: Local file path or an http(s) URL of the image / document to read.
        output_dir: Optional directory. When given, per-page Markdown and images are
            written there and only a short summary is returned. When omitted, the
            concatenated Markdown of all pages is returned directly.
        return_images: When true, image URLs are listed after the text (and images
            are still downloaded when output_dir is given).
        useDocOrientationClassify: Enable document orientation classification.
        useDocUnwarping: Enable document unwarping.
        useChartRecognition: Enable chart recognition.
    """
    started = time.monotonic()
    source = (input or "").strip()
    if not source:
        raise PaddleOcrError("input is required: pass a local file path or an http(s) URL.")

    is_url = source.lower().startswith(("http://", "https://"))
    local_path: Path | None = None
    file_url: str | None = None
    if is_url:
        file_url = source
    else:
        local_path = Path(source).expanduser()
        if not local_path.exists():
            raise PaddleOcrError(f"The input file does not exist: {local_path}")
        if local_path.is_dir():
            raise PaddleOcrError(f"input must be a file, not a directory: {local_path}")

    optional_payload = {
        "useDocOrientationClassify": bool(useDocOrientationClassify),
        "useDocUnwarping": bool(useDocUnwarping),
        "useChartRecognition": bool(useChartRecognition),
    }

    token = _read_token()
    job_id = _submit(token=token, optional_payload=optional_payload, local_path=local_path, file_url=file_url)
    data = _poll(token, job_id)
    pages = _fetch_pages(token, data)

    if output_dir:
        directory = Path(output_dir).expanduser()
        try:
            directory.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise PaddleOcrError(f"Cannot create the output directory {directory}: {exc}") from exc

        files: list[str] = []
        failures: list[str] = []
        for index, page in enumerate(pages, start=1):
            markdown_path = directory / f"page_{index:03d}.md"
            markdown_path.write_text(page["markdown"], encoding="utf-8")
            files.append(markdown_path.name)

            image_dir = directory / "images"
            for name, url in _collect_images(page):
                target = image_dir / f"page{index:03d}_{_safe_name(name, 'image')}"
                if not target.suffix:
                    target = target.with_suffix(".jpg")
                try:
                    image_dir.mkdir(parents=True, exist_ok=True)
                except OSError as exc:
                    failures.append(f"page {index} / {name}: cannot create {image_dir}: {exc}")
                    continue
                if _download(url, target):
                    files.append(str(target.relative_to(directory)))
                else:
                    failures.append(f"page {index} / {name}: download failed for {url[:120]}")

        elapsed = time.monotonic() - started
        file_list = "\n".join(f"- {name}" for name in files)
        summary = (
            f"PaddleOCR-VL-1.8 OCR finished.\n"
            f"- Output directory: {directory}\n"
            f"- Pages: {len(pages)}\n"
            f"- Elapsed: {elapsed:.1f}s\n"
            f"- Files ({len(files)}):\n{file_list}\n"
        )
        if failures:
            summary += (
                f"- Image download failures ({len(failures)}):\n"
                + "\n".join(f"  - {item}" for item in failures)
                + "\n"
            )
        return summary

    chunks: list[str] = []
    for index, page in enumerate(pages, start=1):
        chunks.append(f"## Page {index}\n\n{page['markdown']}")
    text = "\n\n".join(chunks)

    if return_images:
        image_lines: list[str] = []
        for index, page in enumerate(pages, start=1):
            for name, url in _collect_images(page):
                image_lines.append(f"- Page {index} / {name}: {url}")
        if image_lines:
            text += "\n\n## Images\n\n" + "\n".join(image_lines)
    return text


if __name__ == "__main__":
    try:
        mcp.run()
    except Exception as error:  # noqa: BLE001 - surface a readable message on stderr
        print(f"paddleocr-vl-mcp fatal error: {error}", file=sys.stderr)
        raise
