# 朱雀检测结果示例

两个示例都基于 references/data-schema.json 的结构。示例里的数值是说明用的样例数据，字段名与含义来自朱雀接口的真实响应；渲染真实结果时必须替换成实际返回的值。

## 配方 A：分段高亮检视（interactive）

<mavis-widget
  version="mavis.widget.v1"
  kind="interactive"
  title="朱雀 AIGC 分段检视"
  height="560"
  min-height="400"
  max-height="900"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"三段文本中第 2 段被判为 AI、置信度 87%，第 3 段疑似 AI。","dataSource":"detect_ai_text 返回的 segment_labels 与 labels_ratio","chartType":"table","interactions":[{"id":"rewrite-segment","label":"改写选中分段","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
body { margin: 0; padding: 16px; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.55; }
* { box-sizing: border-box; }
.head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.title { font-size: 18px; font-weight: 500; color: var(--mw-text); }
.sub { font-size: 12px; color: var(--mw-text-muted); }
.legend { display: flex; flex-wrap: wrap; gap: 14px; margin: 10px 0 12px; font-size: 12px; color: var(--mw-text-muted); }
.legend-item { display: flex; align-items: center; gap: 6px; }
.dot { width: 10px; height: 10px; border-radius: 3px; }
.dot.l0 { background: var(--mw-success); }
.dot.l1 { background: var(--mw-danger); }
.dot.l2 { background: var(--mw-warning); }
.controls { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; font-size: 12px; color: var(--mw-text-muted); }
.controls input { accent-color: var(--mw-accent); }
.list { display: grid; gap: 8px; }
.seg { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; width: 100%; text-align: left; padding: 10px 12px; border: 1px solid var(--mw-border); border-radius: 10px; background: var(--mw-surface); color: var(--mw-text); font: inherit; cursor: pointer; }
.seg:hover { background: var(--mw-surface-muted); }
.seg:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.seg.selected { border-color: var(--mw-accent); background: var(--mw-surface-muted); }
.seg-text { font-size: 14px; color: var(--mw-text); }
.seg-meta { font-size: 12px; color: var(--mw-text-muted); white-space: nowrap; }
.track { grid-column: 1 / -1; display: block; height: 6px; border-radius: 6px; background: var(--mw-surface-muted); overflow: hidden; }
.fill { display: block; height: 100%; border-radius: 6px; }
.fill.l0 { background: var(--mw-success); }
.fill.l1 { background: var(--mw-danger); }
.fill.l2 { background: var(--mw-warning); }
.placeholder, .empty { padding: 12px; border: 1px dashed var(--mw-border); border-radius: 10px; font-size: 12px; color: var(--mw-text-muted); }
.inspector { margin-top: 12px; padding: 12px; border: 1px solid var(--mw-border); border-radius: 10px; background: var(--mw-surface); font-size: 13px; color: var(--mw-text); }
.actions { margin-top: 12px; display: flex; gap: 8px; flex-wrap: wrap; }
.btn { font: inherit; font-size: 13px; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text); cursor: pointer; }
.btn:hover:not(:disabled) { background: var(--mw-surface-muted); }
.btn:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
  </mavis-style>
  <mavis-html>
<div class="head">
  <div class="title">朱雀 AIGC 分段检视</div>
  <div class="sub" id="overall">整体占比载入中…</div>
</div>
<div class="legend">
  <span class="legend-item"><span class="dot l0"></span>人工</span>
  <span class="legend-item"><span class="dot l1"></span>AI</span>
  <span class="legend-item"><span class="dot l2"></span>疑似 AI</span>
</div>
<div class="controls">
  <label><input type="checkbox" id="only-suspect"> 只看可疑分段</label>
  <span id="seg-count">0 段</span>
</div>
<div class="list" id="seg-list">
  <div class="placeholder">正在载入分段…</div>
</div>
<div class="inspector" id="inspector" aria-live="polite">未选中分段。</div>
<div class="actions">
  <button type="button" class="btn" data-action="rewrite-segment" disabled>改写选中分段</button>
</div>
  </mavis-html>
  <mavis-data name="summary" type="json">{"status":"success","human":0.62,"ai":0.28,"suspected":0.1,"ratioConfidence":0.38,"softmaxConfidence":0.31,"billedTokens":120}</mavis-data>
  <mavis-data name="segments" type="json">[{"order":1,"label":0,"conf":0.06,"text":"周一下午，我先把需求文档过了一遍。","position":[0,17]},{"order":2,"label":1,"conf":0.87,"text":"综上所述，该方案在可扩展性、可维护性以及团队协作效率方面均展现出显著优势。","position":[18,57]},{"order":3,"label":2,"conf":0.55,"text":"下一步我们将继续推进相关工作。","position":[58,75]}]</mavis-data>
  <mavis-script>
(function () {
  var data = window.__mavisData || {};
  var summary = data['summary'] || {};
  var segments = data['segments'] || [];
  var list = document.getElementById('seg-list');
  var inspector = document.getElementById('inspector');
  var rewriteButton = document.querySelector('[data-action="rewrite-segment"]');
  var filter = document.getElementById('only-suspect');
  var count = document.getElementById('seg-count');
  var overall = document.getElementById('overall');
  var selectedOrder = null;
  var NAMES = { 0: '人工', 1: 'AI', 2: '疑似 AI' };

  function pct(value) {
    return typeof value === 'number' && isFinite(value) ? (value * 100).toFixed(1) + '%' : '--';
  }

  function findSegment(order) {
    for (var i = 0; i < segments.length; i++) {
      if (segments[i].order === order) return segments[i];
    }
    return null;
  }

  function isSuspect(segment) {
    return segment.label === 1 || segment.label === 2;
  }

  function renderOverall() {
    overall.textContent = '整体：人工 ' + pct(summary.human) + ' · AI ' + pct(summary.ai) + ' · 疑似 AI ' + pct(summary.suspected);
  }

  function renderList() {
    var rows = filter.checked ? segments.filter(isSuspect) : segments;
    list.textContent = '';
    if (!rows.length) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = segments.length ? '没有可疑分段。' : '本次结果没有分段数据。';
      list.appendChild(empty);
      count.textContent = '0 段';
      return;
    }
    count.textContent = rows.length + ' 段';
    rows.forEach(function (segment) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'seg' + (selectedOrder === segment.order ? ' selected' : '');

      var text = document.createElement('span');
      text.className = 'seg-text';
      text.textContent = segment.text;

      var meta = document.createElement('span');
      meta.className = 'seg-meta';
      meta.textContent = '第 ' + segment.order + ' 段 · ' + (NAMES[segment.label] || '未知') + ' · ' + pct(segment.conf);

      var track = document.createElement('span');
      track.className = 'track';
      var fill = document.createElement('span');
      fill.className = 'fill l' + segment.label;
      var ratio = typeof segment.conf === 'number' ? Math.max(0, Math.min(1, segment.conf)) : 0;
      fill.style.width = (ratio * 100).toFixed(1) + '%';
      track.appendChild(fill);

      row.appendChild(text);
      row.appendChild(meta);
      row.appendChild(track);
      row.addEventListener('click', function () {
        selectedOrder = selectedOrder === segment.order ? null : segment.order;
        renderList();
        renderInspector();
      });
      list.appendChild(row);
    });
  }

  function renderInspector() {
    var segment = selectedOrder === null ? null : findSegment(selectedOrder);
    if (!segment) {
      inspector.textContent = '未选中分段。';
      rewriteButton.disabled = true;
      return;
    }
    var position = Array.isArray(segment.position) ? segment.position.join('–') : '--';
    inspector.textContent = '第 ' + segment.order + ' 段 · ' + (NAMES[segment.label] || '未知') + ' · 置信度 ' + pct(segment.conf) + ' · 字符区间 ' + position;
    rewriteButton.disabled = false;
  }

  filter.addEventListener('change', function () {
    var segment = selectedOrder === null ? null : findSegment(selectedOrder);
    if (segment && filter.checked && !isSuspect(segment)) selectedOrder = null;
    renderList();
    renderInspector();
  });

  rewriteButton.addEventListener('click', function () {
    var segment = selectedOrder === null ? null : findSegment(selectedOrder);
    if (!segment) return;
    window.mavis.sendPrompt('请改写第 ' + segment.order + ' 段，让它更像人工写作，同时保留原意。', {
      widgetTitle: '朱雀 AIGC 分段检视',
      action: 'rewrite-segment',
      selectedData: { order: segment.order, label: segment.label, conf: segment.conf, text: segment.text, position: segment.position },
      visibleFilters: { onlySuspect: filter.checked },
      userIntent: '改写选中的可疑分段'
    });
  });

  renderOverall();
  renderList();
  renderInspector();
})();
  </mavis-script>
  <mavis-fallback>
