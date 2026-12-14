# Examples

One complete, valid widget. Its sample has 7 day buckets, so the renderer is Chart.js inside
`kind="dashboard"`; a 5-or-fewer-bucket variant must swap the chart for CSS bench bars.

```html
<mavis-widget
  version="mavis.widget.v1"
  kind="dashboard"
  title="Mailgun deliverability, last 7 days"
  height="800"
  min-height="520"
  max-height="1000"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"520 messages delivered over 7 days with 68 clicks and 12 failures concentrated in one mailbox provider","dataSource":"mailgun_domain_stats and mailgun_list_events for mg.example.com, 7d, UTC day buckets","chartType":"combo","datasetShape":{"rows":7,"dimensions":["date"],"measures":["delivered","opened","clicked","failed"]},"interactions":[{"id":"explain-day","label":"Explain Thursday's drop in opens","capability":"sendPrompt"},{"id":"explain-failure","label":"Explain a failed delivery","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
    body { margin:0; padding:16px; background:var(--mw-bg); color:var(--mw-text); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; font-size:14px; }
    .kpi-row { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-bottom:16px; }
    .kpi { background:var(--mw-surface); border:1px solid var(--mw-border); border-radius:10px; padding:14px; }
    .kpi-label { font-size:12px; color:var(--mw-text-muted); margin-bottom:4px; }
    .kpi-value { font-size:24px; font-weight:700; color:var(--mw-text); font-variant-numeric:tabular-nums; }
    .kpi-meta { font-size:12px; margin-top:4px; color:var(--mw-text-muted); }
    .kpi-meta.warn { color:var(--mw-warning); }
    .card { background:var(--mw-surface); border:1px solid var(--mw-border); border-radius:10px; padding:16px; margin-bottom:12px; }
    .card-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:12px; }
    .card-title { font-size:14px; font-weight:500; }
    .card-sub { font-size:12px; color:var(--mw-text-muted); }
    .chart-wrap { position:relative; width:100%; height:240px; }
    .bench { display:grid; grid-template-columns:150px 1fr 64px; gap:12px; align-items:center; padding:6px 0; }
    .bench-label { font-size:13px; color:var(--mw-text-muted); }
    .bench-track { height:18px; background:var(--mw-surface-muted); border-radius:6px; overflow:hidden; }
    .bench-fill { height:100%; background:var(--mw-accent); border-radius:6px; }
    .bench-val { font-size:13px; font-weight:500; text-align:right; font-variant-numeric:tabular-nums; }
    table { width:100%; border-collapse:collapse; }
    th { padding:8px 12px; text-align:left; font-size:12px; font-weight:500; color:var(--mw-text-muted); background:var(--mw-surface-muted); border-bottom:1px solid var(--mw-border); }
    td { padding:9px 12px; border-bottom:1px solid var(--mw-border); font-size:13px; }
    tr:last-child td { border-bottom:none; }
    tbody tr.clickable { cursor:pointer; }
    tbody tr.clickable:hover { background:var(--mw-surface-muted); }
    .action-bar { display:flex; gap:8px; flex-wrap:wrap; margin-top:4px; }
    .action-btn { padding:6px 12px; border-radius:8px; border:1px solid var(--mw-border); background:var(--mw-surface); color:var(--mw-text-muted); font:inherit; font-size:12px; cursor:pointer; }
    .action-btn:hover { background:var(--mw-surface-muted); color:var(--mw-accent); border-color:var(--mw-accent); }
  </mavis-style>
  <mavis-html>
    <div class="kpi-row">
      <div class="kpi"><div class="kpi-label">Delivered</div><div class="kpi-value" id="kpi-delivered">--</div><div class="kpi-meta" id="kpi-days">--</div></div>
      <div class="kpi"><div class="kpi-label">Opened</div><div class="kpi-value" id="kpi-opened">--</div><div class="kpi-meta" id="kpi-opened-rate">--</div></div>
      <div class="kpi"><div class="kpi-label">Clicked</div><div class="kpi-value" id="kpi-clicked">--</div><div class="kpi-meta" id="kpi-clicked-rate">--</div></div>
      <div class="kpi"><div class="kpi-label">Failed</div><div class="kpi-value" id="kpi-failed">--</div><div class="kpi-meta warn" id="kpi-failed-note">--</div></div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">Daily delivered and opened</div><div class="card-sub" id="chart-sub">--</div></div>
      <div class="chart-wrap"><canvas id="day-chart"></canvas></div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">Delivered by account</div><div class="card-sub">same window</div></div>
      <div id="bench-list"></div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">Recent failures</div><div class="card-sub">click a row for the reason</div></div>
      <table><thead><tr><th>Recipient</th><th>Event</th><th>Reason</th></tr></thead><tbody id="fail-body"></tbody></table>
    </div>
    <div class="action-bar">
      <button class="action-btn" type="button" data-action="explain-day">Explain the weakest day</button>
      <button class="action-btn" type="button" data-action="explain-account">Compare the weakest account</button>
    </div>
  </mavis-html>
  <mavis-data name="main" type="json">{"account":"primary","domain":"mg.example.com","duration":"7d","days":[{"date":"2026-12-08","delivered":84,"opened":38,"clicked":12,"failed":1},{"date":"2026-12-09","delivered":76,"opened":31,"clicked":9,"failed":2},{"date":"2026-12-10","delivered":91,"opened":44,"clicked":15,"failed":1},{"date":"2026-12-11","delivered":63,"opened":12,"clicked":4,"failed":5},{"date":"2026-12-12","delivered":88,"opened":40,"clicked":13,"failed":1},{"date":"2026-12-13","delivered":70,"opened":29,"clicked":9,"failed":1},{"date":"2026-12-14","delivered":48,"opened":20,"clicked":6,"failed":1}],"accounts":[{"id":"primary","label":"Primary","delivered":520,"failed":12},{"id":"newsletter","label":"Newsletter","delivered":186,"failed":3},{"id":"product","label":"Product","delivered":94,"failed":2}],"failures":[{"recipient":"info@example.com","event":"failed","reason":"mailbox unavailable"},{"recipient":"ops@example.org","event":"failed","reason":"greylisted by recipient"},{"recipient":"team@example.net","event":"failed","reason":"message expired"}]}</mavis-data>
  <mavis-script>
    var data = window.__mavisData['main'];
    var t = window.mavisTheme.tokens;
    var nf = new Intl.NumberFormat();
    var total = function (key) { return data.days.reduce(function (s, d) { return s + d[key]; }, 0); };
    var delivered = total('delivered');
    var opened = total('opened');
    var clicked = total('clicked');
    var failed = total('failed');
    var rate = function (part) { return delivered ? Math.round((part / delivered) * 100) + '% of delivered' : 'no base'; };
    document.getElementById('kpi-delivered').textContent = nf.format(delivered);
    document.getElementById('kpi-days').textContent = data.days.length + ' days, ' + data.account;
    document.getElementById('kpi-opened').textContent = nf.format(opened);
    document.getElementById('kpi-opened-rate').textContent = rate(opened);
    document.getElementById('kpi-clicked').textContent = nf.format(clicked);
    document.getElementById('kpi-clicked-rate').textContent = rate(clicked);
    document.getElementById('kpi-failed').textContent = nf.format(failed);
    document.getElementById('kpi-failed-note').textContent = failed > 0 ? 'check the rows below' : 'none';
    document.getElementById('chart-sub').textContent = data.domain + ' - ' + data.duration;

    var labels = data.days.map(function (d) { return d.date.slice(5).replace('-', '/'); });
    var chart = new Chart(document.getElementById('day-chart'), {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          { label: 'Delivered', data: data.days.map(function (d) { return d.delivered; }), borderColor: t.chart1, backgroundColor: t.chart1 + '18', borderWidth: 2, tension: 0.25, pointRadius: 2, fill: true },
          { label: 'Opened', data: data.days.map(function (d) { return d.opened; }), borderColor: t.chart2, backgroundColor: t.chart2 + '18', borderWidth: 2, tension: 0.25, pointRadius: 2, fill: true }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 600, easing: 'easeOutQuart' },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: t.textMuted, boxWidth: 10, boxHeight: 10, font: { family: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', size: 12 } } },
          tooltip: { backgroundColor: t.surface, titleColor: t.text, bodyColor: t.textMuted, borderColor: t.border, borderWidth: 1 }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: t.chartAxis } },
          y: { beginAtZero: true, grid: { color: t.chartGrid }, ticks: { color: t.chartAxis, precision: 0 } }
        }
      }
    });

    var benchMax = data.accounts.reduce(function (m, a) { return Math.max(m, a.delivered); }, 0) || 1;
    var list = document.getElementById('bench-list');
    data.accounts.forEach(function (a) {
      var row = document.createElement('div');
      row.className = 'bench';
      var label = document.createElement('span');
      label.className = 'bench-label';
      label.textContent = a.label;
      var track = document.createElement('div');
      track.className = 'bench-track';
      var fill = document.createElement('div');
      fill.className = 'bench-fill';
      fill.style.width = Math.round((a.delivered / benchMax) * 100) + '%';
      track.appendChild(fill);
      var val = document.createElement('span');
      val.className = 'bench-val';
      val.textContent = nf.format(a.delivered);
      row.appendChild(label); row.appendChild(track); row.appendChild(val);
      list.appendChild(row);
    });

    var body = document.getElementById('fail-body');
    data.failures.forEach(function (f) {
      var tr = document.createElement('tr');
      tr.className = 'clickable';
      [f.recipient, f.event, f.reason || 'not reported'].forEach(function (value) {
        var td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      });
      tr.addEventListener('click', function () {
        window.mavis.sendPrompt('Why did the message to ' + f.recipient + ' fail?', {
          widgetTitle: 'Mailgun deliverability, last 7 days',
          action: 'explain-failure',
          selectedData: { recipient: f.recipient, event: f.event, reason: f.reason, account: data.account, domain: data.domain },
          visibleFilters: { duration: data.duration },
          userIntent: 'explain a failed delivery'
        });
      });
      body.appendChild(tr);
    });

    var weakest = data.days.slice().sort(function (a, b) { return (a.opened / (a.delivered || 1)) - (b.opened / (b.delivered || 1)); })[0];
    document.querySelector('[data-action="explain-day"]').addEventListener('click', function () {
      window.mavis.sendPrompt('Explain why ' + weakest.date + ' had the weakest open rate.', {
        widgetTitle: 'Mailgun deliverability, last 7 days',
        action: 'explain-day',
        selectedData: weakest,
        visibleFilters: { duration: data.duration },
        userIntent: 'explain the weakest day'
      });
    });
    var weakestAccount = data.accounts.slice().sort(function (a, b) { return (b.failed / (b.delivered || 1)) - (a.failed / (a.delivered || 1)); })[0];
    document.querySelector('[data-action="explain-account"]').addEventListener('click', function () {
      window.mavis.sendPrompt('Compare ' + weakestAccount.label + ' with the other sending accounts and say what differs.', {
        widgetTitle: 'Mailgun deliverability, last 7 days',
        action: 'explain-account',
        selectedData: weakestAccount,
        visibleFilters: { duration: data.duration },
        userIntent: 'compare the weakest account'
      });
    });

    window.addEventListener('mavis:theme-change', function () {
      var nt = window.mavisTheme.tokens;
      var ramp = [nt.chart1, nt.chart2];
      chart.data.datasets.forEach(function (ds, i) {
        ds.borderColor = ramp[i];
        ds.backgroundColor = ramp[i] + '18';
      });
      chart.options.scales.x.ticks.color = nt.chartAxis;
      chart.options.scales.y.ticks.color = nt.chartAxis;
      chart.options.scales.y.grid.color = nt.chartGrid;
      chart.options.plugins.legend.labels.color = nt.textMuted;
      chart.options.plugins.tooltip.backgroundColor = nt.surface;
      chart.options.plugins.tooltip.titleColor = nt.text;
      chart.options.plugins.tooltip.bodyColor = nt.textMuted;
      chart.options.plugins.tooltip.borderColor = nt.border;
      chart.update('none');
    });
  </mavis-script>
  <mavis-fallback>
Delivered 520, opened 214, clicked 68, failed 12 across 7 days on mg.example.com.

- 2026-12-11: 63 delivered, 12 opened, 5 failed - the weakest day
- 2026-12-10: 91 delivered, 44 opened - the strongest day
- By account: Primary 520, Newsletter 186, Product 94
- Failures: mailbox unavailable, greylisted by recipient, message expired
  </mavis-fallback>
</mavis-widget>
```

For the `domain-health-inspector` recipe, the same envelope applies with `kind="interactive"`,
`height="460"`, no `new Chart(...)` call, and one rows list built from `sendingDns`.
