'use strict';
// PDF 输出：1:1 A4 三视图 + 尺寸标注 + 孔位标注 + 孔位明细表 + 可见性判定说明。

const fs = require('fs');
const PDFDocument = require('pdfkit');
const { projectHole } = require('./views');

const MM = 72 / 25.4;      // 1mm = 2.8346pt
const VIEW_CN = {
  top: '俯视图', front: '主视图', left: '左视图',
  bottom: '底视图', back: '后视图', right: '右视图',
};
const FONT_CANDIDATES = [
  'C:/Windows/Fonts/simhei.ttf',
  'C:/Windows/Fonts/msyh.ttc',
  'C:/Windows/Fonts/simsun.ttc',
  '/System/Library/Fonts/PingFang.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
];

function findFont() {
  for (const f of FONT_CANDIDATES) { try { if (fs.existsSync(f)) return f; } catch (e) { /* ignore */ } }
  return null;
}

// ---------- 画布（毫米坐标，y 向下） ----------
class Sheet {
  constructor(doc, wMM, hMM) {
    this.doc = doc;
    this.W = wMM;
    this.H = hMM;
  }
  X(mm) { return mm * MM; }
  Y(mm) { return mm * MM; }
  line(x1, y1, x2, y2, w = 0.25, color = '#000', dash) {
    const d = this.doc;
    d.save().lineWidth(w).strokeColor(color);
    if (dash) d.dash(dash);
    d.moveTo(this.X(x1), this.Y(y1)).lineTo(this.X(x2), this.Y(y2)).stroke().undash();
    d.restore();
  }
  rect(x, y, w, h, lw = 0.25, color = '#000') {
    const d = this.doc;
    d.save().lineWidth(lw).strokeColor(color).rect(this.X(x), this.Y(y), this.X(w), this.Y(h)).stroke().restore();
  }
  fillRect(x, y, w, h, color) {
    const d = this.doc;
    d.save().fillColor(color).rect(this.X(x), this.Y(y), this.X(w), this.Y(h)).fill().restore();
  }
  circle(cx, cy, r, lw = 0.25, color = '#000', dash) {
    const d = this.doc;
    d.save().lineWidth(lw).strokeColor(color);
    if (dash) d.dash(dash);
    d.circle(this.X(cx), this.Y(cy), this.X(Math.max(r, 0.01))).stroke().undash();
    d.restore();
  }
  ellipse(cx, cy, rx, ry, rot, lw = 0.25, color = '#000', dash) {
    const d = this.doc;
    d.save().lineWidth(lw).strokeColor(color);
    if (dash) d.dash(dash);
    d.ellipse(this.X(cx), this.Y(cy), this.X(Math.max(rx, 0.01)), this.Y(Math.max(ry, 0.01)), rot).stroke().undash();
    d.restore();
  }
  // 文本宽度（mm）
  width(str, size = 3, font) {
    const d = this.doc;
    d.save();
    if (font) d.font(font);
    d.fontSize(size * MM);
    const w = d.widthOfString(String(str));
    d.restore();
    return w / MM;
  }
  // 按列宽裁剪文字，超出时省略号收尾
  fit(str, maxMm, size = 2.5, font) {
    let s = String(str);
    if (this.width(s, size, font) <= maxMm) return s;
    while (s.length > 1 && this.width(s + '…', size, font) > maxMm) s = s.slice(0, -1);
    return s + '…';
  }
  text(str, x, y, opt = {}) {
    const d = this.doc;
    d.save();
    if (opt.font) d.font(opt.font);
    const sizeMm = opt.size || 3;
    d.fontSize(sizeMm * MM);          // 字号按毫米给，PDFKit 用点
    d.fillColor(opt.color || '#000');
    const w = d.widthOfString(str);
    let tx = this.X(x);
    if (opt.align === 'center') tx -= w / 2;
    else if (opt.align === 'right') tx -= w;
    d.text(str, tx, this.Y(y) - sizeMm * MM * 0.78, { lineBreak: false });
    d.restore();
    return w / MM;
  }
  // 旋转文字（竖向尺寸用）
  textRotated(str, x, y, opt = {}) {
    const d = this.doc;
    d.save();
    if (opt.font) d.font(opt.font);
    const sizeMm = opt.size || 3;
    d.fontSize(sizeMm * MM);
    d.fillColor(opt.color || '#000');
    const w = d.widthOfString(str);
    d.translate(this.X(x), this.Y(y)).rotate(-90);
    d.text(str, -w / 2, -sizeMm * MM * 0.35, { lineBreak: false });
    d.restore();
    return w / MM;
  }
  arrow(x, y, dir, size = 1.6, color = '#000') {
    const d = this.doc;
    const s = size;
    const pts = dir === 'up' ? [[x, y], [x - s * 0.35, y - s], [x + s * 0.35, y - s]]
      : dir === 'down' ? [[x, y], [x - s * 0.35, y + s], [x + s * 0.35, y + s]]
        : dir === 'left' ? [[x, y], [x - s, y - s * 0.35], [x - s, y + s * 0.35]]
          : [[x, y], [x + s, y - s * 0.35], [x + s, y + s * 0.35]];
    const flat = [];
    for (const p of pts) flat.push(this.X(p[0]), this.Y(p[1]));
    d.save().fillColor(color).polygon(flat).fill().restore();
  }
}

