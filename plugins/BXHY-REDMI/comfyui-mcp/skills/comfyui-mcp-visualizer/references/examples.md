# ComfyUI 可视化示例

本文件给出基于 `references/data-schema.json` 的代表性完整 Widget。示例数据取自 comfy-mcp 0.12.0 与本机 ComfyUI 0.48.2 的实测返回形状，数值已脱敏且不含真实凭据。

示例覆盖组件 A（出图结果对比看板），样本量为 4 条可比记录 —— 按基础规范，5 条及以下不使用 Chart.js，KPI 与状态分布一律用 CSS/SVG 渲染。

---

## 示例：出图结果对比看板

业务问题：这一轮 4 次出图里哪些可用、哪个失败、下一轮该调什么。

数据来源：generate_image 返回的 prompt_id 与 status，fetch_outputs(inline_images=true) 的产物清单，耗时由业务层墙钟计时得出。

<mavis-widget version="mavis.widget.v1" kind="dashboard" title="出图结果对比看板" height="640" min-height="520" max-height="900" streaming="html-first" capabilities="resize,sendPrompt" theme="app" token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"本轮 4 次出图中 3 次完成、1 次因显存不足失败，平均耗时 38.2 秒","dataSource":"comfy-mcp 0.12.0 经本机 ComfyUI 0.48.2 实测返回","chartType":"kpi","datasetShape":{"rows":4,"dimensions":["status","checkpoint"],"measures":["duration_seconds"]},"interactions":[{"id":"analyze-row","label":"分析这张图","capability":"sendPrompt"},{"id":"compare-two","label":"对比这两次出图","capability":"sendPrompt"},{"id":"rerun-tune","label":"按这轮结果调参重跑","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
body{margin:0;padding:16px;background:var(--mw-bg);color:var(--mw-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:14px}
.kpi-row{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:16px}
.kpi{background:var(--mw-surface);border:1px solid var(--mw-border);border-radius:10px;padding:14px}
.kpi-label{font-size:12px;color:var(--mw-text-muted);margin-bottom:4px}
.kpi-value{font-size:24px;font-weight:700;color:var(--mw-text)}
.kpi-sub{font-size:12px;color:var(--mw-text-subtle);margin-top:4px}
.dist{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--mw-text-muted);margin-bottom:12px}
.dist-item{display:flex;align-items:center;gap:6px}
.dot{width:10px;height:10px;border-radius:3px}
.tbl-card{background:var(--mw-surface);border:1px solid var(--mw-border);border-radius:10px;padding:16px}
.tbl-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}
.tbl-title{font-size:14px;font-weight:500}
.filters{display:flex;gap:6px}
.fbtn{padding:4px 10px;border-radius:6px;border:1px solid var(--mw-border);background:var(--mw-surface);color:var(--mw-text-muted);font-size:12px;cursor:pointer;font-family:inherit}
.fbtn.on{background:var(--mw-accent);color:var(--mw-bg);border-color:var(--mw-accent)}
.data-table{width:100%;border-collapse:collapse}
.data-table th{padding:8px 10px;text-align:left;font-size:12px;font-weight:500;color:var(--mw-text-muted);background:var(--mw-surface-muted);border-bottom:1px solid var(--mw-border)}
.data-table td{padding:10px;border-bottom:1px solid var(--mw-border);font-size:13px}
.data-table tr:last-child td{border-bottom:none}
.num{text-align:right;font-variant-numeric:tabular-nums}
.prompt-cell{max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.badge{display:inline-block;padding:2px 8px;border-radius:5px;font-size:12px}
.ok{color:var(--mw-success);background:var(--mw-surface-muted)}
.bad{color:var(--mw-danger);background:var(--mw-surface-muted)}
.run{color:var(--mw-warning);background:var(--mw-surface-muted)}
.row-sel{background:var(--mw-surface-muted)}
.data-table tbody tr{cursor:pointer}
.data-table tbody tr:hover{background:var(--mw-surface-muted)}
.inspect{background:var(--mw-surface-muted);border:1px solid var(--mw-border);border-radius:10px;padding:12px;margin-top:12px;font-size:13px}
.insp-title{font-size:12px;color:var(--mw-text-muted);margin-bottom:6px}
.insp-prompt{font-family:'JetBrains Mono',monospace;font-size:12px;color:var(--mw-text);word-break:break-all}
.action-bar{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--mw-border)}
.action-btn{padding:6px 12px;border-radius:8px;border:1px solid var(--mw-border);background:var(--mw-surface);color:var(--mw-text-muted);font-size:12px;cursor:pointer;font-family:inherit}
.action-btn:hover{background:var(--mw-surface-muted);color:var(--mw-accent);border-color:var(--mw-accent)}
.empty{padding:24px;text-align:center;color:var(--mw-text-muted);font-size:13px}
</mavis-style>
  <mavis-html>
<div class="kpi-row">
  <div class="kpi"><div class="kpi-label">本轮出图</div><div class="kpi-value" id="kpi-total">4</div><div class="kpi-sub">次 generate_image</div></div>
  <div class="kpi"><div class="kpi-label">完成</div><div class="kpi-value" id="kpi-ok">3</div><div class="kpi-sub" id="kpi-ok-sub">3 张可用</div></div>
  <div class="kpi"><div class="kpi-label">失败</div><div class="kpi-value" id="kpi-bad">1</div><div class="kpi-sub" id="kpi-bad-sub">显存不足</div></div>
  <div class="kpi"><div class="kpi-label">平均耗时</div><div class="kpi-value" id="kpi-avg">38.2</div><div class="kpi-sub">秒 / 张</div></div>
</div>
<div class="dist">
  <span class="dist-item"><span class="dot" style="background:var(--mw-success)"></span>完成 3</span>
  <span class="dist-item"><span class="dot" style="background:var(--mw-danger)"></span>失败 1</span>
</div>
<div class="tbl-card">
  <div class="tbl-head">
    <div class="tbl-title">出图明细</div>
    <div class="filters">
      <button class="fbtn on" data-filter="all">全部</button>
      <button class="fbtn" data-filter="completed">完成</button>
      <button class="fbtn" data-filter="failed">失败</button>
    </div>
  </div>
  <table class="data-table">
    <thead><tr><th>提示词</th><th>底模</th><th class="num">尺寸</th><th class="num">耗时</th><th>状态</th></tr></thead>
    <tbody id="rows"></tbody>
  </table>
  <div id="empty" class="empty" style="display:none">当前筛选下没有出图记录</div>
  <div class="inspect" id="inspect">
    <div class="insp-title">已选中</div>
    <div class="insp-prompt" id="inspect-body">点击上方任意一行查看完整提示词与产物</div>
  </div>
  <div class="action-bar">
    <button class="action-btn" data-action="analyze-row">分析这张图</button>
    <button class="action-btn" data-action="compare-two">对比这两次出图</button>
    <button class="action-btn" data-action="rerun-tune">按这轮结果调参重跑</button>
  </div>
</div>
  </mavis-html>
  <mavis-data name="generations" type="json">[{"prompt_id":"a1f3c2d4e5b6","prompt":"未来主义太空猫宇航员，霓虹反射，赛博朋克都市夜景","checkpoint":"dreamShaper_v8.safetensors","status":"completed","duration_seconds":31.4,"width":1024,"height":1024,"outputs":[{"path":"outputs/space_cat_0001_.png","type":"image/png","size_bytes":1843200}],"error_code":null,"error_message":null},{"prompt_id":"b2e4d3f5a6c7","prompt":"同一个太空猫换成写实摄影风格，浅景深","checkpoint":"dreamShaper_v8.safetensors","status":"completed","duration_seconds":36.8,"width":1024,"height":1024,"outputs":[{"path":"outputs/space_cat_real_0002_.png","type":"image/png","size_bytes":2011136}],"error_code":null,"error_message":null},{"prompt_id":"c3f5e4a6b7d8","prompt":"太空猫侧脸特写，冷色调侧光","checkpoint":"dreamshaperXL.safetensors","status":"failed","duration_seconds":12.1,"width":1024,"height":1024,"outputs":[],"error_code":"oom","error_message":"显存不足：本次请求超出可用显存"},{"prompt_id":"d4a6f5b7c8e9","prompt":"太空猫与机械伙伴并肩，暖色黄昏光","checkpoint":null,"status":"completed","duration_seconds":44.5,"width":1024,"height":1024,"outputs":[{"path":"outputs/space_cat_buddy_0004_.png","type":"image/png","size_bytes":1986560}],"error_code":null,"error_message":null}]</mavis-data>
  <mavis-script>
(function(){
  var rows = window.__mavisData['generations'] || [];
  var tbody = document.getElementById('rows');
  var empty = document.getElementById('empty');
  var inspectBody = document.getElementById('inspect-body');
  var selected = [];
  var filter = 'all';
  var nf1 = new Intl.NumberFormat('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:1});
  var nf0 = new Intl.NumberFormat('zh-CN');

  function mb(b){ if (b === null || b === undefined) return null; return b / 1048576; }
  function fmtSize(b){ var m = mb(b); return m === null ? '—' : nf1.format(m) + ' MB'; }

  function statusLabel(s){
    if (s === 'completed') return {t:'完成', c:'ok'};
    if (s === 'failed') return {t:'失败', c:'bad'};
    if (s === 'running') return {t:'运行中', c:'run'};
    if (s === 'cancelled') return {t:'已取消', c:'run'};
    if (s === 'timed_out') return {t:'等待超时，仍在运行', c:'run'};
    return {t:s || '—', c:'run'};
  }
  function visible(){
    if (filter === 'all') return rows;
    return rows.filter(function(r){ return r.status === filter; });
  }
  function render(){
    var list = visible();
    tbody.innerHTML = '';
    list.forEach(function(r){
      var st = statusLabel(r.status);
      var tr = document.createElement('tr');
      tr.setAttribute('data-id', r.prompt_id);
      tr.innerHTML =
        '<td class="prompt-cell" title="' + (r.prompt||'').replace(/"/g,'&quot;') + '">' + (r.prompt||'—') + '</td>' +
        '<td>' + (r.checkpoint || '模板默认') + '</td>' +
        '<td class="num">' + (r.width ? (r.width + '×' + r.height) : '—') + '</td>' +
        '<td class="num">' + (r.duration_seconds !== null && r.duration_seconds !== undefined ? nf1.format(r.duration_seconds) + 's' : '—') + '</td>' +
        '<td><span class="badge ' + st.c + '">' + st.t + '</span>' + (r.error_message ? ' <span style="color:var(--mw-text-subtle)">' + r.error_message + '</span>' : '') + '</td>';
      tr.addEventListener('click', function(){ pick(r.prompt_id); });
      tbody.appendChild(tr);
    });
    empty.style.display = list.length ? 'none' : 'block';
    var okCount = rows.filter(function(r){ return r.status === 'completed'; }).length;
    var badCount = rows.filter(function(r){ return r.status === 'failed'; }).length;
    var durations = rows.map(function(r){ return r.duration_seconds; }).filter(function(v){ return v !== null && v !== undefined; });
    var avg = durations.length ? durations.reduce(function(a,b){ return a + b; },0) / durations.length : null;
    document.getElementById('kpi-total').textContent = nf0.format(rows.length);
    document.getElementById('kpi-ok').textContent = nf0.format(okCount);
    document.getElementById('kpi-bad').textContent = nf0.format(badCount);
    document.getElementById('kpi-avg').textContent = avg === null ? '—' : nf1.format(avg);
    document.getElementById('kpi-ok-sub').textContent = okCount + ' 张可用';
    var firstErr = rows.find(function(r){ return r.error_message; });
    document.getElementById('kpi-bad-sub').textContent = firstErr ? firstErr.error_message : '无失败记录';
    document.querySelectorAll('[data-filter]').forEach(function(b){
      b.classList.toggle('on', b.getAttribute('data-filter') === filter);
    });
  }
  function pick(id){
    var idx = selected.indexOf(id);
    if (idx >= 0) selected.splice(idx,1); else selected.push(id);
    document.querySelectorAll('#rows tr').forEach(function(tr){
      tr.classList.toggle('row-sel', selected.indexOf(tr.getAttribute('data-id')) >= 0);
    });
    var r = rows.find(function(x){ return x.prompt_id === id; });
    if (!r) return;
    var outs = (r.outputs||[]).map(function(o){ return o.type + ' · ' + fmtSize(o.size_bytes); }).join('，');
    inspectBody.textContent = '提示词：' + (r.prompt||'—') + ' ｜ 句柄：' + r.prompt_id + ' ｜ 产物：' + (outs || '无');
  }
  document.querySelectorAll('[data-filter]').forEach(function(b){
    b.addEventListener('click', function(){
      filter = b.getAttribute('data-filter');
      render();
    });
  });
  function meta(action, data){
    return {
      widgetTitle: '出图结果对比看板',
      action: action,
      selectedData: data,
      visibleFilters: { status: filter },
      userIntent: '出图结果后续分析'
    };
  }
  function pickedRows(){
    return selected.map(function(id){ return rows.find(function(x){ return x.prompt_id === id; }); }).filter(Boolean);
  }
  var analyzeBtn = document.querySelector('[data-action="analyze-row"]');
  analyzeBtn.addEventListener('click', function(){
    var picked = pickedRows();
    if (!picked.length) return;
    window.mavis.sendPrompt('请分析这次出图的构图、光影与提示词执行度，并给出下一轮可执行的调整建议。', meta('analyze-row', picked[0]));
  });
  var compareBtn = document.querySelector('[data-action="compare-two"]');
  compareBtn.addEventListener('click', function(){
    var picked = pickedRows();
    if (picked.length < 2) return;
    window.mavis.sendPrompt('请对比这两次出图，说明底模与提示词各自造成的差异，并推荐一个方向继续。', meta('compare-two', picked.slice(0,2)));
  });
  var rerunBtn = document.querySelector('[data-action="rerun-tune"]');
  rerunBtn.addEventListener('click', function(){
    window.mavis.sendPrompt('请根据这一轮出图结果，给出参数调整方案并重新出一批。', meta('rerun-tune', rows));
  });
  render();
})();
  </mavis-script>
  <mavis-fallback>
### 本轮出图结果对比

本轮共 4 次出图：3 次完成、1 次失败，完成图平均耗时 38.2 秒。唯一失败是侧脸特写那张，原因是显存不足，可先卸载已加载模型再重跑。

| 提示词 | 底模 | 尺寸 | 耗时 | 状态 |
| --- | --- | --- | --- | --- |
| 未来主义太空猫宇航员，霓虹反射 | dreamShaper_v8.safetensors | 1024×1024 | 31.4s | 完成 |
| 同一个太空猫换成写实摄影风格 | dreamShaper_v8.safetensors | 1024×1024 | 36.8s | 完成 |
| 太空猫侧脸特写，冷色调侧光 | dreamshaperXL.safetensors | 1024×1024 | 12.1s | 失败（显存不足） |
| 太空猫与机械伙伴并肩 | 模板默认 | 1024×1024 | 44.5s | 完成 |

趋势：耗时随底模体积上升；失败集中在换底模的首张，提示首次加载新底模时显存峰值更高。
  </mavis-fallback>
</mavis-widget>

---

## 示例中体现的约定

- 4 条可比记录 → 不使用 Chart.js，KPI 与状态分布用 CSS/SVG。
- `duration_seconds` 用 `Intl.NumberFormat('zh-CN')` 保留一位小数；计数用整数格式。
- 缺失底模显示「模板默认」而非空串；缺失尺寸与耗时显示「—」。
- `error_message` 显示在状态列旁，不另起整行错误区。
- 表格行点击为本地选择，不回传模型；三个动作按钮才触发 sendPrompt。
- sendPrompt 的 `text` 与 `userIntent` 均为中文，与 `conversationLanguage=zh` 一致。
- 全部 CSS 仅使用 `--mw-*` token，无硬编码色值与 fallback 写法。
- 无远程请求、无 localStorage 读取、无 eval。
