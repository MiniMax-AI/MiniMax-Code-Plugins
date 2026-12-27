# Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird/scripts/rig_bird_blender.py. Licence notice: NOTICE.md in this skill's folder.
"""
Dual-mesh bird auto-rigger for the bird-rig skill (Blender 4.0+).

Imports an open-wing flight mesh and a closed-wing idle mesh, aligns them at the
feet, measures species landmarks, builds the shared 52-bone Bird_Rig, keys six
actions, binds both meshes (zero unweighted vertices, rigid cranium, split
beak, eyelid shells, inner mouth), stages the demo scene, saves
<slug>_rigged.blend and renders seven motion-blur-off critique sheets.

  blender -b --python-exit-code 1 --python scripts/rig_bird_blender.py -- \\
    --open-glb <open.glb> --closed-glb <closed.glb> --out-dir <dir> --slug <slug>

Exit status is nonzero, with an "ERROR:" line on stderr, when an input is missing
or empty, a mesh has vertices no bone can reach, a weight check fails, the
skeleton is not 52/47 bones, or a render writes no file (EEVEE on Linux needs
a display: run under xvfb-run -a when there is none).
"""

from __future__ import annotations

import argparse
import bmesh
import bpy
import importlib.util
import json
import math
from math import atan2, cos, degrees, hypot, radians, sin
from mathutils import Vector
import numpy as np
from pathlib import Path
import sys
import time


DEMO_END_FRAME = 396  # 16.5s @ 24 fps
BONE_TOTAL, BONE_DEFORM = 52, 47
SIX_ACTIONS = ("Bird_Idle", "Bird_Walk", "Bird_Fly", "Bird_Land", "Bird_Eat", "Bird_Walk_And_Fly")
FALLBACKS: list[str] = []


class RigError(Exception):
    """A check failed; main() turns it into a nonzero exit."""


def note_fallback(msg: str) -> None:
    FALLBACKS.append(msg)
    print(f"  [warn] landmark fallback: {msg}")


def set_eevee(scene) -> None:
    items = scene.render.bl_rna.properties["engine"].enum_items.keys()
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        if eng in items:
            scene.render.engine = eng
            return
    raise RigError(f"no EEVEE engine in this Blender build (engines: {list(items)})")


def vse_strips(scene):
    ed = scene.sequence_editor
    return ed.strips if hasattr(ed, "strips") else ed.sequences


def require_file(path: Path | None, label: str) -> None:
    if path is None:
        return
    if not path.is_file():
        raise RigError(f"{label} not found: {path}")
    if path.stat().st_size == 0:
        raise RigError(f"{label} is empty (0 bytes): {path}")


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser(
        prog="blender -b --python-exit-code 1 --python scripts/rig_bird_blender.py --",
        description="Dual-mesh bird auto-rigger: 52-bone Bird_Rig, six actions, critique sheets.",
    )
    p.add_argument("--open-glb", required=True, type=Path, help="Open-wing T-pose flight mesh (.glb/.gltf/.fbx/.obj)")
    p.add_argument("--closed-glb", required=True, type=Path, help="Closed-wing idle/walk mesh (.glb/.gltf/.fbx/.obj)")
    p.add_argument("--out-dir", required=True, type=Path, help="Output directory")
    p.add_argument("--slug", default="bird", help="Asset filename slug (default: bird)")
    p.add_argument("--height", type=float, default=0.5517, help="Normalized standing crown height in meters (default: 0.5517)")
    p.add_argument("--rotate-open-z", type=float, default=0.0, help="Extra Z rotation (deg) for the open mesh; pass 180 if it faces +Y and the auto-flip missed")
    p.add_argument("--rotate-closed-z", type=float, default=0.0, help="Extra Z rotation (deg) for the closed mesh; pass 180 if it faces +Y and the auto-flip missed")
    p.add_argument("--audio-json", type=Path, default=None, help="Optional audio_analysis.json from analyze_audio.py")
    p.add_argument("--coo-audio", type=Path, default=None, help="Optional bird call/coo audio (.mp3/.wav)")
    p.add_argument("--flap-audio", type=Path, default=None, help="Optional wing-flap/takeoff audio (.mp3/.wav)")
    p.add_argument("--custom-anim-script", type=Path, default=None, help="Optional trusted Python file defining build_custom_actions(arm, ctx); it runs inside Blender")
    p.add_argument("--demo-action", default="Bird_Walk_And_Fly", help="Active demo action saved on Bird_Rig")
    p.add_argument("--eye-offset", default="0,0,0", help="Optional fine eye center offset dx,dy,dz in meters")
    p.add_argument("--eye-scale", type=float, default=1.0, help="Optional eyelid radius multiplier (default: 1.0)")
    p.add_argument("--lid-color", default=None, help="Optional override linear RGB for eyelids as r,g,b (auto-sampled if omitted)")
    p.add_argument("--max-bind-distance", type=float, default=0.30,
                   help="Fail when an unweighted vertex lies farther than this (x model scale, ~metres at default height) from every deform bone (default: 0.30)")
    p.add_argument("--min-verts", type=int, default=200, help="Fail when an imported mesh has fewer vertices (default: 200)")
    p.add_argument("--skip-critiques", action="store_true", help="Skip rendering the 7 critique sheets")
    return p.parse_args(argv)


def import_mesh(path: Path, name: str) -> bpy.types.Object:
    before = set(bpy.data.objects)
    ext = path.suffix.lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path))
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=str(path))
    else:
        raise RigError(f"unsupported 3D format {ext!r} (use .glb/.gltf/.fbx/.obj): {path}")
    new_objs = [o for o in (set(bpy.data.objects) - before) if o.type == 'MESH' and len(o.data.vertices) > 0]
    if not new_objs:
        raise RigError(f"no mesh with vertices found in {path}")
    if len(new_objs) > 1:
        bpy.ops.object.select_all(action='DESELECT')
        for o in new_objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = new_objs[0]
        bpy.ops.object.join()
    obj = new_objs[0]
    obj.name = name
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for extra in list(set(bpy.data.objects) - before):
        if extra != obj and extra.type != 'MESH':
            bpy.data.objects.remove(extra, do_unlink=True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def check_mesh(obj, min_verts: int) -> None:
    n = len(obj.data.vertices)
    if n < min_verts:
        raise RigError(f"{obj.name} has {n} vertices (< --min-verts {min_verts}); is this the right file?")
    cos = get_mesh_coords(obj)
    if not np.all(np.isfinite(cos)):
        raise RigError(f"{obj.name} has non-finite vertex coordinates")
    ext = cos.max(axis=0) - cos.min(axis=0)
    if float(ext[2]) <= 1e-6:
        raise RigError(f"{obj.name} is flat in Z (height {float(ext[2]):.3g}); expected an upright bird, Z up")


def get_mesh_coords(obj: bpy.types.Object) -> np.ndarray:
    me = obj.data
    n = len(me.vertices)
    cos = np.empty(n * 3, dtype=np.float32)
    me.vertices.foreach_get("co", cos)
    return cos.reshape((n, 3))


def measure_head_beak_eye(cos: np.ndarray, target_h: float, S: float, eye_offset: Vector, eye_scale: float) -> dict:
    """Measure exact beak tip, skull-to-beak junction, curved bill profile, and left/right eye sockets.

    Uses width-normalized skull proportions (0.50 & 0.62 of `max_skull_half_w`) so both narrow-skulled
    short-billed birds (pigeons, finches) and wide-skulled heavy-billed birds (crows, eagles, parrots)
    land their eyelids dead-center on the real eyeballs and split their beak along the true commissure.
    """
    upper = cos[cos[:, 2] > 0.72 * target_h]
    beak_tip_y = float(upper[:, 1].min())
    tip_pts = upper[upper[:, 1] < beak_tip_y + 0.008 * S]
    beak_tip_z = float(tip_pts[:, 2].mean()) if len(tip_pts) else 0.85 * target_h
    tip_z_min = float(tip_pts[:, 2].min()) if len(tip_pts) else beak_tip_z - 0.008 * S
    tip_z_max = float(tip_pts[:, 2].max()) if len(tip_pts) else beak_tip_z + 0.008 * S

    # Measure cranium width strictly near the UPPER head (z > 0.90*H, excluding wide neck/shoulders!)
    cranium = cos[cos[:, 2] > 0.90 * target_h]
    if not len(cranium):
        note_fallback("no cranium vertices above 0.90*H")
    max_skull_half_w = float(np.percentile(np.abs(cranium[:, 0]), 99.5)) if len(cranium) else 0.044 * S
    max_skull_half_w = max(0.036 * S, min(0.070 * S, max_skull_half_w))

    # Scan backward (+Y) from beak tip for mouth gape corner (|X| > 0.028*S, universal beak-to-face step)
    beak_base_y = beak_tip_y + 0.055 * S
    for y0 in np.linspace(beak_tip_y, beak_tip_y + 0.17 * S, 48):
        m = (cos[:, 2] > 0.78 * target_h) & (np.abs(cos[:, 1] - y0) < 0.004 * S)
        if np.any(m) and float(np.percentile(np.abs(cos[m, 0]), 99)) > 0.028 * S:
            beak_base_y = float(y0)
            break
    else:
        note_fallback("beak-to-face step not found; beak base set 55 mm behind tip")

    bill_len = max(0.035 * S, beak_base_y - beak_tip_y)

    # Sample curved bill cross-section profile (y, z_min, z_max) from beak tip to beak_base_y
    bill_profile = []
    for y0 in np.linspace(beak_tip_y + 0.004 * S, beak_base_y, 16):
        m = (cos[:, 2] > 0.76 * target_h) & (np.abs(cos[:, 1] - y0) < 0.006 * S) & (np.abs(cos[:, 0]) < 0.55 * max_skull_half_w)
        if np.any(m):
            bill_profile.append((float(y0), float(cos[m, 2].min()), float(cos[m, 2].max())))

    # Measure beak Z bounds just forward of beak_base_y (clean bill cross-section, before chin drops)
    y_qbase = beak_base_y - 0.012 * S
    m_base = (cos[:, 2] > 0.76 * target_h) & (np.abs(cos[:, 1] - y_qbase) < 0.008 * S) & (np.abs(cos[:, 0]) < 0.55 * max_skull_half_w)
    if np.any(m_base):
        base_z_min = float(cos[m_base, 2].min())
        base_z_max = float(cos[m_base, 2].max())
        base_half_w = float(np.abs(cos[m_base, 0]).max())
    else:
        base_z_min, base_z_max, base_half_w = beak_tip_z - 0.010 * S, beak_tip_z + 0.025 * S, 0.016 * S

    # Universal avian eye position: ~29mm*S behind beak_base_y, strictly inside upper orbital band [0.928..0.950]*H!
    eye_y = beak_base_y + 0.029 * S
    best_z, best_x = 0.938 * target_h, 0.036 * S
    for z0 in np.linspace(0.926 * target_h, 0.952 * target_h, 11):
        m = (cos[:, 0] > 0.015 * S) & (np.abs(cos[:, 1] - eye_y) < 0.008 * S) & (np.abs(cos[:, 2] - z0) < 0.004 * S)
        if np.any(m):
            xm = float(np.percentile(cos[m, 0], 99))
            if xm > best_x:
                best_x, best_z = xm, float(z0)
    eye_z = max(0.928 * target_h, min(0.948 * target_h, best_z))

    m_el = (cos[:, 0] > 0.015 * S) & (np.abs(cos[:, 1] - eye_y) < 0.010 * S) & (np.abs(cos[:, 2] - eye_z) < 0.008 * S)
    m_er = (cos[:, 0] < -0.015 * S) & (np.abs(cos[:, 1] - eye_y) < 0.010 * S) & (np.abs(cos[:, 2] - eye_z) < 0.008 * S)
    if not (np.any(m_el) and np.any(m_er)):
        note_fallback("eye surface not found on one or both sides; default eye apex used")
    apex_l = float(np.percentile(cos[m_el, 0], 99.5)) if np.any(m_el) else 0.039 * S
    apex_r = float(np.percentile(-cos[m_er, 0], 99.5)) if np.any(m_er) else 0.039 * S

    r_xz = 0.0128 * S * eye_scale
    r_y = 0.0142 * S * eye_scale
    ec_l = Vector((apex_l + 0.0010 * S - r_xz, eye_y, eye_z)) + eye_offset
    ec_r = Vector((-(apex_r + 0.0010 * S - r_xz), eye_y, eye_z - 0.0003 * S)) + Vector((-eye_offset.x, eye_offset.y, eye_offset.z))

    # Mouth seam Z at base and tip (~43% up from bill bottom gives a realistic thick lower mandible)
    seam_base_z = base_z_min + 0.43 * (base_z_max - base_z_min)
    seam_tip_z = tip_z_min + 0.43 * (tip_z_max - tip_z_min)

    return {
        "beak_tip_y": beak_tip_y,
        "beak_tip_z": beak_tip_z,
        "beak_base_y": beak_base_y,
        "max_skull_half_w": max_skull_half_w,
        "bill_len": bill_len,
        "bill_profile": bill_profile,
        "base_z_min": base_z_min,
        "base_z_max": base_z_max,
        "base_half_w": base_half_w,
        "tip_z_min": tip_z_min,
        "tip_z_max": tip_z_max,
        "seam_base_z": seam_base_z,
        "seam_tip_z": seam_tip_z,
        "eye_y": eye_y,
        "eye_z": eye_z,
        "eye_center_l": ec_l,
        "eye_center_r": ec_r,
        "eye_r_xz": r_xz,
        "eye_r_y": r_y,
        "head_center_y": beak_base_y + 0.055 * S,
    }


def normalize_and_align_meshes(bird_fly: bpy.types.Object, bird_idle: bpy.types.Object, target_h: float, rot_open_z: float, rot_closed_z: float, eye_offset: Vector, eye_scale: float) -> dict:
    """Normalize both meshes to standing crown height `target_h`, Z_min=0, X=0, facing -Y,
    and align Bird_Mesh_Idle's FOOT CENTROID Y directly onto Bird_Mesh_Fly's foot centroid!
    """
    S = target_h / 0.551727

    def prep(obj, rot_z_deg):
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        if abs(rot_z_deg) > 1e-4:
            obj.rotation_euler = (0.0, 0.0, radians(rot_z_deg))
            bpy.ops.object.transform_apply(rotation=True)
        cos = get_mesh_coords(obj)
        z_min, z_max = float(cos[:, 2].min()), float(cos[:, 2].max())
        h = max(z_max - z_min, 1e-5)
        if abs(rot_z_deg) < 1e-4:
            head_y = float(cos[cos[:, 2] > z_min + 0.78 * h, 1].mean())
            low_y = float(cos[cos[:, 2] < z_min + 0.40 * h, 1].mean())
            if head_y > low_y + 0.04 * h:
                print(f"  [{obj.name}] Auto-flipped 180 deg around Z so bird faces -Y.")
                obj.rotation_euler = (0.0, 0.0, radians(180.0))
                bpy.ops.object.transform_apply(rotation=True)
                cos = get_mesh_coords(obj)
                z_min, z_max = float(cos[:, 2].min()), float(cos[:, 2].max())
                h = max(z_max - z_min, 1e-5)

        sc = target_h / h
        obj.scale = (sc, sc, sc)
        bpy.ops.object.transform_apply(scale=True)
        cos = get_mesh_coords(obj)
        z0 = float(cos[:, 2].min())
        cx = 0.5 * (float(cos[:, 0].min()) + float(cos[:, 0].max()))
        obj.location = (-cx, 0.0, -z0)
        bpy.ops.object.transform_apply(location=True)

    prep(bird_fly, rot_open_z)
    prep(bird_idle, rot_closed_z)

    # Center Bird_Mesh_Fly Y symmetrically around 0
    c_fly = get_mesh_coords(bird_fly)
    fly_mid_y = 0.5 * (float(c_fly[:, 1].min()) + float(c_fly[:, 1].max()))
    bpy.ops.object.select_all(action='DESELECT')
    bird_fly.select_set(True); bpy.context.view_layer.objects.active = bird_fly
    bird_fly.location = (0.0, -fly_mid_y, 0.0)
    bpy.ops.object.transform_apply(location=True)
    c_fly = get_mesh_coords(bird_fly)

    # Align Bird_Mesh_Idle to Bird_Mesh_Fly by FOOT CENTROID Y (keeps legs, ankles, and ground contact locked!)
    c_idle = get_mesh_coords(bird_idle)
    mf_fly = (c_fly[:, 2] < 0.028 * S) & (np.abs(c_fly[:, 0]) > 0.015 * S)
    mf_idle = (c_idle[:, 2] < 0.028 * S) & (np.abs(c_idle[:, 0]) > 0.015 * S)
    fly_foot_y = float(c_fly[mf_fly, 1].mean()) if np.any(mf_fly) else -0.045 * S
    idle_foot_y = float(c_idle[mf_idle, 1].mean()) if np.any(mf_idle) else 0.0
    dy_idle = fly_foot_y - idle_foot_y
    bpy.ops.object.select_all(action='DESELECT')
    bird_idle.select_set(True); bpy.context.view_layer.objects.active = bird_idle
    bird_idle.location = (0.0, dy_idle, 0.0)
    bpy.ops.object.transform_apply(location=True)
    c_idle = get_mesh_coords(bird_idle)

    # Measure head/beak/eye independently for BOTH Idle and Fly meshes!
    h_idle = measure_head_beak_eye(c_idle, target_h, S, eye_offset, eye_scale)
    h_fly = measure_head_beak_eye(c_fly, target_h, S, eye_offset, eye_scale)

    # Measure actual leg shaft centerline (+X side, excluding tail via Y < foot_y + 0.11*S)
    def leg_slice(cos, z_target):
        m = (cos[:, 0] > 0.020 * S) & (cos[:, 1] < fly_foot_y + 0.11 * S) & (np.abs(cos[:, 2] - z_target) < 0.010 * S)
        if np.any(m):
            return (float(cos[m, 0].mean()), float(cos[m, 1].mean()))
        return None

    def avg_leg(z_target, fallback):
        a = leg_slice(c_idle, z_target)
        b = leg_slice(c_fly, z_target)
        if a and b:
            return (0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1]))
        if not (a or b):
            note_fallback(f"no leg shaft at z={z_target:.3f}")
        return a or b or fallback

    foot_x, foot_mid_y = avg_leg(0.012 * S, (0.058 * S, -0.045 * S))
    ankle_x, ankle_y = avg_leg(0.030 * S, (foot_x, foot_mid_y + 0.025 * S))
    hock_x, hock_y = avg_leg(0.095 * S, (foot_x * 0.90, ankle_y + 0.035 * S))
    knee_x, knee_y = avg_leg(0.155 * S, (foot_x * 0.90, hock_y - 0.015 * S))
    hip_x, hip_y = (knee_x * 0.98, knee_y + 0.010 * S)

    # Measure front/back toe extents on Idle feet
    m_toes = (c_idle[:, 0] > 0.015 * S) & (c_idle[:, 2] < 0.025 * S)
    toe_front_y = float(c_idle[m_toes, 1].min()) if np.any(m_toes) else foot_mid_y - 0.075 * S
    toe_back_y = float(c_idle[m_toes, 1].max()) if np.any(m_toes) else ankle_y + 0.045 * S
    toe_min_x = float(c_idle[m_toes, 0].min()) if np.any(m_toes) else foot_x - 0.030 * S
    toe_max_x = float(c_idle[m_toes, 0].max()) if np.any(m_toes) else foot_x + 0.045 * S

    # Measure actual 3D open-wing spine (meanY, meanZ) on Bird_Mesh_Fly!
    wingspan_half = max(abs(float(c_fly[:, 0].min())), abs(float(c_fly[:, 0].max())))
    def wing_pt(frac_x, fallback_y, fallback_z):
        x0 = wingspan_half * frac_x
        m = (np.abs(c_fly[:, 0] - x0) < 0.022 * S) & (c_fly[:, 2] > 0.16 * target_h)
        if np.any(m):
            # Weight slightly toward upper leading-mid chord (60th percentile Z) so bone sits cleanly in the wing spar
            wy = float(np.median(c_fly[m, 1]))
            wz = float(np.percentile(c_fly[m, 2], 58))
            w_zmin = float(c_fly[m, 2].min())
            return (x0, wy, wz, w_zmin)
        note_fallback(f"no open-wing vertices at x={x0:.3f}")
        return (x0, fallback_y, fallback_z, fallback_z - 0.08 * S)

    w_sh = wing_pt(0.20, -0.02 * S, 0.33 * S)
    w_el = wing_pt(0.40, -0.01 * S, 0.34 * S)
    w_wr = wing_pt(0.62, -0.02 * S, 0.35 * S)
    w_hd = wing_pt(0.83, -0.03 * S, 0.36 * S)
    w_tp = wing_pt(0.97, -0.04 * S, 0.36 * S)

    # Auto-sample head plumage linear RGB for matte eyelids
    lid_rgb = (0.070, 0.088, 0.115)
    try:
        mat = bird_idle.data.materials[0] if bird_idle.data.materials else None
        img = None
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image and n.outputs["Color"].is_linked:
                    for lk in n.outputs["Color"].links:
                        if lk.to_socket.name == "Base Color":
                            img = n.image
                            break
        if img is not None and bird_idle.data.uv_layers.active is not None:
            w, h = img.size[0], img.size[1]
            pix = np.empty(w * h * 4, dtype=np.float32)
            img.pixels.foreach_get(pix)
            pix = pix.reshape((h, w, 4))
            uv_l = bird_idle.data.uv_layers.active.data
            n_l = len(bird_idle.data.loops)
            v_idx = np.empty(n_l, dtype=np.int32)
            bird_idle.data.loops.foreach_get("vertex_index", v_idx)
            uvs = np.empty(n_l * 2, dtype=np.float32)
            uv_l.foreach_get("uv", uvs)
            uvs = uvs.reshape((n_l, 2))
            lv = c_idle[v_idx]
            mf = (lv[:, 2] > 0.945 * target_h) & (lv[:, 2] < 0.985 * target_h) & (np.abs(lv[:, 1] - h_idle["eye_y"]) < 0.035 * S)
            if np.any(mf):
                f_uv = uvs[mf]
                px = np.clip((f_uv[:, 0] % 1.0) * (w - 1), 0, w - 1).astype(np.int32)
                py = np.clip((f_uv[:, 1] % 1.0) * (h - 1), 0, h - 1).astype(np.int32)
                srgb = np.median(pix[py, px, :3], axis=0)
                lin = [float(c ** 2.2) for c in srgb]
                lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
                lid_rgb = tuple(float(max(0.012, min(0.75, (0.70 * c + 0.30 * lum) * 0.48))) for c in lin)
            else:
                note_fallback("no textured head vertices near the eye; default eyelid colour")
        else:
            note_fallback("closed mesh has no basecolor image texture + UVs; default eyelid colour")
    except Exception as exc:
        note_fallback(f"head colour sampling failed ({exc}); default eyelid colour")

    idle_half = float(np.abs(c_idle[:, 0]).max())
    if wingspan_half < 0.25 * target_h:
        raise RigError(f"open mesh half-span {wingspan_half:.3f} m < 0.25 x height: wings are not spread; pass the open-wing T-pose mesh as --open-glb")
    if idle_half >= wingspan_half:
        raise RigError(f"closed mesh is as wide as the open mesh ({idle_half:.3f} >= {wingspan_half:.3f} m): are --open-glb and --closed-glb swapped?")

    landmarks = {
        "scale": S,
        "height": target_h,
        "wingspan_half": wingspan_half,
        "wing_pts": (w_sh, w_el, w_wr, w_hd, w_tp),
        "leg": {
            "hip": (hip_x, hip_y, 0.205 * S),
            "knee": (knee_x, knee_y, 0.148 * S),
            "hock": (hock_x, hock_y, 0.090 * S),
            "ankle": (ankle_x, ankle_y, 0.022 * S),
            "foot_tip": (foot_x, 0.5 * (ankle_y + toe_front_y), 0.008 * S),
            "toe_front_y": toe_front_y,
            "toe_back_y": toe_back_y,
            "toe_min_x": toe_min_x,
            "toe_max_x": toe_max_x,
            "foot_x": foot_x,
        },
        "head_idle": h_idle,
        "head_fly": h_fly,
        "lid_rgb": lid_rgb,
    }
    print(
        f"Auto-aligned meshes (H={target_h:.4f}m, foot_y={fly_foot_y:+.4f}, idle_dy={dy_idle:+.4f}, "
        f"wingspan_half={wingspan_half:.4f}m, wingZ={w_wr[2]:.3f}, "
        f"idle_eyeY={h_idle['eye_y']:+.4f}, fly_eyeY={h_fly['eye_y']:+.4f}, "
        f"lid_rgb={[round(c,3) for c in lid_rgb]})"
    )
    return landmarks


