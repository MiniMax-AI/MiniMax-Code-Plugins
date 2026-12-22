"""Small rigged test asset for the blender-baku checks (original pawstack code).

Writes one .blend holding a 3-bone armature "TestRig", a skinned closed tube "Body"
(13 rings of 12 vertices, capped), a skinned "Hat" box that sinks into the tube's top
cap, one material and non-overlapping UVs per mesh, explicit vertex weights (at most
two influences per vertex) and one action "Wave" over frames 1-24 at 24 fps.

  blender -b --factory-startup --python-exit-code 1 --python scripts/make_test_asset.py -- \\
    --out <dir>/asset.blend [--defect none|flipped-normal|missing-uv|unweighted-vertex|floating-part|z-fighting|zero-area-face]

--defect plants one known fault so the checks can be shown failing:
  flipped-normal     one Body side face reversed (inconsistent winding)
  missing-uv         Hat has no UV map
  unweighted-vertex  one Body vertex loses every deform weight
  floating-part      Hat gains a separate box 0.5 m to the side, touching nothing
  z-fighting         Hat gains a second copy of its top face 0.0001 m above it
  zero-area-face     Body gains a triangle whose three corners coincide
Exit status: 0 written, 2 usage error or a file already at --out.
"""

from __future__ import annotations

import argparse
import math
import os
import sys

import bpy

DEFECTS = ("none", "flipped-normal", "missing-uv", "unweighted-vertex", "floating-part", "z-fighting", "zero-area-face")
RINGS, SIDES, HEIGHT, RADIUS = 13, 12, 1.2, 0.15
BONES = (("Root", 0.0, 0.4), ("Mid", 0.4, 0.8), ("Tip", 0.8, 1.2))


def tube():
    verts = [(RADIUS * math.cos(2 * math.pi * j / SIDES), RADIUS * math.sin(2 * math.pi * j / SIDES), HEIGHT * i / (RINGS - 1))
             for i in range(RINGS) for j in range(SIDES)]
    bottom, top = len(verts), len(verts) + 1
    verts += [(0.0, 0.0, 0.0), (0.0, 0.0, HEIGHT)]
    faces, uvs = [], []
    for i in range(RINGS - 1):
        for j in range(SIDES):
            a, b = i * SIDES + j, i * SIDES + (j + 1) % SIDES
            faces.append((a, b, b + SIDES, a + SIDES))
            u0, u1, v0, v1 = j / SIDES, (j + 1) / SIDES, 0.6 * i / (RINGS - 1), 0.6 * (i + 1) / (RINGS - 1)
            uvs.append(((u0, v0), (u1, v0), (u1, v1), (u0, v1)))

    def disc(cx, j):
        a = 2 * math.pi * j / SIDES
        return (cx + 0.14 * math.cos(a), 0.8 + 0.14 * math.sin(a))

    for j in range(SIDES):
        k = (j + 1) % SIDES
        faces.append((bottom, k, j))
        uvs.append(((0.2, 0.8), disc(0.2, k), disc(0.2, j)))
        top0 = (RINGS - 1) * SIDES
        faces.append((top, top0 + j, top0 + k))
        uvs.append(((0.6, 0.8), disc(0.6, j), disc(0.6, k)))
    return verts, faces, uvs


def box(cx, cy, z0, half, height):
    verts = [(cx + sx * half, cy + sy * half, z0 + sz * height) for sz in (0, 1) for sy in (-1, 1) for sx in (-1, 1)]
    faces = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (1, 3, 7, 5), (3, 2, 6, 7), (2, 0, 4, 6)]
    return verts, faces


