# Adapted from Pixel Barista (MIT; CC0-1.0 art), github.com/cayden970207/nb3-pixel-character-craft at 519beae, tools/build_side2_mannequins.py. Licence notice: NOTICE.md in this skill's folder.
"""
Clean-Room CC0 2D Side-Scroller Chibi Mannequin Generator (`side_chibi_64` / `side2`)
=====================================================================================
Generates 100% original CC0 2D side-scroller chibi mannequins (~1.8-head SD platformer/MMO
proportions, 64x64 cell, ~54-55px tall) with decoupled head_yaw (24 deg cute 3/4 face) and
body_yaw (72 deg flat 2D platformer plane, pitch_sin = 0.0):

  - idle.png : 4-frame gentle breathing stand cycle (256x128: Row 0 = Right, Row 1 = Left)
  - walk.png : 4-frame classic symmetric 1px-bounce walk1 (180ms/f, UP/DOWN/UP/DOWN, wide hands)
  - run.png  : 4-frame forward-leaning energetic platformer sprint (120ms/f)
  - jump.png : 4-frame jump arc (Anticipation -> Rise -> Apex Tuck -> Landing Cushion)

Exports 16:9 1x4 #FF00FF NB3 pose cards (192x108 virtual grid -> 2560x1440 = 13.3x scale,
generous 48px slot spacing for fluffy hair, hats, and capes!) plus 1:1 ref_pose_idle_R.png.
"""

import os
import sys
import json
import math
try:
    import numpy as np
    from PIL import Image, ImageDraw
except ImportError:
    sys.stderr.write("ERROR: needs numpy and Pillow: uv run --with numpy --with pillow python3 scripts/mannequins.py build ...\n")
    sys.exit(2)

MAN_ROOT = None  # set by build_all(man_root)
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_mannequin_library as bml

CFG = {
    "cell": 64,
    "foot_y": 58.0,
    "head_rx": 14.4, "head_ry": 12.6, "head_rz": 12.6,
    "head_y": 39.5,
    "chest_rx": 5.6, "chest_ry": 4.4, "chest_rz": 5.0, "chest_y": 21.0,
    "waist_rx": 5.2, "waist_ry": 3.0, "waist_rz": 4.8, "waist_y": 15.2,
    "hip_y": 12.4, "hip_x": 2.1,
    "sh_y": 22.8, "sh_x": 5.6,
    "upper_arm": 5.0, "fore_arm": 4.6,
    "arm_ra": 1.75, "arm_rb": 1.65, "hand_r": 3.0,
    "leg_ra": 2.35, "leg_rb": 2.05, "ankle_r": 1.9,
    "foot_r": 2.0, "toe_len": 3.8, "ankle_y0": 1.85,
    "crease_dz": 2.4,
    "eye_w": 3, "eye_h": 4,
}