// ---------- 尺寸标注 ----------
function dimH(sh, x1, x2, y, label, opt = {}) {
  const dir = opt.dir || (x2 >= x1 ? 'right' : 'left');
  sh.line(x1, y, x2, y, 0.18);
  sh.arrow(x1, y, dir === 'right' ? 'left' : 'right');
  sh.arrow(x2, y, dir);
  const mid = (x1 + x2) / 2;
  const size = opt.size || 3;
  const w = sh.text(label, mid, y - 0.9, { size, align: 'center' });
  return w;
}

function dimV(sh, y1, y2, x, label, opt = {}) {
  const dir = opt.dir || (y2 <= y1 ? 'up' : 'down');
  sh.line(x, y1, x, y2, 0.18);
  sh.arrow(y1, x, dir === 'up' ? 'down' : 'up');
  sh.arrow(y2, x, dir);
  const mid = (y1 + y2) / 2;
  sh.textRotated(label, x, mid, { size: opt.size || 3 });
}

function leader(sh, px, py, tx, ty, opt = {}) {
  sh.line(px, py, tx, ty, 0.18);
  const ang = Math.atan2(ty - py, tx - px);
  const a = opt.arrowSize || 1.0;
  const d = sh.doc;
  const flat = [
    sh.X(px), sh.Y(py),
    sh.X(px + a * Math.cos(ang + 0.4)), sh.Y(py + a * Math.sin(ang + 0.4)),
    sh.X(px + a * Math.cos(ang - 0.4)), sh.Y(py + a * Math.sin(ang - 0.4)),
  ];
  d.save().fillColor('#000').polygon(flat).fill().restore();
}

// ---------- 视图绘制 ----------
// place: { ox, oy, scale }  —— ox/oy 为图纸上视图原点位置(mm)
// clip: { x0, x1, y0, y1 }  —— 模型坐标范围，超出部分不画（分块打印用）
function drawView(sh, view, place, clip) {
  const { ox, oy, scale } = place;
  const hMin = view.bbox.minH, vMax = view.bbox.maxV;
  const P = (h, v) => [ox + (h - hMin) * scale, oy + (vMax - v) * scale];
  for (const sg of view.segments) {
    if (clip) {
      const minx = Math.min(sg.a[0], sg.b[0]), maxx = Math.max(sg.a[0], sg.b[0]);
      const miny = Math.min(sg.a[1], sg.b[1]), maxy = Math.max(sg.a[1], sg.b[1]);
      if (maxx < clip.x0 || minx > clip.x1 || maxy < clip.y0 || miny > clip.y1) continue;
    }
    const [x1, y1] = P(sg.a[0], sg.a[1]);
    const [x2, y2] = P(sg.b[0], sg.b[1]);
    sh.line(x1, y1, x2, y2, sg.kind === 'silhouette' ? 0.35 : 0.22);
  }
  return P;
}

