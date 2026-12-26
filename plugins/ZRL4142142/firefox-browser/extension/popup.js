'use strict';

const api = globalThis.browser;
const KIND_LABELS = {
  login: '需要登录',
  register: '需要注册',
  captcha: '需要输入验证码',
  verify: '需要验证码 / 二次验证',
  other: '需要你手动处理',
};
const $ = (id) => document.getElementById(id);
const state = { current: null, refreshing: false, timer: null, toastTimer: null };

function h(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clock(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

function shortUrl(url) {
  const s = String(url || '');
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.host + (u.pathname === '/' ? '' : u.pathname) + (u.search || '');
    return s;
  } catch {
    return s;
  }
}

function toast(message) {
  const box = $('toast');
  box.textContent = message;
  box.classList.add('show');
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => box.classList.remove('show'), 2600);
}

async function focusTab(tabId) {
  try {
    const res = await api.runtime.sendMessage({ type: 'mcode-ui-focus-tab', tabId });
    if (res && res.ok === false) toast('切到前台失败：' + (res.error || '标签页可能已关闭'));
    else setTimeout(refresh, 120);
  } catch (e) {
    toast('切到前台失败：' + (e && e.message ? e.message : e));
  }
}

function btnFocus(tabId) {
  const b = h('button', 'btn tiny', '切到前台');
  b.type = 'button';
  b.addEventListener('click', (event) => {
    event.stopPropagation();
    void focusTab(tabId);
  });
  return b;
}

function renderGroups(groups) {
  const box = $('groupsBox');
  box.replaceChildren();
  if (!groups || !groups.length) {
    const empty = h('div', 'empty');
    empty.append(h('strong', '', '还没有任务组'), 'MiniMax Code 操作 Firefox 时，会在这里显示它管理的任务组和标签页。');
    box.appendChild(empty);
    return;
  }
  groups.forEach((group) => {
    const card = h('div', 'card group-card');
    const head = h('div', 'group-head');
    const heading = h('div', 'group-heading');
    heading.append(h('div', 'group-title', group.task || '未命名任务'), h('div', 'group-meta', `#${group.id} · ${(group.tabs || []).length} 个标签页`));
    head.appendChild(heading);
    card.appendChild(head);

    const tabs = Array.isArray(group.tabs) ? group.tabs : [];
    const list = h('div', 'tab-list');
    const shown = tabs.slice(0, 3);
    shown.forEach((tab) => {
      const row = h('div', 'tab-row' + (tab.active ? ' active' : ''));
      const info = h('div', 'tab-info');
      const title = h('div', 'tab-title', tab.title || '(无标题)');
      title.title = tab.title || '';
      const url = h('div', 'tab-url', shortUrl(tab.url));
      url.title = tab.url || '';
      info.append(title, url);
      row.appendChild(info);
      if (tab.active) row.appendChild(h('span', 'tab-active-badge', '当前'));
      row.appendChild(btnFocus(tab.id));
      list.appendChild(row);
    });
    if (tabs.length) card.appendChild(list);
    else card.appendChild(h('div', 'group-more', '还没有标签页 —— MiniMax Code 正在准备。'));
    if (tabs.length > shown.length) {
      card.appendChild(h('div', 'group-more', `还有 ${tabs.length - shown.length} 个标签页，打开侧栏查看全部。`));
    }
    box.appendChild(card);
  });
}

function renderActivity(activity) {
  const box = $('activityBox');
  box.replaceChildren();
  const items = Array.isArray(activity) ? activity.slice(0, 8) : [];
  if (!items.length) {
    box.appendChild(h('div', 'act-empty', '暂无活动。MiniMax Code 调用工具时会显示在这里。'));
    return;
  }
  const list = h('div', 'act-list');
  items.forEach((item) => {
    const row = h('div', 'act-row ' + (item.ok ? 'ok' : 'err'));
    row.appendChild(h('span', 'act-mark', item.ok ? '✓' : '✗'));
    const main = h('div', 'act-main');
    const top = h('div', 'act-top');
    const tool = h('span', 'act-tool', item.tool || 'tool');
    tool.title = item.tool || '';
    top.appendChild(tool);
    top.appendChild(h('span', 'act-ms', `${item.ms || 0}ms`));
    top.appendChild(h('span', 'act-time', clock(item.at)));
    main.appendChild(top);
    const summary = h('div', 'act-summary', item.summary || (item.ok ? 'ok' : 'failed'));
    summary.title = item.summary || '';
    main.appendChild(summary);
    row.appendChild(main);
    list.appendChild(row);
  });
  box.appendChild(list);
}