# ---------------------------------------------------------------------------
# 1. Universal 52-Bone Avian Skeleton (`Bird_Rig`) auto-fitted to species
# ---------------------------------------------------------------------------
def build_universal_bird_armature(lm: dict):
    S = lm["scale"]
    lg = lm["leg"]
    hi = lm["head_idle"]
    hf = lm["head_fly"]
    w_sh, w_el, w_wr, w_hd, w_tp = lm["wing_pts"]

    # Spine/Neck smoothly runs from measured hip/pelvis up to Idle head center (averaged nicely with Fly)
    hip_y = lg["hip"][1]
    head_y = hi["head_center_y"]
    beak_base_y = hi["beak_base_y"]
    beak_tip_y = hi["beak_tip_y"]

    arm_data = bpy.data.armatures.new("Bird_Rig")
    arm_obj = bpy.data.objects.new("Bird_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    arm_obj.show_in_front = True
    arm_data.display_type = 'STICK'

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connected=False, deform=True):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.use_deform = deform
        if parent is not None:
            b.parent = eb[parent]
            b.use_connect = connected
        return b

    # Identity-aligned Root
    add_bone("Root", (0.0, 0.0, 0.0), (0.0, 0.15 * S, 0.0), deform=False)

    # Core spine, neck, head, beak fitted directly to species proportions
    p0 = (0.0, hip_y + 0.020 * S, 0.195 * S)
    p1 = (0.0, hip_y - 0.010 * S, 0.265 * S)
    p2 = (0.0, 0.5 * (hip_y + head_y) + 0.015 * S, 0.335 * S)
    p3 = (0.0, 0.35 * hip_y + 0.65 * head_y, 0.400 * S)
    p4 = (0.0, 0.15 * hip_y + 0.85 * head_y, 0.450 * S)
    p5 = (0.0, head_y, 0.490 * S)
    p6 = (0.0, beak_base_y, 0.502 * S)

    add_bone("Pelvis", p0, p1, parent="Root")
    add_bone("Spine", p1, p2, parent="Pelvis", connected=True)
    add_bone("Chest", p2, p3, parent="Spine", connected=True)
    add_bone("Neck_01", p3, p4, parent="Chest", connected=True)
    add_bone("Neck_02", p4, p5, parent="Neck_01", connected=True)
    add_bone("Head", p5, p6, parent="Neck_02", connected=True)

    # Beak bones span the species' FULL measured bill length!
    add_bone("Beak_Upper", (0.0, beak_base_y, hi["seam_base_z"] + 0.008 * S), (0.0, beak_tip_y, hi["seam_tip_z"] + 0.004 * S), parent="Head")
    add_bone("Beak_Lower", (0.0, beak_base_y + 0.003 * S, hi["seam_base_z"] - 0.005 * S), (0.0, beak_tip_y + 0.006 * S, hi["seam_tip_z"] - 0.005 * S), parent="Head")

    # 4 Eyelid bones (hinge at Idle eye center; Idle eyelid shells sit at hi center and Fly shells at hf center)
    for side, ec, sx in ((".L", hi["eye_center_l"], 1.0), (".R", hi["eye_center_r"], -1.0)):
        add_bone(f"Eyelid_Upper{side}", ec, ec + Vector((0.015 * S * sx, 0.0, 0.0)), parent="Head", deform=False)
        add_bone(f"Eyelid_Lower{side}", ec, ec + Vector((0.015 * S * sx, 0.0, 0.0)), parent="Head", deform=False)

    # Tail starting right behind pelvis
    add_bone("Tail_Base", (0.0, p0[1] + 0.035 * S, p0[2] - 0.015 * S), (0.0, p0[1] + 0.115 * S, p0[2] - 0.055 * S), parent="Pelvis")
    add_bone("Tail_Mid", (0.0, p0[1] + 0.115 * S, p0[2] - 0.055 * S), (0.0, p0[1] + 0.185 * S, p0[2] - 0.105 * S), parent="Tail_Base", connected=True)
    add_bone("Tail_Tip", (0.0, p0[1] + 0.185 * S, p0[2] - 0.105 * S), (0.0, p0[1] + 0.240 * S, p0[2] - 0.145 * S), parent="Tail_Mid", connected=True)

    def add_lr(base, head, tail, parent_base, connected=False, deform=True):
        for side, sx in ((".L", 1.0), (".R", -1.0)):
            h = (head[0] * sx, head[1], head[2])
            t = (tail[0] * sx, tail[1], tail[2])
            p = f"{parent_base}{side}" if f"{parent_base}{side}" in eb else parent_base
            add_bone(f"{base}{side}", h, t, parent=p, connected=connected, deform=deform)

    add_lr("Tail_Feather", (0.022 * S, p0[1] + 0.095 * S, p0[2] - 0.045 * S), (0.058 * S, p0[1] + 0.215 * S, p0[2] - 0.135 * S), "Tail_Base")

    # Wings placed directly along the true measured 3D wing spine of Bird_Mesh_Fly!
    clav_head = (0.030 * S, p2[1], w_sh[2] * 0.96)
    add_lr("Clavicle", clav_head, (w_sh[0], w_sh[1], w_sh[2]), "Chest")
    add_lr("Wing_Upper", (w_sh[0], w_sh[1], w_sh[2]), (w_el[0], w_el[1], w_el[2]), "Clavicle", connected=True)
    add_lr("Wing_Forearm", (w_el[0], w_el[1], w_el[2]), (w_wr[0], w_wr[1], w_wr[2]), "Wing_Upper", connected=True)
    add_lr("Wing_Hand", (w_wr[0], w_wr[1], w_wr[2]), (w_hd[0], w_hd[1], w_hd[2]), "Wing_Forearm", connected=True)
    add_lr("Wing_Tip", (w_hd[0], w_hd[1], w_hd[2]), (w_tp[0], w_tp[1], w_tp[2]), "Wing_Hand", connected=True)

    # Secondary & primary feather bones spanning down to measured wing trailing edge
    add_lr("Feather_Sec_01", (w_el[0] * 0.92, w_el[1] + 0.025 * S, w_el[2] - 0.015 * S), (w_el[0] * 0.92, w_el[1] + 0.055 * S, max(0.20 * S, w_el[3] + 0.02 * S)), "Wing_Forearm")
    add_lr("Feather_Sec_02", (0.5 * (w_el[0] + w_wr[0]), w_wr[1] + 0.020 * S, w_wr[2] - 0.015 * S), (0.5 * (w_el[0] + w_wr[0]), w_wr[1] + 0.045 * S, max(0.22 * S, w_wr[3] + 0.02 * S)), "Wing_Forearm")
    add_lr("Feather_Pri_01", (0.5 * (w_wr[0] + w_hd[0]), w_hd[1] + 0.010 * S, w_hd[2] - 0.015 * S), (0.5 * (w_wr[0] + w_hd[0]) + 0.02 * S, w_hd[1] + 0.030 * S, max(0.25 * S, w_hd[3] + 0.02 * S)), "Wing_Hand")
    add_lr("Feather_Pri_02", (w_hd[0], w_hd[1] + 0.005 * S, w_hd[2] - 0.010 * S), (w_hd[0] + 0.03 * S, w_hd[1] + 0.020 * S, max(0.28 * S, w_hd[3] + 0.02 * S)), "Wing_Hand")

    # Legs & 4-toe avian feet placed directly inside the measured leg shafts!
    add_lr("Thigh", lg["hip"], lg["knee"], "Pelvis")
    add_lr("Shin", lg["knee"], lg["hock"], "Thigh", connected=True)
    add_lr("Tarsus", lg["hock"], lg["ankle"], "Shin", connected=True)
    add_bone("Foot.L", lg["ankle"], lg["foot_tip"], parent="Tarsus.L", connected=True)
    add_bone("Foot.R", (-lg["ankle"][0], lg["ankle"][1], lg["ankle"][2]), (-lg["foot_tip"][0], lg["foot_tip"][1], lg["foot_tip"][2]), parent="Tarsus.R", connected=True)

    fx = lg["foot_x"]
    ay = lg["ankle"][1]
    tfy = lg["toe_front_y"]
    tby = lg["toe_back_y"]
    add_lr("Toe_Inner", (fx - 0.005 * S, ay - 0.010 * S, 0.014 * S), (max(0.015 * S, lg["toe_min_x"] + 0.004 * S), tfy + 0.012 * S, 0.006 * S), "Foot")
    add_lr("Toe_Mid", (fx, ay - 0.014 * S, 0.014 * S), (fx, tfy, 0.006 * S), "Foot")
    add_lr("Toe_Outer", (fx + 0.006 * S, ay - 0.010 * S, 0.014 * S), (lg["toe_max_x"] - 0.004 * S, tfy + 0.016 * S, 0.006 * S), "Foot")
    add_lr("Toe_Back", (fx, ay + 0.006 * S, 0.016 * S), (fx, tby, 0.008 * S), "Tarsus")

    bpy.ops.armature.select_all(action='SELECT')
    bpy.ops.armature.calculate_roll(type='GLOBAL_POS_Z')
    eb["Root"].roll = 0.0

    for b in eb:
        if not b.use_deform:
            continue
        name = b.name
        if any(k in name for k in ("Pelvis", "Spine", "Chest")):
            b.head_radius, b.tail_radius, b.envelope_distance = 0.064 * S, 0.064 * S, 0.115 * S
        elif any(k in name for k in ("Neck", "Head")):
            b.head_radius, b.tail_radius, b.envelope_distance = 0.045 * S, 0.045 * S, 0.10 * S
        elif "Beak" in name:
            b.head_radius, b.tail_radius, b.envelope_distance = 0.020 * S, 0.012 * S, 0.05 * S
        elif any(k in name for k in ("Wing", "Clavicle", "Feather")):
            b.head_radius, b.tail_radius, b.envelope_distance = 0.040 * S, 0.034 * S, 0.095 * S
        elif "Tail" in name:
            b.head_radius, b.tail_radius, b.envelope_distance = 0.038 * S, 0.032 * S, 0.11 * S
        elif any(k in name for k in ("Toe", "Foot")):
            b.head_radius, b.tail_radius, b.envelope_distance = 0.016 * S, 0.014 * S, 0.045 * S
        else:
            b.head_radius, b.tail_radius, b.envelope_distance = 0.030 * S, 0.024 * S, 0.070 * S

    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'XYZ'
    n_all = len(arm_obj.data.bones)
    n_def = sum(1 for b in arm_obj.data.bones if b.use_deform)
    if (n_all, n_def) != (BONE_TOTAL, BONE_DEFORM):
        raise RigError(f"Bird_Rig has {n_all} bones / {n_def} deforming; expected {BONE_TOTAL} / {BONE_DEFORM}")
    print(f"Built Bird_Rig: {n_all} bones, {n_def} deforming")
    return arm_obj


