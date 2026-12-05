# 完整示例

下面是一份可以直接照抄的完整卡片：status-dashboard，数据取自一份脱敏后的示例采集结果：两个实例、每个实例一条隧道。

数据点少（2 个实例 + 2 条隧道），不足 6 个，所以用 CSS 和表格，**不调用 `new Chart(...)`**。

注意 `tunnels[]` 里没有「是否在监听」这个字段——监听结果在 `connectivity.proxies[]` 里，按隧道名对上即可。

```html
<mavis-widget
  version="mavis.widget.v1"
  kind="dashboard"
  title="本机 FRP 状态"
  height="680"
  min-height="480"
  max-height="960"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"两个 frp 服务端实例都已登记，本次详查的实例服务运行中、隧道在监听、公网入口可访问","dataSource":"frp-status 采集的本机 frpc 实例列表、状态与连通性自检结果","chartType":"kpi","interactions":[{"id":"drill-tunnel","label":"追问隧道连通性","capability":"sendPrompt"},{"id":"drill-public","label":"追问公网入口","capability":"sendPrompt"},{"id":"drill-instance","label":"追问实例状态","capability":"sendPrompt"},{"id":"run-steps","label":"整理排障步骤","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>
    body { margin: 0; padding: 16px; background: var(--mw-bg); color: var(--mw-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.5; }
    .card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 12px; padding: 16px; margin-bottom: 12px; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .headline { font-size: 18px; font-weight: 500; margin: 0; }
    .tag { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; border: 1px solid var(--mw-border); color: var(--mw-text-muted); }
    .tag.ok { border-color: var(--mw-success); color: var(--mw-success); }
    .tag.bad { border-color: var(--mw-danger); color: var(--mw-danger); }
    .tag.warn { border-color: var(--mw-warning); color: var(--mw-warning); }
    .kpi-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 12px 0; }
    .kpi { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 14px; }
    .kpi-label { font-size: 12px; color: var(--mw-text-muted); margin-bottom: 4px; }
    .kpi-value { font-size: 24px; font-weight: 700; color: var(--mw-text); }
    .kpi-sub { font-size: 12px; color: var(--mw-text-muted); margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; }
    th { padding: 8px 12px; text-align: left; font-size: 12px; font-weight: 500; color: var(--mw-text-muted); background: var(--mw-surface-muted); border-bottom: 1px solid var(--mw-border); }
    td { padding: 10px 12px; border-bottom: 1px solid var(--mw-border); font-size: 14px; }
    tr:last-child td { border-bottom: none; }
    tr.clickable { cursor: pointer; }
    tr.clickable:hover td { background: var(--mw-surface-muted); }
    .list { display: flex; flex-direction: column; gap: 8px; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 10px; border: 1px solid var(--mw-border); border-radius: 8px; }
    .row.clickable { cursor: pointer; }
    .row.clickable:hover { border-color: var(--mw-accent); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    button { font: inherit; font-size: 12px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text-muted); cursor: pointer; }
    button:hover { color: var(--mw-accent); border-color: var(--mw-accent); }
    button:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
    .meta { font-size: 12px; color: var(--mw-text-subtle); margin-top: 8px; }
  </mavis-style>
  <mavis-html>
    <div class="card">
      <div class="head">
        <p class="headline" id="title">frp 服务状态</p>
        <span class="tag ok" id="state-tag">运行中</span>
      </div>
      <div class="kpi-row">
        <div class="kpi">
          <div class="kpi-label">服务</div>
          <div class="kpi-value" id="kpi-service">运行中</div>
          <div class="kpi-sub" id="kpi-service-sub">PID 4242 · 已运行 2 小时 5 分</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">隧道</div>
          <div class="kpi-value" id="kpi-tunnels">1</div>
          <div class="kpi-sub" id="kpi-tunnels-sub">1 条都在监听</div>
        </div>
        <div class="kpi clickable" id="kpi-public" role="button" tabindex="0">
          <div class="kpi-label">公网入口</div>
          <div class="kpi-value" id="kpi-public-value">200</div>
          <div class="kpi-sub" id="kpi-public-sub">HTTP 200 · 91 ms</div>
        </div>
      </div>
      <div class="meta" id="collected-at"></div>
    </div>
    <div class="card" id="instances-card">
      <div class="head">
        <p class="headline" style="font-size:14px; margin:0;">本机实例</p>
        <span class="muted" style="font-size:12px;">共 <span id="instance-count">0</span> 个</span>
      </div>
      <div class="list" id="instance-list"></div>
    </div>
    <div class="card">
      <p class="headline" style="font-size:14px; margin:0 0 10px;">隧道</p>
      <table>
        <thead><tr><th>名称</th><th>类型</th><th>本地地址</th><th>加密</th><th>密钥</th><th>本地端口</th></tr></thead>
        <tbody id="tunnel-rows"></tbody>
      </table>
      <p class="meta" id="tunnel-empty" hidden>配置里没有隧道。</p>
      <div class="actions">
        <button type="button" id="toggle-problems">只看异常</button>
      </div>
    </div>
    <div class="card">
      <p class="headline" style="font-size:14px; margin:0 0 10px;">连通性</p>
      <div class="list" id="check-list"></div>
      <div class="actions">
        <button type="button" id="act-steps">把自检结果整理成排障步骤</button>
      </div>
    </div>
  </mavis-html>
  <mavis-data name="main" type="json">{"generatedAt":"2026-01-01T00:00:00.000Z","instance":{"id":"primary","name":"主实例","label":"local.frpc.primary"},"instances":[{"id":"primary","name":"主实例","label":"local.frpc.primary","state":"running","loaded":true,"pid":4242,"active":true},{"id":"backup","name":"备用实例","label":"local.frpc.backup","state":"not running","loaded":true,"pid":null,"active":false}],"activeInstance":"primary","service":{"loaded":true,"state":"running","pid":4242,"uptimeText":"2 小时 5 分","version":"0.66.0","autostart":{"configured":true,"runAtLoad":true,"disabled":false},"configPendingRestart":false},"tunnels":[{"name":"demo-web","type":"stcp","localIP":"127.0.0.1","localPort":3000,"useEncryption":true,"secretKeySet":true}],"connectivity":{"checkedAt":"2026-01-01T00:00:01.000Z","frps":{"target":"frps.example.com:7000","ok":true,"ms":23,"error":null},"proxies":[{"name":"demo-web","target":"127.0.0.1:3000","ok":true,"ms":22,"error":null}],"public":{"url":"https://example.com/","ok":true,"status":200,"ms":91,"error":null}}}</mavis-data>
  <mavis-script>
    var data = window.__mavisData['main'];
    var tunnels = data.tunnels || [];
    var check = data.connectivity;
    var instances = data.instances || [];
    var proxyByName = {};
    ((check && check.proxies) || []).forEach(function (p) { proxyByName[p.name] = p; });
    var rows = document.getElementById('tunnel-rows');
    var empty = document.getElementById('tunnel-empty');
    var onlyProblems = false;

    function instanceState(item) {
      if (item.state === 'running') return '运行中' + (item.pid ? '（PID ' + item.pid + '）' : '');
      if (item.loaded) return '已加载，未运行';
      return '未加载';
    }

    function listenText(tunnel) {
      var probe = proxyByName[tunnel.name];
      if (!probe) return '未检测';
      if (probe.ok !== true) return '连不上';
      return '在监听 · ' + probe.ms + ' ms';
    }

    function renderInstances() {
      var card = document.getElementById('instances-card');
      var list = document.getElementById('instance-list');
      document.getElementById('instance-count').textContent = String(instances.length);
      if (!instances.length) { card.hidden = true; return; }
      card.hidden = false;
      list.replaceChildren();
      var shown = onlyProblems
        ? instances.filter(function (i) { return i.state !== 'running'; })
        : instances;
      if (!shown.length) {
        var none = document.createElement('p');
        none.className = 'meta';
        none.textContent = '没有异常的实例。';
        list.appendChild(none);
        return;
      }
      shown.forEach(function (item) {
        var row = document.createElement('div');
        row.className = 'row';
        if (item.state !== 'running') { row.className = 'row clickable'; row.setAttribute('data-action', 'drill-instance'); row.setAttribute('data-instance', item.id); }
        var left = document.createElement('span');
        left.textContent = item.name + (item.active ? '（当前）' : '');
        var right = document.createElement('span');
        var tag = document.createElement('span');
        tag.className = 'tag ' + (item.state === 'running' ? 'ok' : 'warn');
        tag.textContent = instanceState(item);
        right.appendChild(tag);
        row.appendChild(left);
        row.appendChild(right);
        list.appendChild(row);
      });
    }

    function renderTunnels() {
      rows.replaceChildren();
      if (!tunnels.length) { empty.hidden = false; return; }
      empty.hidden = true;
      var list = onlyProblems
        ? tunnels.filter(function (t) { var p = proxyByName[t.name]; return p && p.ok !== true; })
        : tunnels;
      if (!list.length) {
        var none = document.createElement('tr');
        var cell = document.createElement('td');
        cell.colSpan = 6;
        cell.textContent = '没有异常的隧道。';
        none.appendChild(cell);
        rows.appendChild(none);
        return;
      }
      list.forEach(function (t) {
        var tr = document.createElement('tr');
        var probe = proxyByName[t.name];
        if (probe && probe.ok !== true) { tr.className = 'clickable'; tr.setAttribute('data-action', 'drill-tunnel'); tr.setAttribute('data-name', t.name); }
        [t.name, t.type, t.localIP + ':' + t.localPort, t.useEncryption ? '开' : '关', t.secretKeySet ? '已配置' : '未设置', listenText(t)].forEach(function (value) {
          var td = document.createElement('td');
          td.textContent = value;
          tr.appendChild(td);
        });
        rows.appendChild(tr);
      });
    }

    function renderChecks() {
      var list = document.getElementById('check-list');
      list.replaceChildren();
      if (!check) {
        var p = document.createElement('p');
        p.className = 'meta';
        p.textContent = '未检测：这次没有跑连通性自检。';
        list.appendChild(p);
        return;
      }
      var items = [];
      if (check.frps) items.push({ label: 'frps ' + check.frps.target, ok: check.frps.ok, detail: check.frps.ok ? check.frps.ms + ' ms' : (check.frps.error || '连不上'), id: '' });
      (check.proxies || []).forEach(function (p) { items.push({ label: '本地 ' + p.name + ' ' + p.target, ok: p.ok, detail: p.ok ? p.ms + ' ms' : (p.error || '连不上'), id: p.name }); });
      if (check.public) items.push({ label: '公网入口 ' + check.public.url, ok: check.public.ok, detail: check.public.ok ? 'HTTP ' + check.public.status + ' · ' + check.public.ms + ' ms' : (check.public.error || '不可达'), id: 'public' });
      items.forEach(function (item) {
        var row = document.createElement('div');
        row.className = 'row';
        if (item.id) { row.className = 'row clickable'; row.setAttribute('data-action', 'drill-tunnel'); row.setAttribute('data-name', item.id); }
        var left = document.createElement('span');
        left.textContent = item.label;
        var right = document.createElement('span');
        var tag = document.createElement('span');
        tag.className = 'tag ' + (item.ok ? 'ok' : 'bad');
        tag.textContent = item.ok ? '正常' : '异常';
        right.appendChild(tag);
        var detail = document.createElement('span');
        detail.className = 'meta';
        detail.textContent = item.detail;
        right.appendChild(detail);
        row.appendChild(left);
        row.appendChild(right);
        list.appendChild(row);
      });
    }

    var listenCount = tunnels.filter(function (t) { var p = proxyByName[t.name]; return p && p.ok === true; }).length;
    document.getElementById('kpi-tunnels').textContent = String(tunnels.length);
    document.getElementById('kpi-tunnels-sub').textContent = check ? listenCount + ' 条都在监听' : '未检测';
    if (data.instance) document.getElementById('title').textContent = data.instance.name + ' · frp 服务状态';
    if (data.service) {
      document.getElementById('kpi-service').textContent = data.service.state;
      document.getElementById('kpi-service-sub').textContent = 'PID ' + (data.service.pid || '—') + (data.service.uptimeText ? ' · 已运行 ' + data.service.uptimeText : '');
      var tag = document.getElementById('state-tag');
      tag.className = 'tag ' + (data.service.state === 'running' ? 'ok' : 'bad');
    }
    if (check && check.public) {
      document.getElementById('kpi-public-value').textContent = check.public.ok ? String(check.public.status) : '不可达';
      document.getElementById('kpi-public-sub').textContent = check.public.ok ? 'HTTP ' + check.public.status + ' · ' + check.public.ms + ' ms' : (check.public.error || '不可达');
    }
    if (data.generatedAt) {
      document.getElementById('collected-at').textContent = '采集时间 ' + data.generatedAt.replace('T', ' ').replace('Z', '') + ' · 一次快照，不是实时面板';
    }
    renderInstances();
    renderTunnels();
    renderChecks();

    document.getElementById('toggle-problems').addEventListener('click', function () {
      onlyProblems = !onlyProblems;
      this.textContent = onlyProblems ? '显示全部' : '只看异常';
      renderInstances();
      renderTunnels();
    });

    document.getElementById('kpi-public').addEventListener('click', function () {
      if (!check || !check.public) return;
      window.mavis.sendPrompt('公网入口返回的是隧道问题还是 Nginx 问题？', {
        widgetTitle: '本机 FRP 状态',
        action: 'drill-public',
        selectedData: check.public,
        visibleFilters: { onlyProblems: onlyProblems },
        userIntent: '判断公网入口异常出在隧道还是 Nginx'
      });
    });

    document.addEventListener('click', function (event) {
      var row = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
      if (!row) return;
      var action = row.getAttribute('data-action');
      if (action === 'drill-instance') {
        var id = row.getAttribute('data-instance');
        var inst = instances.filter(function (i) { return i.id === id; })[0];
        if (!inst) return;
        window.mavis.sendPrompt('这个实例的 frp 为什么没跑起来？', {
          widgetTitle: '本机 FRP 状态',
          action: 'drill-instance',
          selectedData: inst,
          visibleFilters: { onlyProblems: onlyProblems },
          userIntent: '解释这个实例没跑起来的原因'
        });
        return;
      }
      var name = row.getAttribute('data-name');
      var tunnel = tunnels.filter(function (t) { return t.name === name; })[0];
      if (!tunnel) return;
      window.mavis.sendPrompt('这条隧道为什么连不上？', {
        widgetTitle: '本机 FRP 状态',
        action: 'drill-tunnel',
        selectedData: tunnel,
        visibleFilters: { onlyProblems: onlyProblems },
        userIntent: '解释这条隧道连不上的原因'
      });
    });

    document.getElementById('act-steps').addEventListener('click', function () {
      window.mavis.sendPrompt('把这次自检结果整理成排障步骤。', {
        widgetTitle: '本机 FRP 状态',
        action: 'run-steps',
        selectedData: check,
        visibleFilters: { onlyProblems: onlyProblems },
        userIntent: '把自检结果整理成排障步骤'
      });
    });
  </mavis-script>
  <mavis-fallback>
本机登记了 2 个 frp 服务端实例。本次详查的是「主实例」：服务运行中（PID 4242，已运行 2 小时 5 分），隧道 demo-web 在监听（22 ms），公网入口返回 HTTP 200（91 ms），到 frps frps.example.com:7000 的连接耗时 23 ms。另一个实例「备用实例」已加载但未运行。采集于 2026-01-01 00:00，是一次快照而非实时面板。
  </mavis-fallback>
</mavis-widget>
```

注意示例里没有出现绝对路径、密钥明文和 launchctl 原始输出；`authTokenSet` / `secretKeySet` 只用布尔值，实例的 `configPath` 也没进卡片。
