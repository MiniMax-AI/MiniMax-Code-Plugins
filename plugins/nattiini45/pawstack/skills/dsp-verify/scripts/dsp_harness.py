#!/usr/bin/env python3
# Adapted from audio-dsp-skills (MIT), github.com/cwalo/audio-dsp-skills at f9adc73, skills/audio-dsp/scripts/dsp_harness.py. Modified by pawstack: explicit UTF-8 encodings on four open() calls; null and blocksize fail on channel-count, length and sample-rate mismatches on non-finite options, empty overlaps, unchecked heads and tails under a lag and silent references, the lag search fits short renders; a malformed --blocks file exits 2; --flat fails on silent or incoherent output; gen blocks rejects --max-block < 1. Licence notice: NOTICE.md in this skill's folder.
"""dsp_harness.py - adversarial stimuli and black-box measurements for audio DSP.

  1. gen <kind> stim.wav [...]      write a stimulus (float32 WAV, raw .f32 or .npy) plus stim.wav.json (its params)
  2. render YOUR processor offline over the stimulus and write its output (WAV / .f32 / .npy)
  3. measure <kind> out.wav [...]   print the numbers and "RESULT: PASS" or "RESULT: FAIL"

Kinds
  alias      single tone above fs/4: every spur below Nyquist except f0 is aliasing   (gate: spurs <= -70 dBFS)
  imd        two tones near Nyquist: separates legitimate in-band IMD from aliases     (gate: aliases <= -70 dBFS)
  steps      1 kHz level steps -60..+18 dBFS: static transfer curve and headroom        (gate: +-0.2 dB of spec)
  broadband  pink noise + log sweep + transients, for block-size invariance and general use
  sine       clean sine to process while sweeping parameters (click/zipper detection)
  chaos      0 dBFS impulse then silence: NaN/Inf, boundedness, decay, denormals
  blocks     (gen only) randomised prime block-size schedule for the chunked render
  null       (measure only) latency-aligned null between two files                     (gate: <= -120 dBFS)
  blocksize  (measure only) null of one-block vs chunked renders, lag 0                (gate: <= -120 dBFS)
  clicks     (measure only) impulsive HF spikes in a processed sine
  response   (measure only) magnitude response of one or more outputs vs the stimulus (before/after overlay)
  noise      (gen only) white noise at a low level, for `measure response`

Add --plot out.png to alias, steps and response for a before/after figure (needs matplotlib; everything else needs
only numpy). --overlay FILE (repeatable) adds other renders, e.g. the original code, to the same figure.

Exit status: 0 all checks passed, 1 a check failed, 2 usage or I/O error. Needs Python 3.9+ and numpy.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import struct
import sys

import numpy as np

TINY = 1e-30
FLT_MIN_NORMAL = 1.17549435e-38


# ----------------------------------------------------------------------------------------------- audio I/O

def _read_wav(path: str):
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] not in (b"RIFF", b"RF64") or data[8:12] != b"WAVE":
        raise ValueError(f"{path}: not a RIFF/WAVE file")
    pos, fmt, raw = 12, None, None
    while pos + 8 <= len(data):
        cid = data[pos:pos + 4]
        size = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body_end = min(len(data), pos + 8 + size) if size != 0xFFFFFFFF else len(data)
        if cid == b"fmt ":
            fmt = data[pos + 8:body_end]
        elif cid == b"data":
            raw = data[pos + 8:body_end]
        pos = pos + 8 + size + (size & 1)
    if fmt is None or raw is None:
        raise ValueError(f"{path}: missing fmt or data chunk")
    tag, ch, sr, _, block_align, bits = struct.unpack("<HHIIHH", fmt[:16])
    if tag == 0xFFFE and len(fmt) >= 26:  # WAVE_FORMAT_EXTENSIBLE: sub-format GUID starts with the real tag
        tag = struct.unpack("<H", fmt[24:26])[0]
    n = len(raw) // block_align
    raw = raw[: n * block_align]
    if tag == 3 and bits == 32:
        x = np.frombuffer(raw, "<f4").astype(np.float64)
    elif tag == 3 and bits == 64:
        x = np.frombuffer(raw, "<f8").astype(np.float64)
    elif tag == 1 and bits == 16:
        x = np.frombuffer(raw, "<i2").astype(np.float64) / 32768.0
    elif tag == 1 and bits == 24:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        x = ((v ^ 0x800000) - 0x800000).astype(np.float64) / 8388608.0
    elif tag == 1 and bits == 32:
        x = np.frombuffer(raw, "<i4").astype(np.float64) / 2147483648.0
    elif tag == 1 and bits == 8:
        x = (np.frombuffer(raw, np.uint8).astype(np.float64) - 128.0) / 128.0
    else:
        raise ValueError(f"{path}: unsupported WAV format tag={tag} bits={bits}")
    return x.reshape(n, ch), int(sr), np.frombuffer(raw, "<f4").reshape(n, ch) if (tag == 3 and bits == 32) else None


def read_audio(path: str, sr: float | None = None, channels: int = 1):
    """Return (frames x channels float64, sample rate, original float32 array or None)."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".wav":
        return _read_wav(path)
    if ext == ".npy":
        a = np.load(path)
        if a.ndim == 1:
            a = a[:, None]
        elif a.shape[0] <= 16 and a.shape[1] > a.shape[0]:
            a = a.T  # (channels, frames) -> (frames, channels)
        if sr is None:
            raise ValueError(f"{path}: .npy needs --sr (or --meta)")
        f32 = a.astype(np.float32) if a.dtype == np.float32 else None
        return a.astype(np.float64), int(sr), f32
    if ext in (".f32", ".raw"):
        if sr is None:
            raise ValueError(f"{path}: raw float32 needs --sr (or --meta)")
        a = np.fromfile(path, dtype="<f4")
        if a.size % channels:
            raise ValueError(f"{path}: {a.size} samples is not a multiple of --channels {channels}")
        a = a.reshape(-1, channels)
        return a.astype(np.float64), int(sr), a
    raise ValueError(f"{path}: use .wav, .f32/.raw (interleaved little-endian float32) or .npy")