def local_off(arm, bone_name, dx, dy, dz):
    inv = arm.data.bones[bone_name].matrix_local.to_3x3().inverted()
    v = inv @ Vector((dx, dy, dz))
    return (v.x, v.y, v.z)


# ---------------------------------------------------------------------------
# 2. Pinch-Free Contoured Eyelids (separate Idle & Fly sets synced to mesh swap!)
# ---------------------------------------------------------------------------
def build_eyelid_meshes(arm, lm: dict, lid_color_override=None):
    S = lm["scale"]
    rgb = lid_color_override or lm["lid_rgb"]
    lid_mat = bpy.data.materials.new("Bird_Eyelid_Mat")
    lid_mat.use_nodes = True
    ln, ll = lid_mat.node_tree.nodes, lid_mat.node_tree.links
    bsdf = ln["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    bsdf.inputs["Roughness"].default_value = 0.86
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12
    n_tc = ln.new("ShaderNodeTexCoord")
    n_noise = ln.new("ShaderNodeTexNoise"); n_noise.inputs["Scale"].default_value = 320.0; n_noise.inputs["Detail"].default_value = 6.0
    n_bump = ln.new("ShaderNodeBump"); n_bump.inputs["Strength"].default_value = 0.14; n_bump.inputs["Distance"].default_value = 0.0005 * S
    ll.new(n_tc.outputs["Object"], n_noise.inputs["Vector"])
    ll.new(n_noise.outputs["Fac"], n_bump.inputs["Height"])
    ll.new(n_bump.outputs["Normal"], bsdf.inputs["Normal"])

    rim_mat = bpy.data.materials.new("Bird_EyelidRim_Mat")
    rim_mat.use_nodes = True
    r_bsdf = rim_mat.node_tree.nodes["Principled BSDF"]
    r_bsdf.inputs["Base Color"].default_value = (rgb[0] * 0.25, rgb[1] * 0.25, rgb[2] * 0.25, 1.0)
    r_bsdf.inputs["Roughness"].default_value = 0.85
    if "Specular IOR Level" in r_bsdf.inputs:
        r_bsdf.inputs["Specular IOR Level"].default_value = 0.10

    prev_pos = arm.data.pose_position
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()

    def make_shell(name, center, r_xz_base, r_y_base, is_left, is_upper, bone_name):
        sx = 1.0 if is_left else -1.0
        bm = bmesh.new()
        r_xz = r_xz_base if is_upper else (r_xz_base - 0.00030 * S)
        r_y = r_y_base if is_upper else (r_y_base - 0.00030 * S)
        n_u, n_phi = 24, 16
        phi_min, phi_max = (radians(72), radians(148)) if is_upper else (radians(-148), radians(-72))
        u_min, u_max = radians(-76), radians(76)

        grid = []
        for ip in range(n_phi + 1):
            phi = phi_min + (phi_max - phi_min) * (ip / n_phi)
            row = []
            for iu in range(n_u + 1):
                u = u_min + (u_max - u_min) * (iu / n_u)
                taper = 1.0 - 0.04 * (abs(u) / u_max) ** 2
                x = sx * (r_xz * taper) * cos(u) * cos(phi)
                y = (r_y * taper) * sin(u)
                z = (r_xz * taper) * cos(u) * sin(phi)
                row.append(bm.verts.new(Vector((x, y, z))))
            grid.append(row)

        for ip in range(n_phi):
            for iu in range(n_u):
                v00, v10, v11, v01 = grid[ip][iu], grid[ip + 1][iu], grid[ip + 1][iu + 1], grid[ip][iu + 1]
                f = bm.faces.new((v00, v01, v11, v10) if is_left else (v00, v10, v11, v01))
                f.material_index = 1 if (is_upper and ip == 0) else 0

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me); bm.free()
        for p in me.polygons:
            p.use_smooth = True
        me.materials.append(lid_mat); me.materials.append(rim_mat)
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = center

        sol = obj.modifiers.new("Solidify", 'SOLIDIFY')
        sol.thickness = 0.0006 * S; sol.offset = -1.0

        b = arm.data.bones[bone_name]
        b_tail_mat = arm.matrix_world @ b.matrix_local.copy()
        b_tail_mat.translation = arm.matrix_world @ b.tail_local
        obj.parent = arm; obj.parent_type = 'BONE'; obj.parent_bone = bone_name
        obj.matrix_parent_inverse = b_tail_mat.inverted()
        return obj

    idle_lids, fly_lids = [], []
    hi, hf = lm["head_idle"], lm["head_fly"]
    for side, is_l in ((".L", True), (".R", False)):
        ec_i = hi["eye_center_l"] if is_l else hi["eye_center_r"]
        ec_f = hf["eye_center_l"] if is_l else hf["eye_center_r"]
        idle_lids.append(make_shell(f"Bird_Eyelid_Upper{side}_Idle", ec_i, hi["eye_r_xz"], hi["eye_r_y"], is_l, True, f"Eyelid_Upper{side}"))
        idle_lids.append(make_shell(f"Bird_Eyelid_Lower{side}_Idle", ec_i, hi["eye_r_xz"], hi["eye_r_y"], is_l, False, f"Eyelid_Lower{side}"))
        # Fly eyelids parent to Head if Fly's eye center shifted far from Idle's Eyelid bone pivot, or to Eyelid bone if close (<15mm)
        fly_pivot_dist = (ec_f - ec_i).length
        u_bone = f"Eyelid_Upper{side}" if fly_pivot_dist < 0.015 * S else "Head"
        l_bone = f"Eyelid_Lower{side}" if fly_pivot_dist < 0.015 * S else "Head"
        fly_lids.append(make_shell(f"Bird_Eyelid_Upper{side}_Fly", ec_f, hf["eye_r_xz"], hf["eye_r_y"], is_l, True, u_bone))
        fly_lids.append(make_shell(f"Bird_Eyelid_Lower{side}_Fly", ec_f, hf["eye_r_xz"], hf["eye_r_y"], is_l, False, l_bone))

    arm.data.pose_position = prev_pos
    bpy.context.view_layer.update()
    return idle_lids, fly_lids


# ---------------------------------------------------------------------------
# 3. Dynamic Zero-Foot-Slip Pecking Solver (reads actual bone axes & reach!)
# ---------------------------------------------------------------------------
def solve_zero_slip_peck(arm, S: float) -> dict:
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()
    rest_fh = (arm.matrix_world @ arm.pose.bones["Foot.L"].head).copy()
    rest_ft = (arm.matrix_world @ arm.pose.bones["Foot.L"].tail).copy()
    rest_dz_foot = rest_ft.z - rest_fh.z

    # Check actual local +X sign on each leg bone so crouch works regardless of bone slant!
    def lx_sign(bn):
        lx = arm.data.bones[bn].matrix_local.to_3x3() @ Vector((1, 0, 0))
        return -1.0 if lx.x < 0 else 1.0  # -1 means local +X points -X_world (like Pelvis)

    s_pelv = lx_sign("Pelvis")
    s_th = lx_sign("Thigh.L") * s_pelv   # +1 if same axis as Pelvis, -1 if opposite
    s_sh = lx_sign("Shin.L") * s_pelv
    s_ta = lx_sign("Tarsus.L") * s_pelv

    # Sweep continuous pitch scale k so beak tip gently kisses crumbs (~+16mm*S) on ANY posture/bill length!
    best_cfg = None
    target_beak_z = 0.016 * S
    for ki in range(17, 65):  # k = 0.34 .. 1.28 in 0.02 steps
        k = ki * 0.02
        pelv_rx = -48.0 * k
        sp_rx, ch_rx = -9.0 * k, -7.0 * k
        n1_rx, n2_rx, hd_rx = -13.0 * k, -11.0 * k, -7.0 * k
        crouch = min(1.0, k)
        # Counter-rotate Thigh by -pelv_rx + natural crouch, bend knee/ankle mildly
        th_rx = (-pelv_rx + 14.0 * crouch) * s_th
        sh_rx = (16.0 * crouch) * s_sh
        ta_rx = (20.0 * crouch) * s_ta

        for pb in arm.pose.bones:
            pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
        arm.pose.bones["Pelvis"].rotation_euler = (radians(pelv_rx), 0, 0)
        arm.pose.bones["Spine"].rotation_euler = (radians(sp_rx), 0, 0)
        arm.pose.bones["Chest"].rotation_euler = (radians(ch_rx), 0, 0)
        arm.pose.bones["Neck_01"].rotation_euler = (radians(n1_rx), 0, 0)
        arm.pose.bones["Neck_02"].rotation_euler = (radians(n2_rx), 0, 0)
        arm.pose.bones["Head"].rotation_euler = (radians(hd_rx), 0, 0)
        for s in (".L", ".R"):
            arm.pose.bones[f"Thigh{s}"].rotation_euler = (radians(th_rx), 0, 0)
            arm.pose.bones[f"Shin{s}"].rotation_euler = (radians(sh_rx), 0, 0)
            arm.pose.bones[f"Tarsus{s}"].rotation_euler = (radians(ta_rx), 0, 0)

        best_ft, best_err = 0.0, 999.0
        for fdeg in range(-90, 91, 2):
            arm.pose.bones["Foot.L"].rotation_euler = (radians(fdeg), 0, 0)
            bpy.context.view_layer.update()
            dz_f = (arm.matrix_world @ arm.pose.bones["Foot.L"].tail).z - (arm.matrix_world @ arm.pose.bones["Foot.L"].head).z
            err = abs(dz_f - rest_dz_foot)
            if err < best_err:
                best_err, best_ft = err, float(fdeg)
        for s in (".L", ".R"):
            arm.pose.bones[f"Foot{s}"].rotation_euler = (radians(best_ft), 0, 0)
        bpy.context.view_layer.update()
        fh = arm.matrix_world @ arm.pose.bones["Foot.L"].head
        corr_dy = rest_fh.y - fh.y
        corr_dz = rest_fh.z - fh.z
        arm.pose.bones["Pelvis"].location = local_off(arm, "Pelvis", 0.0, corr_dy, corr_dz)
        bpy.context.view_layer.update()
        beak_z = min(
            (arm.matrix_world @ arm.pose.bones["Beak_Upper"].tail).z,
            (arm.matrix_world @ arm.pose.bones["Beak_Lower"].tail).z,
        )
        cfg = {
            "pelv_rx": pelv_rx, "sp_rx": sp_rx, "ch_rx": ch_rx,
            "n1_rx": n1_rx, "n2_rx": n2_rx, "hd_rx": hd_rx,
            "th_rx": th_rx, "sh_rx": sh_rx, "ta_rx": ta_rx, "ft_rx": best_ft,
            "pelv_dy": corr_dy, "pelv_dz": corr_dz, "beak_z": beak_z,
        }
        if best_cfg is None or abs(beak_z - target_beak_z) < abs(best_cfg["beak_z"] - target_beak_z):
            best_cfg = cfg

    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()
    print(f"Solved zero-slip peck: pelv={best_cfg['pelv_rx']} th={best_cfg['th_rx']:.0f} sh={best_cfg['sh_rx']:.0f} ta={best_cfg['ta_rx']:.0f} ft={best_cfg['ft_rx']:.0f} beakZ={best_cfg['beak_z']:.4f}")
    return best_cfg