def build_side2_frame(
    bob,
    r_leg_fwd, l_leg_fwd,
    r_foot_lift, l_foot_lift,
    r_toe_pitch, l_toe_pitch,
    r_arm_swing, l_arm_swing,
    r_elbow_bend=14.0, l_elbow_bend=14.0,
    lean_deg=2.0,
    head_yaw_deg=24.0, body_yaw_deg=72.0,
    air_lift=0.0,
):
    cfg = CFG
    head_yaw = math.radians(head_yaw_deg)
    body_yaw = math.radians(body_yaw_deg)
    cv = bml.PixelZCanvas(cfg["cell"], cfg["foot_y"], pitch_sin=0.0)

    hip_y = cfg["hip_y"] + bob + air_lift
    piv = (0.0, hip_y, 0.0)

    def xform(pt):
        return bml.rot_x_local(pt[0], pt[1], pt[2], piv[0], piv[1], piv[2], lean_deg)

    chest_c = xform((0.0, cfg["chest_y"] + bob + air_lift, 0.0))
    waist_c = xform((0.0, cfg["waist_y"] + bob + air_lift, 0.0))
    head_c_body = bml.rot_x_local(
        0.0, cfg["head_y"] + bob + air_lift, 0.3,
        piv[0], piv[1], piv[2], lean_deg * 0.15
    )

    L_rest = (cfg["hip_y"] + 1.0) - cfg["ankle_y0"]
    L1 = L_rest * 0.54
    L2 = L_rest * 0.51

    def build_leg(side_sign, fwd, lift, toe_pitch):
        hip = (side_sign * cfg["hip_x"], hip_y, 0.0)
        ankle_raw = (side_sign * (cfg["hip_x"] * 0.80), cfg["ankle_y0"] + lift + air_lift, fwd)
        knee, ankle = bml.solve_2bone_ik_yz(hip, ankle_raw, L1, L2)
        tp = math.radians(toe_pitch)
        toe = (
            ankle[0],
            max(cfg["ankle_y0"] - 0.10, ankle[1] - 0.08 + cfg["toe_len"] * math.sin(tp)),
            ankle[2] + cfg["toe_len"] * math.cos(tp),
        )
        return hip, knee, ankle, toe

    r_hip, r_knee, r_ankle, r_toe = build_leg(-1.0, r_leg_fwd, r_foot_lift, r_toe_pitch)
    l_hip, l_knee, l_ankle, l_toe = build_leg(+1.0, l_leg_fwd, l_foot_lift, l_toe_pitch)

    def build_arm(side_sign, swing_deg, elbow_deg):
        sh = xform((side_sign * cfg["sh_x"], cfg["sh_y"] + bob + air_lift, 0.0))
        r1 = math.radians(swing_deg + lean_deg * 0.25)
        el = (
            sh[0] + side_sign * 0.9,
            sh[1] - cfg["upper_arm"] * math.cos(r1),
            sh[2] + cfg["upper_arm"] * math.sin(r1),
        )
        r2 = r1 + math.radians(elbow_deg)
        hand = (
            el[0] + side_sign * 0.25,
            el[1] - cfg["fore_arm"] * math.cos(r2),
            el[2] + cfg["fore_arm"] * math.sin(r2),
        )
        return sh, el, hand

    r_sh, r_el, r_hand = build_arm(-1.0, r_arm_swing, r_elbow_bend)
    l_sh, l_el, l_hand = build_arm(+1.0, l_arm_swing, l_elbow_bend)

    cv.draw_ellipsoid(chest_c, cfg["chest_rx"], cfg["chest_ry"], cfg["chest_rz"], body_yaw, bml.PID_CHEST, bml.COL_RIGHT)
    cv.draw_ellipsoid(waist_c, cfg["waist_rx"], cfg["waist_ry"], cfg["waist_rz"], body_yaw, bml.PID_WAIST, bml.COL_MID, z_bias=0.06)

    cv.draw_capsule(r_hip, r_knee, cfg["leg_ra"], cfg["leg_rb"], body_yaw, bml.PID_R_LEG, bml.COL_RIGHT)
    cv.draw_capsule(r_knee, r_ankle, cfg["leg_rb"], cfg["ankle_r"], body_yaw, bml.PID_R_LEG, bml.COL_RIGHT)
    cv.draw_capsule(r_ankle, r_toe, cfg["foot_r"], cfg["foot_r"] * 0.90, body_yaw, bml.PID_R_LEG, bml.COL_RIGHT)

    cv.draw_capsule(l_hip, l_knee, cfg["leg_ra"], cfg["leg_rb"], body_yaw, bml.PID_L_LEG, bml.COL_LEFT)
    cv.draw_capsule(l_knee, l_ankle, cfg["leg_rb"], cfg["ankle_r"], body_yaw, bml.PID_L_LEG, bml.COL_LEFT)
    cv.draw_capsule(l_ankle, l_toe, cfg["foot_r"], cfg["foot_r"] * 0.90, body_yaw, bml.PID_L_LEG, bml.COL_LEFT)

    cv.draw_capsule(r_sh, r_el, cfg["arm_ra"], cfg["arm_rb"], body_yaw, bml.PID_R_ARM, bml.COL_RIGHT, z_bias=0.25)
    cv.draw_capsule(r_el, r_hand, cfg["arm_rb"], cfg["arm_rb"] * 1.05, body_yaw, bml.PID_R_ARM, bml.COL_RIGHT, z_bias=0.28)
    cv.draw_ellipsoid(r_hand, cfg["hand_r"], cfg["hand_r"] * 0.95, cfg["hand_r"], body_yaw, bml.PID_R_ARM, bml.COL_RIGHT, z_bias=0.35)

    cv.draw_capsule(l_sh, l_el, cfg["arm_ra"], cfg["arm_rb"], body_yaw, bml.PID_L_ARM, bml.COL_LEFT, z_bias=0.10)
    cv.draw_capsule(l_el, l_hand, cfg["arm_rb"], cfg["arm_rb"] * 1.05, body_yaw, bml.PID_L_ARM, bml.COL_LEFT, z_bias=0.12)
    cv.draw_ellipsoid(l_hand, cfg["hand_r"], cfg["hand_r"] * 0.95, cfg["hand_r"], body_yaw, bml.PID_L_ARM, bml.COL_LEFT, z_bias=0.16)

    hwx, hwy, hwz = bml.local_to_world(head_c_body[0], head_c_body[1], head_c_body[2], body_yaw)
    sh_y, ch_y = math.sin(head_yaw), math.cos(head_yaw)
    hlx = hwx * ch_y - hwz * sh_y
    hlz = hwx * sh_y + hwz * ch_y
    head_c_local = (hlx, hwy, hlz)
    cv.draw_ellipsoid(head_c_local, cfg["head_rx"], cfg["head_ry"], cfg["head_rz"], head_yaw, bml.PID_HEAD, bml.COL_MID, z_bias=0.55)

    cfg_eyes = dict(cfg)
    cfg_eyes["eye_rel"] = {1: [(-3, 2), (5, 2)]}
    return cv.finalize_pixel_art(1, head_c_local, head_yaw, cfg_eyes)


