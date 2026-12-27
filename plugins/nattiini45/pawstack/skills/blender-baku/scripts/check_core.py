# Adapted from blender-skills (MIT), github.com/EL4CTEO/blender-skills at 164b01d (skills/blender-asset-qa/scripts/qa_check.py, skills/blender-export-pipelines/scripts/check_export.py, shared/_bpyx.py) and blender-agent-studio (MIT), github.com/ifBars/blender-agent-studio at 3f4fc0a, plugins/blender-agent-studio/skills/blender-asset-validation (scripts/inspect_asset.py, references/quality-gates.md). Licence notice: NOTICE.md in this skill's folder.
"""Pure-Python core of the blender-baku asset and export checks (stdlib only, no bpy).

mesh_check.py and roundtrip_check.py run inside Blender, turn the scene into plain
lists (world-space vertices, face corner lists, per-corner UVs, deform weights,
per-frame vertex positions) and hand them to this module, which judges them and
builds the report. run_check.py, the host-side launcher, uses the same argument
parsers and exit-code mapping. Tests drive every function here without Blender.

Report contract (schema "pawstack-blender-check/1"):
  {"schema", "check": "mesh"|"roundtrip", "ok", "pass", "exit_code", "failed", "warnings",
   "checks": [{"id", "pass", "severity", "count", "limit", "detail", "where", "skipped"}],
   "stats", "error", ...}
Exit codes: 0 every error-severity check passed; 1 a check failed or was skipped;
2 usage or runtime error (no verdict: bad arguments, Blender missing, crash, unreadable report).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import tempfile
from collections import Counter, defaultdict

SCHEMA = "pawstack-blender-check/1"
EXIT_PASS, EXIT_FAIL, EXIT_ERROR = 0, 1, 2
FORMATS = {".glb": "glb", ".gltf": "glb", ".fbx": "fbx"}
WHERE_LIMIT = 20


class UsageError(ValueError):
    """Bad command-line input: exit 2 before any check runs."""


# ---------------------------------------------------------------- report contract
def item(check_id, count, *, limit=0, severity="error", detail="", where=None):
    return {"id": check_id, "pass": count <= limit, "severity": severity, "count": count, "limit": limit,
            "detail": detail, "where": list(where or [])[:WHERE_LIMIT], "skipped": False}


def skipped(check_id, reason):
    return {"id": check_id, "pass": False, "severity": "error", "count": None, "limit": None,
            "detail": f"skipped: {reason}", "where": [], "skipped": True}


def build_report(kind, items, *, stats=None, meta=None):
    failed = [c["id"] for c in items if not c["pass"] and c["severity"] == "error"]
    warnings = [c["id"] for c in items if not c["pass"] and c["severity"] == "warning"]
    report = {"schema": SCHEMA, "check": kind, "ok": True, "pass": not failed,
              "exit_code": EXIT_FAIL if failed else EXIT_PASS, "failed": failed, "warnings": warnings,
              "checks": list(items), "stats": stats or {}, "error": None}
    report.update(meta or {})
    return report


def error_report(kind, message, meta=None):
    report = {"schema": SCHEMA, "check": kind, "ok": False, "pass": False, "exit_code": EXIT_ERROR,
              "failed": [], "warnings": [], "checks": [], "stats": {}, "error": str(message)}
    report.update(meta or {})
    return report


CHECK_IDS = {
    "mesh": frozenset({"finite_geometry", "faces_present", "normals_inside_out", "normals_inconsistent", "non_manifold_edges",
                       "loose_geometry", "open_boundary", "zero_area_faces", "zero_length_edges", "material_slots",
                       "uv_missing", "uv_non_finite", "uv_zero_area", "uv_overlap", "unweighted_verts", "weight_influences",
                       "negative_scale", "unapplied_scale", "z_fighting", "back_to_back_faces", "floating_parts",
                       "enclosed_parts"}),
    "roundtrip": frozenset({"objects", "positions", "motion", "bones", "extra_bones", "actions", "frame_range"}),
}


def _check_keeps_contract(c):
    if not (isinstance(c, dict) and isinstance(c.get("id"), str) and isinstance(c.get("pass"), bool)
            and c.get("severity") in ("error", "warning") and isinstance(c.get("skipped"), bool)
            and isinstance(c.get("detail"), str) and isinstance(c.get("where"), list)):
        return False
    if c["skipped"]:
        return ("count" in c and "limit" in c and c["pass"] is False and c["severity"] == "error" and c.get("count") is None and c.get("limit") is None
                and c["detail"].startswith("skipped: "))
    count, limit = c.get("count"), c.get("limit")
    if not all(type(v) is int or (type(v) is float and math.isfinite(v)) for v in (count, limit)):
        return False
    return c["pass"] == (count <= limit)


def exit_code(report):
    """0 pass, 1 fail, 2 for an error report or anything that does not keep the contract."""
    if not isinstance(report, dict) or report.get("schema") != SCHEMA or report.get("ok") is not True:
        return EXIT_ERROR
    passed, failed, warnings, checks = report.get("pass"), report.get("failed"), report.get("warnings"), report.get("checks")
    if report.get("check") not in ("mesh", "roundtrip") or not isinstance(passed, bool) or passed == bool(failed):
        return EXIT_ERROR
    if not all(isinstance(x, list) for x in (failed, warnings, checks)) or not checks:
        return EXIT_ERROR
    if "error" not in report or report["error"] is not None or not isinstance(report.get("stats"), dict):
        return EXIT_ERROR
    if not all(_check_keeps_contract(c) for c in checks) or len({c["id"] for c in checks}) != len(checks):
        return EXIT_ERROR
    if not {c["id"] for c in checks} <= CHECK_IDS[report["check"]]:
        return EXIT_ERROR
    if ([c["id"] for c in checks if not c["pass"] and c["severity"] == "error"] != failed
            or [c["id"] for c in checks if not c["pass"] and c["severity"] == "warning"] != warnings):
        return EXIT_ERROR
    code = EXIT_PASS if passed else EXIT_FAIL
    declared = report.get("exit_code")
    return code if type(declared) is int and declared == code else EXIT_ERROR


def publish_report(report, path):
    """Write the report to path through a temporary file and an atomic rename. An existing path is replaced only
    when it is a plain file that already holds a report of this schema, so a report never lands on an asset."""
    if os.path.lexists(path):
        reason = None
        if os.path.islink(path) or not os.path.isfile(path):
            reason = "is not a plain file"
        elif os.path.getsize(path) > 64 * 1024 * 1024:
            reason = "is too large to be a report"
        else:
            try:
                with open(path, encoding="utf-8") as fh:
                    old = json.load(fh)
            except (OSError, ValueError):
                old = None
            if not (isinstance(old, dict) and old.get("schema") == SCHEMA):
                reason = f"is not a {SCHEMA} report"
        if reason:
            raise UsageError(f"--report {path!r} already exists and {reason}; pick a new path")
    text = json.dumps(report, indent=1, sort_keys=True, allow_nan=False) + "\n"
    fd, tmp = tempfile.mkstemp(prefix=".report-", suffix=".json", dir=os.path.dirname(os.path.abspath(path)))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


def finish(report, path=None):
    """End of a bpy-side check: publish (or print) the report and return its exit code; a report that cannot be written is exit 2."""
    if path:
        try:
            publish_report(report, path)
        except (UsageError, OSError, ValueError) as exc:
            report = error_report(report.get("check", "usage"), f"could not write --report: {exc}")
            print(json.dumps(report, indent=1, sort_keys=True))
            return EXIT_ERROR
    else:
        print(json.dumps(report, indent=1, sort_keys=True, allow_nan=False))
    return exit_code(report)


# ---------------------------------------------------------------- arguments
class _Parser(argparse.ArgumentParser):
    def error(self, message):
        raise UsageError(message)


def _finite(minimum=0.0):
    def parse(text):
        try:
            value = float(text)
        except ValueError:
            raise argparse.ArgumentTypeError(f"not a number: {text!r}") from None
        if not math.isfinite(value) or value < minimum:
            raise argparse.ArgumentTypeError(f"needs a finite number >= {minimum:g}, got {text!r}")
        return value
    return parse


def _count(text):
    try:
        value = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not a whole number: {text!r}") from None
    if value < 1:
        raise argparse.ArgumentTypeError(f"needs a whole number >= 1, got {text!r}")
    return value


def mesh_parser():
    p = _Parser(prog="mesh_check.py", description="Mesh faults and stats for the objects of one asset.", allow_abbrev=False)
    p.add_argument("--blend", required=True, help=".blend file to open")
    p.add_argument("--objects", nargs="+", help="exact mesh object names (default: every mesh in the view layer)")
    p.add_argument("--report", help="write the JSON report here")
    p.add_argument("--eps", type=_finite(), default=0.001, help="z-fighting plane distance in scene units (default 0.001)")
    p.add_argument("--contact-tol", type=_finite(), default=0.002, help="distance at which parts touch (default 0.002)")
    p.add_argument("--max-uv-overlap", type=_finite(), default=5.0, help="allowed UV overlap in percent (default 5)")
    p.add_argument("--max-influences", type=_count, default=4, help="bone influences per vertex before a warning (default 4)")
    p.add_argument("--max-tris", type=_count, default=100000, help="above this, z-fighting and floating checks are skipped (fail)")
    p.add_argument("--watertight", action="store_true", help="open boundary edges fail instead of warn")
    return p


def roundtrip_parser():
    p = _Parser(prog="roundtrip_check.py", description="Export, re-import and compare per-frame evaluated vertices.", allow_abbrev=False)
    p.add_argument("--blend", required=True, help="source .blend file")
    p.add_argument("--format", choices=("glb", "fbx"), help="exporter to run (default glb; taken from --file when given)")
    p.add_argument("--file", help="check this delivered file instead of exporting")
    p.add_argument("--out", help="keep the exported file at this new path")
    p.add_argument("--objects", nargs="+", help="exact mesh object names (default: every mesh except bone shapes)")
    p.add_argument("--frames", help="frames to compare: 1,12,24 or 1-24:4 (default: scene start to end)")
    p.add_argument("--tol", type=_finite(), default=0.0001, help="max vertex distance in metres (default 0.0001)")
    p.add_argument("--frame-tol", type=_finite(), default=0.5, help="allowed action frame-range drift (default 0.5)")
    p.add_argument("--report", help="write the JSON report here")
    return p


def _same_file(a, b):
    """Same path after resolving symlinks in every existing parent, or the same existing file (hard links)."""
    if not a or not b:
        return False
    if os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b)):
        return True
    try:
        return os.path.samefile(a, b)
    except OSError:
        return False


def check_report_target(args):
    """Raise UsageError when --report names the --blend, --file or --out file; run at parse time and again before publishing."""
    for flag in ("blend", "file", "out"):
        if _same_file(getattr(args, "report", None), getattr(args, flag, None)):
            raise UsageError(f"--report would overwrite the --{flag} file {getattr(args, flag)!r}")


def parse_mesh_args(argv):
    args = mesh_parser().parse_args(list(argv))
    check_report_target(args)
    return args


def parse_roundtrip_args(argv):
    args = roundtrip_parser().parse_args(list(argv))
    if args.file:
        ext = os.path.splitext(args.file)[1].lower()
        if ext not in FORMATS:
            raise UsageError(f"--file must be one of {sorted(FORMATS)}, got {args.file!r}")
        if args.format and args.format != FORMATS[ext]:
            raise UsageError(f"--format {args.format} does not match {args.file!r}")
        if args.out:
            raise UsageError("--out keeps a new export; it cannot be combined with --file")
        args.format = FORMATS[ext]
    args.format = args.format or "glb"
    check_report_target(args)
    if args.out and os.path.splitext(args.out)[1].lower() != "." + args.format:
        raise UsageError(f"--out must end in .{args.format} (.gltf is accepted as --file input only)")
    if args.frames is not None:
        try:
            parse_frames(args.frames)
        except ValueError as exc:
            raise UsageError(f"--frames: {exc}") from None
    return args


def parse_frames(spec):
    """'1,12,24' or 'a-b' or 'a-b:step'; a range always includes its last frame."""
    frames = []
    for part in str(spec).split(","):
        part = part.strip()
        if not part:
            raise ValueError(f"empty frame in {spec!r}")
        rng, _, step_text = part.partition(":")
        try:
            step = int(step_text) if step_text else 1
            if "-" in rng[1:]:
                cut = rng.index("-", 1)
                lo, hi = int(rng[:cut]), int(rng[cut + 1:])
            else:
                lo = hi = int(rng)
        except ValueError:
            raise ValueError(f"not a frame spec: {part!r}") from None
        if step < 1 or hi < lo:
            raise ValueError(f"bad range {part!r}: need start <= end and step >= 1")
        frames.extend(range(lo, hi + 1, step))
        if frames[-1] != hi:
            frames.append(hi)
    return sorted(set(frames))


# ---------------------------------------------------------------- vector helpers
def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _length(a):
    return math.sqrt(_dot(a, a))


def _lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def _closest_on_triangle(p, a, b, c):
    """Closest point to p on triangle abc (Ericson, Real-Time Collision Detection 5.1.5)."""
    ab, ac, ap = _sub(b, a), _sub(c, a), _sub(p, a)
    d1, d2 = _dot(ab, ap), _dot(ac, ap)
    if d1 <= 0 and d2 <= 0:
        return a
    bp = _sub(p, b)
    d3, d4 = _dot(ab, bp), _dot(ac, bp)
    if d3 >= 0 and d4 <= d3:
        return b
    vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0:
        return _lerp(a, b, d1 / (d1 - d3))
    cp = _sub(p, c)
    d5, d6 = _dot(ab, cp), _dot(ac, cp)
    if d6 >= 0 and d5 <= d6:
        return c
    vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0:
        return _lerp(a, c, d2 / (d2 - d6))
    va = d3 * d6 - d5 * d4
    if va <= 0 and (d4 - d3) >= 0 and (d5 - d6) >= 0:
        return _lerp(b, c, (d4 - d3) / ((d4 - d3) + (d5 - d6)))
    denom = 1.0 / (va + vb + vc)
    v, w = vb * denom, vc * denom
    return (a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w)


def _segment_gap(p0, p1, q0, q1):
    """Shortest distance between segments p0p1 and q0q1 (Ericson, Real-Time Collision Detection 5.1.9)."""
    d1, d2, r = _sub(p1, p0), _sub(q1, q0), _sub(p0, q0)
    a, e, f = _dot(d1, d1), _dot(d2, d2), _dot(d2, r)

    def clamp(x):
        return min(1.0, max(0.0, x))

    if a <= 1e-24 and e <= 1e-24:
        return _length(r)
    if a <= 1e-24:
        s, t = 0.0, clamp(f / e)
    else:
        c = _dot(d1, r)
        if e <= 1e-24:
            s, t = clamp(-c / a), 0.0
        else:
            b = _dot(d1, d2)
            denom = a * e - b * b
            s = clamp((b * f - c * e) / denom) if denom > 1e-24 else 0.0
            t = (b * s + f) / e
            if t < 0:
                s, t = clamp(-c / a), 0.0
            elif t > 1:
                s, t = clamp((b - c) / a), 1.0
    return _length(_sub(_lerp(p0, p1, s), _lerp(q0, q1, t)))


def _ray_hits(origin, direction, a, b, c, t_max=math.inf):
    """Möller-Trumbore: distance along the ray to triangle abc, or None."""
    e1, e2 = _sub(b, a), _sub(c, a)
    h = _cross(direction, e2)
    det = _dot(e1, h)
    if abs(det) < 1e-12:
        return None
    inv = 1.0 / det
    s = _sub(origin, a)
    u = inv * _dot(s, h)
    if u < 0 or u > 1:
        return None
    q = _cross(s, e1)
    v = inv * _dot(direction, q)
    if v < 0 or u + v > 1:
        return None
    t = inv * _dot(e2, q)
    return t if 1e-9 < t <= t_max else None


class _Grid:
    """Uniform spatial hash of axis-aligned boxes for candidate lookups."""

    def __init__(self, cell):
        self.cell = max(cell, 1e-9)
        self.cells = defaultdict(list)

    def _key(self, p):
        return (math.floor(p[0] / self.cell), math.floor(p[1] / self.cell), math.floor(p[2] / self.cell))

    def insert(self, value, lo, hi):
        a, b = self._key(lo), self._key(hi)
        for x in range(a[0], b[0] + 1):
            for y in range(a[1], b[1] + 1):
                for z in range(a[2], b[2] + 1):
                    self.cells[(x, y, z)].append(value)

    def near(self, lo, hi=None):
        a, b = self._key(lo), self._key(hi if hi is not None else lo)
        seen = set()
        for x in range(a[0], b[0] + 1):
            for y in range(a[1], b[1] + 1):
                for z in range(a[2], b[2] + 1):
                    for value in self.cells.get((x, y, z), ()):
                        if value not in seen:
                            seen.add(value)
                            yield value


def _bounds(points):
    lo = tuple(min(p[i] for p in points) for i in range(3))
    hi = tuple(max(p[i] for p in points) for i in range(3))
    return lo, hi


# ---------------------------------------------------------------- mesh check
def mesh_options(eps=0.001, contact_tol=0.002, max_uv_overlap=5.0, max_influences=4, max_tris=100000, watertight=False):
    return {"eps": eps, "contact_tol": contact_tol, "max_uv_overlap": max_uv_overlap,
            "max_influences": max_influences, "max_tris": max_tris, "watertight": watertight}


def _clip_convex(subject, clip):
    """Sutherland-Hodgman: the part of polygon subject inside the counter-clockwise convex polygon clip."""
    out = list(subject)
    for i in range(len(clip)):
        p, q = clip[i], clip[(i + 1) % len(clip)]
        side = [(q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0]) for v in out]
        nxt = []
        for k in range(len(out)):
            u, v, su, sv = out[k], out[(k + 1) % len(out)], side[k], side[(k + 1) % len(out)]
            if su >= 0:
                nxt.append(u)
            if (su >= 0) != (sv >= 0):
                t = su / (su - sv)
                nxt.append((u[0] + t * (v[0] - u[0]), u[1] + t * (v[1] - u[1])))
        out = nxt
        if len(out) < 3:
            return []
    return out


def _coplanar_overlap(n, tri_a, n_b, tri_b, eps):
    """True when two near-parallel triangles share a patch of positive area lying within eps of both planes. Both
    are taken relative to a's first corner, b is projected along n onto a's plane, both are flattened on the
    dominant plane of n and clipped against each other, and the patch is lifted back onto a's plane to measure its
    distance from b's plane. Both the patch's longest chord and its width (twice its area over that chord), measured
    in a's plane, must exceed rounding noise, 1e-9 of the faces' size; the plane distance allows eps plus 1e-12 of that
    size for rounding; touching along an edge or a corner does not count."""
    origin = tri_a[0]
    rel_a = [_sub(p, origin) for p in tri_a]
    rel_b = [_sub(p, origin) for p in tri_b]
    on_a = [_sub(p, tuple(x * _dot(n, p) for x in n)) for p in rel_b]
    k = max(range(3), key=lambda i: abs(n[i]))
    u, v = (k + 1) % 3, (k + 2) % 3
    flat_a = [(p[u], p[v]) for p in rel_a]
    flat_b = [(p[u], p[v]) for p in on_a]
    area_a, area_b = _polygon_area2(flat_a), _polygon_area2(flat_b)
    if abs(area_a) < 1e-30 or abs(area_b) < 1e-30:
        return False
    if area_a < 0:
        flat_a = flat_a[::-1]
    if area_b < 0:
        flat_b = flat_b[::-1]
    patch = _clip_convex(flat_a, flat_b)
    if len(patch) < 3:
        return False
    size = max(_length(_sub(p, q)) for t in (rel_a, rel_b) for p in t for q in t)
    lifted = []
    for x, y in patch:
        p = [0.0, 0.0, 0.0]
        p[u], p[v] = x, y
        p[k] = -(n[u] * x + n[v] * y) / n[k]
        lifted.append(p)
    across = max(_length(_sub(p, q)) for p in lifted for q in lifted)
    x0, y0 = patch[0]
    area2 = abs(_polygon_area2([(x - x0, y - y0) for x, y in patch])) / abs(n[k])
    floor = 1e-9 * size
    if across <= floor or area2 / across <= floor:
        return False
    allowed = eps + 1e-12 * size
    return all(abs(_dot(n_b, _sub(p, rel_b[0]))) <= allowed for p in lifted)


def _polygon_area2(pts):
    return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))


UV_FACE_CELLS = 4 * 128 * 128


def _uv_overlap_pct(uvs, n=128, max_cells=UV_FACE_CELLS):
    """Raster every UV tile at n x n cells per tile: a cell is used when its centre lies in a face, overlapped when in
    two faces. Each face is filled as a polygon by crossing parity, so concave faces keep their notches. Crossings use
    each edge with its endpoints in y order and a half-open span, so a sample on an edge shared by two faces lands in
    exactly one. Returns (percent of used cells overlapped, faces too large to measure)."""
    owner, over, unmeasured = {}, set(), 0
    for fi, pts in enumerate(uvs):
        if abs(_polygon_area2(pts)) < 1e-12:
            continue
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        x0, x1 = math.ceil(min(xs) * n - 0.5), math.floor(max(xs) * n - 0.5)
        y0, y1 = math.ceil(min(ys) * n - 0.5), math.floor(max(ys) * n - 0.5)
        if x1 < x0 or y1 < y0:
            continue
        if (x1 - x0 + 1) * (y1 - y0 + 1) > max_cells:
            unmeasured += 1
            continue
        edges = [(a, b) if a[1] <= b[1] else (b, a) for a, b in zip(pts, pts[1:] + pts[:1]) if a[1] != b[1]]
        for cy in range(y0, y1 + 1):
            py = (cy + 0.5) / n
            crossings = sorted(lo[0] + (py - lo[1]) * (hi[0] - lo[0]) / (hi[1] - lo[1]) for lo, hi in edges if lo[1] <= py < hi[1])
            if not crossings:
                continue
            for cx in range(x0, x1 + 1):
                px = (cx + 0.5) / n
                if sum(1 for x in crossings if px < x) % 2 == 0:
                    continue
                key = (cx, cy)
                if owner.setdefault(key, fi) != fi:
                    over.add(key)
    return 100.0 * len(over) / max(len(owner), 1), unmeasured


def _islands(nverts, faces):
    parent = list(range(nverts))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for f in faces:
        root = find(f[0])
        for v in f[1:]:
            other = find(v)
            if other != root:
                parent[other] = root
    used = {v for f in faces for v in f}
    roots = {}
    labels = [None] * nverts
    for v in range(nverts):
        if v in used:
            labels[v] = roots.setdefault(find(v), len(roots))
    return labels, len(roots)


def _object_faults(ob, opts):
    verts = [tuple(map(float, v)) for v in ob["verts"]]
    faces = [list(f) for f in ob["faces"]]
    name = ob["name"]
    if ob.get("tris") is not None:
        tris = [(int(a), int(b), int(c), int(fi)) for a, b, c, fi in ob["tris"]]
    else:
        tris = [(f[0], f[i], f[i + 1], fi) for fi, f in enumerate(faces) for i in range(1, len(f) - 1)]
    stats = {"verts": len(verts), "faces": len(faces), "tris": len(tris), "ngons": sum(1 for f in faces if len(f) > 4)}
    edge_faces = Counter()
    directed = Counter()
    for f in faces:
        for i, a in enumerate(f):
            b = f[(i + 1) % len(f)]
            edge_faces[(min(a, b), max(a, b))] += 1
            directed[(a, b)] += 1
    loose_edges = [tuple(e) for e in ob.get("edges") or [] if (min(e), max(e)) not in edge_faces]
    in_edges = {v for e in loose_edges for v in e}
    in_faces = {v for f in faces for v in f}
    stats["edges"] = len(edge_faces) + len(loose_edges)
    labels, n_islands = _islands(len(verts), faces)
    stats["islands"] = n_islands
    out = {"stats": stats, "verts": verts, "faces": faces, "labels": labels, "n_islands": n_islands}
    out["loose_verts"] = sum(1 for v in range(len(verts)) if v not in in_faces and v not in in_edges)
    out["wire_edges"] = len(loose_edges)
    out["nonmanifold"] = sum(1 for c in edge_faces.values() if c > 2)
    out["boundary"] = sum(1 for c in edge_faces.values() if c == 1)
    out["inconsistent"] = sum(1 for c in directed.values() if c > 1)
    zero, zero_where = 0, []
    areas = [0.0] * len(faces)
    for a, b, c, fi in tris:
        areas[fi] += _length(_cross(_sub(verts[b], verts[a]), _sub(verts[c], verts[a]))) / 2
    for fi, f in enumerate(faces):
        if areas[fi] < 1e-10:
            zero += 1
            if len(zero_where) < 5:
                zero_where.append(f"{name} face {fi} at {[round(x, 4) for x in verts[f[0]]]}")
    out["zero_area"], out["zero_area_where"] = zero, zero_where
    pairs = set(edge_faces) | {(min(e), max(e)) for e in loose_edges}
    out["zero_length"] = sum(1 for a, b in pairs if _length(_sub(verts[a], verts[b])) <= 1e-9)
    slots = ob.get("slots")
    if slots is None:
        out["empty_slot_faces"] = 0
    else:
        indices = ob.get("face_materials") or [0] * len(faces)
        out["empty_slot_faces"] = sum(1 for i in indices if i >= len(slots) or not slots[i])
    out["tris"] = tris
    closed = [True] * n_islands
    for (a, _b), c in edge_faces.items():
        if c != 2 and labels[a] is not None:
            closed[labels[a]] = False
    volume, ref = [0.0] * n_islands, {}
    for a, b, c, _fi in tris:
        g = labels[a]
        o = ref.setdefault(g, verts[a])
        volume[g] += _dot(_sub(verts[a], o), _cross(_sub(verts[b], o), _sub(verts[c], o))) / 6.0
    out["inside_out"] = sum(1 for g in range(n_islands) if closed[g] and volume[g] < -1e-12)
    out["closed"] = closed
    if not ob.get("uvs"):
        out["uv"] = None
    else:
        uvs = [[tuple(map(float, c)) for c in face] for face in ob["uvs"]]
        finite = [pts for pts in uvs if all(math.isfinite(x) for c in pts for x in c)]
        non_finite, uvs = len(uvs) - len(finite), finite
        overlap, unmeasured = _uv_overlap_pct(uvs) if opts["max_uv_overlap"] < 100 else (0.0, 0)
        out["uv"] = {"zero_area": sum(1 for pts in uvs if abs(_polygon_area2(pts)) < 1e-12),
                     "overlap_pct": overlap, "unmeasured": unmeasured, "non_finite": non_finite}
        measured = opts["max_uv_overlap"] < 100 and not unmeasured
        stats["uv_overlap_pct"] = round(overlap, 6) if measured else None
        stats["uv_unmeasured_faces"] = unmeasured
    stats["uv_maps"] = int(ob.get("uv_maps", 1 if ob.get("uvs") else 0))
    if "materials" in ob:
        stats["materials"] = int(ob["materials"])
    if verts:
        lo, hi = _bounds(verts)
        stats["dimensions"] = [round(hi[i] - lo[i], 6) for i in range(3)]
    return out


def _contact_and_zfight(objs, opts):
    """Island contact graph (vertex near a triangle, or an edge piercing one) and coplanar overlaps."""
    eps, tol = opts["eps"], opts["contact_tol"]
    pts, tris, tri_island, islands = [], [], [], []
    for oi, data in enumerate(objs):
        base, ibase = len(pts), len(islands)
        pts.extend(data["verts"])
        for g in range(data["n_islands"]):
            islands.append({"object": oi, "verts": [], "closed": data["closed"][g]})
        for v, g in enumerate(data["labels"]):
            if g is not None:
                islands[ibase + g]["verts"].append(base + v)
        for a, b, c, _fi in data["tris"]:
            tris.append((base + a, base + b, base + c))
            tri_island.append(ibase + data["labels"][a])
    if not tris:
        return set(), Counter(), Counter(), None
    lo, hi = _bounds(pts)
    diag = _length(_sub(hi, lo)) or 1.0
    pad = max(eps + 1e-12 * diag, tol)
    grid = _Grid(max(diag / max(1.0, len(tris) ** (1 / 3)), 4 * pad))
    normals = []
    for ti, (a, b, c) in enumerate(tris):
        tlo, thi = _bounds((pts[a], pts[b], pts[c]))
        grid.insert(ti, tuple(x - pad for x in tlo), tuple(x + pad for x in thi))
        n = _cross(_sub(pts[b], pts[a]), _sub(pts[c], pts[a]))
        ln = _length(n)
        normals.append(tuple(x / ln for x in n) if ln > 1e-15 else None)

    zf, back = Counter(), Counter()
    for ti, (a, b, c) in enumerate(tris):
        n = normals[ti]
        if n is None:
            continue
        tlo, thi = _bounds((pts[a], pts[b], pts[c]))
        for tj in grid.near(tuple(x - pad for x in tlo), tuple(x + pad for x in thi)):
            if tj <= ti or normals[tj] is None:
                continue
            d = _dot(n, normals[tj])
            if abs(d) < 0.999:
                continue
            tri_i, tri_j = [pts[i] for i in tris[ti]], [pts[i] for i in tris[tj]]
            if not (_coplanar_overlap(n, tri_i, normals[tj], tri_j, eps) or _coplanar_overlap(normals[tj], tri_j, n, tri_i, eps)):
                continue
            where = "<->".join(sorted({objs[islands[tri_island[t]]["object"]]["name"] for t in (ti, tj)}))
            (zf if d > 0 else back)[where] += 1

    touch = set()
    for gi, isl in enumerate(islands):
        for v in isl["verts"]:
            for tj in grid.near(pts[v]):
                gj = tri_island[tj]
                if gj == gi or normals[tj] is None or (min(gi, gj), max(gi, gj)) in touch:
                    continue
                q = _closest_on_triangle(pts[v], *(pts[i] for i in tris[tj]))
                if _length(_sub(pts[v], q)) <= tol:
                    touch.add((min(gi, gj), max(gi, gj)))
    for oi, data in enumerate(objs):
        base = sum(len(o["verts"]) for o in objs[:oi])
        ibase = sum(o["n_islands"] for o in objs[:oi])
        edges = {(min(f[i], f[(i + 1) % len(f)]), max(f[i], f[(i + 1) % len(f)])) for f in data["faces"] for i in range(len(f))}
        for e0, e1 in edges:
            gi = ibase + data["labels"][e0]
            p0, p1 = pts[base + e0], pts[base + e1]
            seg = _sub(p1, p0)
            length = _length(seg)
            if length < 1e-12:
                continue
            direction = tuple(x / length for x in seg)
            elo, ehi = _bounds((p0, p1))
            for tj in grid.near(elo, ehi):
                gj = tri_island[tj]
                if gj == gi or (min(gi, gj), max(gi, gj)) in touch:
                    continue
                corners = [pts[i] for i in tris[tj]]
                if (_ray_hits(p0, direction, *corners, t_max=length) is not None
                        or any(_segment_gap(p0, p1, corners[k], corners[(k + 1) % 3]) <= tol for k in range(3))):
                    touch.add((min(gi, gj), max(gi, gj)))
    return touch, zf, back, (islands, pts, tris, tri_island)


def _floating(objs, touch, geo):
    islands, pts, tris, tri_island = geo
    if len(islands) < 2:
        return [], []
    parent = list(range(len(islands)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in touch:
        parent[find(a)] = find(b)

    def size(isl):
        lo, hi = _bounds([pts[v] for v in isl["verts"]])
        return (_length(_sub(hi, lo)), len(isl["verts"]))

    anchor = find(max(range(len(islands)), key=lambda g: size(islands[g])))
    floating, enclosed = [], []
    direction = tuple(x / _length((0.137, 0.271, 0.953)) for x in (0.137, 0.271, 0.953))
    shells = defaultdict(list)
    for tj, g in enumerate(tri_island):
        if islands[g]["closed"]:
            shells[g].append(tris[tj])

    def inside_shell(point, h):
        """Ray parity from a vertex of the part against one closed island only: open surfaces and unrelated shells cannot enclose.
        The part touches nothing here, so one of its vertices is inside a shell exactly when the whole part is."""
        return sum(1 for t in shells[h] if _ray_hits(point, direction, *(pts[i] for i in t)) is not None) % 2 == 1

    for g, isl in enumerate(islands):
        if find(g) == anchor:
            continue
        lo, hi = _bounds([pts[v] for v in isl["verts"]])
        centre = tuple((lo[i] + hi[i]) / 2 for i in range(3))
        probe = pts[isl["verts"][0]]
        record = {"object": objs[isl["object"]]["name"], "verts": len(isl["verts"]), "centre": [round(x, 4) for x in centre]}
        (enclosed if any(inside_shell(probe, h) for h in shells if find(h) != find(g)) else floating).append(record)
    return floating, enclosed


def mesh_report(objects, opts, meta=None):
    """Judge plain-data meshes (see module doc) and return the mesh report."""
    if not objects:
        raise ValueError("no mesh objects to check")
    broken, finite = [], []
    for ob in objects:
        bad = sum(1 for v in ob["verts"] for x in v if not math.isfinite(float(x)))
        bad += sum(1 for x in ob.get("transform") or [] if not math.isfinite(float(x)))
        if bad:
            broken.append(f"{ob['name']}: {bad} non-finite values")
        else:
            finite.append(ob)
    gate = item("finite_geometry", len(broken), detail="objects with non-finite vertices or transforms (not analysed further)", where=broken)
    objects = finite
    data = [_object_faults(ob, opts) for ob in objects]
    names = [ob["name"] for ob in objects]
    items = [gate]

    def per_object(check_id, key, severity="error", detail=""):
        bad = [(n, d[key]) for n, d in zip(names, data) if d[key]]
        items.append(item(check_id, sum(c for _n, c in bad), severity=severity, detail=detail,
                          where=[f"{n}: {c}" for n, c in bad]))

    empty = [n for n, d in zip(names, data) if not d["faces"]]
    items.append(item("faces_present", len(empty), detail="meshes without faces", where=empty))
    per_object("normals_inside_out", "inside_out", detail="closed parts whose normals point inward")
    per_object("normals_inconsistent", "inconsistent", detail="edges where neighbouring faces wind the same way (a flipped face)")
    per_object("non_manifold_edges", "nonmanifold", detail="edges shared by more than two faces")
    loose = [(n, d["loose_verts"] + d["wire_edges"]) for n, d in zip(names, data) if d["loose_verts"] or d["wire_edges"]]
    items.append(item("loose_geometry", sum(c for _n, c in loose), detail="vertices and edges outside any face",
                      where=[f"{n}: {c}" for n, c in loose]))
    per_object("open_boundary", "boundary", severity="error" if opts["watertight"] else "warning", detail="edges with one face (not watertight)")
    items.append(item("zero_area_faces", sum(d["zero_area"] for d in data), detail="faces with zero area",
                      where=[w for d in data for w in d["zero_area_where"]]))
    per_object("zero_length_edges", "zero_length", severity="warning", detail="edges no longer than 1e-9")
    per_object("material_slots", "empty_slot_faces", severity="warning", detail="faces on an empty or missing material slot (grey in engines)")
    no_uv = [n for n, d in zip(names, data) if d["faces"] and d["uv"] is None]
    items.append(item("uv_missing", len(no_uv), detail="meshes without a UV map", where=no_uv))
    uv_bad = [(n, d["uv"]["non_finite"]) for n, d in zip(names, data) if d["uv"] and d["uv"]["non_finite"]]
    items.append(item("uv_non_finite", sum(c for _n, c in uv_bad), detail="faces with NaN or infinite UVs (left out of the other UV checks)",
                      where=[f"{n}: {c}" for n, c in uv_bad]))
    uv_zero = [(n, d["uv"]["zero_area"]) for n, d in zip(names, data) if d["uv"] and d["uv"]["zero_area"]]
    items.append(item("uv_zero_area", sum(c for _n, c in uv_zero), detail="faces whose UVs have zero area",
                      where=[f"{n}: {c}" for n, c in uv_zero]))
    overlap = [(n, d["uv"]["overlap_pct"]) for n, d in zip(names, data) if d["uv"]]
    worst = max((pct for _n, pct in overlap), default=0.0)
    unmeasured = [f"{n}: {d['uv']['unmeasured']}" for n, d in zip(names, data) if d["uv"] and d["uv"]["unmeasured"]]
    if opts["max_uv_overlap"] >= 100:
        items.append(item("uv_overlap", 0, detail="off: --max-uv-overlap 100 allows any overlap"))
    elif unmeasured:
        items.append(skipped("uv_overlap", f"UV faces whose bounding box covers more than {UV_FACE_CELLS} sample cells "
                                           f"(128 per tile side) cannot be rasterised ({', '.join(unmeasured)}); "
                                           "pass --max-uv-overlap 100 to accept tiling UVs"))
    else:
        items.append(item("uv_overlap", worst, limit=opts["max_uv_overlap"], detail="percent of used UV area covered twice, every tile (worst mesh)",
                          where=[f"{n}: {pct:.4g}%" for n, pct in overlap if pct > opts["max_uv_overlap"]]))
    skinned = [ob for ob in objects if ob.get("skinned")]
    if skinned:
        unweighted = [(ob["name"], sum(1 for ws in ob.get("weights") or [] if not [w for w in ws if w > 1e-4])) for ob in skinned]
        crowded = [(ob["name"], sum(1 for ws in ob.get("weights") or [] if len([w for w in ws if w > 1e-4]) > opts["max_influences"])) for ob in skinned]
        items.append(item("unweighted_verts", sum(c for _n, c in unweighted), detail="skinned vertices with no deform weight",
                          where=[f"{n}: {c}" for n, c in unweighted if c]))
        items.append(item("weight_influences", sum(c for _n, c in crowded), severity="warning",
                          detail=f"vertices with more than {opts['max_influences']} bone influences", where=[f"{n}: {c}" for n, c in crowded if c]))
    else:
        items.append(item("unweighted_verts", 0, detail="no skinned meshes"))
    negative = [ob["name"] for ob in objects if ob.get("scale") and ob["scale"][0] * ob["scale"][1] * ob["scale"][2] < 0]
    items.append(item("negative_scale", len(negative), detail="negative object scale (flips normals on export)", where=negative))
    unapplied = [ob["name"] for ob in objects if ob.get("scale") and any(abs(abs(s) - 1) > 1e-4 for s in ob["scale"])]
    items.append(item("unapplied_scale", len(unapplied), severity="warning", detail="object scale is not 1", where=unapplied))
    total_tris = sum(d["stats"]["tris"] for d in data)
    if total_tris > opts["max_tris"]:
        reason = f"{total_tris} triangles > --max-tris {opts['max_tris']}; raise it or check fewer --objects"
        items += [skipped("z_fighting", reason), skipped("floating_parts", reason)]
    else:
        touch, zf, back, geo = _contact_and_zfight(data_with_names(data, names), opts)
        items.append(item("z_fighting", sum(zf.values()), detail="coplanar overlapping triangle pairs facing the same way",
                          where=[f"{k}: {v}" for k, v in zf.most_common()]))
        items.append(item("back_to_back_faces", sum(back.values()), severity="warning",
                          detail="coplanar overlapping triangles facing opposite ways (hidden faces)", where=[f"{k}: {v}" for k, v in back.most_common()]))
        floating, enclosed = _floating(data_with_names(data, names), touch, geo) if geo else ([], [])
        items.append(item("floating_parts", len(floating), detail="parts that touch nothing connected to the main part", where=floating))
        items.append(item("enclosed_parts", len(enclosed), severity="warning", detail="parts fully inside another part without touching it", where=enclosed))
    stats = {"objects": {n: d["stats"] for n, d in zip(names, data)},
             "totals": {k: sum(d["stats"][k] for d in data) for k in ("verts", "faces", "tris", "edges", "ngons", "islands")}}
    return build_report("mesh", items, stats=stats, meta=meta)


def motion_item(per_object_frames, has_actions):
    """Warn when an animated source never deforms on the sampled frames: the position check would then prove little."""
    if not has_actions:
        return item("motion", 0, severity="warning", detail="no actions in the source")
    moving = [n for n, frames in per_object_frames.items() if len({tuple(map(tuple, pts)) for pts in frames.values()}) > 1]
    return item("motion", 0 if moving else 1, severity="warning",
                detail="sampled frames where any mesh moves" if moving else "the source has actions but no mesh moves on the sampled frames",
                where=moving)


def data_with_names(data, names):
    return [dict(d, name=n) for d, n in zip(data, names)]


# ---------------------------------------------------------------- round trip
def _box_gap(p, lo, hi):
    return _length(tuple(max(lo[i] - p[i], 0.0, p[i] - hi[i]) for i in range(3)))


def nearest_candidates(source, target, slack=0.0, reach=math.inf, max_rings=4):
    """Per target point: (distance to the nearest source point, source indices within that distance + slack).
    A point further than `reach` from the source bounds gets (its distance to the bounds, []) without a search;
    a search that outgrows `max_rings` grid rings falls back to one exact linear scan."""
    lo, hi = _bounds(source)
    diag = _length(_sub(hi, lo)) or 1.0
    cell = max(diag / max(1.0, len(source) ** (1 / 3)), 1e-6)
    grid = _Grid(cell)
    for i, p in enumerate(source):
        grid.insert(i, p, p)
    out = []
    for p in target:
        gap = _box_gap(p, lo, hi)
        if gap > reach:
            out.append((gap, []))
            continue
        dist = {}
        for ring in range(max_rings + 1):
            r = ring * cell
            for i in grid.near(tuple(x - r for x in p), tuple(x + r for x in p)):
                if i not in dist:
                    dist[i] = _length(_sub(p, source[i]))
            if dist and min(dist.values()) + slack <= r:
                break
        else:
            dist = {i: _length(_sub(p, q)) for i, q in enumerate(source)}
        best = min(dist.values())
        out.append((best, sorted(i for i, d in dist.items() if d <= best + slack)))
    return out


def _non_finite(points):
    return next((i for i, p in enumerate(points) if not all(math.isfinite(float(x)) for x in p)), None)


def _assign(found, source_frames, target_frames, frames, tol):
    """Pick one source vertex per target vertex. A candidate is compatible when its motion over every sampled frame stays
    within tol of the target's (or is the closest one). A maximum one-to-one matching on compatible pairs covers as
    many source vertices as possible; leftover targets are seam splits and take their closest compatible source."""
    def cost(t, s):
        return max(_length(_sub(target_frames[f][t], source_frames[f][s])) for f in frames)

    compatible, best = [], []
    for t, (_d, cands) in enumerate(found):
        if len(cands) <= 1:
            compatible.append(list(cands))
            best.append(cands[0] if cands else None)
            continue
        costs = {s: cost(t, s) for s in cands}
        low = min(costs.values())
        ok = sorted((s for s in cands if costs[s] <= max(low, tol)), key=lambda s: (costs[s], s))
        compatible.append(ok)
        best.append(ok[0])
    match_s, match_t = {}, {}

    def augment(root):
        """Iterative Kuhn step: find a free source for root, re-seating earlier targets along the way."""
        reached, iters, stack = {}, {root: iter(compatible[root])}, [root]
        while stack:
            s = next(iters[stack[-1]], None)
            if s is None:
                stack.pop()
                continue
            if s in reached:
                continue
            reached[s] = stack[-1]
            if s not in match_s:
                while True:
                    t = reached[s]
                    prev = match_t.get(t)
                    match_s[s], match_t[t] = t, s
                    if t == root:
                        return
                    s = prev
            holder = match_s[s]
            iters.setdefault(holder, iter(compatible[holder]))
            stack.append(holder)

    for t, cands in enumerate(compatible):
        if cands and cands[0] not in match_s:
            match_s[cands[0]], match_t[t] = t, cands[0]
    for t, cands in enumerate(compatible):
        if cands and t not in match_t:
            augment(t)
    return [match_t.get(t, b) for t, b in enumerate(best)]


def compare_positions(source_frames, target_frames, tol):
    """Map target vertices to source vertices on the first frame, then measure every frame through that map.

    Exporters split vertices at seams and reorder them, so several target vertices may share one source vertex.
    Coincident source vertices are told apart by their motion over all sampled frames, then by use count, so an
    unchanged mesh maps one to one. Non-finite positions fail their frame; displaced imports fail without a search."""
    frames = sorted(source_frames)
    result = {"pass": False, "frames": 0, "tolerance": tol, "worst_frame": None, "max_error": None,
              "unmatched_source_verts": None, "displaced_target_verts": 0, "source_verts": None, "target_verts": None,
              "failed_frames": []}
    failed = result["failed_frames"]
    if not frames:
        failed.append({"frame": None, "error": "no frames sampled"})
        return result
    first = frames[0]
    source, target = source_frames[first], target_frames.get(first)
    result["source_verts"] = len(source)
    if not source or not target:
        failed.append({"frame": first, "error": "no vertices to compare"})
        return result
    result["target_verts"] = len(target)
    usable = []
    for frame in frames:
        src, tgt = source_frames[frame], target_frames.get(frame)
        if tgt is None or len(tgt) != len(target) or len(src) != len(source):
            failed.append({"frame": frame, "error": "frame missing or vertex count changed"})
            continue
        bad = [(side, _non_finite(pts)) for side, pts in (("source", src), ("target", tgt))]
        bad = [(side, v) for side, v in bad if v is not None]
        for side, vertex in bad:
            failed.append({"frame": frame, "side": side, "vertex": vertex, "error": "non-finite position"})
        if not bad:
            usable.append(frame)
    if first not in usable:
        result["failed_frames"] = failed[:WHERE_LIMIT]
        return result
    found = nearest_candidates(source, target, slack=tol, reach=tol)
    displaced = [d for d, cands in found if not cands]
    if displaced:
        result["displaced_target_verts"] = len(displaced)
        failed.append({"frame": first, "error": f"{len(displaced)} imported vertices lie outside the source bounds, up to {max(displaced):.6g} m"})

    mapping = _assign(found, source_frames, target_frames, usable, tol)
    result["unmatched_source_verts"] = len(source) - len({s for s in mapping if s is not None})
    worst, worst_frame = (max(displaced), first) if displaced else (0.0, None)
    for frame in usable:
        src, tgt = source_frames[frame], target_frames[frame]
        err, vertex = 0.0, None
        for ti, si in enumerate(mapping):
            if si is None:
                continue
            d = _length(_sub(tgt[ti], src[si]))
            if d > err:
                err, vertex = d, ti
        result["frames"] += 1
        if worst_frame is None or err > worst:
            worst, worst_frame = err, frame
        if err > tol:
            failed.append({"frame": frame, "max_error": err, "vertex": vertex})
    result["worst_frame"], result["max_error"] = worst_frame, worst if worst_frame is not None else None
    result["failed_frames"] = sorted(failed, key=lambda f: (f["frame"] is None, f["frame"] or 0))[:WHERE_LIMIT]
    result["pass"] = not failed and result["unmatched_source_verts"] == 0
    return result


def match_actions(source_names, imported_names):
    """Pair each source action with one imported action: exact names first, then FBX's 'Rig|Take|Name' renames,
    longest source name first so 'Z|Run' takes 'A|A|Z|Run' before 'Run' can."""
    remaining = set(imported_names)
    pairs = {}
    for name in sorted(source_names):
        if name in remaining:
            pairs[name] = name
            remaining.discard(name)
    for name in sorted((n for n in source_names if n not in pairs), key=lambda n: (-len(n), n)):
        cand = next((c for c in sorted(remaining) if c.endswith("|" + name)), None)
        if cand is not None:
            pairs[name] = cand
            remaining.discard(cand)
    return pairs


def compare_rig(source, imported, frame_tol=0.5):
    """Bones, actions and action frame ranges of the source scene against the re-imported file."""
    src_bones, imp_bones = Counter(source.get("bones") or []), Counter(imported.get("bones") or [])
    missing_bones = sorted((src_bones - imp_bones).elements())
    extra = sorted((imp_bones - src_bones).elements())
    items = [item("bones", len(missing_bones), detail=f"{sum(src_bones.values())} source bones, {sum(imp_bones.values())} imported; missing listed", where=missing_bones),
             item("extra_bones", len(extra), severity="warning", detail="bones the file adds (leaf or helper bones)", where=extra)]
    imp_actions = imported.get("actions") or {}
    src_actions = source.get("actions") or {}
    pairs = match_actions(src_actions, imp_actions)
    missing, ranges = [], []
    for name, (start, end) in sorted(src_actions.items()):
        match = pairs.get(name)
        if match is None:
            missing.append(name)
            continue
        istart, iend = imp_actions[match]
        if abs(istart - start) > frame_tol or abs(iend - end) > frame_tol:
            ranges.append(f"{name}: source {start:g}-{end:g}, imported {match} {istart:g}-{iend:g}")
    items.append(item("actions", len(missing), detail="source actions not found after import", where=missing))
    items.append(item("frame_range", len(ranges), detail=f"action frame ranges differ by more than {frame_tol:g}", where=ranges))
    return items