def build_all_bird_actions(arm, lm: dict, audio_json_path: Path | None, custom_anim_script: Path | None):
    S = lm["scale"]
    peck_cfg = solve_zero_slip_peck(arm, S)

    ana = {"coo_max_rms": 0.05, "coo_frames": [], "takeoff_peaks": []}
    if audio_json_path:
        try:
            ana = json.loads(audio_json_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise RigError(f"cannot read --audio-json {audio_json_path}: {exc}")
        if not isinstance(ana, dict) or not ({"coo_frames", "takeoff_peaks"} & set(ana)):
            raise RigError(f"--audio-json {audio_json_path} lacks coo_frames/takeoff_peaks; write it with scripts/analyze_audio.py")

    fps = 24.0
    has_coo_audio = len(ana.get("coo_frames") or []) > 0
    max_rms = max(float(ana.get("coo_max_rms", 0.05)), 1e-6)
    coo_by_f = {d["frame"]: d for d in (ana.get("coo_frames") or [])}

    def coo_beak_params(f):
        if 1 <= f <= 103:
            src_f = f
            fade = 1.0 if f <= 96 else max(0.0, (103.0 - f) / 7.0)
        elif 360 <= f <= DEMO_END_FRAME:
            src_f = (f - 360) + 1
            fade = min(1.0, (f - 360.0) / 4.0) * min(1.0, (DEMO_END_FRAME - f) / 5.0) * 0.85
        else:
            return (0.0, 0.0, 0.0, 0.0)

        if has_coo_audio:
            rms_sum, cent_sum, w_sum = 0.0, 0.0, 0.0
            for df, w in zip((-1, 0, 1), (0.25, 0.50, 0.25)):
                d = coo_by_f.get(max(1, min(144, int(round(src_f)) + df)))
                if d:
                    rms_sum += d["rms"] * w; cent_sum += d["centroid"] * w; w_sum += w
            rms = rms_sum / max(w_sum, 1e-6)
            cent = cent_sum / max(w_sum, 1e-6)
            vol = max(0.0, min(1.0, (rms / max_rms - 0.07) / 0.93)) * fade
            if vol <= 0.01:
                return (0.0, 0.0, 0.0, 0.0)
            pitch = max(0.0, min(1.0, (cent - 345.0) / 155.0))
        else:
            phrase = max(0.0, sin(2.0 * math.pi * (src_f - 10.0) / 30.0)) * (0.5 + 0.5 * sin(2.0 * math.pi * src_f / 9.0))
            vol = phrase * fade * 0.85
            if vol <= 0.05:
                return (0.0, 0.0, 0.0, 0.0)
            pitch = 0.5 + 0.4 * sin(2.0 * math.pi * src_f / 22.0)

        v_shaped = vol ** 0.72
        width_factor = 0.52 + 0.65 * pitch
        return (
            min(35.0, 29.0 * v_shaped * width_factor),
            min(12.0, (2.5 + 8.5 * pitch) * v_shaped),
            (0.04 + 0.09 * (1.0 - 0.5 * pitch)) * v_shaped,
            (2.0 + 6.0 * pitch) * v_shaped,
        )

    def eval_blink(f, blink_centers):
        best = 0.0
        for fc in blink_centers:
            d = abs(f - fc)
            if d <= 0.6:
                val = 1.0
            elif d < 2.6:
                t = 1.0 - (d - 0.6) / 2.0
                val = t * t * (3.0 - 2.0 * t)
            else:
                val = 0.0
            if val > best:
                best = val
        return best

    DEMO_BLINKS = [16.0, 46.0, 78.0, 101.0, 150.0, 204.0, 254.0, 276.0, 352.0, 382.0]

    # Species-calibrated wingbeat cadence & rest dihedral compensation
    w_sh, w_el, w_wr, w_hd, w_tp = lm["wing_pts"]
    rest_dihedral_deg = degrees(atan2(w_wr[2] - w_sh[2], max(w_wr[0] - w_sh[0], 0.05 * S)))
    # Offset high-V rest wings (e.g., +27 deg on crow) smoothly down onto a +6 deg horizontal flight plane
    wing_neutral_off = max(-30.0, min(10.0, 6.0 - rest_dihedral_deg))
    # Larger wingspans naturally flap slower and deeper (crow ~4 Hz / 6 frames; pigeon ~7-8 Hz / 3.2 frames)
    min_beat_frames = max(3.0, 5.2 * (lm["wingspan_half"] / (0.45 * S)))

    peak_frames, peak_amps = [], []
    raw_peaks = ana.get("takeoff_peaks") or []
    trim_sec = 1.0
    if raw_peaks:
        first_t = raw_peaks[0]["t_sfx"]
        trim_sec = max(0.0, first_t - 0.095)
        for p in raw_peaks:
            pf = 102.0 + (p["t_sfx"] - trim_sec) * fps
            if 103.5 <= pf <= 156.0:
                if not peak_frames or (pf - peak_frames[-1]) >= min_beat_frames * 0.85:
                    peak_frames.append(pf); peak_amps.append(p["amp"])
    lm["takeoff_trim_frames"] = int(round(trim_sec * fps))

    if peak_frames:
        knots_f = [102.0] + peak_frames
        knots_ph = [0.5 * math.pi] + [1.5 * math.pi + 2.0 * math.pi * k for k in range(len(peak_frames))]
        knots_amp = [0.5] + peak_amps
    else:
        knots_f, knots_ph, knots_amp = [102.0], [0.5 * math.pi], [0.5]
        step0 = max(2.8, min_beat_frames * 0.92)
        for k in range(12):
            kf = 104.5 + k * step0
            if kf > 156.0:
                break
            knots_f.append(kf)
            knots_ph.append(1.5 * math.pi + 2.0 * math.pi * k)
            knots_amp.append(0.95 if k < 6 else 0.82)

    cur_f, cur_ph = knots_f[-1], knots_ph[-1]
    cruise_step = max(3.4, min_beat_frames * 1.08)
    brake_step = max(3.0, min_beat_frames * 0.88)
    while cur_f < 245.0:
        if 156.0 <= cur_f <= 176.0:
            # Smooth glide phase (phase advances slowly while glide_blend flattens wings to +6 deg!)
            cur_f += 10.0; knots_f.append(cur_f); knots_ph.append(cur_ph + 0.20 * math.pi); knots_amp.append(0.25)
        elif 192.0 <= cur_f <= 208.0:
            cur_f += 8.0; knots_f.append(cur_f); knots_ph.append(cur_ph + 0.20 * math.pi); knots_amp.append(0.25)
        elif 212.0 <= cur_f <= 237.0:
            cur_f += brake_step; cur_ph += 2.0 * math.pi; knots_f.append(cur_f); knots_ph.append(cur_ph); knots_amp.append(1.0)
        else:
            cur_f += cruise_step; cur_ph += 2.0 * math.pi; knots_f.append(cur_f); knots_ph.append(cur_ph); knots_amp.append(0.85)

    def eval_glide(f):
        """Return smooth 0..1 soaring glide blend across high-bank & approach glide windows."""
        best = 0.0
        for g0, g1 in ((156.0, 178.0), (192.0, 208.0)):
            if g0 < f < g1:
                tin = min(1.0, (f - g0) / 5.0)
                tout = min(1.0, (g1 - f) / 5.0)
                s_in = tin * tin * (3.0 - 2.0 * tin)
                s_out = tout * tout * (3.0 - 2.0 * tout)
                best = max(best, min(s_in, s_out))
        return best

    def eval_wing_phase_and_power(f):
        if f <= knots_f[0]:
            return (knots_ph[0], 0.4)
        for i in range(len(knots_f) - 1):
            if knots_f[i] <= f <= knots_f[i + 1]:
                u = (f - knots_f[i]) / max(knots_f[i + 1] - knots_f[i], 1e-6)
                ph = knots_ph[i] + u * (knots_ph[i + 1] - knots_ph[i])
                amp = knots_amp[i] + u * (knots_amp[i + 1] - knots_amp[i])
                return (ph, 0.78 + 0.26 * min(1.0, amp * 1.2))
        return (knots_ph[-1], 0.85)

    def walk_arc_pos(s):
        R_w = 2.6 * S
        theta = math.pi + 0.45 * s
        return Vector((R_w + R_w * cos(theta), 0.9 * S + R_w * sin(theta), 0.0))

    _n_lut = 400
    _u_lut = np.linspace(0.0, 1.0, _n_lut + 1)
    _spd = np.ones_like(_u_lut)
    for idx_u, uu in enumerate(_u_lut):
        if uu < 0.14:
            k = uu / 0.14; _spd[idx_u] = 0.30 + 0.70 * (k * k * (3.0 - 2.0 * k))
        elif uu > 0.72:
            k = (uu - 0.72) / 0.28; _spd[idx_u] = 1.0 - 0.82 * (k * k * (3.0 - 2.0 * k))
    _s_cum = np.zeros_like(_u_lut)
    _s_cum[1:] = np.cumsum(0.5 * (_spd[:-1] + _spd[1:]) * (1.0 / _n_lut))
    _s_lut = _s_cum / _s_cum[-1]

    p96_ref = walk_arc_pos(1.0)
    theta96_ref = math.pi + 0.45
    norm96_ref = Vector((-cos(theta96_ref), -sin(theta96_ref), 0.0)).normalized()
    R_FLIGHT = max(1.35 * S, lm["wingspan_half"] * 3.15)
    ORBIT_CENTER = p96_ref + norm96_ref * R_FLIGHT
    ANG0 = atan2((p96_ref - ORBIT_CENTER).y, (p96_ref - ORBIT_CENTER).x)
    TOTAL_ORBIT_RAD = 1.12 * 2.0 * math.pi
    ANG_LAND = ANG0 + TOTAL_ORBIT_RAD
    P_LAND = Vector((ORBIT_CENTER.x + R_FLIGHT * cos(ANG_LAND), ORBIT_CENTER.y + R_FLIGHT * sin(ANG_LAND), 0.0))
    FWD_LAND = Vector((-sin(ANG_LAND), cos(ANG_LAND), 0.0)).normalized()
    RUNOUT_DIST = 0.28 * S

    def trajectory_pos(f):
        if f <= 26:
            return walk_arc_pos(0.0)
        if f <= 96:
            t = (f - 26.0) / 70.0
            return walk_arc_pos(t * t * (3.0 - 2.0 * t))
        if f <= 104:
            return p96_ref.copy()
        if f <= 238:
            u = (f - 104.0) / (238.0 - 104.0)
            s = float(np.interp(u, _u_lut, _s_lut))
            ang = ANG0 + s * TOTAL_ORBIT_RAD
            x = ORBIT_CENTER.x + R_FLIGHT * cos(ang)
            y = ORBIT_CENTER.y + R_FLIGHT * sin(ang)
            if u < 0.28:
                k = u / 0.28; z = 1.15 * S * (k * k * (3.0 - 2.0 * k))
            elif u < 0.64:
                k2 = (u - 0.28) / 0.36; z = 1.15 * S + 0.16 * S * sin(k2 * math.pi)
            else:
                kd = (u - 0.64) / 0.36; z = 1.15 * S * (1.0 - kd * kd * (3.0 - 2.0 * kd))
            return Vector((x, y, max(0.0, z)))
        if f <= 270:
            tr = (f - 238.0) / 32.0
            return P_LAND + FWD_LAND * (RUNOUT_DIST * (1.0 - (1.0 - tr) ** 2))
        return P_LAND + FWD_LAND * RUNOUT_DIST

    sample_fs = [1.0 + 0.5 * i for i in range(int((DEMO_END_FRAME - 1) * 2) + 1)]
    kin = {}
    prev_yaw = None
    for f in sample_fs:
        p = trajectory_pos(f)
        if f <= 26:
            vel = Vector((0.0, -1.0, 0.0))
        elif f <= 96:
            vel = trajectory_pos(min(96.0, f + 0.5)) - trajectory_pos(max(26.0, f - 0.5))
            if vel.length < 1e-6:
                vel = Vector((0.0, -1.0, 0.0)) if f < 60 else (walk_arc_pos(1.0) - walk_arc_pos(0.98))
        elif f <= 104:
            vel = walk_arc_pos(1.0) - walk_arc_pos(0.98)
        elif f <= 238:
            vel = trajectory_pos(min(238.0, f + 0.5)) - trajectory_pos(max(104.0, f - 0.5))
            if vel.length < 1e-6:
                vel = FWD_LAND.copy()
        else:
            vel = FWD_LAND.copy()
        horiz = hypot(vel.x, vel.y)
        yaw = atan2(vel.x, -vel.y)
        if prev_yaw is not None:
            while yaw - prev_yaw > math.pi: yaw -= 2 * math.pi
            while yaw - prev_yaw < -math.pi: yaw += 2 * math.pi
        prev_yaw = yaw
        if 104.0 < f < 238.0:
            # Gentle aerodynamic climb/descent pitch so Root never cancels Pelvis forward-flight posture!
            raw_pitch = max(radians(-9.0), min(radians(6.0), -0.45 * atan2(vel.z, max(horiz, 1e-4))))
            if f > 214.0:
                k_lvl = min(1.0, (f - 214.0) / 22.0)
                raw_pitch *= (1.0 - k_lvl * k_lvl * (3.0 - 2.0 * k_lvl))
            pitch = raw_pitch
        else:
            pitch = 0.0
        if f <= 108.0 or f >= 224.0:
            bank = 0.0
        elif f <= 128.0:
            b_t = (f - 108.0) / 20.0; bank = radians(18.0) * (b_t * b_t * (3.0 - 2.0 * b_t))
        elif f <= 198.0:
            bank = radians(18.0)
        else:
            b_t = (f - 198.0) / 26.0; bank = radians(18.0) * (1.0 - b_t * b_t * (3.0 - 2.0 * b_t))
        kin[f] = (p, (degrees(pitch), degrees(bank), degrees(yaw)))

    def reset_pose():
        for pb in arm.pose.bones:
            pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)

    def key_bone(name, frame, rot_deg=None, loc=None, scale=None):
        pb = arm.pose.bones.get(name)
        if not pb:
            return
        if rot_deg is not None:
            pb.rotation_euler = tuple(radians(a) for a in rot_deg)
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        if loc is not None:
            pb.location = loc
            pb.keyframe_insert(data_path="location", frame=frame)
        if scale is not None:
            pb.scale = scale
            pb.keyframe_insert(data_path="scale", frame=frame)

    def key_blink(frame, blink_val):
        for side in (".L", ".R"):
            key_bone(f"Eyelid_Upper{side}", frame, (-75.0 * blink_val, 0.0, 0.0))
            key_bone(f"Eyelid_Lower{side}", frame, (73.0 * blink_val, 0.0, 0.0))

    def key_neutral_wings(frame):
        for side in (".L", ".R"):
            for bn in ("Clavicle", "Wing_Upper", "Wing_Forearm", "Wing_Hand", "Wing_Tip",
                       "Feather_Sec_01", "Feather_Sec_02", "Feather_Pri_01", "Feather_Pri_02"):
                key_bone(f"{bn}{side}", frame, (0, 0, 0), loc=(0, 0, 0), scale=(1, 1, 1))

    # Helpers for consistent leg crouch/tuck signs using actual measured bone local +X axes
    def _lx_sign(bn):
        lx = arm.data.bones[bn].matrix_local.to_3x3() @ Vector((1, 0, 0))
        return -1.0 if lx.x < 0 else 1.0
    s_pelv_ax = _lx_sign("Pelvis")
    s_th_ax = _lx_sign("Thigh.L") * s_pelv_ax
    s_sh_ax = _lx_sign("Shin.L") * s_pelv_ax
    s_ta_ax = _lx_sign("Tarsus.L") * s_pelv_ax
    s_shin = 1.0 if (arm.data.bones["Shin.L"].matrix_local.to_3x3() @ Vector((1, 0, 0))).x > 0 else -1.0

    def key_toes(frame, curl_deg=0.0):
        for side in (".L", ".R"):
            for tb in ("Toe_Inner", "Toe_Mid", "Toe_Outer"):
                key_bone(f"{tb}{side}", frame, (curl_deg, 0.0, 0.0))

    def set_idle_pose(frame, t_sec, blink_val=0.0, use_coo=False):
        breath = sin(2 * math.pi * t_sec / 1.8)
        look_yaw = 16.0 * sin(2 * math.pi * t_sec / 3.0)
        look_tilt = 5.0 * sin(2 * math.pi * t_sec / 2.2)
        b_low, b_up, puff, h_lift = coo_beak_params(frame) if use_coo else (0.0, 0.0, 0.0, 0.0)
        key_neutral_wings(frame); key_blink(frame, blink_val); key_toes(frame, 0.0)
        key_bone("Pelvis", frame, (1.2 * breath, 0, 0), loc=local_off(arm, "Pelvis", 0, 0, 0.004 * S * breath))
        key_bone("Spine", frame, (1.0 * breath, 0, 0))
        key_bone("Chest", frame, (1.2 * breath, 0, 0), scale=(1.0 + 0.015 * breath, 1.0, 1.0 + 0.015 * breath))
        key_bone("Neck_01", frame, (-2.0 * breath, 0.35 * look_yaw, 0))
        key_bone("Neck_02", frame, (1.0 * breath, 0.30 * look_yaw, 0), scale=(1.0 + puff, 1.0, 1.0 + puff))
        key_bone("Head", frame, (h_lift, 0.35 * look_yaw, look_tilt))
        key_bone("Beak_Upper", frame, (b_up, 0, 0))
        key_bone("Beak_Lower", frame, (-b_low, 0, 0))
        key_bone("Tail_Base", frame, (-1.5 * breath, 0, 0))
        key_bone("Tail_Feather.L", frame, (0, 0, 0)); key_bone("Tail_Feather.R", frame, (0, 0, 0))
        for side in (".L", ".R"):
            for bn in ("Thigh", "Shin", "Tarsus", "Foot"):
                key_bone(f"{bn}{side}", frame, (0, 0, 0))

    def set_walk_pose(frame, phase, walk_amp=1.0, blink_val=0.0, use_coo=True):
        l_sw = sin(phase) * walk_amp; r_sw = sin(phase + math.pi) * walk_amp
        l_lift = max(0.0, cos(phase)) * walk_amp; r_lift = max(0.0, cos(phase + math.pi)) * walk_amp
        bob = abs(sin(phase)) * walk_amp
        b_low, b_up, puff, h_lift = coo_beak_params(frame) if use_coo else (0.0, 0.0, 0.0, 0.0)
        key_neutral_wings(frame); key_blink(frame, blink_val); key_toes(frame, 0.0)
        key_bone("Pelvis", frame, (-3 * bob, 3.5 * l_sw, 0), loc=local_off(arm, "Pelvis", 0, 0, 0.010 * S * bob))
        key_bone("Spine", frame, (0, -2 * l_sw, 0))
        key_bone("Chest", frame, (0, -2 * l_sw, 0), scale=(1.0, 1.0, 1.0))
        hb = sin(2 * phase) * walk_amp
        key_bone("Neck_01", frame, (-14 * hb, 0, 0))
        key_bone("Neck_02", frame, (8 * hb, 0, 0), scale=(1.0 + puff, 1.0, 1.0 + puff))
        key_bone("Head", frame, (6 * hb + h_lift, 0, 0))
        key_bone("Beak_Upper", frame, (b_up, 0, 0)); key_bone("Beak_Lower", frame, (-b_low, 0, 0))
        key_bone("Tail_Base", frame, (3 * bob, 0, 4 * l_sw))
        key_bone("Tail_Feather.L", frame, (0, 0, 0)); key_bone("Tail_Feather.R", frame, (0, 0, 0))
        for side, sw, lf in ((".L", l_sw, l_lift), (".R", r_sw, r_lift)):
            key_bone(f"Thigh{side}", frame, (20 * sw + 10 * lf, 0, 0))
            key_bone(f"Shin{side}", frame, (24 * lf * s_shin, 0, 0))
            key_bone(f"Tarsus{side}", frame, (-12 * sw - 16 * lf, 0, 0))
            key_bone(f"Foot{side}", frame, (-16 * lf, 0, 0))

    def set_fast_flap_pose(frame, phase, power=1.0, pitch_blend=1.0, blink_val=0.0, from_crouch=False, flare=0.0, td_blend=0.0, root_z=0.6, glide_blend=0.0):
        up = sin(phase); vel = cos(phase)
        # Cohesive aerodynamic whip lag (small lags keep wing as one unbroken airfoil without wrist V-splitting!)
        lag1 = sin(phase - 0.28); lag2 = sin(phase - 0.52); lag3 = sin(phase - 0.72)
        upstroke_tuck = max(0.0, vel) * (1.0 - glide_blend)
        down_drive = max(0.0, -up) * (1.0 - glide_blend)
        key_blink(frame, blink_val)
        p_eff = power * (1.0 + 0.14 * flare) * (1.0 - 0.35 * td_blend) * (1.0 - glide_blend)
        # Ground-clearance wing guard: prevent long-winged birds (crows, eagles) from scraping tips at Z=0!
        wing_root_z = lm["wing_pts"][2][2] + root_z
        ground_clr = min(1.0, max(0.32, (wing_root_z - 0.12 * S) / max(lm["wingspan_half"], 0.25 * S)))
        up_eff = up if up >= 0.0 else up * ground_clr
        l1_eff = lag1 if lag1 >= 0.0 else lag1 * ground_clr
        l2_eff = lag2 if lag2 >= 0.0 else lag2 * ground_clr
        l3_eff = lag3 if lag3 >= 0.0 else lag3 * ground_clr
        clr_lift = 14.0 * (1.0 - ground_clr)
        clr_fwd = -10.0 * (1.0 - ground_clr)
        fwd_brake = -14.0 * flare * (1.0 - 0.5 * td_blend)
        # Apply rest-dihedral neutral offset smoothly in flight/glide (and release gently on flare/touchdown)
        neu = wing_neutral_off * (1.0 - 0.45 * flare) * (1.0 - 0.50 * td_blend)
        # Keep upstroke graceful (never over-rotating past high-V rest pose) and downstroke deep & authoritative
        up_asym = (0.72 * up_eff) if up_eff >= 0.0 else (1.12 * up_eff)
        l1_asym = (0.72 * l1_eff) if l1_eff >= 0.0 else (1.08 * l1_eff)
        l2_asym = (0.70 * l2_eff) if l2_eff >= 0.0 else (1.05 * l2_eff)
        l3_asym = (0.70 * l3_eff) if l3_eff >= 0.0 else (1.05 * l3_eff)
        for side, s in ((".L", 1.0), (".R", -1.0)):
            key_bone(f"Clavicle{side}", frame, (0.20 * neu + 5.5 * up_asym * p_eff + 0.25 * clr_lift, 0, (2.0 - 5.0 * flare) * s), loc=(0, 0, 0), scale=(1, 1, 1))
            key_bone(f"Wing_Upper{side}", frame, (0.80 * neu + 28.0 * up_asym * p_eff + 10.0 * td_blend + clr_lift, -9.0 * vel * s * p_eff, (2.0 + 4.0 * upstroke_tuck - 5.0 * down_drive + fwd_brake + clr_fwd) * s), loc=(0, 0, 0), scale=(1, 1, 1))
            key_bone(f"Wing_Forearm{side}", frame, (11.0 * l1_asym * p_eff + 2.5 * glide_blend, -4.0 * vel * s * p_eff, (1.5) * s), loc=(0, 0, 0), scale=(1, 1, 1))
            key_bone(f"Wing_Hand{side}", frame, (9.0 * l2_asym * p_eff + 2.5 * glide_blend, 0, (2.0 * upstroke_tuck) * s), loc=(0, 0, 0), scale=(1, 1, 1))
            key_bone(f"Wing_Tip{side}", frame, (5.5 * l3_asym * p_eff + 1.5 * glide_blend, 0, 0), loc=(0, 0, 0), scale=(1, 1, 1))
            for fname in ("Feather_Sec_01", "Feather_Sec_02", "Feather_Pri_01", "Feather_Pri_02"):
                key_bone(f"{fname}{side}", frame, (0, 0, 0), loc=(0, 0, 0), scale=(1, 1, 1))
        b = pitch_blend
        # Sleek streamlined flight legs swept cleanly flush along undertail coverts (zero dangling, zero U-loop!)
        th_fly = -48.0 * s_th_ax
        sh_fly = -24.0 * s_sh_ax
        ta_fly = -32.0 * s_ta_ax
        ft_fly = -36.0
        if from_crouch:
            pelv_rx = -21.0 * (1.0 - b) + (-34.0) * b
            pelv_dz = (-0.016 * (1.0 - b) + (-0.018 * up * p_eff) * b) * S
            th_rx = 16.0 * (1.0 - b) + th_fly * b
            sh_rx = (16.0 * s_shin) * (1.0 - b) + sh_fly * b
            ta_rx = 12.0 * (1.0 - b) + ta_fly * b
            ft_rx = -12.0 * (1.0 - b) + ft_fly * b
        else:
            pelv_rx = -34.0 * b; pelv_dz = -0.018 * S * up * p_eff * b
            th_rx, sh_rx, ta_rx, ft_rx = th_fly * b, sh_fly * b, ta_fly * b, ft_fly * b
        spine_rx, chest_rx = -6.0 * b, -4.0 * b
        n1_rx, n2_rx, hd_rx = 16.0 * b, 12.0 * b, 12.0 * b
        tail_rx, tail_fan = 12.0 * b + 3.5 * up * p_eff, (8.0 + 4.0 * up * (1.0 - glide_blend) + 6.0 * glide_blend) * b
        toe_curl = -32.0 * b * (1.0 - flare) * (1.0 - td_blend)

        if flare > 0.0:
            pelv_rx = pelv_rx * (1.0 - flare) + 4.0 * flare
            pelv_dz = pelv_dz * (1.0 - flare) + (-0.010 * S * up * (1.0 - glide_blend)) * flare
            spine_rx = spine_rx * (1.0 - flare) + 2.0 * flare
            chest_rx = chest_rx * (1.0 - flare) + 2.0 * flare
            n1_rx = n1_rx * (1.0 - flare) + (-6.0) * flare
            n2_rx = n2_rx * (1.0 - flare) + 2.0 * flare
            hd_rx = hd_rx * (1.0 - flare) + 4.0 * flare
            th_rx = th_rx * (1.0 - flare) + 22.0 * flare
            sh_rx = sh_rx * (1.0 - flare) + (10.0 * s_shin) * flare
            ta_rx = ta_rx * (1.0 - flare) + (-10.0) * flare
            ft_rx = ft_rx * (1.0 - flare) + 8.0 * flare
            tail_rx = tail_rx * (1.0 - flare) + (-16.0) * flare
            tail_fan = tail_fan * (1.0 - flare) + 24.0 * flare

        if td_blend > 0.0:
            pelv_rx = pelv_rx * (1.0 - td_blend) + (-8.0) * td_blend
            pelv_dz = pelv_dz * (1.0 - td_blend) + (-0.010 * S) * td_blend
            spine_rx *= (1.0 - td_blend); chest_rx *= (1.0 - td_blend)
            n1_rx = n1_rx * (1.0 - td_blend) + (-4.0) * td_blend
            n2_rx = n2_rx * (1.0 - td_blend) + 2.0 * td_blend
            hd_rx = hd_rx * (1.0 - td_blend) + 2.0 * td_blend
            th_rx = th_rx * (1.0 - td_blend) + 12.0 * td_blend
            sh_rx = sh_rx * (1.0 - td_blend) + (12.0 * s_shin) * td_blend
            ta_rx = ta_rx * (1.0 - td_blend) + 10.0 * td_blend
            ft_rx = ft_rx * (1.0 - td_blend) + (-10.0) * td_blend
            tail_rx = tail_rx * (1.0 - td_blend) + 2.0 * td_blend
            tail_fan *= (1.0 - td_blend)

        key_bone("Pelvis", frame, (pelv_rx, 0, 0), loc=local_off(arm, "Pelvis", 0, 0, pelv_dz))
        key_bone("Spine", frame, (spine_rx, 0, 0))
        key_bone("Chest", frame, (chest_rx, 0, 0), scale=(1, 1, 1))
        key_bone("Neck_01", frame, (n1_rx, 0, 0))
        key_bone("Neck_02", frame, (n2_rx, 0, 0), scale=(1, 1, 1))
        key_bone("Head", frame, (hd_rx, 0, 0))
        key_bone("Beak_Upper", frame, (0, 0, 0)); key_bone("Beak_Lower", frame, (0, 0, 0))
        for side in (".L", ".R"):
            key_bone(f"Thigh{side}", frame, (th_rx, 0, 0))
            key_bone(f"Shin{side}", frame, (sh_rx, 0, 0))
            key_bone(f"Tarsus{side}", frame, (ta_rx, 0, 0))
            key_bone(f"Foot{side}", frame, (ft_rx, 0, 0))
        key_toes(frame, toe_curl)
        key_bone("Tail_Base", frame, (tail_rx, 0, 0))
        key_bone("Tail_Feather.L", frame, (0, 0, tail_fan)); key_bone("Tail_Feather.R", frame, (0, 0, -tail_fan))

    def set_eat_pose(frame, dip=0.0, yaw=0.0, head_roll=0.0, head_nod=0.0, beak_open=0.0, blink_val=0.0):
        key_neutral_wings(frame); key_blink(frame, blink_val); key_toes(frame, 0.0)
        d = max(0.0, min(1.0, dip))
        key_bone("Pelvis", frame, (peck_cfg["pelv_rx"] * d, 0.0, 0.0),
                 loc=local_off(arm, "Pelvis", 0.0, peck_cfg["pelv_dy"] * d, peck_cfg["pelv_dz"] * d))
        key_bone("Spine", frame, (peck_cfg["sp_rx"] * d, 0.0, 0.0))
        key_bone("Chest", frame, (peck_cfg["ch_rx"] * d, 0.0, 0.0), scale=(1.0, 1.0, 1.0))
        key_bone("Neck_01", frame, (peck_cfg["n1_rx"] * d + 0.35 * head_nod, 0.40 * yaw, 0.0))
        key_bone("Neck_02", frame, (peck_cfg["n2_rx"] * d + 0.35 * head_nod, 0.30 * yaw, 0.0), scale=(1.0, 1.0, 1.0))
        key_bone("Head", frame, (peck_cfg["hd_rx"] * d + 0.55 * head_nod, 0.30 * yaw, head_roll))
        key_bone("Beak_Upper", frame, (7.0 * beak_open, 0.0, 0.0))
        key_bone("Beak_Lower", frame, (-15.0 * beak_open, 0.0, 0.0))
        key_bone("Tail_Base", frame, (10.0 * d, 0.0, 0.0))
        key_bone("Tail_Feather.L", frame, (0.0, 0.0, 0.0)); key_bone("Tail_Feather.R", frame, (0.0, 0.0, 0.0))
        for side in (".L", ".R"):
            key_bone(f"Thigh{side}", frame, (peck_cfg["th_rx"] * d, 0.0, 0.0))
            key_bone(f"Shin{side}", frame, (peck_cfg["sh_rx"] * d, 0.0, 0.0))
            key_bone(f"Tarsus{side}", frame, (peck_cfg["ta_rx"] * d, 0.0, 0.0))
            key_bone(f"Foot{side}", frame, (peck_cfg["ft_rx"] * d, 0.0, 0.0))

    def eval_eat_sequence(local_f):
        def sm(x):
            x = max(0.0, min(1.0, x))
            return x * x * (3.0 - 2.0 * x)
        def ik(t, knots):
            if t <= knots[0][0]:
                return knots[0][1]
            for i in range(len(knots) - 1):
                t0, v0 = knots[i]; t1, v1 = knots[i + 1]
                if t0 <= t <= t1:
                    return v0 + (v1 - v0) * sm((t - t0) / max(t1 - t0, 1e-6))
            return knots[-1][1]
        dip = ik(local_f, [(0,0.0),(10,0.22),(17,0.35),(21,0.55),(25,1.00),(26,1.00),(31,0.50),(37,0.56),(41,1.00),(42,1.00),(47,0.48),(53,0.56),(57,1.00),(58,1.00),(65,0.35),(73,0.0),(93,0.0)])
        yaw = ik(local_f, [(0,0.0),(9,10.0),(17,0.0),(29,0.0),(36,-16.0),(45,-16.0),(52,18.0),(61,18.0),(72,4.0),(86,0.0),(93,0.0)])
        hr = ik(local_f, [(0,0.0),(8,14.0),(15,0.0),(32,-7.0),(37,0.0),(48,8.0),(53,0.0),(74,-5.0),(88,0.0),(93,0.0)])
        hn = ik(local_f, [(0,0.0),(66,0.0),(72,11.0),(76,2.0),(80,7.0),(86,0.0),(93,0.0)])
        bo = ik(local_f, [(0,0.0),(21,0.0),(23.5,0.72),(25,0.05),(28,0.30),(31,0.0),(37,0.0),(39.5,0.72),(41,0.05),(44,0.28),(47,0.0),(53,0.0),(55.5,0.78),(57,0.05),(64,0.0),(67,0.55),(70,0.08),(73,0.62),(76,0.05),(79,0.40),(82,0.0),(93,0.0)])
        return (dip, yaw, hr, hn, bo)

    arm.animation_data_create()

    idle_act = bpy.data.actions.new("Bird_Idle"); idle_act.use_fake_user = True
    arm.animation_data.action = idle_act; reset_pose()
    for f in range(1, 73):
        set_idle_pose(f, (f - 1) / 24.0, blink_val=eval_blink(float(f), [18.0, 54.0]), use_coo=False)
        key_bone("Root", f, (0, 0, 0), loc=(0, 0, 0))

    walk_act = bpy.data.actions.new("Bird_Walk"); walk_act.use_fake_user = True
    arm.animation_data.action = walk_act; reset_pose()
    for f in range(1, 25):
        set_walk_pose(float(f), 2 * math.pi * (f - 1) / 24.0, walk_amp=1.0, blink_val=eval_blink(float(f), [12.0]), use_coo=False)
        key_bone("Root", f, (0, 0, 0), loc=(0, 0, 0))

    fly_act = bpy.data.actions.new("Bird_Fly"); fly_act.use_fake_user = True
    arm.animation_data.action = fly_act; reset_pose()
    for i in range(13):
        ff = 1.0 + 0.5 * i
        set_fast_flap_pose(ff, 2.0 * math.pi * (ff - 1.0) / 3.0, power=1.0, pitch_blend=1.0, blink_val=0.0)
        key_bone("Root", ff, (0, 0, 0), loc=(0, 0, 0))

    land_act = bpy.data.actions.new("Bird_Land"); land_act.use_fake_user = True
    arm.animation_data.action = land_act; reset_pose()
    for i in range(65):
        ff = 1.0 + 0.5 * i
        fl_t = max(0.0, min(1.0, (ff - 7.0) / 20.0)); fl_sm = fl_t * fl_t * (3.0 - 2.0 * fl_t)
        td_t = max(0.0, min(1.0, (ff - 28.0) / 5.0)); td_sm = td_t * td_t * (3.0 - 2.0 * td_t)
        set_fast_flap_pose(ff, 2.0 * math.pi * (ff - 1.0) / 2.8, power=1.0, pitch_blend=1.0, flare=fl_sm, td_blend=td_sm)
        key_bone("Root", ff, (0, 0, 0), loc=(0, 0, 0))
    for f in range(34, 49):
        u_rec = min(1.0, (f - 33.0) / 10.0); rec = u_rec * u_rec * (3.0 - 2.0 * u_rec)
        set_idle_pose(f, (f - 34) / 24.0, blink_val=eval_blink(float(f), [43.0]), use_coo=False)
        if rec < 1.0:
            key_bone("Pelvis", f, (-8.0 * (1.0 - rec), 0, 0), loc=local_off(arm, "Pelvis", 0, 0, -0.010 * S * (1.0 - rec)))
            for side in (".L", ".R"):
                key_bone(f"Thigh{side}", f, (12.0 * (1.0 - rec), 0, 0))
                key_bone(f"Shin{side}", f, (12.0 * s_shin * (1.0 - rec), 0, 0))
                key_bone(f"Tarsus{side}", f, (10.0 * (1.0 - rec), 0, 0))
                key_bone(f"Foot{side}", f, (-10.0 * (1.0 - rec), 0, 0))
        key_bone("Root", f, (0, 0, 0), loc=(0, 0, 0))

    eat_act = bpy.data.actions.new("Bird_Eat"); eat_act.use_fake_user = True
    arm.animation_data.action = eat_act; reset_pose()
    for f in range(1, 97):
        dip, yw, hr, hn, bo = eval_eat_sequence(float(f - 1))
        set_eat_pose(f, dip=dip, yaw=yw, head_roll=hr, head_nod=hn, beak_open=bo, blink_val=eval_blink(float(f), [12.0, 82.0]))
        key_bone("Root", f, (0, 0, 0), loc=(0, 0, 0))

    combo_act = bpy.data.actions.new("Bird_Walk_And_Fly"); combo_act.use_fake_user = True
    arm.animation_data.action = combo_act; reset_pose()
    for f in range(1, 27):
        set_idle_pose(f, (f - 1) / 24.0, blink_val=eval_blink(float(f), DEMO_BLINKS), use_coo=True)
        p, rdeg = kin[float(f)]; key_bone("Root", f, rdeg, loc=(p.x, p.y, p.z))
    for f in range(27, 97):
        wamp = min(1.0, (f - 26.0) / 8.0) * min(1.0, (97.0 - f) / 6.0)
        set_walk_pose(float(f), 2 * math.pi * (f - 27.0) / 20.0, walk_amp=wamp, blink_val=eval_blink(float(f), DEMO_BLINKS), use_coo=True)
        p, rdeg = kin[float(f)]; key_bone("Root", f, rdeg, loc=(p.x, p.y, p.z))
    for f in range(97, 104):
        t = min(1.0, (f - 96.0) / 6.0)
        set_walk_pose(float(f), 0.0, walk_amp=0.0, blink_val=eval_blink(float(f), DEMO_BLINKS), use_coo=True)
        key_bone("Pelvis", f, (-3 - 18 * t, 0, 0), loc=local_off(arm, "Pelvis", 0, 0, -0.016 * S * t))
        for side in (".L", ".R"):
            key_bone(f"Thigh{side}", f, (16 * t, 0, 0)); key_bone(f"Shin{side}", f, (16 * s_shin * t, 0, 0))
            key_bone(f"Tarsus{side}", f, (12 * t, 0, 0)); key_bone(f"Foot{side}", f, (-12 * t, 0, 0))
        p, rdeg = kin[float(f)]; key_bone("Root", f, rdeg, loc=(p.x, p.y, p.z))

    f = 104.0
    while f <= 238.01:
        blend = min(1.0, max(0.0, (f - 103.0) / 10.0))
        fl_t = max(0.0, min(1.0, (f - 212.0) / 20.0)); fl_sm = fl_t * fl_t * (3.0 - 2.0 * fl_t)
        td_t = max(0.0, min(1.0, (f - 233.0) / 5.0)); td_sm = td_t * td_t * (3.0 - 2.0 * td_t)
        ph, power = eval_wing_phase_and_power(f)
        g_bl = eval_glide(f)
        p, rdeg = kin[round(f * 2.0) / 2.0]
        set_fast_flap_pose(f, ph, power=power, pitch_blend=blend, blink_val=eval_blink(f, DEMO_BLINKS), from_crouch=True, flare=fl_sm, td_blend=td_sm, root_z=p.z, glide_blend=g_bl)
        key_bone("Root", f, rdeg, loc=(p.x, p.y, p.z))
        f += 0.5

    for f in range(239, 271):
        c_t = max(0.0, min(1.0, (f - 239.0) / 7.0)); cush = 1.0 - (c_t * c_t * (3.0 - 2.0 * c_t))
        wamp = min(1.0, max(0.0, (f - 241.0) / 5.0)) * min(1.0, max(0.0, (271.0 - f) / 8.0)) * 0.80
        set_walk_pose(float(f), 2.0 * math.pi * (f - 241.0) / 15.0, walk_amp=wamp, blink_val=eval_blink(float(f), DEMO_BLINKS), use_coo=False)
        if cush > 1e-4:
            cur_rx = degrees(arm.pose.bones["Pelvis"].rotation_euler.x)
            key_bone("Pelvis", f, (cur_rx * (1.0 - cush) + (-8.0) * cush, 0, 0), loc=local_off(arm, "Pelvis", 0, 0, -0.010 * S * cush))
            for side in (".L", ".R"):
                key_bone(f"Thigh{side}", f, (degrees(arm.pose.bones[f"Thigh{side}"].rotation_euler.x) * (1.0 - cush) + 12.0 * cush, 0, 0))
                key_bone(f"Shin{side}", f, (degrees(arm.pose.bones[f"Shin{side}"].rotation_euler.x) * (1.0 - cush) + 12.0 * s_shin * cush, 0, 0))
                key_bone(f"Tarsus{side}", f, (degrees(arm.pose.bones[f"Tarsus{side}"].rotation_euler.x) * (1.0 - cush) + 10.0 * cush, 0, 0))
                key_bone(f"Foot{side}", f, (degrees(arm.pose.bones[f"Foot{side}"].rotation_euler.x) * (1.0 - cush) + (-10.0) * cush, 0, 0))
        p, rdeg = kin[float(f)]; key_bone("Root", f, rdeg, loc=(p.x, p.y, p.z))

    for f in range(271, 365):
        dip, yw, hr, hn, bo = eval_eat_sequence(float(f - 271))
        set_eat_pose(f, dip=dip, yaw=yw, head_roll=hr, head_nod=hn, beak_open=bo, blink_val=eval_blink(float(f), DEMO_BLINKS))
        p, rdeg = kin[float(f)]; key_bone("Root", f, rdeg, loc=(p.x, p.y, p.z))

    for f in range(365, DEMO_END_FRAME + 1):
        set_idle_pose(f, (f - 365) / 24.0, blink_val=eval_blink(float(f), DEMO_BLINKS), use_coo=True)
        p, rdeg = kin[float(f)]; key_bone("Root", f, rdeg, loc=(p.x, p.y, p.z))

    if custom_anim_script:
        spec = importlib.util.spec_from_file_location("bird_custom_anims", str(custom_anim_script))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        if not hasattr(mod, "build_custom_actions"):
            raise RigError(f"--custom-anim-script {custom_anim_script} defines no build_custom_actions(arm, ctx)")
        print(f"Running custom animation hook: {custom_anim_script}")
        mod.build_custom_actions(arm, {
            "key_bone": key_bone, "key_blink": key_blink, "key_neutral_wings": key_neutral_wings,
            "reset_pose": reset_pose, "local_off": lambda b, x, y, z: local_off(arm, b, x, y, z),
            "landmarks": lm, "peck_cfg": peck_cfg, "eval_blink": eval_blink,
        })

    return trajectory_pos, P_LAND, FWD_LAND


