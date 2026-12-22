#!/usr/bin/env python3
# Adapted from open-3d-skills (MIT), github.com/Moh4696/open-3d-skills at abb53d2, skills/frame-capture/scripts/record.py and compare.py. Modified by pawstack: one CLI (record, verify, compare) with exit codes; new Date() follows the virtual clock; a capture manifest beside every clip; videos resume from their own position; static captures, page errors, unseekable videos and stalled seeks fail, and a failed clip never replaces the last good one; verify checks MP4 brand, codec, exact frame rate and frame count; compare refuses identical or mixed-rate pairs and draws labels with ffmpeg instead of Pillow. Licence notice: NOTICE.md in this skill's folder.
"""web_capture.py - real-fps MP4 of a web or three.js build on a virtual clock, verified and compared.

  record URL OUT.mp4 [--seconds 6] [--fps 60] [--size 1280x720] [--dpr 1] [--scroll KEYS]
                     [--pointer none|drift|X,Y] [--ready JS] [--settle 0.5] [--browser chromium|webkit]
                     [--browser-path PATH] [--crf 16] [--preset slow] [--allow-static] [--allow-page-errors]
  verify CLIP --fps RATE [--frames N] [--json]
  compare BEFORE.mp4 AFTER.mp4 OUT.mp4 [--labels Before After] [--layout stack|side] [--width 960] [--font TTF]

record replaces the page's clocks before its scripts run: performance.now, Date, requestAnimationFrame,
CSS animations and <video> all read a virtual time that advances exactly 1/fps per frame, so the MP4
plays smoothly however slowly the build renders. It writes OUT.json beside the clip (the capture
manifest) and verifies the encoded file. --scroll takes "seconds:position" keys; a position is pixels
(1200), a share of the scroll range (40%) or viewport heights (2.5vh); "~" after a time makes that
segment linear. A page may define window.__recordFrame(t) to choreograph itself.

Exit codes: 0 pass; 1 a check failed (wrong container, codec, rate or frame count, GIF, static
capture, page errors, unseekable video, identical or mixed-rate comparison); 2 usage error or a
missing tool. Needs Python 3.10+ and ffmpeg/ffprobe on PATH; record also needs
pip install playwright and a browser (python -m playwright install chromium, or --browser-path).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from fractions import Fraction
from pathlib import Path

MAX_FPS = 240

CLOCK = r"""
(() => {
  if (window.top !== window || window.__captureClock) return;
  window.__captureClock = true;
  window.__recording = true;
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  const dateOffset = Date.now() - vt;

  const RealDate = Date;
  const VDate = new Proxy(RealDate, {
    construct(target, args, newTarget) {
      return Reflect.construct(target, args.length ? args : [dateOffset + vt], newTarget === VDate ? target : newTarget);
    },
    apply() { return new RealDate(dateOffset + vt).toString(); },
  });
  RealDate.now = () => Math.trunc(dateOffset + vt);
  window.Date = VDate;
  performance.now = () => vt;

  const queue = new Map();
  let nextId = 1;
  const nativeFrame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => { const id = nextId++; queue.set(id, cb); return id; };
  window.cancelAnimationFrame = id => { queue.delete(id); };

  let rec0 = null;
  const vids = new Set();
  const owned = new WeakSet();
  const AP = Animation.prototype;
  const animTime = Object.getOwnPropertyDescriptor(AP, 'currentTime');
  const animRate = Object.getOwnPropertyDescriptor(AP, 'playbackRate');
  const nativeAnim = { play: AP.play, finish: AP.finish, reverse: AP.reverse, updatePlaybackRate: AP.updatePlaybackRate };
  const animLocal = a => a.__local + (vt - a.__anchorVt) * a.__rate;
  const rebase = (a, local) => { a.__local = local; a.__anchorVt = vt; };
  const release = a => { if (owned.delete(a)) animRate.set.call(a, a.__rate); };
  Object.defineProperty(AP, 'currentTime', {
    configurable: true,
    get() { return animTime.get.call(this); },
    set(t) { animTime.set.call(this, t); if (owned.has(this)) rebase(this, animTime.get.call(this) ?? 0); },
  });
  Object.defineProperty(AP, 'playbackRate', {
    configurable: true,
    get() { return owned.has(this) ? this.__rate : animRate.get.call(this); },
    set(r) {
      if (!owned.has(this)) return animRate.set.call(this, r);
      if (!this.__held) rebase(this, animLocal(this));
      this.__rate = r;
    },
  });
  const animTimeline = Object.getOwnPropertyDescriptor(AP, 'timeline');
  if (animTimeline && animTimeline.set) {
    Object.defineProperty(AP, 'timeline', {
      configurable: true,
      get() { return animTimeline.get.call(this); },
      set(tl) {
        const old = animTimeline.get.call(this);
        const timed = old instanceof DocumentTimeline && tl instanceof DocumentTimeline;
        if (old !== tl && !timed) release(this);
        animTimeline.set.call(this, tl);
        if (owned.has(this) && !this.__held) animTime.set.call(this, animLocal(this));
      },
    });
  }
  AP.updatePlaybackRate = function (r) { if (owned.has(this)) this.playbackRate = r; else nativeAnim.updatePlaybackRate.call(this, r); };
  for (const name of ['play', 'finish', 'reverse']) {
    AP[name] = function () {
      if (name === 'play' && owned.has(this) && this.playState === 'running') {
        const end = this.effect ? this.effect.getComputedTiming().endTime : 0;
        const local = animTime.get.call(this) ?? 0;
        const restart = this.__rate > 0 && (local < 0 || (end !== Infinity && local >= end)) ? 0
          : this.__rate < 0 && (local <= 0 || local > end) ? end : null;
        if (restart !== null && restart !== Infinity) { animTime.set.call(this, restart); rebase(this, restart); }
        return undefined;
      }
      release(this);
      return nativeAnim[name].call(this);
    };
  }
  const own = a => {
    if (owned.has(a) || !(a.timeline instanceof DocumentTimeline)) return owned.has(a);
    if (a.playState === 'finished' || a.playState === 'idle') return false;
    a.__rate = animRate.get.call(a);
    a.__held = false;
    rebase(a, animTime.get.call(a) ?? 0);
    animRate.set.call(a, 0);
    owned.add(a);
    return true;
  };
  const watchAnimations = () => {
    if (document.getAnimations) for (const a of document.getAnimations()) if (!owned.has(a) && own(a)) a.__fresh = true;
    nativeFrame(watchAnimations);
  };
  nativeFrame(watchAnimations);
  const stepAnimations = () => {
    for (const a of document.getAnimations()) {
      if (!(a.timeline instanceof DocumentTimeline)) { release(a); continue; }
      if (!own(a)) continue;
      if (a.__fresh) { a.__fresh = false; if (!a.__held) rebase(a, a.__local); }
      if (a.playState === 'paused') { a.__held = true; continue; }
      if (a.playState === 'idle') continue;
      if (a.__held) { a.__held = false; rebase(a, animTime.get.call(a) ?? 0); }
      const local = animLocal(a);
      const end = a.effect ? a.effect.getComputedTiming().endTime : 0;
      if ((a.__rate > 0 && end !== Infinity && local >= end) || (a.__rate < 0 && local <= 0)) {
        release(a);
        nativeAnim.finish.call(a);
      } else {
        animTime.set.call(a, local);
      }
    }
  };
  const touched = new Set();
  const proto = HTMLMediaElement.prototype;
  const nativePause = proto.pause;
  const timeProp = Object.getOwnPropertyDescriptor(proto, 'currentTime');
  const rateProp = Object.getOwnPropertyDescriptor(proto, 'playbackRate');
  const FRAME_BIAS = 0.0005;
  let internal = false;
  let frameS = 1 / 60;
  const position = v => {
    const t = v.__pos0 + (vt - v.__anchorVt) / 1000 * v.__rate;
    if (!v.loop || !v.duration) return Math.min(t, (v.duration || Infinity) - 0.001);
    let r = t % v.duration;
    const snapped = v.duration - r <= 1e-9 + Math.abs(t) * 1e-12;
    if (snapped) r = 0;
    if (t >= v.duration || (snapped && t > 0)) { v.__pos0 = r; v.__anchorVt = vt; }
    return r;
  };
  const nativeVideoFrame = window.HTMLVideoElement && HTMLVideoElement.prototype.requestVideoFrameCallback;
  const pendingShow = new Set();
  const sought = v => {
    if (!nativeVideoFrame || !(v instanceof HTMLVideoElement)) return;
    pendingShow.add(v);
    v.__seekSeq = (v.__seekSeq || 0) + 1;
    if (v.__watching) return;
    v.__watching = true;
    const gen = v.__watchGen || 0;
    const shown = (now, meta) => {
      if ((v.__watchGen || 0) !== gen) return;
      v.__shownMedia = meta.mediaTime;
      if (meta.mediaTime <= native(v) + 1e-3) v.__shownSeq = v.__seekSeq;
      nativeVideoFrame.call(v, shown);
    };
    nativeVideoFrame.call(v, shown);
  };
  const anchor = (v, pos) => { v.__anchorVt = vt; v.__pos0 = pos; v.__rate = rateProp.get.call(v); };
  const endedProp = Object.getOwnPropertyDescriptor(proto, 'ended');
  Object.defineProperty(proto, 'ended', { configurable: true, get() { return !!this.__ended || (!vids.has(this) && endedProp.get.call(this)); } });
  const reachedEnd = v => {
    if (!v.__playing || v.loop || !(v.duration > 0) || v.duration === Infinity || !(v.__rate > 0)) return false;
    const t = v.__pos0 + (vt - v.__anchorVt) / 1000 * v.__rate;
    return v.duration - t <= 1e-9 + Math.abs(t) * 1e-12;
  };
  const endPlayback = v => {
    const last = Math.max(0, v.duration - 0.001);
    v.__playing = false;
    v.__ended = true;
    const before = timeProp.get.call(v);
    internal = true;
    try { v.currentTime = last; } finally { internal = false; }
    if (timeProp.get.call(v) !== before) sought(v);
    v.__target = last;
    touched.add(v);
    for (const e of ['timeupdate', 'pause', 'ended']) v.dispatchEvent(new Event(e));
  };
  Object.defineProperty(proto, 'currentTime', {
    configurable: true,
    get() { return internal ? timeProp.get.call(this) : this.__playing ? position(this) : this.__ended ? this.duration : timeProp.get.call(this); },
    set(t) {
      if (!internal) this.__ended = false;
      const before = timeProp.get.call(this);
      timeProp.set.call(this, t);
      if (internal) return;
      if (timeProp.get.call(this) !== before) sought(this);
      if (this.__playing) anchor(this, timeProp.get.call(this));
      else this.__target = t;
      touched.add(this);
    },
  });
  Object.defineProperty(proto, 'playbackRate', {
    configurable: true,
    get() { return rateProp.get.call(this); },
    set(r) {
      const pos = this.__playing ? position(this) : null;
      rateProp.set.call(this, r);
      if (pos !== null) anchor(this, pos);
    },
  });
  const nativeLoad = proto.load;
  const nativeSetAttribute = Element.prototype.setAttribute;
  const begin = v => {
    const start = v.__start = {};
    v.__failed = false;
    start.promise = new Promise((resolve, reject) => {
      const hint = v.getAttribute('preload');
      const lazy = v.readyState < 3 && hint !== null && hint.toLowerCase() === 'none';
      const off = () => {
        v.removeEventListener('canplay', ready);
        v.removeEventListener('error', fail);
        start.abort = null;
        if (v.__start === start) v.__start = null;
        if (lazy && v.getAttribute('preload') === 'auto') v.setAttribute('preload', hint);
      };
      const fail = () => {
        off();
        v.__playing = false;
        v.__failed = true;
        reject(new DOMException('Failed to load because no supported source was found.', 'NotSupportedError'));
      };
      const ready = () => {
        v.removeEventListener('canplay', ready);
        setTimeout(() => {
          if (v.__start !== start) return;
          if (v.readyState < 3) { v.addEventListener('canplay', ready); return; }
          off();
          v.dispatchEvent(new Event('playing'));
          resolve();
        }, 0);
      };
      start.abort = why => { off(); reject(new DOMException(why, 'AbortError')); };
      if (v.error) fail();
      else if (v.readyState >= 3) ready();
      else {
        v.addEventListener('canplay', ready);
        v.addEventListener('error', fail);
        if (lazy) v.setAttribute('preload', 'auto');
      }
    });
    return start.promise;
  };
  const halt = (v, why) => {
    const start = v.__start;
    v.__start = null;
    if (start && start.abort) start.abort(why);
  };
  const reset = v => {
    v.__ended = false;
    v.__failed = false;
    v.__dead = false;
    v.__target = undefined;
    touched.delete(v);
    pendingShow.delete(v);
    v.__unconfirmed = false;
    v.__prerollMiss = false;
    v.__shownMedia = undefined;
    v.__shownSeq = undefined;
    v.__watchGen = (v.__watchGen || 0) + 1;
    v.__watching = false;
    if (v.__cancel) v.__cancel();
    v.__adoptable = true;
    if (v.networkState === HTMLMediaElement.NETWORK_EMPTY) return;
    halt(v, 'The play() request was interrupted by a new load request.');
    v.__playing = false;
  };
  proto.load = function () { reset(this); return nativeLoad.call(this); };
  for (const name of ['src', 'srcObject']) {
    const prop = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, {
      configurable: true,
      get() { return prop.get.call(this); },
      set(x) { reset(this); prop.set.call(this, x); },
    });
  }
  Element.prototype.setAttribute = function (name, value) {
    if (this instanceof HTMLMediaElement && String(name).toLowerCase() === 'src') reset(this);
    return nativeSetAttribute.call(this, name, value);
  };
  proto.play = function () {
    vids.add(this);
    this.__adoptable = false;
    if (this.__playing) return this.__start ? this.__start.promise : Promise.resolve();
    if (this.__ended) this.currentTime = 0;
    anchor(this, this.currentTime);
    this.__playing = true;
    nativePause.call(this);
    return begin(this);
  };
  proto.pause = function () {
    vids.add(this);
    this.__adoptable = false;
    halt(this, 'The play() request was interrupted by a call to pause().');
    if (this.__playing) {
      const pos = position(this);
      this.__playing = false;
      this.currentTime = pos;
    }
    nativePause.call(this);
  };
  Object.defineProperty(proto, 'paused', { get() { return !this.__playing; }, configurable: true });
  const canAdopt = v => v.autoplay && !v.__dead && (!vids.has(v) || v.__adoptable);
  const adoptable = () => [...document.querySelectorAll('video, audio')].some(canAdopt);
  const adopt = () => document.querySelectorAll('video, audio').forEach(v => {
    if (!canAdopt(v)) return;
    vids.add(v);
    v.__adoptable = false;
    anchor(v, v.currentTime);
    v.__playing = true;
    nativePause.call(v);
    if (v.readyState < 3) begin(v).catch(() => {});
  });
  const native = v => { internal = true; try { return v.currentTime; } finally { internal = false; } };
  const tolerance = () => Math.min(0.01, frameS / 4);
  const stall = (v, t, why) => {
    v.__dead = true;
    return { src: v.currentSrc || v.getAttribute('src') || '', target: Math.round(t * 1000) / 1000, at: Math.round(native(v) * 1000) / 1000, why };
  };
  const goal = v => v.__playing
    ? Math.min(position(v) + FRAME_BIAS, v.duration - 0.001)
    : (v.duration ? Math.min(Math.max(v.__target, 0), v.duration) : v.__target);
  const settle = (v, deadline, chained) => new Promise(resolve => {
    const events = ['seeked', 'loadeddata', 'canplay', 'error'];
    const wait = Math.max(0, Math.min(5000, deadline - realNow()));
    let timer = 0;
    const finish = why => {
      clearTimeout(timer);
      for (const e of events) v.removeEventListener(e, check);
      if (v.__cancel === cancel) v.__cancel = null;
      resolve(why ? stall(v, goal(v), why) : null);
    };
    const cancel = v.__cancel = () => finish(null);
    const check = () => {
      if (v.error) return finish('media error ' + v.error.code);
      if (v.seeking || v.readyState < 2) return;
      if (realNow() > deadline) return finish(chained ? 'chain' : 'timeout');
      finish(Math.abs(native(v) - goal(v)) > tolerance() ? 'landed' : null);
    };
    for (const e of events) v.addEventListener(e, check);
    timer = setTimeout(() => finish(chained ? 'chain' : v.__playing || v.seeking ? 'timeout' : 'no frame data'), wait);
    if (v.__playing) { internal = true; v.currentTime = goal(v); internal = false; sought(v); } else check();
  });
  const follow = (v, deadline, chained) => {
    if (v.__dead) return null;
    if (v.__playing && (!v.duration || v.readyState < 1)) return null;
    if (v.__playing && !v.seeking && Math.abs(native(v) - goal(v)) <= 0.0002) return null;
    return settle(v, deadline, chained);
  };
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const dispatchFrame = ids => new Promise(resolve => {
    if (!ids.length) return resolve(null);
    const done = new Set();
    let expired = false;
    const run = id => {
      if (expired || done.has(id)) return;
      done.add(id);
      const cb = queue.get(id);
      if (cb) {
        queue.delete(id);
        try { cb(vt); } catch (e) { console.error(e); }
      }
      if (done.size === ids.length) { clearTimeout(timer); resolve(null); }
    };
    const timer = setTimeout(() => {
      expired = true;
      resolve({ src: 'frame', target: ids.length - done.size, at: done.size, why: 'no native frame ran the requestAnimationFrame callbacks' });
    }, 1000);
    for (const id of ids) nativeFrame(() => run(id));
  });
  const sync = async (cap = Infinity) => {
    for (const v of vids) if (v.__playing) touched.add(v);
    const out = [];
    const deadline = Math.min(realNow() + 5000, cap);
    let chained = false;
    const collect = () => { const p = [...touched].map(v => follow(v, deadline, chained)).filter(Boolean); touched.clear(); return p; };
    for (;;) {
      let pending = collect();
      if (!pending.length) {
        await tick();
        pending = collect();
        if (!pending.length) return out;
      }
      out.push(...(await Promise.all(pending)).filter(Boolean));
      chained = true;
      await tick();
      if (realNow() > deadline) {
        for (const v of touched) if (!v.__dead) out.push(stall(v, goal(v), 'chain'));
        touched.clear();
        return out;
      }
    }
  };
  const onScreen = v => {
    const r = v.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
      && getComputedStyle(v).visibility !== 'hidden';
  };
  const currentFrame = v => {
    if (typeof VideoFrame !== 'function') return null;
    try {
      const f = new VideoFrame(v);
      try { return { at: f.timestamp / 1e6, until: f.duration ? (f.timestamp + f.duration) / 1e6 : null }; } finally { f.close(); }
    } catch (e) { return null; }
  };
  const isShown = v => {
    const frame = currentFrame(v);
    if (frame === null) return v.__shownSeq === v.__seekSeq;
    const t = native(v);
    if (frame.at > t + 1e-4 || (frame.until !== null && t >= frame.until - 1e-6)) return false;
    return Math.abs(v.__shownMedia - frame.at) < 1e-4;
  };
  const presented = async () => {
    const deadline = realNow() + 1000;
    const unshown = () => [...pendingShow].filter(v => {
      if (v.__dead || !v.isConnected) { pendingShow.delete(v); return false; }
      if (v.readyState < 2 || v.seeking || !onScreen(v)) return false;
      if (isShown(v)) { pendingShow.delete(v); return false; }
      return true;
    });
    while (unshown().some(v => !v.__unconfirmed && !v.__prerollMiss) && realNow() < deadline) {
      await new Promise(resolve => { nativeFrame(resolve); setTimeout(resolve, 50); });
    }
    if (rec0 === null) {
      for (const v of unshown()) v.__prerollMiss = true;
      return [];
    }
    return unshown().map(v => {
      pendingShow.delete(v);
      v.__unconfirmed = true;
      return { src: v.currentSrc || v.getAttribute('src') || '', at: Math.round(native(v) * 1000) / 1000 };
    });
  };
  const loading = async deadline => {
    const slow = () => [...vids].filter(v => v.__playing && !v.__dead && !v.error && v.readyState < 2
      && v.networkState !== HTMLMediaElement.NETWORK_NO_SOURCE);
    if (!slow().length) return false;
    while (slow().length && realNow() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    return !slow().length;
  };
  const broken = () => {
    const out = [];
    for (const v of vids) {
      if (!(v.__playing || v.__failed) || v.__dead || !(v.error || v.readyState < 2)) continue;
      out.push(stall(v, v.__playing ? position(v) : native(v), v.error ? 'media error ' + v.error.code : 'no frame data'));
    }
    return out;
  };

  window.__arm = () => {
    rec0 = vt;
    document.querySelectorAll('video').forEach(v => { v.__prerollMiss = false; });
  };
  let advanced = [];
  window.__advance = async (dtMs, y) => {
    if (dtMs > 0) frameS = dtMs / 1000;
    advanced = await sync();
    vt += dtMs;
    for (const v of vids) if (v.__playing && v.loop && v.duration) position(v);
    for (const v of vids) if (reachedEnd(v)) endPlayback(v);
    adopt();
    stepAnimations();
    if (y !== null) {
      const before = window.scrollY;
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
      const framed = window.scrollY === before ||
        await new Promise(resolve => { nativeFrame(() => resolve(true)); setTimeout(() => resolve(false), 5000); });
      if (!framed) advanced.push({ src: 'scroll', target: y, at: Math.round(window.scrollY), why: 'no frame after scroll' });
    }
  };
  window.__step = async (dtMs, y) => { await window.__advance(dtMs, y); return window.__finish(); };
  window.__finish = async () => {
    const stalls = advanced;
    advanced = [];
    if (rec0 !== null && typeof window.__recordFrame === 'function') {
      try { window.__recordFrame((vt - rec0) / 1000); } catch (e) { console.error(e); }
    }
    adopt();
    stalls.push(...await sync());
    const deadline = realNow() + 5000;
    const missed = await dispatchFrame([...queue.keys()]);
    if (missed) stalls.push(missed);
    stepAnimations();
    const unconfirmed = [];
    for (;;) {
      adopt();
      stalls.push(...await sync(deadline));
      if (await loading(deadline)) continue;
      unconfirmed.push(...await presented());
      if (!touched.size && !adoptable()) break;
      if (realNow() > deadline) {
        for (const v of touched) if (!v.__dead) stalls.push(stall(v, goal(v), 'chain'));
        touched.clear();
        document.querySelectorAll('video, audio').forEach(v => { if (canAdopt(v)) stalls.push(stall(v, native(v), 'chain')); });
        break;
      }
    }
    if (rec0 !== null) stalls.push(...broken());
    return { t: rec0 === null ? 0 : (vt - rec0) / 1000, stalls, unconfirmed };
  };
})();
"""

RENDERER = """() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return '';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
}"""

METRICS = "() => ({ vh: innerHeight, max: Math.max(0, document.documentElement.scrollHeight - innerHeight) })"

UNSEEKABLE = """() => [...document.querySelectorAll('video')].filter(v =>
  v.duration > 0.1 && !(v.seekable.length && v.seekable.end(v.seekable.length - 1) > 0.1)).map(v => v.currentSrc)"""

SOFTWARE_RENDERERS = re.compile(r"swiftshader|llvmpipe|softpipe|lavapipe|software|basic render", re.I)
FONT_GUESSES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
]
MP4_BRANDS = {"isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9", "mp41", "mp42", "avc1", "dash", "mp71"}
RATE_ALIASES = {"23.976": Fraction(24000, 1001), "23.98": Fraction(24000, 1001), "29.97": Fraction(30000, 1001),
                "47.952": Fraction(48000, 1001), "59.94": Fraction(60000, 1001), "119.88": Fraction(120000, 1001)}


class UsageError(Exception):
    """Bad arguments or a missing tool: exit 2."""


# parsing -------------------------------------------------------------------
def parse_rate(text: str) -> Fraction:
    text = str(text).strip()
    if text in RATE_ALIASES:
        return RATE_ALIASES[text]
    try:
        rate = Fraction(text)
    except (ValueError, ZeroDivisionError):
        raise ValueError(f"bad frame rate {text!r}; use 60, 29.97 or 30000/1001") from None
    if not 0 < rate <= MAX_FPS:
        raise ValueError(f"frame rate {text!r} must be above 0 and at most {MAX_FPS}")
    return rate


def rate_text(rate: Fraction) -> str:
    return f"{rate.numerator}/{rate.denominator}"


def parse_size(text: str) -> tuple[int, int]:
    m = re.fullmatch(r"(\d+)x(\d+)", str(text).strip().lower())
    if not m or int(m[1]) < 1 or int(m[2]) < 1:
        raise ValueError(f"bad size {text!r}; use WIDTHxHEIGHT in CSS pixels, e.g. 1280x720")
    return int(m[1]), int(m[2])


def frame_count(seconds: float, rate: Fraction) -> int:
    if not (math.isfinite(seconds) and seconds > 0):
        raise ValueError("--seconds must be a positive number")
    return max(1, round(seconds * rate))


def step_ms(n: int, rate: Fraction) -> float:
    """Clock advance before frame n: frame 0 is time zero, every later frame one period on."""
    return 0.0 if n == 0 else 1000 / float(rate)


def smooth(t: float) -> float:
    t = min(1.0, max(0.0, t))
    return t * t * t * (t * (6 * t - 15) + 10)


def soft(t: float) -> float:
    return 0.5 * min(1.0, max(0.0, t)) + 0.5 * smooth(t)


def parse_scroll(spec: str, metrics: dict) -> list[tuple[float, float, bool]]:
    keys: list[tuple[float, float, bool]] = []
    for tok in spec.split():
        m = re.fullmatch(r"(\d+(?:\.\d+)?)(~?):(\d+(?:\.\d+)?)(px|%|vh)?", tok)
        if not m:
            raise ValueError(f"bad --scroll key {tok!r}; use seconds:position, e.g. 3:50%, 4~:1200 or 2:1.5vh")
        t, linear, v, unit = float(m[1]), bool(m[2]), float(m[3]), m[4] or "px"
        y = v * metrics["max"] / 100 if unit == "%" else v * metrics["vh"] if unit == "vh" else v
        keys.append((t, y, linear))
    keys.sort(key=lambda k: k[0])
    for (t0, _, _), (t1, _, _) in zip(keys, keys[1:]):
        if t1 == t0:
            raise ValueError(f"two --scroll keys at {t0:g}s; give each time one position")
    return keys


def scroll_at(keys: list[tuple[float, float, bool]], t: float) -> float | None:
    if not keys:
        return None
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, y0, _), (t1, y1, linear) in zip(keys, keys[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0)
            return y0 + (y1 - y0) * (k if linear else soft(k))
    return keys[-1][1]


def pointer_at(mode: str, t: float, w: float, h: float) -> tuple[float, float] | None:
    if mode == "none":
        return None
    if mode == "drift":
        return w * (0.5 + 0.22 * math.sin(t * 0.55)), h * (0.5 + 0.14 * math.sin(t * 0.41 + 1.1))
    m = re.fullmatch(r"(\d*\.?\d+),(\d*\.?\d+)", mode.strip())
    if not m or not (0 <= float(m[1]) <= 1 and 0 <= float(m[2]) <= 1):
        raise ValueError(f"bad --pointer {mode!r}; use none, drift or X,Y as fractions of the viewport")
    return min(w * float(m[1]), w - 1), min(h * float(m[2]), h - 1)


def counts_as_page_error(text: str, url: str) -> bool:
    """Console errors fail a capture, except the favicon request the browser makes on its own."""
    path = url.split("#", 1)[0].split("?", 1)[0]
    return not (path.endswith("/favicon.ico") and "Failed to load resource" in text)


def is_software_renderer(name: str) -> bool:
    return not name or bool(SOFTWARE_RENDERERS.search(name))


def encode_args(rate: Fraction, crf: int, preset: str, out: str) -> list[str]:
    r = rate_text(rate)
    return [
        "ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", r, "-c:v", "png", "-i", "-",
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", preset, "-crf", str(crf),
        "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-color_range", "tv", "-r", r, "-movflags", "+faststart", "-an", out,
    ]


def repeated_frames(hashes: list[str]) -> list[int]:
    return [n for n in range(1, len(hashes)) if hashes[n] == hashes[n - 1]]


def capture_failures(*, distinct_frames: int, frames: int, page_errors: list[str], unseekable: list[str],
                     allow_static: bool, allow_page_errors: bool, stalled_seeks: list[dict] | None = None,
                     unconfirmed: list[dict] | None = None, repeated: list[int] | None = None) -> list[str]:
    failures = []
    repeats = set(repeated or [])
    for u in [u for u in unconfirmed or [] if u.get("frame") in repeats][:5]:
        failures.append(f"frame {u['frame']} repeats frame {u['frame'] - 1} and the browser never confirmed presenting "
                        f"{u.get('src')} at {u.get('at')} s: a duplicated video frame")
    for s in (stalled_seeks or [])[:5]:
        if s.get("src") == "scroll":
            failures.append(f"{s.get('why')} to {s.get('target')} px at frame {s.get('frame')}")
            continue
        if s.get("src") == "frame":
            failures.append(f"{s.get('why')} at frame {s.get('frame')} ({s.get('target')} not run)")
            continue
        failures.append(f"video seek {s.get('why', 'failed')} at frame {s.get('frame')}: {s.get('src')} wanted {s.get('target')} s, showed {s.get('at')} s")
    if stalled_seeks and len(stalled_seeks) > 5:
        failures.append(f"{len(stalled_seeks) - 5} more video seek(s) failed")
    if frames > 1 and distinct_frames <= 1 and not allow_static:
        failures.append("static capture: every frame is identical, so the clock or the page did not move (--allow-static if intended)")
    if page_errors and not allow_page_errors:
        failures.append(f"{len(page_errors)} page error(s) during capture (--allow-page-errors to keep the clip)")
    if unseekable:
        failures.append("video(s) cannot seek, so they hold one frame; serve the page with a server that answers HTTP Range (a dev server, not python -m http.server): " + ", ".join(unseekable))
    return failures


# ffprobe / verify ----------------------------------------------------------
def need_tool(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise UsageError(f"{name} not found on PATH")
    return path


def probe(path: Path) -> dict:
    if not path.is_file():
        raise UsageError(f"no such file: {path}")
    need_tool("ffprobe")
    cmd = ["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries",
           "stream=codec_name,avg_frame_rate,r_frame_rate,nb_read_frames,width,height,pix_fmt,time_base,sample_aspect_ratio"
           ":stream_side_data=rotation:format=format_name,duration:format_tags=major_brand,compatible_brands:frame=pts",
           "-of", "json", str(path)]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise UsageError(f"ffprobe could not read {path}: {r.stderr.strip()}")
    data = json.loads(r.stdout or "{}")
    streams = data.get("streams") or []
    fmt = data.get("format") or {}
    if not streams:
        raise UsageError(f"{path} has no video stream")
    s = streams[0]

    def frac(v: str | None) -> Fraction:
        try:
            return Fraction(v or "0/1")
        except (ValueError, ZeroDivisionError):
            return Fraction(0)

    return {
        "path": str(path),
        "format": fmt.get("format_name", ""),
        "brand": str((fmt.get("tags") or {}).get("major_brand", "")).strip(),
        "codec": s.get("codec_name", ""),
        "pix_fmt": s.get("pix_fmt", ""),
        "size": [int(s.get("width") or 0), int(s.get("height") or 0)],
        "avg_rate": frac(s.get("avg_frame_rate")),
        "r_rate": frac(s.get("r_frame_rate")),
        "frames": int(s.get("nb_read_frames") or 0),
        "duration": float(fmt.get("duration") or 0),
        "time_base": frac(s.get("time_base")),
        "ticks": [f.get("pts") for f in data.get("frames") or []],
        "sar": frac(str(s.get("sample_aspect_ratio") or "1/1").replace(":", "/")) or Fraction(1),
        "rotation": next((int(float(d["rotation"])) for d in s.get("side_data_list") or [] if "rotation" in d), 0),
    }


def display_aspect(p: dict) -> Fraction:
    w, h = p["size"]
    aspect = Fraction(max(1, w)) * p.get("sar", 1) / max(1, h)
    return 1 / aspect if p.get("rotation", 0) % 180 else aspect


def display_size(p: dict) -> tuple[int, int]:
    """Width and height as a player shows the clip: sample aspect ratio applied, then the display rotation."""
    w, h = p["size"]
    shown = (max(1, round(w * p.get("sar", 1))), h)
    return (shown[1], shown[0]) if p.get("rotation", 0) % 180 else shown


def spacing_failure(p: dict, rate: Fraction) -> str | None:
    """Each frame must sit at its index / rate from the first, rounded to the nearest time-base tick."""
    tick, ticks = p["time_base"], p["ticks"]
    if not tick or not ticks or not rate:
        return None
    for i, t in enumerate(ticks):
        if t is None:
            return f"frame {i} has no timestamp: uneven frame spacing cannot be ruled out"
        if i and t <= ticks[i - 1]:
            return f"frame {i} repeats the timestamp of frame {i - 1} or goes back: uneven frame spacing"
        at, want = (t - ticks[0]) * tick, Fraction(i) / rate
        if abs(at - want) > tick / 2:
            return f"frame {i} at {float(at):.4f} s, expected {float(want):.4f} s: uneven frame spacing"
    return None


def verify_clip(path: Path, rate: Fraction, frames: int | None) -> dict:
    p = probe(path)
    failures = []
    formats = set(p["format"].split(","))
    if p["codec"] == "gif" or "gif" in formats:
        failures.append("GIF is never review media (E25): record an MP4")
    elif "mp4" not in formats or p["brand"] not in MP4_BRANDS:
        failures.append(f"container {p['format']!r} with brand {p['brand'] or 'none'!r} is not MP4")
    measured = p["avg_rate"] or p["r_rate"]
    if measured != rate:
        failures.append(f"frame rate {rate_text(measured) if measured else 'unknown'}, expected {rate_text(rate)}")
    elif spacing := spacing_failure(p, rate):
        failures.append(spacing)
    if frames is not None and p["frames"] != frames:
        failures.append(f"{p['frames']} frames, expected {frames}")
    if p["frames"] < 1:
        failures.append("no decodable frames")
    return {
        "ok": not failures, "path": p["path"], "format": p["format"], "codec": p["codec"], "pix_fmt": p["pix_fmt"],
        "brand": p["brand"], "size": p["size"], "fps": rate_text(measured) if measured else "", "frames": p["frames"],
        "duration": round(p["duration"], 3), "failures": failures,
    }


def frame_hashes(path: Path) -> list[str]:
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:v:0", "-f", "framemd5", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise UsageError(f"ffmpeg could not decode {path}: {r.stderr.strip()}")
    return [line.rsplit(",", 1)[-1].strip() for line in r.stdout.splitlines() if line and not line.startswith("#")]


# compare -------------------------------------------------------------------
def find_font(explicit: str) -> str | None:
    if explicit:
        if not Path(explicit).is_file():
            raise UsageError(f"--font {explicit} not found")
        return explicit
    return next((f for f in FONT_GUESSES if Path(f).is_file()), None)


def compare(a: Path, b: Path, out: Path, labels: list[str], layout: str, width: int, font: str) -> tuple[dict, list[str]]:
    if out.resolve() in (a.resolve(), b.resolve()) or (out.exists() and any(x.exists() and os.path.samefile(out, x) for x in (a, b))):
        raise UsageError("OUT would overwrite one of the inputs; pick a new path")
    refuse_non_files([out])
    need_tool("ffmpeg")
    filters = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True, encoding="utf-8", errors="replace").stdout
    if not re.search(r"\sdrawtext\s", filters):
        raise UsageError("this ffmpeg has no drawtext filter (built without libfreetype); install a full ffmpeg build")
    pa, pb = probe(a), probe(b)
    ra, rb = pa["avg_rate"] or pa["r_rate"], pb["avg_rate"] or pb["r_rate"]
    if not ra or ra != rb:
        return {}, [f"frame rate differs ({rate_text(ra)} vs {rate_text(rb)}): record both sides at the same rate"]
    uneven = [f"{p['path']}: {why}" for p in (pa, pb) if (why := spacing_failure(p, ra))]
    if uneven:
        return {}, uneven
    if display_aspect(pa) == display_aspect(pb) and frame_hashes(a) == frame_hashes(b):
        return {}, ["before and after are identical frame for frame: fix the cause, the change did not reach the build"]
    pw = max(2, width // 2 * 2)
    ph = [max(2, round(pw * dh / dw / 2) * 2) for dw, dh in (display_size(p) for p in (pa, pb))]
    lh = max(24, round(pw * 0.09 / 2) * 2)
    n = max(pa["frames"], pb["frames"])
    fontfile = find_font(font)
    staged = partial_path(out)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            draw_font = ""
            if fontfile:
                shutil.copyfile(fontfile, tmpdir / "label.ttf")
                draw_font = ":fontfile=label.ttf"
            graph = []
            for i, (p, label) in enumerate(zip((pa, pb), labels)):
                (tmpdir / f"label{i}.txt").write_text(label, encoding="utf-8")
                pad_to = max(ph) if layout == "side" else ph[i]
                graph.append(
                    f"[{i}:v]scale={pw}:{ph[i]}:flags=lanczos,setsar=1,format=yuv420p,"
                    f"tpad=stop_mode=clone:stop={n - p['frames']},"
                    f"pad={pw}:{pad_to + lh}:0:{lh}:color=0x111111,"
                    f"drawtext=textfile=label{i}.txt:expansion=none{draw_font}:fontsize={round(lh * 0.6)}:"
                    f"fontcolor=white:x={max(6, lh // 3)}:y=({lh}-th)/2[v{i}]"
                )
            graph.append(f"[v0][v1]{'vstack' if layout == 'stack' else 'hstack'}=inputs=2,format=yuv420p[out]")
            rate = rate_text(ra)
            cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(a.resolve()), "-i", str(b.resolve()), "-filter_complex", ";".join(graph),
                   "-map", "[out]", "-frames:v", str(n), "-r", rate, "-c:v", "libx264", "-preset", "slow", "-crf", "16",
                   "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                   "-movflags", "+faststart", "-an", str(staged.resolve())]
            r = subprocess.run(cmd, cwd=tmpdir, capture_output=True, text=True, encoding="utf-8", errors="replace")
            if r.returncode != 0:
                raise UsageError(f"ffmpeg failed: {r.stderr.strip()}")
            check = verify_clip(staged, ra, n)
            if not check["failures"]:
                os.replace(staged, out)
        summary = {"out": str(out), "layout": layout, "labels": labels, "fps": rate, "frames": check["frames"],
                   "size": check["size"], "font": Path(fontfile).name if fontfile else "ffmpeg default"}
        return summary, check["failures"]
    finally:
        staged.unlink(missing_ok=True)


# record --------------------------------------------------------------------
def reserve(directory: Path, prefix: str, suffix: str = "") -> Path:
    """A new empty file only this run owns, with the mode a normal write would get."""
    fd, name = tempfile.mkstemp(prefix=prefix, suffix=suffix, dir=directory)
    try:
        os.close(fd)
        mask = os.umask(0)
        os.umask(mask)
        os.chmod(name, 0o666 & ~mask)
    except BaseException:
        Path(name).unlink(missing_ok=True)
        raise
    return Path(name)


def partial_path(out: Path) -> Path:
    return reserve(out.parent, f"{out.stem}.partial-", out.suffix)


def output_paths(out: Path) -> list[Path]:
    failed = out.with_name(f"{out.stem}.failed{out.suffix}")
    return [out, out.with_suffix(".json"), failed, failed.with_suffix(".json")]


def refuse_non_files(paths: list[Path]) -> None:
    for path in paths:
        if path.is_symlink() and not path.exists():
            raise UsageError(f"{path} is a symlink to a missing file; pick another OUT")
        if path.exists() and not path.is_file():
            raise UsageError(f"{path} exists and is not a regular file; pick another OUT")


def refuse_linked_outputs(out: Path) -> None:
    """A failed capture is written to NAME.failed.*, which a symlinked clip or manifest could resolve to; refuse links outright."""
    for good in output_paths(out)[:2]:
        if good.is_symlink():
            raise UsageError(f"{good} is a symlink, which a failed capture could overwrite through; pick a regular OUT")


def publish(tmp: Path, out: Path, manifest: dict, passed: bool) -> Path:
    """Move a finished capture into place. A failed one goes beside OUT as NAME.failed.mp4, so OUT keeps the last good clip.

    Clip and manifest move together: if either move fails, both earlier files are restored and the new ones removed.
    """
    final = out if passed else out.with_name(f"{out.stem}.failed{out.suffix}")
    side = final.with_suffix(".json")
    try:
        refuse_non_files([final, side])
        refuse_linked_outputs(out)
    except UsageError:
        tmp.unlink(missing_ok=True)
        raise
    reserved: list[Path] = []
    kept: list[tuple[Path, Path]] = []
    placed: list[Path] = []
    try:
        staged = reserve(side.parent, side.name + ".partial-")
        reserved.append(staged)
        staged.write_text(json.dumps({**manifest, "clip": final.name}, indent=2) + "\n", encoding="utf-8")
        for target in (final, side):
            if os.path.lexists(target):
                backup = reserve(target.parent, target.name + ".prev-")
                reserved.append(backup)
                kept.append((backup, target))
                os.replace(target, backup)
        placed.append(final)
        os.replace(tmp, final)
        placed.append(side)
        os.replace(staged, side)
    except BaseException:
        for target in placed:
            target.unlink(missing_ok=True)
        for backup, target in kept:
            if not os.path.lexists(target):
                os.replace(backup, target)
        for path in reserved:
            if path not in placed:
                path.unlink(missing_ok=True)
        tmp.unlink(missing_ok=True)
        raise
    for backup, _ in kept:
        backup.unlink()
    return final


def step_page(page, dt: float, y: float | None, frame, stalls: list[dict], pointer: tuple[float, float] | None = None,
              unconfirmed: list[dict] | None = None) -> float:
    """Advance the page clock once; every failed video seek is kept with the frame (or phase) it happened in.

    The pointer moves after the clock advances, so its handlers see this frame's time."""
    page.evaluate("([dt, y]) => window.__advance(dt, y)", [dt, y])
    if pointer:
        page.mouse.move(*pointer)
    stepped = page.evaluate("() => window.__finish()")
    stalls += [{**s, "frame": frame} for s in stepped["stalls"]]
    if unconfirmed is not None:
        unconfirmed += [{**u, "frame": frame} for u in stepped.get("unconfirmed", [])]
    return stepped["t"]


