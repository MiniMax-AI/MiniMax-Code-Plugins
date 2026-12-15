# Alpha Vantage Visualizer Examples

The example below is a complete, valid `<mavis-widget>` for recipe R1 (price and indicator dashboard), grounded in `references/data-schema.json` (`price-indicator` result). It uses 10 comparable data points and therefore renders with Chart.js inside `kind="dashboard"`.

The row values are a documentation fixture built to match the shape of `TIME_SERIES_DAILY` and `RSI` tool results; they are not live market data. The widget labels them accordingly and never presents them as real quotes.

## R1 — Price and indicator dashboard

<mavis-widget version="mavis.widget.v1" kind="dashboard" title="IBM daily price and RSI" height="880" min-height="620" max-height="1200" streaming="html-first" capabilities="resize,sendPrompt" theme="app" token-set="mavis.semantic.v1">
<mavis-meta type="json">{"summary":"IBM closed at $241.77 on 2026-03-20, down 3.52% over 10 sessions, with RSI at 38.4.","dataSource":"Documentation fixture shaped like Alpha Vantage TIME_SERIES_DAILY and RSI results; not live market data","chartType":"dashboard","datasetShape":{"rows":10,"dimensions":["date"],"measures":["close","volume","rsi"]},"interactions":[{"id":"explain-latest-rsi","label":"Explain latest RSI reading","capability":"sendPrompt"},{"id":"analyze-trend","label":"Analyze the 10-session trend","capability":"sendPrompt"}]}</mavis-meta>
<mavis-style>
* { box-sizing: border-box; }
body { margin: 0; padding: 16px; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.45; }
main { display: block; }
.head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
h1 { margin: 0; font-size: 18px; font-weight: 500; color: var(--mw-text); }
h1 .sub { font-size: 13px; font-weight: 400; color: var(--mw-text-muted); margin-left: 4px; }
.meta { margin: 3px 0 0; font-size: 12px; color: var(--mw-text-muted); }
.controls { display: flex; flex-wrap: wrap; gap: 6px; }
button { font-family: inherit; }
.ctrl { font-size: 12px; font-weight: 500; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface-muted); color: var(--mw-text-muted); cursor: pointer; transition: opacity 0.15s; }
.ctrl:hover { color: var(--mw-text); background: var(--mw-surface); }
.ctrl[aria-pressed="true"] { border-color: var(--mw-accent); color: var(--mw-text); background: var(--mw-surface); }
.ctrl:focus-visible, .action-btn:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 12px; }
.kpi { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 12px 14px; min-width: 0; }
.kpi-label { font-size: 12px; color: var(--mw-text-muted); margin-bottom: 3px; }
.kpi-value { font-size: 24px; font-weight: 700; color: var(--mw-text); line-height: 1.2; }
.kpi-sub { font-size: 12px; color: var(--mw-text-subtle); margin-top: 3px; }
.up { color: var(--mw-success); }
.down { color: var(--mw-danger); }
.chart-card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 12px; padding: 14px 16px; margin-bottom: 12px; }
.chart-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.chart-title { font-size: 14px; font-weight: 500; color: var(--mw-text); }
.chart-note { font-size: 12px; color: var(--mw-text-muted); }
.chart-wrap { position: relative; width: 100%; height: 280px; }
.rsi-wrap { position: relative; width: 100%; height: 150px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 12px; }
.action-btn { font-size: 12px; font-weight: 500; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text-muted); cursor: pointer; transition: opacity 0.15s; }
.action-btn:hover:not(:disabled) { color: var(--mw-accent); border-color: var(--mw-accent); background: var(--mw-surface-muted); }
.action-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.empty { padding: 16px; margin-bottom: 12px; text-align: center; font-size: 13px; color: var(--mw-text-muted); background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; }
.hidden { display: none; }
.provenance { margin: 0; font-size: 12px; color: var(--mw-text-muted); }
@media (max-width: 640px) { .kpi-row { grid-template-columns: repeat(2, 1fr); } }
</mavis-style>
<mavis-html>
<main>
  <div class="head">
    <div>
      <h1>IBM <span class="sub">daily price and RSI</span></h1>
      <p class="meta">2026-03-09 to 2026-03-20 · 10 sessions · USD</p>
    </div>
    <div class="controls" role="group" aria-label="Chart controls">
      <button type="button" class="ctrl" id="rsi-toggle" aria-pressed="true">RSI panel</button>
      <button type="button" class="ctrl" data-range="10" aria-pressed="true">10 sessions</button>
      <button type="button" class="ctrl" data-range="8" aria-pressed="false">8 sessions</button>
      <button type="button" class="ctrl" data-range="6" aria-pressed="false">6 sessions</button>
    </div>
  </div>
  <div class="empty hidden" id="empty-note" role="status">No price rows were returned for this range.</div>
  <div class="empty hidden" id="error-note" role="status"></div>
  <section class="kpi-row" aria-label="Key figures">
    <div class="kpi">
      <div class="kpi-label">Last close</div>
      <div class="kpi-value" id="kpi-close">$241.77</div>
      <div class="kpi-sub" id="kpi-range">2026-03-09 to 2026-03-20</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Period change</div>
      <div class="kpi-value down" id="kpi-change">-3.52%</div>
      <div class="kpi-sub">close vs first session</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Latest RSI (14)</div>
      <div class="kpi-value" id="kpi-rsi">38.4</div>
      <div class="kpi-sub">0-100 momentum index</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Average volume</div>
      <div class="kpi-value" id="kpi-volume">5.39M</div>
      <div class="kpi-sub">per session in range</div>
    </div>
  </section>
  <section class="chart-card">
    <div class="chart-head">
      <div class="chart-title">Close price and volume</div>
      <div class="chart-note">Line: close in USD (left) · bars: volume (right)</div>
    </div>
    <div class="chart-wrap"><canvas id="price-chart" role="img" aria-label="IBM daily close price line with volume bars"></canvas></div>
  </section>
  <section class="chart-card" id="rsi-card">
    <div class="chart-head">
      <div class="chart-title">RSI (14) with 30 and 70 guide levels</div>
      <div class="chart-note">Latest 38.4 on 2026-03-20</div>
    </div>
    <div class="rsi-wrap"><canvas id="rsi-chart" role="img" aria-label="IBM daily RSI line with 30 and 70 guide levels"></canvas></div>
  </section>
  <div class="actions">
    <button type="button" class="action-btn" id="btn-explain-rsi">Explain latest RSI reading</button>
    <button type="button" class="action-btn" id="btn-analyze-trend">Analyze the 10-session trend</button>
  </div>
  <p class="provenance">Source: TIME_SERIES_DAILY and RSI · sample fixture for this example, not live market data · end-of-day · as of 2026-03-20 20:05 ET. Values are rounded for display.</p>
