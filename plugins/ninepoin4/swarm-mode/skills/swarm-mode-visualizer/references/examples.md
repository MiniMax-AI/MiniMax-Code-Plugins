# 运行简报示例（mavis.widget.v1）

下面是一张完整的「集群运行简报」Widget，对应 `references/components.md` 的配方 A（team-brief），数据形状符合 `references/data-schema.json`。示例数据是合成的演示数据（团队 auth-migration-demo，非真实会话），共 4 名成员、5 个任务、6 条消息，全部用 DOM 与 CSS 呈现，不调用 Chart.js；交互包括本地成员筛选、任务详情、仅看告警开关，以及两个中文推理跟进按钮。

````markdown
<mavis-widget
  version="mavis.widget.v1"
  kind="interactive"
  title="集群运行简报：认证模块迁移"
  height="600"
  min-height="380"
  max-height="860"
  streaming="html-first"
  capabilities="resize,sendPrompt"
  theme="app"
  token-set="mavis.semantic.v1">
  <mavis-meta type="json">{"summary":"认证模块迁移集群运行中：1/5 任务完成，T-3 等待 T-2，T-2 与 T-5 在 tests/auth 存在写入范围重叠。","dataSource":"swarm_status + swarm_board + swarm_task_list（示例数据，非真实团队）","chartType":"dashboard","conversationLanguage":"zh-Hans","team":"auth-migration-demo","sourceSeq":18,"localInteractions":["点击成员卡筛选任务与消息","点击任务卡或告警行查看详情","仅看告警开关"],"interactions":[{"id":"triage-alerts","label":"请协调者处理告警","capability":"sendPrompt"},{"id":"followup-member","label":"请协调者跟进所选成员","capability":"sendPrompt"}]}</mavis-meta>
  <mavis-style>* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--mw-bg); color: var(--mw-text); }