def launch(pw, browser: str, browser_path: str):
    if browser == "webkit":
        return pw.webkit.launch(executable_path=browser_path or None)
    args = ["--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"]
    if sys.platform == "darwin":
        args.append("--use-angle=metal")
    elif sys.platform.startswith("linux"):
        args.append("--enable-unsafe-swiftshader")
    exe = browser_path or os.environ.get("CHROME_PATH") or None
    return pw.chromium.launch(args=args, executable_path=exe)


def record(args: argparse.Namespace) -> int:
    rate = parse_rate(args.fps)
    w, h = parse_size(args.size)
    total = frame_count(args.seconds, rate)
    if not (math.isfinite(args.dpr) and 0 < args.dpr <= 4):
        raise UsageError("--dpr must be above 0 and at most 4")
    if not 0 <= args.crf <= 51:
        raise UsageError("--crf must be 0-51")
    if not (math.isfinite(args.settle) and args.settle >= 0):
        raise UsageError("--settle must be a finite number, 0 or more")
    if not (math.isfinite(args.ready_timeout) and args.ready_timeout > 0):
        raise UsageError("--ready-timeout must be a finite number above 0")
    pointer_at(args.pointer, 0.0, w, h)
    parse_scroll(args.scroll, {"max": 1, "vh": 1})
    out = Path(args.out)
    if out.suffix.lower() != ".mp4":
        raise UsageError("OUT must end in .mp4")
    need_tool("ffmpeg")
    need_tool("ffprobe")
    refuse_non_files(output_paths(out))
    refuse_linked_outputs(out)
    try:
        from playwright.sync_api import Error as PlaywrightError, sync_playwright
    except ImportError:
        raise UsageError("record needs Playwright: pip install playwright && python -m playwright install chromium") from None

    dt = 1000 / float(rate)
    errors: list[str] = []
    real_ms: list[float] = []
    shots: list[str] = []
    stalls: list[dict] = []
    unconfirmed: list[dict] = []
    drift: list[str] = []
    ffmpeg_version = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout.splitlines()[:1]
    out.parent.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    ff = None
    tmp = partial_path(out)
    try:
        with sync_playwright() as pw:
            browser = launch(pw, args.browser, args.browser_path)
            try:
                page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=args.dpr)
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("console", lambda m: m.type == "error" and counts_as_page_error(m.text, m.location.get("url", "")) and errors.append(m.text))
                page.add_init_script(CLOCK)
                page.goto(args.url, wait_until="load", timeout=max(1, math.ceil(args.ready_timeout * 1000)))
                waited = time.monotonic()
                while not page.evaluate(f"() => !!({args.ready})"):
                    if time.monotonic() - waited > args.ready_timeout:
                        raise UsageError(f"page never satisfied --ready {args.ready!r} within {args.ready_timeout:g}s")
                    step_page(page, dt, None, "pre-roll", stalls)
                    time.sleep(0.03)
                page.evaluate("() => document.fonts.ready.then(() => true)")
                for _ in range(max(1, round(args.settle * 20))):
                    step_page(page, dt, None, "pre-roll", stalls)
                    time.sleep(0.05)
                page.evaluate("() => window.__arm()")
                keys = parse_scroll(args.scroll, page.evaluate(METRICS)) if args.scroll else []
                unseekable = page.evaluate(UNSEEKABLE)
                renderer = page.evaluate(RENDERER)
                browser_version = f"{args.browser} {browser.version}"
                ff = subprocess.Popen(encode_args(rate, args.crf, args.preset, str(tmp)), stdin=subprocess.PIPE)
                for n in range(total):
                    t = n / float(rate)
                    tick = time.monotonic()
                    at = step_page(page, step_ms(n, rate), scroll_at(keys, t), n, stalls, pointer_at(args.pointer, t, w, h), unconfirmed)
                    if abs(at - t) > 1e-6 and len(drift) < 3:
                        drift.append(f"frame {n} rendered at {at:.6f} s, expected {t:.6f} s")
                    png = page.screenshot(type="png", timeout=60000)
                    real_ms.append((time.monotonic() - tick) * 1000)
                    shots.append(hashlib.sha256(png).hexdigest())
                    ff.stdin.write(png)
                    if n % max(1, round(float(rate) * 2)) == 0:
                        print(f"  {t:6.2f}s  frame {n + 1}/{total}  ({time.monotonic() - started:.0f}s real)", file=sys.stderr, flush=True)
            finally:
                browser.close()
    except BaseException as exc:
        if ff is not None:
            ff.kill()
            ff.wait()
        tmp.unlink(missing_ok=True)
        if isinstance(exc, PlaywrightError):
            raise UsageError(f"browser step failed: {str(exc).splitlines()[0]}") from None
        if isinstance(exc, BrokenPipeError):
            raise UsageError("ffmpeg stopped reading frames") from None
        raise
    finally:
        if ff is not None:
            if ff.stdin and not ff.stdin.closed:
                try:
                    ff.stdin.close()
                except BrokenPipeError:
                    ff.kill()
            ff.wait()
    if ff is None or ff.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise UsageError("ffmpeg failed to encode the clip")

    try:
        check = verify_clip(tmp, rate, total)
        failures = check["failures"] + [f"virtual clock drift: {d}" for d in drift] + capture_failures(
            distinct_frames=len(set(shots)), frames=total, page_errors=errors, unseekable=unseekable,
            allow_static=args.allow_static, allow_page_errors=args.allow_page_errors, stalled_seeks=stalls,
            unconfirmed=unconfirmed, repeated=repeated_frames(shots))
        manifest = {
            "tool": "web_capture.py record (virtual clock)",
            "url": args.url, "browser": browser_version, "renderer": renderer,
            "software_renderer": is_software_renderer(renderer),
            "viewport": [w, h], "dpr": args.dpr, "output_size": check["size"],
            "fps": rate_text(rate), "frames": check["frames"], "seconds": round(total / float(rate), 3),
            "codec": check["codec"], "pix_fmt": check["pix_fmt"], "crf": args.crf, "preset": args.preset,
            "color": "bt709 limited", "audio": "none", "encoder": ffmpeg_version[0] if ffmpeg_version else "",
            "scroll": args.scroll, "pointer": args.pointer, "ready": args.ready,
            "real_ms_per_frame": {"min": round(min(real_ms), 1), "median": round(statistics.median(real_ms), 1),
                                  "max": round(max(real_ms), 1)} if real_ms else {},
            "wall_seconds": round(time.monotonic() - started, 1),
            "distinct_frames": len(set(shots)), "repeated_frames": repeated_frames(shots)[:20],
            "unconfirmed_frames": sorted({u["frame"] for u in unconfirmed})[:20], "page_errors": sorted(set(errors)), "unseekable_videos": unseekable,
            "stalled_seeks": stalls[:20],
            "verdict": "fail" if failures else "pass", "failures": failures,
        }
        final = publish(tmp, out, manifest, passed=not failures)
    finally:
        tmp.unlink(missing_ok=True)
    print(json.dumps({"clip": str(final), **{k: manifest[k] for k in ("fps", "frames", "output_size", "renderer", "real_ms_per_frame", "distinct_frames", "repeated_frames", "unconfirmed_frames", "verdict")}}))
    for f in failures:
        print(f"FAIL {f}")
    return 1 if failures else 0


