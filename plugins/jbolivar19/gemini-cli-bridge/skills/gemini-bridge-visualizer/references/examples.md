# Ejemplos del panel de uso de Gemini

Ejemplo representativo y completo, grounded en `references/data-schema.json`. Usa 4 filas
comparables, asi que el renderizador es CSS/SVG: las barras se construyen con HTML y CSS,
sin ninguna libreria de graficos instanciada.

## Ejemplo: comparativa de coste y latencia por combinacion

Datos de entrada (resultado de `gemini_usage` con 4 combinaciones medidas):

```json
{
  "generated_at": "2026-12-01T15:10:00.000Z",
  "source": "registro de consultas al CLI de Gemini (usage.jsonl del plugin)",
  "totals": {
    "calls": 24,
    "total_tokens": 314880,
    "avg_duration_s": 11.4,
    "combinations": 4
  },
  "rows": [
    {
      "id": "gemini-4-hydrogen::high",
      "model": "gemini-4-hydrogen",
      "effort": "high",
      "model_label": "Gemini 4 Hydrogen",
      "calls": 12,
      "avg_duration_s": 14.8,
      "avg_input_tokens": 12340,
      "avg_output_tokens": 640,
      "avg_thinking_tokens": 410,
      "total_tokens": 160680,
      "last_conversation_id": "5f0da440-80c6-4fc3-9d56-bda1abf1f533"
    },
    {
      "id": "gemini-4-hydrogen::low",
      "model": "gemini-4-hydrogen",
      "effort": "low",
      "model_label": "Gemini 4 Hydrogen",
      "calls": 8,
      "avg_duration_s": 7.2,
      "avg_input_tokens": 12110,
      "avg_output_tokens": 190,
      "avg_thinking_tokens": 95,
      "total_tokens": 98320,
      "last_conversation_id": null
    },
    {
      "id": "gemini-4-hydrogen::medium",
      "model": "gemini-4-hydrogen",
      "effort": "medium",
      "model_label": "Gemini 4 Hydrogen",
      "calls": 3,
      "avg_duration_s": 10.1,
      "avg_input_tokens": 12260,
      "avg_output_tokens": 390,
      "avg_thinking_tokens": 220,
      "total_tokens": 38610,
      "last_conversation_id": null
    },
    {
      "id": "gemini-4-hydrogen::xhigh",
      "model": "gemini-4-hydrogen",
      "effort": "xhigh",
      "model_label": "Gemini 4 Hydrogen",
      "calls": 1,
      "avg_duration_s": 26.4,
      "avg_input_tokens": 12770,
      "avg_output_tokens": 890,
      "avg_thinking_tokens": 720,
      "total_tokens": 17270,
      "last_conversation_id": null
    }
  ]
}
```

Widget resultante:

