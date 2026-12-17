# Representative widget

This example renders a queue state that `experiment-queue` has already read. The sample values are illustrative and schema-consistent with `data-schema.json`; replace them with the real `queue_state.json` and `manifest.json` values. The visible copy and both `sendPrompt` strings are written for a Chinese conversation and must be rewritten in the actual conversation language.

Renderer choice: the phase progress shows 3 phases and the status distribution shows 4 present statuses, so both are CSS bars and the widget contains no `new Chart(...)` call. A chart with 6 or more comparable points must switch to Chart.js inside `kind="chart"` or `kind="dashboard"`.

```
<mavis-widget
  version="mavis.widget.v1"
  kind="dashboard"
  title="实验队列总览"
  height="780"
  min-height="520"
  max-height="1200"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"12 个任务中 4 个已完成、3 个运行中、1 个卡住；distill 阶段一半任务进入终态，multi_seed_validation 仍在等待依赖。","dataSource":"queue_state.json 与 manifest.json，由 experiment-queue 业务流读取","chartType":"dashboard","datasetShape":{"rows":12,"dimensions":["phase","status"],"measures":["jobs"]},"interactions":[{"id":"diagnose-job","label":"追问单个卡住任务","capability":"sendPrompt"},{"id":"diagnose-anomalies","label":"梳理全部异常任务","capability":"sendPrompt"},{"id":"explain-phase","label":"解释阶段依赖与阻塞点","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>body { margin: 0; padding: 16px; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.5; }
.wrap { display: flex; flex-direction: column; gap: 12px; }
.head { display: flex; flex-direction: column; gap: 2px; }
.title { font-size: 18px; font-weight: 500; }
.sub { font-size: 12px; color: var(--mw-text-muted); }
.kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.kpi { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 14px; }
.kpi-label { font-size: 12px; color: var(--mw-text-muted); margin-bottom: 4px; }
.kpi-value { font-size: 24px; font-weight: 700; }
.kpi-note { font-size: 12px; color: var(--mw-text-muted); margin-top: 4px; }
.card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 14px 16px; }
.card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.card-title { font-size: 14px; font-weight: 500; }
.phase { display: grid; grid-template-columns: 180px 76px 1fr 64px; gap: 12px; align-items: center; padding: 6px 0; }
.phase-name { font-size: 13px; }
.chip { font-size: 12px; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--mw-border); color: var(--mw-text-muted); text-align: center; }
.track { height: 18px; background: var(--mw-surface-muted); border-radius: 6px; overflow: hidden; }
.fill { height: 100%; background: var(--mw-accent); border-radius: 6px; }
.phase-num { font-size: 13px; text-align: right; font-variant-numeric: tabular-nums; }
.bench { display: grid; grid-template-columns: 96px 1fr 48px; gap: 12px; align-items: center; padding: 6px 0; }
.bench-label { font-size: 13px; color: var(--mw-text-muted); }
.bench-track { height: 18px; background: var(--mw-surface-muted); border-radius: 6px; overflow: hidden; }
.bench-fill { height: 100%; background: var(--mw-chart-1); border-radius: 6px; }
.bench-val { font-size: 13px; text-align: right; font-variant-numeric: tabular-nums; }
.data-table { width: 100%; border-collapse: collapse; }
.data-table th { padding: 8px 12px; text-align: left; font-size: 12px; font-weight: 500; color: var(--mw-text-muted); background: var(--mw-surface-muted); border-bottom: 1px solid var(--mw-border); }
.data-table th.num { text-align: right; }
.data-table td { padding: 10px 12px; border-bottom: 1px solid var(--mw-border); font-size: 13px; }
.data-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
.data-table tbody tr:last-child td { border-bottom: none; }
.row { cursor: pointer; }
.row:hover { background: var(--mw-surface-muted); }
.row:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: -2px; }
.ghost { font: inherit; font-size: 12px; padding: 4px 10px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text-muted); cursor: pointer; }
.ghost:hover { background: var(--mw-surface-muted); color: var(--mw-accent); border-color: var(--mw-accent); }
.note { font-size: 12px; color: var(--mw-text-muted); margin-top: 8px; }
.empty { text-align: center; color: var(--mw-text-subtle); font-size: 13px; padding: 16px; }
.action-bar { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--mw-border); }
.action-btn { font: inherit; font-size: 12px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text-muted); cursor: pointer; }
.action-btn:hover { background: var(--mw-surface-muted); color: var(--mw-accent); border-color: var(--mw-accent); }</mavis-style>
  <mavis-html><div class="wrap">
    <div class="head">
      <div class="title">实验队列总览</div>
      <div class="sub">项目 l96_distill_sweep · 启动于 2026-04-16 11:36 UTC</div>
    </div>

    <div class="kpi-row">
      <div class="kpi">
        <div class="kpi-label">总任务</div>
        <div class="kpi-value">12</div>
        <div class="kpi-note">3 个阶段</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">已完成</div>
        <div class="kpi-value">4</div>
        <div class="kpi-note">33%</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">运行中</div>
        <div class="kpi-value">3</div>
        <div class="kpi-note">并发上限 8</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">异常</div>
        <div class="kpi-value">1</div>
        <div class="kpi-note">卡住需处理</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">阶段进度</div>
      <div class="phase">
        <span class="phase-name">train_teachers</span>
        <span class="chip">已完成</span>
        <div class="track"><div class="fill" style="width: 100%;"></div></div>
        <span class="phase-num">2 / 2</span>
      </div>
      <div class="phase">
        <span class="phase-name">distill</span>
        <span class="chip">运行中</span>
        <div class="track"><div class="fill" style="width: 50%;"></div></div>
        <span class="phase-num">3 / 6</span>
      </div>
      <div class="phase">
        <span class="phase-name">multi_seed_validation</span>
        <span class="chip">待启动</span>
        <div class="track"><div class="fill" style="width: 0%;"></div></div>
        <span class="phase-num">0 / 4</span>
      </div>
      <div class="note">multi_seed_validation 依赖 distill，distill 全部任务进入终态后才会启动。</div>
    </div>

    <div class="card">
      <div class="card-title">任务状态分布</div>
      <div class="bench">
        <span class="bench-label">已完成</span>
        <div class="bench-track"><div class="bench-fill" style="width: 33%;"></div></div>
        <span class="bench-val">4</span>
      </div>
      <div class="bench">
        <span class="bench-label">运行中</span>
        <div class="bench-track"><div class="bench-fill" style="width: 25%;"></div></div>
        <span class="bench-val">3</span>
      </div>
      <div class="bench">
        <span class="bench-label">待运行</span>
        <div class="bench-track"><div class="bench-fill" style="width: 33%;"></div></div>
        <span class="bench-val">4</span>
      </div>
      <div class="bench">
        <span class="bench-label">卡住</span>
        <div class="bench-track"><div class="bench-fill" style="width: 8%;"></div></div>
        <span class="bench-val">1</span>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">异常任务</div>
        <button type="button" class="ghost" id="toggle-all">显示全部任务</button>
      </div>
      <table class="data-table">
        <thead>
          <tr><th>任务</th><th>阶段</th><th>状态</th><th class="num">尝试次数</th><th>错误</th></tr>
        </thead>
        <tbody id="job-rows">
          <tr class="row" data-job-id="s200_N512_n50000" tabindex="0"><td>s200_N512_n50000</td><td>distill</td><td>卡住</td><td class="num">3</td><td>CUDA OOM detected</td></tr>
        </tbody>
      </table>
      <div class="note">点击任务行可追问原因与下一步处理。</div>
    </div>

    <div class="action-bar">
      <button type="button" class="action-btn" data-action="diagnose-anomalies">梳理全部异常任务</button>
      <button type="button" class="action-btn" data-action="explain-phase">解释阶段依赖与阻塞点</button>
    </div>
  </div></mavis-html>
  <mavis-data name="queue" type="json">{"meta":{"project":"l96_distill_sweep","started":"2026-04-16T11:36:29Z","source":"queue_state.json + manifest.json"},"capacity":{"max_parallel":8,"gpus":[0,1,2,3,4,5,6,7]},"phases":[{"name":"train_teachers","depends_on":[],"status":"completed"},{"name":"distill","depends_on":["train_teachers"],"status":"running"},{"name":"multi_seed_validation","depends_on":["distill"],"status":"pending"}],"jobs":[{"id":"teacher_N384","phase":"train_teachers","status":"completed","gpu":0,"attempts":1,"started":"2026-04-16T11:37:02Z","completed":"2026-04-16T12:35:10Z","expected_output":"checkpoints/transformer/teacher_L96_K500_N384.pt","error":null},{"id":"teacher_N512","phase":"train_teachers","status":"completed","gpu":1,"attempts":1,"started":"2026-04-16T11:37:04Z","completed":"2026-04-16T12:41:55Z","expected_output":"checkpoints/transformer/teacher_L96_K500_N512.pt","error":null},{"id":"s42_N384_n50000","phase":"distill","status":"completed","gpu":0,"attempts":1,"started":"2026-04-16T12:43:10Z","completed":"2026-04-16T13:20:41Z","expected_output":"figures/distill_sw_N384_n50000_lam0.5_W16_L96_K500_seed42.json","error":null},{"id":"s200_N384_n150000","phase":"distill","status":"completed","gpu":1,"attempts":1,"started":"2026-04-16T12:43:12Z","completed":"2026-04-16T13:31:07Z","expected_output":"figures/distill_sw_N384_n150000_lam0.5_W16_L96_K500_seed200.json","error":null},{"id":"s42_N384_n150000","phase":"distill","status":"running","gpu":2,"attempts":1,"started":"2026-04-16T13:31:20Z","completed":null,"expected_output":"figures/distill_sw_N384_n150000_lam0.5_W16_L96_K500_seed42.json","error":null},{"id":"s42_N512_n50000","phase":"distill","status":"running","gpu":3,"attempts":2,"started":"2026-04-16T13:35:02Z","completed":null,"expected_output":"figures/distill_sw_N512_n50000_lam0.5_W16_L96_K500_seed42.json","error":null},{"id":"s200_N384_n50000","phase":"distill","status":"running","gpu":4,"attempts":1,"started":"2026-04-16T13:31:24Z","completed":null,"expected_output":"figures/distill_sw_N384_n50000_lam0.5_W16_L96_K500_seed200.json","error":null},{"id":"s200_N512_n50000","phase":"distill","status":"stuck","gpu":null,"attempts":3,"started":"2026-04-16T12:43:15Z","completed":"2026-04-16T13:12:44Z","expected_output":"figures/distill_sw_N512_n50000_lam0.5_W16_L96_K500_seed200.json","error":"CUDA OOM detected"},{"id":"v_s42","phase":"multi_seed_validation","status":"pending","gpu":null,"attempts":0,"started":null,"completed":null,"expected_output":"figures/val_sw_seed42.json","error":null},{"id":"v_s200","phase":"multi_seed_validation","status":"pending","gpu":null,"attempts":0,"started":null,"completed":null,"expected_output":"figures/val_sw_seed200.json","error":null},{"id":"v_s201","phase":"multi_seed_validation","status":"pending","gpu":null,"attempts":0,"started":null,"completed":null,"expected_output":"figures/val_sw_seed201.json","error":null},{"id":"v_s202","phase":"multi_seed_validation","status":"pending","gpu":null,"attempts":0,"started":null,"completed":null,"expected_output":"figures/val_sw_seed202.json","error":null}]}</mavis-data>
  <mavis-script>(function () {
  var data = window.__mavisData['queue'] || {};
  var jobs = data.jobs || [];
  var tbody = document.getElementById('job-rows');
  var toggle = document.getElementById('toggle-all');
  var showAll = false;

  function isAnomaly(job) {
    return job.status === 'stuck' || job.status === 'failed_oom' || job.status === 'failed_other';
  }

  function statusLabel(status) {
    var map = { pending: '待运行', running: '运行中', completed: '已完成', failed_oom: 'OOM 重试中', failed_other: '失败', stuck: '卡住' };
    return map[status] || status;
  }

  function findJob(id) {
    for (var i = 0; i < jobs.length; i = i + 1) {
      if (jobs[i].id === id) { return jobs[i]; }
    }
    return null;
  }

  function makeRow(job) {
    var tr = document.createElement('tr');
    tr.className = 'row';
    tr.setAttribute('data-job-id', job.id);
    tr.setAttribute('tabindex', '0');
    var cells = [job.id, job.phase, statusLabel(job.status), String(job.attempts), job.error || '—'];
    for (var i = 0; i < cells.length; i = i + 1) {
      var td = document.createElement('td');
      if (i === 3) { td.className = 'num'; }
      td.textContent = cells[i];
      tr.appendChild(td);
    }
    return tr;
  }

  function renderRows() {
    if (!tbody) { return; }
    while (tbody.firstChild) { tbody.removeChild(tbody.firstChild); }
    var rows = showAll ? jobs.slice() : jobs.filter(isAnomaly);
    if (rows.length === 0) {
      var emptyRow = document.createElement('tr');
      var emptyCell = document.createElement('td');
      emptyCell.className = 'empty';
      emptyCell.colSpan = 5;
      emptyCell.textContent = '当前没有异常任务';
      emptyRow.appendChild(emptyCell);
      tbody.appendChild(emptyRow);
    }
    for (var i = 0; i < rows.length; i = i + 1) {
      tbody.appendChild(makeRow(rows[i]));
    }
    if (toggle) { toggle.textContent = showAll ? '只看异常任务' : '显示全部任务'; }
  }

  function diagnose(job) {
    window.mavis.sendPrompt('这个实验任务为什么卡住，下一步怎么处理？', {
      widgetTitle: '实验队列总览',
      action: 'diagnose-job',
      selectedData: { jobId: job.id, phase: job.phase, status: job.status, attempts: job.attempts, error: job.error },
      visibleFilters: { showAll: showAll },
      userIntent: '诊断这个卡住的实验任务并给出下一步处理建议'
    });
  }

  if (toggle) {
    toggle.addEventListener('click', function () {
      showAll = !showAll;
      renderRows();
    });
  }

  if (tbody) {
    tbody.addEventListener('click', function (event) {
      var row = event.target.closest('tr[data-job-id]');
      if (!row) { return; }
      var job = findJob(row.getAttribute('data-job-id'));
      if (!job) { return; }
      diagnose(job);
    });
    tbody.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') { return; }
      var row = event.target.closest('tr[data-job-id]');
      if (!row) { return; }
      var job = findJob(row.getAttribute('data-job-id'));
      if (!job) { return; }
      diagnose(job);
    });
  }

  var diagnoseAll = document.querySelector('[data-action="diagnose-anomalies"]');
  if (diagnoseAll) {
    diagnoseAll.addEventListener('click', function () {
      var anomalies = jobs.filter(isAnomaly).map(function (job) {
        return { jobId: job.id, phase: job.phase, status: job.status, attempts: job.attempts };
      });
      window.mavis.sendPrompt('帮我梳理当前队列里所有异常任务，并给出处理顺序。', {
        widgetTitle: '实验队列总览',
        action: 'diagnose-anomalies',
        selectedData: { anomalies: anomalies },
        visibleFilters: { showAll: showAll },
        userIntent: '梳理全部异常任务并给出处理顺序'
      });
    });
  }

  var explainPhase = document.querySelector('[data-action="explain-phase"]');
  if (explainPhase) {
    explainPhase.addEventListener('click', function () {
      window.mavis.sendPrompt('解释当前各阶段的依赖关系与阻塞点。', {
        widgetTitle: '实验队列总览',
        action: 'explain-phase',
        selectedData: { phases: data.phases || [] },
        visibleFilters: {},
        userIntent: '解释阶段依赖与当前阻塞点'
      });
    });
  }

  renderRows();
})();</mavis-script>
  <mavis-fallback>队列 l96_distill_sweep 共 12 个任务：4 个已完成、3 个运行中、4 个待运行、1 个卡住。

- 阶段：train_teachers 2/2 已完成；distill 3/6 进入终态（含 1 个卡住）；multi_seed_validation 0/4，等待 distill 结束。
- 异常：s200_N512_n50000 在 distill 阶段卡住，尝试 3 次后仍为 CUDA OOM detected。
- 并发：当前 3 个运行中，并发上限 8。</mavis-fallback>
</mavis-widget>
```
