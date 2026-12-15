---
name: paddleocr-vl-ocr
description: Use the paddleocr_vl_ocr MCP tool to recognize text in scanned pages, photos, screenshots, and image-only documents with the PaddleOCR-VL-1.8 cloud service. Use it for OCR, photographed tables, receipts, invoices, and charts; not for plain text or PDFs that already have a text layer.
---

# PaddleOCR-VL-1.8 Cloud OCR

## When to use

Use `paddleocr_vl_ocr` for scanned pages, photographed paper, screenshots, receipts, invoices, handwritten notes, whiteboards, and image-based charts or tables.

Do not use it for plain text, content already pasted into the conversation, or a normal PDF with an extractable text layer.

## Workflow

1. Pass an absolute local file path or an HTTP(S) image URL as `input`.
2. For short results, omit `output_dir` and read the returned Markdown directly.
3. For long documents, pass `output_dir`; read the per-page Markdown files needed for the answer.
4. Enable `useDocOrientationClassify` for sideways or upside-down pages, `useDocUnwarping` for curved pages, and `useChartRecognition` for charts.
5. Preserve exact names, numbers, amounts, and table structure in the answer.

## Credentials and errors

The plugin reads a user-supplied token at call time from `PADDLEOCR_VL_TOKEN`, `PADDLEOCR_VL_TOKEN_FILE`, or `~/.config/paddleocr-vl/token`. No token is bundled. If it is missing or rejected, direct the user to the setup instructions in README.md; never ask them to paste it into the conversation.

Report a service error verbatim instead of retrying indefinitely.
