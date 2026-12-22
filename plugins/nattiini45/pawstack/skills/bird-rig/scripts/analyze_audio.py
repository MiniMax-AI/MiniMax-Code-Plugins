#!/usr/bin/env python3
# Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/bird/scripts/analyze_audio.py. Licence notice: NOTICE.md in this skill's folder.
"""Bird call and wing-flap analyser for the bird-rig skill (Python 3 stdlib only).

Writes audio_analysis.json for rig_bird_blender.py --audio-json:
  coo_frames     per-frame (24 fps) RMS and 150-3000 Hz spectral centroid of the call
                 clip; drives beak gape width, upper-beak lift and throat puff.
  takeoff_peaks  wing-clap transient times and normalised amplitudes of the flap clip
                 (20 ms RMS envelope, 5 ms hop, 22% threshold, >= 75 ms apart); the
                 takeoff wingbeats lock their downstroke to these peaks.

16-bit PCM .wav is read directly. Any other format (.mp3, .m4a, .flac, 24-bit wav)
is decoded with ffmpeg, which must be on PATH. Exits nonzero with an "error:" line
when a given file is missing or empty, cannot be decoded, holds no samples, or a
flap clip has no transient above the threshold.
"""

from __future__ import annotations

import argparse
import cmath
import json
import math
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

FPS = 24.0


class AudioError(Exception):
    pass


def decode_to_mono_wav(src: Path, tmp_dir: Path) -> Path:
    if src.suffix.lower() == ".wav":
        with wave.open(str(src), "rb") as wf:
            if wf.getsampwidth() == 2:
                return src
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise AudioError(f"{src.name} needs decoding but ffmpeg is not on PATH; install ffmpeg or supply 16-bit PCM .wav")
    dst = tmp_dir / f"{src.stem}_mono16k.wav"
    res = subprocess.run(
        [ffmpeg, "-nostdin", "-v", "error", "-y", "-i", str(src), "-ac", "1", "-ar", "16000", "-sample_fmt", "s16", str(dst)],
        capture_output=True, text=True,
    )
    if res.returncode != 0 or not dst.is_file():
        raise AudioError(f"ffmpeg could not decode {src}: {res.stderr.strip()[-400:]}")
    return dst


def read_wav_mono(path: Path) -> tuple[list[float], int]:
    try:
        with wave.open(str(path), "rb") as wf:
            ch, sr, sw, n = wf.getnchannels(), wf.getframerate(), wf.getsampwidth(), wf.getnframes()
            raw = wf.readframes(n)
    except (wave.Error, EOFError) as exc:
        raise AudioError(f"not a readable PCM wav: {path} ({exc})")
    if sw != 2:
        raise AudioError(f"expected 16-bit PCM wav, got {sw * 8}-bit: {path}")
    n = len(raw) // (2 * ch)
    if n == 0:
        raise AudioError(f"no audio samples in {path}")
    vals = struct.unpack(f"<{n * ch}h", raw[: n * ch * 2])
    if ch == 1:
        samples = [v / 32768.0 for v in vals]
    else:
        samples = [sum(vals[i:i + ch]) / (ch * 32768.0) for i in range(0, len(vals), ch)]
    return samples, sr


def fft_radix2(x: list[complex]) -> list[complex]:
    n = len(x)
    if n <= 1:
        return x
    even = fft_radix2(x[0::2])
    odd = fft_radix2(x[1::2])
    factor = -2j * math.pi / n
    out = [0j] * n
    half = n // 2
    for k in range(half):
        t = cmath.exp(factor * k) * odd[k]
        out[k] = even[k] + t
        out[k + half] = even[k] - t
    return out


