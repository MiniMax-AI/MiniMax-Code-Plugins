#!/usr/bin/env python3
"""Build the CC0 pose mannequins, NPC action cards and style starters into a project folder, then verify them.

The mannequin PNGs are not stored in pawstack: the upstream generators rebuild them, the
14 NPC action skeletons and cards unpack from npc_actions_data.py, and the style starters
unpack byte for byte from starters_data.py. `verify` compares every mannequin image's pixels
with the hashes pinned from Pixel Barista nb3-pixel-character-craft at 519beae and every
starter file's sha256, so a build is known to equal the upstream CC0 set.

  python3 scripts/mannequins.py build --out <dir> [--set humanoid side2 quad actions starters]
  python3 scripts/mannequins.py verify --dir <dir> [--set ...]
  python3 scripts/mannequins.py encode-actions --src <upstream mannequins/actions> --out <file.py>
  python3 scripts/mannequins.py encode-starters --src <upstream starters> --out <file.py>

`build` writes <dir>/mannequins/... (same layout and catalog paths as upstream) and then
verifies. humanoid, side2 and quad need numpy and Pillow (uv run --with numpy --with pillow);
actions and starters alone are stdlib. Exit 0 = built and identical, 1 = a pixel or catalog mismatch,
2 = bad arguments, missing dependencies or an output inside the skill folder.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import struct
import sys
import zlib
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SKILL_DIR = HERE.parent
SETS = ("humanoid", "side2", "quad", "actions", "starters")
SET_PREFIX = {
    "humanoid": ("mannequins/chibi_32/", "mannequins/cozy_48/", "mannequins/studio_64/", "mannequins/heroic_128/"),
    "side2": ("mannequins/side_chibi_64/",),
    "quad": ("mannequins/quad_pet_64/",),
    "actions": ("mannequins/actions/",),
    "starters": (),
}
CATALOG = "mannequins/MANNEQUIN_CATALOG.json"


def png_bytes(width: int, height: int, channels: int, raw: bytes) -> bytes:
    stride = width * channels
    rows = b"".join(b"\x00" + raw[y * stride:(y + 1) * stride] for y in range(height))
    ctype = {3: 2, 4: 6}[channels]

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, ctype, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def unpack_actions(root: Path) -> int:
    sys.path.insert(0, str(HERE))
    import npc_actions_data as data

    count = 0
    for rel, (w, h, channels, block, palette, b64) in sorted(data.IMAGES.items()):
        idx = zlib.decompress(base64.b64decode(b64))
        lw, lh = w // block, h // block
        if len(idx) != lw * lh:
            raise ValueError(f"{rel}: packed size {len(idx)} != {lw}x{lh}")
        pal = [bytes(c[:channels]) for c in palette]
        out = bytearray()
        for ly in range(lh):
            row = b"".join(pal[i] * block for i in idx[ly * lw:(ly + 1) * lw])
            out += row * block
        dest = root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(png_bytes(w, h, channels, bytes(out)))
        count += 1
    dest = root / "mannequins/actions/ACTIONS_CATALOG.json"
    dest.write_text(data.CATALOG_JSON, encoding="utf-8")
    return count


def unpack_starters(root: Path) -> int:
    sys.path.insert(0, str(HERE))
    import starters_data as data

    for rel, (digest, b64) in sorted(data.FILES.items()):
        body = base64.b64decode(b64)
        if hashlib.sha256(body).hexdigest() != digest:
            raise ValueError(f"{rel}: packed bytes do not match their sha256")
        dest = root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(body)
    return len(data.FILES)


def verify_starters(root: Path) -> list[str]:
    sys.path.insert(0, str(HERE))
    import starters_data as data

    bad = []
    for rel, (digest, _) in sorted(data.FILES.items()):
        path = root / rel
        if not path.is_file():
            bad.append(f"missing {rel}")
        elif hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            bad.append(f"bytes differ {rel}")
    found = {p.relative_to(root).as_posix() for p in (root / "starters").rglob("*") if p.is_file()} if (root / "starters").is_dir() else set()
    bad += [f"unexpected {rel}" for rel in sorted(found - set(data.FILES))]
    return bad


def pixel_digest(path: Path) -> str:
    from PIL import Image

    with Image.open(path) as im:
        rgba = im.convert("RGBA")
        return hashlib.sha256(f"{rgba.width}x{rgba.height}:".encode() + rgba.tobytes()).hexdigest()


def need_imaging(numpy_too: bool = True) -> None:
    try:
        import PIL
        if numpy_too:
            import numpy
    except ImportError:
        sys.stderr.write("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/mannequins.py ...\n")
        sys.exit(2)


def verify(root: Path, sets: list[str]) -> int:
    bad = verify_starters(root) if "starters" in sets else []
    n_starters = len(__import__("starters_data").FILES) if "starters" in sets else 0
    pixel_sets = [s for s in sets if s != "starters"]
    if not pixel_sets:
        return _report(bad, n_starters, sets)
    need_imaging(numpy_too=False)
    sys.path.insert(0, str(HERE))
    import mannequin_manifest as manifest

    prefixes = tuple(p for s in pixel_sets for p in SET_PREFIX[s])
    expected = {rel: d for rel, d in manifest.PIXELS.items() if rel.startswith(prefixes)}
    found = {p.relative_to(root).as_posix() for p in (root / "mannequins").rglob("*.png")} if (root / "mannequins").is_dir() else set()
    found = {rel for rel in found if rel.startswith(prefixes)}
    for rel in sorted(expected):
        if rel not in found:
            bad.append(f"missing {rel}")
        elif pixel_digest(root / rel) != expected[rel]:
            bad.append(f"pixels differ {rel}")
    bad += [f"unexpected {rel}" for rel in sorted(found - set(expected))]
    if "actions" in sets:
        cat = root / "mannequins/actions/ACTIONS_CATALOG.json"
        if not cat.is_file() or json.loads(cat.read_text(encoding="utf-8")) != manifest.ACTIONS_CATALOG:
            bad.append("ACTIONS_CATALOG.json differs")
    if set(sets) >= {"humanoid", "side2", "quad"}:
        cat = root / CATALOG
        if not cat.is_file() or json.loads(cat.read_text(encoding="utf-8")) != manifest.CATALOG:
            bad.append("MANNEQUIN_CATALOG.json differs")
    return _report(bad, len(expected) + n_starters, sets)


def _report(bad: list[str], total: int, sets: list[str]) -> int:
    for line in bad[:40]:
        print(f"FAIL: {line}", file=sys.stderr)
    if bad:
        print(f"FAIL: {len(bad)} of {total} images or catalogs do not match the pinned upstream set", file=sys.stderr)
        return 1
    print(f"OK: {total} images match the pinned upstream pixels ({', '.join(sets)})")
    return 0


def build(root: Path, sets: list[str]) -> int:
    if any(s not in ("actions", "starters") for s in sets):
        need_imaging()
    man_root = str(root / "mannequins")
    os.makedirs(man_root, exist_ok=True)
    sys.path.insert(0, str(HERE))
    if "humanoid" in sets:
        import build_mannequin_library as bml
        bml.build_all(man_root)
    if "side2" in sets:
        import build_side2_mannequins as side2
        side2.build_all(man_root)
    if "quad" in sets:
        import build_quad_mannequins as quad
        clips = quad.build_library(man_root)
        if clips:
            print(f"FAIL: {clips} quadruped frames touch the cell border", file=sys.stderr)
            return 1
    if "actions" in sets:
        print(f"[OK] unpacked {unpack_actions(root)} NPC action images")
    if "starters" in sets:
        print(f"[OK] unpacked {unpack_starters(root)} style starter files")
    if set(sets) <= {"actions", "starters"} and "actions" in sets:
        try:
            import PIL
        except ImportError:
            print("NOTE: pixel verify skipped, needs Pillow (run verify with uv run --with numpy --with pillow)")
            return 0
    return verify(root, sets)


def encode_actions(src: Path, out: Path) -> int:
    need_imaging()
    import numpy as np
    from PIL import Image

    images = {}
    for path in sorted(src.rglob("*.png")):
        rel = "mannequins/actions/" + path.relative_to(src).as_posix()
        with Image.open(path) as im:
            channels = {"RGB": 3, "RGBA": 4}[im.mode]
            a = np.asarray(im.convert("RGBA"))
        block = next(b for b in (40, 20, 10, 8, 5, 4, 2, 1) if a.shape[0] % b == 0 and a.shape[1] % b == 0
                     and (np.repeat(np.repeat(a[::b, ::b], b, 0), b, 1) == a).all())
        small = a[::block, ::block]
        colors, idx = np.unique(small.reshape(-1, 4), axis=0, return_inverse=True)
        palette = [tuple(int(v) for v in c) for c in colors]
        packed = base64.b64encode(zlib.compress(idx.astype(np.uint8).tobytes(), 9)).decode()
        images[rel] = (a.shape[1], a.shape[0], channels, block, palette, packed)
    catalog = (src / "ACTIONS_CATALOG.json").read_text(encoding="utf-8")
    lines = ['"""CC0-1.0 NPC action skeletons and pose cards from Pixel Barista nb3-pixel-character-craft at 519beae',
             "(mannequins/actions/), stored as palette indices at their pixel-block size. Generated by",
             '`mannequins.py encode-actions`; do not edit by hand."""', "", "IMAGES = {"]
    for rel, (w, h, ch, block, pal, packed) in images.items():
        lines.append(f"    {rel!r}: ({w}, {h}, {ch}, {block}, {pal!r},")
        lines.append("        " + "\n        ".join(repr(packed[i:i + 96]) for i in range(0, len(packed), 96)) + "),")
    lines += ["}", "", f"CATALOG_JSON = {catalog!r}", ""]
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"WROTE {out} ({len(images)} images)")
    return 0


