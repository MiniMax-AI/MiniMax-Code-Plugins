#!/usr/bin/env python3
# qr_png.py — 用 qrcode 库把文本渲染成 PNG（自己写 PNG 文件，不需要 Pillow）
import struct
import sys
import zlib


def write_png(path, matrix, scale=8, border=3):
    n = len(matrix)
    size = (n + 2 * border) * scale
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        gy = y // scale - border
        for x in range(size):
            gx = x // scale - border
            dark = 0 <= gy < n and 0 <= gx < n and bool(matrix[gy][gx])
            raw.append(0 if dark else 255)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 0, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: qr_png.py <text> <out.png>", file=sys.stderr)
        return 2
    text, out = sys.argv[1], sys.argv[2]
    try:
        import qrcode
    except ImportError:
        print("缺少 qrcode 库：请运行 <venv>/Scripts/python.exe -m pip install qrcode", file=sys.stderr)
        return 3
    q = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=1, border=0)
    q.add_data(text)
    q.make(fit=True)
    write_png(out, q.get_matrix())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