def analyze_call(wav_path: Path, max_frames: int) -> tuple[list[dict], float]:
    samples, sr = read_wav_mono(wav_path)
    win = 1024
    hann = [0.5 * (1.0 - math.cos(2.0 * math.pi * i / (win - 1))) for i in range(win)]
    frames = []
    max_rms = 1e-6
    n_total = len(samples)
    total_f = min(max_frames, int(math.ceil((n_total / sr) * FPS)))
    for f in range(1, total_f + 1):
        c_idx = int(((f - 0.5) / FPS) * sr)
        s0 = max(0, min(n_total - win, c_idx - win // 2))
        seg = samples[s0:s0 + win]
        if len(seg) < win:
            seg = seg + [0.0] * (win - len(seg))
        rms = math.sqrt(sum(v * v for v in seg) / win)
        max_rms = max(max_rms, rms)
        spec = fft_radix2([complex(seg[i] * hann[i], 0.0) for i in range(win)])
        num, den = 0.0, 1e-9
        for k in range(1, win // 2):
            freq = k * sr / win
            if 150.0 <= freq <= 3000.0:
                mag = abs(spec[k])
                num += freq * mag
                den += mag
        frames.append({"frame": f, "rms": round(rms, 6), "centroid": round(num / den, 1)})
    return frames, round(max_rms, 6)


def analyze_flaps(wav_path: Path) -> list[dict]:
    samples, sr = read_wav_mono(wav_path)
    hop = max(1, int(sr * 0.005))
    win = max(1, int(sr * 0.020))
    env, times = [], []
    for i in range(0, len(samples) - win, hop):
        seg = samples[i:i + win]
        env.append(math.sqrt(sum(v * v for v in seg) / win))
        times.append((i + win * 0.5) / sr)
    if not env or max(env) <= 1e-6:
        return []
    peak_max = max(env)
    thresh = peak_max * 0.22
    min_gap = 0.075
    peaks, last_t = [], -1.0
    for i in range(1, len(env) - 1):
        if env[i] >= thresh and env[i] >= env[i - 1] and env[i] >= env[i + 1]:
            t = times[i]
            if t - last_t >= min_gap:
                peaks.append({"t_sfx": round(t, 4), "amp": round(env[i] / peak_max, 4)})
                last_t = t
    return peaks


def require(path: Path, flag: str) -> None:
    if not path.is_file():
        raise AudioError(f"{flag} file not found: {path}")
    if path.stat().st_size == 0:
        raise AudioError(f"{flag} file is empty: {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Analyse bird call and wing-flap audio into audio_analysis.json for rig_bird_blender.py.")
    parser.add_argument("--coo", type=Path, default=None, help="Bird call clip (.wav, or .mp3/.m4a/.flac via ffmpeg)")
    parser.add_argument("--flap", type=Path, default=None, help="Wing-flap/takeoff clip (.wav, or .mp3/.m4a/.flac via ffmpeg)")
    parser.add_argument("--out", required=True, type=Path, help="Output audio_analysis.json path")
    parser.add_argument("--max-frames", type=int, default=160, help="Analyse at most this many 24 fps frames of the call (default: 160)")
    args = parser.parse_args()
    if not (args.coo or args.flap):
        parser.error("give --coo, --flap or both")

    out = {"fps": FPS, "coo_max_rms": 0.05, "coo_frames": [], "takeoff_peaks": []}
    try:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            if args.coo:
                require(args.coo, "--coo")
                frames, max_rms = analyze_call(decode_to_mono_wav(args.coo, tmp), args.max_frames)
                if not frames:
                    raise AudioError(f"--coo {args.coo} produced no analysis frames")
                out["coo_frames"], out["coo_max_rms"] = frames, max_rms
            if args.flap:
                require(args.flap, "--flap")
                peaks = analyze_flaps(decode_to_mono_wav(args.flap, tmp))
                if not peaks:
                    raise AudioError(f"--flap {args.flap} has no wing-clap transient above 22% of its peak; drop --flap to use procedural wingbeats")
                out["takeoff_peaks"] = peaks
    except AudioError as exc:
        sys.exit(f"error: {exc}")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"Wrote {args.out}: {len(out['coo_frames'])} call frames, {len(out['takeoff_peaks'])} flap peaks.")


if __name__ == "__main__":
    main()
