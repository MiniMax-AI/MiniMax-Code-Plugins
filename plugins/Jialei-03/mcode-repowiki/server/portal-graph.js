/*
 * RepoWiki dependency graph — standalone front-end module.
 *
 * Reads PORTAL.graph (nodes/links) and, when present, PORTAL.descriptions
 * ({ files, modules }). Owns #graphToolbar, #depCanvas, #graphLegend and
 * #graphInspector. The reader shell talks to it only through:
 *   window.RepoWikiGraph.show()      — graph tab became visible
 *   window.RepoWikiGraph.redraw()    — theme changed
 *   window.RepoWikiGraph.update(d)   — live data ({ graph?, descriptions? })
 * and it calls back only window.__openSource(path, start, end) / window.__goPage(idx).
 */
(() => {
  // One clear hue per module; brightness encodes importance (see nodeColor).
  const PALETTE = ['blue', 'orange', 'purple', 'green', 'pink', 'yellow', 'red', 'brown', 'gray']; // Notion colour names (--n-*)
  const hueVar = (g) => 'var(--n-' + PALETTE[groups.indexOf(g) % PALETTE.length] + ')';
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mixHex = (a, b, t) => {
    const A = hexRgb(a);
    const B = hexRgb(b);
    return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',') + ')';
  };
  const SVG = {
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M3 8V5a2 2 0 0 1 2-2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M21 16v3a2 2 0 0 1-2 2h-3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    search: '<circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>',
  };
  const svg = (name, size = 13) =>
    '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + SVG[name] + '</svg>';
  const esc = (s) =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const jsArg = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);

  // ─── Data ───
  let nodes = [];
  let links = [];
  let byPath = new Map();
  let groups = [];
  let desc = { files: {}, modules: {} };

  function load(graph, keepPositions) {
    const old = keepPositions ? byPath : new Map();
    nodes = (graph.nodes || []).map((n) => {
      const prev = old.get(n.path);
      return Object.assign({}, n, {
        x: prev ? prev.x : 0,
        y: prev ? prev.y : 0,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
        nbrs: new Set(),
        placed: Boolean(prev),
      });
    });
    byPath = new Map(nodes.map((n) => [n.path, n]));
    links = (graph.links || [])
      .map((l) => ({ s: nodes[l.source], t: nodes[l.target] }))
      .filter((l) => l.s && l.t && l.s !== l.t);
    for (const l of links) {
      l.s.nbrs.add(l.t);
      l.t.nbrs.add(l.s);
    }
    groups = [...new Set(nodes.map((n) => n.group))];
    const counts = new Map();
    for (const n of nodes) counts.set(n.group + '|' + n.label, (counts.get(n.group + '|' + n.label) || 0) + 1);
    const maxFan = Math.max(1, ...nodes.map((n) => n.fanIn));
    for (const n of nodes) {
      if (counts.get(n.group + '|' + n.label) > 1) n.label = n.path.split('/').slice(-2).join('/');
      n.r = 3.2 + Math.sqrt(n.fanIn / maxFan) * 9;
      n.hueIdx = groups.indexOf(n.group) % PALETTE.length;
      // 0..1, log-scaled: a file imported 600 times should not wash every other file out
      n.weight = Math.log1p(n.fanIn) / Math.log1p(maxFan);
      if (!n.placed) {
        const a = (groups.indexOf(n.group) / Math.max(1, groups.length)) * Math.PI * 2;
        const rad = 160 + Math.random() * 60;
        n.x = Math.cos(a) * rad + (Math.random() - 0.5) * 60;
        n.y = Math.sin(a) * rad + (Math.random() - 0.5) * 60;
      }
    }
    // Labels always shown when zoomed out: the most depended-on files.
    const top = [...nodes].sort((a, b) => b.fanIn - a.fanIn).slice(0, 10);
    for (const n of nodes) n.landmark = top.includes(n);
  }

  const fileDesc = (p) => (desc.files && desc.files[p]) || '';
  const moduleDesc = (g) => (desc.modules && desc.modules[g]) || '';
  function exportsHint(n) {
    if (!n || !n.symbols) return '';
    const names = [];
    for (const s of n.symbols) {
      const m = String(s.sig).match(/\b(?:function|class|interface|type|enum|const|let|var|def|struct|trait|fn)\s+([A-Za-z_$][\w$]*)/);
      if (m && !names.includes(m[1])) names.push(m[1]);
      if (names.length >= 4) break;
    }
    return names.length ? '导出 ' + names.join('、') : '';
  }

  // ─── Force simulation (live, d3-style) ───
  let alpha = 1;
  const ALPHA_MIN = 0.002;
  const ALPHA_DECAY = 0.022;

  function tick() {
    const n = nodes.length;
    const cent = new Map();
    for (const g of groups) cent.set(g, { x: 0, y: 0, c: 0 });
    for (const a of nodes) {
      const c = cent.get(a.group);
      c.x += a.x;
      c.y += a.y;
      c.c += 1;
    }
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      // weak gravity + pull toward own module centre (clusters, like Obsidian groups)
      const c = cent.get(a.group);
      a.vx += (-a.x * 0.006 + (c.x / c.c - a.x) * 0.02) * alpha;
      a.vy += (-a.y * 0.006 + (c.y / c.c - a.y) * 0.02) * alpha;
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        if (dx === 0 && dy === 0) {
          dx = Math.random() - 0.5;
          dy = Math.random() - 0.5;
        }
        const d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue;
        const d = Math.sqrt(d2);
        const f = (-900 * alpha) / Math.max(d2, 64);
        a.vx += (dx / d) * f;
        a.vy += (dy / d) * f;
        b.vx -= (dx / d) * f;
        b.vy -= (dy / d) * f;
        const minD = a.r + b.r + 6;
        if (d < minD) {
          const push = ((minD - d) / d) * 0.5;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
    for (const l of links) {
      const dx = l.t.x - l.s.x;
      const dy = l.t.y - l.s.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const target = l.s.group === l.t.group ? 46 : 110;
      const k = ((d - target) / d) * 0.06 * alpha;
      l.s.vx += dx * k;
      l.s.vy += dy * k;
      l.t.vx -= dx * k;
      l.t.vy -= dy * k;
    }
    for (const a of nodes) {
      if (a.fx !== null) {
        a.x = a.fx;
        a.y = a.fy;
        a.vx = a.vy = 0;
        continue;
      }
      a.vx *= 0.58;
      a.vy *= 0.58;
      a.x += a.vx;
      a.y += a.vy;
    }
    alpha = Math.max(0, alpha - alpha * ALPHA_DECAY);
  }

  // ─── View state ───
  let canvas = null;
  let ctx = null;
  let W = 0;
  let H = 0;
  let cam = { x: 0, y: 0, k: 1 };
  let camAnim = null;
  let selected = null; // node
  let hovered = null; // node
  let hoverGroup = ''; // legend / list hover
  let activeGroup = ''; // locked module filter
  let query = '';
  let fade = 0; // 0..1 highlight strength (animated)
  let fadeTarget = 0;
  let theme = {};
  let raf = 0;
  let mounted = false;
  let visible = false;

  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, fb) => (cs.getPropertyValue(name) || '').trim() || fb;
    const dark = document.documentElement.getAttribute('data-theme') !== 'light';
    theme = {
      dark,
      bg: v('--diagram-bg', dark ? '#181818' : '#fafafa'),
      strong: dark ? '#f2f2f2' : '#141414',
      text: dark ? '#d4d4d4' : '#262626',
      faint: dark ? '#737373' : '#8a8a8a',
      link: dark ? 'rgba(255,255,255,' : 'rgba(0,0,0,',
      palette: PALETTE.map((name) => v('--n-' + name, '#888888')),
    };
  }

  // Module hue, faded toward the canvas background for rarely-imported files.
  function nodeColor(n) {
    const bg = /^#[0-9a-f]{6}$/i.test(theme.bg) ? theme.bg : theme.dark ? '#181818' : '#fafafa';
    return mixHex(bg, theme.palette[n.hueIdx] || '#888888', 0.28 + 0.72 * n.weight);
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width === 0) return false;
    const dpr = window.devicePixelRatio || 1;
    W = rect.width;
    H = rect.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  const toScreen = (x, y) => ({ x: W / 2 + cam.x + x * cam.k, y: H / 2 + cam.y + y * cam.k });
  const toWorld = (sx, sy) => ({ x: (sx - W / 2 - cam.x) / cam.k, y: (sy - H / 2 - cam.y) / cam.k });

  function boundsOf(list) {
    if (!list.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of list) {
      x0 = Math.min(x0, n.x - n.r);
      y0 = Math.min(y0, n.y - n.r);
      x1 = Math.max(x1, n.x + n.r);
      y1 = Math.max(y1, n.y + n.r + 14);
    }
    return { x0, y0, x1, y1 };
  }

  function glideTo(target, ms = 420) {
    camAnim = { from: Object.assign({}, cam), to: target, t0: performance.now(), ms };
    loop();
  }

  function fitTo(list, animate = true) {
    const b = boundsOf(list);
    if (!b || !W) return;
    const pad = 70;
    const k = Math.max(0.3, Math.min(2.2, Math.min((W - pad * 2) / Math.max(60, b.x1 - b.x0), (H - pad * 2 - 40) / Math.max(60, b.y1 - b.y0))));
    const target = { k, x: -((b.x0 + b.x1) / 2) * k, y: -((b.y0 + b.y1) / 2) * k - 16 };
    if (animate) glideTo(target);
    else cam = target;
  }

  function focusNode(n) {
    const k = Math.max(cam.k, 1.25);
    glideTo({ k, x: -n.x * k, y: -n.y * k });
  }

  // ─── Highlight logic ───
  function emphasis() {
    // Returns a predicate for "fully visible" nodes, or null when nothing is emphasised.
    const focus = hovered || selected;
    if (focus) {
      return (n) => n === focus || focus.nbrs.has(n);
    }
    const g = hoverGroup || activeGroup;
    if (g) return (n) => n.group === g;
    if (query) {
      const q = query.toLowerCase();
      return (n) => n.path.toLowerCase().includes(q) || fileDesc(n.path).toLowerCase().includes(q);
    }
    return null;
  }

  function draw() {
    if (!ctx || !W) return;
    ctx.clearRect(0, 0, W, H);
    const isOn = emphasis();
    const focus = hovered || selected;
    const f = fade;
    const dimNode = 1 - 0.85 * f;
    const dimLink = 1 - 0.9 * f;

    ctx.save();
    ctx.translate(W / 2 + cam.x, H / 2 + cam.y);
    ctx.scale(cam.k, cam.k);

    // links
    ctx.lineWidth = 0.7 / cam.k;
    for (const l of links) {
      const hot = isOn && (focus ? l.s === focus || l.t === focus : isOn(l.s) && isOn(l.t));
      const a = hot ? 0.16 + 0.5 * f : 0.12 * (isOn ? dimLink : 1);
      ctx.strokeStyle = (hot && focus ? (theme.dark ? 'rgba(242,242,242,' : 'rgba(20,20,20,') : theme.link) + a + ')';
      ctx.lineWidth = (hot && focus ? 1.2 : 0.7) / cam.k;
      ctx.beginPath();
      ctx.moveTo(l.s.x, l.s.y);
      ctx.lineTo(l.t.x, l.t.y);
      ctx.stroke();
    }

    // nodes
    for (const n of nodes) {
      const on = !isOn || isOn(n);
      ctx.globalAlpha = on ? 1 : dimNode;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fillStyle = n === focus ? theme.strong : nodeColor(n);
      ctx.fill();
      if (n === selected) {
        ctx.lineWidth = 2 / cam.k;
        ctx.strokeStyle = theme.strong;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 3 / cam.k, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // module names at cluster centres when zoomed out (semantic zoom)
    const modAlpha = clamp01((1.1 - cam.k) / 0.35);
    if (modAlpha > 0.02 && !focus) {
      ctx.font = '500 12.5px Inter, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      for (const g of groups) {
        const members = nodes.filter((n) => n.group === g);
        if (members.length < 2) continue;
        const cx = members.reduce((s, n) => s + n.x, 0) / members.length;
        const cy = members.reduce((s, n) => s + n.y, 0) / members.length;
        const p = toScreen(cx, cy);
        const on = !isOn || members.some(isOn);
        ctx.globalAlpha = modAlpha * (on ? 0.9 : 0.25);
        ctx.fillStyle = theme.strong;
        ctx.fillText(g.split('/').pop(), p.x, p.y);
      }
      ctx.globalAlpha = 1;
    }

    // file labels (fixed screen size, below the node like Obsidian)
    ctx.textAlign = 'center';
    const zoomAlpha = clamp01((cam.k - 1.15) / 0.4);
    const placed = [];
    const order = [...nodes].sort((a, b) => b.fanIn - a.fanIn);
    if (focus) order.sort((a, b) => Number(b === focus) - Number(a === focus));
    for (const n of order) {
      const on = !isOn || isOn(n);
      let a;
      if (isOn && on && (focus || hoverGroup || activeGroup || query)) a = 1;
      else if (n.landmark && cam.k > 0.55 && !focus) a = Math.max(zoomAlpha, 1 - modAlpha);
      else a = zoomAlpha;
      if (!on) a *= 0.15;
      if (a < 0.04) continue;
      const p = toScreen(n.x, n.y + n.r);
      const isFocus = n === focus;
      ctx.font = (isFocus ? '600 12px' : '400 11px') + ' Inter, -apple-system, sans-serif';
      const w = ctx.measureText(n.label).width;
      const box = { x0: p.x - w / 2 - 3, x1: p.x + w / 2 + 3, y0: p.y + 3, y1: p.y + 17 };
      if (box.x1 < 0 || box.x0 > W || box.y0 > H || box.y1 < 0) continue;
      if (!isFocus && placed.some((q) => box.x0 < q.x1 && box.x1 > q.x0 && box.y0 < q.y1 && box.y1 > q.y0)) continue;
      placed.push(box);
      ctx.globalAlpha = a;
      ctx.fillStyle = isFocus ? theme.strong : theme.text;
      ctx.fillText(n.label, p.x, p.y + 14);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'start';
  }

  function loop() {
    if (raf) return;
    const step = (now) => {
      raf = 0;
      let busy = false;
      if (alpha > ALPHA_MIN) {
        tick();
        busy = true;
      }
      if (camAnim) {
        const t = clamp01((now - camAnim.t0) / camAnim.ms);
        const e = easeOut(t);
        cam = {
          k: camAnim.from.k + (camAnim.to.k - camAnim.from.k) * e,
          x: camAnim.from.x + (camAnim.to.x - camAnim.from.x) * e,
          y: camAnim.from.y + (camAnim.to.y - camAnim.from.y) * e,
        };
        if (t >= 1) camAnim = null;
        busy = true;
      }
      fadeTarget = emphasis() ? 1 : 0;
      if (Math.abs(fade - fadeTarget) > 0.01) {
        fade += (fadeTarget - fade) * 0.25;
        busy = true;
      } else fade = fadeTarget;
      if (visible) draw();
      if (busy && visible) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  const reheat = (a = 0.3) => {
    alpha = Math.max(alpha, a);
    loop();
  };

  // ─── Toolbar & legend ───
  function renderToolbar() {
    const el = document.getElementById('graphToolbar');
    el.innerHTML =
      '<button type="button" class="sq-btn" data-act="in" title="放大">' + svg('plus') + '</button>' +
      '<button type="button" class="sq-btn" data-act="out" title="缩小">' + svg('minus') + '</button>' +
      '<button type="button" class="sq-btn" data-act="fit" title="适配">' + svg('fit') + '</button>' +
      '<label class="graph-search">' + svg('search', 12) +
      '<input type="text" id="graphSearch" placeholder="筛选文件" autocomplete="off" /></label>';
    el.querySelector('[data-act=in]').onclick = () => glideTo({ k: Math.min(4, cam.k * 1.3), x: cam.x * 1.3, y: cam.y * 1.3 }, 220);
    el.querySelector('[data-act=out]').onclick = () => glideTo({ k: Math.max(0.2, cam.k / 1.3), x: cam.x / 1.3, y: cam.y / 1.3 }, 220);
    el.querySelector('[data-act=fit]').onclick = () => fitTo(activeGroup ? nodes.filter((n) => n.group === activeGroup) : nodes);
    const input = el.querySelector('#graphSearch');
    input.oninput = () => {
      query = input.value.trim();
      if (query) {
        selected = null;
        activeGroup = '';
      }
      renderLegend();
      renderInspector();
      loop();
    };
    input.onkeydown = (e) => {
      if (e.key === 'Escape') {
        input.value = '';
        input.oninput();
        input.blur();
      }
      if (e.key === 'Enter') {
        const q = query.toLowerCase();
        const hit = nodes.filter((n) => n.path.toLowerCase().includes(q)).sort((a, b) => b.fanIn - a.fanIn)[0];
        if (hit) selectNode(hit, true);
      }
      e.stopPropagation();
    };
  }

  function renderLegend() {
    const el = document.getElementById('graphLegend');
    el.innerHTML = groups
      .map(
        (g) =>
          '<button type="button" class="g-pill' + (activeGroup === g ? ' active' : '') + '" data-g="' + esc(g) + '"' +
          (moduleDesc(g) ? ' title="' + esc(moduleDesc(g)) + '"' : '') +
          '><span class="g-dot" style="background:' + hueVar(g) + '"></span>' +
          esc(g) + '</button>',
      )
      .join('');
    el.querySelectorAll('.g-pill').forEach((b) => {
      const g = b.getAttribute('data-g');
      b.onmouseenter = () => {
        hoverGroup = g;
        loop();
      };
      b.onmouseleave = () => {
        hoverGroup = '';
        loop();
      };
      b.onclick = () => (activeGroup === g ? showOverview() : openModule(g));
    });
  }

  // ─── Inspector (lists) ───
  function row(path, opts = {}) {
    const n = byPath.get(path);
    const parts = path.split('/');
    const name = parts.pop();
    const dir = parts.slice(-2).join('/');
    const d = fileDesc(path) || (n ? exportsHint(n) : '');
    return (
      '<button type="button" class="gi-row" data-path="' + esc(path) + '" title="' + esc(path) + '">' +
      '<span class="gi-row-head"><span class="gi-name">' + esc(name) + '</span>' +
      (opts.showDir !== false && dir ? '<span class="gi-dir">' + esc(dir) + '</span>' : '') +
      (opts.badge ? '<span class="gi-badge">' + esc(opts.badge) + '</span>' : '') +
      '</span>' +
      (d ? '<span class="gi-desc">' + esc(d) + '</span>' : '') +
      '</button>'
    );
  }

  function bindRows(el) {
    el.querySelectorAll('.gi-row[data-path]').forEach((b) => {
      const p = b.getAttribute('data-path');
      const n = byPath.get(p);
      b.onmouseenter = () => {
        if (n) {
          hovered = n;
          loop();
        }
      };
      b.onmouseleave = () => {
        if (hovered === n) {
          hovered = null;
          loop();
        }
      };
      b.onclick = () => {
        if (n) selectNode(n, true);
        else window.__openSource && window.__openSource(p, 1, 60);
      };
    });
    el.querySelectorAll('[data-module]').forEach((b) => {
      const g = b.getAttribute('data-module');
      b.onmouseenter = () => {
        hoverGroup = g;
        loop();
      };
      b.onmouseleave = () => {
        hoverGroup = '';
        loop();
      };
      b.onclick = () => openModule(g);
    });
    const back = el.querySelector('[data-back]');
    if (back) back.onclick = () => (back.getAttribute('data-back') ? openModule(back.getAttribute('data-back')) : showOverview());
  }

  function moduleStats(g) {
    const out = new Set();
    const inn = new Set();
    for (const l of links) {
      if (l.s.group === g && l.t.group !== g) out.add(l.t.group);
      if (l.t.group === g && l.s.group !== g) inn.add(l.s.group);
    }
    return { dependsOn: out.size, dependedBy: inn.size };
  }

  function renderInspector() {
    const el = document.getElementById('graphInspector');
    if (!el) return;
    let html = '';
    if (selected) {
      const n = selected;
      const d = fileDesc(n.path);
      const linkedPageIdx = (PORTAL.pages || []).findIndex((p) => p.referencedFiles && p.referencedFiles.includes(n.path));
      const importedBy = n.importedBy || [];
      const imports = n.imports || [];
      html +=
        '<button type="button" class="gi-back" data-back="' + esc(n.group) + '">' + svg('back', 12) + esc(n.group) + '</button>' +
        '<div class="gi-title">' + esc(n.path.split('/').pop()) + '</div>' +
        '<div class="gi-path">' + esc(n.path) + '</div>' +
        (d ? '<p class="gi-lead">' + esc(d) + '</p>' : exportsHint(n) ? '<p class="gi-lead gi-muted">' + esc(exportsHint(n)) + '</p>' : '') +
        '<div class="inspector-actions">' +
        '<button type="button" class="ghost-btn" style="flex:1" data-open-source>源码</button>' +
        (linkedPageIdx >= 0 ? '<button type="button" class="primary-btn" style="flex:1" data-open-page="' + linkedPageIdx + '">文档</button>' : '') +
        '</div>' +
        '<div class="gi-section"><span>被引用</span><span class="gi-count">' + n.fanIn + '</span></div>' +
        (importedBy.length ? importedBy.map((p) => row(p)).join('') : '<div class="gi-empty">没有文件引用它</div>') +
        (n.fanIn > importedBy.length ? '<div class="gi-more">还有 ' + (n.fanIn - importedBy.length) + ' 个</div>' : '') +
        '<div class="gi-section"><span>引用</span><span class="gi-count">' + n.fanOut + '</span></div>' +
        (imports.length ? imports.map((p) => row(p)).join('') : '<div class="gi-empty">不依赖仓库内其他文件</div>') +
        (n.fanOut > imports.length ? '<div class="gi-more">还有 ' + (n.fanOut - imports.length) + ' 个</div>' : '') +
        (n.symbols && n.symbols.length
          ? '<details class="gi-symbols"><summary class="gi-section"><span>符号</span><span class="gi-count">' + n.symbols.length + '</span></summary>' +
            n.symbols
              .map((s) => {
                const m = String(s.span).match(/L(\d+)(?:-L(\d+))?/);
                const st = m ? +m[1] : 1;
                const ed = m && m[2] ? +m[2] : st + 25;
                return '<button type="button" class="ast-sym-card" data-sym="' + st + ',' + ed + '"><div class="ast-sym-ln">' +
                  esc(String(s.span).replace(/^L(\d+)-L\1$/, 'L$1')) + '</div><div class="ast-sym-sig">' + esc(s.sig) + '</div></button>';
              })
              .join('') +
            '</details>'
          : '');
      el.innerHTML = html;
      el.querySelector('[data-open-source]').onclick = () => window.__openSource(n.path, 1, 60);
      const pg = el.querySelector('[data-open-page]');
      if (pg) pg.onclick = () => window.__goPage(+pg.getAttribute('data-open-page'));
      el.querySelectorAll('[data-sym]').forEach((b) => {
        const [st, ed] = b.getAttribute('data-sym').split(',').map(Number);
        b.onclick = () => window.__openSource(n.path, st, ed);
      });
    } else if (activeGroup) {
      const g = activeGroup;
      const files = nodes.filter((n) => n.group === g).sort((a, b) => b.fanIn - a.fanIn);
      const st = moduleStats(g);
      html +=
        '<button type="button" class="gi-back" data-back="">' + svg('back', 12) + '全部模块</button>' +
        '<div class="gi-title">' + esc(g) + '</div>' +
        (moduleDesc(g) ? '<p class="gi-lead">' + esc(moduleDesc(g)) + '</p>' : '') +
        '<div class="gi-path">' + files.length + ' 个文件 · 依赖 ' + st.dependsOn + ' 个模块 · 被 ' + st.dependedBy + ' 个模块依赖</div>' +
        '<div class="gi-section"><span>文件</span><span class="gi-count">' + files.length + '</span></div>' +
        files.map((n) => row(n.path, { badge: n.fanIn ? '被引用 ' + n.fanIn : '' })).join('');
      el.innerHTML = html;
    } else if (query) {
      const q = query.toLowerCase();
      const hits = nodes
        .filter((n) => n.path.toLowerCase().includes(q) || fileDesc(n.path).toLowerCase().includes(q))
        .sort((a, b) => b.fanIn - a.fanIn);
      html +=
        '<div class="gi-section" style="margin-top:0"><span>匹配</span><span class="gi-count">' + hits.length + '</span></div>' +
        (hits.length ? hits.slice(0, 60).map((n) => row(n.path)).join('') : '<div class="gi-empty">没有匹配的文件</div>');
      el.innerHTML = html;
    } else {
      const sorted = [...groups].sort((a, b) => nodes.filter((n) => n.group === b).length - nodes.filter((n) => n.group === a).length);
      html +=
        '<div class="gi-section" style="margin-top:0"><span>模块</span><span class="gi-count">' + groups.length + '</span></div>' +
        sorted
          .map((g) => {
            const c = nodes.filter((n) => n.group === g).length;
            return (
              '<button type="button" class="gi-row" data-module="' + esc(g) + '">' +
              '<span class="gi-row-head"><span class="g-dot" style="background:' + hueVar(g) + '"></span>' +
              '<span class="gi-name">' + esc(g) + '</span><span class="gi-badge">' + c + '</span></span>' +
              (moduleDesc(g) ? '<span class="gi-desc">' + esc(moduleDesc(g)) + '</span>' : '') +
              '</button>'
            );
          })
          .join('');
      el.innerHTML = html;
    }
    bindRows(el);
    el.scrollTop = 0;
  }

  // ─── Navigation ───
  function selectNode(n, glide) {
    selected = n;
    hovered = null;
    activeGroup = '';
    renderLegend();
    renderInspector();
    if (glide) focusNode(n);
    loop();
  }

  function openModule(g) {
    selected = null;
    hovered = null;
    activeGroup = g;
    renderLegend();
    renderInspector();
    fitTo(nodes.filter((n) => n.group === g));
  }

  function showOverview() {
    selected = null;
    hovered = null;
    activeGroup = '';
    renderLegend();
    renderInspector();
    fitTo(nodes);
  }

  // ─── Pointer interaction ───
  function hitTest(sx, sy) {
    const w = toWorld(sx, sy);
    let best = null;
    let bestD = Infinity;
    for (const n of nodes) {
      const d = Math.hypot(w.x - n.x, w.y - n.y);
      if (d <= n.r + 5 / cam.k && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  function bindPointer() {
    let drag = null; // { node?, sx, sy, moved, camX, camY }
    const local = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    canvas.addEventListener('pointerdown', (e) => {
      const p = local(e);
      const n = hitTest(p.x, p.y);
      drag = { node: n, sx: p.x, sy: p.y, moved: false, camX: cam.x, camY: cam.y };
      camAnim = null;
      canvas.setPointerCapture(e.pointerId);
      if (n) {
        n.fx = n.x;
        n.fy = n.y;
      }
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = local(e);
      if (drag) {
        if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 3) drag.moved = true;
        if (drag.node) {
          const w = toWorld(p.x, p.y);
          drag.node.fx = w.x;
          drag.node.fy = w.y;
          if (drag.moved) reheat(0.25);
        } else {
          cam.x = drag.camX + (p.x - drag.sx);
          cam.y = drag.camY + (p.y - drag.sy);
          loop();
        }
        return;
      }
      const h = hitTest(p.x, p.y);
      if (h !== hovered) {
        hovered = h;
        canvas.style.cursor = h ? 'pointer' : 'grab';
        loop();
      }
    });
    const end = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (d.node) {
        d.node.fx = null;
        d.node.fy = null;
      }
      canvas.style.cursor = hovered ? 'pointer' : 'grab';
      if (!d.moved) {
        if (d.node) selectNode(d.node, false);
        else if (selected) {
          // click on empty canvas: drop the selection, keep the current zoom
          selected = null;
          renderInspector();
          loop();
        }
      }
      if (e && e.pointerId !== undefined && canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', () => {
      if (!drag && hovered) {
        hovered = null;
        loop();
      }
    });
    canvas.addEventListener('dblclick', (e) => {
      const p = local(e);
      const n = hitTest(p.x, p.y);
      if (n && window.__openSource) window.__openSource(n.path, 1, 60);
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        camAnim = null;
        const p = local(e);
        const before = toWorld(p.x, p.y);
        const factor = Math.exp(-e.deltaY * 0.0016);
        cam.k = Math.max(0.2, Math.min(5, cam.k * factor));
        const after = toScreen(before.x, before.y);
        cam.x += p.x - after.x;
        cam.y += p.y - after.y;
        loop();
      },
      { passive: false },
    );
    window.addEventListener('resize', () => {
      if (visible && resize()) loop();
    });
  }

  // ─── Public API ───
  function mount() {
    canvas = document.getElementById('depCanvas');
    if (!canvas) return false;
    ctx = canvas.getContext('2d');
    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
    desc = PORTAL.descriptions || { files: {}, modules: {} };
    load(PORTAL.graph || { nodes: [], links: [] }, false);
    // settle the layout before the first frame, then keep it live
    for (let i = 0; i < 260 && alpha > 0.03; i++) tick();
    renderToolbar();
    renderLegend();
    bindPointer();
    mounted = true;
    return true;
  }

  window.RepoWikiGraph = {
    show() {
      visible = true;
      if (!mounted && !mount()) return;
      readTheme();
      if (!resize()) return;
      if (!this._fitted) {
        fitTo(nodes, false);
        this._fitted = true;
      }
      renderInspector();
      loop();
    },
    hide() {
      visible = false;
    },
    redraw() {
      if (!mounted) return;
      readTheme();
      loop();
    },
    update(data) {
      if (data && data.descriptions) desc = data.descriptions;
      if (!mounted) {
        if (data && data.graph) PORTAL.graph = data.graph;
        if (data && data.descriptions) PORTAL.descriptions = data.descriptions;
        return;
      }
      if (data && data.graph) {
        const keepSel = selected && selected.path;
        load(data.graph, true);
        selected = keepSel ? byPath.get(keepSel) || null : null;
        hovered = null;
        reheat(0.2);
      }
      renderLegend();
      if (visible) renderInspector();
      loop();
    },
  };
})();
