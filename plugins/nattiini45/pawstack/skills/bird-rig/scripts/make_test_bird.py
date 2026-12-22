"""Procedural smoke-fixture bird for the bird-rig skill (original pawstack code).

Writes two small stylised GLBs built only from primitives, with one shared
basecolor texture so head-colour sampling and eyelid tinting have real data:

  <slug>_open.glb    open-wing T-pose (flight mesh)
  <slug>_closed.glb  wings folded flush to the body (idle/walk mesh)

Both share body, head, beak, eyes, legs, toes and tail, face -Y, stand on Z=0
and are about 0.55 m tall, so they exercise every landmark the rigger measures.
Use them to prove a Blender install and the whole pipeline before real meshes.

  blender -b --python-exit-code 1 --python scripts/make_test_bird.py -- \
    --out-dir <dir> [--slug testbird] [--defect none|far-island|no-mesh]

--defect plants a known fault so the rigger's checks can be shown failing:
  far-island  adds a stray cube 0.9 m behind the closed mesh (unbindable verts)
  no-mesh     writes a closed GLB that holds an empty object and no mesh
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

SWATCHES = {
    "body": (0.56, 0.59, 0.67),
    "breast": (0.62, 0.55, 0.62),
    "head": (0.24, 0.30, 0.38),
    "neck": (0.30, 0.52, 0.46),
    "beak": (0.14, 0.12, 0.11),
    "eye": (0.10, 0.06, 0.03),
    "wing": (0.66, 0.68, 0.74),
    "wingtip": (0.18, 0.19, 0.23),
    "tail": (0.42, 0.44, 0.52),
    "leg": (0.82, 0.36, 0.36),
}
GRID = 4
CELL = 32


class FixtureError(Exception):
    pass


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(
        prog="blender -b --python-exit-code 1 --python scripts/make_test_bird.py --",
        description="Write a procedural open-wing and closed-wing test bird as two GLBs.",
    )
    p.add_argument("--out-dir", required=True, type=Path, help="Directory for <slug>_open.glb and <slug>_closed.glb")
    p.add_argument("--slug", default="testbird", help="Filename slug (default: testbird)")
    p.add_argument("--defect", choices=("none", "far-island", "no-mesh"), default="none",
                   help="Plant a known fault in the closed mesh to prove the rigger fails loudly (default: none)")
    return p.parse_args(argv)


def swatch_uv(name):
    idx = list(SWATCHES).index(name)
    col, row = idx % GRID, idx // GRID
    return ((col + 0.5) / GRID, (row + 0.5) / GRID)


def make_texture(path: Path):
    size = GRID * CELL
    img = bpy.data.images.new("Fixture_BaseColor", width=size, height=size, alpha=False)
    px = [0.0] * (size * size * 4)
    for idx, rgb in enumerate(SWATCHES.values()):
        c0, r0 = (idx % GRID) * CELL, (idx // GRID) * CELL
        for y in range(r0, r0 + CELL):
            for x in range(c0, c0 + CELL):
                o = (y * size + x) * 4
                px[o:o + 4] = [rgb[0], rgb[1], rgb[2], 1.0]
    img.pixels = px
    img.filepath_raw = str(path)
    img.file_format = "PNG"
    img.save()
    return img


def make_material(img):
    mat = bpy.data.materials.new("Fixture_Bird_Mat")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.8
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


class Builder:
    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")

    def _paint(self, verts, part):
        u, v = swatch_uv(part)
        faces = {f for vert in verts for f in vert.link_faces}
        for f in faces:
            for loop in f.loops:
                loop[self.uv].uv = (u, v)

    def ellipsoid(self, center, radii, part, segs=(24, 16)):
        mat = Matrix.LocRotScale(Vector(center), None, Vector(radii))
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=segs[0], v_segments=segs[1], radius=1.0, matrix=mat)
        self._paint(res["verts"], part)

    def tube(self, p0, p1, r0, r1, part, segs=12, rings=8, cap_start=True):
        """Tapered tube with intermediate rings, so landmark slices and beak splits find vertices."""
        a, b = Vector(p0), Vector(p1)
        rot = Vector((0, 0, 1)).rotation_difference((b - a).normalized()).to_matrix()
        loops = []
        for i in range(rings + 1):
            k = i / rings
            c, r = a.lerp(b, k), r0 + (r1 - r0) * k
            loops.append([self.bm.verts.new(c + rot @ Vector((r * math.cos(2 * math.pi * j / segs),
                                                               r * math.sin(2 * math.pi * j / segs), 0.0)))
                          for j in range(segs)])
        for i in range(rings):
            for j in range(segs):
                j1 = (j + 1) % segs
                self.bm.faces.new((loops[i][j], loops[i][j1], loops[i + 1][j1], loops[i + 1][j]))
        caps = [self.bm.verts.new(b)] + ([self.bm.verts.new(a)] if cap_start else [])
        for j in range(segs):
            j1 = (j + 1) % segs
            self.bm.faces.new((caps[0], loops[-1][j], loops[-1][j1]))
            if cap_start:
                self.bm.faces.new((caps[1], loops[0][j1], loops[0][j]))
        self._paint([v for ring in loops for v in ring] + caps, part)

    def sheet(self, mapping, part_of, nu=16, nw=6):
        """Closed thin slab: unit coords (u span, w chord, t in -0.5..0.5 thickness) pass through mapping."""
        top = [[self.bm.verts.new(mapping(i / nu, j / nw, 0.5)) for j in range(nw + 1)] for i in range(nu + 1)]
        bot = [[self.bm.verts.new(mapping(i / nu, j / nw, -0.5)) for j in range(nw + 1)] for i in range(nu + 1)]
        new_faces = []
        for i in range(nu):
            for j in range(nw):
                part = part_of((i + 0.5) / nu, (j + 0.5) / nw)
                new_faces.append((self.bm.faces.new((top[i][j], top[i + 1][j], top[i + 1][j + 1], top[i][j + 1])), part))
                new_faces.append((self.bm.faces.new((bot[i][j], bot[i][j + 1], bot[i + 1][j + 1], bot[i + 1][j])), part))
        ring = [(i, 0) for i in range(nu)] + [(nu, j) for j in range(nw)] + \
               [(i, nw) for i in range(nu, 0, -1)] + [(0, j) for j in range(nw, 0, -1)]
        for k, (i0, j0) in enumerate(ring):
            i1, j1 = ring[(k + 1) % len(ring)]
            part = part_of(0.5 * (i0 + i1) / nu, 0.5 * (j0 + j1) / nw)
            new_faces.append((self.bm.faces.new((top[i0][j0], bot[i0][j0], bot[i1][j1], top[i1][j1])), part))
        for f, part in new_faces:
            su, sv = swatch_uv(part)
            for loop in f.loops:
                loop[self.uv].uv = (su, sv)

    def to_object(self, name, mat):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for poly in me.polygons:
            poly.use_smooth = True
        me.materials.append(mat)
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        return obj


BODY_C, BODY_R = (0.0, 0.02, 0.28), (0.085, 0.145, 0.115)


def body_x(y, z):
    q = 1.0 - ((y - BODY_C[1]) / BODY_R[1]) ** 2 - ((z - BODY_C[2]) / BODY_R[2]) ** 2
    return BODY_R[0] * math.sqrt(max(q, 0.0))


def build_common(b: Builder):
    b.ellipsoid(BODY_C, BODY_R, "body")
    b.ellipsoid((0.0, -0.065, 0.305), (0.074, 0.075, 0.090), "breast")
    b.ellipsoid((0.0, -0.072, 0.410), (0.044, 0.048, 0.078), "neck")
    b.ellipsoid((0.0, -0.090, 0.500), (0.050, 0.050, 0.050), "head", segs=(40, 28))
    b.tube((0.0, -0.131, 0.497), (0.0, -0.172, 0.489), 0.011, 0.002, "beak", segs=16, rings=12, cap_start=False)
    for sx in (1.0, -1.0):
        b.ellipsoid((sx * 0.042, -0.102, 0.517), (0.009, 0.009, 0.009), "eye", segs=(12, 8))
        b.tube((sx * 0.036, 0.004, 0.215), (sx * 0.036, 0.006, 0.140), 0.017, 0.011, "body")
        b.tube((sx * 0.036, 0.006, 0.142), (sx * 0.036, -0.004, 0.012), 0.0065, 0.0055, "leg", rings=16)
        ankle = (sx * 0.036, -0.004, 0.012)
        for dx in (-0.016, 0.0, 0.016):
            b.tube(ankle, (sx * (0.036 + dx), -0.052, 0.005), 0.0045, 0.0022, "leg", segs=8, rings=6)
        b.tube(ankle, (sx * 0.036, 0.030, 0.006), 0.0040, 0.0020, "leg", segs=8, rings=6)

    def tail(u, w, t):
        y = 0.115 + u * 0.185
        z = 0.235 - u * 0.115
        half = 0.028 + u * 0.022
        return ((w - 0.5) * 2.0 * half, y, z + t * 0.012)

    b.sheet(tail, lambda u, w: "tail", nu=8, nw=6)


def open_wing(sx):
    def m(u, w, t):
        x = sx * (0.055 + u * 0.395)
        chord = 0.150 - 0.070 * u - 0.035 * u ** 4
        y = -0.035 + 0.025 * u + w * chord
        thick = 0.018 * (1.0 - 0.6 * u) * (1.0 - 0.5 * w)
        return (x, y, 0.335 + 0.012 * u + t * thick)
    return m


def closed_wing(sx):
    def m(u, w, t):
        y = -0.050 + u * 0.270
        top = 0.365 - u * 0.120
        z = top - w * (0.120 * (1.0 - u) + 0.035)
        x = max(0.030, body_x(y, z)) + 0.008 + (t + 0.5) * 0.010
        return (sx * x, y, z)
    return m


def wing_part(u, w):
    return "wingtip" if u > 0.78 else "wing"


def export_glb(obj, path: Path):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True)
    if not path.is_file() or path.stat().st_size == 0:
        raise FixtureError(f"export wrote nothing: {path}")


def main():
    args = parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    tex_path = args.out_dir / "_fixture_basecolor.png"
    try:
        write_fixtures(args, make_material(make_texture(tex_path)))
    finally:
        tex_path.unlink(missing_ok=True)


def write_fixtures(args, mat):

    written = []
    for kind in ("open", "closed"):
        path = args.out_dir / f"{args.slug}_{kind}.glb"
        if kind == "closed" and args.defect == "no-mesh":
            for o in list(bpy.data.objects):
                bpy.data.objects.remove(o, do_unlink=True)
            empty = bpy.data.objects.new("NotABird", None)
            bpy.context.scene.collection.objects.link(empty)
            export_glb(empty, path)
            written.append((path, 0))
            continue
        b = Builder()
        build_common(b)
        for sx in (1.0, -1.0):
            b.sheet(open_wing(sx) if kind == "open" else closed_wing(sx), wing_part, nu=20, nw=6)
        if kind == "closed" and args.defect == "far-island":
            bmesh.ops.create_cube(b.bm, size=0.02, matrix=Matrix.Translation((0.0, 0.95, 0.30)))
        obj = b.to_object(f"Fixture_{kind}", mat)
        for o in list(bpy.data.objects):
            if o is not obj:
                bpy.data.objects.remove(o, do_unlink=True)
        export_glb(obj, path)
        written.append((path, len(obj.data.vertices)))
        bpy.data.objects.remove(obj, do_unlink=True)

    for path, nv in written:
        print(f"FIXTURE_OK {path} verts={nv} bytes={path.stat().st_size}")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:
        print(f"ERROR: make_test_bird failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        sys.exit(1)