# ---------------------------------------------------------------------------
# 4. Zero-Unweighted Binding + Rigid Cranium + Adaptive Beak Split & Mouth
# ---------------------------------------------------------------------------
def count_unweighted(obj) -> int:
    return sum(1 for v in obj.data.vertices if sum(g.weight for g in v.groups) < 0.01)


def fix_unweighted_vertices(obj, arm, max_dist: float):
    me = obj.data
    unw_indices = [v.index for v in me.vertices if sum(g.weight for g in v.groups) < 0.01]
    if not unw_indices:
        print(f"  [{obj.name}] 0 unweighted vertices (100% bound!)")
        return

    deform_bones = [b for b in arm.data.bones if b.use_deform]
    heads = np.array([b.head_local[:] for b in deform_bones], dtype=np.float32)
    tails = np.array([b.tail_local[:] for b in deform_bones], dtype=np.float32)
    segs = tails - heads
    seg_len2 = np.maximum(np.sum(segs * segs, axis=1), 1e-10)

    pts = get_mesh_coords(obj)[unw_indices]
    best_bone_idx = np.empty(len(unw_indices), dtype=np.int32)
    batch = 50000
    for s0 in range(0, len(unw_indices), batch):
        p = pts[s0:s0 + batch]
        diff = p[:, None, :] - heads[None, :, :]
        t = np.clip(np.sum(diff * segs[None, :, :], axis=2) / seg_len2[None, :], 0.0, 1.0)
        proj = heads[None, :, :] + t[:, :, None] * segs[None, :, :]
        d2 = np.sum((p[:, None, :] - proj) ** 2, axis=2)
        best_bone_idx[s0:s0 + batch] = np.argmin(d2, axis=1)
        far = np.sqrt(np.min(d2, axis=1)) > max_dist
        if np.any(far):
            n_far = int(np.count_nonzero(far))
            ex = p[np.argmax(far)]
            raise RigError(
                f"{obj.name}: {n_far} unweighted vertices lie more than {max_dist:.3f} m from every deform bone "
                f"(first at {ex[0]:+.3f},{ex[1]:+.3f},{ex[2]:+.3f}). Stray geometry, a detached island or a mis-scaled part: "
                f"clean the mesh, or raise --max-bind-distance only if that geometry is real (long tail, crest)."
            )

    unw_arr = np.array(unw_indices, dtype=np.int32)
    summary = {}
    for bi, b in enumerate(deform_bones):
        mask = best_bone_idx == bi
        if np.any(mask):
            idxs = unw_arr[mask].tolist()
            vg = obj.vertex_groups.get(b.name) or obj.vertex_groups.new(name=b.name)
            vg.add(idxs, 1.0, 'REPLACE')
            summary[b.name] = len(idxs)
    rem = count_unweighted(obj)
    if rem:
        raise RigError(f"{obj.name} still has {rem} unweighted vertices after the nearest-bone fix")
    print(f"  [{obj.name}] Fixed {len(unw_indices)} unweighted vertices -> {summary} (0 remaining!)")


