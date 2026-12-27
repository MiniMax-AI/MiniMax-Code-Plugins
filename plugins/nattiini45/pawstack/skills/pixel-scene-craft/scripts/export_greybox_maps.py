#!/usr/bin/env python3
"""Drive the three.js greybox exporter in headless Chromium and write the map set.

  python3 scripts/embedded_files.py extract references/engine-adapters.md --out <dir> --only threejs/greybox_exporter.html
  python3 scripts/export_greybox_maps.py --html <dir>/threejs/greybox_exporter.html --out-dir <maps> \
      [--three <three.module.js>] [--width 640 --height 360 --ppm 32] [--chromium <path>]

Writes 01_color, 02_hard_mask, 05_walk_raw, 05_walk_nav (SDF-encoded), 05_depth16,
06_water_map and 06_scene_meta.json, then runs the map contract check. --three serves a
local three.module.js instead of the page's unpkg URL (offline runs). Exit 0 = maps written
and contract passes, 1 = camera gate or contract fails, 2 = usage, missing playwright or
browser error. Needs playwright, numpy and Pillow.
"""
from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    from playwright.sync_api import Error as PlaywrightError, sync_playwright
except ImportError:
    print("ERROR: needs playwright, numpy and Pillow: uv run --with playwright --with numpy --with pillow python3 scripts/export_greybox_maps.py ...", file=sys.stderr)
    sys.exit(2)

import scene_maps

THREE_URL = "https://unpkg.com/three@0.165.0/build/three.module.js"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--html", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--three", default=None, help="Local three.module.js served for the unpkg import")
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--height", type=int, default=360)
    ap.add_argument("--ppm", type=float, default=32.0)
    ap.add_argument("--elevation", type=float, default=30.0)
    ap.add_argument("--chromium", default=None, help="Chromium/Chrome executable (default: playwright's)")
    args = ap.parse_args(argv)
    html = Path(args.html).resolve()
    if not html.is_file() or (args.three and not Path(args.three).is_file()):
        print("ERROR: --html or --three file not found", file=sys.stderr)
        return 2
    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    url = f"{html.as_uri()}?w={args.width}&h={args.height}&ppm={args.ppm}&elev={args.elevation}"
    errors: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=args.chromium, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            page = browser.new_page(device_scale_factor=1)
            page.on("pageerror", lambda e: errors.append(str(e)))
            if args.three:
                body = Path(args.three).read_bytes()
                page.route(THREE_URL, lambda route: route.fulfill(status=200, body=body, content_type="text/javascript"))
            page.goto(url)
            page.wait_for_function("window.__GREYBOX_READY__ === true", timeout=30000)
            files = page.evaluate("window.__GREYBOX_API__.FILES")
            for name, fname in files.items():
                data = page.evaluate(f"window.__GREYBOX_API__.renderPass({json.dumps(name)})")
                (out / fname).write_bytes(base64.b64decode(data.split(",", 1)[1]))
            meta = page.evaluate("window.__GREYBOX_API__.getSceneMeta()")
            info = page.evaluate("[navigator.userAgent, (() => { const c = document.querySelector('canvas').getContext('webgl2'); return c ? c.getParameter(c.VERSION) : 'no webgl2'; })()]")
            browser.close()
    except PlaywrightError as exc:
        print(f"ERROR: browser run failed: {exc}", file=sys.stderr)
        return 2
    if errors:
        print(f"ERROR: page errors: {errors}", file=sys.stderr)
        return 2
    (out / "06_scene_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[EXPORT] {out} via {info[0]} / {info[1]}")
    print(f"[CAMERA] {json.dumps(meta['sanity_gates'])}")
    rc = scene_maps.cmd_encode_walk(argparse.Namespace(raw=str(out / "05_walk_raw.png"), out=str(out / "05_walk_nav.png")))
    if rc:
        return rc
    if not meta["sanity_gates"]["pass"]:
        print("FAIL: camera is not an exact 2:1 projection", file=sys.stderr)
        return 1
    return scene_maps.cmd_check_maps(argparse.Namespace(maps_dir=str(out)))


if __name__ == "__main__":
    sys.exit(main())