# CLI -----------------------------------------------------------------------
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    rec = sub.add_parser("record", help="record a page on a virtual clock to a real-fps MP4 plus OUT.json")
    rec.add_argument("url")
    rec.add_argument("out")
    rec.add_argument("--seconds", type=float, default=6)
    rec.add_argument("--fps", default="60")
    rec.add_argument("--size", default="1280x720", help="viewport in CSS px, WxH")
    rec.add_argument("--dpr", type=float, default=1, help="device pixel ratio; output is size x dpr")
    rec.add_argument("--scroll", default="", help='keys "seconds:position", e.g. "0:0 2:0 9:100%%"')
    rec.add_argument("--pointer", default="none", help="none | drift | X,Y (fractions of the viewport)")
    rec.add_argument("--ready", default="document.readyState === 'complete'", help="JS expression to wait for before frame 0")
    rec.add_argument("--ready-timeout", type=float, default=120, help="seconds to wait for load and --ready")
    rec.add_argument("--settle", type=float, default=0.5, help="pre-roll after ready, in units of 20 stepped frames")
    rec.add_argument("--browser", choices=["chromium", "webkit"], default="chromium")
    rec.add_argument("--browser-path", default="", help="browser executable (default: Playwright's; CHROME_PATH also works)")
    rec.add_argument("--crf", type=int, default=16)
    rec.add_argument("--preset", default="slow")
    rec.add_argument("--allow-static", action="store_true", help="pass even when every frame is identical")
    rec.add_argument("--allow-page-errors", action="store_true", help="pass even when the page logged errors")
    ver = sub.add_parser("verify", help="check a clip is MP4 at the expected rate and frame count")
    ver.add_argument("clip")
    ver.add_argument("--fps", required=True)
    ver.add_argument("--frames", type=int)
    ver.add_argument("--json", action="store_true")
    cmp_ = sub.add_parser("compare", help="labelled before/after MP4, stacked or side by side")
    cmp_.add_argument("before")
    cmp_.add_argument("after")
    cmp_.add_argument("out")
    cmp_.add_argument("--labels", nargs=2, default=["Before", "After"])
    cmp_.add_argument("--layout", choices=["stack", "side"], default="stack")
    cmp_.add_argument("--width", type=int, default=960, help="panel width in px")
    cmp_.add_argument("--font", default="", help="TTF for the labels (default: a common system font)")
    args = ap.parse_args(argv)
    try:
        if args.cmd == "record":
            return record(args)
        if args.cmd == "verify":
            result = verify_clip(Path(args.clip), parse_rate(args.fps), args.frames)
            if args.json:
                print(json.dumps(result, indent=2))
            else:
                print(f"{'PASS' if result['ok'] else 'FAIL'} {result['path']}: {result['codec']} in {result['format']}, "
                      f"{result['fps']} fps, {result['frames']} frames, {result['size'][0]}x{result['size'][1]}")
                for f in result["failures"]:
                    print(f"FAIL {f}")
            return 0 if result["ok"] else 1
        if args.width < 2:
            raise UsageError("--width must be at least 2")
        summary, failures = compare(Path(args.before), Path(args.after), Path(args.out), args.labels, args.layout, args.width, args.font)
        for f in failures:
            print(f"FAIL {f}")
        if not failures:
            print(json.dumps(summary, indent=2))
        return 1 if failures else 0
    except (UsageError, ValueError, OSError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