def encode_starters(src: Path, out: Path) -> int:
    files = {}
    for path in sorted(p for p in src.rglob("*") if p.is_file()):
        body = path.read_bytes()
        files["starters/" + path.relative_to(src).as_posix()] = (hashlib.sha256(body).hexdigest(), base64.b64encode(body).decode())
    lines = ['"""CC0-1.0 style starters from Pixel Barista nb3-pixel-character-craft at 519beae (starters/),',
             "dedicated to the public domain by the Pixel Barista index LICENSE at 199f52b. Original file bytes,",
             'base64 with their sha256. Generated by `mannequins.py encode-starters`; do not edit by hand."""', "", "FILES = {"]
    for rel, (digest, b64) in files.items():
        lines.append(f"    {rel!r}: ({digest!r},")
        lines.append("        " + "\n        ".join(repr(b64[i:i + 96]) for i in range(0, len(b64), 96)) + "),")
    lines += ["}", ""]
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"WROTE {out} ({len(files)} files)")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    for cmd in ("build", "verify"):
        p = sub.add_parser(cmd)
        p.add_argument("--out" if cmd == "build" else "--dir", dest="root", required=True)
        p.add_argument("--set", nargs="+", choices=SETS, default=list(SETS))
    for cmd in ("encode-actions", "encode-starters"):
        p = sub.add_parser(cmd)
        p.add_argument("--src", required=True)
        p.add_argument("--out", required=True)
    args = ap.parse_args(argv)
    if args.cmd == "encode-actions":
        return encode_actions(Path(args.src), Path(args.out))
    if args.cmd == "encode-starters":
        return encode_starters(Path(args.src), Path(args.out))
    root = Path(args.root).resolve()
    if root == SKILL_DIR or SKILL_DIR in root.parents:
        print("ERROR: output is inside the skill folder; write to the project instead", file=sys.stderr)
        return 2
    sets = list(dict.fromkeys(args.set))
    return build(root, sets) if args.cmd == "build" else verify(root, sets)


if __name__ == "__main__":
    sys.exit(main())