def build_cycles():
    # 1. Idle (4-frame gentle breathing stand1)
    idle = [
        build_side2_frame(
            bob=b, r_leg_fwd=-1.5, l_leg_fwd=+1.8,
            r_foot_lift=0.0, l_foot_lift=0.0,
            r_toe_pitch=0.0, l_toe_pitch=0.0,
            r_arm_swing=-28.0 + ab, l_arm_swing=+28.0 - ab,
            r_elbow_bend=12.0, l_elbow_bend=12.0, lean_deg=0.0,
        )
        for b, ab in [(0.0, 0.0), (-0.4, -2.0), (-0.9, -4.0), (-0.4, -2.0)]
    ]

    # 2. Walk (Validated V5 4-frame symmetric 1px-bounce walk1 @ 180ms/f!)
    walk = [
        # f0: Passing A (UP +1px)
        build_side2_frame(
            bob=+0.8, r_leg_fwd=-2.2, l_leg_fwd=+2.4,
            r_foot_lift=0.0, l_foot_lift=3.2,
            r_toe_pitch=0.0, l_toe_pitch=-22.0,
            r_arm_swing=-36.0, l_arm_swing=+44.0,
            r_elbow_bend=10.0, l_elbow_bend=20.0, lean_deg=1.5,
        ),
        # f1: Stride A (DOWN -1px)
        build_side2_frame(
            bob=-0.3, r_leg_fwd=-6.4, l_leg_fwd=+6.0,
            r_foot_lift=2.2, l_foot_lift=0.0,
            r_toe_pitch=-32.0, l_toe_pitch=2.0,
            r_arm_swing=+20.0, l_arm_swing=-16.0,
            r_elbow_bend=34.0, l_elbow_bend=10.0, lean_deg=2.5,
        ),
        # f2: Passing B (UP +1px)
        build_side2_frame(
            bob=+0.8, r_leg_fwd=+1.0, l_leg_fwd=-1.2,
            r_foot_lift=1.6, l_foot_lift=0.0,
            r_toe_pitch=-10.0, l_toe_pitch=0.0,
            r_arm_swing=-36.0, l_arm_swing=+44.0,
            r_elbow_bend=10.0, l_elbow_bend=20.0, lean_deg=1.5,
        ),
        # f3: Stride B (DOWN -1px)
        build_side2_frame(
            bob=-0.3, r_leg_fwd=+5.8, l_leg_fwd=-6.8,
            r_foot_lift=0.0, l_foot_lift=3.8,
            r_toe_pitch=2.0, l_toe_pitch=-44.0,
            r_arm_swing=-58.0, l_arm_swing=+66.0,
            r_elbow_bend=12.0, l_elbow_bend=42.0, lean_deg=3.5,
        ),
    ]

    # 3. Run (4-frame forward-leaning energetic platformer dash @ 120ms/f)
    run = [
        # f0: Dash Contact A (DOWN)
        build_side2_frame(
            bob=-1.0, r_leg_fwd=-7.4, l_leg_fwd=+6.8,
            r_foot_lift=4.2, l_foot_lift=0.0,
            r_toe_pitch=-46.0, l_toe_pitch=6.0,
            r_arm_swing=+58.0, l_arm_swing=-54.0,
            r_elbow_bend=44.0, l_elbow_bend=18.0, lean_deg=8.0,
        ),
        # f1: Mid-Air Flight A (UP +2px!)
        build_side2_frame(
            bob=+0.8, r_leg_fwd=-1.2, l_leg_fwd=+1.8,
            r_foot_lift=3.2, l_foot_lift=1.5,
            r_toe_pitch=-22.0, l_toe_pitch=-12.0,
            r_arm_swing=-12.0, l_arm_swing=+16.0,
            r_elbow_bend=28.0, l_elbow_bend=28.0, lean_deg=7.0,
        ),
        # f2: Dash Contact B (DOWN)
        build_side2_frame(
            bob=-1.0, r_leg_fwd=+6.8, l_leg_fwd=-7.4,
            r_foot_lift=0.0, l_foot_lift=4.2,
            r_toe_pitch=6.0, l_toe_pitch=-46.0,
            r_arm_swing=-56.0, l_arm_swing=+64.0,
            r_elbow_bend=18.0, l_elbow_bend=46.0, lean_deg=8.0,
        ),
        # f3: Mid-Air Flight B (UP +2px!)
        build_side2_frame(
            bob=+0.8, r_leg_fwd=+1.8, l_leg_fwd=-1.2,
            r_foot_lift=1.5, l_foot_lift=3.2,
            r_toe_pitch=-12.0, l_toe_pitch=-22.0,
            r_arm_swing=+16.0, l_arm_swing=-12.0,
            r_elbow_bend=28.0, l_elbow_bend=28.0, lean_deg=7.0,
        ),
    ]

    # 4. Jump (4-frame classic platformer jump: Anticipation -> Launch -> Apex Tuck -> Landing)
    jump = [
        # f0: Anticipation Crouch
        build_side2_frame(
            bob=-1.8, r_leg_fwd=-2.2, l_leg_fwd=+2.6,
            r_foot_lift=0.0, l_foot_lift=0.0,
            r_toe_pitch=0.0, l_toe_pitch=0.0,
            r_arm_swing=-42.0, l_arm_swing=-34.0,
            r_elbow_bend=24.0, l_elbow_bend=24.0, lean_deg=6.0, air_lift=0.0,
        ),
        # f1: Launch / Rising
        build_side2_frame(
            bob=0.0, r_leg_fwd=-4.0, l_leg_fwd=+4.2,
            r_foot_lift=2.8, l_foot_lift=1.8,
            r_toe_pitch=-32.0, l_toe_pitch=-18.0,
            r_arm_swing=+68.0, l_arm_swing=+76.0,
            r_elbow_bend=32.0, l_elbow_bend=36.0, lean_deg=2.0, air_lift=2.5,
        ),
        # f2: Apex Mid-Air Tuck (Signature cute MapleStory jump!)
        build_side2_frame(
            bob=0.0, r_leg_fwd=-5.2, l_leg_fwd=+5.0,
            r_foot_lift=4.4, l_foot_lift=3.6,
            r_toe_pitch=-40.0, l_toe_pitch=-24.0,
            r_arm_swing=-52.0, l_arm_swing=+74.0,
            r_elbow_bend=20.0, l_elbow_bend=44.0, lean_deg=3.0, air_lift=3.2,
        ),
        # f3: Landing Cushion
        build_side2_frame(
            bob=-1.5, r_leg_fwd=-3.0, l_leg_fwd=+3.4,
            r_foot_lift=0.0, l_foot_lift=0.0,
            r_toe_pitch=0.0, l_toe_pitch=0.0,
            r_arm_swing=-34.0, l_arm_swing=+36.0,
            r_elbow_bend=18.0, l_elbow_bend=20.0, lean_deg=4.5, air_lift=0.0,
        ),
    ]

    return {"idle": idle, "walk": walk, "run": run, "jump": jump}


