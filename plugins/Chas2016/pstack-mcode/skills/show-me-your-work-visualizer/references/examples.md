# Examples

## Representative dashboard: 7-row trail, 5 phases, 2 missing-evidence rows

Fictional sample data shaped exactly like `data-schema.json`. Distinct phases: frame, harness, widget, verify, ship = 5 comparable categories, so the phase distribution uses CSS bars and the Widget does not call `new Chart(...)`. If a trail has 6 or more distinct phases, switch the phase card to Chart.js per `widget-patterns.md` and keep the rest of the layout.

The script below loads `window.__mavisData['trail']`, recomputes `hasEvidence` and counts from `rows`, renders the table and inspector with `textContent`, and binds three sendPrompt actions whose `action` ids match `mavis-meta.interactions`.

```html
<mavis-widget version="mavis.widget.v1" kind="dashboard" title="决策审计看板 · decisions.tsv" height="820" min-height="560" max-height="1200" streaming="html-first" capabilities="resize,sendPrompt" theme="app" token-set="mavis.semantic.v1">
<mavis-meta type="json">{"summary":"决策审计看板：7 条决策、5 个阶段、2 条缺证据。","dataSource":"decisions.tsv（show-me-your-work 决策记录，7 行）","chartType":"dashboard","datasetShape":{"rows":7,"dimensions":["phase","result"],"measures":["phaseCount","missingEvidenceCount"]},"conversationLanguage":"zh","interactions":[{"id":"follow-up-row","label":"追问这条决策","capability":"sendPrompt"},{"id":"follow-up-missing","label":"核查全部缺证据行","capability":"sendPrompt"},{"id":"follow-up-phase","label":"复核所选阶段","capability":"sendPrompt"}]}</mavis-meta>
<mavis-style>
*{box-sizing:border-box}
body{margin:0;padding:16px;background:var(--mw-bg);color:var(--mw-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5}
.wrap{display:flex;flex-direction:column;gap:12px}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.title{font-size:18px;font-weight:500;color:var(--mw-text)}
.sub{font-size:12px;color:var(--mw-text-muted);margin-top:2px}
.tag{font-size:12px;color:var(--mw-text-muted);border:1px solid var(--mw-border);border-radius:999px;padding:2px 10px;background:var(--mw-surface)}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.kpi{background:var(--mw-surface);border:1px solid var(--mw-border);border-radius:10px;padding:12px 14px}
.kpi-label{font-size:12px;color:var(--mw-text-muted)}
.kpi-value{font-size:24px;font-weight:500;color:var(--mw-text);margin-top:2px;font-variant-numeric:tabular-nums}
.alert{color:var(--mw-warning)}
.card{background:var(--mw-surface);border:1px solid var(--mw-border);border-radius:10px;padding:14px}
.card-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.card-title{font-size:14px;font-weight:500;color:var(--mw-text)}
.card-note{font-size:12px;color:var(--mw-text-muted)}
.phases{display:flex;flex-direction:column;gap:6px}
.bar-row{display:grid;grid-template-columns:88px 1fr 48px;gap:10px;align-items:center}
.bar-label{font-size:12px;color:var(--mw-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar-track{height:14px;background:var(--mw-surface-muted);border-radius:6px;overflow:hidden}
.bar-fill{height:100%;background:var(--mw-chart-1);border-radius:6px}
.bar-val{font-size:12px;color:var(--mw-text);text-align:right;font-variant-numeric:tabular-nums}
.filters{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fchip{padding:5px 10px;border-radius:8px;border:1px solid var(--mw-border);background:var(--mw-surface);color:var(--mw-text-muted);font:inherit;font-size:12px;cursor:pointer}
.fchip:hover{background:var(--mw-surface-muted)}
.fchip.active{border-color:var(--mw-accent);color:var(--mw-accent)}
.fchip:focus-visible,.btn:focus-visible,.tbl tbody tr:focus-visible,select:focus-visible{outline:2px solid var(--mw-accent);outline-offset:2px}
.fsel{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--mw-text-muted)}
select{font:inherit;font-size:12px;padding:4px 6px;border-radius:8px;border:1px solid var(--mw-border);background:var(--mw-surface);color:var(--mw-text)}
.table-scroll{overflow-x:auto}
.tbl{width:100%;border-collapse:collapse}
.tbl th{padding:8px 10px;text-align:left;font-size:12px;font-weight:500;color:var(--mw-text-muted);background:var(--mw-surface-muted);border-bottom:1px solid var(--mw-border);white-space:nowrap}
.tbl td{padding:9px 10px;border-bottom:1px solid var(--mw-border);font-size:13px;vertical-align:top}
.tbl tbody tr:last-child td{border-bottom:none}
.tbl tbody tr{cursor:pointer}
.tbl tbody tr:hover td{background:var(--mw-surface-muted)}
.tbl tbody tr.selected td{background:var(--mw-surface-muted)}
.tbl tbody tr.selected td:first-child{color:var(--mw-accent);font-weight:500}
.mono{font-family:"JetBrains Mono",monospace;font-size:12px;color:var(--mw-text-muted);white-space:nowrap}
.st{white-space:nowrap}
.warn-text{color:var(--mw-warning)}
.empty{padding:16px;text-align:center;color:var(--mw-text-muted);font-size:13px}
.empty[hidden]{display:none}
.insp-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px 14px}
.f-label{font-size:12px;color:var(--mw-text-muted);margin-bottom:2px}
.f-text{font-size:13px;color:var(--mw-text);overflow-wrap:anywhere}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid var(--mw-border)}
.btn{padding:7px 12px;border-radius:8px;border:1px solid var(--mw-border);background:var(--mw-surface);color:var(--mw-text);font:inherit;font-size:13px;font-weight:500;cursor:pointer}
.btn:hover{background:var(--mw-surface-muted)}
.btn.primary{background:var(--mw-accent);border-color:var(--mw-accent);color:var(--mw-bg)}
.btn:disabled{background:var(--mw-surface-muted);border-color:var(--mw-border);color:var(--mw-text-subtle);cursor:not-allowed}
@media (max-width:560px){.kpis{grid-template-columns:1fr}.insp-grid{grid-template-columns:1fr}}
</mavis-style>
<mavis-html>
<div class="wrap">
  <header class="head">
    <div>
      <div class="title">决策审计看板</div>
      <div class="sub" id="provenance">来源：decisions.tsv · 加载中</div>
    </div>
    <span class="tag">show-me-your-work</span>
  </header>
  <section class="kpis" aria-label="概览指标">
    <div class="kpi">
      <div class="kpi-label">决策条数</div>
      <div class="kpi-value" id="kpi-total">--</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">阶段数</div>
      <div class="kpi-value" id="kpi-phases">--</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">缺证据条数</div>
      <div class="kpi-value" id="kpi-missing">--</div>
    </div>
  </section>
  <section class="card">
    <div class="card-head">
      <div class="card-title">各阶段决策条数</div>
      <span class="card-note">按首次出现顺序</span>
    </div>
    <div class="phases" id="phase-bars"></div>
  </section>
  <section class="card">
    <div class="card-head">
      <div class="card-title">决策记录</div>
      <div class="filters" role="group" aria-label="筛选决策记录">
        <button type="button" class="fchip active" data-filter="all" aria-pressed="true">全部</button>
        <button type="button" class="fchip" data-filter="missing" aria-pressed="false">只看缺证据</button>
        <label class="fsel"><span>阶段</span><select id="phase-filter"><option value="all">全部阶段</option></select></label>
      </div>
    </div>
    <div class="table-scroll">
      <table class="tbl">
        <thead>
          <tr><th>时间</th><th>阶段</th><th>决策</th><th>结果</th></tr>
        </thead>
        <tbody id="trail-body"></tbody>
      </table>
    </div>
    <div class="empty" id="empty-state" hidden>没有符合当前筛选的决策行。</div>
  </section>
  <section class="card inspector" aria-live="polite">
    <div class="card-head">
      <div class="card-title">所选决策</div>
      <span class="card-note" id="insp-status">先选择一行</span>
    </div>
    <div class="insp-grid">
      <div><div class="f-label">决策</div><div class="f-text" id="insp-decision">--</div></div>
      <div><div class="f-label">原因</div><div class="f-text" id="insp-why">--</div></div>
      <div><div class="f-label">证据</div><div class="f-text" id="insp-evidence">--</div></div>
      <div><div class="f-label">结果</div><div class="f-text" id="insp-result">--</div></div>
    </div>
    <div class="actions">
      <button type="button" class="btn primary" id="btn-row">追问这条决策</button>
      <button type="button" class="btn" id="btn-missing">核查全部缺证据行</button>
      <button type="button" class="btn" id="btn-phase">复核所选阶段</button>
    </div>
  </section>
</div>
</mavis-html>
<mavis-data name="trail" type="json">{"logPath":"decisions.tsv","format":"tsv","columns":["ts","phase","decision","why","evidence","result"],"rowCount":7,"rows":[{"rowId":"r1","ts":"2026-05-24T09:02:00Z","phase":"frame","decision":"先数清工作量：约 100 个组件、75 小时","why":"开始长时间运行前先知道规模","evidence":"commit 3a9f1c2","result":"发现 5 项需先处理","hasEvidence":true},{"rowId":"r2","ts":"2026-05-24T09:40:00Z","phase":"harness","decision":"改之前先给旧版截图留基线","why":"改完能对比新旧并发现视觉变化","evidence":"scripts/snapshot.sh, baseline/","result":"保存 120 张参考截图","hasEvidence":true},{"rowId":"r3","ts":"2026-05-24T11:15:00Z","phase":"widget","decision":"迁移组件样式，外观保持不变","why":"保持改动小、结果一致","evidence":"commit 7c21e0a, pixel-diff 0","result":"外观一致，测试通过","hasEvidence":true},{"rowId":"r4","ts":"2026-05-24T12:30:00Z","phase":"widget","decision":"丢弃一名助手的产出，因为截图是空白的","why":"检查真实文件而不是相信它的总结","evidence":"worktree reset","result":"已回退，下次收紧指令","hasEvidence":true},{"rowId":"r5","ts":"2026-05-24T14:05:00Z","phase":"verify","decision":"重跑视觉回归并对比基线","why":"确认回退没有引入新差异","evidence":"","result":"INCONCLUSIVE","hasEvidence":false},{"rowId":"r6","ts":"2026-05-24T15:20:00Z","phase":"verify","decision":"补齐 120 张截图的重跑记录","why":"证据不能只是一句结论","evidence":"artifacts/verify-120.log","result":"pixel-diff 0","hasEvidence":true},{"rowId":"r7","ts":"2026-05-24T16:10:00Z","phase":"ship","decision":"整理提交并请独立审查者复核","why":"交付前要有一份可追的证据链","evidence":"-","result":"open","hasEvidence":false}]}</mavis-data>
<mavis-script>
(function () {
  var T = window.__mavisData['trail'];
  function hasEvidence(v) {
    var s = (v || '').trim();
    return s !== '' && s !== '-' && s !== '—';
  }
  var rows = T.rows.map(function (r) {
    var c = {};
    for (var k in r) { if (Object.prototype.hasOwnProperty.call(r, k)) c[k] = r[k]; }
    return c;
  });
  rows.forEach(function (r) { r.hasEvidence = hasEvidence(r.evidence); });
  var missingCount = rows.filter(function (r) { return !r.hasEvidence; }).length;
  var phases = [];
  rows.forEach(function (r) { if (phases.indexOf(r.phase) < 0) phases.push(r.phase); });
  var phaseCounts = phases.map(function (p) {
    return { phase: p, count: rows.filter(function (r) { return r.phase === p; }).length };
  });
  var el = function (id) { return document.getElementById(id); };
  el('provenance').textContent = '来源：' + T.logPath + ' · ' + rows.length + ' 条决策 · ' + phases.length + ' 个阶段';
  el('kpi-total').textContent = rows.length + ' 条';
  el('kpi-phases').textContent = phases.length + ' 个';
  el('kpi-missing').textContent = missingCount + ' 条';
  el('kpi-missing').classList.toggle('alert', missingCount > 0);
  var bars = el('phase-bars');
  bars.textContent = '';
  var maxCount = phaseCounts.reduce(function (m, x) { return Math.max(m, x.count); }, 0) || 1;
  phaseCounts.forEach(function (pc) {
    var row = document.createElement('div');
    row.className = 'bar-row';
    var lab = document.createElement('span');
    lab.className = 'bar-label';
    lab.textContent = pc.phase;
    var track = document.createElement('div');
    track.className = 'bar-track';
    var fill = document.createElement('div');
    fill.className = 'bar-fill';
    fill.style.width = Math.round(pc.count / maxCount * 100) + '%';
    track.appendChild(fill);
    var val = document.createElement('span');
    val.className = 'bar-val';
    val.textContent = pc.count + ' 条';
    row.appendChild(lab);
    row.appendChild(track);
    row.appendChild(val);
    bars.appendChild(row);
  });
  var sel = el('phase-filter');
  phases.forEach(function (p) {
    var opt = document.createElement('option');
    opt.value = p;
    opt.textContent = p;
    sel.appendChild(opt);
  });
  var filterMissing = false;
  var phaseFilter = 'all';
  var selectedId = null;
  var firstMissing = rows.filter(function (r) { return !r.hasEvidence; })[0];
  var initial = firstMissing || rows[0] || null;
  if (initial) selectedId = initial.rowId;
  function findRow(id) {
    for (var i = 0; i < rows.length; i++) { if (rows[i].rowId === id) return rows[i]; }
    return null;
  }
  function visibleRows() {
    return rows.filter(function (r) {
      if (filterMissing && r.hasEvidence) return false;
      if (phaseFilter !== 'all' && r.phase !== phaseFilter) return false;
      return true;
    });
  }
  function renderInspector() {
    var r = findRow(selectedId);
    if (!r) {
      el('insp-decision').textContent = '当前筛选下未选中决策行';
      el('insp-why').textContent = '—';
      el('insp-evidence').textContent = '—';
      el('insp-result').textContent = '—';
      el('insp-status').textContent = '先选择一行';
      el('insp-status').classList.remove('warn-text');
      el('btn-row').disabled = true;
      return;
    }
    el('insp-decision').textContent = r.decision || '（原表为空）';
    el('insp-why').textContent = r.why || '（原表为空）';
    el('insp-evidence').textContent = r.evidence || '（原表为空）';
    el('insp-result').textContent = r.result || '（原表为空）';
    el('insp-status').textContent = r.hasEvidence ? '证据指针已记录' : '缺少证据，建议先追问';
    el('insp-status').classList.toggle('warn-text', !r.hasEvidence);
    el('btn-row').disabled = false;
  }
  function renderTable() {
    var body = el('trail-body');
    body.textContent = '';
    var list = visibleRows();
    el('empty-state').hidden = list.length > 0;
    el('empty-state').textContent = rows.length === 0 ? '这份决策记录还没有数据行' : '没有符合当前筛选的决策行。';
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.setAttribute('data-row-id', r.rowId);
      tr.tabIndex = 0;
      tr.className = 'row' + (r.rowId === selectedId ? ' selected' : '');
      var td1 = document.createElement('td');
      td1.className = 'mono';
      td1.textContent = r.ts;
      var td2 = document.createElement('td');
      td2.textContent = r.phase;
      var td3 = document.createElement('td');
      td3.textContent = r.decision;
      var td4 = document.createElement('td');
      td4.className = 'st' + (r.hasEvidence ? '' : ' warn-text');
      td4.textContent = r.hasEvidence ? (r.result || '（原表为空）') : (r.result ? r.result + ' · 缺证据' : '缺证据');
      tr.appendChild(td1);
      tr.appendChild(td2);
      tr.appendChild(td3);
      tr.appendChild(td4);
      tr.addEventListener('click', function () {
        selectedId = r.rowId;
        renderTable();
        renderInspector();
      });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectedId = r.rowId;
          renderTable();
          renderInspector();
        }
      });
      body.appendChild(tr);
    });
  }
  var chips = Array.prototype.slice.call(document.querySelectorAll('.fchip'));
  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      filterMissing = chip.getAttribute('data-filter') === 'missing';
      chips.forEach(function (c) {
        var on = c === chip;
        c.classList.toggle('active', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      renderTable();
    });
  });
  sel.addEventListener('change', function () {
    phaseFilter = sel.value;
    renderTable();
  });
  el('btn-missing').disabled = missingCount === 0;
  el('btn-row').addEventListener('click', function () {
    var r = findRow(selectedId);
    if (!r) return;
    var text = (r.hasEvidence ? '请核查这条决策的证据链：' : '这条决策缺少证据，请追问并补齐证据后再继续：') + r.decision;
    window.mavis.sendPrompt(text, {
      widgetTitle: '决策审计看板',
      action: 'follow-up-row',
      selectedData: { logPath: T.logPath, rowId: r.rowId, ts: r.ts, phase: r.phase, decision: r.decision, why: r.why, evidence: r.evidence, result: r.result, hasEvidence: r.hasEvidence },
      visibleFilters: { missingOnly: filterMissing, phase: phaseFilter },
      userIntent: '追问所选决策的证据链'
    });
  });
  el('btn-missing').addEventListener('click', function () {
    var ids = rows.filter(function (r) { return !r.hasEvidence; }).map(function (r) { return r.rowId; });
    if (ids.length === 0) return;
    window.mavis.sendPrompt('请逐条核查 ' + T.logPath + ' 中缺少证据的 ' + ids.length + ' 条决策，并说明每条该补什么证据。', {
      widgetTitle: '决策审计看板',
      action: 'follow-up-missing',
      selectedData: { logPath: T.logPath, rowIds: ids, count: ids.length },
      visibleFilters: { missingOnly: true, phase: 'all' },
      userIntent: '核查全部缺证据决策并列出补齐建议'
    });
  });
  el('btn-phase').addEventListener('click', function () {
    var chosen = findRow(selectedId);
    var phase = phaseFilter !== 'all' ? phaseFilter : (chosen ? chosen.phase : (rows[0] ? rows[0].phase : ''));
    if (!phase) return;
    var ids = rows.filter(function (r) { return r.phase === phase; }).map(function (r) { return r.rowId; });
    window.mavis.sendPrompt('请复核阶段「' + phase + '」的决策链，指出证据最薄弱的一步。', {
      widgetTitle: '决策审计看板',
      action: 'follow-up-phase',
      selectedData: { logPath: T.logPath, phase: phase, rowIds: ids, count: ids.length },
      visibleFilters: { missingOnly: filterMissing, phase: phase },
      userIntent: '复核所选阶段的决策链并指出薄弱证据'
    });
  });
  renderTable();
  renderInspector();
})();
</mavis-script>
<mavis-fallback>
决策审计看板：decisions.tsv 共 7 条决策、5 个阶段，其中 2 条缺少证据。

- 阶段分布：frame 1 条、harness 1 条、widget 2 条、verify 2 条、ship 1 条
- 缺证据行：r5（verify，14:05，重跑视觉回归并对比基线，结果 INCONCLUSIVE）；r7（ship，16:10，整理提交并请独立审查者复核，结果 open）
- 可追问：追问所选决策的证据链；核查全部缺证据行；复核所选阶段的决策链
</mavis-fallback>
</mavis-widget>
```