function render(ui) {
  if (!ui || typeof ui !== 'object') return;
  state.current = ui;
  const connected = Boolean(ui.connected);
  const attention = ui.attention || null;

  const pill = $('statusPill');
  pill.className = 'pill ' + (connected ? (attention ? 'warn' : 'on') : 'off');
  pill.textContent = connected ? (attention ? '待接手' : '已连接') : '未连接';

  const dot = $('connDot');
  dot.className = 'conn-dot' + (connected ? (attention ? ' warn' : ' on') : '');
  $('connTitle').textContent = connected ? (attention ? '已连接 · 需要你接手' : '已连接本机桥接') : '未连接';

  const desc = $('connDesc');
  if (connected) {
    const bits = [];
    if (ui.hostName) bits.push(ui.hostName);
    if (ui.hostVersion) bits.push(`宿主 v${ui.hostVersion}`);
    if (ui.extensionVersion) bits.push(`扩展 v${ui.extensionVersion}`);
    desc.textContent = bits.join(' · ') || 'Firefox 扩展已连接';
    desc.title = ui.connectedAt ? `连接于 ${clock(ui.connectedAt)}` : '';
  } else {
    const err = String(ui.lastError || '');
    let msg = '请确认 MiniMax Code 正在运行本插件，并已在 Firefox 中载入扩展。';
    if (/no such native application/i.test(err)) msg = '尚未找到本机宿主：请先在插件目录运行 node server/setup.mjs，或启用插件后再点「重新连接」。';
    else if (err) msg = '最近错误：' + err.split('\n')[0].slice(0, 120);
    desc.textContent = msg;
    desc.title = err;
  }
  $('reconnectBtn').disabled = false;
  $('reconnectBtn').textContent = '重新连接';

  $('guideCard').hidden = connected;
  $('attentionCard').hidden = !attention;
  if (attention) {
    $('attentionTitle').textContent = KIND_LABELS[attention.kind] || '需要你接手';
    $('attentionReason').textContent = attention.reason || '请切到对应标签页完成这一步。';
    const group = (ui.groups || []).find((g) => (g.tabs || []).some((t) => t.id === attention.tabId));
    const tab = group ? (group.tabs || []).find((t) => t.id === attention.tabId) : null;
    $('attentionTab').textContent = tab ? `tab ${tab.id} · ${tab.title || shortUrl(tab.url)}` : `tab ${attention.tabId}`;
    $('attentionBtn').onclick = () => void focusTab(attention.tabId);
  }

  renderGroups(ui.groups || []);
  renderActivity(ui.activity || []);
  if (ui.extensionVersion) $('footVersion').textContent = `MiniMax Code Firefox v${ui.extensionVersion}`;
}

async function refresh() {
  if (state.refreshing) return;
  state.refreshing = true;
  try {
    const ui = await api.runtime.sendMessage({ type: 'mcode-ui-get-state' });
    if (ui && !ui.error) render(ui);
  } catch (e) {
    const desc = $('connDesc');
    if (desc) desc.textContent = '无法读取扩展状态：' + (e && e.message ? e.message : e);
  } finally {
    state.refreshing = false;
  }
}

async function reconnect() {
  const btn = $('reconnectBtn');
  btn.disabled = true;
  btn.textContent = '连接中…';
  try {
    const ui = await api.runtime.sendMessage({ type: 'mcode-ui-reconnect' });
    if (ui && !ui.error) render(ui);
    else toast('重新连接失败');
  } catch (e) {
    toast('重新连接失败：' + (e && e.message ? e.message : e));
  } finally {
    btn.disabled = false;
    btn.textContent = '重新连接';
    setTimeout(refresh, 900);
  }
}

$('reconnectBtn').addEventListener('click', () => void reconnect());
$('refreshBtn').addEventListener('click', () => void refresh());
$('sidebarBtn').addEventListener('click', () => {
  try {
    const p = api.sidebarAction && api.sidebarAction.open ? api.sidebarAction.open() : null;
    if (!p || typeof p.catch !== 'function') {
      toast('当前 Firefox 不支持从弹窗打开侧栏');
      return;
    }
    p.then(() => window.close()).catch((e) => toast('无法打开侧栏：' + (e && e.message ? e.message : e)));
  } catch (e) {
    toast('无法打开侧栏：' + (e && e.message ? e.message : e));
  }
});

api.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'mcode-state-changed') {
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => void refresh(), 80);
  }
});

void refresh();
setInterval(() => void refresh(), 2200);
