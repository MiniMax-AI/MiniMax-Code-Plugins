# Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird/scripts/render_bird_demo.py. Licence notice: NOTICE.md in this skill's folder.
"""
Render the demo video (default 1280x720 @ 24 fps, EEVEE, motion blur on) from a
<slug>_rigged.blend written by rig_bird_blender.py, mux the scene's call and
wing-flap sound strips (or override files) as AAC, and save a 6-frame contact
sheet decoded from the finished MP4.

  blender -b --python-exit-code 1 --python scripts/render_bird_demo.py -- \\
    --blend <slug>_rigged.blend --out-mp4 <slug>_demo.mp4 [--contact <png>]

Smoke runs: --resolution-percent 25 and/or --frame-start/--frame-end keep the
render short; frame rate stays the scene's real 24 fps. Exit status is nonzero
with an "ERROR:" line when the blend has no Bird_Rig, a render writes no file,
or the MP4 holds fewer frames than the requested range.
"""

from __future__ import annotations

import argparse
import shutil
import sys
import time
from pathlib import Path

try:
    import bpy
    import numpy as np
except ImportError:  # outside Blender: only the pure helpers below are usable
    bpy = np = None

FULL_DEMO_SPOTS = [16, 56, 104, 232, 296, 344]
MIN_FREEZE_GAP = 8


class RenderError(Exception):
    pass


def contact_frames(start: int, end: int) -> list:
    """Up to six distinct frames to decode for the contact sheet."""
    if start <= FULL_DEMO_SPOTS[0] and end >= FULL_DEMO_SPOTS[-1]:
        return list(FULL_DEMO_SPOTS)
    return sorted({int(round(start + (end - start) * k / 5.0)) for k in range(6)})


def strip_kind(name: str) -> str:
    n = name.lower()
    if "call" in n:
        return "call"
    if "flap" in n or "takeoff" in n:
        return "flap"
    return "other"


def saved_strips_to_keep(saved: list, coo: bool, flap: bool) -> list:
    """Saved sound strips that stay: an override replaces only its own kind; other strips always stay."""
    replaced = {"call"} if coo else set()
    if flap:
        replaced.add("flap")
    return [s for s in saved if strip_kind(s["name"]) not in replaced]


def strip_volume_keys(scene, strip) -> list:
    """(frame, volume) keyframes animating a strip's volume, read from the scene action."""
    ad = scene.animation_data
    if ad is None or ad.action is None:
        return []
    fcurves = getattr(ad.action, "fcurves", None)
    if fcurves is None:
        from bpy_extras import anim_utils
        bag = anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot)
        fcurves = bag.fcurves if bag else []
    path = strip.path_from_id("volume")
    for fc in fcurves:
        if fc.data_path == path:
            return [(float(k.co[0]), float(k.co[1])) for k in fc.keyframe_points]
    return []


def freeze_check_pairs(frames: list) -> list:
    """Neighbouring sampled frames far enough apart that identical pixels mean a frozen video."""
    return [(a, b) for a, b in zip(frames, frames[1:]) if b - a >= MIN_FREEZE_GAP]


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(
        prog="blender -b --python-exit-code 1 --python scripts/render_bird_demo.py --",
        description="Render the bird demo MP4 and a contact sheet from <slug>_rigged.blend.",
    )
    p.add_argument("--blend", required=True, type=Path, help="Input <slug>_rigged.blend from rig_bird_blender.py")
    p.add_argument("--out-mp4", required=True, type=Path, help="Output .mp4 path")
    p.add_argument("--contact", type=Path, default=None, help="Contact sheet PNG (default: final_demo_contact.png beside the MP4)")
    p.add_argument("--width", type=int, default=1280, help="Output width in px (default: 1280)")
    p.add_argument("--height", type=int, default=720, help="Output height in px (default: 720)")
    p.add_argument("--resolution-percent", type=int, default=100, help="Scale width/height for smoke runs, 1-100 (default: 100)")
    p.add_argument("--frame-start", type=int, default=None, help="First frame (default: scene start, 1)")
    p.add_argument("--frame-end", type=int, default=None, help="Last frame (default: scene end, 396)")
    p.add_argument("--samples", type=int, default=8, help="EEVEE render samples (default: 8)")
    p.add_argument("--no-motion-blur", action="store_true", help="Render the video sharp (critique sheets are always sharp)")
    p.add_argument("--coo-audio", type=Path, default=None, help="Bird call audio override (.wav/.mp3)")
    p.add_argument("--flap-audio", type=Path, default=None, help="Wing-flap audio override (.wav/.mp3)")
    return p.parse_args(argv)


def vse_strips(scene):
    ed = scene.sequence_editor
    return ed.strips if hasattr(ed, "strips") else ed.sequences


def set_video_output(scene, path: Path, audio: bool):
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = 'VIDEO'
    else:
        scene.render.image_settings.file_format = 'FFMPEG'
    scene.render.ffmpeg.format = 'MPEG4'
    scene.render.ffmpeg.codec = 'H264'
    scene.render.ffmpeg.constant_rate_factor = 'HIGH'
    scene.render.ffmpeg.audio_codec = 'AAC' if audio else 'NONE'
    if audio:
        scene.render.ffmpeg.audio_bitrate = 192
        scene.render.ffmpeg.audio_channels = 'STEREO'
    scene.render.filepath = str(path)