def build_mesh(name, verts, faces, uvs):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    if uvs is not None:
        layer = me.uv_layers.new(name="UVMap")
        for poly, corners in zip(me.polygons, uvs):
            for loop_index, uv in zip(poly.loop_indices, corners):
                layer.data[loop_index].uv = uv
    material = bpy.data.materials.new(f"{name}Mat")
    material.diffuse_color = (0.8, 0.55, 0.3, 1.0) if name == "Body" else (0.2, 0.3, 0.7, 1.0)
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def box_uvs(n, column):
    out = []
    for f in range(n):
        u0, v0 = 0.85 + 0.07 * (f % 2), 0.05 + 0.15 * (f // 2) + 0.5 * column
        out.append(((u0, v0), (u0 + 0.06, v0), (u0 + 0.06, v0 + 0.1), (u0, v0 + 0.1)))
    return out


def weights_for(z):
    centres = [(name, (lo + hi) / 2) for name, lo, hi in BONES]
    if z <= centres[0][1]:
        return {centres[0][0]: 1.0}
    if z >= centres[-1][1]:
        return {centres[-1][0]: 1.0}
    for (a, za), (b, zb) in zip(centres, centres[1:]):
        if za <= z <= zb:
            t = (z - za) / (zb - za)
            return {a: 1.0 - t, b: t}
    raise AssertionError(z)


def skin(ob, rig, weights):
    groups = {name: ob.vertex_groups.new(name=name) for name, _lo, _hi in BONES}
    for index, table in enumerate(weights):
        for name, w in table.items():
            if w > 0:
                groups[name].add([index], w, "REPLACE")
    mod = ob.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    ob.parent = rig


def main(argv):
    p = argparse.ArgumentParser(prog="make_test_asset.py", description="Write the blender-baku test asset.")
    p.add_argument("--out", required=True, help="new .blend path (must not exist)")
    p.add_argument("--defect", choices=DEFECTS, default="none")
    try:
        args = p.parse_args(argv)
    except SystemExit:
        return 2
    out = os.path.abspath(args.out)
    if os.path.exists(out):
        print(f"error: {out} already exists; pick a new path", file=sys.stderr)
        return 2
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps, scene.render.fps_base = 24, 1.0
    scene.frame_start, scene.frame_end = 1, 24

    arm = bpy.data.armatures.new("TestRig")
    rig = bpy.data.objects.new("TestRig", arm)
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    parent = None
    for name, lo, hi in BONES:
        bone = arm.edit_bones.new(name)
        bone.head, bone.tail = (0.0, 0.0, lo), (0.0, 0.0, hi)
        if parent is not None:
            bone.parent, bone.use_connect = parent, True
        parent = bone
    bpy.ops.object.mode_set(mode="OBJECT")

    verts, faces, uvs = tube()
    if args.defect == "flipped-normal":
        faces[5] = tuple(reversed(faces[5]))
        uvs[5] = tuple(reversed(uvs[5]))
    if args.defect == "zero-area-face":
        verts.append(verts[0])
        verts.append(verts[0])
        verts.append(verts[0])
        n = len(verts)
        faces.append((n - 3, n - 2, n - 1))
        uvs.append(((0.95, 0.95), (0.97, 0.95), (0.96, 0.97)))
    body = build_mesh("Body", verts, faces, uvs)
    table = [weights_for(v[2]) for v in verts]
    if args.defect == "unweighted-vertex":
        table[SIDES * 6] = {}
    skin(body, rig, table)

    hverts, hfaces = box(0.0, 0.0, 1.15, 0.12, 0.2)
    huvs = box_uvs(len(hfaces), 0)
    if args.defect == "floating-part":
        extra_v, extra_f = box(0.5, 0.0, 0.6, 0.05, 0.1)
        base = len(hverts)
        hverts += extra_v
        hfaces += [tuple(base + i for i in f) for f in extra_f]
        huvs += box_uvs(len(extra_f), 1)
    if args.defect == "z-fighting":
        top = hfaces[1]
        base = len(hverts)
        hverts += [(x, y, z + 0.0001) for x, y, z in (hverts[i] for i in top)]
        hfaces.append(tuple(base + i for i in range(4)))
        huvs.append(((0.7, 0.05), (0.76, 0.05), (0.76, 0.15), (0.7, 0.15)))
    hat = build_mesh("Hat", hverts, hfaces, None if args.defect == "missing-uv" else huvs)
    skin(hat, rig, [{"Tip": 1.0}] * len(hverts))

    action = bpy.data.actions.new("Wave")
    rig.animation_data_create().action = action
    for frame, mid, tip in ((1, 0.0, 0.0), (12, 30.0, -45.0), (24, 0.0, 0.0)):
        for name, angle in (("Mid", mid), ("Tip", tip)):
            pb = rig.pose.bones[name]
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = (math.radians(angle), 0.0, 0.0)
            pb.keyframe_insert("rotation_euler", frame=frame)
    scene.frame_set(1)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=out, check_existing=False)
    print(f"wrote {out} (defect: {args.defect})")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []))
