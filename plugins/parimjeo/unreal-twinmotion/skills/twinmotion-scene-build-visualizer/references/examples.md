# Reference example - scene cost and optimization audit

One complete, valid Widget built on the normalized payload in `data-schema.json`. The values below
are a representative sample for the shape only - they are not values read from a real scene.

## What the example demonstrates

- `kind="dashboard"` with `capabilities="resize,sendPrompt"` and two declared `sendPrompt`
  interactions in `<mavis-meta>`.
- Four KPI cards for the decision metrics, each with its delta against the previous measurement.
- A single-series category breakdown drawn with CSS bars, because four categories is five or fewer
  rows - Chart.js is deliberately not used here.
- A before/after comparison table that is present only because `previous` is not null.
- `--mw-*` theme tokens only; no fixed palette, no fallback values inside `var()`.
- Two local follow-ups that carry a minimal, stable payload: the heaviest category and the cost
  score.
- A text fallback that states the same numbers as the Widget.

## The example

```html
<mavis-widget
  version="mavis.widget.v1"
  kind="dashboard"
  title="Twinmotion scene cost and optimization audit"
  height="720"
  min-height="560"
  max-height="1100"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"Scene cost 62/100 with 1,840 MB estimated VRAM, both lower than the previous pass; buildings hold 1.42M of 2.45M triangles.","dataSource":"Twinmotion 2027.1 scene cost measurement produced by the unreal-twinmotion:twinmotion-scene-build workflow through the twinmotion-mcp server","chartType":"kpi","conversationLanguage":"en","interactions":[{"id":"optimize-heaviest-category","label":"Optimize the heaviest category","capability":"sendPrompt"},{"id":"explain-cost-score","label":"Explain the cost score","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
body{margin:0;padding:16px;background:var(--mw-bg);color:var(--mw-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:14px}
.kpi-row{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:8px}
.kpi{background:var(--mw-surface);border:1px solid var(--mw-border);border-radius:10px;padding:14px}
.kpi-label{font-size:12px;color:var(--mw-text-muted);margin-bottom:4px}
.kpi-value{font-size:26px;font-weight:700;color:var(--mw-text);line-height:1.1}
.kpi-unit{font-size:13px;font-weight:400;color:var(--mw-text-muted);margin-left:4px}
.kpi-delta{font-size:12px;margin-top:6px;color:var(--mw-text-muted)}
.better{color:var(--mw-success)}
.worse{color:var(--mw-danger)}
.caption{font-size:12px;color:var(--mw-text-subtle);margin:0 0 16px}
.panel{background:var(--mw-surface);border:1px solid var(--mw-border);border-radius:10px;padding:16px;margin-bottom:16px}
.panel-title{font-size:14px;font-weight:500;color:var(--mw-text);margin-bottom:12px}
.bar-row{display:grid;grid-template-columns:110px 1fr 88px;align-items:center;gap:10px;margin-bottom:8px}
.bar-label{font-size:13px;color:var(--mw-text-muted)}
.bar-track{height:14px;background:var(--mw-surface-muted);border-radius:6px;overflow:hidden}
.bar-fill{height:100%;background:var(--mw-accent);border-radius:6px}
.bar-value{font-size:12px;color:var(--mw-text-muted);text-align:right}
table{width:100%;border-collapse:collapse;font-size:13px}
th{background:var(--mw-surface-muted);color:var(--mw-text-muted);text-align:left;font-weight:500;padding:8px 10px}
td{padding:8px 10px;border-bottom:1px solid var(--mw-border);color:var(--mw-text)}
td.num{text-align:right;font-variant-numeric:tabular-nums}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.btn{font:inherit;font-size:13px;padding:8px 14px;border-radius:9px;border:1px solid var(--mw-border);background:var(--mw-surface);color:var(--mw-text);cursor:pointer}
.btn:hover{background:var(--mw-surface-muted)}
.btn:focus-visible{outline:2px solid var(--mw-accent);outline-offset:2px}
.foot{font-size:12px;color:var(--mw-text-subtle)}
  </mavis-style>
  <mavis-html>
<div class="kpi-row">
  <div class="kpi">
    <div class="kpi-label">Scene cost score</div>
    <div class="kpi-value">62<span class="kpi-unit">/ 100</span></div>
    <div class="kpi-delta better">16 points lower than the last pass</div>
  </div>
  <div class="kpi">
    <div class="kpi-label">Estimated VRAM</div>
    <div class="kpi-value">1,840<span class="kpi-unit">MB</span></div>
    <div class="kpi-delta better">770 MB lower than the last pass</div>
  </div>
  <div class="kpi">
    <div class="kpi-label">Scene objects</div>
    <div class="kpi-value">1,284</div>
    <div class="kpi-delta better">193 fewer than the last pass</div>
  </div>
  <div class="kpi">
    <div class="kpi-label">Triangles</div>
    <div class="kpi-value">2.45<span class="kpi-unit">M</span></div>
    <div class="kpi-delta better">1.73M fewer than the last pass</div>
  </div>
</div>
<div class="caption">Lower is better for every metric above. Each delta compares against the previous measurement of the same scene.</div>
<div class="panel">
  <div class="panel-title">Triangle budget by category</div>
  <div class="bar-row"><span class="bar-label">Buildings</span><div class="bar-track"><div class="bar-fill" data-cat="buildings" style="width:100%"></div></div><span class="bar-value" data-cat-value="buildings">1.42M</span></div>
  <div class="bar-row"><span class="bar-label">Vegetation</span><div class="bar-track"><div class="bar-fill" data-cat="vegetation" style="width:43.1%"></div></div><span class="bar-value" data-cat-value="vegetation">612K</span></div>
  <div class="bar-row"><span class="bar-label">Props</span><div class="bar-track"><div class="bar-fill" data-cat="props" style="width:22.4%"></div></div><span class="bar-value" data-cat-value="props">318K</span></div>
  <div class="bar-row"><span class="bar-label">Lights</span><div class="bar-track"><div class="bar-fill" data-cat="lights" style="width:7%"></div></div><span class="bar-value" data-cat-value="lights">100K</span></div>
</div>
<div class="panel">
  <div class="panel-title">Before and after the last optimization pass</div>
  <table>
    <thead><tr><th>Metric</th><th class="num">Before</th><th class="num">After</th><th class="num">Change</th></tr></thead>
    <tbody>
      <tr><td>Cost score</td><td class="num">78</td><td class="num">62</td><td class="num better">-16</td></tr>
      <tr><td>Estimated VRAM (MB)</td><td class="num">2,610</td><td class="num">1,840</td><td class="num better">-770</td></tr>
      <tr><td>Objects</td><td class="num">1,477</td><td class="num">1,284</td><td class="num better">-193</td></tr>
      <tr><td>Triangles</td><td class="num">4.18M</td><td class="num">2.45M</td><td class="num better">-1.73M</td></tr>
      <tr><td>Materials</td><td class="num">141</td><td class="num">96</td><td class="num better">-45</td></tr>
      <tr><td>Lights</td><td class="num">19</td><td class="num">14</td><td class="num better">-5</td></tr>
    </tbody>
  </table>
</div>
<div class="actions">
  <button id="opt-category" class="btn">Optimize buildings</button>
  <button id="explain-score" class="btn">Explain the cost score</button>
</div>
<div class="foot">Twinmotion 2027.1 - scene cost measurement via the twinmotion-mcp server - measured 27 Dec 2026, 13:40 UTC</div>
  </mavis-html>
  <mavis-data name="main" type="json">{"scene":"Courtyard_Residence","measuredAt":"2026-12-27T13:40:00Z","costScore":62,"vramEstimateMb":1840,"totals":{"objects":1284,"triangles":2450000,"materials":96,"lights":14},"categories":[{"id":"buildings","label":"Buildings","count":84,"triangles":1420000},{"id":"vegetation","label":"Vegetation","count":936,"triangles":612000},{"id":"props","label":"Props","count":231,"triangles":318000},{"id":"lights","label":"Lights","count":33,"triangles":100000}],"previous":{"costScore":78,"vramEstimateMb":2610,"totals":{"objects":1477,"triangles":4180000,"materials":141,"lights":19}},"provenance":{"app":"Twinmotion 2027.1","source":"scene cost measurement","mcpServer":"twinmotion-mcp"}}</mavis-data>
  <mavis-script>
(function () {
  var data = (window.__mavisData && window.__mavisData['main']) || null;
  if (!data) { return; }
  var nf = new Intl.NumberFormat('en-US');
  var cats = data.categories || [];
  var max = 0;
  cats.forEach(function (c) { if (c.triangles && c.triangles > max) { max = c.triangles; } });
  cats.forEach(function (c) {
    var fill = document.querySelector('.bar-fill[data-cat="' + c.id + '"]');
    if (fill && max > 0 && c.triangles) {
      fill.style.width = (Math.round((c.triangles / max) * 1000) / 10) + '%';
    }
  });
  var totals = data.totals || {};
  var triangleTotal = totals.triangles || 0;
  function heaviest() {
    var best = null;
    cats.forEach(function (c) { if (!best || (c.triangles || 0) > (best.triangles || 0)) { best = c; } });
    return best;
  }
  if (!window.mavis || typeof window.mavis.sendPrompt !== 'function') { return; }
  var btnCat = document.getElementById('opt-category');
  var btnScore = document.getElementById('explain-score');
  if (btnCat) {
    btnCat.addEventListener('click', function () {
      var c = heaviest();
      if (!c) { return; }
      var share = triangleTotal ? Math.round(((c.triangles || 0) / triangleTotal) * 1000) / 10 : null;
      window.mavis.sendPrompt(
        'Optimize the ' + c.label + ' category in the current Twinmotion scene - it holds ' + nf.format(c.triangles || 0) + ' of ' + nf.format(triangleTotal) + ' triangles. Propose concrete reductions and apply them.',
        {
          action: 'optimize-category',
          selectedData: { scene: data.scene, categoryId: c.id, label: c.label, count: c.count, triangles: c.triangles, triangleSharePct: share },
          userIntent: 'Optimize the heaviest category of the current Twinmotion scene and report what changed.'
        }
      );
    });
  }
  if (btnScore) {
    btnScore.addEventListener('click', function () {
      window.mavis.sendPrompt(
        'Explain the Twinmotion scene cost score for ' + (data.scene || 'the current scene') + ' and what is driving it.',
        {
          action: 'explain-cost-score',
          selectedData: { scene: data.scene, costScore: data.costScore, vramEstimateMb: data.vramEstimateMb, triangles: totals.triangles, objects: totals.objects },
          userIntent: 'Understand what drives the Twinmotion scene cost score for this scene.'
        }
      );
    });
  }
})();
  </mavis-script>
  <mavis-fallback>
Twinmotion scene cost audit for Courtyard_Residence: cost score 62 of 100 and estimated VRAM 1,840 MB, both lower than the previous measurement. The scene holds 1,284 objects and 2.45M triangles. Buildings dominate the triangle budget with 1.42M, followed by vegetation 612K, props 318K and lights 100K. Lower is better for every metric shown.
  </mavis-fallback>
</mavis-widget>
```

## Notes for authors

- Map the MCP server's own fields onto the normalized shape before rendering. The server owns the
  field names; this Skill owns the normalized contract.
- Drop the comparison table and every delta when `previous` is null.
- Drop a KPI card's delta when the matching previous value is missing. Never render a missing
  metric as zero.
- Keep the `text` and the `userIntent` of each follow-up in the language the user is speaking.