def rendered_movie(scene, start: int, end: int) -> Path:
    """Blender appends the frame range to movie names; return the file it actually wrote."""
    base = Path(bpy.path.abspath(scene.render.filepath))
    cands = [base, base.with_name(f"{base.stem}{start:04d}-{end:04d}{base.suffix}")]
    for c in cands:
        if c.is_file() and c.stat().st_size > 0:
            return c
    raise RenderError(f"video render wrote no file (looked for {[str(c) for c in cands]}); EEVEE needs a display on Linux: run under xvfb-run -a")


def activate(scene):
    """Rendering a scene that is not the window's scene ignores its frame changes in 4.0; make it current."""
    win = bpy.context.window
    if win is not None:
        win.scene = scene


def movie_frames(path: Path) -> int:
    clip = bpy.data.movieclips.load(str(path))
    n = int(clip.frame_duration)
    bpy.data.movieclips.remove(clip)
    return n


def add_sound(strips, name, path, channel, start, offset=0, end=None, vol_keys=(), volume=None):
    s = strips.new_sound(name=name, filepath=str(path), channel=channel, frame_start=start)
    if volume is not None:
        s.volume = volume
    if offset:
        s.frame_offset_start = offset
    if end is not None:
        s.frame_final_end = end
    for fr, vol in vol_keys:
        s.volume = vol
        s.keyframe_insert(data_path="volume", frame=fr)
    return s