body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 13px; line-height: 1.5; }
.wb { padding: 16px; display: flex; flex-direction: column; gap: 12px; max-width: 940px; margin: 0 auto; }
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
h1 { margin: 0; font-size: 18px; font-weight: 500; }
.goal { margin: 3px 0 0; color: var(--mw-text-muted); font-size: 12.5px; word-break: break-word; }
.teamline { margin: 2px 0 0; color: var(--mw-text-subtle); font-size: 12px; word-break: break-word; }
.pill { flex: none; font-size: 12px; border-radius: 999px; padding: 2px 10px; border: 1px solid var(--mw-border); color: var(--mw-text-muted); background: var(--mw-surface); }
.pill.open { color: var(--mw-success); border-color: var(--mw-success); }
.pill.closed { color: var(--mw-warning); border-color: var(--mw-warning); }
.kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.kpi { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 12px; padding: 10px 12px; }
.kpi-label { font-size: 12px; color: var(--mw-text-muted); }
.kpi-value { font-size: 24px; font-weight: 700; line-height: 1.25; color: var(--mw-text); font-variant-numeric: tabular-nums; }
.kpi-sub { font-size: 12px; color: var(--mw-text-subtle); }
.kpi.warn .kpi-value { color: var(--mw-warning); }
.kpi.danger .kpi-value { color: var(--mw-danger); }
@media (max-width: 620px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.alerts { display: flex; flex-direction: column; gap: 6px; }
.alert { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; width: 100%; text-align: left; font: inherit; color: var(--mw-text); background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 8px 10px; cursor: pointer; }
.alert:hover { border-color: var(--mw-accent); }
.alert:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.alert[aria-pressed="true"] { border-color: var(--mw-accent); background: var(--mw-surface-muted); }
.alert-ok { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--mw-text-muted); background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 10px; padding: 8px 10px; }
.badge { font-size: 12px; border-radius: 6px; padding: 0 6px; border: 1px solid var(--mw-border); color: var(--mw-text-muted); background: var(--mw-surface-muted); white-space: nowrap; }
.badge.blocked, .badge.cancelled { color: var(--mw-danger); border-color: var(--mw-danger); }
.badge.overlap { color: var(--mw-warning); border-color: var(--mw-warning); }
.badge.done { color: var(--mw-success); border-color: var(--mw-success); }
.badge.active { color: var(--mw-accent); border-color: var(--mw-accent); }
.badge.todo { color: var(--mw-text-muted); }
.alert-title { font-weight: 500; font-size: 13px; }
.alert-meta { font-size: 12px; color: var(--mw-text-muted); }
.card { background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 12px; padding: 11px 12px; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
h2 { margin: 0; font-size: 13px; font-weight: 500; color: var(--mw-text); }
.hint { font-size: 12px; color: var(--mw-text-subtle); }
.toggle { font: inherit; font-size: 12px; color: var(--mw-text-muted); background: var(--mw-surface-muted); border: 1px solid var(--mw-border); border-radius: 7px; padding: 2px 9px; cursor: pointer; }
.toggle:hover { border-color: var(--mw-accent); }
.toggle:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.toggle[aria-pressed="true"] { color: var(--mw-accent); border-color: var(--mw-accent); }
.toggle:disabled { color: var(--mw-text-subtle); border-color: var(--mw-border); cursor: not-allowed; }
.roster { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px; }
.roster > .empty { grid-column: 1 / -1; }
.member { display: flex; flex-direction: column; gap: 4px; text-align: left; font: inherit; color: var(--mw-text); background: var(--mw-surface-muted); border: 1px solid var(--mw-border); border-radius: 10px; padding: 8px 10px; cursor: pointer; }
.member:hover { border-color: var(--mw-accent); }
.member:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.member[aria-pressed="true"] { border-color: var(--mw-accent); background: var(--mw-surface); }
.m-top { display: flex; align-items: center; gap: 6px; }
.dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--mw-text-subtle); }
.dot.working { background: var(--mw-success); }
.dot.idle { background: var(--mw-text-subtle); }
.dot.blocked { background: var(--mw-danger); }
.dot.done { background: var(--mw-success); }
.m-name { font-weight: 500; font-size: 13px; }
.m-role { margin-left: auto; font-size: 12px; color: var(--mw-text-muted); }
.m-meta { display: flex; flex-wrap: wrap; gap: 4px; }
.m-note { font-size: 12px; color: var(--mw-text-muted); word-break: break-word; }
.board { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.board > .empty { grid-column: 1 / -1; }
@media (max-width: 620px) { .board { grid-template-columns: 1fr; } }
.col h3 { margin: 0 0 6px; font-size: 12px; font-weight: 500; color: var(--mw-text-muted); display: flex; justify-content: space-between; }
.col-empty { font-size: 12px; color: var(--mw-text-subtle); padding: 4px 0; }
.task { display: flex; flex-direction: column; gap: 4px; width: 100%; text-align: left; font: inherit; color: var(--mw-text); background: var(--mw-surface-muted); border: 1px solid var(--mw-border); border-radius: 10px; padding: 8px 10px; margin-bottom: 6px; cursor: pointer; }
.task:hover { border-color: var(--mw-accent); }
.task:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.task[aria-pressed="true"] { border-color: var(--mw-accent); background: var(--mw-surface); }
.t-top { display: flex; align-items: baseline; gap: 6px; }
.t-id { font-size: 12px; font-weight: 500; color: var(--mw-accent); }
.t-title { font-weight: 500; font-size: 13px; }
.t-meta { display: flex; flex-wrap: wrap; gap: 4px; }
.chip { font-size: 12px; color: var(--mw-text-muted); background: var(--mw-surface); border: 1px solid var(--mw-border); border-radius: 6px; padding: 0 6px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip.owner { color: var(--mw-text); }
.chip.wait { color: var(--mw-warning); border-color: var(--mw-warning); }
.inspector { margin-top: 10px; border-top: 1px solid var(--mw-border); padding-top: 9px; font-size: 12.5px; color: var(--mw-text-muted); }
.inspector h4 { margin: 0 0 5px; font-size: 13px; font-weight: 500; color: var(--mw-text); }
.insp-row { display: flex; flex-wrap: wrap; gap: 5px; margin: 4px 0; align-items: center; }
.insp-note { margin: 6px 0 0; padding: 6px 8px; border-radius: 8px; background: var(--mw-surface-muted); color: var(--mw-text); white-space: pre-wrap; word-break: break-word; }
.feed { display: flex; flex-direction: column; gap: 7px; }
.feed > .empty { grid-column: 1 / -1; }
.msg { display: flex; flex-direction: column; gap: 2px; padding: 7px 9px; border: 1px solid var(--mw-border); border-radius: 9px; background: var(--mw-surface-muted); }
.msg-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 12px; color: var(--mw-text-muted); }
.msg-from { color: var(--mw-text); font-weight: 500; }
.msg-body { font-size: 12.5px; color: var(--mw-text); word-break: break-word; }
.msg.k-blocker .badge, .msg.k-question .badge { color: var(--mw-danger); border-color: var(--mw-danger); }
.msg.k-decision .badge { color: var(--mw-warning); border-color: var(--mw-warning); }
.msg.k-result .badge, .msg.k-answer .badge, .msg.k-finding .badge, .msg.k-handoff .badge { color: var(--mw-accent); border-color: var(--mw-accent); }
.empty, .err { padding: 14px; text-align: center; font-size: 12.5px; color: var(--mw-text-muted); border: 1px dashed var(--mw-border); border-radius: 10px; }
.err { color: var(--mw-danger); border-color: var(--mw-danger); }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.btn { font: inherit; font-size: 13px; font-weight: 500; border-radius: 9px; padding: 7px 12px; cursor: pointer; border: 1px solid var(--mw-border); background: var(--mw-surface); color: var(--mw-text); }
.btn:hover { border-color: var(--mw-accent); }
.btn:focus-visible { outline: 2px solid var(--mw-accent); outline-offset: 2px; }
.btn.primary { background: var(--mw-accent); border-color: var(--mw-accent); color: var(--mw-bg); }
.btn.primary:hover { opacity: .9; }
.btn:disabled, .btn.primary:disabled { background: var(--mw-surface-muted); border-color: var(--mw-border); color: var(--mw-text-subtle); cursor: not-allowed; opacity: 1; }
.live { font-size: 12px; color: var(--mw-text-muted); }
.prov { margin: 0; font-size: 12px; color: var(--mw-text-subtle); word-break: break-word; }</mavis-style>
  <mavis-html><div class="wb">
  <header class="head">
    <div>
      <h1 id="briefTitle">正在载入集群状态…</h1>
      <p class="goal" id="briefGoal">调用 swarm_status 与 swarm_board 后生成运行简报</p>
      <p class="teamline" id="briefTeam"></p>
    </div>
    <span class="pill" id="statusPill">载入中</span>
  </header>
  <div class="kpis" aria-label="关键指标">
    <div class="kpi" id="kpiDoneBox"><div class="kpi-label">任务进度</div><div class="kpi-value" id="kpiDone">--</div><div class="kpi-sub">已完成 / 总任务</div></div>
    <div class="kpi"><div class="kpi-label">进行中</div><div class="kpi-value" id="kpiActive">--</div><div class="kpi-sub">正在被认领</div></div>
    <div class="kpi" id="kpiBlockedBox"><div class="kpi-label">阻塞</div><div class="kpi-value" id="kpiBlocked">--</div><div class="kpi-sub">依赖未满足或已标记阻塞</div></div>
    <div class="kpi" id="kpiOverlapBox"><div class="kpi-label">写入重叠</div><div class="kpi-value" id="kpiOverlap">--</div><div class="kpi-sub">需要协商的范围冲突</div></div>
  </div>
  <div class="alerts" id="alerts" aria-label="告警"></div>
  <section class="card" aria-labelledby="rosterTitle">
    <div class="sec-head"><h2 id="rosterTitle">成员</h2><span class="hint" id="rosterHint">点击成员卡筛选任务与消息</span></div>
    <div class="roster" id="roster"></div>
  </section>
  <section class="card" aria-labelledby="boardTitle">
    <div class="sec-head"><h2 id="boardTitle">任务板</h2><button type="button" class="toggle" id="alertsOnly" aria-pressed="false">仅看告警</button></div>
    <div class="board" id="board"></div>
    <div class="inspector" id="inspector">点击任务卡或告警行查看任务详情。</div>
  </section>
  <section class="card" aria-labelledby="feedTitle">
    <div class="sec-head"><h2 id="feedTitle">最新消息</h2><span class="hint" id="feedHint"></span></div>
    <div class="feed" id="feed"></div>
  </section>
  <div class="actions">
    <button type="button" class="btn primary" id="btnTriage" disabled>请协调者处理告警</button>
    <button type="button" class="btn" id="btnFollow" disabled>请协调者跟进所选成员</button>
    <span class="live" id="liveNote" role="status" aria-live="polite"></span>
  </div>
  <p class="prov" id="prov"></p>
</div></mavis-html>
  <mavis-data name="brief" type="json">{"team":"auth-migration-demo","name":"认证模块迁移","goal":"把认证模块迁移到新 SDK，补齐登录与刷新令牌测试，并通过独立校验后交付。","status":"open","summary":"","generatedAt":"2026-12-25T11:40:00.000Z","sourceSeq":18,"sourceTools":["swarm_status","swarm_board","swarm_task_list"],"members":[{"id":"lead","name":"lead","role":"coordinator","kind":"session","status":"working","note":"协调进度与任务拆分","activeTasks":[]},{"id":"architect","name":"architect","role":"architect","kind":"session","status":"idle","note":"接口清单已交付","activeTasks":[]},{"id":"worker-1","name":"worker-1","role":"worker","kind":"session","status":"working","note":"进行中: T-2 迁移登录接口","activeTasks":["T-2"]},{"id":"verifier","name":"verifier","role":"verifier","kind":"subagent","status":"idle","note":"等待 T-2 与 T-3 完成后复测","activeTasks":[]}],"tasks":[{"id":"T-1","title":"梳理认证模块接口","description":"产出接口清单与迁移步骤","owner":"architect","status":"done","priority":"high","writeScopes":["src/auth/"],"blockedBy":[],"blockedByOpen":[],"latestNote":{"by":"architect","note":"接口清单已交付到 docs/auth-api.md，迁移步骤 3 条。"}},{"id":"T-2","title":"迁移登录接口","description":"改写 src/auth/login.ts 并补测试","owner":"worker-1","status":"in_progress","priority":"high","writeScopes":["src/auth/login.ts","tests/auth/**"],"blockedBy":["T-1"],"blockedByOpen":[],"latestNote":{"by":"worker-1","note":"代码已改完，npm test -- auth 通过 12/12，等待 verifier 复核边界条件。"}},{"id":"T-3","title":"迁移刷新令牌接口","description":"改写 src/auth/refresh.ts 并补测试","owner":null,"status":"todo","priority":"normal","writeScopes":["src/auth/refresh.ts"],"blockedBy":["T-1","T-2"],"blockedByOpen":["T-2"],"latestNote":null},{"id":"T-4","title":"更新接口文档","description":"同步 docs/auth-api.md 的迁移说明","owner":"architect","status":"todo","priority":"low","writeScopes":["docs/auth-api.md"],"blockedBy":[],"blockedByOpen":[],"latestNote":null},{"id":"T-5","title":"认证回归与对抗校验","description":"独立复跑认证测试并挑战边界条件","owner":"verifier","status":"todo","priority":"high","writeScopes":["tests/auth/**"],"blockedBy":["T-2","T-3"],"blockedByOpen":["T-2","T-3"],"latestNote":null}],"overlaps":[{"a":"T-2","b":"T-5","titleA":"迁移登录接口","titleB":"认证回归与对抗校验","ownerA":"worker-1","ownerB":"verifier","scopes":["tests/auth/** ~ tests/auth/**"]}],"messages":[{"seq":9,"from":"architect","to":"board","kind":"finding","body":"接口清单已写入 docs/auth-api.md，共 3 个迁移步骤。"},{"seq":11,"from":"lead","to":"board","kind":"decision","body":"T-3 等 T-2 完成后开始；T-5 由 verifier 独立复测，不复用实现者的测试结论。"},{"seq":13,"from":"worker-1","to":"verifier","kind":"handoff","body":"T-2 登录接口迁移完成，请复跑 tests/auth 并挑战空令牌与过期令牌边界。"},{"seq":15,"from":"verifier","to":"worker-1","kind":"question","body":"tests/auth 目录与我的校验写入范围重叠，复测期间你先不要改测试文件，可以吗？"},{"seq":17,"from":"worker-1","to":"verifier","kind":"answer","body":"可以，我暂停写 tests/auth，先等你复测反馈。"},{"seq":18,"from":"lead","to":"all","kind":"decision","body":"已确认：复测期间 tests/auth 归 verifier，worker-1 只改 src/auth/login.ts。"}]}</mavis-data>
  <mavis-script>(function () {
  'use strict';
  var data = window.__mavisData && window.__mavisData['brief'];
  var MEMBER_STATUS = { idle: '空闲', working: '工作中', blocked: '阻塞', done: '完成' };
  var KIND_LABEL = { chat: '交流', finding: '发现', question: '提问', answer: '回答', handoff: '交接', blocker: '阻塞', decision: '决策', result: '结果', system: '系统' };
  var COLUMNS = [{ key: 'todo', label: '待办' }, { key: 'in_progress', label: '进行中' }, { key: 'blocked', label: '阻塞' }, { key: 'done', label: '完成' }];
  var numFmt = new Intl.NumberFormat('zh-CN');
  var state = { memberId: null, taskId: null, alertsOnly: false };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; return n; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function clip(v, max) { var s = String(v === undefined || v === null ? '' : v); return s.length > max ? s.slice(0, max - 1) + '…' : s; }
  function valid(d) {
    return !!d && typeof d === 'object' && typeof d.team === 'string' && d.team.length > 0 && typeof d.status === 'string' && Array.isArray(d.members) && Array.isArray(d.tasks) && Array.isArray(d.overlaps) && Array.isArray(d.messages);
  }
  function colOf(t) {
    if (t.status === 'done' || t.status === 'cancelled') return 'done';
    if (t.status === 'blocked') return 'blocked';
    if (t.status === 'in_progress') return 'in_progress';
    if (arr(t.blockedByOpen).length > 0) return 'blocked';
    return 'todo';
  }
  function statusLabel(t) {
    if (t.status === 'cancelled') return '已取消';
    if (t.status === 'done') return '完成';
    if (t.status === 'blocked') return '阻塞';
    if (t.status === 'in_progress') return '进行中';
    if (colOf(t) === 'blocked') return '等待依赖';
    return '待办';
  }
  function badgeCls(t) {
    var c = colOf(t);
    if (t.status === 'cancelled') return 'cancelled';
    if (c === 'done') return 'done';
    if (c === 'in_progress') return 'active';
    if (c === 'blocked') return 'blocked';
    return 'todo';
  }
  function blockedTasks() { return data.tasks.filter(function (t) { return colOf(t) === 'blocked'; }); }
  function overlapIds() { var s = {}; data.overlaps.forEach(function (o) { if (o && o.a) s[o.a] = true; if (o && o.b) s[o.b] = true; }); return s; }
  function overlapsFor(id) { return data.overlaps.filter(function (o) { return o && (o.a === id || o.b === id); }); }
  function memberById(id) { for (var i = 0; i < data.members.length; i += 1) if (data.members[i].id === id) return data.members[i]; return null; }
  function taskById(id) { for (var i = 0; i < data.tasks.length; i += 1) if (data.tasks[i].id === id) return data.tasks[i]; return null; }
  function canSend() { return !!(window.mavis && typeof window.mavis.sendPrompt === 'function'); }
  function setNote(text) { $('liveNote').textContent = text; }

  function renderError() {
    $('briefTitle').textContent = '集群运行简报';
    $('briefGoal').textContent = '';
    $('briefTeam').textContent = '';
    $('statusPill').textContent = '不可用';
    $('statusPill').className = 'pill';
    ['kpiDone', 'kpiActive', 'kpiBlocked', 'kpiOverlap'].forEach(function (id) { $(id).textContent = '--'; });
    $('alerts').innerHTML = '';
    $('alerts').appendChild(el('div', 'err', '集群状态暂时无法读取，请让协调者重新调用 swarm_status 与 swarm_board 后重试。'));
    $('roster').innerHTML = '';
    $('board').innerHTML = '';
    $('inspector').textContent = '';
    $('feed').innerHTML = '';
    $('feedHint').textContent = '';
    $('btnTriage').disabled = true;
    $('btnFollow').disabled = true;
    $('alertsOnly').disabled = true;
    $('prov').textContent = '';
  }

  function renderHeader() {
    $('briefTitle').textContent = data.name || data.team;
    $('briefGoal').textContent = clip(data.goal || '（未填写目标）', 120);
    $('briefTeam').textContent = '团队 ' + data.team + (data.summary ? ' · 总结：' + clip(data.summary, 120) : '');
    var pill = $('statusPill');
    pill.textContent = data.status === 'closed' ? '已收工' : '协作中';
    pill.className = 'pill ' + (data.status === 'closed' ? 'closed' : 'open');
  }

  function renderKpis() {
    var done = 0, active = 0;
    data.tasks.forEach(function (t) { if (t.status === 'done') done += 1; if (t.status === 'in_progress') active += 1; });
    var blocked = blockedTasks().length, overlaps = data.overlaps.length;
    $('kpiDone').textContent = numFmt.format(done) + ' / ' + numFmt.format(data.tasks.length);
    $('kpiActive').textContent = numFmt.format(active);
    $('kpiBlocked').textContent = numFmt.format(blocked);
    $('kpiOverlap').textContent = numFmt.format(overlaps);
    $('kpiBlockedBox').className = 'kpi' + (blocked > 0 ? ' danger' : '');
    $('kpiOverlapBox').className = 'kpi' + (overlaps > 0 ? ' warn' : '');
  }

  function renderAlerts() {
    var box = $('alerts');
    box.innerHTML = '';
    if (data.members.length === 0 && data.tasks.length === 0 && data.messages.length === 0) {
      box.appendChild(el('div', 'empty', '团队刚刚建立，还没有成员、任务或消息。先注册成员并拆分任务。'));
      return;
    }
    var blocked = blockedTasks(), overlaps = data.overlaps;
    if (!blocked.length && !overlaps.length) {
      var ok = el('div', 'alert-ok');
      ok.appendChild(el('span', 'dot done'));
      ok.appendChild(el('span', '', '暂无阻塞与写入范围重叠'));
      box.appendChild(ok);
      return;
    }
    blocked.forEach(function (t) {
      var wait = arr(t.blockedByOpen).length ? '等待 ' + t.blockedByOpen.join('、') : (t.status === 'blocked' ? '已标记阻塞' : '依赖未满足');
      var b = el('button', 'alert');
      b.type = 'button';
      b.setAttribute('aria-pressed', state.taskId === t.id ? 'true' : 'false');
      b.appendChild(el('span', 'badge blocked', '阻塞'));
      b.appendChild(el('span', 'alert-title', t.id + ' ' + (t.title || '')));
      b.appendChild(el('span', 'alert-meta', '负责人 ' + (t.owner || '未指派') + ' · ' + wait));
      b.addEventListener('click', function () { selectTask(t.id); });
      box.appendChild(b);
    });
    overlaps.forEach(function (o) {
      var b = el('button', 'alert');
      b.type = 'button';
      b.setAttribute('aria-pressed', state.taskId === o.a ? 'true' : 'false');
      b.appendChild(el('span', 'badge overlap', '重叠'));
      b.appendChild(el('span', 'alert-title', o.a + ' 与 ' + o.b + ' 写入范围重叠'));
      b.appendChild(el('span', 'alert-meta', '负责人 ' + (o.ownerA || '未指派') + ' / ' + (o.ownerB || '未指派') + ' · ' + arr(o.scopes).join('；')));
      b.addEventListener('click', function () { selectTask(o.a); });
      box.appendChild(b);
    });
  }

  function renderRoster() {
    var box = $('roster');
    box.innerHTML = '';
    if (!data.members.length) { box.appendChild(el('div', 'empty', '还没有成员注册')); return; }
    data.members.forEach(function (m) {
      var card = el('button', 'member');
      card.type = 'button';
      card.setAttribute('aria-pressed', state.memberId === m.id ? 'true' : 'false');
      var top = el('div', 'm-top');
      top.appendChild(el('span', 'dot ' + (m.status || 'idle')));
      top.appendChild(el('span', 'm-name', m.name || m.id));
      top.appendChild(el('span', 'm-role', (m.role || '成员') + ' · ' + (MEMBER_STATUS[m.status] || m.status || '未知')));
      card.appendChild(top);
      var meta = el('div', 'm-meta');
      meta.appendChild(el('span', 'chip', m.kind === 'subagent' ? '子代理' : '独立会话'));
      arr(m.activeTasks).forEach(function (id) { meta.appendChild(el('span', 'chip owner', id)); });
      card.appendChild(meta);
      if (m.note) card.appendChild(el('div', 'm-note', clip(m.note, 80)));
      card.addEventListener('click', function () {
        state.memberId = state.memberId === m.id ? null : m.id;
        state.taskId = null;
        renderAll();
      });
      box.appendChild(card);
    });
  }

  function selectTask(id) {
    state.taskId = state.taskId === id ? null : id;
    renderAll();
  }

  function renderBoard() {
    var board = $('board');
    board.innerHTML = '';
    var alertIds = overlapIds();
    var memberId = state.memberId;
    var anyVisible = false;
    COLUMNS.forEach(function (col) {
      var list = data.tasks.filter(function (t) {
        if (colOf(t) !== col.key) return false;
        if (memberId && t.owner !== memberId) return false;
        if (state.alertsOnly) {
          if (col.key === 'blocked') return true;
          if (col.key === 'in_progress' || col.key === 'todo') return !!alertIds[t.id];
          return false;
        }
        return true;
      });
      if (list.length) anyVisible = true;
      var wrap = el('div', 'col');
      var h = el('h3');
      h.appendChild(el('span', '', col.label));
      h.appendChild(el('span', '', String(list.length)));
      wrap.appendChild(h);
      if (!list.length) wrap.appendChild(el('div', 'col-empty', '无'));
      list.forEach(function (t) {
        var card = el('button', 'task');
        card.type = 'button';
        card.setAttribute('aria-pressed', state.taskId === t.id ? 'true' : 'false');
        var top = el('div', 't-top');
        top.appendChild(el('span', 't-id', t.id));
        top.appendChild(el('span', 't-title', t.title || ''));
        card.appendChild(top);
        var meta = el('div', 't-meta');
        meta.appendChild(el('span', 'chip owner', t.owner ? t.owner : '未指派'));
        if (t.priority === 'high') meta.appendChild(el('span', 'chip wait', '高优先'));
        if (t.status === 'cancelled') meta.appendChild(el('span', 'chip wait', '已取消'));
        var scopes = arr(t.writeScopes);
        scopes.slice(0, 2).forEach(function (s) { meta.appendChild(el('span', 'chip', s)); });
        if (scopes.length > 2) meta.appendChild(el('span', 'chip', '+' + (scopes.length - 2)));
        if (arr(t.blockedByOpen).length) meta.appendChild(el('span', 'chip wait', '等待 ' + t.blockedByOpen.join('、')));
        if (alertIds[t.id]) meta.appendChild(el('span', 'chip wait', '重叠'));
        card.appendChild(meta);
        card.addEventListener('click', function () { selectTask(t.id); });
        wrap.appendChild(card);
      });
      board.appendChild(wrap);
    });
    if (!anyVisible) {
      board.innerHTML = '';
      var text = data.tasks.length ? '当前筛选下没有任务，点击「仅看告警」或成员卡取消筛选。' : '任务板还是空的，协调者还没有创建任务。';
      board.appendChild(el('div', 'empty', text));
    }
    $('alertsOnly').setAttribute('aria-pressed', state.alertsOnly ? 'true' : 'false');
    $('alertsOnly').disabled = data.tasks.length === 0;
  }

  function renderInspector() {
    var box = $('inspector');
    box.innerHTML = '';
    var t = state.taskId ? taskById(state.taskId) : null;
    if (!t) { box.textContent = '点击任务卡或告警行查看任务详情。'; return; }
    var head = el('h4');
    head.appendChild(el('span', 't-id', t.id));
    head.appendChild(document.createTextNode(' ' + (t.title || '')));
    box.appendChild(head);
    var row1 = el('div', 'insp-row');
    row1.appendChild(el('span', 'badge ' + badgeCls(t), statusLabel(t)));
    row1.appendChild(el('span', 'chip owner', '负责人 ' + (t.owner || '未指派')));
    row1.appendChild(el('span', 'chip', '优先级 ' + (t.priority === 'high' ? '高' : t.priority === 'low' ? '低' : '普通')));
    box.appendChild(row1);
    if (t.description) box.appendChild(el('div', '', clip(t.description, 200)));
    var row2 = el('div', 'insp-row');
    var scopes = arr(t.writeScopes);
    scopes.forEach(function (s) { row2.appendChild(el('span', 'chip', s)); });
    if (!scopes.length) row2.appendChild(el('span', 'chip', '未限定写入范围'));
    box.appendChild(row2);
    if (arr(t.blockedByOpen).length) {
      var dep = el('div', 'insp-row');
      dep.appendChild(el('span', 'chip wait', '等待前置任务 ' + t.blockedByOpen.join('、')));
      box.appendChild(dep);
    }
    overlapsFor(t.id).forEach(function (o) {
      var other = o.a === t.id ? o.b : o.a;
      var line = el('div', 'insp-row');
      line.appendChild(el('span', 'chip wait', '与 ' + other + ' 写入重叠：' + arr(o.scopes).join('；')));
      box.appendChild(line);
    });
    if (t.latestNote && t.latestNote.note) {
      box.appendChild(el('div', 'insp-note', (t.latestNote.by ? t.latestNote.by + '：' : '') + clip(t.latestNote.note, 200)));
    } else {
      box.appendChild(el('div', 'insp-note', '暂无任务备注'));
    }
  }

  function renderFeed() {
    var box = $('feed');
    box.innerHTML = '';
    var list = data.messages.slice(-6);
    if (state.memberId) list = list.filter(function (m) { return m.from === state.memberId || m.to === state.memberId; });
    if (state.alertsOnly) list = list.filter(function (m) { return m.kind === 'blocker' || m.kind === 'decision' || m.kind === 'question'; });
    $('feedHint').textContent = state.memberId ? '已筛选成员 ' + state.memberId + ' · ' + list.length + ' 条' : '最近 ' + list.length + ' 条';
    if (!list.length) {
      box.appendChild(el('div', 'empty', data.messages.length ? '当前筛选下没有相关消息' : '消息板还没有消息'));
      return;
    }
    list.forEach(function (m) {
      var item = el('div', 'msg k-' + (m.kind || 'chat'));
      var head = el('div', 'msg-head');
      head.appendChild(el('span', 'msg-from', m.from || '未知'));
      head.appendChild(el('span', '', '→ ' + (m.to === 'board' ? '消息板' : m.to === 'all' ? '全体' : (m.to || '未知'))));
      head.appendChild(el('span', 'badge', KIND_LABEL[m.kind] || m.kind || '交流'));
      head.appendChild(el('span', '', '#' + (m.seq === undefined ? '?' : m.seq)));
      item.appendChild(head);
      item.appendChild(el('div', 'msg-body', clip(m.body, 160)));
      box.appendChild(item);
    });
  }

  function renderActions() {
    var hasAlerts = blockedTasks().length > 0 || data.overlaps.length > 0;
    $('btnTriage').disabled = !hasAlerts;
    $('btnFollow').disabled = !memberById(state.memberId);
    var parts = [];
    if (state.memberId) parts.push('成员筛选：' + state.memberId);
    if (state.taskId) parts.push('查看任务：' + state.taskId);
    if (state.alertsOnly) parts.push('仅看告警');
    setNote(parts.length ? parts.join(' · ') : '点击成员卡或任务卡开始筛选');
  }

  function renderProv() {
    var tools = arr(data.sourceTools).join(' + ');
    var when = '';
    try { when = data.generatedAt ? new Date(data.generatedAt).toLocaleTimeString('zh-CN', { hour12: false }) : ''; } catch (e) { when = ''; }
    $('prov').textContent = '来源 ' + (tools || 'swarm_board') + ' · seq ' + (data.sourceSeq === undefined || data.sourceSeq === null ? '?' : data.sourceSeq) + (when ? ' · 快照 ' + when : '') + ' · 只读快照，不发起业务调用';
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderAlerts();
    renderRoster();
    renderBoard();
    renderInspector();
    renderFeed();
    renderActions();
    renderProv();
  }

  function onTriage() {
    if (!data) return;
    var blocked = blockedTasks(), pairs = data.overlaps;
    if (!blocked.length && !pairs.length) return;
    if (!canSend()) { setNote('当前界面暂不支持发送跟进消息，请直接在输入框告诉协调者。'); return; }
    var ids = blocked.map(function (t) { return t.id; });
    var pairText = pairs.map(function (o) { return o.a + ' 与 ' + o.b; });
    var text = '请作为 swarm 协调者处理「' + (data.name || data.team) + '」当前的告警：' + (ids.length ? '阻塞任务 ' + ids.join('、') : '暂无阻塞任务') + (pairText.length ? '；写入范围重叠 ' + pairText.join('、') : '；暂无写入范围重叠') + '。请先查看消息板最新情况，再给出拆分、改派或解除阻塞的方案并同步到消息板。';
    window.mavis.sendPrompt(text, {
      widgetTitle: '集群运行简报：' + (data.name || data.team),
      action: 'triage-alerts',
      selectedData: {
        team: data.team,
        sourceSeq: data.sourceSeq,
        blockedTasks: blocked.slice(0, 5).map(function (t) { return { id: t.id, title: t.title, owner: t.owner || null, blockedByOpen: arr(t.blockedByOpen) }; }),
        overlaps: pairs.slice(0, 5).map(function (o) { return { a: o.a, b: o.b, scopes: arr(o.scopes) }; })
      },
      visibleFilters: { memberId: state.memberId, alertsOnly: state.alertsOnly },
      userIntent: '请协调者处理集群告警'
    });
  }

  function onFollow() {
    var m = state.memberId ? memberById(state.memberId) : null;
    if (!data || !m) return;
    if (!canSend()) { setNote('当前界面暂不支持发送跟进消息，请直接在输入框告诉协调者。'); return; }
    var text = '请让 swarm 协调者跟进成员 ' + (m.name || m.id) + '（' + (m.role || '成员') + '）的当前进展：' + (arr(m.activeTasks).length ? '在办任务 ' + m.activeTasks.join('、') : '暂无在办任务') + '。先查看消息板和任务备注，再决定是否给 TA 发消息或调整任务。';
    window.mavis.sendPrompt(text, {
      widgetTitle: '集群运行简报：' + (data.name || data.team),
      action: 'followup-member',
      selectedData: { team: data.team, sourceSeq: data.sourceSeq, member: { id: m.id, name: m.name, role: m.role, status: m.status, activeTasks: arr(m.activeTasks) } },
      visibleFilters: { memberId: state.memberId, alertsOnly: state.alertsOnly },
      userIntent: '请协调者跟进所选成员'
    });
  }

  if (!valid(data)) { renderError(); return; }
  data.members.forEach(function (m) { m.activeTasks = arr(m.activeTasks); });
  data.tasks.forEach(function (t) { t.writeScopes = arr(t.writeScopes); t.blockedByOpen = arr(t.blockedByOpen); });
  data.overlaps.forEach(function (o) { o.scopes = arr(o.scopes); });
  $('btnTriage').addEventListener('click', onTriage);
  $('btnFollow').addEventListener('click', onFollow);
  $('alertsOnly').addEventListener('click', function () { state.alertsOnly = !state.alertsOnly; renderAll(); });
  renderAll();
})();</mavis-script>
  <mavis-fallback>### 集群运行简报：认证模块迁移
团队 auth-migration-demo · 协作中 · 数据游标 seq 18
- 任务进度：1/5 完成，1 项进行中，2 项阻塞，1 组写入范围重叠。
- 阻塞：T-3 迁移刷新令牌接口（未指派，等待 T-2）；T-5 认证回归与对抗校验（verifier，等待 T-2、T-3）。
- 写入重叠：T-2 与 T-5 在 tests/auth/** 重叠；已确认复测期间 tests/auth 归 verifier，worker-1 只改 src/auth/login.ts。
- 最新动态：verifier 与 worker-1 已就测试目录写入范围达成一致，等待复测反馈。
下一步：点击「请协调者处理告警」让协调者解除阻塞并确认拆分，或先选择成员再点「请协调者跟进所选成员」。</mavis-fallback>
</mavis-widget>
````

## 使用提示

- 把示例里的 `<mavis-data name="brief">` 换成业务流程刚取得的真实 brief 快照；不要改动字段名或伪造缺失字段。
- 配方 B（alerts-focus）复用同一张 Widget 的结构与脚本，只把初始状态 `state.alertsOnly` 设为 `true`，并在用户只是随口询问时优先用文字回答。
- 宿主暂不支持 Widget 时，直接输出 `<mavis-fallback>` 里的文字简报。