def export_card_1x4(frames, out_path):
    gw, gh = 192, 108
    cx4 = [24, 72, 120, 168]
    base_y = 92
    card = Image.new("RGBA", (gw, gh), (255, 0, 255, 255))
    for i, im in enumerate(frames):
        a = np.array(im)
        ys, xs = np.where(a[..., 3] >= 180)
        cr = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        tx = max(1, min(gw - 1 - cr.shape[1], cx4[i] - 32 + int(xs.min())))
        ty = max(1, min(gh - 1 - cr.shape[0], base_y - 58 + int(ys.min())))
        card.alpha_composite(Image.fromarray(cr, "RGBA"), (tx, ty))
    card.convert("RGB").resize((2560, 1440), Image.NEAREST).save(out_path)


def build_all(man_root):
    global MAN_ROOT
    MAN_ROOT = man_root
    out_dir = os.path.join(MAN_ROOT, "side_chibi_64", "side2")
    card_dir = os.path.join(out_dir, "cards")
    os.makedirs(card_dir, exist_ok=True)

    cycles = build_cycles()
    for kind, fs_r in cycles.items():
        # Save 256x128 sheet (Row 0 = R, Row 1 = L auto-mirrored)
        sh = Image.new("RGBA", (256, 128), (0, 0, 0, 0))
        clips = 0
        y0s, y1s = [], []
        for i, im_r in enumerate(fs_r):
            sh.paste(im_r, (i * 64, 0))
            sh.paste(im_r.transpose(Image.FLIP_LEFT_RIGHT), (i * 64, 64))
            a = np.array(im_r)
            ys, xs = np.where(a[..., 3] > 0)
            y0, y1, x0, x1 = int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())
            y0s.append(y0); y1s.append(y1)
            if y0 == 0 or y1 == 63 or x0 == 0 or x1 == 63:
                clips += 1
        sh.save(os.path.join(out_dir, f"{kind}.png"))
        export_card_1x4(fs_r, os.path.join(card_dir, f"ref2_{kind}_R_1x4.png"))
        print(f"[OK] side_chibi_64 / side2 / {kind:4s} -> 256x128 | y0={y0s} y1={y1s} clips={clips}")

    # Export 1:1 idle pose guide for Step 1 ref1 creation!
    idle0 = Image.new("RGBA", (64, 64), (255, 0, 255, 255))
    idle0.alpha_composite(cycles["idle"][0])
    idle0.convert("RGB").resize((1024, 1024), Image.NEAREST).save(os.path.join(card_dir, "ref_pose_idle_R.png"))

    # Update MANNEQUIN_CATALOG.json cleanly
    cat_path = os.path.join(MAN_ROOT, "MANNEQUIN_CATALOG.json")
    manifest = {"perspectives": {}, "archetypes": {}}
    if os.path.exists(cat_path):
        with open(cat_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)

    manifest["perspectives"]["side2"] = {
        "label": "2D 横版卷轴 2 向 (Side-Scroller Chibi · MapleStory Style)",
        "dirs": [
            {"code": "R", "dirNum": 2, "yaw": 72.0},
            {"code": "L", "dirNum": 6, "yaw": 288.0},
        ],
        "canonicalCount": 1,
        "framesPerCycle": 4,
        "recommendedWalkMs": 180,
    }
    manifest["archetypes"]["side_chibi_64"] = {
        "id": "side_chibi_64",
        "name": "2D 横版萌系大头（冒险岛风格）",
        "enName": "Side-Scroller Chibi (64×64)",
        "cell": 64,
        "footY": 58,
        "targetH": "54–58px",
        "ratio": "~1.8 头身",
        "games": "MapleStory 冒险岛 · 2D 横版萌系 MMO / 平台冒险",
        "styleNote": "头身解耦（头 24° 微正脸显双眼 + 身体 72° 纯 2D 横版平地），对称 1px 轻弹步态（180ms/帧），大圆手外露防遮挡；仅需 1 次 NB3 1×4 调用即可自动镜像左右双向",
        "perspectives": ["side2"],
        "cycles": ["idle", "walk", "run", "jump"],
        "nb3Grid": [192, 108],
        "nb3Grid2x4": None,
    }
    with open(cat_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print("[OK] Updated MANNEQUIN_CATALOG.json with side2 & side_chibi_64")


if __name__ == "__main__":
    sys.stderr.write("Run through scripts/mannequins.py build --out <dir>\n")
    sys.exit(2)