def main():
    if bpy is None:
        raise RenderError("run inside Blender: blender -b --python-exit-code 1 --python render_bird_demo.py -- ...")
    t0 = time.time()
    args = parse_args()
    if not args.blend.is_file():
        raise RenderError(f"--blend not found: {args.blend}")
    for flag, pth in (("--coo-audio", args.coo_audio), ("--flap-audio", args.flap_audio)):
        if pth is not None and not pth.is_file():
            raise RenderError(f"{flag} not found: {pth}")
    if not 1 <= args.resolution_percent <= 100:
        raise RenderError("--resolution-percent must be 1-100")
    args.out_mp4 = args.out_mp4.resolve()
    args.out_mp4.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.open_mainfile(filepath=str(args.blend.resolve()))
    scene = bpy.context.scene
    arm = bpy.data.objects.get("Bird_Rig")
    if arm is None:
        raise RenderError(f"{args.blend} has no Bird_Rig object; render the blend written by rig_bird_blender.py")
    arm.hide_render = True

    start_f = args.frame_start if args.frame_start is not None else scene.frame_start
    end_f = args.frame_end if args.frame_end is not None else scene.frame_end
    if not scene.frame_start <= start_f < end_f <= scene.frame_end:
        raise RenderError(f"frame range {start_f}-{end_f} is outside the scene's {scene.frame_start}-{scene.frame_end}")
    scene.frame_start, scene.frame_end = start_f, end_f
    fps = scene.render.fps

    saved_audio = []
    if scene.sequence_editor:
        for s in vse_strips(scene):
            if s.type == 'SOUND':
                saved_audio.append({
                    "name": s.name, "filepath": bpy.path.abspath(s.sound.filepath), "channel": s.channel,
                    "frame_start": s.frame_start, "frame_offset_start": s.frame_offset_start,
                    "frame_final_end": s.frame_final_end, "volume": s.volume,
                    "vol_keys": strip_volume_keys(scene, s),
                })
    kept_audio = saved_strips_to_keep(saved_audio, coo=bool(args.coo_audio), flap=bool(args.flap_audio))
    for sa in kept_audio:
        if not Path(sa["filepath"]).is_file():
            raise RenderError(f"sound strip {sa['name']} points at a missing file: {sa['filepath']}; pass --coo-audio/--flap-audio")

    work = args.out_mp4.parent / f"_{args.out_mp4.stem}_work"
    work.mkdir(exist_ok=True)
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.height
    scene.render.resolution_percentage = args.resolution_percent
    scene.render.use_sequencer = False
    scene.render.use_motion_blur = not args.no_motion_blur
    scene.render.motion_blur_shutter = 0.45
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = args.samples
    set_video_output(scene, work / "video_only.mp4", audio=False)
    print(f"Rendering frames {start_f}..{end_f} ({args.width}x{args.height} @ {args.resolution_percent}% , {fps} fps)")
    bpy.ops.render.render(animation=True, scene=scene.name)
    silent = rendered_movie(scene, start_f, end_f)
    print(f"Video pass finished in {time.time() - t0:.1f}s: {silent}")

    mux = bpy.data.scenes.new("Temp_Mux")
    mux.frame_start, mux.frame_end, mux.render.fps = start_f, end_f, fps
    mux.render.resolution_x, mux.render.resolution_y = args.width, args.height
    mux.render.resolution_percentage = args.resolution_percent
    mux.render.use_sequencer = True
    mux.view_settings.view_transform = 'Standard'
    mux.sequence_editor_create()
    strips = vse_strips(mux)
    strips.new_movie(name="Video", filepath=str(silent), channel=1, frame_start=start_f)

    coo, flap = args.coo_audio, args.flap_audio
    has_audio = False
    if coo or flap:
        if coo:
            has_audio = True
            add_sound(strips, "Call_Open", coo, 2, 1, end=min(end_f, 108), vol_keys=((1, 0.88), (96, 0.88), (106, 0.0)))
            if end_f >= 380:
                add_sound(strips, "Call_Close", coo, 5, 360, end=end_f,
                          vol_keys=((360, 0.0), (364, 0.80), (end_f - 6, 0.80), (end_f, 0.0)))
        if flap:
            has_audio = True
            add_sound(strips, "Takeoff_Flaps", flap, 3, 102 - 24, offset=24, end=min(end_f, 216),
                      vol_keys=((102, 1.0), (198, 0.85), (216, 0.0)))
            if end_f >= 242:
                add_sound(strips, "Landing_Flaps", flap, 4, 212 - 36, offset=36, end=242,
                          vol_keys=((212, 0.0), (218, 0.92), (236, 0.88), (241, 0.0)))
    for i, sa in enumerate(kept_audio):
        has_audio = True
        add_sound(strips, sa["name"], sa["filepath"], 6 + i, int(sa["frame_start"]),
                  offset=int(sa["frame_offset_start"]), end=int(sa["frame_final_end"]),
                  vol_keys=sa["vol_keys"], volume=sa["volume"])

    if has_audio:
        set_video_output(mux, work / "muxed.mp4", audio=True)
        activate(mux)
        bpy.ops.render.render(animation=True, scene=mux.name)
        final_src = rendered_movie(mux, start_f, end_f)
    else:
        final_src = silent
    shutil.move(str(final_src), str(args.out_mp4))
    n_frames = movie_frames(args.out_mp4)
    want = end_f - start_f + 1
    if n_frames < want:
        raise RenderError(f"{args.out_mp4} holds {n_frames} frames, expected {want}")
    print(f"Wrote demo video: {args.out_mp4} ({n_frames} frames @ {fps} fps, audio={'AAC' if has_audio else 'none'})")

    # Contact sheet decoded from the finished MP4 in a fresh scene, so it shows what the viewer gets
    sheet = bpy.data.scenes.new("Temp_Contact")
    sheet.frame_start, sheet.frame_end, sheet.render.fps = start_f, end_f, fps
    sheet.render.resolution_x, sheet.render.resolution_y = args.width, args.height
    sheet.render.resolution_percentage = max(1, args.resolution_percent // 2) if args.resolution_percent > 50 else args.resolution_percent
    sheet.render.use_sequencer = True
    sheet.view_settings.view_transform = 'Standard'
    sheet.sequence_editor_create()
    vse_strips(sheet).new_movie(name="Final", filepath=str(args.out_mp4), channel=1, frame_start=start_f)
    if hasattr(sheet.render.image_settings, "media_type"):
        sheet.render.image_settings.media_type = 'IMAGE'
    sheet.render.image_settings.file_format = 'PNG'
    activate(sheet)
    spot = contact_frames(start_f, end_f)
    tiles = []
    for fr in spot:
        sheet.frame_set(fr)
        tp = work / f"spot_f{fr}.png"
        sheet.render.filepath = str(tp)
        bpy.ops.render.render(write_still=True, scene=sheet.name)
        if not tp.is_file():
            raise RenderError(f"contact tile not written: {tp}")
        tiles.append(tp)

    imgs = [bpy.data.images.load(str(p)) for p in tiles]
    tw, th = imgs[0].size[0], imgs[0].size[1]
    grid = np.zeros((2 * th, 3 * tw, 4), dtype=np.float32)
    arrays = []
    for i, im in enumerate(imgs):
        a = np.empty(tw * th * 4, dtype=np.float32)
        im.pixels.foreach_get(a)
        arrays.append(a)
        r, c = i // 3, i % 3
        grid[(1 - r) * th:(2 - r) * th, c * tw:(c + 1) * tw, :] = a.reshape((th, tw, 4))
        bpy.data.images.remove(im)
    pixels = dict(zip(spot, arrays))
    for a, b in freeze_check_pairs(spot):
        if np.array_equal(pixels[a], pixels[b]):
            raise RenderError(f"contact frames {a} and {b} decode to identical pixels; the MP4 or its decoding is frozen")
    contact = (args.contact or (args.out_mp4.parent / "final_demo_contact.png")).resolve()
    o = bpy.data.images.new("FinalContact", width=3 * tw, height=2 * th, alpha=True)
    o.pixels.foreach_set(grid.ravel())
    o.filepath_raw = str(contact)
    o.file_format = 'PNG'
    o.save()
    if not contact.is_file():
        raise RenderError(f"contact sheet not written: {contact}")
    shutil.rmtree(work)
    print(f"DEMO_OK {args.out_mp4} contact={contact} frames={spot} ({time.time() - t0:.1f}s)")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except RenderError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(2)
    except Exception as exc:
        import traceback
        traceback.print_exc()
        print(f"ERROR: render_bird_demo failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        sys.exit(1)