def write_audio(path: str, x: np.ndarray, sr: int):
    if x.ndim == 1:
        x = x[:, None]
    ext = os.path.splitext(path)[1].lower()
    x32 = np.ascontiguousarray(x, dtype="<f4")
    if ext in (".f32", ".raw"):
        x32.tofile(path)
        return
    if ext == ".npy":
        np.save(path, x32)
        return
    n, ch = x32.shape
    payload = x32.tobytes()
    fmt = struct.pack("<HHIIHHH", 3, ch, sr, sr * ch * 4, ch * 4, 32, 0)
    fact = struct.pack("<I", n)
    body = (b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"fact" + struct.pack("<I", 4) + fact
            + b"data" + struct.pack("<I", len(payload)) + payload)
    with open(path, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", len(body)) + body)


# ----------------------------------------------------------------------------------------------- helpers

def dbfs(v) -> float:
    return 20.0 * math.log10(max(abs(float(v)), TINY))


def fold(f: float, sr: float) -> float:
    return abs(f - round(f / sr) * sr)


def fade(x: np.ndarray, sr: int, ms: float = 10.0) -> np.ndarray:
    n = min(int(sr * ms / 1000), len(x) // 2)
    if n > 0:
        r = 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
        if x.ndim == 2:
            r = r[:, None]
        x[:n] *= r
        x[-n:] *= r[::-1]
    return x


def blackman_harris(n: int) -> np.ndarray:
    k = np.arange(n)
    a = (0.35875, 0.48829, 0.14128, 0.01168)
    return (a[0] - a[1] * np.cos(2 * np.pi * k / n) + a[2] * np.cos(4 * np.pi * k / n)
            - a[3] * np.cos(6 * np.pi * k / n))


def steady_segment(x: np.ndarray, sr: int, skip_s: float, max_pow: int = 17) -> np.ndarray:
    start = min(int(skip_s * sr), len(x) // 4)
    end = len(x) - int(0.05 * sr)
    avail = end - start
    if avail < 4096:
        raise ValueError(f"only {avail} usable samples after skipping {skip_s}s; render a longer stimulus")
    n = 1 << min(max_pow, int(math.floor(math.log2(avail))))
    return x[start:start + n]


def spectrum(x: np.ndarray, sr: int):
    """Blackman-Harris windowed spectrum calibrated so a sine of amplitude A reads 20*log10(A) dBFS."""
    w = blackman_harris(len(x))
    mag = np.abs(np.fft.rfft(x * w)) * 2.0 / w.sum()
    freqs = np.arange(len(mag)) * sr / len(x)
    return freqs, 20 * np.log10(np.maximum(mag, TINY)), sr / len(x)


def local_peaks(levels: np.ndarray, floor_db: float):
    l = levels
    idx = np.nonzero((l[1:-1] >= l[:-2]) & (l[1:-1] > l[2:]) & (l[1:-1] > floor_db))[0] + 1
    return idx


def load_meta(path: str | None) -> dict:
    if not path:
        return {}
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def pick(arg, meta: dict, key: str, default):
    if arg is not None:
        return arg
    return meta.get(key, default)


class Report:
    def __init__(self):
        self.failures: list[str] = []
        self.warnings: list[str] = []

    def fail(self, msg: str):
        self.failures.append(msg)

    def warn(self, msg: str):
        self.warnings.append(msg)

    def finish(self) -> int:
        for w in self.warnings:
            print(f"WARNING: {w}")
        if self.failures:
            for f in self.failures:
                print(f"FAIL: {f}")
            print("RESULT: FAIL")
            return 1
        print("RESULT: PASS")
        return 0


def check_finite(x: np.ndarray, rep: Report) -> bool:
    bad = ~np.isfinite(x)
    if bad.any():
        first = int(np.argwhere(bad)[0][0])
        rep.fail(f"{int(bad.sum())} NaN/Inf samples (first at frame {first})")
        return False
    return True


# ----------------------------------------------------------------------------------------------- plotting

def pyplot():
    """matplotlib, imported only when a plot is requested."""
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        raise ValueError("--plot needs matplotlib (pip install matplotlib, or brew install python-matplotlib)")
    plt.rcParams.update({"figure.figsize": (8, 4.5), "axes.grid": True, "grid.alpha": 0.3, "font.size": 9})
    return plt


LINESTYLES = ["-", "--", "-.", ":"]


def hz_axis(ax):
    from matplotlib.ticker import FixedLocator, FuncFormatter, NullLocator
    ticks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
    ax.xaxis.set_major_locator(FixedLocator(ticks))
    ax.xaxis.set_minor_locator(NullLocator())
    ax.xaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v / 1000:g}k" if v >= 1000 else f"{v:g}"))


def save_plot(plt, fig, path: str):
    caption = getattr(fig, "_dsp_caption", None)
    if caption:
        import textwrap
        lines = textwrap.wrap(caption, 125)
        fig.tight_layout(rect=(0, 0.035 * len(lines) + 0.01, 1, 1))
        fig.text(0.01, 0.012, "\n".join(lines), fontsize=7.5, color="0.3", va="bottom", ha="left")
    else:
        fig.tight_layout()
    fig.savefig(path, dpi=130)
    plt.close(fig)
    print(f"plot: {path}")


def labels_for(a, n: int, files=None) -> list[str]:
    """Legend labels: --labels if given, otherwise the file names (never anonymous "#1")."""
    given = [l.strip() for l in a.labels.split(",")] if getattr(a, "labels", None) else []
    files = files or []
    return [given[i] if i < len(given) else (os.path.splitext(os.path.basename(files[i]))[0] if i < len(files)
                                             else f"#{i + 1}") for i in range(n)]


def mark_identical(names, curves, exact_db=0.01, near_db=0.5):
    """A curve drawn on top of another is invisible; say so in its legend label."""
    out = list(names)
    for i in range(1, len(curves)):
        for j in range(i):
            a, b = np.asarray(curves[i], float), np.asarray(curves[j], float)
            if a.shape != b.shape:
                continue
            d = float(np.nanmax(np.abs(a - b)))
            if d <= exact_db:
                out[i] = f"{names[i]} (= {names[j]}, identical)"
                break
            if d <= near_db:
                out[i] = f"{names[i]} (≈ {names[j]}, within {d:.2f} dB)"
                break
    return out


def subtitle(ax, text):
    """'How to read this figure' caption, drawn under the plot by save_plot."""
    ax.figure._dsp_caption = text


# ----------------------------------------------------------------------------------------------- generators

def tone(f: float, level_db: float, n: int, sr: int, phase: float = 0.0) -> np.ndarray:
    return 10 ** (level_db / 20) * np.sin(2 * np.pi * f * np.arange(n) / sr + phase)


def gen_alias(a):
    sr = a.sr
    f0 = a.f0 if a.f0 else round(0.27806 * sr)  # 13347 Hz at 48 kHz: above fs/4, not a simple ratio of fs
    if f0 >= sr / 2:
        raise ValueError("--f0 must be below Nyquist")
    if 2 * f0 < sr / 2 and not a.harmonics_ok:
        print(f"note: 2*f0 = {2 * f0} Hz is below Nyquist, so in-band harmonics will appear. Use f0 > fs/4 for the "
              f"single-tone aliasing test, or measure with --harmonics-ok.")
    n = int(a.seconds * sr)
    x = fade(tone(f0, a.level, n, sr), sr)
    return x, dict(f0=f0, level=a.level)


def gen_imd(a):
    sr = a.sr
    # ~18.5 and ~19.5 kHz at 48 kHz, deliberately offset from a round grid so that no in-band IMD product up to
    # order 15 lands within 130 Hz of a folded (aliased) product - otherwise the two can't be told apart.
    f1 = a.f1 if a.f1 else round(0.385325 * sr, 1)
    f2 = a.f2 if a.f2 else round(0.406710 * sr, 1)
    if max(f1, f2) >= sr / 2:
        raise ValueError("tones must be below Nyquist")
    n = int(a.seconds * sr)
    x = fade(tone(f1, a.level, n, sr) + tone(f2, a.level, n, sr, 1.0), sr)
    return x, dict(f1=f1, f2=f2, level=a.level)


def step_levels(lo: float, hi: float, step: float):
    k = int(round((hi - lo) / step))
    return [lo + i * step for i in range(k + 1)]


def gen_steps(a):
    sr = a.sr
    levels = step_levels(a.lo, a.hi, a.step)
    seg = int(a.step_ms * sr / 1000)
    n = seg * len(levels)
    env = np.repeat([10 ** (l / 20) for l in levels], seg)
    ramp = int(0.002 * sr)  # 2 ms amplitude ramps between steps
    if ramp > 1:
        kernel = np.hanning(2 * ramp + 1)
        kernel /= kernel.sum()
        env = np.convolve(np.pad(env, ramp, mode="edge"), kernel, mode="valid")[:n]
    x = env * np.sin(2 * np.pi * a.freq * np.arange(n) / sr)
    x = fade(x, sr, 2.0)
    return x, dict(freq=a.freq, lo=a.lo, hi=a.hi, step=a.step, step_ms=a.step_ms, levels=levels)


def pink(n: int, rng) -> np.ndarray:
    w = np.fft.rfft(rng.standard_normal(n))
    f = np.arange(len(w))
    f[0] = 1
    p = np.fft.irfft(w / np.sqrt(f), n)
    p[...] -= p.mean()
    return p / (np.sqrt(np.mean(p ** 2)) + TINY)


def gen_broadband(a):
    sr, n = a.sr, int(a.seconds * a.sr)
    rng = np.random.default_rng(a.seed)
    t = np.arange(n) / sr
    f1, f2 = 20.0, 0.45 * sr
    T = a.seconds
    sweep = 10 ** (-12 / 20) * np.sin(2 * np.pi * f1 * T / math.log(f2 / f1) * (np.exp(t / T * math.log(f2 / f1)) - 1))
    chans = []
    for c in range(a.channels):
        x = 10 ** (-20 / 20) * pink(n, rng) + (sweep if c == 0 else -sweep[::-1])
        burst_len = int(0.02 * sr)
        env = np.exp(-np.arange(burst_len) / (0.005 * sr))
        for start in range(int((0.1 + 0.03 * c) * sr), n - burst_len, int(0.25 * sr)):
            x[start:start + burst_len] += 0.5 * env * rng.standard_normal(burst_len)
        chans.append(x)
    x = np.stack(chans, 1)
    x *= 10 ** (-3 / 20) / np.max(np.abs(x))
    return fade(x, sr), dict(seed=a.seed, note="pink noise -20 dBFS + log sweep 20 Hz..0.45 fs + 4 transient bursts/s, "
                                                "peak -3 dBFS; channels decorrelated")


def gen_sine(a):
    n = int(a.seconds * a.sr)
    return fade(tone(a.freq, a.level, n, a.sr), a.sr), dict(freq=a.freq, level=a.level)


def gen_noise(a):
    n = int(a.seconds * a.sr)
    rng = np.random.default_rng(a.seed)
    x = rng.standard_normal((n, a.channels))
    x *= 10 ** (a.level / 20) / np.sqrt(np.mean(x ** 2))
    return fade(x, a.sr), dict(level_rms=a.level, seed=a.seed)


def gen_chaos(a):
    n = int(a.seconds * a.sr)
    x = np.zeros(n)
    at = int(a.impulse_at * a.sr)
    x[at] = 10 ** (a.level / 20)
    return x, dict(impulse_at=a.impulse_at, level=a.level)


PRIMES = [1, 2, 3, 5, 7, 11, 13, 17, 23, 31, 37, 61, 113, 127, 257, 509]


def cmd_gen_blocks(a) -> int:
    rng = np.random.default_rng(a.seed)
    if a.max_block < 1 or a.frames < 0:
        raise ValueError("--max-block must be >= 1 and --frames >= 0")
    choices = sorted(set([p for p in PRIMES if p <= a.max_block] + [a.max_block]))
    sizes, total = [], 0
    while total < a.frames:
        s = int(rng.choice(choices))
        s = min(s, a.frames - total)
        sizes.append(s)
        total += s
    out = json.dumps(sizes)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(out + "\n")
        print(f"wrote {len(sizes)} block sizes ({total} frames, sizes from {choices}) to {a.out}")
    else:
        print(out)
    return 0


GENERATORS = dict(alias=gen_alias, imd=gen_imd, steps=gen_steps, broadband=gen_broadband, sine=gen_sine,
                  chaos=gen_chaos, noise=gen_noise)

NEXT_STEP = dict(
    alias="measure alias OUT --meta {meta}",
    imd="measure imd OUT --meta {meta}",
    steps="measure steps OUT --meta {meta} --expect unity|compressor|none [...]",
    broadband="render once as a single block and once with `gen blocks` sizes, then: measure blocksize ONE CHUNKED",
    sine="sweep each parameter across its full range while rendering, then: measure clicks OUT",
    chaos="measure chaos OUT --meta {meta}",
    noise="measure response STIM OUT [OTHER_OUT ...] --labels a,b --plot response.png",
)


def cmd_gen(a) -> int:
    x, params = GENERATORS[a.kind](a)
    if x.ndim == 1:
        x = np.repeat(x[:, None], a.channels, 1)
    write_audio(a.out, x, a.sr)
    meta = dict(kind=a.kind, sr=a.sr, channels=x.shape[1], frames=x.shape[0], **params)
    meta_path = a.out + ".json"
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)
    peak = float(np.max(np.abs(x)))
    print(f"wrote {a.out}: {a.kind}, {x.shape[0]} frames x {x.shape[1]} ch @ {a.sr} Hz, peak {dbfs(peak):+.1f} dBFS")
    print(f"wrote {meta_path}")
    if peak > 1.0:
        print("note: stimulus exceeds 0 dBFS on purpose (headroom test); keep the processor's I/O in float")
    print("next: render your processor over it, then: python3 dsp_harness.py "
          + NEXT_STEP[a.kind].format(meta=meta_path))
    return 0


# ----------------------------------------------------------------------------------------------- measurements

def load_for_measure(path: str, a, meta: dict):
    sr = a.sr if a.sr else meta.get("sr")
    channels = a.channels if a.channels else meta.get("channels", 1)
    x, sr, x32 = read_audio(path, sr, channels)
    print(f"{path}: {x.shape[0]} frames x {x.shape[1]} ch @ {sr} Hz")
    return x, sr, x32


def describe_spurs(spurs, limit=6):
    for f, lvl, label in spurs[:limit]:
        print(f"    {f:10.1f} Hz  {lvl:7.1f} dBFS  {label}")


def measure_alias(a) -> int:
    meta = load_meta(a.meta)
    x, sr, _ = load_for_measure(a.file, a, meta)
    f0 = float(pick(a.f0, meta, "f0", 0))
    if not f0:
        print("need --f0 (or --meta from `gen alias`)")
        return 2
    thr = a.threshold
    rep = Report()
    if not check_finite(x, rep):
        return rep.finish()
    nyq = sr / 2
    print(f"f0 = {f0:.1f} Hz, Nyquist = {nyq:.0f} Hz, gate: largest alias spur <= {thr:.1f} dBFS"
          + (", in-band harmonics allowed" if a.harmonics_ok else "")
          + (f", searching only below {a.max_freq:.0f} Hz" if a.max_freq else ""))
    for j in range(1, 5):  # the strongest aliases come from harmonics folding off the first few multiples of fs
        q = j * sr / f0
        if abs(q - round(q)) * f0 < 20.0:
            rep.fail(f"invalid stimulus: fs/f0 = {sr / f0:.4f} is (nearly) a ratio of small integers, so aliases land "
                     f"on or next to f0's own harmonics and hide under them. Re-run with an f0 like {f0 * 1.0237:.1f} Hz.")
            break
    if f0 <= sr / 4 and not a.harmonics_ok:
        rep.warn("f0 <= fs/4: 2*f0 is in band, so legitimate harmonics will be reported as spurs. "
                 "Use f0 > fs/4 or --harmonics-ok.")
    alias_spectrum0 = None
    for c in range(x.shape[1]):
        seg = steady_segment(x[:, c], sr, a.skip)
        freqs, lv, bw = spectrum(seg, sr)
        excl = 12 * bw  # Blackman-Harris main lobe is +-4 bins; skip its first sidelobes too
        mask = np.ones_like(lv, dtype=bool)
        mask[freqs < max(20.0, excl)] = False
        if a.max_freq:
            mask[freqs > a.max_freq] = False
        mask[np.abs(freqs - f0) <= excl] = False
        harm_inband = [k * f0 for k in range(2, int(nyq // f0) + 1)]
        if a.harmonics_ok:
            for h in harm_inband:
                mask[np.abs(freqs - h) <= excl] = False
        fund = float(lv[np.abs(freqs - f0) <= excl].max())
        print(f"  ch{c}: fundamental {fund:+.1f} dBFS (FFT {len(seg)} pts, {bw:.2f} Hz/bin)")
        if fund < -60:
            rep.fail(f"ch{c}: fundamental only {fund:.1f} dBFS - output (nearly) silent, measurement meaningless")
            continue
        peaks = [int(i) for i in local_peaks(lv, a.floor) if mask[i]]
        peaks = sorted(peaks, key=lambda i: -lv[i])[:200]
        folds = [(k, fold(k * f0, sr)) for k in range(2, 400) if k * f0 >= nyq or not a.harmonics_ok]
        spurs = []
        for i in peaks:
            f = freqs[i]
            if any(abs(f - s[0]) <= excl for s in spurs):
                continue
            label = next((f"alias of harmonic {k} ({k * f0 / 1000:.1f} kHz)" for k, fa in folds
                          if abs(fa - f) <= 2 * bw), "unexplained")
            if not a.harmonics_ok and any(abs(f - h) <= 2 * bw for h in harm_inband):
                label = "in-band harmonic (not aliasing - see warning)"
            spurs.append((f, float(lv[i]), label))
        if not spurs:
            print(f"    no spurs above {a.floor} dBFS")
            continue
        if c == 0:
            alias_spectrum0 = (freqs, lv, spurs[:6], fund)
        describe_spurs(spurs)
        worst = spurs[0]
        print(f"  ch{c}: largest spur {worst[1]:+.1f} dBFS at {worst[0]:.1f} Hz "
              f"({worst[1] - fund:+.1f} dB re fundamental)")
        if worst[1] > thr:
            rep.fail(f"ch{c}: spur {worst[1]:.1f} dBFS at {worst[0]:.1f} Hz exceeds {thr:.1f} dBFS ({worst[2]})")
    if a.plot:
        plot_alias(a, sr, f0, thr, alias_spectrum0)
    return rep.finish()


def peak_decimate(freqs, lv, n=2000):
    """Peak-hold decimation so narrow spurs survive in a plot."""
    step = max(1, len(lv) // n)
    m = len(lv) // step * step
    return freqs[:m:step], lv[:m].reshape(-1, step).max(1)


def plot_alias(a, sr, f0, thr, main):
    plt = pyplot()
    fig, ax = plt.subplots()
    files = [a.file] + list(a.overlay or [])
    names = labels_for(a, len(files), files)
    spectra = []
    for path in files:
        y, _, _ = read_audio(path, sr, a.channels or 1)
        fr, lv, _ = spectrum(steady_segment(y[:, 0], sr, a.skip), sr)
        spectra.append(peak_decimate(fr, lv))
    names = mark_identical(names, [lv for _, lv in spectra])
    for i, (fr, lv) in enumerate(spectra):
        ax.plot(fr / 1000, lv, lw=0.8, label=names[i], zorder=3 - i * 0.1, alpha=1.0 if i == 0 else 0.55)
    ax.axhline(thr, color="k", ls="--", lw=0.8, label=f"gate {thr:g} dBFS")
    if main and main[2]:
        for f, l, _ in main[2][:4]:
            ax.annotate(f"{f / 1000:.2f} kHz", (f / 1000, l), textcoords="offset points", xytext=(0, 6), fontsize=7,
                        ha="center")
    ax.set(xlabel="frequency (kHz)", ylabel="dBFS (sine-calibrated)", xlim=(0, sr / 2000), ylim=(-160, 10),
           title=f"Aliasing of a {f0:.0f} Hz tone at {sr / 1000:g} kHz")
    subtitle(ax, "How to read: the tall spike is the test tone; every other spike is an alias (harmonics folded back "
                 "below Nyquist). Lower is better; the dashed line is the gate.")
    ax.legend(loc="upper right")
    save_plot(plt, fig, a.plot)


def measure_imd(a) -> int:
    meta = load_meta(a.meta)
    x, sr, _ = load_for_measure(a.file, a, meta)
    f1 = float(pick(a.f1, meta, "f1", 0))
    f2 = float(pick(a.f2, meta, "f2", 0))
    if not (f1 and f2):
        print("need --f1 and --f2 (or --meta from `gen imd`)")
        return 2
    rep = Report()
    if not check_finite(x, rep):
        return rep.finish()
    nyq = sr / 2
    # In-band products of any order up to --max-order are legitimate (a hard-driven curve really makes them).
    # Folded products are only searched up to --alias-order: with the default tones the two sets then stay
    # >100 Hz apart at every sample rate, so each spur has exactly one explanation.
    inband, aliased = [], []
    o = max(a.max_order, a.alias_order)
    for m in range(-o, o + 1):
        for n in range(-o, o + 1):
            order = abs(m) + abs(n)
            f = m * f1 + n * f2
            if order < 2 or f <= 0:
                continue
            if f < nyq and order <= a.max_order:
                inband.append((order, f, m, n))
            elif f >= nyq and order <= a.alias_order:
                aliased.append((order, f, m, n))
    inband.sort()
    aliased.sort()
    print(f"f1 = {f1:.1f} Hz, f2 = {f2:.1f} Hz, in-band products up to order {a.max_order}, aliases up to order "
          f"{a.alias_order}; "
          f"gate: aliased/unexplained spurs <= {a.threshold:.1f} dBFS (in-band IMD is reported, not gated)")
    for c in range(x.shape[1]):
        seg = steady_segment(x[:, c], sr, a.skip)
        freqs, lv, bw = spectrum(seg, sr)
        excl = 12 * bw
        tol = 2 * bw
        peaks = [int(i) for i in local_peaks(lv, a.floor)
                 if freqs[i] >= 20 and abs(freqs[i] - f1) > excl and abs(freqs[i] - f2) > excl]
        peaks = sorted(peaks, key=lambda i: -lv[i])[:200]
        expected, bad, seen = [], [], []
        for i in peaks:
            f = freqs[i]
            if any(abs(f - s) <= excl for s in seen):
                continue
            seen.append(f)
            # explain each spur by its lowest-order product: in-band IMD/harmonic (legitimate) or folded (alias)
            hit = next(((od, m, n) for od, ff, m, n in inband if abs(ff - f) <= tol), None)
            al = next(((od, m, n, ff) for od, ff, m, n in aliased if abs(fold(ff, sr) - f) <= tol), None)
            if hit and (not al or hit[0] < al[0]):
                expected.append((f, float(lv[i]), f"IMD/harmonic m={hit[1]:+d} n={hit[2]:+d} (order {hit[0]})"))
                continue
            if al:
                label = f"ALIAS of m={al[1]:+d} n={al[2]:+d} ({al[3] / 1000:.1f} kHz, order {al[0]})"
                if hit:
                    label += f" - ambiguous: also in-band order {hit[0]}; use the default tone frequencies"
            else:
                label = "unexplained (higher-order alias, noise or modulation)"
            bad.append((f, float(lv[i]), label))
        print(f"  ch{c}: expected in-band products:")
        describe_spurs(expected) if expected else print("    none above floor")
        print(f"  ch{c}: aliases / unexplained:")
        describe_spurs(bad) if bad else print("    none above floor")
        if bad and bad[0][1] > a.threshold:
            rep.fail(f"ch{c}: {bad[0][1]:.1f} dBFS at {bad[0][0]:.1f} Hz exceeds {a.threshold:.1f} dBFS ({bad[0][2]})")
    return rep.finish()


def tone_amplitude(w: np.ndarray, freq: float, sr: int) -> float:
    """Amplitude of the component at `freq` (Hann-windowed single-bin DFT): immune to harmonics and noise."""
    win = np.hanning(len(w) + 2)[1:-1]
    ph = np.exp(-2j * np.pi * freq * np.arange(len(w)) / sr)
    return 2.0 * abs(np.sum(w * win * ph)) / win.sum()


def soft_knee_curve(xdb: float, T: float, R: float, W: float) -> float:
    if W > 0 and abs(xdb - T) <= W / 2:
        return xdb + (1 / R - 1) * (xdb - T + W / 2) ** 2 / (2 * W)
    if xdb < T - W / 2 or (W <= 0 and xdb <= T):
        return xdb
    return T + (xdb - T) / R


def measure_steps(a) -> int:
    meta = load_meta(a.meta)
    if not meta and not a.levels_from_args:
        print("need --meta from `gen steps` (or pass --lo/--hi/--step/--step-ms and --levels-from-args)")
        return 2
    x, sr, _ = load_for_measure(a.file, a, meta)
    lo = pick(a.lo, meta, "lo", -60.0)
    hi = pick(a.hi, meta, "hi", 18.0)
    step = pick(a.step, meta, "step", 3.0)
    step_ms = pick(a.step_ms, meta, "step_ms", 400.0)
    levels = step_levels(lo, hi, step)
    seg = int(step_ms * sr / 1000)
    rep = Report()
    if not check_finite(x, rep):
        return rep.finish()
    if len(x) < seg * len(levels):
        rep.fail(f"output has {len(x)} frames, expected {seg * len(levels)} (latency? trim/pad to stimulus length)")
        return rep.finish()
    lat = int(a.latency)
    if a.expect == "compressor" and a.threshold is None:
        print("--expect compressor needs --threshold and --ratio (and optionally --knee, --makeup, --detector)")
        return 2
    freq = float(pick(None, meta, "freq", 1000.0))
    print(f"steps {lo:+.0f}..{hi:+.0f} dBFS every {step:g} dB, {step_ms:g} ms each, measured over the last 40% "
          f"of each step (latency offset {lat} samples). 'out' = amplitude of the {freq:g} Hz component in dBFS "
          f"(the gain the curve applies); 'peak' = sample peak (shows ceilings)")
    if a.expect == "compressor":
        print(f"spec: threshold {a.threshold:+.1f} dB, ratio {a.ratio:g}:1, knee {a.knee:g} dB, makeup "
              f"{a.makeup:+.1f} dB, {a.detector} detector, tolerance +-{a.tol:g} dB")
    expected_curve = []
    for c in range(x.shape[1]):
        print(f"  ch{c}:    in dBFS   out dBFS    gain dB  peak dBFS" + ("   expected     err" if a.expect != "none" else ""))
        outs, pks = [], []
        for i, L in enumerate(levels):
            s0 = i * seg + lat + int(0.6 * seg)
            s1 = (i + 1) * seg + lat - int(0.002 * sr)
            w = x[s0:s1, c]
            out_db = dbfs(tone_amplitude(w, freq, sr)) if len(w) else -300.0
            pk_db = dbfs(np.max(np.abs(w))) if len(w) else -300.0
            outs.append(out_db)
            pks.append(pk_db)
            line = f"        {L:+9.1f}  {out_db:+9.2f}  {out_db - L:+9.2f}  {pk_db:+9.2f}"
            if a.expect != "none":
                if a.expect == "unity":
                    exp = L
                else:
                    xd = L - (3.0103 if a.detector == "rms" else 0.0)
                    exp = L + (soft_knee_curve(xd, a.threshold, a.ratio, a.knee) - xd) + a.makeup
                if c == 0:
                    expected_curve.append(exp)
                err = out_db - exp
                flag = "  <-- out of tolerance" if abs(err) > a.tol else ""
                line += f"  {exp:+9.2f}  {err:+6.2f}{flag}"
                if abs(err) > a.tol:
                    rep.fail(f"ch{c}: at {L:+.1f} dBFS in, output {out_db:+.2f} vs expected {exp:+.2f} dBFS "
                             f"(err {err:+.2f} dB)")
            print(line)
        # ceiling heuristic: the sample peak stops rising while the input keeps rising by >= 9 dB
        j = len(pks) - 1
        while j > 0 and abs(pks[j - 1] - pks[-1]) < 0.25:
            j -= 1
        if levels[-1] - levels[j] >= 9:
            rep.warn(f"ch{c}: output peak is pinned at {pks[-1]:+.2f} dBFS from {levels[j]:+.0f} dBFS input upwards "
                     f"({levels[-1] - levels[j]:.0f} dB of input change) - a hard ceiling (clipper/limiter). Only "
                     f"correct if the spec asks for one at that level; a clean stage passes +18 dBFS untouched.")
    if a.plot:
        plt = pyplot()
        if expected_curve:
            fig, (ax, ax2) = plt.subplots(2, 1, sharex=True, figsize=(8, 6), gridspec_kw={"height_ratios": [2.2, 1]})
        else:
            fig, ax = plt.subplots()
            ax2 = None
        files = [a.file] + list(a.overlay or [])
        curves = []
        for k, path in enumerate(files):
            y = x if k == 0 else read_audio(path, sr, a.channels or 1)[0]
            curve = []
            for i, L in enumerate(levels):
                w = y[i * seg + lat + int(0.6 * seg):(i + 1) * seg + lat - int(0.002 * sr), 0]
                curve.append(dbfs(tone_amplitude(w, freq, sr)) if len(w) else np.nan)
            curves.append(curve)
        names = mark_identical(labels_for(a, len(files), files), curves)
        for k, curve in enumerate(curves):
            ax.plot(levels, curve, marker="o", ms=3, lw=1.2, label=names[k], ls=LINESTYLES[k % len(LINESTYLES)],
                    zorder=3 - k * 0.1)
            if ax2 is not None:
                ax2.plot(levels, np.array(curve) - np.array(expected_curve), marker="o", ms=3, lw=1.2,
                         ls=LINESTYLES[k % len(LINESTYLES)], label=names[k], zorder=3 - k * 0.1)
        if expected_curve:
            ax.plot(levels, expected_curve, "k--", lw=0.9, label="spec")
        ax.plot(levels, levels, color="0.6", ls=":", lw=0.8, label="unity")
        if ax2 is not None:
            ax2.axhspan(-a.tol, a.tol, color="0.85", label=f"+-{a.tol:g} dB tolerance")
            ax2.set(xlabel="input level (dBFS)", ylabel="error vs spec (dB)")
            ax2.legend(loc="lower left", fontsize=7)
        ax.set(xlabel="" if ax2 is not None else "input level (dBFS)", ylabel=f"output level at {freq:g} Hz (dBFS)",
               title="Output level vs input level (steady sine)" + (
                   f": T {a.threshold:+g} dB, {a.ratio:g}:1, knee {a.knee:g} dB" if a.expect == "compressor" else ""))
        subtitle(ax, "How to read: on the dotted line the level passes unchanged; below it the processor is reducing "
                     "gain (compression, saturation); a flat top is a ceiling. Each dot is one input level."
                     + (" Bottom panel: difference from the spec curve; inside the grey band passes." if ax2 is not None
                        else ""))
        ax.legend(loc="upper left")
        save_plot(plt, fig, a.plot)
    return rep.finish()


def xcorr_lag(a: np.ndarray, b: np.ndarray, max_lag: int):
    """Lag L (and fractional estimate) such that b[n] ~ a[n - L]."""
    max_lag = max(0, min(int(max_lag), max(len(a), len(b)) - 1))
    n = 1 << int(math.ceil(math.log2(max(len(a) + len(b), 2 * max_lag + 2))))
    r = np.fft.irfft(np.fft.rfft(b, n) * np.conj(np.fft.rfft(a, n)), n)
    lags = np.concatenate([np.arange(0, max_lag + 1), np.arange(-max_lag, 0)])
    vals = np.concatenate([r[:max_lag + 1], r[n - max_lag:]])
    k = int(np.argmax(np.abs(vals)))
    lag = int(lags[k])
    frac = 0.0
    i = lag % n
    y0, y1, y2 = abs(r[(i - 1) % n]), abs(r[i]), abs(r[(i + 1) % n])
    den = y0 - 2 * y1 + y2
    if abs(den) > TINY:
        frac = 0.5 * (y0 - y2) / den
    return lag, frac, float(np.sign(vals[k]))


def null_core(ref, b, sr, expect_lag, max_lag, thr, rep: Report, blocks=None):
    nch = min(ref.shape[1], b.shape[1])
    if ref.shape[1] != b.shape[1]:
        rep.fail(f"channel count differs ({ref.shape[1]} vs {b.shape[1]}); a missing or extra channel is not a null")
    for c in range(nch):
        ra, rb = ref[:, c], b[:, c]
        lag, frac, sign = xcorr_lag(ra, rb, max_lag)
        if not np.any(np.abs(ra) > 10 ** (-120 / 20)):
            rep.fail(f"ch{c}: reference is silent; a null against silence proves nothing")
            continue
        use = lag if expect_lag is None else int(expect_lag)
        if use >= 0:
            pb = rb
            pa = np.concatenate([np.zeros(use), ra])[:len(rb)]
        else:
            pa = ra
            pb = np.concatenate([np.zeros(-use), rb])[:len(ra)]
        if len(pa) < len(pb):
            pa = np.concatenate([pa, np.zeros(len(pb) - len(pa))])
        m = min(len(pa), len(pb))
        if m == 0:
            rep.fail(f"ch{c}: no overlapping frames at lag {use}; nothing was compared")
            continue
        d = pb[:m] - pa[:m]
        peak = float(np.max(np.abs(d))) if m else 0.0
        rms = float(np.sqrt(np.mean(d ** 2))) if m else 0.0
        ref_rms = float(np.sqrt(np.mean(pa[:m] ** 2))) if m else 0.0
        print(f"  ch{c}: best-fit lag {lag} samples" + (f" (fractional part {frac:+.2f})" if abs(frac) > 0.05 else "")
              + (" [polarity inverted]" if sign < 0 else "")
              + f"; compared at lag {use}: residual peak {dbfs(peak):+.1f} dBFS, rms {dbfs(rms):+.1f} dBFS, "
              f"null depth {dbfs(rms) - dbfs(ref_rms):+.1f} dB re reference")
        if expect_lag is not None and lag != int(expect_lag):
            rep.fail(f"ch{c}: measured latency {lag} samples, expected {int(expect_lag)} (reported latency wrong, "
                     f"or dry/wet misaligned)")
        if abs(frac) > 0.05:
            rep.warn(f"ch{c}: latency looks non-integer ({lag}{frac:+.2f}); a fractional delay (e.g. ADAA1's half "
                     f"sample) can't null at an integer lag")
        if peak > 10 ** (thr / 20):
            first = int(np.argmax(np.abs(d) > 10 ** (thr / 20)))
            where = f"first divergence at frame {first}" + (f" ({first / sr:.4f} s)" if sr else "")
            if blocks:
                edges = np.cumsum([0] + blocks)
                j = int(np.searchsorted(edges, first, side="right") - 1)
                where += (f", inside block #{j} (frames {edges[j]}..{edges[j + 1] - 1 if j + 1 < len(edges) else '?'}, "
                          f"size {blocks[j] if j < len(blocks) else '?'}) - look for per-block state updates")
            rep.fail(f"ch{c}: residual peak {dbfs(peak):+.1f} dBFS exceeds {thr:.1f} dBFS; {where}")


def measure_null(a) -> int:
    ref, sr, _ = load_for_measure(a.ref, a, {})
    b, sr2, _ = load_for_measure(a.file, a, {})
    rep = Report()
    if sr != sr2:
        rep.fail(f"sample rates differ: {sr} vs {sr2}")
        return rep.finish()
    extra = len(b) - len(ref)
    if extra != max(0, int(a.expect_lag or 0)):
        rep.fail(f"lengths differ ({len(ref)} vs {len(b)} frames); a null covers every reference frame, so the "
                 f"output must be exactly --expect-lag frames longer (render the latency tail)")
    if check_finite(ref, rep) and check_finite(b, rep):
        print(f"gate: residual peak <= {a.threshold:.1f} dBFS"
              + (f", latency == {a.expect_lag} samples" if a.expect_lag is not None else ""))
        null_core(ref, b, sr, a.expect_lag, a.max_lag, a.threshold, rep)
    return rep.finish()


def measure_blocksize(a) -> int:
    ref, sr, _ = load_for_measure(a.ref, a, {})
    b, sr2, _ = load_for_measure(a.file, a, {})
    rep = Report()
    if sr != sr2:
        rep.fail(f"sample rates differ: {sr} vs {sr2}")
        return rep.finish()
    blocks = None
    if a.blocks:
        with open(a.blocks, encoding="utf-8") as f:
            blocks = json.load(f)
        if not isinstance(blocks, list) or not all(isinstance(s, int) and not isinstance(s, bool) and s > 0 for s in blocks):
            raise ValueError(f"{a.blocks}: expected a JSON list of positive block sizes (from `gen blocks`)")
    if len(ref) != len(b):
        rep.fail(f"lengths differ ({len(ref)} vs {len(b)} frames); both renders must cover the same frames")
    if check_finite(ref, rep) and check_finite(b, rep):
        print(f"gate: one-block render vs chunked render identical within {a.threshold:.1f} dBFS at lag 0")
        null_core(ref, b, sr, 0, 64, a.threshold, rep, blocks)
    return rep.finish()


def transfer_db(ref: np.ndarray, out: np.ndarray, n: int):
    """Welch estimate of |H| = |Sxy| / Sxx and coherence, Hann segments with 50% overlap."""
    w = np.hanning(n)
    m = min(len(ref), len(out))
    sxx = np.zeros(n // 2 + 1)
    syy = np.zeros(n // 2 + 1)
    sxy = np.zeros(n // 2 + 1, complex)
    count = 0
    for s in range(0, m - n + 1, n // 2):
        X = np.fft.rfft(ref[s:s + n] * w)
        Y = np.fft.rfft(out[s:s + n] * w)
        sxx += np.abs(X) ** 2
        syy += np.abs(Y) ** 2
        sxy += Y * np.conj(X)
        count += 1
    if count == 0:
        raise ValueError(f"need at least {n} frames for the response measurement")
    h = np.abs(sxy) / np.maximum(sxx, TINY)
    coh = np.abs(sxy) ** 2 / np.maximum(sxx * syy, TINY)
    return 20 * np.log10(np.maximum(h, TINY)), coh


def smooth_octave(freqs, db, frac=12):
    """Fractional-octave smoothing (power average) for readable plots."""
    p = 10 ** (db / 10)
    out = np.empty_like(db)
    k = 2 ** (1 / (2 * frac))
    for i, f in enumerate(freqs):
        sel = (freqs >= f / k) & (freqs <= f * k)
        out[i] = 10 * np.log10(np.mean(p[sel])) if sel.any() else db[i]
    return out


def measure_response(a) -> int:
    ref, sr, _ = load_for_measure(a.ref, a, {})
    rep = Report()
    if not check_finite(ref, rep):
        return rep.finish()
    outs = a.files
    at = [float(f) for f in a.at.split(",")] if a.at else [100, 1000, 5000, 10000, 15000, 20000]
    at = [f for f in at if f < sr / 2]
    n = a.nperseg
    freqs = np.fft.rfftfreq(n, 1 / sr)
    print(f"magnitude response vs {a.ref} (channel 0, Welch {n}-pt, after removing each file's latency)"
          + (f", normalised to {a.norm:g} Hz" if a.norm else ""))
    print("  " + "file".ljust(22) + "latency " + "".join(f"{f / 1000:>8.3g}k" for f in at) + "   min coherence")
    curves = []
    names = labels_for(a, len(outs), outs)
    for name, path in zip(names, outs):
        y, sr2, _ = read_audio(path, sr, a.channels or 1)
        if sr2 != sr:
            rep.fail(f"{path}: sample rate {sr2} differs from {sr}")
            continue
        if not check_finite(y, rep):
            continue
        lag, _, _ = xcorr_lag(ref[:, 0], y[:, 0], a.max_lag)
        r0, y0 = (ref[:len(ref) - lag, 0], y[lag:, 0]) if lag >= 0 else (ref[-lag:, 0], y[:len(y) + lag, 0])
        db, coh = transfer_db(r0, y0, n)
        band = (freqs >= 50) & (freqs <= min(20000, 0.45 * sr))
        silent = not np.any(np.abs(y0) > 10 ** (-120 / 20))
        if a.flat is not None and (silent or not np.all(np.isfinite(coh[band])) or coh[band].min() < 0.5):
            rep.fail(f"{name}: no measurable response ({'silent output' if silent else 'coherence below 0.5'}); "
                     f"a flat curve from it would be meaningless")
            continue
        if a.norm:
            db = db - np.interp(a.norm, freqs, db)
        curves.append((name, db))
        vals = "".join(f"{np.interp(f, freqs, db):+9.2f}" for f in at)
        band = (freqs >= 50) & (freqs <= min(20000, 0.45 * sr))
        print(f"  {name[:20].ljust(22)}{lag:>7d} {vals}   {coh[band].min():.3f}")
        if coh[band].min() < 0.9:
            rep.warn(f"{name}: coherence drops to {coh[band].min():.2f} - output is not a linear function of the "
                     f"input there (distortion, noise or time variation); lower the stimulus level or drive")
    if a.flat is not None and curves:
        lo, hi = (float(v) for v in a.flat_range.split(","))
        name, db = curves[-1]
        band = (freqs >= lo) & (freqs <= min(hi, sr / 2))
        dev = float(np.max(np.abs(db[band] - (0 if a.norm else np.median(db[band])))))
        print(f"gate (last file, '{name}'): flat within +-{a.flat:g} dB from {lo:g} to {hi:g} Hz -> "
              f"max deviation {dev:.2f} dB")
        if dev > a.flat:
            rep.fail(f"{name}: response deviates {dev:.2f} dB (> {a.flat:g}) between {lo:g} and {hi:g} Hz")
    if a.plot and curves:
        plt = pyplot()
        fig, ax = plt.subplots()
        top = min(20000.0, sr / 2)  # the audible band; the plunge at Nyquist would swamp the scale
        band = (freqs >= 20) & (freqs <= top)
        smoothed = [smooth_octave(freqs[band], db[band]) for _, db in curves]
        shown = mark_identical([n for n, _ in curves], smoothed)
        for k, (name, db) in enumerate(curves):
            ax.semilogx(freqs[band], smoothed[k], lw=1.4, label=shown[k],
                        ls=LINESTYLES[k % len(LINESTYLES)], zorder=3 - k * 0.1)
        hz_axis(ax)
        ax.set(xlabel="frequency (Hz)", ylabel="magnitude (dB)" + (f", re {a.norm:g} Hz" if a.norm else ""),
               xlim=(20, top), title="Frequency response (1/12-octave smoothed)")
        subtitle(ax, "How to read: 0 dB is unchanged; below 0 the processor loses that frequency (dull top end, "
                     "comb notches), above 0 it boosts it. Flat is transparent.")
        lo_y = min(float(np.min(smooth_octave(freqs[band], db[band]))) for _, db in curves)
        hi_y = max(float(np.max(smooth_octave(freqs[band], db[band]))) for _, db in curves)
        ax.set_ylim(min(-3, lo_y - 1), max(3, hi_y + 1))
        ax.legend(loc="lower left")
        save_plot(plt, fig, a.plot)
    return rep.finish()


def hp_fft(x: np.ndarray, sr: int, fc: float) -> np.ndarray:
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / sr)
    w = np.clip((f - (fc - 200)) / 200, 0, 1)
    return np.fft.irfft(X * (0.5 - 0.5 * np.cos(np.pi * w)), len(x))


def measure_clicks(a) -> int:
    meta = load_meta(a.meta)
    x, sr, _ = load_for_measure(a.file, a, meta)
    rep = Report()
    if not check_finite(x, rep):
        return rep.finish()
    win = max(8, int(a.window_ms * sr / 1000))
    edge = int(0.02 * sr)
    print(f"high-pass {a.hp:.0f} Hz, {a.window_ms:g} ms windows; flag windows > median + {a.margin:g} dB, above "
          f"{a.floor:.0f} dBFS and above (signal peak {a.relative:+.0f} dB)")
    for c in range(x.shape[1]):
        h = np.abs(hp_fft(x[:, c], sr, a.hp))[edge:len(x) - edge]
        nwin = len(h) // win
        if nwin < 10:
            rep.fail("signal too short for click detection")
            break
        peaks = h[: nwin * win].reshape(nwin, win).max(1)
        base = float(np.median(peaks))
        sig = float(np.max(np.abs(x[edge:len(x) - edge, c])))
        lim = max(base * 10 ** (a.margin / 20), 10 ** (a.floor / 20), sig * 10 ** (a.relative / 20))
        hits = np.nonzero(peaks > lim)[0]
        d2 = np.abs(np.diff(x[:, c], 2))
        print(f"  ch{c}: HF baseline {dbfs(base):+.1f} dBFS, limit {dbfs(lim):+.1f} dBFS, worst window "
              f"{dbfs(peaks.max()):+.1f} dBFS, max |second difference| {d2.max():.3g}")
        if len(hits):
            times = [(edge + i * win) / sr for i in hits]
            groups = [times[0]]
            for t in times[1:]:
                if t - groups[-1] > 0.05:
                    groups.append(t)
            listed = ", ".join(f"{t:.3f}s" for t in groups[:12]) + (" ..." if len(groups) > 12 else "")
            rep.fail(f"ch{c}: {len(groups)} click event(s) at {listed} (worst {dbfs(peaks[hits].max()):+.1f} dBFS) - "
                     f"check parameter smoothing, dropped/duplicated samples, buffer wrap, bypass crossfade")
    return rep.finish()


def measure_chaos(a) -> int:
    meta = load_meta(a.meta)
    x, sr, x32 = load_for_measure(a.file, a, meta)
    rep = Report()
    impulse_at = float(pick(a.impulse_at, meta, "impulse_at", 0.1))
    finite = check_finite(x, rep)
    if x32 is not None:
        ax = np.abs(x32)
        sub = int(np.count_nonzero((ax > 0) & (ax < FLT_MIN_NORMAL)))
        if sub:
            rep.warn(f"{sub} subnormal float32 samples in the output - denormals reach the output, so feedback states "
                     f"are probably not flushed (CPU spikes on silence)")
    if not finite:
        return rep.finish()
    peak = float(np.max(np.abs(x)))
    print(f"peak {dbfs(peak):+.1f} dBFS (limit {dbfs(a.max_peak):+.1f} dBFS)")
    if peak > a.max_peak:
        rep.fail(f"peak {dbfs(peak):+.1f} dBFS exceeds {dbfs(a.max_peak):+.1f} dBFS - unbounded response")
    start = int((impulse_at + 0.5) * sr)
    hop = int(0.5 * sr)
    for c in range(x.shape[1]):
        segs = [float(np.sqrt(np.mean(x[s:s + hop, c] ** 2))) for s in range(start, len(x) - hop + 1, hop)]
        if len(segs) >= 2:
            for i in range(1, len(segs)):
                if dbfs(segs[i]) > dbfs(segs[i - 1]) + 6 and dbfs(segs[i]) > -120:
                    rep.fail(f"ch{c}: response grows after the impulse ({dbfs(segs[i - 1]):+.1f} -> "
                             f"{dbfs(segs[i]):+.1f} dBFS around {(start + i * hop) / sr:.1f} s) - unstable feedback")
                    break
        tail = x[len(x) - int(a.tail_seconds * sr):, c]
        t_rms, t_mean = float(np.sqrt(np.mean(tail ** 2))), float(np.mean(tail))
        print(f"  ch{c}: last {a.tail_seconds:g} s rms {dbfs(t_rms):+.1f} dBFS, mean {t_mean:+.2e}")
        if dbfs(t_rms) > a.tail_threshold:
            rep.fail(f"ch{c}: tail rms {dbfs(t_rms):+.1f} dBFS above {a.tail_threshold:.0f} dBFS - not decaying "
                     f"(if this is an intentionally long reverb, lengthen the stimulus with gen chaos --seconds)")
        elif abs(t_mean) > 1e-5:
            rep.warn(f"ch{c}: DC offset {t_mean:+.2e} remains in the tail - missing DC blocker?")
    return rep.finish()


# ----------------------------------------------------------------------------------------------- CLI

def build_parser():
    p = argparse.ArgumentParser(prog="dsp_harness.py", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    g = sub.add_parser("gen", help="generate a stimulus")
    gs = g.add_subparsers(dest="kind", required=True)

    def common(sp):
        sp.add_argument("out", help="output path (.wav float32, .f32 raw interleaved, or .npy)")
        sp.add_argument("--sr", type=int, default=48000)
        sp.add_argument("--channels", type=int, default=1)
        return sp

    s = common(gs.add_parser("alias", help="single tone above fs/4"))
    s.add_argument("--f0", type=float, help="default 0.278*fs (13347 Hz at 48 kHz)")
    s.add_argument("--level", type=float, default=-1.0, help="dBFS (default -1)")
    s.add_argument("--seconds", type=float, default=2.0)
    s.add_argument("--harmonics-ok", action="store_true", help="silence the f0 <= fs/4 note")
    s = common(gs.add_parser("imd", help="two tones near Nyquist"))
    s.add_argument("--f1", type=float)
    s.add_argument("--f2", type=float)
    s.add_argument("--level", type=float, default=-6.0, help="dBFS per tone (default -6)")
    s.add_argument("--seconds", type=float, default=2.0)
    s = common(gs.add_parser("steps", help="sine level steps for the transfer curve"))
    s.add_argument("--freq", type=float, default=1000.0)
    s.add_argument("--lo", type=float, default=-60.0)
    s.add_argument("--hi", type=float, default=18.0)
    s.add_argument("--step", type=float, default=3.0)
    s.add_argument("--step-ms", type=float, default=400.0, help="make this several times the release time")
    s = common(gs.add_parser("broadband", help="pink noise + sweep + transients"))
    s.add_argument("--seconds", type=float, default=5.0)
    s.add_argument("--seed", type=int, default=1)
    s = common(gs.add_parser("sine", help="clean sine for parameter-sweep click tests"))
    s.add_argument("--freq", type=float, default=440.0)
    s.add_argument("--level", type=float, default=-6.0)
    s.add_argument("--seconds", type=float, default=10.0)
    s = common(gs.add_parser("noise", help="white noise for measure response"))
    s.add_argument("--level", type=float, default=-24.0, help="RMS dBFS (default -24: keeps nonlinear stages "
                                                               "near-linear)")
    s.add_argument("--seconds", type=float, default=5.0)
    s.add_argument("--seed", type=int, default=1)
    s = common(gs.add_parser("chaos", help="impulse then silence"))
    s.add_argument("--seconds", type=float, default=10.0)
    s.add_argument("--impulse-at", type=float, default=0.1)
    s.add_argument("--level", type=float, default=0.0)
    s = gs.add_parser("blocks", help="random prime block-size schedule (JSON list)")
    s.add_argument("--frames", type=int, required=True, help="total frames to cover (e.g. stimulus length)")
    s.add_argument("--max-block", type=int, default=512, help="host's maximum block size (included in the mix)")
    s.add_argument("--seed", type=int, default=1)
    s.add_argument("-o", "--out", help="write JSON here instead of stdout")

    m = sub.add_parser("measure", help="measure a processed file")
    ms = m.add_subparsers(dest="kind", required=True)

    def mcommon(sp, two=False):
        if two:
            sp.add_argument("ref", help="reference file")
        sp.add_argument("file", help="processor output (.wav / .f32 / .npy)")
        sp.add_argument("--sr", type=int, help="sample rate for raw/.npy input")
        sp.add_argument("--channels", type=int, help="channel count for raw input")
        return sp

    s = mcommon(ms.add_parser("alias", help="single-tone aliasing"))
    s.add_argument("--meta", help="stimulus .json from gen")
    s.add_argument("--f0", type=float)
    s.add_argument("--threshold", type=float, default=-70.0)
    s.add_argument("--floor", type=float, default=-140.0, help="ignore spurs below this (dBFS)")
    s.add_argument("--skip", type=float, default=0.25, help="seconds to skip (settling)")
    s.add_argument("--harmonics-ok", action="store_true",
                   help="treat in-band harmonics of f0 as legitimate (oscillators, f0 < fs/4)")
    s.add_argument("--plot", help="write a figure (.png/.svg/.pdf; needs matplotlib)")
    s.add_argument("--overlay", action="append", help="another render to draw on the same figure (repeatable)")
    s.add_argument("--labels", help="comma-separated legend labels: FILE first, then each --overlay")
    s.add_argument("--max-freq", type=float, help="only gate spurs below this frequency (e.g. 15000 for the band "
                                                   "where aliases are most audible); report it alongside a full-band run")
    s = mcommon(ms.add_parser("imd", help="two-tone IMD vs aliasing"))
    s.add_argument("--meta")
    s.add_argument("--f1", type=float)
    s.add_argument("--f2", type=float)
    s.add_argument("--max-order", type=int, default=41, help="highest in-band product order treated as legitimate")
    s.add_argument("--alias-order", type=int, default=15, help="highest folded product order searched")
    s.add_argument("--threshold", type=float, default=-70.0)
    s.add_argument("--floor", type=float, default=-140.0)
    s.add_argument("--skip", type=float, default=0.25)
    s = mcommon(ms.add_parser("steps", help="static transfer curve and headroom"))
    s.add_argument("--meta")
    s.add_argument("--expect", choices=["none", "unity", "compressor"], default="none")
    s.add_argument("--threshold", type=float, help="compressor threshold dB")
    s.add_argument("--ratio", type=float, default=4.0)
    s.add_argument("--knee", type=float, default=0.0, help="knee width dB")
    s.add_argument("--makeup", type=float, default=0.0)
    s.add_argument("--detector", choices=["peak", "rms"], default="peak")
    s.add_argument("--tol", type=float, default=0.2)
    s.add_argument("--latency", type=float, default=0, help="processor latency in samples")
    s.add_argument("--lo", type=float)
    s.add_argument("--hi", type=float)
    s.add_argument("--step", type=float)
    s.add_argument("--step-ms", type=float)
    s.add_argument("--levels-from-args", action="store_true")
    s.add_argument("--plot", help="write a figure (.png/.svg/.pdf; needs matplotlib)")
    s.add_argument("--overlay", action="append", help="another render to draw on the same figure (repeatable)")
    s.add_argument("--labels", help="comma-separated legend labels: FILE first, then each --overlay")
    s = ms.add_parser("response", help="magnitude response of OUT files vs the stimulus REF (before/after)")
    s.add_argument("ref", help="the stimulus (e.g. from gen noise)")
    s.add_argument("files", nargs="+", help="one or more renders of REF (e.g. original, fixed)")
    s.add_argument("--sr", type=int)
    s.add_argument("--channels", type=int)
    s.add_argument("--labels", help="comma-separated legend labels for the files")
    s.add_argument("--at", help="comma-separated frequencies to tabulate (Hz)")
    s.add_argument("--norm", type=float, default=1000.0, help="normalise to this frequency (0 = absolute)")
    s.add_argument("--flat", type=float, help="gate: last file flat within +-this many dB")
    s.add_argument("--flat-range", default="20,20000", help="lo,hi Hz for --flat")
    s.add_argument("--nperseg", type=int, default=8192)
    s.add_argument("--max-lag", type=int, default=16384)
    s.add_argument("--plot", help="write a figure (.png/.svg/.pdf; needs matplotlib)")
    s = mcommon(ms.add_parser("null", help="latency-aligned null: REF vs FILE"), two=True)
    s.add_argument("--expect-lag", type=int, help="required latency in samples (FILE delayed vs REF)")
    s.add_argument("--max-lag", type=int, default=16384)
    s.add_argument("--threshold", type=float, default=-120.0)
    s = mcommon(ms.add_parser("blocksize", help="one-block REF vs chunked FILE"), two=True)
    s.add_argument("--blocks", help="JSON block schedule from `gen blocks` (locates the failing block)")
    s.add_argument("--threshold", type=float, default=-120.0)
    s = mcommon(ms.add_parser("clicks", help="impulsive HF spikes in a processed sine"))
    s.add_argument("--meta")
    s.add_argument("--hp", type=float, default=2000.0)
    s.add_argument("--window-ms", type=float, default=5.0)
    s.add_argument("--margin", type=float, default=20.0, help="dB above the median HF window peak")
    s.add_argument("--floor", type=float, default=-90.0, help="ignore HF peaks below this (dBFS)")
    s.add_argument("--relative", type=float, default=-60.0,
                   help="ignore HF peaks more than this many dB below the signal peak (smoothing ramps sit ~-70)")
    s = mcommon(ms.add_parser("chaos", help="NaN/Inf, boundedness, decay after an impulse"))
    s.add_argument("--meta")
    s.add_argument("--impulse-at", type=float)
    s.add_argument("--max-peak", type=float, default=4.0, help="linear (default 4.0 = +12 dBFS)")
    s.add_argument("--tail-seconds", type=float, default=1.0)
    s.add_argument("--tail-threshold", type=float, default=-100.0)
    return p


MEASURES = dict(alias=measure_alias, imd=measure_imd, steps=measure_steps, null=measure_null, response=measure_response,
                blocksize=measure_blocksize, clicks=measure_clicks, chaos=measure_chaos)


def main(argv=None) -> int:
    a = build_parser().parse_args(argv)
    try:
        for k, v in vars(a).items():
            if isinstance(v, float) and not math.isfinite(v):
                raise ValueError(f"--{k.replace('_', '-')} must be a finite number, got {v}")
        if a.cmd == "gen":
            return cmd_gen_blocks(a) if a.kind == "blocks" else cmd_gen(a)
        return MEASURES[a.kind](a)
    except (ValueError, OSError, json.JSONDecodeError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