</main>
</mavis-html>
<mavis-data name="main" type="json">
{
  "resultKind": "price-indicator",
  "provenance": {
    "sourceTools": ["TIME_SERIES_DAILY", "RSI"],
    "asOf": "2026-03-20T20:05:00-04:00",
    "dataStatus": "end-of-day",
    "notes": "Documentation fixture for this example; not live Alpha Vantage output."
  },
  "symbol": "IBM",
  "interval": "daily",
  "currency": "USD",
  "dateRange": { "start": "2026-03-09", "end": "2026-03-20" },
  "rows": [
    { "date": "2026-03-09", "open": 250.1, "high": 251.8, "low": 248.9, "close": 250.6, "volume": 3950000, "rsi": 52.1 },
    { "date": "2026-03-10", "open": 250.5, "high": 252.4, "low": 249.7, "close": 251.25, "volume": 3780000, "rsi": 53.4 },
    { "date": "2026-03-11", "open": 251.0, "high": 251.6, "low": 247.8, "close": 248.35, "volume": 4120000, "rsi": 48.7 },
    { "date": "2026-03-12", "open": 248.6, "high": 250.2, "low": 246.9, "close": 249.1, "volume": 4480000, "rsi": 49.8 },
    { "date": "2026-03-13", "open": 249.3, "high": 253.7, "low": 248.8, "close": 252.45, "volume": 5260000, "rsi": 55.6 },
    { "date": "2026-03-16", "open": 252.1, "high": 254.0, "low": 250.5, "close": 251.2, "volume": 4910000, "rsi": 54.2 },
    { "date": "2026-03-17", "open": 252.8, "high": 256.11, "low": 252.2, "close": 255.4, "volume": 5870000, "rsi": 59.8 },
    { "date": "2026-03-18", "open": 255.0, "high": 255.6, "low": 250.8, "close": 251.75, "volume": 5340000, "rsi": 53.1 },
    { "date": "2026-03-19", "open": 250.9, "high": 251.4, "low": 246.3, "close": 247.2, "volume": 5980000, "rsi": 45.9 },
    { "date": "2026-03-20", "open": 246.8, "high": 247.5, "low": 241.77, "close": 241.77, "volume": 10200000, "rsi": 38.4 }
  ]
}
</mavis-data>
<mavis-script>
(function () {
  var data = window.__mavisData || {};
  var result = data['main'] || {};
  var rows = Array.isArray(result.rows) ? result.rows.slice() : [];
  var symbol = result.symbol || '';
  var interval = result.interval || '';
  var currency = result.currency || 'USD';
  var widgetTitle = symbol + ' ' + interval + ' price and RSI';
  var state = { count: rows.length, showRsi: true };
  var priceChart = null;
  var rsiChart = null;
  var priceCanvas = document.getElementById('price-chart');
  var rsiCanvas = document.getElementById('rsi-chart');
  var rsiCard = document.getElementById('rsi-card');
  var rsiToggle = document.getElementById('rsi-toggle');
  var emptyNote = document.getElementById('empty-note');
  var errorNote = document.getElementById('error-note');
  var actions = document.querySelector('.actions');
  var btnExplain = document.getElementById('btn-explain-rsi');
  var btnTrend = document.getElementById('btn-analyze-trend');
  var rangeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-range]'));

  function priceFmt(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '--';
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
    } catch (error) {
      return value.toFixed(2) + ' ' + currency;
    }
  }
  function compactFmt(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '--';
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
  }
  function pctFmt(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '--';
    return (value >= 0 ? '+' : '') + value.toFixed(2) + '%';
  }
  function axisFmt(value) {
    var n = Number(value);
    return isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '';
  }
  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }
  function visibleRows() {
    var count = Math.min(state.count, rows.length);
    return rows.slice(rows.length - count);
  }
  function computeView(view) {
    var first = view[0] || null;
    var last = view[view.length - 1] || null;
    var change = (first && last && typeof first.close === 'number' && first.close !== 0) ? (last.close - first.close) / first.close * 100 : null;
    var volumes = view.map(function (r) { return r.volume; }).filter(function (v) { return typeof v === 'number'; });
    var avgVol = volumes.length ? volumes.reduce(function (a, b) { return a + b; }, 0) / volumes.length : null;
    var rsiRows = view.filter(function (r) { return typeof r.rsi === 'number'; });
    var latestRsi = rsiRows.length ? rsiRows[rsiRows.length - 1].rsi : null;
    return { first: first, last: last, change: change, avgVol: avgVol, latestRsi: latestRsi };
  }
  function renderKpis(view) {
    var v = computeView(view);
    setText('kpi-close', v.last ? priceFmt(v.last.close) : '--');
    var changeEl = document.getElementById('kpi-change');
    if (changeEl) {
      changeEl.textContent = pctFmt(v.change);
      changeEl.classList.remove('up', 'down');
      if (typeof v.change === 'number') changeEl.classList.add(v.change >= 0 ? 'up' : 'down');
    }
    setText('kpi-rsi', typeof v.latestRsi === 'number' ? v.latestRsi.toFixed(1) : 'Not available');
    setText('kpi-volume', typeof v.avgVol === 'number' ? compactFmt(v.avgVol) : '--');
    setText('kpi-range', (v.first ? v.first.date : '--') + ' to ' + (v.last ? v.last.date : '--'));
    if (btnExplain) btnExplain.disabled = !(v.last && typeof v.last.close === 'number' && typeof v.latestRsi === 'number');
    if (btnTrend) btnTrend.disabled = !(v.first && v.last);
  }
  function priceDatasets(view) {
    var t = window.mavisTheme.tokens;
    return [
      {
        type: 'line',
        label: 'Close',
        yAxisID: 'y',
        data: view.map(function (r) { return r.close; }),
        borderColor: t.chart1,
        backgroundColor: t.chart1 + '18',
        pointBackgroundColor: t.chart1,
        borderWidth: 2,
        pointRadius: 2.5,
        tension: 0.25,
        fill: false
      },
      {
        type: 'bar',
        label: 'Volume',
        yAxisID: 'yVolume',
        data: view.map(function (r) { return typeof r.volume === 'number' ? r.volume : null; }),
        backgroundColor: t.chart2 + '66',
        borderColor: t.chart2,
        borderWidth: 0,
        borderRadius: 4,
        barPercentage: 0.55
      }
    ];
  }
  var rsiGuides = {
    id: 'rsiGuides',
    afterDraw: function (chart) {
      if (!chart.scales || !chart.scales.y) return;
      var y = chart.scales.y;
      var area = chart.chartArea;
      var ctx = chart.ctx;
      var t = window.mavisTheme.tokens;
      [30, 70].forEach(function (value) {
        var py = y.getPixelForValue(value);
        if (py < area.top || py > area.bottom) return;
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = value === 70 ? t.warning : t.border;
        ctx.moveTo(area.left, py);
        ctx.lineTo(area.right, py);
        ctx.stroke();
        ctx.restore();
      });
    }
  };
  function buildPriceChart(view) {
    var t = window.mavisTheme.tokens;
    priceChart = new Chart(priceCanvas, {
      type: 'bar',
      data: { labels: view.map(function (r) { return r.date; }), datasets: priceDatasets(view) },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: t.surface,
            titleColor: t.text,
            bodyColor: t.textMuted,
            borderColor: t.border,
            borderWidth: 1,
            callbacks: {
              label: function (ctx) {
                if (ctx.dataset.yAxisID === 'yVolume') return 'Volume: ' + compactFmt(ctx.parsed.y);
                return 'Close: ' + priceFmt(ctx.parsed.y);
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: t.chartAxis, maxRotation: 0, maxTicksLimit: 6 } },
          y: {
            position: 'left',
            grid: { color: t.chartGrid },
            ticks: { color: t.chartAxis, callback: function (value) { return axisFmt(value); } }
          },
          yVolume: { position: 'right', beginAtZero: true, grid: { display: false }, ticks: { display: false } }
        }
      }
    });
  }
  function rsiData(view) {
    var t = window.mavisTheme.tokens;
    return {
      labels: view.map(function (r) { return r.date; }),
      datasets: [{
        label: 'RSI',
        data: view.map(function (r) { return typeof r.rsi === 'number' ? r.rsi : null; }),
        borderColor: t.chart3,
        backgroundColor: t.chart3 + '18',
        pointBackgroundColor: t.chart3,
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.25,
        spanGaps: false,
        fill: false
      }]
    };
  }
  function buildRsiChart(view) {
    var t = window.mavisTheme.tokens;
    if (!rsiCanvas) return;
    rsiChart = new Chart(rsiCanvas, {
      type: 'line',
      data: rsiData(view),
      plugins: [rsiGuides],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: t.surface,
            titleColor: t.text,
            bodyColor: t.textMuted,
            borderColor: t.border,
            borderWidth: 1,
            callbacks: {
              label: function (ctx) {
                return typeof ctx.parsed.y === 'number' ? 'RSI: ' + ctx.parsed.y.toFixed(1) : 'RSI: Not available';
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: t.chartAxis, maxRotation: 0, maxTicksLimit: 6 } },
          y: {
            min: 0,
            max: 100,
            grid: { color: t.chartGrid },
            ticks: { color: t.chartAxis, stepSize: 20 }
          }
        }
      }
    });
  }
  function applyView() {
    var view = visibleRows();
    renderKpis(view);
    if (priceChart) {
      priceChart.data.labels = view.map(function (r) { return r.date; });
      priceChart.data.datasets = priceDatasets(view);
      priceChart.update();
    }
    if (rsiChart) {
      rsiChart.data.labels = view.map(function (r) { return r.date; });
      rsiChart.data.datasets[0].data = view.map(function (r) { return typeof r.rsi === 'number' ? r.rsi : null; });
      rsiChart.update();
    }
  }
  function send(text, metadata) {
    if (window.mavis && typeof window.mavis.sendPrompt === 'function') {
      window.mavis.sendPrompt(text, metadata);
    }
  }

  if (!rows.length) {
    ['kpi-close', 'kpi-change', 'kpi-rsi', 'kpi-volume', 'kpi-range'].forEach(function (id) { setText(id, '--'); });
    if (emptyNote) emptyNote.classList.remove('hidden');
    if (actions) actions.classList.add('hidden');
    return;
  }

  rows.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  state.count = rows.length;

  if (typeof Chart === 'undefined') {
    renderKpis(visibleRows());
    if (errorNote) {
      errorNote.textContent = 'Charts could not be loaded. The figures above remain available.';
      errorNote.classList.remove('hidden');
    }
    return;
  }

  rangeButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var count = parseInt(btn.getAttribute('data-range'), 10);
      if (!count || count < 1) return;
      state.count = Math.min(count, rows.length);
      rangeButtons.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
      applyView();
    });
  });
  if (rsiToggle) {
    rsiToggle.addEventListener('click', function () {
      state.showRsi = !state.showRsi;
      rsiToggle.setAttribute('aria-pressed', state.showRsi ? 'true' : 'false');
      if (rsiCard) rsiCard.classList.toggle('hidden', !state.showRsi);
      if (state.showRsi && rsiChart) rsiChart.resize();
    });
  }
  if (btnExplain) {
    btnExplain.addEventListener('click', function () {
      var view = visibleRows();
      var v = computeView(view);
      if (!v.last || typeof v.latestRsi !== 'number') return;
      send('Explain the latest RSI reading for ' + symbol + ' on ' + v.last.date + '.', {
        widgetTitle: widgetTitle,
        action: 'explain-latest-rsi',
        selectedData: { symbol: symbol, interval: interval, date: v.last.date, close: v.last.close, rsi: v.latestRsi },
        userIntent: 'Explain the latest RSI reading for the visible session.'
      });
    });
  }
  if (btnTrend) {
    btnTrend.addEventListener('click', function () {
      var view = visibleRows();
      var v = computeView(view);
      if (!v.first || !v.last) return;
      send('Analyze the ' + interval + ' price and RSI trend for ' + symbol + ' from ' + v.first.date + ' to ' + v.last.date + '.', {
        widgetTitle: widgetTitle,
        action: 'analyze-trend',
        selectedData: {
          symbol: symbol,
          interval: interval,
          dateRange: { start: v.first.date, end: v.last.date },
          lastClose: v.last.close,
          periodChangePct: typeof v.change === 'number' ? Number(v.change.toFixed(2)) : null
        },
        userIntent: 'Analyze the visible price and RSI trend for the selected range.'
      });
    });
  }
  window.addEventListener('mavis:theme-change', function () {
    var nt = window.mavisTheme.tokens;
    if (priceChart) {
      var ds = priceChart.data.datasets;
      if (ds[0]) {
        ds[0].borderColor = nt.chart1;
        ds[0].backgroundColor = nt.chart1 + '18';
        ds[0].pointBackgroundColor = nt.chart1;
      }
      if (ds[1]) {
        ds[1].backgroundColor = nt.chart2 + '66';
        ds[1].borderColor = nt.chart2;
      }
      priceChart.options.scales.x.ticks.color = nt.chartAxis;
      priceChart.options.scales.y.ticks.color = nt.chartAxis;
      priceChart.options.scales.y.grid.color = nt.chartGrid;
      priceChart.options.plugins.tooltip.backgroundColor = nt.surface;
      priceChart.options.plugins.tooltip.titleColor = nt.text;
      priceChart.options.plugins.tooltip.bodyColor = nt.textMuted;
      priceChart.options.plugins.tooltip.borderColor = nt.border;
      priceChart.update('none');
    }
    if (rsiChart) {
      var rds = rsiChart.data.datasets[0];
      if (rds) {
        rds.borderColor = nt.chart3;
        rds.backgroundColor = nt.chart3 + '18';
        rds.pointBackgroundColor = nt.chart3;
      }
      rsiChart.options.scales.x.ticks.color = nt.chartAxis;
      rsiChart.options.scales.y.ticks.color = nt.chartAxis;
      rsiChart.options.scales.y.grid.color = nt.chartGrid;
      rsiChart.options.plugins.tooltip.backgroundColor = nt.surface;
      rsiChart.options.plugins.tooltip.titleColor = nt.text;
      rsiChart.options.plugins.tooltip.bodyColor = nt.textMuted;
      rsiChart.options.plugins.tooltip.borderColor = nt.border;
      rsiChart.update('none');
    }
  });

  var initialView = visibleRows();
  renderKpis(initialView);
  buildPriceChart(initialView);
  buildRsiChart(initialView);
})();
</mavis-script>
<mavis-fallback>
### IBM daily price and RSI (sample fixture)
From 2026-03-09 to 2026-03-20 (10 sessions), IBM closed at $241.77, down 3.52% over the window. The latest RSI (14) is 38.4 and average volume is 5.39M per session.
- Last close: $241.77 (2026-03-20)
- Latest RSI: 38.4
- Period change: -3.52%
- Average volume: 5.39M
- Peak close in window: $255.40 (2026-03-17)
Source: TIME_SERIES_DAILY and RSI; sample fixture for this example, not live market data; end-of-day; as of 2026-03-20 20:05 ET.
</mavis-fallback>
</mavis-widget>

## Other recipes

- **R2 multi-asset comparison** renders the `multi-asset-comparison` payload as `kind="chart"`: a custom HTML legend with each asset's total return %, one Chart.js line chart of normalized percent change on a common base date, and one `sendPrompt` follow-up for the leading and lagging asset. Use CSS bench bars and no Chart.js when 5 or fewer points are plotted.
- **R3 earnings and fundamentals view** renders the `earnings-fundamentals` payload as `kind="dashboard"`: latest-quarter KPI cards, a grouped reported-versus-estimated EPS bar chart (Chart.js for 6 or more plotted values, CSS bench bars for 5 or fewer), a quarter inspector, and one `sendPrompt` follow-up for the selected quarter's surprise. Missing EPS, revenue, or net income values show "Not available" and are never plotted as zero.
