# Examples

One complete, valid Widget built from the print-fit checker recipe, grounded in the
shape in `references/data-schema.json`.

Every value below comes from a real figure specification produced by the `reid-figure`
business flow: a ReID dual-branch pipeline laid out on a 7.0 × 3.6 in canvas with six
blocks whose labels are all 9 pt and whose borders are all 1 pt.

Note on the renderer: this recipe is `kind="interactive"`, and the Host does not inject
Chart.js for that kind — `new Chart(...)` would throw. The example therefore uses CSS
and inline SVG only, and it deliberately does not present the six blocks as a data
series: the result is a parameter readout plus a threshold checklist, not a chart of
comparable points.

<mavis-widget
  version="mavis.widget.v1"
  kind="interactive"
  title="ReID 插图印刷适配检查"
  height="420"
  min-height="320"
  max-height="620"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"该图在 IEEE 单栏缩放后成品字号仅 4.5 pt，低于 6 pt 可读下限；把最小标签字号提到 12 pt 即可通过。","dataSource":"reid-figure 业务流产出的图规格（reid_pipeline_demo，6 个块，画布 7.0×3.6 in）","chartType":"kpi","conversationLanguage":"zh","datasetShape":{"rows":6,"dimensions":["figure.blocks[].id","targets[].id"],"measures":["font_size_pt","stroke_width_pt","width_in","height_in"]},"interactions":[{"id":"render-with-current-parameters","label":"按当前参数渲染这张图","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
.pf{background:var(--mw-bg);color:var(--mw-text);font-size:14px;line-height:1.5;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.pf-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.pf-title{font-size:15px;font-weight:500;color:var(--mw-text)}
.pf-sub{font-size:12px;color:var(--mw-text-muted)}
.pf-note{font-size:12px;color:var(--mw-text-subtle);margin-top:4px}
.pf-controls{display:flex;gap:18px;flex-wrap:wrap;align-items:flex-end;margin-top:14px}
.pf-ctl{display:flex;flex-direction:column;gap:6px}
.pf-label{font-size:12px;color:var(--mw-text-muted)}
.pf-seg{display:flex;border:1px solid var(--mw-border);border-radius:8px;overflow:hidden}
.pf-seg-btn{padding:6px 12px;font:inherit;font-size:13px;border:0;background:var(--mw-surface);color:var(--mw-text-muted);cursor:pointer}
.pf-seg-btn[aria-pressed="true"]{background:var(--mw-accent);color:var(--mw-bg)}
.pf-seg-btn:focus-visible{outline:2px solid var(--mw-accent);outline-offset:-2px}
.pf-range{width:170px;accent-color:var(--mw-accent)}
.pf-val{font-size:13px;color:var(--mw-text);min-width:64px}
.pf-readouts{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:14px}
.pf-ro{background:var(--mw-surface);border:1px solid var(--mw-border);border-radius:10px;padding:10px 12px}
.pf-ro-label{font-size:12px;color:var(--mw-text-muted)}
.pf-ro-value{font-size:22px;font-weight:700;color:var(--mw-text);margin-top:2px}
.pf-ro-sub{font-size:11px;color:var(--mw-text-subtle);margin-top:2px}
.pf-verdict{margin-top:12px;padding:10px 12px;border-radius:10px;border:1px solid var(--mw-border);font-size:13px;color:var(--mw-text)}
.pf-verdict.ok{border-color:var(--mw-success)}
.pf-verdict.bad{border-color:var(--mw-danger)}
.pf-checks{margin-top:10px;display:grid;gap:6px}
.pf-check{display:flex;align-items:baseline;gap:10px;font-size:13px;color:var(--mw-text-muted)}
.pf-mark{font-weight:500;font-size:12px;min-width:38px}
.pf-mark.ok{color:var(--mw-success)}
.pf-mark.bad{color:var(--mw-danger)}
.pf-mark.na{color:var(--mw-text-subtle)}
.pf-actions{display:flex;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--mw-border)}
.pf-btn{padding:7px 14px;font:inherit;font-size:13px;border-radius:8px;border:1px solid var(--mw-border);background:var(--mw-surface);color:var(--mw-text);cursor:pointer}
.pf-btn:hover{border-color:var(--mw-accent);color:var(--mw-accent)}
.pf-btn:focus-visible{outline:2px solid var(--mw-accent);outline-offset:2px}
.pf-btn-primary{background:var(--mw-accent);color:var(--mw-bg);border-color:var(--mw-accent)}
  </mavis-style>
  <mavis-html>
<div class="pf">
  <div class="pf-head">
    <span class="pf-title" id="pf-title">ReID 双分支管线图</span>
    <span class="pf-sub" id="pf-sub">画布 7.00 × 3.60 in · 6 个块 · 最小标签 9 pt</span>
  </div>
  <div class="pf-note" id="pf-note">六块标签字号一致；作者原画布 7.0 in 宽。</div>
  <div class="pf-controls">
    <div class="pf-ctl">
      <span class="pf-label" id="pf-target-label">投稿栏宽</span>
      <div class="pf-seg" role="group" aria-labelledby="pf-target-label">
        <button type="button" class="pf-seg-btn" data-target-id="ieee-single" aria-pressed="true">IEEE 单栏 3.5 in</button>
        <button type="button" class="pf-seg-btn" data-target-id="ieee-double" aria-pressed="false">IEEE 双栏 7.0 in</button>
      </div>
    </div>
    <div class="pf-ctl">
      <label class="pf-label" for="pf-font">最小标签字号</label>
      <input type="range" class="pf-range" id="pf-font" min="7" max="14" step="0.5" value="9">
      <span class="pf-val" id="pf-font-out">9.0 pt</span>
    </div>
    <div class="pf-ctl">
      <label class="pf-label" for="pf-canvas">画布宽度</label>
      <input type="range" class="pf-range" id="pf-canvas" min="3" max="9" step="0.5" value="7">
      <span class="pf-val" id="pf-canvas-out">7.0 in</span>
    </div>
  </div>
  <div class="pf-readouts">
    <div class="pf-ro">
      <div class="pf-ro-label">缩放系数</div>
      <div class="pf-ro-value" id="pf-scale">0.50×</div>
      <div class="pf-ro-sub" id="pf-scale-sub">7.00 → 3.50 in</div>
    </div>
    <div class="pf-ro">
      <div class="pf-ro-label">成品字号</div>
      <div class="pf-ro-value" id="pf-font-ro">4.50 pt</div>
      <div class="pf-ro-sub" id="pf-font-sub">下限 6.00 pt</div>
    </div>
    <div class="pf-ro">
      <div class="pf-ro-label">成品线宽</div>
      <div class="pf-ro-value" id="pf-line-ro">0.50 pt</div>
      <div class="pf-ro-sub" id="pf-line-sub">下限 0.50 pt</div>
    </div>
    <div class="pf-ro">
      <div class="pf-ro-label">成品高度</div>
      <div class="pf-ro-value" id="pf-height-ro">1.80 in</div>
      <div class="pf-ro-sub" id="pf-height-sub">页面上限 9.00 in</div>
    </div>
  </div>
  <div class="pf-verdict bad" id="pf-verdict" role="status" aria-live="polite">不达标：缩到 IEEE 单栏后成品字号只有 4.50 pt，低于 6 pt 可读下限。把最小标签字号提到 12.0 pt 即可通过。</div>
  <div class="pf-checks">
    <div class="pf-check"><span class="pf-mark bad" id="pf-mark-font">未达标</span><span class="pf-check-text" id="pf-check-font">字号 4.50 pt 低于 6.00 pt 下限</span></div>
    <div class="pf-check"><span class="pf-mark ok" id="pf-mark-line">达标</span><span class="pf-check-text" id="pf-check-line">线宽 0.50 pt 不低于 0.50 pt 下限</span></div>
    <div class="pf-check"><span class="pf-mark ok" id="pf-mark-height">达标</span><span class="pf-check-text" id="pf-check-height">高度 1.80 in 不超过 9.00 in 页面上限</span></div>
  </div>
  <div class="pf-actions">
    <button type="button" class="pf-btn pf-btn-primary" data-action="render-with-current-parameters">按当前参数渲染这张图</button>
  </div>
</div>
  </mavis-html>
  <mavis-data name="main" type="json">{"figure":{"id":"reid_pipeline_demo","title":"ReID 双分支管线图","canvas":{"width_in":7,"height_in":3.6},"blocks":[{"id":"img","label":"Input 128x256","style":{"font_size_pt":9,"stroke_width_pt":1}},{"id":"bb","label":"Backbone ResNet-50","style":{"font_size_pt":9,"stroke_width_pt":1}},{"id":"neck","label":"GeM Pooling","style":{"font_size_pt":9,"stroke_width_pt":1}},{"id":"cls","label":"ID Head","style":{"font_size_pt":9,"stroke_width_pt":1}},{"id":"met","label":"Metric Head BNNeck","style":{"font_size_pt":9,"stroke_width_pt":1}},{"id":"loss","label":"Loss CE + Triplet","style":{"font_size_pt":9,"stroke_width_pt":1}}]},"targets":[{"id":"ieee-single","label":"IEEE 单栏","width_in":3.5,"max_height_in":9},{"id":"ieee-double","label":"IEEE 双栏","width_in":7,"max_height_in":9}],"thresholds":{"min_font_pt":6,"min_line_pt":0.5},"notes":["六块标签字号一致；作者原画布 7.0 in 宽。"]}</mavis-data>
  <mavis-script>
(function () {
  var data = (window.__mavisData || {})['main'] || {};
  var fig = data.figure || {};
  var canvas = fig.canvas || {};
  var blocks = fig.blocks || [];
  var targets = data.targets || [];
  var thresholds = data.thresholds || {};
  var notes = data.notes || [];

  function minOf(list, pick) {
    var out = null;
    list.forEach(function (item) {
      var value = pick(item);
      if (typeof value === 'number' && isFinite(value)) {
        if (out === null || value < out) out = value;
      }
    });
    return out;
  }

  var specFontPt = minOf(blocks, function (b) { return b.style && b.style.font_size_pt; });
  var specLinePt = minOf(blocks, function (b) { return b.style && b.style.stroke_width_pt; });

  var state = {
    targetId: targets.length ? targets[0].id : null,
    baseFontPt: specFontPt !== null ? specFontPt : 9,
    canvasWidthIn: canvas.width_in || 7
  };

  var el = {
    title: document.getElementById('pf-title'),
    sub: document.getElementById('pf-sub'),
    note: document.getElementById('pf-note'),
    fontOut: document.getElementById('pf-font-out'),
    canvasOut: document.getElementById('pf-canvas-out'),
    scale: document.getElementById('pf-scale'),
    scaleSub: document.getElementById('pf-scale-sub'),
    fontRo: document.getElementById('pf-font-ro'),
    fontSub: document.getElementById('pf-font-sub'),
    lineRo: document.getElementById('pf-line-ro'),
    lineSub: document.getElementById('pf-line-sub'),
    heightRo: document.getElementById('pf-height-ro'),
    heightSub: document.getElementById('pf-height-sub'),
    verdict: document.getElementById('pf-verdict'),
    markFont: document.getElementById('pf-mark-font'),
    checkFont: document.getElementById('pf-check-font'),
    markLine: document.getElementById('pf-mark-line'),
    checkLine: document.getElementById('pf-check-line'),
    markHeight: document.getElementById('pf-mark-height'),
    checkHeight: document.getElementById('pf-check-height')
  };

  function fmt(value, digits) {
    return Number(value).toFixed(digits === undefined ? 2 : digits);
  }
  function fmtIn(value) {
    return String(parseFloat(Number(value).toFixed(2)));
  }
  function currentTarget() {
    for (var i = 0; i < targets.length; i += 1) {
      if (targets[i].id === state.targetId) return targets[i];
    }
    return null;
  }
  function setMark(node, status) {
    node.className = 'pf-mark ' + status;
    node.textContent = status === 'ok' ? '达标' : (status === 'bad' ? '未达标' : '不适用');
  }

  function recompute() {
    var target = currentTarget();
    if (!target) {
      el.verdict.className = 'pf-verdict';
      el.verdict.textContent = '没有可用的投稿栏宽，无法检查印刷适配。';
      return null;
    }
    var scale = target.width_in / state.canvasWidthIn;
    var printedFont = state.baseFontPt * scale;
    var printedLine = specLinePt === null ? null : specLinePt * scale;
    var printedHeight = (canvas.height_in || 0) * scale;
    var fontOk = printedFont >= thresholds.min_font_pt;
    var lineOk = printedLine === null ? null : printedLine >= thresholds.min_line_pt;
    var heightOk = target.max_height_in ? printedHeight <= target.max_height_in : null;

    el.fontOut.textContent = fmt(state.baseFontPt, 1) + ' pt';
    el.canvasOut.textContent = fmtIn(state.canvasWidthIn) + ' in';
    el.scale.textContent = fmt(scale) + '×';
    el.scaleSub.textContent = fmtIn(state.canvasWidthIn) + ' → ' + fmtIn(target.width_in) + ' in';
    el.fontRo.textContent = fmt(printedFont) + ' pt';
    el.fontSub.textContent = '下限 ' + fmt(thresholds.min_font_pt) + ' pt';
    el.lineRo.textContent = printedLine === null ? '--' : fmt(printedLine) + ' pt';
    el.lineSub.textContent = '下限 ' + fmt(thresholds.min_line_pt) + ' pt';
    el.heightRo.textContent = fmt(printedHeight) + ' in';
    el.heightSub.textContent = target.max_height_in ? '页面上限 ' + fmt(target.max_height_in) + ' in' : '无页面上限';

    setMark(el.markFont, fontOk ? 'ok' : 'bad');
    el.checkFont.textContent = '字号 ' + fmt(printedFont) + ' pt ' + (fontOk ? '不低于 ' : '低于 ') + fmt(thresholds.min_font_pt) + ' pt 下限';
    setMark(el.markLine, lineOk === null ? 'na' : (lineOk ? 'ok' : 'bad'));
    el.checkLine.textContent = lineOk === null ? '该图没有边框，不适用线宽检查' : ('线宽 ' + fmt(printedLine) + ' pt ' + (lineOk ? '不低于 ' : '低于 ') + fmt(thresholds.min_line_pt) + ' pt 下限');
    setMark(el.markHeight, heightOk === null ? 'na' : (heightOk ? 'ok' : 'bad'));
    el.checkHeight.textContent = heightOk === null ? '该栏宽未设页面上限，不适用高度检查' : ('高度 ' + fmt(printedHeight) + ' in ' + (heightOk ? '不超过 ' : '超过 ') + fmt(target.max_height_in) + ' in 页面上限');

    var failed = [];
    if (!fontOk) failed.push('成品字号 ' + fmt(printedFont) + ' pt 低于 ' + fmt(thresholds.min_font_pt) + ' pt 下限');
    if (lineOk === false) failed.push('成品线宽 ' + fmt(printedLine) + ' pt 低于 ' + fmt(thresholds.min_line_pt) + ' pt 下限');
    if (heightOk === false) failed.push('成品高度 ' + fmt(printedHeight) + ' in 超过 ' + fmt(target.max_height_in) + ' in 页面上限');

    if (failed.length === 0) {
      el.verdict.className = 'pf-verdict ok';
      el.verdict.textContent = '达标：缩到' + target.label + '（' + fmtIn(target.width_in) + ' in）后各项阈值均满足。';
    } else {
      var needFont = thresholds.min_font_pt / scale;
      var hint = !fontOk ? '把最小标签字号提到 ' + fmt(needFont, 1) + ' pt 即可通过字号检查。' : '';
      el.verdict.className = 'pf-verdict bad';
      el.verdict.textContent = '不达标：' + failed.join('；') + '。' + hint;
    }

    return { target: target, scale: scale, printedFont: printedFont, printedLine: printedLine, printedHeight: printedHeight, ok: failed.length === 0 };
  }

  var segButtons = Array.prototype.slice.call(document.querySelectorAll('[data-target-id]'));
  segButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      state.targetId = button.getAttribute('data-target-id');
      segButtons.forEach(function (other) {
        other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
      });
      recompute();
    });
  });

  var fontRange = document.getElementById('pf-font');
  fontRange.addEventListener('input', function () {
    state.baseFontPt = parseFloat(fontRange.value);
    recompute();
  });

  var canvasRange = document.getElementById('pf-canvas');
  canvasRange.addEventListener('input', function () {
    state.canvasWidthIn = parseFloat(canvasRange.value);
    recompute();
  });

  el.title.textContent = fig.title || fig.id || '未命名图';
  el.sub.textContent = '画布 ' + fmtIn(canvas.width_in) + ' × ' + fmtIn(canvas.height_in) + ' in · ' + blocks.length + ' 个块 · 最小标签 ' + (specFontPt === null ? '--' : fmt(specFontPt, 1) + ' pt');
  el.note.textContent = notes.join(' ');

  var renderButton = document.querySelector('[data-action="render-with-current-parameters"]');
  renderButton.addEventListener('click', function () {
    var result = recompute();
    var target = result ? result.target : currentTarget();
    window.mavis.sendPrompt('请按当前印刷适配参数渲染这张图：目标栏宽「' + (target ? target.label : '') + '」，画布宽度 ' + fmtIn(state.canvasWidthIn) + ' in，最小标签字号 ' + fmt(state.baseFontPt, 1) + ' pt。', {
      widgetTitle: 'ReID 插图印刷适配检查',
      action: 'render-with-current-parameters',
      selectedData: {
        figureId: fig.id || null,
        targetId: target ? target.id : null,
        targetWidthIn: target ? target.width_in : null,
        canvasWidthIn: state.canvasWidthIn,
        baseFontPt: state.baseFontPt,
        printedFontPt: result ? Number(result.printedFont.toFixed(2)) : null,
        printedLinePt: result && result.printedLine !== null ? Number(result.printedLine.toFixed(2)) : null,
        verdict: result ? (result.ok ? 'pass' : 'fail') : 'unknown'
      },
      visibleFilters: { targetId: target ? target.id : null },
      userIntent: '按当前印刷适配参数渲染这张图'
    });
  });

  recompute();
})();
  </mavis-script>
  <mavis-fallback>
### 印刷适配检查结果

图：reid_pipeline_demo（ReID 双分支管线图），画布 7.00 × 3.60 in，6 个块，最小标签字号 9.0 pt。

当前选择：IEEE 单栏（3.5 in）。缩放系数 0.50×。

- 成品字号：4.50 pt（下限 6.00 pt）——未达标
- 成品线宽：0.50 pt（下限 0.50 pt）——达标
- 成品高度：1.80 in（页面上限 9.00 in）——达标

结论：不达标。缩到 IEEE 单栏后成品字号只有 4.50 pt，低于 6 pt 可读下限。把最小标签字号提到 12.0 pt 即可通过字号检查。
  </mavis-fallback>
</mavis-widget>