// 视图分块（零件大于 A4 可打印区时，1:1 分块打印）
function computeTiles(view, areaW, areaH) {
  const nCols = Math.max(1, Math.ceil(view.width / areaW - 1e-9));
  const nRows = Math.max(1, Math.ceil(view.height / areaH - 1e-9));
  const tw = view.width / nCols, th = view.height / nRows;
  const tiles = [];
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      tiles.push({
        x0: view.bbox.minH + c * tw, x1: view.bbox.minH + (c + 1) * tw,
        y0: view.bbox.minV + r * th, y1: view.bbox.minV + (r + 1) * th,
        row: r, col: c, nCols, nRows,
      });
    }
  }
  return tiles;
}

// 孔位标记 + 编号气泡（明细进孔位表，图面只留编号，避免引线横穿）
function drawHoleMarkers(sh, view, place, holes, opt = {}) {
  const { ox, oy, scale } = place;
  const clip = opt.clip;
  const hMin = view.bbox.minH, vMax = view.bbox.maxV;
  const P = (h, v) => [ox + (h - hMin) * scale, oy + (vMax - v) * scale];
  const items = holes.map(h => ({ h, pr: projectHole(h, view.key) }))
    .filter(it => it.pr.semiMajor > 0.05 && it.h.judge && it.h.judge.view === view.key)
    .filter(it => !clip || (it.pr.h >= clip.x0 && it.pr.h <= clip.x1 && it.pr.v >= clip.y0 && it.pr.v <= clip.y1));

  for (const { h, pr } of items) {
    const [cx, cy] = P(pr.h, pr.v);
    if (pr.isCircle) sh.circle(cx, cy, pr.semiMajor * scale, 0.22, '#000');
    else sh.ellipse(cx, cy, pr.semiMajor * scale, pr.semiMinor * scale, pr.axisAngle, 0.22, '#000');
    const c = Math.max(1.2, pr.semiMajor * 1.7) * scale;
    sh.line(cx - c, cy, cx + c, cy, 0.18);
    sh.line(cx, cy - c, cx, cy + c, 0.18);
  }

  if (!items.length) return;

  // 以视图中心为基准按角度排序，编号气泡沿外侧分布
  const cx0 = ox + (view.bbox.maxH - hMin) / 2 * scale;
  const cy0 = oy + (vMax - view.bbox.minV) / 2 * scale;
  const list = items.map(it => {
    const [cx, cy] = P(it.pr.h, it.pr.v);
    return { ...it, cx, cy, ang: Math.atan2(cy - cy0, cx - cx0) };
  }).sort((a, b) => a.ang - b.ang);

  const placed = [];
  const collide = (b) => placed.some(p =>
    !(b.x > p.x + p.w || b.x + b.w < p.x || b.y > p.y + p.h || b.y + b.h < p.y));

  for (const it of list) {
    const label = it.h.label;
    const tw = label.length * 1.6 + 1.2;   // 估算字宽 mm
    const th = 3.4;
    const r = it.pr.semiMajor * scale;      // 孔半径（图纸 mm）
    const away = Math.atan2(it.cy - cy0, it.cx - cx0);
    const dirs = [away, away + Math.PI / 2, away - Math.PI / 2, away + Math.PI, away + 2.1, away - 2.1];
    let done = false;
    for (const dir of dirs) {
      for (const gap of [2.6, 5.5, 9, 13, 18]) {
        const dist = r + gap;
        const lx = it.cx + Math.cos(dir) * dist;
        const ly = it.cy + Math.sin(dir) * dist;
        const b = { x: lx - tw / 2, y: ly - th / 2, w: tw, h: th };
        if (b.x < 10 || b.x + b.w > sh.W - 10 || b.y < 10 || b.y + b.h > sh.H - 10) continue;
        if (collide(b)) continue;
        placed.push(b);
        leader(sh, it.cx + Math.cos(dir) * r, it.cy + Math.sin(dir) * r, lx, ly, { arrowSize: 0.8 });
        sh.text(label, lx, ly + 1.1, { size: 2.8, align: 'center' });
        done = true;
        break;
      }
      if (done) break;
    }
    if (!done) {
      const lx = it.cx + r + 2.6, ly = it.cy - 1.5;
      leader(sh, it.cx + r, it.cy, lx, ly, { arrowSize: 0.8 });
      sh.text(label, lx + 0.8, ly + 1.1, { size: 2.8, align: 'left' });
    }
  }
}

