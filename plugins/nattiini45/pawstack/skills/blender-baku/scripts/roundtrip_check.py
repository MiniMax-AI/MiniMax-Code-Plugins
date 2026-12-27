# Adapted from blender-skills (MIT), github.com/EL4CTEO/blender-skills at 164b01d (skills/blender-export-pipelines/scripts/check_export.py) and blender-agent-studio (MIT), github.com/ifBars/blender-agent-studio at 3f4fc0a, plugins/blender-agent-studio/skills/blender-asset-validation (scripts/inspect_motion.py, references/quality-gates.md). Licence notice: NOTICE.md in this skill's folder.
"""Export -> re-import round trip with per-frame skinned vertex comparison, inside headless Blender.

  blender -b --factory-startup --python-exit-code 1 --python scripts/roundtrip_check.py -- \\
    --blend <asset.blend> [--format glb|fbx] [--out <new.glb>] [--file <delivered.glb|.fbx>]
    [--objects Body Hat] [--frames 1-24:4] [--tol 0.0001] [--frame-tol 0.5] [--report <out.json>]

Usually started through scripts/run_check.py. Samples the evaluated world-space vertices of
every mesh on each frame, records bones, actions and frame ranges, exports with Blender's
bundled glTF or FBX exporter (or takes --file), resets to an empty factory scene, imports
the file and compares the same frames. Exits 0 pass, 1 fail, 2 error (an exporter that is
not available is an error, not a pass).
"""

import os
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check_core as core

import bpy


def _helpers(scene):
    """Bone custom shapes and glTF importer helpers are editor gizmos, not delivered geometry."""
    shapes = {pb.custom_shape for ob in scene.objects if ob.type == "ARMATURE" for pb in ob.pose.bones if pb.custom_shape}
    return shapes | {ob for ob in scene.objects if any(c.name == "glTF_not_exported" for c in ob.users_collection)}


def _meshes(scene, names=None):
    layer = bpy.context.view_layer.objects
    if names:
        missing = [n for n in names if n not in layer or layer[n].type != "MESH"]
        if missing:
            raise ValueError(f"not mesh objects in the active view layer: {missing}")
        return [layer[n] for n in names]
    helpers = _helpers(scene)
    return sorted((ob for ob in layer if ob.type == "MESH" and ob not in helpers), key=lambda ob: ob.name)


def _positions(objects):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    out = {}
    for ob in objects:
        evaluated = ob.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        try:
            matrix = evaluated.matrix_world.copy()
            out[ob.name] = [tuple(matrix @ v.co) for v in mesh.vertices]
        finally:
            evaluated.to_mesh_clear()
    return out


def _sample(scene, objects, frames):
    per_object = {ob.name: {} for ob in objects}
    for frame in frames:
        scene.frame_set(frame)
        for name, pts in _positions(objects).items():
            per_object[name][frame] = pts
    return per_object


def _rig(scene):
    bones = sorted(b.name for ob in scene.objects if ob.type == "ARMATURE" for b in ob.data.bones if b.use_deform)
    actions = {a.name: [float(a.frame_range[0]), float(a.frame_range[1])] for a in bpy.data.actions if a.users}
    return {"bones": bones, "actions": actions}


def _export(fmt, path):
    if fmt == "glb":
        if "gltf" not in dir(bpy.ops.export_scene):
            raise RuntimeError("glTF exporter not available in this Blender")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_animations=True, export_skins=True)
    else:
        if "fbx" not in dir(bpy.ops.export_scene):
            raise RuntimeError("FBX exporter not available in this Blender")
        bpy.ops.export_scene.fbx(filepath=path, add_leaf_bones=False, bake_anim=True, use_mesh_modifiers=False)


def _import(fmt, path):
    if fmt == "glb":
        if "gltf" not in dir(bpy.ops.import_scene):
            raise RuntimeError("glTF importer not available in this Blender")
        bpy.ops.import_scene.gltf(filepath=path)
    else:
        if "fbx" not in dir(bpy.ops.import_scene):
            raise RuntimeError("FBX importer not available in this Blender")
        bpy.ops.import_scene.fbx(filepath=path)