def split_beak_and_lock_cranium(bird, head_lm: dict, target_h: float, S: float):
    """Split upper/lower beak cleanly along THIS mesh's curved bill cross-section & mouth commissure,
    protecting any hooked upper-bill overhang and keeping the throat/gape corner pinhole-free,
    and C1-lock the cranium above the neck to 100% Head so eyelids never drift!
    """
    y_tip = head_lm["beak_tip_y"]
    y_base = head_lm["beak_base_y"]
    bill_len = head_lm["bill_len"]
    z0 = head_lm["seam_base_z"]
    z1 = head_lm["seam_tip_z"]
    max_w = max(0.024 * S, head_lm["base_half_w"] * 1.25)
    prof = head_lm.get("bill_profile") or []
    prof_y = np.array([p[0] for p in prof], dtype=np.float64) if prof else None
    prof_zmin = np.array([p[1] for p in prof], dtype=np.float64) if prof else None
    prof_zmax = np.array([p[2] for p in prof], dtype=np.float64) if prof else None

    # Front overhanging upper-bill tip guard: never slice the hooked upper tip into Beak_Lower!
    tip_guard_y = y_tip + max(0.010 * S, 0.09 * bill_len)

    def z_seam(y):
        if prof_y is not None and len(prof_y) >= 3:
            zmn = float(np.interp(y, prof_y, prof_zmin))
            zmx = float(np.interp(y, prof_y, prof_zmax))
            return zmn + 0.43 * (zmx - zmn)
        u = max(0.0, min(1.0, (y_base - y) / max(bill_len, 1e-5)))
        return z0 + (z1 - z0) * u + 0.0025 * S * sin(u * math.pi)

    mesh = bird.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table(); bm.edges.ensure_lookup_table(); bm.verts.ensure_lookup_table()

    lower_faces, upper_faces = set(), set()
    z_lo = head_lm["base_z_min"] + 0.001 * S
    z_hi = max(head_lm["base_z_max"], head_lm["tip_z_max"]) + 0.015 * S
    for f in bm.faces:
        c = f.calc_center_median()
        if c.y < y_base + 0.002 * S and abs(c.x) < max_w and z_lo < c.z < z_hi:
            if c.y < tip_guard_y:
                upper_faces.add(f)
            elif c.z < z_seam(c.y):
                lower_faces.add(f)
            else:
                upper_faces.add(f)

    # Split ONLY along the actual mouth commissure forward of the gape hinge (prevents chin pinholes!)
    seam_edges = [
        e for e in bm.edges
        if len(e.link_faces) == 2 and (
            (e.link_faces[0] in lower_faces and e.link_faces[1] in upper_faces) or
            (e.link_faces[1] in lower_faces and e.link_faces[0] in upper_faces)
        ) and (0.5 * (e.verts[0].co.y + e.verts[1].co.y) < y_base - 0.002 * S)
    ]
    if seam_edges:
        bmesh.ops.split_edges(bm, edges=seam_edges)

    part_layer = bm.verts.layers.int.get("beak_part") or bm.verts.layers.int.new("beak_part")
    for v in bm.verts:
        v[part_layer] = 0
    for f in upper_faces:
        if f.is_valid:
            for v in f.verts:
                v[part_layer] = 1
    for f in lower_faces:
        if f.is_valid:
            for v in f.verts:
                v[part_layer] = 2

    bm.to_mesh(mesh); bm.free(); mesh.update()

    part_vals = np.zeros(len(mesh.vertices), dtype=np.int32)
    mesh.attributes["beak_part"].data.foreach_get("value", part_vals)
    all_cos = get_mesh_coords(bird)

    vg_h = bird.vertex_groups["Head"]
    vg_u = bird.vertex_groups["Beak_Upper"]
    vg_l = bird.vertex_groups["Beak_Lower"]

    # Rigid cranium lock strictly inside the HEAD cylinder (never hijack raised open wings at Z > 0.815*H!)
    z_pure = 0.875 * target_h
    z_blend = 0.815 * target_h
    head_max_x = max(0.080 * S, head_lm.get("max_skull_half_w", 0.055 * S) * 1.28)
    head_max_y = head_lm["head_center_y"] + 0.095 * S
    in_head_xy = (np.abs(all_cos[:, 0]) < head_max_x) & (all_cos[:, 1] < head_max_y)
    pure_head = np.nonzero(in_head_xy & (all_cos[:, 2] >= z_pure) & (part_vals == 0))[0].tolist()
    if pure_head:
        for vg in bird.vertex_groups:
            vg.remove(pure_head)
        vg_h.add(pure_head, 1.0, 'REPLACE')

    vgs_by_idx = {vg.index: vg for vg in bird.vertex_groups}
    neck_blend = np.nonzero(in_head_xy & (all_cos[:, 2] > z_blend) & (all_cos[:, 2] < z_pure) & (part_vals == 0))[0]
    for idx in neck_blend.tolist():
        v = mesh.vertices[idx]
        tz = max(0.0, min(1.0, (v.co.z - z_blend) / max(z_pure - z_blend, 1e-6)))
        sm = tz * tz * (3.0 - 2.0 * tz)
        existing = [(g.group, g.weight) for g in v.groups]
        tot = sum(w for _, w in existing)
        if tot > 1e-6:
            h_w = sm
            for gi, w in existing:
                nw = (w / tot) * (1.0 - sm)
                if gi == vg_h.index:
                    h_w += nw
                else:
                    vgs_by_idx[gi].add([idx], nw, 'REPLACE')
            vg_h.add([idx], h_w, 'REPLACE')
        else:
            vg_h.add([idx], 1.0, 'REPLACE')

    beak_v = np.nonzero(part_vals > 0)[0].tolist()
    for vg in bird.vertex_groups:
        vg.remove(beak_v)

    fade_len = min(0.018 * S, bill_len * 0.28)
    for idx in beak_v:
        co = mesh.vertices[idx].co
        p = int(part_vals[idx])
        if p == 2:
            t = max(0.0, min(1.0, (y_base + 0.004 * S - co.y) / max(fade_len, 1e-5)))
            vg_l.add([idx], t, 'REPLACE')
            if 1.0 - t > 1e-4:
                vg_h.add([idx], 1.0 - t, 'REPLACE')
        elif p == 1:
            t = max(0.0, min(1.0, (y_base - co.y) / max(fade_len * 1.2, 1e-5)))
            t *= max(0.0, min(1.0, (head_lm["base_z_max"] + 0.004 * S - co.z) / (0.014 * S)))
            if t > 1e-4:
                vg_u.add([idx], t, 'REPLACE')
            if 1.0 - t > 1e-4:
                vg_h.add([idx], 1.0 - t, 'REPLACE')


def clean_fly_wing_weights(bird_fly, arm, lm: dict, max_dist: float):
    """Strip stray torso/head/leg envelope bleed off the outstretched wings on Bird_Mesh_Fly
    so EVERY wing feather moves cleanly and rigidly with its wing chain (zero frozen shoulders!).
    """
    S = lm["scale"]
    target_h = lm["height"]
    cos = get_mesh_coords(bird_fly)
    wing_x_cut = max(0.125 * S, lm["wing_pts"][0][0] * 1.15)
    outer_clav_cut = max(0.175 * S, lm["wing_pts"][1][0] * 0.90)

    is_wing_z = cos[:, 2] > 0.16 * target_h
    left_wing = np.nonzero((cos[:, 0] > wing_x_cut) & is_wing_z)[0].tolist()
    right_wing = np.nonzero((cos[:, 0] < -wing_x_cut) & is_wing_z)[0].tolist()
    left_outer = np.nonzero((cos[:, 0] > outer_clav_cut) & is_wing_z)[0].tolist()
    right_outer = np.nonzero((cos[:, 0] < -outer_clav_cut) & is_wing_z)[0].tolist()

    wing_prefixes = ("Clavicle", "Wing_", "Feather_")
    for vg in bird_fly.vertex_groups:
        is_wing_l = vg.name.endswith(".L") and vg.name.startswith(wing_prefixes)
        is_wing_r = vg.name.endswith(".R") and vg.name.startswith(wing_prefixes)
        if not is_wing_l and left_wing:
            vg.remove(left_wing)
        if not is_wing_r and right_wing:
            vg.remove(right_wing)
    if left_outer and "Clavicle.L" in bird_fly.vertex_groups:
        bird_fly.vertex_groups["Clavicle.L"].remove(left_outer)
    if right_outer and "Clavicle.R" in bird_fly.vertex_groups:
        bird_fly.vertex_groups["Clavicle.R"].remove(right_outer)

    # Re-bind any wing edge vertex that became unweighted strictly to its nearest wing bone!
    fix_unweighted_vertices(bird_fly, arm, max_dist)

    # Verify zero outer wing vertices remain attached to Head!
    vg_h_idx = bird_fly.vertex_groups["Head"].index
    hijacked = sum(
        1 for i in (left_wing + right_wing)
        if any(g.group == vg_h_idx and g.weight > 0.01 for g in bird_fly.data.vertices[i].groups)
    )
    if hijacked:
        raise RigError(f"Bird_Mesh_Fly still has {hijacked} wing vertices bound to Head (hijacked_by_head must be 0)")
    print(f"  [Bird_Mesh_Fly] Cleaned wing weights (L={len(left_wing):,}, R={len(right_wing):,}, hijacked_by_head=0)")
    return {"wing_verts_l": len(left_wing), "wing_verts_r": len(right_wing), "hijacked_by_head": hijacked}