// ---------- 图框与标题栏 ----------
function drawFrame(sh) {
  const m = 8;
  sh.rect(m, m, sh.W - 2 * m, sh.H - 2 * m, 0.6);
  sh.rect(m + 2, m + 2, sh.W - 2 * (m + 2), sh.H - 2 * (m + 2), 0.2);
}

function drawTitleBlock(sh, meta, viewInfo) {
  const bw = 150, bh = 26;
  const x = sh.W - 8 - bw, y = sh.H - 8 - bh;
  sh.rect(x, y, bw, bh, 0.4);
  sh.line(x, y + 9, x + bw, y + 9, 0.3);
  sh.line(x, y + 17, x + bw, y + 17, 0.3);
  sh.line(x + 62, y + 9, x + 62, y + bh, 0.3);
  sh.line(x + 108, y + 9, x + 108, y + bh, 0.3);
  sh.text(meta.name, x + 2, y + 7.5, { size: 4.2 });
  const src = String(meta.source || '').length > 26 ? String(meta.source).slice(0, 24) + '…' : (meta.source || '');
  sh.text(`来源：${src}`, x + 64, y + 7.5, { size: 2.6 });
  sh.text(`视图：${viewInfo.name}`, x + 2, y + 15.5, { size: 3.2 });
  sh.text(`比例：${viewInfo.scale}`, x + 64, y + 15.5, { size: 3.2 });
  sh.text('投影：第一角（GB）', x + 110, y + 15.5, { size: 2.6 });
  sh.text('单位：mm', x + 2, y + 23.5, { size: 2.8 });
  sh.text(`生成：${meta.date}`, x + 64, y + 23.5, { size: 2.8 });
  sh.text(`页码：${viewInfo.page}`, x + 110, y + 23.5, { size: 2.8 });
}

// ---------- 孔位明细表 ----------
const TABLE_COLS = [
  { key: 'label', title: '编号', w: 12 },
  { key: 'type', title: '类型', w: 26 },      // 需容下「通孔·带Φ5.00沉孔」
  { key: 'dia', title: '直径Φ', w: 15 },
  { key: 'depth', title: '深度', w: 14 },
  { key: 'x', title: 'X坐标', w: 19 },
  { key: 'y', title: 'Y坐标', w: 19 },
  { key: 'z', title: 'Z坐标', w: 19 },
  { key: 'view', title: '归属视图', w: 21 },
  { key: 'judge', title: '可见性判定', w: 38 },
];

function drawHoleTable(sh, holes) {
  const x0 = 12, y0 = 26, rowH = 5.8;
  const totalW = TABLE_COLS.reduce((a, c) => a + c.w, 0);
  sh.fillRect(x0, y0, totalW, rowH, '#e6e6e6');
  let cx = x0;
  for (const c of TABLE_COLS) {
    sh.text(c.title, cx + 1.5, y0 + 4.2, { size: 2.6 });
    cx += c.w;
  }
  sh.line(x0, y0, x0 + totalW, y0, 0.4);
  sh.line(x0, y0 + rowH, x0 + totalW, y0 + rowH, 0.4);
  let cy = y0 + rowH;
  let n = 0;
  for (const h of holes) {
    if (cy + rowH > sh.H - 62) break;
    const cells = [
      h.label,
      h.type,
      h.diameter.toFixed(2),
      h.length > 0 ? h.length.toFixed(2) : '—',
      h.center[0].toFixed(2),
      h.center[1].toFixed(2),
      h.center[2].toFixed(2),
      h.judge && h.judge.viewName ? h.judge.viewName : '—',
      h.judge ? (h.judge.short || h.judge.reason) : '',
    ];
    cx = x0;
    cells.forEach((v, i) => {
      const col = TABLE_COLS[i];
      sh.text(sh.fit(v, col.w - 2.5, 2.5), cx + 1.5, cy + 4.2, { size: 2.5 });
      cx += col.w;
    });
    sh.line(x0, cy, x0 + totalW, cy, 0.2);
    cy += rowH;
    n++;
  }
  cx = x0;
  sh.line(x0, y0, x0, cy, 0.4);
  for (const c of TABLE_COLS) {
    cx += c.w;
    sh.line(cx, y0, cx, cy, 0.25);
  }
  sh.line(x0, cy, x0 + totalW, cy, 0.4);
  return { rows: n, bottom: cy };
}