分段检视：共 3 段，整体人工 62% / AI 28% / 疑似 AI 10%。

- 第 2 段：AI，置信度 87.0%
- 第 3 段：疑似 AI，置信度 55.0%
- 第 1 段：人工，置信度 6.0%

选中某段后可请求改写该段。
  </mavis-fallback>
</mavis-widget>

## 配方 B：整体占比结论卡（dashboard）

<mavis-widget
  version="mavis.widget.v1"
  kind="dashboard"
  title="朱雀 AIGC 整体结论"
  height="520"
  min-height="400"
  max-height="800"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"整体人工 62%、AI 28%、疑似 AI 10%，本次扣减 120 token。","dataSource":"detect_ai_text 返回的 labels_ratio、ratio_confidence、softmax_confidence 与 makers_models_usage","chartType":"kpi","interactions":[{"id":"explain-result","label":"解释这次结果","capability":"sendPrompt"},{"id":"suggest-action","label":"给出处理建议","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
body { margin: 0; padding: 16px; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.55; }
* { box-sizing: border-box; }
.title { font-size: 18px; font-weight: 500; color: var(--mw-text); margin-bottom: 12px; }
.kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 16px; }
.kpi { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 14px; }
.kpi-label { font-size: 12px; color: var(--mw-text-muted); margin-bottom: 4px; }
.kpi-value { font-size: 24px; font-weight: 700; color: var(--mw-text); }
.card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 16px; margin-bottom: 12px; }
.card-title { font-size: 14px; font-weight: 500; color: var(--mw-text); margin-bottom: 10px; }
.bar { display: flex; height: 18px; border-radius: 6px; overflow: hidden; background: var(--mw-surface-muted); }
.bar-part { height: 100%; }
.bar-part.l0 { background: var(--mw-success); }
.bar-part.l1 { background: var(--mw-danger); }
.bar-part.l2 { background: var(--mw-warning); }
.legend { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 10px; font-size: 12px; color: var(--mw-text-muted); }
.legend-item { display: flex; align-items: center; gap: 6px; }
.dot { width: 10px; height: 10px; border-radius: 3px; }
.dot.l0 { background: var(--mw-success); }
.dot.l1 { background: var(--mw-danger); }
.dot.l2 { background: var(--mw-warning); }
.readout { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 13px; color: var(--mw-text-muted); }
.readout-value { font-size: 14px; font-weight: 500; color: var(--mw-text); font-variant-numeric: tabular-nums; }
.action-bar { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.btn { font: inherit; font-size: 13px; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text); cursor: pointer; }
.btn:hover { background: var(--mw-surface-muted); border-color: var(--mw-accent); color: var(--mw-accent); }
.btn:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
  </mavis-style>
  <mavis-html>
