# Adapted from blender-skills (MIT), github.com/EL4CTEO/blender-skills at 164b01d (skills/blender-asset-qa/scripts/qa_check.py, skills/blender-game-optimization/scripts/mesh_stats.py) and blender-agent-studio (MIT), github.com/ifBars/blender-agent-studio at 3f4fc0a, plugins/blender-agent-studio/skills/blender-asset-validation (scripts/inspect_asset.py). Licence notice: NOTICE.md in this skill's folder.
"""Mesh faults and stats for one asset, inside headless Blender (bpy side only).

  blender -b --factory-startup --python-exit-code 1 --python scripts/mesh_check.py -- \\
    --blend <asset.blend> [--objects Body Hat] [--report <out.json>] [--eps 0.001] [--contact-tol 0.002]
    [--max-uv-overlap 5] [--max-influences 4] [--max-tris 100000] [--watertight]

Usually started through scripts/run_check.py. Reads the evaluated meshes in world space
with every armature in its rest pose, hands plain lists to check_core.mesh_report and
writes the report (stdout when --report is not given). Exits 0 pass, 1 fail, 2 error.
"""

import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_core as core

import bpy


def _rest_pose():
    armatures = [ob for ob in bpy.context.scene.objects if ob.type == "ARMATURE"]
    saved = [(ob.data, ob.data.pose_position) for ob in armatures]
    for data, _position in saved:
        data.pose_position = "REST"
    bpy.context.view_layer.update()
    return saved


def _helpers():
    """Bone custom shapes and glTF importer helpers are editor gizmos, not delivered geometry."""
    shapes = {pb.custom_shape for ob in bpy.context.scene.objects if ob.type == "ARMATURE" for pb in ob.pose.bones if pb.custom_shape}
    return shapes | {ob for ob in bpy.context.scene.objects if any(c.name == "glTF_not_exported" for c in ob.users_collection)}


def _targets(names):
    layer = bpy.context.view_layer.objects
    if names:
        missing = [n for n in names if n not in layer or layer[n].type != "MESH"]
        if missing:
            raise ValueError(f"not mesh objects in the active view layer: {missing}")
        return [layer[n] for n in names]
    helpers = _helpers()
    return sorted((ob for ob in layer if ob.type == "MESH" and ob not in helpers), key=lambda ob: ob.name)


def _deform_weights(ob):
    mod = next((m for m in ob.modifiers if m.type == "ARMATURE" and m.object and m.show_viewport), None)
    if mod is None or not mod.use_vertex_groups:
        return False, None
    deform = {b.name for b in mod.object.data.bones if b.use_deform}
    groups = {g.index for g in ob.vertex_groups if g.name in deform}
    return True, [[g.weight for g in v.groups if g.group in groups and g.weight > 1e-4] for v in ob.data.vertices]


def extract(ob):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = ob.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    try:
        matrix = ob.matrix_world.copy()
        verts = [list(matrix @ v.co) for v in mesh.vertices]
        faces = [list(p.vertices) for p in mesh.polygons]
        mesh.calc_loop_triangles()
        tris = [[*lt.vertices, lt.polygon_index] for lt in mesh.loop_triangles]
        uvs = None
        if mesh.uv_layers.active:
            data = mesh.uv_layers.active.data
            uvs = [[list(data[i].uv) for i in p.loop_indices] for p in mesh.polygons]
        if matrix.determinant() < 0:
            faces = [list(reversed(f)) for f in faces]
            uvs = [list(reversed(u)) for u in uvs] if uvs else uvs
            tris = [[a, c, b, fi] for a, b, c, fi in tris]
        edges = [list(e.vertices) for e in mesh.edges]
        uv_maps = len(mesh.uv_layers)
        face_materials = [p.material_index for p in mesh.polygons]
    finally:
        evaluated.to_mesh_clear()
    skinned, weights = _deform_weights(ob)
    return {"name": ob.name, "verts": verts, "faces": faces, "tris": tris, "edges": edges, "uvs": uvs, "uv_maps": uv_maps,
            "scale": list(ob.scale), "transform": [*ob.location, *ob.rotation_euler, *ob.scale],
            "face_materials": face_materials, "slots": [s.material is not None for s in ob.material_slots],
            "skinned": skinned, "weights": weights, "materials": len(ob.material_slots)}


def main(argv):
    meta = {"blender": bpy.app.version_string, "online_access": bool(getattr(bpy.app, "online_access", False))}
    report_path = None
    try:
        args = core.parse_mesh_args(argv)
        report_path = args.report
        meta["input"] = os.path.abspath(args.blend)
        if not os.path.isfile(args.blend):
            raise ValueError(f"no such .blend: {args.blend}")
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(args.blend))
        saved = _rest_pose()
        try:
            objects = [extract(ob) for ob in _targets(args.objects)]
        finally:
            for data, position in saved:
                data.pose_position = position
        opts = core.mesh_options(eps=args.eps, contact_tol=args.contact_tol, max_uv_overlap=args.max_uv_overlap,
                                 max_influences=args.max_influences, max_tris=args.max_tris, watertight=args.watertight)
        report = core.mesh_report(objects, opts, meta=meta)
    except Exception as exc:  # every failure becomes an error report with exit 2
        report = core.error_report("mesh", f"{type(exc).__name__}: {exc}", meta)
    return core.finish(report, report_path)


if __name__ == "__main__":
    sys.exit(main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []))