def add_inner_mouth_for_mesh(arm, head_lm: dict, S: float, suffix: str) -> list[bpy.types.Object]:
    """Build inner mouth cavity, upper palate, lower trough & tongue strictly inside THIS mesh's closed bill."""
    def get_or_make_mat(name, col, rough):
        if name in bpy.data.materials:
            return bpy.data.materials[name]
        m = bpy.data.materials.new(name); m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = col
        b.inputs["Roughness"].default_value = rough
        return m

    mouth_mat = get_or_make_mat("InnerMouth_Mat", (0.10, 0.030, 0.040, 1.0), 0.50)
    beak_dark_mat = get_or_make_mat("BeakInnerShell_Mat", (0.08, 0.08, 0.09, 1.0), 0.55)
    tongue_mat = get_or_make_mat("Tongue_Mat", (0.42, 0.14, 0.17, 1.0), 0.35)

    prev_pos = arm.data.pose_position
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()

    def attach(obj, bone_name):
        b = arm.data.bones[bone_name]
        bm = arm.matrix_world @ b.matrix_local.copy()
        bm.translation = arm.matrix_world @ b.tail_local
        obj.parent = arm; obj.parent_type = 'BONE'; obj.parent_bone = bone_name
        obj.matrix_parent_inverse = bm.inverted()

    y_base = head_lm["beak_base_y"]
    y_tip = head_lm["beak_tip_y"]
    z0 = head_lm["seam_base_z"]
    z1 = head_lm["seam_tip_z"]
    bill_h = max(0.016 * S, head_lm["base_z_max"] - head_lm["base_z_min"])
    bill_w = max(0.010 * S, head_lm["base_half_w"])

    objs = []
    # Back-of-mouth throat plug tucked safely INSIDE the skull right behind beak_base_y (never pokes through nose/chin!)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=1.0, location=(0.0, y_base + 0.010 * S, z0))
    inner = bpy.context.active_object; inner.name = f"Beak_InnerMouth_{suffix}"
    inner.scale = (min(0.012 * S, bill_w * 0.58), 0.011 * S, min(0.009 * S, bill_h * 0.28))
    bpy.ops.object.transform_apply(scale=True)
    inner.data.materials.append(mouth_mat)
    attach(inner, "Head")
    objs.append(inner)

    def add_taper(name, p_base, p_tip, rx, rz, tip_sc, bone_name, mat):
        vec = Vector(p_tip) - Vector(p_base)
        if vec.length < 1e-4:
            return None
        mid = (Vector(p_base) + Vector(p_tip)) * 0.5
        bpy.ops.mesh.primitive_cone_add(vertices=18, radius1=1.0, radius2=tip_sc, depth=1.0, location=(0, 0, 0))
        obj = bpy.context.active_object; obj.name = name
        obj.scale = (rx, rz, vec.length)
        bpy.ops.object.transform_apply(scale=True)
        obj.rotation_mode = 'QUATERNION'
        obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(vec.normalized())
        obj.location = mid
        bpy.ops.object.transform_apply(rotation=True)
        obj.data.materials.append(mat)
        attach(obj, bone_name)
        return obj

    # Keep inner palate, lower trough & tongue tucked snugly INSIDE curved/hooked bills (never hanging below upper arch!)
    y_end_palate = y_base - (y_base - y_tip) * 0.62
    y_end_lower = y_base - (y_base - y_tip) * 0.65
    prof = head_lm.get("bill_profile") or []
    if prof and len(prof) >= 3:
        py = np.array([p[0] for p in prof], dtype=np.float64)
        zmn_p = float(np.interp(y_end_palate, py, [p[1] for p in prof]))
        zmx_p = float(np.interp(y_end_palate, py, [p[2] for p in prof]))
        z_pal_end = zmn_p + 0.66 * (zmx_p - zmn_p)
        z_low_end = zmn_p + 0.28 * (zmx_p - zmn_p)
    else:
        z_pal_end = 0.4 * z0 + 0.6 * z1 + 0.005 * S
        z_low_end = 0.4 * z0 + 0.6 * z1 - 0.003 * S
    o1 = add_taper(f"Beak_Palate_{suffix}", (0.0, y_base + 0.002 * S, z0 + 0.006 * S), (0.0, y_end_palate, z_pal_end),
                   min(0.007 * S, bill_w * 0.40), min(0.0028 * S, bill_h * 0.12), 0.14, "Beak_Upper", beak_dark_mat)
    o2 = add_taper(f"Beak_LowerInner_{suffix}", (0.0, y_base + 0.002 * S, z0 - 0.004 * S), (0.0, y_end_lower, z_low_end),
                   min(0.006 * S, bill_w * 0.35), min(0.0020 * S, bill_h * 0.09), 0.14, "Beak_Lower", beak_dark_mat)
    o3 = add_taper(f"Beak_Tongue_{suffix}", (0.0, y_base + 0.002 * S, z0 - 0.002 * S), (0.0, y_base - (y_base - y_tip) * 0.50, 0.5 * (z0 + z_low_end) + 0.001 * S),
                   min(0.004 * S, bill_w * 0.24), min(0.0018 * S, bill_h * 0.08), 0.22, "Beak_Lower", tongue_mat)
    for o in (o1, o2, o3):
        if o:
            objs.append(o)

    arm.data.pose_position = prev_pos
    bpy.context.view_layer.update()
    return objs


# ---------------------------------------------------------------------------
# 5. Stage Scene (Sky, Plaza, Crumbs, Sun, Camera, Swap Keys, Optional Audio)
# ---------------------------------------------------------------------------
def stage_scene(arm, idle_group, fly_group, lm, trajectory_pos, p_land, fwd_land, coo_audio: Path | None, flap_audio: Path | None):
    scene = bpy.context.scene
    S = lm["scale"]

    for obj in (idle_group[0], fly_group[0]):
        for mat in obj.data.materials:
            if mat and mat.use_nodes:
                for n in mat.node_tree.nodes:
                    if n.type == 'TEX_IMAGE' and n.image and n.outputs["Color"].is_linked:
                        mat.node_tree.nodes.active = n
                        break

    # Seamless visibility swaps for BOTH meshes AND their matched eyelids/inner-mouth parts:
    #   1..103 Idle -> 104..238 Fly -> 239..396 Idle
    for prop in ("hide_viewport", "hide_render"):
        for obj in idle_group:
            setattr(obj, prop, False); obj.keyframe_insert(data_path=prop, frame=1)
            setattr(obj, prop, False); obj.keyframe_insert(data_path=prop, frame=103)
            setattr(obj, prop, True);  obj.keyframe_insert(data_path=prop, frame=104)
            setattr(obj, prop, True);  obj.keyframe_insert(data_path=prop, frame=238)
            setattr(obj, prop, False); obj.keyframe_insert(data_path=prop, frame=239)
        for obj in fly_group:
            setattr(obj, prop, True);  obj.keyframe_insert(data_path=prop, frame=1)
            setattr(obj, prop, True);  obj.keyframe_insert(data_path=prop, frame=103)
            setattr(obj, prop, False); obj.keyframe_insert(data_path=prop, frame=104)
            setattr(obj, prop, False); obj.keyframe_insert(data_path=prop, frame=238)
            setattr(obj, prop, True);  obj.keyframe_insert(data_path=prop, frame=239)

    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world; world.use_nodes = True
    wn, wl = world.node_tree.nodes, world.node_tree.links; wn.clear()
    w_out = wn.new("ShaderNodeOutputWorld")
    w_bg = wn.new("ShaderNodeBackground"); w_bg.inputs["Strength"].default_value = 0.90
    w_grad = wn.new("ShaderNodeValToRGB")
    w_grad.color_ramp.elements[0].position = 0.0; w_grad.color_ramp.elements[0].color = (0.76, 0.86, 0.96, 1.0)
    w_grad.color_ramp.elements[1].position = 0.55; w_grad.color_ramp.elements[1].color = (0.32, 0.56, 0.88, 1.0)
    w_sep = wn.new("ShaderNodeSeparateXYZ"); w_tex = wn.new("ShaderNodeTexCoord")
    wl.new(w_tex.outputs["Generated"], w_sep.inputs["Vector"])
    wl.new(w_sep.outputs["Z"], w_grad.inputs["Fac"])
    wl.new(w_grad.outputs["Color"], w_bg.inputs["Color"])
    wl.new(w_bg.outputs["Background"], w_out.inputs["Surface"])

    bpy.ops.mesh.primitive_plane_add(size=40.0 * S, location=(1.5 * S, 0.5 * S, 0.0))
    ground = bpy.context.active_object; ground.name = "Demo_Ground"
    gmat = bpy.data.materials.new("Plaza_Mat"); gmat.use_nodes = True
    gn, gl = gmat.node_tree.nodes, gmat.node_tree.links; gn.clear()
    g_out = gn.new("ShaderNodeOutputMaterial"); g_bsdf = gn.new("ShaderNodeBsdfPrincipled")
    g_bsdf.inputs["Roughness"].default_value = 0.85
    g_chk = gn.new("ShaderNodeTexChecker"); g_chk.inputs["Scale"].default_value = 32.0
    g_chk.inputs["Color1"].default_value = (0.64, 0.63, 0.60, 1.0)
    g_chk.inputs["Color2"].default_value = (0.48, 0.47, 0.44, 1.0)
    g_tc = gn.new("ShaderNodeTexCoord")
    gl.new(g_tc.outputs["Object"], g_chk.inputs["Vector"])
    gl.new(g_chk.outputs["Color"], g_bsdf.inputs["Base Color"])
    gl.new(g_bsdf.outputs["BSDF"], g_out.inputs["Surface"])
    ground.data.materials.append(gmat)

    crumb_mat = bpy.data.materials.new("BreadCrumb_Mat"); crumb_mat.use_nodes = True
    cn, cl = crumb_mat.node_tree.nodes, crumb_mat.node_tree.links
    cn["Principled BSDF"].inputs["Base Color"].default_value = (0.58, 0.36, 0.14, 1.0)
    cn["Principled BSDF"].inputs["Roughness"].default_value = 0.88
    c_noise = cn.new("ShaderNodeTexNoise"); c_noise.inputs["Scale"].default_value = 90.0
    c_bump = cn.new("ShaderNodeBump"); c_bump.inputs["Strength"].default_value = 0.35; c_bump.inputs["Distance"].default_value = 0.002 * S
    cl.new(c_noise.outputs["Fac"], c_bump.inputs["Height"]); cl.new(c_bump.outputs["Normal"], cn["Principled BSDF"].inputs["Normal"])

    seed_mat = bpy.data.materials.new("BirdSeed_Mat"); seed_mat.use_nodes = True
    seed_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.34, 0.24, 0.11, 1.0)
    seed_mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.72

    def make_crumb(name, pos_xy, radius, mat, vanish_frame=None, seed=0):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0, location=(pos_xy[0], pos_xy[1], radius * 0.58))
        c_obj = bpy.context.active_object; c_obj.name = name
        rng = np.random.default_rng(seed)
        for v in c_obj.data.vertices:
            v.co.x *= radius * (0.95 + 0.35 * rng.random())
            v.co.y *= radius * (0.85 + 0.35 * rng.random())
            v.co.z *= radius * (0.52 + 0.24 * rng.random())
        c_obj.data.materials.append(mat)
        if vanish_frame is not None:
            for prop in ("hide_viewport", "hide_render"):
                setattr(c_obj, prop, False); c_obj.keyframe_insert(data_path=prop, frame=1)
                setattr(c_obj, prop, False); c_obj.keyframe_insert(data_path=prop, frame=vanish_frame - 1)
                setattr(c_obj, prop, True);  c_obj.keyframe_insert(data_path=prop, frame=vanish_frame)
        return c_obj

    prev_f = scene.frame_current
    peck_targets = []
    for pf in (296, 312, 328):
        scene.frame_set(pf)
        bt_w = arm.matrix_world @ arm.pose.bones["Beak_Upper"].tail
        peck_targets.append((bt_w.x, bt_w.y, pf))
    scene.frame_set(prev_f)

    for idx_c, (cx, cy, pf) in enumerate(peck_targets):
        make_crumb(f"Bird_Crumb_Eat_{idx_c + 1}", (cx, cy), (0.0115 + 0.0015 * (idx_c % 2)) * S, crumb_mat, vanish_frame=pf + 1, seed=101 + idx_c)
    c_mid = Vector((peck_targets[0][0], peck_targets[0][1], 0.0))
    right_l = fwd_land.cross(Vector((0.0, 0.0, 1.0))).normalized()
    for idx_e, (dfwd, drt, rad, mat_e) in enumerate([
        (0.055, 0.045, 0.0085, crumb_mat), (-0.040, 0.065, 0.0065, seed_mat),
        (0.080, -0.025, 0.0075, crumb_mat), (-0.055, -0.040, 0.0060, seed_mat),
        (0.025, 0.085, 0.0090, crumb_mat), (-0.015, -0.075, 0.0070, seed_mat),
    ]):
        ep = c_mid + fwd_land * (dfwd * S) + right_l * (drt * S)
        make_crumb(f"Bird_Crumb_Scatter_{idx_e + 1}", (ep.x, ep.y), rad * S, mat_e, vanish_frame=None, seed=201 + idx_e)

    sun_data = bpy.data.lights.new("Sun_Key", type='SUN')
    sun_data.energy = 3.2; sun_data.angle = radians(2.5)
    sun_obj = bpy.data.objects.new("Sun_Key", sun_data)
    scene.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (radians(42), radians(-18), radians(35))

    cam_data = bpy.data.cameras.new("Camera")
    cam = bpy.data.objects.new("Camera", cam_data)
    scene.collection.objects.link(cam); scene.camera = cam

    target_empty = bpy.data.objects.new("Cam_Target", None)
    scene.collection.objects.link(target_empty)
    cl_c = target_empty.constraints.new('COPY_LOCATION'); cl_c.target = arm; cl_c.subtarget = "Chest"
    tr_c = cam.constraints.new('TRACK_TO'); tr_c.target = target_empty; tr_c.track_axis = 'TRACK_NEGATIVE_Z'; tr_c.up_axis = 'UP_Y'

    land_wide_off = fwd_land * (1.18 * S) + right_l * (1.24 * S) + Vector((0.0, 0.0, 0.56 * S))
    land_eat_off = fwd_land * (0.94 * S) + right_l * (0.96 * S) + Vector((0.0, 0.0, 0.36 * S))
    cam_frames = sorted(set(list(range(1, DEMO_END_FRAME + 1, 6)) + [DEMO_END_FRAME]))
    for f in cam_frames:
        p = trajectory_pos(f)
        aerial_pos = Vector((0.55 * p.x - 0.75 * S, 0.55 * p.y - 1.55 * S, 0.55 * p.z + 0.85 * S))
        if f <= 96:
            cam_pos = Vector((p.x - 0.96 * S, p.y - 0.92 * S, 0.48 * S)); lens = 46.0
        elif f <= 122:
            k = (f - 96) / 26.0; sm = k * k * (3 - 2 * k)
            cam_pos = Vector((p.x - 0.96 * S, p.y - 0.92 * S, 0.48 * S)).lerp(aerial_pos, sm); lens = 46.0 - 5.0 * sm
        elif f <= 198:
            cam_pos = aerial_pos; lens = 41.0
        elif f <= 232:
            k = (f - 198) / 34.0; sm = k * k * (3 - 2 * k)
            cam_pos = aerial_pos.lerp(p + land_wide_off + Vector((0.0, 0.0, 0.20 * S * (1.0 - sm))), sm); lens = 41.0 - 1.0 * sm
        elif f <= 244:
            cam_pos = p + land_wide_off; lens = 40.0
        elif f <= 276:
            k = (f - 244) / 32.0; sm = k * k * (3 - 2 * k)
            cam_pos = p + land_wide_off.lerp(land_eat_off, sm); lens = 40.0 + 7.0 * sm
        else:
            cam_pos = p + land_eat_off; lens = 47.0
        cam.location = cam_pos; cam.keyframe_insert(data_path="location", frame=f)
        cam.data.lens = lens; cam.data.keyframe_insert(data_path="lens", frame=f)

    if (coo_audio and coo_audio.is_file()) or (flap_audio and flap_audio.is_file()):
        scene.sequence_editor_create()
        strips = vse_strips(scene)
        if coo_audio and coo_audio.is_file():
            coo_s = strips.new_sound(name="Bird_Call_SFX", filepath=str(coo_audio), channel=1, frame_start=1)
            coo_s.frame_final_end = 108
            coo_s.volume = 0.88; coo_s.keyframe_insert(data_path="volume", frame=1)
            coo_s.volume = 0.88; coo_s.keyframe_insert(data_path="volume", frame=96)
            coo_s.volume = 0.0;  coo_s.keyframe_insert(data_path="volume", frame=106)
            lc_s = strips.new_sound(name="Bird_ClosingCall_SFX", filepath=str(coo_audio), channel=4, frame_start=360)
            lc_s.frame_final_end = DEMO_END_FRAME
            lc_s.volume = 0.0;  lc_s.keyframe_insert(data_path="volume", frame=360)
            lc_s.volume = 0.80; lc_s.keyframe_insert(data_path="volume", frame=364)
            lc_s.volume = 0.80; lc_s.keyframe_insert(data_path="volume", frame=390)
            lc_s.volume = 0.0;  lc_s.keyframe_insert(data_path="volume", frame=DEMO_END_FRAME)
        if flap_audio and flap_audio.is_file():
            trim_f = int(lm.get("takeoff_trim_frames", 24))
            to_s = strips.new_sound(name="Bird_Takeoff_SFX", filepath=str(flap_audio), channel=2, frame_start=102 - trim_f)
            to_s.frame_offset_start = trim_f; to_s.frame_final_end = 216
            to_s.volume = 1.0;  to_s.keyframe_insert(data_path="volume", frame=102)
            to_s.volume = 0.85; to_s.keyframe_insert(data_path="volume", frame=198)
            to_s.volume = 0.0;  to_s.keyframe_insert(data_path="volume", frame=216)
            lf_off = min(trim_f + 12, max(0, trim_f + 8))
            lf_s = strips.new_sound(name="Bird_LandingFlaps_SFX", filepath=str(flap_audio), channel=3, frame_start=212 - lf_off)
            lf_s.frame_offset_start = lf_off; lf_s.frame_final_end = 242
            lf_s.volume = 0.0;  lf_s.keyframe_insert(data_path="volume", frame=212)
            lf_s.volume = 0.92; lf_s.keyframe_insert(data_path="volume", frame=218)
            lf_s.volume = 0.88; lf_s.keyframe_insert(data_path="volume", frame=236)
            lf_s.volume = 0.0;  lf_s.keyframe_insert(data_path="volume", frame=241)

    set_eevee(scene)
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 8
    try:
        scene.view_settings.view_transform = 'AgX'
    except TypeError:
        scene.view_settings.view_transform = 'Filmic'
    scene.view_settings.look = 'None'
    scene.render.use_motion_blur = True
    scene.render.motion_blur_shutter = 0.45
    scene.frame_start = 1; scene.frame_end = DEMO_END_FRAME; scene.render.fps = 24
    scene.use_audio = True; scene.use_audio_scrub = True; scene.sync_mode = 'AUDIO_SYNC'
    scene.render.ffmpeg.audio_codec = 'AAC'; scene.render.ffmpeg.audio_bitrate = 192