<div class="title">朱雀 AIGC 整体结论</div>
<div class="kpi-row">
  <div class="kpi"><div class="kpi-label">人工</div><div class="kpi-value" id="kpi-human">--</div></div>
  <div class="kpi"><div class="kpi-label">AI</div><div class="kpi-value" id="kpi-ai">--</div></div>
  <div class="kpi"><div class="kpi-label">疑似 AI</div><div class="kpi-value" id="kpi-suspected">--</div></div>
  <div class="kpi"><div class="kpi-label">本次扣减额度</div><div class="kpi-value" id="kpi-billed">--</div></div>
</div>
<div class="card">
  <div class="card-title">内容占比</div>
  <div class="bar" id="ratio-bar">
    <div class="bar-part l0" id="bar-human"></div>
    <div class="bar-part l1" id="bar-ai"></div>
    <div class="bar-part l2" id="bar-suspected"></div>
  </div>
  <div class="legend">
    <span class="legend-item"><span class="dot l0"></span>人工</span>
    <span class="legend-item"><span class="dot l1"></span>AI</span>
    <span class="legend-item"><span class="dot l2"></span>疑似 AI</span>
  </div>
</div>
<div class="card">
  <div class="card-title">整体置信度</div>
  <div class="readout"><span>疑似风险占比</span><span class="readout-value" id="read-ratio">--</span></div>
  <div class="readout"><span>整体置信度</span><span class="readout-value" id="read-softmax">--</span></div>