<mavis-widget
  version="mavis.widget.v1"
  kind="dashboard"
  title="Coste y latencia por nivel de esfuerzo en Gemini"
  height="760"
  min-height="560"
  max-height="1100"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"El esfuerzo alto concentra la mitad de las consultas y los tokens, mientras xhigh multiplica la latencia por casi cuatro.","dataSource":"registro de consultas al CLI de Gemini (usage.jsonl del plugin)","chartType":"kpi","datasetShape":{"rows":4,"dimensions":["model","effort"],"measures":["calls","total_tokens","avg_duration_s"]},"interactions":[{"id":"drill-combo","label":"Comparar esta combinacion en detalle","capability":"sendPrompt"},{"id":"explain-latency","label":"Explicar que nivel de esfuerzo conviene","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
    body { margin: 0; padding: 16px; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; }
    .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 16px; }
    .kpi { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 14px; }
    .kpi-label { font-size: 12px; color: var(--mw-text-muted); margin-bottom: 4px; }
    .kpi-value { font-size: 24px; font-weight: 700; color: var(--mw-text); }
    .kpi-note { font-size: 12px; color: var(--mw-text-subtle); margin-top: 4px; }
    .card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 16px; margin-bottom: 14px; }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
    .card-title { font-size: 14px; font-weight: 500; }
    .legend { display: flex; gap: 16px; font-size: 12px; color: var(--mw-text-muted); }
    .legend-item { display: flex; align-items: center; gap: 6px; }
    .legend-dot { width: 10px; height: 10px; border-radius: 3px; }
    .toggle { display: flex; gap: 6px; }
    .toggle-btn { font: inherit; font-size: 12px; padding: 4px 10px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text-muted); cursor: pointer; }
    .toggle-btn[aria-pressed="true"] { background: var(--mw-surface-muted); color: var(--mw-text); border-color: var(--mw-accent); }
    .bench { display: grid; grid-template-columns: 148px 1fr 84px; gap: 12px; align-items: center; padding: 7px 0; border-radius: 8px; }
    .bench[data-selected="true"] { background: var(--mw-surface-muted); }
    .bench-label { font-size: 13px; color: var(--mw-text); }
    .bench-track { height: 18px; background: var(--mw-surface-muted); border-radius: 6px; overflow: hidden; }
    .bench-fill { height: 100%; background: var(--mw-accent); border-radius: 6px; }
    .bench-val { font-size: 13px; font-weight: 500; color: var(--mw-text); text-align: right; font-variant-numeric: tabular-nums; }
    .table { width: 100%; border-collapse: collapse; }
    .table th { padding: 8px 12px; text-align: left; font-size: 12px; font-weight: 500; color: var(--mw-text-muted); background: var(--mw-surface-muted); border-bottom: 1px solid var(--mw-border); }
    .table th.num { text-align: right; }
    .table td { padding: 9px 12px; border-bottom: 1px solid var(--mw-border); font-size: 13px; }
    .table td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .table tr:last-child td { border-bottom: none; }
    .hint { font-size: 12px; color: var(--mw-text-subtle); margin-top: 10px; }
  </mavis-style>
  <mavis-html>
    <div class="kpi-row">
      <div class="kpi clickable" data-action="explain-latency">
        <div class="kpi-label">Consultas</div>
        <div class="kpi-value" id="kpi-calls">24</div>
        <div class="kpi-note">Pulsar para ver que nivel conviene</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Tokens totales</div>
        <div class="kpi-value" id="kpi-tokens">314.880</div>
        <div class="kpi-note">Entrada, salida y razonamiento</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Latencia media</div>
        <div class="kpi-value" id="kpi-latency">11,4 s</div>
        <div class="kpi-note">Por consulta registrada</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Combinaciones</div>
        <div class="kpi-value" id="kpi-combos">4</div>
        <div class="kpi-note">Modelo y esfuerzo medidos</div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">Coste por combinacion modelo y esfuerzo</div>
        <div class="toggle">
          <button class="toggle-btn" type="button" data-metric="total_tokens" aria-pressed="true">Tokens</button>
          <button class="toggle-btn" type="button" data-metric="avg_duration_s" aria-pressed="false">Latencia</button>
        </div>
      </div>
      <div class="legend">
        <span class="legend-item"><span class="legend-dot" style="background: var(--mw-chart-1);"></span>Tokens totales</span>
        <span class="legend-item"><span class="legend-dot" style="background: var(--mw-chart-2);"></span>Latencia media</span>
      </div>
      <div id="benches"></div>
      <p class="hint">Pulsar una barra para comparar esa combinacion en detalle.</p>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">Desglose por combinacion</div>
      </div>
      <table class="table">
        <thead>
          <tr>
            <th>Esfuerzo</th>
            <th class="num">Consultas</th>
            <th class="num">Latencia media</th>
            <th class="num">Tokens entrada</th>
            <th class="num">Tokens salida</th>
            <th class="num">Tokens total</th>
          </tr>
        </thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </mavis-html>
  <mavis-data name="main" type="json">[{"id":"gemini-4-hydrogen::high","model":"gemini-4-hydrogen","effort":"high","model_label":"Gemini 4 Hydrogen","calls":12,"avg_duration_s":14.8,"avg_input_tokens":12340,"avg_output_tokens":640,"avg_thinking_tokens":410,"total_tokens":160680,"last_conversation_id":"5f0da440-80c6-4fc3-9d56-bda1abf1f533"},{"id":"gemini-4-hydrogen::low","model":"gemini-4-hydrogen","effort":"low","model_label":"Gemini 4 Hydrogen","calls":8,"avg_duration_s":7.2,"avg_input_tokens":12110,"avg_output_tokens":190,"avg_thinking_tokens":95,"total_tokens":98320,"last_conversation_id":null},{"id":"gemini-4-hydrogen::medium","model":"gemini-4-hydrogen","effort":"medium","model_label":"Gemini 4 Hydrogen","calls":3,"avg_duration_s":10.1,"avg_input_tokens":12260,"avg_output_tokens":390,"avg_thinking_tokens":220,"total_tokens":38610,"last_conversation_id":null},{"id":"gemini-4-hydrogen::xhigh","model":"gemini-4-hydrogen","effort":"xhigh","model_label":"Gemini 4 Hydrogen","calls":1,"avg_duration_s":26.4,"avg_input_tokens":12770,"avg_output_tokens":890,"avg_thinking_tokens":720,"total_tokens":17270,"last_conversation_id":null}]</mavis-data>
  <mavis-script>
    (function () {
      var rows = window.__mavisData['main'] || [];
      var nf = new Intl.NumberFormat('es-CO');
      var metric = 'total_tokens';
      var selected = null;

      var benches = document.getElementById('benches');
      var tbody = document.getElementById('rows');

      function valueOf(row, key) {
        return key === 'avg_duration_s' ? row.avg_duration_s : row.total_tokens;
      }

      function unit(key) {
        return key === 'avg_duration_s' ? ' s' : '';
      }

      function render() {
        var max = 0;
        rows.forEach(function (r) { max = Math.max(max, valueOf(r, metric)); });
        if (max <= 0) max = 1;

        benches.innerHTML = '';
        rows.forEach(function (row) {
          var pct = Math.round((valueOf(row, metric) / max) * 100);
          var bench = document.createElement('div');
          bench.className = 'bench';
          bench.setAttribute('data-selected', String(selected === row.id));
          bench.setAttribute('data-action', 'drill-combo');
          bench.setAttribute('data-id', row.id);
          bench.setAttribute('role', 'button');
          bench.setAttribute('tabindex', '0');
          bench.innerHTML =
            '<span class="bench-label">' + row.model_label + ' &middot; ' + row.effort + '</span>' +
            '<span class="bench-track"><span class="bench-fill" style="display:block;width:' + pct + '%;"></span></span>' +
            '<span class="bench-val">' + nf.format(valueOf(row, metric)) + unit(metric) + '</span>';
          bench.addEventListener('click', function () { drill(row); });
          bench.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); drill(row); }
          });
          benches.appendChild(bench);
        });
      }

      function renderTable() {
        tbody.innerHTML = '';
        rows.forEach(function (row) {
          var tr = document.createElement('tr');
          tr.innerHTML =
            '<td>' + row.effort + '</td>' +
            '<td class="num">' + nf.format(row.calls) + '</td>' +
            '<td class="num">' + nf.format(row.avg_duration_s) + ' s</td>' +
            '<td class="num">' + nf.format(row.avg_input_tokens) + '</td>' +
            '<td class="num">' + nf.format(row.avg_output_tokens) + '</td>' +
            '<td class="num">' + nf.format(row.total_tokens) + '</td>';
          tbody.appendChild(tr);
        });
      }

      function drill(row) {
        selected = row.id;
        render();
        window.mavis.sendPrompt(
          'Compara en detalle la combinacion ' + row.model_label + ' con esfuerzo ' + row.effort +
          ': su latencia media, sus tokens y si compensa frente a los demas niveles.',
          {
            widgetTitle: 'Coste y latencia por nivel de esfuerzo en Gemini',
            action: 'drill-combo',
            selectedData: {
              id: row.id,
              model: row.model,
              effort: row.effort,
              calls: row.calls,
              avg_duration_s: row.avg_duration_s,
              total_tokens: row.total_tokens
            },
            visibleFilters: { metric: metric },
            userIntent: 'comparar en detalle una combinacion de modelo y esfuerzo'
          }
        );
      }

      document.querySelectorAll('.toggle-btn[data-metric]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          metric = btn.getAttribute('data-metric');
          document.querySelectorAll('.toggle-btn[data-metric]').forEach(function (other) {
            other.setAttribute('aria-pressed', String(other === btn));
          });
          render();
        });
      });

      document.querySelector('[data-action="explain-latency"]').addEventListener('click', function () {
        var slowest = rows.slice().sort(function (a, b) { return b.avg_duration_s - a.avg_duration_s; })[0];
        window.mavis.sendPrompt(
          'Explica que nivel de esfuerzo de Gemini conviene usar segun la latencia y el coste medidos, y cual descartar.',
          {
            widgetTitle: 'Coste y latencia por nivel de esfuerzo en Gemini',
            action: 'explain-latency',
            selectedData: { totals: { calls: 24, total_tokens: 314880, avg_duration_s: 11.4 }, slowest: slowest },
            visibleFilters: { metric: metric },
            userIntent: 'recomendar un nivel de esfuerzo segun coste y latencia medidos'
          }
        );
      });

      render();
      renderTable();
    })();
  </mavis-script>
  <mavis-fallback>### Coste y latencia por nivel de esfuerzo en Gemini

24 consultas registradas, 314.880 tokens en total y 11,4 s de latencia media, repartidas en 4 combinaciones de modelo y esfuerzo.

| Esfuerzo | Consultas | Latencia media | Tokens entrada | Tokens salida | Tokens total |
| --- | --- | --- | --- | --- | --- |
| high | 12 | 14,8 s | 12.340 | 640 | 160.680 |
| low | 8 | 7,2 s | 12.110 | 190 | 98.320 |
| medium | 3 | 10,1 s | 12.260 | 390 | 38.610 |
| xhigh | 1 | 26,4 s | 12.770 | 890 | 17.270 |

El esfuerzo `high` concentra la mitad de las consultas y de los tokens; `xhigh` multiplica la latencia por casi cuatro con una sola consulta; `low` es el mas rapido con 7,2 s de media.

Procedencia: registro de consultas al CLI de Gemini (usage.jsonl del plugin).</mavis-fallback>
</mavis-widget>
