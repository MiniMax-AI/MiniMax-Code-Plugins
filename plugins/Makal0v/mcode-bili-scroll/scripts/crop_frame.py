#!/usr/bin/env python3
# crop_frame.py — 从 B 站故事板拼图里裁出一格（需要 Pillow）
import sys
from PIL import Image

def main() -> int:
    if len(sys.argv) < 6:
        print("usage: crop_frame.py <sheet> <tile_index> <tile_w> <tile_h> <out.jpg>", file=sys.stderr)
        return 2
    sheet, idx, tw, th, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
    img = Image.open(sheet)
    cols = max(1, img.width // tw)
    rows = max(1, img.height // th)
    if idx >= cols * rows:
        print(f"tile {idx} out of range ({cols}x{rows})", file=sys.stderr)
        return 3
    col, row = idx % cols, idx // cols
    tile = img.crop((col * tw, row * th, (col + 1) * tw, (row + 1) * th)).convert("RGB")
    tile.save(out, format="JPEG", quality=85)
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
