# 完整示例

以下是配方 A 的一个完整实例：`checks` 共 7 行、判定分布 3 类，因此用 CSS 基准条而非 Chart.js；表体与 KPI 在 `<mavis-script>` 里从 `window.__mavisData` 读取，`<mavis-html>` 只保留骨架与 `--` 占位，首屏结构完整且不重复数据源。

样本数据是代表性示例，用于说明形状与字段；真实面板必须使用建模流程实际产出的记录。

```html
<mavis-widget
  version="mavis.widget.v1"
  kind="dashboard"
  title="模型校验面板"
  height="720"
  min-height="520"
  max-height="1100"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"7 项建模校验中 5 项通过、1 项需确认、1 项阻断，模型尚不可发布。","dataSource":"aerospace-3d-modeling 建模流程产出的校验记录与交付清单","chartType":"dashboard","conversationLanguage":"zh","interactions":[{"id":"drill-check","label":"解释未通过校验项并给出补做步骤","capability":"sendPrompt"},{"id":"request-recheck","label":"补做未通过的校验项","capability":"sendPrompt"},{"id":"text-report","label":"输出文本版校验报告","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
body { margin: 0; padding: 16px; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; }
.hd { margin-bottom: 14px; }
.hd .t { font-size: 18px; font-weight: 500; }
.hd .s { font-size: 12px; color: var(--mw-text-muted); margin-top: 3px; }
.kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 14px; }
.kpi { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 14px; }
.kpi-label { font-size: 12px; color: var(--mw-text-muted); margin-bottom: 4px; }
.kpi-value { font-size: 26px; font-weight: 700; color: var(--mw-text); }
.kpi.ok .kpi-value { color: var(--mw-success); }
.kpi.warn .kpi-value { color: var(--mw-warning); }
.kpi.bad .kpi-value { color: var(--mw-danger); }
.card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.card-title { font-size: 14px; font-weight: 500; margin-bottom: 10px; }
.bench { display: grid; grid-template-columns: 84px 1fr 72px; gap: 12px; align-items: center; padding: 5px 0; }
.bench-label { font-size: 13px; color: var(--mw-text-muted); }
.bench-track { height: 16px; background: var(--mw-surface-muted); border-radius: 6px; overflow: hidden; }
.bench-fill { height: 100%; border-radius: 6px; background: var(--mw-accent); }
.bench-fill.ok { background: var(--mw-success); }
.bench-fill.warn { background: var(--mw-warning); }
.bench-fill.bad { background: var(--mw-danger); }
.bench-val { font-size: 13px; color: var(--mw-text); text-align: right; font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; }
th { padding: 8px 10px; text-align: left; font-size: 12px; font-weight: 500; color: var(--mw-text-muted); background: var(--mw-surface-muted); border-bottom: 1px solid var(--mw-border); }
td { padding: 9px 10px; border-bottom: 1px solid var(--mw-border); font-size: 13px; vertical-align: top; }
td.num { text-align: right; font-variant-numeric: tabular-nums; }
tr:last-child td { border-bottom: none; }
tbody tr:hover { background: var(--mw-surface-muted); }
tr.clickable { cursor: pointer; }
tr.clickable:hover { outline: 2px solid var(--mw-accent); outline-offset: -2px; }
.verdict { display: inline-block; padding: 2px 8px; border-radius: 6px; font-size: 12px; color: var(--mw-text); background: var(--mw-surface-muted); }
.verdict.pass { color: var(--mw-success); }
.verdict.needs_confirmation { color: var(--mw-warning); }
.verdict.blocked { color: var(--mw-danger); }
.verdict.not_run { color: var(--mw-text-subtle); }
.src { display: block; font-size: 11px; color: var(--mw-text-subtle); margin-top: 3px; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--mw-border); }
.btn { padding: 6px 12px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text-muted); font-size: 12px; cursor: pointer; font-family: inherit; }
.btn:hover { background: var(--mw-surface-muted); color: var(--mw-accent); border-color: var(--mw-accent); }
.btn:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
  </mavis-style>
  <mavis-html>
<div class="hd">
  <div class="t" id="model-name">模型校验面板</div>
  <div class="s" id="model-meta">读取建模流程产出的校验记录</div>
</div>
<div class="kpi-row">
  <div class="kpi"><div class="kpi-label">校验项</div><div class="kpi-value" id="kpi-total">--</div></div>
  <div class="kpi ok"><div class="kpi-label">通过</div><div class="kpi-value" id="kpi-pass">--</div></div>
  <div class="kpi warn"><div class="kpi-label">需确认</div><div class="kpi-value" id="kpi-check">--</div></div>
  <div class="kpi bad"><div class="kpi-label">阻断</div><div class="kpi-value" id="kpi-block">--</div></div>
</div>
<div class="card">
  <div class="card-title">判定分布</div>
  <div id="bars"></div>
</div>
<div class="card">
  <div class="card-title">校验明细</div>
  <table>
    <thead><tr><th>校验项</th><th>实测值</th><th>期望值</th><th class="num">偏差</th><th>判定</th></tr></thead>
    <tbody id="check-body"></tbody>
  </table>
  <div class="actions">
    <button class="btn" id="recheck" type="button">补做未通过的校验项</button>
    <button class="btn" id="text-report" type="button">输出文本版校验报告</button>
  </div>
</div>
  </mavis-html>
  <mavis-data name="checks" type="json">[{"check_id":"CHK-01","check_name":"草图状态","verdict":"pass","measured":"3/3 驱动草图完全定义","expected":"全部驱动草图完全定义","deviation":null,"source":"check_sketch_fully_defined"},{"check_id":"CHK-02","check_name":"特征重建","verdict":"pass","measured":"0 错误，1 个抑制特征已注明","expected":"无未说明的抑制特征","deviation":null,"source":"verify_model"},{"check_id":"CHK-03","check_name":"质量属性","verdict":"needs_confirmation","measured":"12.480 kg，质心 x = 1.620 m","expected":"与密度×体积估算偏差 ≤ 1.0%","deviation":"1.8%","source":"get_mass_properties"},{"check_id":"CHK-04","check_name":"干涉与间隙","verdict":"blocked","measured":"1 处干涉（舱壁与支架），2 处配合满足 H7/g6","expected":"0 处干涉","deviation":"1 处","source":"check_interference"},{"check_id":"CHK-05","check_name":"尺寸抽查","verdict":"pass","measured":"展长 1.200 m","expected":"参数表 b = 1.200 m","deviation":"0 mm","source":"参数表 v3"},{"check_id":"CHK-06","check_name":"水密性","verdict":"pass","measured":"封闭实体，0 个开口面","expected":"0 个开口面","deviation":null,"source":"STL 回读"},{"check_id":"CHK-07","check_name":"导出回读","verdict":"pass","measured":"展长 1.200 m，翼根厚度 0.018 m","expected":"与源模型一致","deviation":"0 mm","source":"export_step + 回读"}]</mavis-data>
  <mavis-data name="context" type="json">{"model_id":"WING-BEAM-001","model_name":"机翼梁参数化模型","model_version":"v3","toolchain":"solidworks","unit_system":"SI","coordinate_system":"机体坐标 X 前 / Y 右 / Z 下，原点在翼根前缘","verified_at":"2026-12-03T15:40:00+08:00","summary":{"total":7,"passed":5,"needs_confirmation":1,"blocked":1},"exports":[{"file_name":"wing_beam_v3.step","format":"STEP","units":"mm","coordinate_system":"同模型坐标","parametric":true,"verified_against":"CHK-05 尺寸抽查"},{"file_name":"wing_beam_v3.stl","format":"STL","units":"mm","coordinate_system":"同模型坐标","parametric":false,"verified_against":"CHK-06 水密性"},{"file_name":"wing_beam_v3.pdf","format":"PDF","units":"mm","coordinate_system":"同模型坐标","parametric":false,"verified_against":"工程图 check_drawing"}]}</mavis-data>
  <mavis-script>
(function () {
  var checks = (window.__mavisData && window.__mavisData['checks']) || [];
  var ctx = (window.__mavisData && window.__mavisData['context']) || {};
  var sum = ctx.summary || { total: checks.length, passed: 0, needs_confirmation: 0, blocked: 0 };
  var LABEL = { pass: '通过', needs_confirmation: '需确认', blocked: '阻断', not_run: '未执行' };

  function set(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }

  set('model-name', ctx.model_name || '模型校验面板');
  set('model-meta', [ctx.model_name, ctx.model_version, ctx.toolchain, ctx.unit_system, ctx.coordinate_system].filter(Boolean).join(' · '));
  set('kpi-total', String(sum.total));
  set('kpi-pass', String(sum.passed));
  set('kpi-check', String(sum.needs_confirmation));
  set('kpi-block', String(sum.blocked));

  var bars = [
    { label: '通过', count: sum.passed, cls: 'ok' },
    { label: '需确认', count: sum.needs_confirmation, cls: 'warn' },
    { label: '阻断', count: sum.blocked, cls: 'bad' }
  ];
  var max = sum.total || 1;
  var box = document.getElementById('bars');
  bars.forEach(function (b) {
    var row = document.createElement('div'); row.className = 'bench';
    var lab = document.createElement('span'); lab.className = 'bench-label'; lab.textContent = b.label;
    var track = document.createElement('div'); track.className = 'bench-track';
    var fill = document.createElement('div'); fill.className = 'bench-fill ' + b.cls;
    fill.style.width = Math.round((b.count / max) * 100) + '%';
    track.appendChild(fill);
    var val = document.createElement('span'); val.className = 'bench-val'; val.textContent = b.count + ' 项';
    row.appendChild(lab); row.appendChild(track); row.appendChild(val);
    if (box) box.appendChild(row);
  });

  var body = document.getElementById('check-body');
  var pending = [];
  checks.forEach(function (c) {
    var tr = document.createElement('tr');
    if (c.verdict !== 'pass') {
      tr.className = 'clickable';
      tr.setAttribute('data-action', 'drill-check');
      tr.setAttribute('data-check-id', c.check_id);
      pending.push(c.check_id);
    }
    var name = document.createElement('td');
    name.textContent = c.check_id + ' ' + c.check_name;
    var measured = document.createElement('td');
    measured.textContent = c.measured == null ? '—' : c.measured;
    var expected = document.createElement('td');
    expected.textContent = c.expected == null ? '—' : c.expected;
    var dev = document.createElement('td'); dev.className = 'num';
    dev.textContent = c.deviation == null ? '—' : c.deviation;
    var vd = document.createElement('td');
    var badge = document.createElement('span');
    badge.className = 'verdict ' + c.verdict;
    badge.textContent = LABEL[c.verdict] || c.verdict;
    vd.appendChild(badge);
    var src = document.createElement('span'); src.className = 'src'; src.textContent = c.source || '';
    vd.appendChild(src);
    tr.appendChild(name); tr.appendChild(measured); tr.appendChild(expected); tr.appendChild(dev); tr.appendChild(vd);
    if (body) body.appendChild(tr);
  });

  document.querySelectorAll('[data-action="drill-check"]').forEach(function (tr) {
    tr.addEventListener('click', function () {
      var id = tr.getAttribute('data-check-id');
      var row = checks.filter(function (c) { return c.check_id === id; })[0];
      if (!row) return;
      window.mavis.sendPrompt('请解释校验项 ' + row.check_id + '（' + row.check_name + '）为何判定为' + (LABEL[row.verdict] || row.verdict) + '，并给出补做该校验的步骤。', {
        widgetTitle: '模型校验面板',
        action: 'drill-check',
        selectedData: { model_id: ctx.model_id, check_id: row.check_id, check_name: row.check_name, verdict: row.verdict, measured: row.measured, expected: row.expected, deviation: row.deviation, source: row.source },
        visibleFilters: { model_id: ctx.model_id },
        userIntent: '理解该校验项的判定依据并补做该校验'
      });
    });
  });

  document.getElementById('recheck').addEventListener('click', function () {
    window.mavis.sendPrompt('请补做 ' + (ctx.model_name || '该模型') + ' 中未通过的校验项（' + pending.join('、') + '），按建模技能的验证清单执行并回报结果。', {
      widgetTitle: '模型校验面板',
      action: 'request-recheck',
      selectedData: { model_id: ctx.model_id, model_name: ctx.model_name, pending_check_ids: pending },
      visibleFilters: { model_id: ctx.model_id },
      userIntent: '补做未通过的校验项'
    });
  });

  document.getElementById('text-report').addEventListener('click', function () {
    window.mavis.sendPrompt('请输出 ' + (ctx.model_name || '该模型') + ' 的纯文本校验报告，包含判定、偏差、证据来源与限制说明。', {
      widgetTitle: '模型校验面板',
      action: 'text-report',
      selectedData: { model_id: ctx.model_id, model_name: ctx.model_name },
      visibleFilters: { model_id: ctx.model_id },
      userIntent: '获得纯文本版校验报告'
    });
  });
})();
  </mavis-script>
  <mavis-fallback>
### 模型校验面板

机翼梁参数化模型 v3（solidworks，SI，机体坐标 X 前 / Y 右 / Z 下）共 7 项校验：通过 5 项、需确认 1 项、阻断 1 项。

- 阻断：CHK-04 干涉与间隙 —— 测得舱壁与支架 1 处干涉（2 处配合满足 H7/g6），要求 0 处干涉；证据 check_interference。
- 需确认：CHK-03 质量属性 —— 12.480 kg、质心 x = 1.620 m，与密度×体积估算偏差 1.8%，阈值 1.0%；证据 get_mass_properties。
- 通过：CHK-01 草图状态、CHK-02 特征重建、CHK-05 尺寸抽查（展长 1.200 m，对齐参数表 v3）、CHK-06 水密性、CHK-07 导出回读。

结论：该模型尚不可发布，需先消除 CHK-04 干涉并确认 CHK-03 的质量属性偏差来源；交付件 STEP/STL/PDF 已按上表口径导出，仍需实物试验与合格工程评审。
  </mavis-fallback>
</mavis-widget>
```

## 预期呈现

- 首屏即出现抬头、四张 KPI 骨架、判定分布骨架与校验表表头；KPI 在数据到达前显示 `--`。
- 数据到达后 KPI 变为 7 / 5 / 1 / 1，判定分布出现三条基准条（通过 5、需确认 1、阻断 1），表格出现 7 行。
- 只有 CHK-03 与 CHK-04 两行可点击并触发 sendPrompt，其余行为纯本地展示。
- 切换浅色／深色主题时无需脚本介入，全部颜色来自 `--mw-*` 令牌。