// ---------- 主入口 ----------
async function renderPDF(opts) {
  const { meta, views, holes, patterns, extraViews, outPath } = opts;
  const doc = new PDFDocument({ autoFirstPage: false, margin: 0, info: { Title: meta.name } });
  const fontPath = findFont();
  if (fontPath) doc.registerFont('cn', fontPath);
  const F = fontPath ? 'cn' : 'Helvetica';

  const stream = fs.createWriteStream(outPath);
  doc.pipe(stream);

  const A4W = 210, A4H = 297;
  const allViews = views.concat(extraViews);

  // 页面计划：先算分块，才能给出正确页码
  const viewPlan = [];
  for (const v of allViews) {
    const landscape = v.width > v.height && v.width > 190;
    const W = landscape ? 297 : 210, H = landscape ? 210 : 297;
    const areaX0 = 16, areaX1 = W - 16, areaY0 = 16, areaY1 = H - 8 - 26 - 4;
    const candPatterns = patterns.filter(p => p.view === v.key && p.grid && p.uniformDu && p.uniformDv)
      .sort((a, b) => b.count - a.count);
    // 自适应：优先单页放下，放不下才减少孔距标注组数
    let nPat = Math.min(candPatterns.length, 3);
    let tiles = null;
    for (; nPat >= 0; nPat--) {
      const dimLeft = 12 + nPat * 9, dimBottom = 12 + nPat * 9;
      const areaW = (areaX1 - areaX0) - dimLeft;
      const areaH = (areaY1 - areaY0) - dimBottom;
      tiles = computeTiles(v, areaW, areaH);
      if (tiles.length === 1) break;
    }
    nPat = Math.max(0, nPat);
    const dimLeft = 12 + nPat * 9, dimBottom = 12 + nPat * 9;
    const overviewScale = Math.min((areaX1 - areaX0) / v.width, (areaY1 - areaY0) / v.height);
    viewPlan.push({ v, W, H, areaX0, areaX1, areaY0, areaY1, candPatterns, nPat, dimLeft, dimBottom, tiles, overviewScale });
  }
  const totalPages = 2 + viewPlan.reduce((a, p) => a + p.tiles.length + (p.tiles.length > 1 ? 1 : 0), 0);
  let pageNo = 0;

  // ========== P1 概览页 ==========
  pageNo++;
  doc.addPage({ size: [A4W * MM, A4H * MM], margin: 0 });
  let sh = new Sheet(doc, A4W, A4H);
  drawFrame(sh);
  sh.text(`${meta.name}　三视图总览`, 12, 16, { size: 6, font: F });
  sh.text(`文件：${meta.source}　　外形尺寸：${meta.sizeText}　　本页为缩略示意，1:1 打印请用后续各视图页`, 12, 23, { size: 3.2, font: F });

  {
    const front = views.find(v => v.key === 'front') || views[0];
    const top = views.find(v => v.key === 'top') || views[0];
    const left = views.find(v => v.key === 'left') || views[0];
    const availW = 176, availH = 132;
    const s = Math.min(availW / (front.width + left.width + 14), availH / (front.height + top.height + 14));
    const baseX = 14, baseY = 32, gap = 12;
    const rowH = Math.max(front.height, left.height) * s;
    const places = {
      front: { ox: baseX, oy: baseY, scale: s },
      top: { ox: baseX, oy: baseY + rowH + gap, scale: s },
      left: { ox: baseX + front.width * s + gap, oy: baseY, scale: s },
    };
    for (const v of views) {
      const pl = places[v.key];
      if (!pl) continue;
      drawView(sh, v, pl);
      sh.text(`${v.name}（${v.width.toFixed(1)}×${v.height.toFixed(1)}）`, pl.ox, pl.oy - 4, { size: 3.2, font: F });
    }
    const viewsBottom = baseY + rowH + gap + top.height * s;
    sh.text('投影方式：第一角（俯视图在主视图下方，左视图在主视图右方）', 14, viewsBottom + 6, { size: 2.8, font: F });

    // 左列：孔位统计
    const stats = [
      ['孔位总数', `${holes.length} 个`],
      ['三视图可见', `${holes.filter(h => h.judge && h.judge.visible).length} 个`],
      ['需翻面 / 另出视图', `${holes.filter(h => h.judge && !h.judge.visible && h.judge.view).length} 个`],
      ['内部不可见（需剖视）', `${holes.filter(h => h.judge && !h.judge.view).length} 个`],
      ['孔距阵列', `${patterns.length} 组`],
    ];
    let sy = viewsBottom + 16;
    sh.text('孔位统计', 14, sy, { size: 4.2, font: F });
    sy += 7.5;
    for (const [k, v] of stats) {
      sh.text(`${k}：${v}`, 14, sy, { size: 3.2, font: F });
      sy += 5.5;
    }

    // 右列：判定说明
    const needFlip = holes.filter(h => h.judge && !h.judge.visible && h.judge.view);
    const needSection = holes.filter(h => h.judge && !h.judge.view);
    const bx = 108;
    let by = viewsBottom + 16;
    sh.text('判定说明', bx, by, { size: 4.2, font: F });
    by += 7.5;
    const bullets = [];
    if (needFlip.length) bullets.push(`需翻面 / 另出视图（${needFlip.length}）：${needFlip.map(h => `${h.label}→${h.judge.viewName}`).join('、')}`);
    if (needSection.length) bullets.push(`三视图不可见（${needSection.length}）：${needSection.map(h => `${h.label}（${h.judge.placement}）`).join('、')}`);
    for (const pt of patterns) {
      bullets.push(`${VIEW_CN[pt.view] || pt.view}孔距：${pt.count} 孔 Φ${pt.diameters.join('/')}，X ${pt.uniformDu !== null ? pt.uniformDu.toFixed(2) + 'mm' : fmtList(pt.du)}，Y ${pt.uniformDv !== null ? pt.uniformDv.toFixed(2) + 'mm' : fmtList(pt.dv)}`);
    }
    bullets.push('底面 / 背面 / 侧面的孔位在三视图中不可见，已逐条判定并单列，必要视图另行出图。');
    for (const b of bullets) {
      let rest = b;
      while (rest.length) {
        const chunk = rest.slice(0, 26);
        rest = rest.slice(26);
        sh.text('· ' + chunk, bx, by, { size: 2.9, font: F });
        by += 4.8;
      }
    }
  }

  // ========== 各视图 1:1 页（超过 A4 自动分块） ==========
  for (const vp of viewPlan) {
    const { v, W, H, areaX0, areaX1, areaY0, areaY1, candPatterns, nPat, dimLeft, dimBottom, tiles, overviewScale } = vp;

    // 超出 A4 的视图：先出一张整件缩略页（标注实际比例 + 分块划分），再出 1:1 分块页
    if (tiles.length > 1) {
      pageNo++;
      const s = Math.min(1, overviewScale);
      doc.addPage({ size: [W * MM, H * MM], margin: 0 });
      sh = new Sheet(doc, W, H);
      drawFrame(sh);
      drawTitleBlock(sh, meta, { name: v.name + '（整件缩略）', scale: `1:${(1 / s).toFixed(2)}`, page: `${pageNo}/${totalPages}` });
      const ox0 = areaX0 + (areaX1 - areaX0 - v.width * s) / 2;
      const oy0 = areaY0 + (areaY1 - areaY0 - v.height * s) / 2;
      const place = { ox: ox0 - v.bbox.minH * s, oy: oy0, scale: s };
      drawView(sh, v, place);
      drawHoleMarkers(sh, v, place, holes);
      // 分块划分线
      const tw = v.width / tiles[0].nCols, th = v.height / tiles[0].nRows;
      for (let c = 1; c < tiles[0].nCols; c++) {
        const x = ox0 + c * tw;
        sh.line(x, oy0, x, oy0 + v.height * s, 0.3, '#c00', [1.5, 1.5]);
      }
      for (let r = 1; r < tiles[0].nRows; r++) {
        const y = oy0 + r * th;
        sh.line(ox0, y, ox0 + v.width * s, y, 0.3, '#c00', [1.5, 1.5]);
      }
      sh.text(`${v.name}　整件缩略　比例 1:${(1 / s).toFixed(2)}（非 1:1，1:1 打印请用后续分块页）`, 16, 12, { size: 3.6, font: F });
      sh.text(`分块划分：${tiles[0].nCols} 列 × ${tiles[0].nRows} 行，红虚线为分块边界`, 16, areaY1 + 4, { size: 3, font: F });
    }

    for (const tile of tiles) {
      pageNo++;
      doc.addPage({ size: [W * MM, H * MM], margin: 0 });
      sh = new Sheet(doc, W, H);
      drawFrame(sh);
      const tileIdx = tile.row * tile.nCols + tile.col + 1;
      const tileNote = tiles.length > 1 ? `（分块 ${tileIdx}/${tiles.length}）` : '';
      drawTitleBlock(sh, meta, { name: v.name + tileNote, scale: '1:1', page: `${pageNo}/${totalPages}` });

      const scale = 1;
      // 单块时在可用区域内居中；多块时保持左上对齐，保证各块之间能拼接
      const areaW = (areaX1 - areaX0) - dimLeft;
      const areaH = (areaY1 - areaY0) - dimBottom;
      const extraX = tiles.length > 1 ? 0 : Math.max(0, (areaW - (tile.x1 - tile.x0) * scale) / 2);
      const extraY = tiles.length > 1 ? 0 : Math.max(0, (areaH - (tile.y1 - tile.y0) * scale) / 2);
      const ox = areaX0 + dimLeft + extraX - (tile.x0 - v.bbox.minH) * scale;
      const oy = areaY0 + extraY - (v.bbox.maxV - tile.y1) * scale;
      const place = { ox, oy, scale };
      const clip = { x0: tile.x0, x1: tile.x1, y0: tile.y0, y1: tile.y1 };

      drawView(sh, v, place, clip);
      drawHoleMarkers(sh, v, place, holes, { clip });

      sh.text(
        `${v.name}　比例 1:1　（图纸横向 ${v.hAxis} / 纵向 ${v.vAxis}）` +
        (tiles.length > 1 ? `　分块 ${tileIdx}/${tiles.length}　本块 ${(tile.x1 - tile.x0).toFixed(1)}×${(tile.y1 - tile.y0).toFixed(1)}mm` : ''),
        16, 12, { size: 3.6, font: F });

      const P = (h, v2) => [ox + (h - v.bbox.minH) * scale, oy + (v.bbox.maxV - v2) * scale];
      const tl = P(tile.x0, tile.y1);
      const br = P(tile.x1, tile.y0);

      // 总体尺寸：宽度标在最后一行，高度标在最左列
      if (tile.row === tile.nRows - 1) {
        const dimY = br[1] + 10;
        dimH(sh, tl[0], br[0], dimY, tiles.length > 1 ? `${(tile.x1 - tile.x0).toFixed(2)}` : `${v.width.toFixed(2)}`);
        sh.line(tl[0], br[1], tl[0], dimY + 1, 0.18);
        sh.line(br[0], br[1], br[0], dimY + 1, 0.18);
      }
      if (tile.col === 0) {
        const dimX = tl[0] - 10;
        dimV(sh, tl[1], br[1], dimX, tiles.length > 1 ? `${(tile.y1 - tile.y0).toFixed(2)}` : `${v.height.toFixed(2)}`);
        sh.line(dimX - 1, tl[1], tl[0], tl[1], 0.18);
        sh.line(dimX - 1, br[1], tl[0], br[1], 0.18);
      }

      // 孔距标注：仅当整组孔位落在同一块内，且标注空间足够
      candPatterns.slice(0, nPat).forEach((pt, idx) => {
        const list = pt.holes.map(id => holes.find(h => h.id === id)).filter(Boolean);
        const us = [...new Set(list.map(h => h.center[0]))].sort((a, b) => a - b);
        const vs = [...new Set(list.map(h => h.center[1]))].sort((a, b) => a - b);
        if (us.length < 2 || vs.length < 2) return;
        if (us[0] < tile.x0 || us[us.length - 1] > tile.x1 || vs[0] < tile.y0 || vs[vs.length - 1] > tile.y1) return;
        const sy2 = br[1] + 19 + idx * 9;
        const sx2 = tl[0] - 19 - idx * 9;
        if (sy2 + 3 > areaY1 || sx2 - 3 < areaX0) return;
        const p0 = P(us[0], vs[0]);
        const p1 = P(us[us.length - 1], vs[0]);
        const p2 = P(us[0], vs[vs.length - 1]);
        dimH(sh, p0[0], p1[0], sy2, `孔距 ${pt.uniformDu.toFixed(2)}`, { size: 2.8 });
        sh.line(p0[0], p0[1], p0[0], sy2 + 1, 0.15);
        sh.line(p1[0], p1[1], p1[0], sy2 + 1, 0.15);
        dimV(sh, p2[1], p0[1], sx2, `孔距 ${pt.uniformDv.toFixed(2)}`, { size: 2.8 });
        sh.line(p2[0], p2[1], sx2 - 1, p2[1], 0.15);
        sh.line(p0[0], p0[1], sx2 - 1, p0[1], 0.15);
      });

      // 分块接缝标记：相邻块用同位置十字线对接
      if (tiles.length > 1) {
        const mid = (a, b) => (a + b) / 2;
        if (tile.col > 0) {
          const x = tl[0];
          sh.line(x, areaY0 - 3, x, areaY0, 0.35);
          sh.line(x - 2, areaY0 - 1.5, x + 2, areaY0 - 1.5, 0.35);
        }
        if (tile.col < tile.nCols - 1) {
          const x = br[0];
          sh.line(x, areaY0 - 3, x, areaY0, 0.35);
          sh.line(x - 2, areaY0 - 1.5, x + 2, areaY0 - 1.5, 0.35);
        }
        if (tile.row > 0) {
          const y = tl[1];
          sh.line(areaX0 - 3, y, areaX0, y, 0.35);
          sh.line(areaX0 - 1.5, y - 2, areaX0 - 1.5, y + 2, 0.35);
        }
        if (tile.row < tile.nRows - 1) {
          const y = br[1];
          sh.line(areaX0 - 3, y, areaX0, y, 0.35);
          sh.line(areaX0 - 1.5, y - 2, areaX0 - 1.5, y + 2, 0.35);
        }
      }
    }
  }

  // ========== 孔位明细表 + 判定说明 ==========
  pageNo++;
  doc.addPage({ size: [A4W * MM, A4H * MM], margin: 0 });
  sh = new Sheet(doc, A4W, A4H);
  drawFrame(sh);
  sh.text(`${meta.name}　孔位明细表（含可见性判定）`, 12, 14, { size: 5.5, font: F });
  sh.text('坐标基准：包围盒最小角点为原点；X/Y/Z 为孔轴线中心坐标；深度为圆柱段轴向长度；孔位编号在各视图页一致。', 12, 20, { size: 2.9, font: F });
  const t = drawHoleTable(sh, holes);

  let yy = t.bottom + 9;
  if (yy < sh.H - 60) {
    const needFlip = holes.filter(h => h.judge && !h.judge.visible && h.judge.view);
    const needSection = holes.filter(h => h.judge && !h.judge.view);
    sh.text('判定说明（完整说明见首页）', 12, yy, { size: 3.8, font: F });
    yy += 6.5;
    const bullets = [];
    if (needFlip.length) bullets.push(`需翻面 / 另出视图的孔位（${needFlip.length} 个）：${needFlip.map(h => `${h.label}（${h.judge.viewName}）`).join('、')} —— 已按对应视图单独出图`);
    if (needSection.length) bullets.push(`三视图完全不可见的内部孔位（${needSection.length} 个）：${needSection.map(h => `${h.label}（${h.judge.placement}）`).join('、')} —— 建议补剖视图`);
    for (const b of bullets) {
      let rest = b;
      while (rest.length) {
        const chunk = rest.slice(0, 58);
        rest = rest.slice(58);
        sh.text('· ' + chunk, 12, yy, { size: 3, font: F });
        yy += 5;
      }
    }
  }

  doc.end();
  return new Promise((resolve, reject) => {
    stream.on('finish', () => resolve(outPath));
    stream.on('error', reject);
  });
}

function fmtList(a) { return a.length ? a.map(x => x.toFixed(2)).join('/') + ' mm' : '—'; }

module.exports = { renderPDF, findFont };