</div>
<div class="action-bar">
  <button type="button" class="btn" data-action="explain-result">解释这次结果</button>
  <button type="button" class="btn" data-action="suggest-action">给出处理建议</button>
</div>
  </mavis-html>
  <mavis-data name="summary" type="json">{"status":"success","human":0.62,"ai":0.28,"suspected":0.1,"ratioConfidence":0.38,"softmaxConfidence":0.31,"billedTokens":120,"modelTokens":180}</mavis-data>
  <mavis-script>
(function () {
  var summary = (window.__mavisData || {})['summary'] || {};

  function pct(value) {
    return typeof value === 'number' && isFinite(value) ? (value * 100).toFixed(1) + '%' : '--';
  }

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function setWidth(id, value) {
    var el = document.getElementById(id);
    if (!el) return;
    var ratio = typeof value === 'number' && isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    el.style.width = (ratio * 100).toFixed(1) + '%';
  }

  setText('kpi-human', pct(summary.human));
  setText('kpi-ai', pct(summary.ai));
  setText('kpi-suspected', pct(summary.suspected));
  setText('kpi-billed', typeof summary.billedTokens === 'number' ? String(summary.billedTokens) : '--');
  setText('read-ratio', pct(summary.ratioConfidence));
  setText('read-softmax', pct(summary.softmaxConfidence));
  setWidth('bar-human', summary.human);
  setWidth('bar-ai', summary.ai);
  setWidth('bar-suspected', summary.suspected);

  document.querySelector('[data-action="explain-result"]').addEventListener('click', function () {
    window.mavis.sendPrompt('解释这次朱雀检测结果的含义，以及这些置信度能说明什么、不能说明什么。', {
      widgetTitle: '朱雀 AIGC 整体结论',
      action: 'explain-result',
      selectedData: {
        human: summary.human,
        ai: summary.ai,
        suspected: summary.suspected,
        ratioConfidence: summary.ratioConfidence,
        softmaxConfidence: summary.softmaxConfidence
      },
      visibleFilters: {},
      userIntent: '解释本次检测结果'
    });
  });

  document.querySelector('[data-action="suggest-action"]').addEventListener('click', function () {
    window.mavis.sendPrompt('根据这次检测的占比与额度消耗，给出下一步处理建议。', {
      widgetTitle: '朱雀 AIGC 整体结论',
      action: 'suggest-action',
      selectedData: {
        human: summary.human,
        ai: summary.ai,
        suspected: summary.suspected,
        billedTokens: summary.billedTokens
      },
      visibleFilters: {},
      userIntent: '给出后续处理建议'
    });
  });
})();
  </mavis-script>
  <mavis-fallback>
整体结论：人工 62% / AI 28% / 疑似 AI 10%。

- 疑似风险占比：38.0%
- 整体置信度：31.0%
- 本次扣减 Makers 额度：120 token

这是模型判断而非定论，置信度高不等于证据。
  </mavis-fallback>
</mavis-widget>