def run(args, meta):
    source_blend = os.path.abspath(args.blend)
    if not os.path.isfile(source_blend):
        raise ValueError(f"no such .blend: {args.blend}")
    bpy.ops.wm.open_mainfile(filepath=source_blend)
    scene = bpy.context.scene
    frames = core.parse_frames(args.frames) if args.frames else list(range(scene.frame_start, scene.frame_end + 1))
    fps = (scene.render.fps, scene.render.fps_base)
    objects = _meshes(scene, args.objects)
    if not objects:
        raise ValueError("no mesh objects to compare")
    names = [ob.name for ob in objects]
    source = _sample(scene, objects, frames)
    source_rig = _rig(scene)
    scene.frame_set(frames[0])
    with tempfile.TemporaryDirectory(prefix="pawstack-roundtrip-") as tmp:
        if args.file:
            path = os.path.abspath(args.file)
            if not os.path.isfile(path) or not os.path.getsize(path):
                raise ValueError(f"missing or empty file: {args.file}")
        else:
            path = os.path.abspath(args.out) if args.out else os.path.join(tmp, f"roundtrip.{args.format}")
            if args.out and os.path.exists(path):
                raise ValueError(f"--out already exists: {args.out}")
            _export(args.format, path)
        meta.update({"file": path, "format": args.format, "bytes": os.path.getsize(path), "frames": [frames[0], frames[-1], len(frames)]})
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.fps, scene.render.fps_base = fps
        _import(args.format, path)
        imported_rig = _rig(scene)
        layer = bpy.context.view_layer.objects
        present = [n for n in names if n in layer and layer[n].type == "MESH"]
        target = _sample(scene, [layer[n] for n in present], frames)
    items = [core.item("objects", len(names) - len(present), detail="source meshes missing after import",
                       where=[n for n in names if n not in present])]
    per_object = {n: core.compare_positions(source[n], target[n], args.tol) for n in present}
    bad = [f"{n}: max {r['max_error']:.3g} at frame {r['worst_frame']}, unmatched {r['unmatched_source_verts']}"
           if r["max_error"] is not None else f"{n}: {r['failed_frames'][:1]}" for n, r in per_object.items() if not r["pass"]]
    items.append(core.item("positions", len(bad), detail=f"evaluated vertex positions within {args.tol:g} on every sampled frame", where=bad))
    items += core.compare_rig(source_rig, imported_rig, frame_tol=args.frame_tol)
    items.append(core.motion_item(source, has_actions=bool(source_rig["actions"])))
    stats = {"source": {"meshes": names, "verts": {n: len(source[n][frames[0]]) for n in names}, **source_rig},
             "imported": {"meshes": present, "verts": {n: len(target[n][frames[0]]) for n in present}, **imported_rig}}
    report = core.build_report("roundtrip", items, stats=stats, meta=meta)
    measured = [(r["max_error"], n, r["worst_frame"]) for n, r in per_object.items() if r["max_error"] is not None]
    worst = max(measured, default=(None, None, None))
    report["positions"] = {"pass": all(r["pass"] for r in per_object.values()) and bool(present), "tolerance": args.tol,
                           "frames": min((r["frames"] for r in per_object.values()), default=0),
                           "max_error": worst[0], "worst_object": worst[1], "worst_frame": worst[2]}
    report["positions_by_object"] = per_object
    return report


def main(argv):
    meta = {"blender": bpy.app.version_string, "online_access": bool(getattr(bpy.app, "online_access", False))}
    report_path = None
    try:
        args = core.parse_roundtrip_args(argv)
        report_path = args.report
        meta["input"] = os.path.abspath(args.blend)
        report = run(args, meta)
    except Exception as exc:  # every failure becomes an error report with exit 2
        report = core.error_report("roundtrip", f"{type(exc).__name__}: {exc}", meta)
    return core.finish(report, report_path)


if __name__ == "__main__":
    sys.exit(main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []))