# ---------------------------------------------------------------------------
# 6. Seven critique sheets, all rendered with motion blur OFF
# ---------------------------------------------------------------------------
def render_critique_sheets(arm, lm: dict, out_dir: Path):
    scene = bpy.context.scene
    S = lm["scale"]
    prev_cam = scene.camera
    prev_action = arm.animation_data.action
    prev_mb = scene.render.use_motion_blur
    prev_seq = scene.render.use_sequencer

    arm.hide_render = True
    scene.render.use_sequencer = False
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = 'IMAGE'
    scene.render.image_settings.file_format = 'PNG'

    tmp_cam_data = bpy.data.cameras.new("Crit_Cam")
    tmp_cam = bpy.data.objects.new("Crit_Cam", tmp_cam_data)
    scene.collection.objects.link(tmp_cam)
    tmp_dir = out_dir / "_crit_tiles"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    sheets: list[str] = []

    def render_tile(cam_obj, eye, target, lens, w, h, path):
        scene.camera = cam_obj
        if eye is not None:
            cam_obj.location = Vector(eye)
            cam_obj.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
            cam_obj.data.lens = lens
        scene.render.resolution_x = w; scene.render.resolution_y = h
        scene.render.filepath = str(path)
        if path.exists():
            path.unlink()
        bpy.ops.render.render(write_still=True)
        if not path.is_file() or path.stat().st_size == 0:
            raise RigError(f"render wrote no file: {path} (EEVEE needs a display on Linux; run under xvfb-run -a)")

    def stitch(paths, cols, rows, out_path):
        imgs = [bpy.data.images.load(str(p)) for p in paths]
        tw, th = imgs[0].size[0], imgs[0].size[1]
        grid = np.zeros((rows * th, cols * tw, 4), dtype=np.float32)
        for idx, im in enumerate(imgs):
            arr = np.empty(tw * th * 4, dtype=np.float32)
            im.pixels.foreach_get(arr)
            r, c = idx // cols, idx % cols
            grid[(rows - 1 - r) * th:(rows - r) * th, c * tw:(c + 1) * tw, :] = arr.reshape((th, tw, 4))
            bpy.data.images.remove(im)
        o = bpy.data.images.new("CritGrid", width=cols * tw, height=rows * th, alpha=True)
        o.pixels.foreach_set(grid.ravel()); o.filepath_raw = str(out_path); o.file_format = 'PNG'; o.save()
        bpy.data.images.remove(o)
        if not out_path.is_file() or out_path.stat().st_size == 0:
            raise RigError(f"critique sheet not written: {out_path}")
        sheets.append(out_path.name)

    # 1. 6-angle closed-wing turnaround
    arm.animation_data.action = bpy.data.actions["Bird_Idle"]
    scene.render.use_motion_blur = False; scene.frame_set(1)
    ctr = (0.0, 0.0, 0.28 * S)
    p6 = []
    for tag, eye, tgt in [
        ("front", (0.0, -1.15 * S, 0.28 * S), ctr),
        ("back", (0.0, 1.15 * S, 0.28 * S), ctr),
        ("right", (-1.15 * S, 0.0, 0.28 * S), ctr),
        ("left", (1.15 * S, 0.0, 0.28 * S), ctr),
        ("top", (0.0, -0.02 * S, 1.35 * S), (0.0, 0.02 * S, 0.25 * S)),
        ("3q", (-0.85 * S, -0.85 * S, 0.45 * S), ctr),
    ]:
        fp = tmp_dir / f"6a_{tag}.png"
        render_tile(tmp_cam, eye, tgt, 52, 400, 400, fp); p6.append(fp)
    stitch(p6, 3, 2, out_dir / "critique_6angles.png")

    # 2. Macro Eye Blink & Open Beak framed cleanly around BOTH Idle eye AND full bill!
    hi = lm["head_idle"]
    er = hi["eye_center_r"]
    mid_head_y = 0.5 * (er.y + hi["beak_tip_y"])
    eye_tgt = (er.x, mid_head_y, er.z - 0.015 * S)
    eye_cam = (er.x - 0.34 * S, mid_head_y - 0.05 * S, er.z - 0.005 * S)
    pb = []
    for tag, act_n, fr, cp, tp in [
        ("open", "Bird_Idle", 1, eye_cam, eye_tgt),
        ("half", "Bird_Idle", 17, eye_cam, eye_tgt),
        ("closed", "Bird_Idle", 18, eye_cam, eye_tgt),
        ("beak", "Bird_Walk_And_Fly", 46, None, None),  # f=46 has procedural/audio open beak!
    ]:
        arm.animation_data.action = bpy.data.actions[act_n]; scene.frame_set(fr)
        if cp is None:
            # Find a clear open-beak frame in Bird_Walk_And_Fly (frames 15..95) so bottom-right always shows open beak!
            best_f, best_open = 46, 0.0
            for cand_f in range(15, 95, 2):
                scene.frame_set(cand_f)
                ang = abs(arm.pose.bones["Beak_Lower"].rotation_euler.x)
                if ang > best_open:
                    best_open, best_f = ang, cand_f
            scene.frame_set(best_f)
            hw = arm.matrix_world @ arm.pose.bones["Head"].head
            bt = arm.matrix_world @ arm.pose.bones["Beak_Upper"].tail
            mid_pt = 0.5 * (hw + bt)
            cp = mid_pt + Vector((-0.34 * S, -0.05 * S, 0.0))
            tp = mid_pt
        fp = tmp_dir / f"blink_{tag}.png"
        render_tile(tmp_cam, cp, tp, 70, 440, 440, fp); pb.append(fp)
    stitch(pb, 2, 2, out_dir / "critique_eye_blink.png")

    # 3, 4, 5. Takeoff, Landing, and Eating through Demo Camera
    arm.animation_data.action = bpy.data.actions["Bird_Walk_And_Fly"]
    scene.render.use_motion_blur = False
    for name, frames in [
        ("critique_takeoff.png", (101, 103, 104, 107)),
        ("critique_landing.png", (226, 236, 239, 276)),
        ("critique_eating.png", (279, 296, 328, 344)),
    ]:
        ps = []
        for fr in frames:
            scene.frame_set(fr)
            fp = tmp_dir / f"{name}_{fr}.png"
            render_tile(prev_cam, None, None, None, 640, 360, fp); ps.append(fp)
        stitch(ps, 2, 2, out_dir / name)

    # 6 & 7. Mid-flight 12-frame strip and wing-deformation stress sheet: motion blur would hide
    # frozen shoulder or leading-edge vertices, primary/secondary V-splits, upright hovering and dangling legs.
    pf = []
    for fr in (108, 112, 116, 122, 130, 140, 152, 166, 180, 196, 212, 224):
        scene.frame_set(fr)
        fp = tmp_dir / f"flight_{fr}.png"
        render_tile(prev_cam, None, None, None, 480, 270, fp); pf.append(fp)
    stitch(pf, 4, 3, out_dir / "critique_flight.png")

    pw = []
    for fr in (228, 231, 234, 236):
        scene.frame_set(fr)
        fp = tmp_dir / f"wing_deform_{fr}.png"
        render_tile(prev_cam, None, None, None, 640, 360, fp); pw.append(fp)
    stitch(pw, 2, 2, out_dir / "critique_wing_deform.png")

    bpy.data.objects.remove(tmp_cam, do_unlink=True)
    bpy.data.cameras.remove(tmp_cam_data, do_unlink=True)
    scene.camera = prev_cam; arm.animation_data.action = prev_action
    arm.hide_render = False; scene.render.use_motion_blur = prev_mb; scene.render.use_sequencer = prev_seq
    scene.frame_set(1)
    for tile in tmp_dir.glob("*.png"):
        tile.unlink()
    tmp_dir.rmdir()
    if len(sheets) != 7:
        raise RigError(f"expected 7 critique sheets, wrote {len(sheets)}: {sheets}")
    return sheets


def parse_triplet(text: str, flag: str) -> tuple[float, float, float]:
    try:
        vals = tuple(float(v) for v in text.split(","))
    except ValueError:
        vals = ()
    if len(vals) != 3:
        raise RigError(f"{flag} needs three comma-separated numbers, got {text!r}")
    return vals


def main():
    t0 = time.time()
    args = parse_args()
    require_file(args.open_glb, "--open-glb")
    require_file(args.closed_glb, "--closed-glb")
    require_file(args.audio_json, "--audio-json")
    require_file(args.coo_audio, "--coo-audio")
    require_file(args.flap_audio, "--flap-audio")
    require_file(args.custom_anim_script, "--custom-anim-script")
    for name in ("open_glb", "closed_glb", "out_dir", "audio_json", "coo_audio", "flap_audio", "custom_anim_script"):
        if getattr(args, name) is not None:
            setattr(args, name, getattr(args, name).resolve())
    if args.height <= 0 or args.eye_scale <= 0 or args.max_bind_distance <= 0:
        raise RigError("--height, --eye-scale and --max-bind-distance must be positive")
    args.out_dir.mkdir(parents=True, exist_ok=True)
    eye_offset = Vector(parse_triplet(args.eye_offset, "--eye-offset"))
    lid_color = parse_triplet(args.lid_color, "--lid-color") if args.lid_color else None

    bpy.ops.wm.read_factory_settings(use_empty=False)
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    # 1. Import, normalize & foot-align both GLBs; measure all species landmarks
    bird_fly = import_mesh(args.open_glb, "Bird_Mesh_Fly")
    bird_idle = import_mesh(args.closed_glb, "Bird_Mesh_Idle")
    check_mesh(bird_fly, args.min_verts)
    check_mesh(bird_idle, args.min_verts)
    lm = normalize_and_align_meshes(bird_fly, bird_idle, args.height, args.rotate_open_z, args.rotate_closed_z, eye_offset, args.eye_scale)

    # 2. Build 52-bone universal skeleton auto-fitted to this species & generate all 6 actions
    arm = build_universal_bird_armature(lm)
    trajectory_pos, p_land, fwd_land = build_all_bird_actions(arm, lm, args.audio_json, args.custom_anim_script)

    # 3. Export Skeleton-Only Reusable Asset (.blend & .glb, zero meshes!)
    skel_blend = args.out_dir / f"{args.slug}_skeleton.blend"
    skel_glb = args.out_dir / f"{args.slug}_skeleton.glb"
    arm.animation_data.action = bpy.data.actions["Bird_Idle"]
    bpy.context.scene.frame_start = 1; bpy.context.scene.frame_end = 72; bpy.context.scene.render.fps = 24
    bpy.data.libraries.write(str(skel_blend), {arm, arm.data, *list(bpy.data.actions)}, compress=True)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(filepath=str(skel_glb), export_format='GLB', use_selection=True, export_animations=True)
    for pth in (skel_blend, skel_glb):
        if not pth.is_file() or pth.stat().st_size == 0:
            raise RigError(f"skeleton export wrote nothing: {pth}")
    print(f"Exported universal skeleton: {skel_blend} & {skel_glb}")

    # 4. Reset to rest pose & bind both meshes cleanly (0 unweighted vertices!)
    arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

    wing_bones = [b.name for b in arm.data.bones if any(k in b.name for k in ("Clavicle", "Wing_", "Feather_"))]
    for bn in wing_bones:
        arm.data.bones[bn].use_deform = False
    bpy.ops.object.select_all(action='DESELECT')
    bird_idle.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_ENVELOPE')
    fix_unweighted_vertices(bird_idle, arm, args.max_bind_distance * lm["scale"])
    split_beak_and_lock_cranium(bird_idle, lm["head_idle"], lm["height"], lm["scale"])

    for bn in wing_bones:
        arm.data.bones[bn].use_deform = True
    bpy.ops.object.select_all(action='DESELECT')
    bird_fly.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_ENVELOPE')
    fix_unweighted_vertices(bird_fly, arm, args.max_bind_distance * lm["scale"])
    split_beak_and_lock_cranium(bird_fly, lm["head_fly"], lm["height"], lm["scale"])
    wing_stats = clean_fly_wing_weights(bird_fly, arm, lm, args.max_bind_distance * lm["scale"])
    unweighted = {o.name: count_unweighted(o) for o in (bird_idle, bird_fly)}
    if any(unweighted.values()):
        raise RigError(f"unweighted vertices after beak split / cranium lock: {unweighted}")

    # 5. Add matched Idle & Fly inner mouths + auto-colored contoured eyelids
    mouth_idle = add_inner_mouth_for_mesh(arm, lm["head_idle"], lm["scale"], "Idle")
    mouth_fly = add_inner_mouth_for_mesh(arm, lm["head_fly"], lm["scale"], "Fly")
    lids_idle, lids_fly = build_eyelid_meshes(arm, lm, lid_color)

    idle_group = [bird_idle, *mouth_idle, *lids_idle]
    fly_group = [bird_fly, *mouth_fly, *lids_fly]

    # 6. Stage scene, crumbs, lighting, camera, audio strips & save rigged .blend
    demo_act = bpy.data.actions.get(args.demo_action) or bpy.data.actions["Bird_Walk_And_Fly"]
    arm.animation_data.action = demo_act
    stage_scene(arm, idle_group, fly_group, lm, trajectory_pos, p_land, fwd_land, args.coo_audio, args.flap_audio)

    for ws in bpy.data.workspaces:
        for sc in ws.screens:
            for a in sc.areas:
                if a.type == 'VIEW_3D':
                    for sp in a.spaces:
                        if sp.type == 'VIEW_3D':
                            sp.shading.type = 'MATERIAL'
                elif a.type == 'DOPESHEET_EDITOR' and ws.name == 'Animation':
                    for sp in a.spaces:
                        if sp.type == 'DOPESHEET_EDITOR':
                            sp.mode = 'ACTION'

    rigged_blend = args.out_dir / f"{args.slug}_rigged.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(rigged_blend))
    if not rigged_blend.is_file():
        raise RigError(f"rigged scene not saved: {rigged_blend}")
    print(f"Saved rigged dual-mesh scene: {rigged_blend} ({time.time() - t0:.1f}s)")

    missing = [a for a in SIX_ACTIONS if a not in bpy.data.actions]
    if missing:
        raise RigError(f"actions missing after keying: {missing}")
    sheets = [] if args.skip_critiques else render_critique_sheets(arm, lm, args.out_dir)

    report = {
        "blender": bpy.app.version_string,
        "slug": args.slug,
        "bones": len(arm.data.bones),
        "deform_bones": sum(1 for b in arm.data.bones if b.use_deform),
        "actions": list(SIX_ACTIONS),
        "verts": {o.name: len(o.data.vertices) for o in (bird_idle, bird_fly)},
        "unweighted": unweighted,
        "fly_wing": wing_stats,
        "height_m": lm["height"],
        "wingspan_half_m": round(lm["wingspan_half"], 4),
        "lid_rgb": [round(c, 4) for c in (lid_color or lm["lid_rgb"])],
        "landmark_fallbacks": FALLBACKS,
        "critique_sheets": sheets,
        "outputs": [p.name for p in (skel_blend, skel_glb, rigged_blend)],
    }
    report_path = args.out_dir / f"{args.slug}_rig_report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"RIG_OK {report_path} ({time.time() - t0:.1f}s, {len(FALLBACKS)} landmark fallbacks)")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except RigError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(2)
    except Exception as exc:
        import traceback
        traceback.print_exc()
        print(f"ERROR: rig_bird_blender failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        sys.exit(1)
