import { HOST_NAME, EXTENSION_VERSION } from './lib/constants.js';
import { ToolService } from './lib/tool-service.js';

const api = globalThis.browser;
const svc = new ToolService();

let port = null;
let connected = false;
let connecting = false;
let hostName = '';
let hostVersion = '';
let connectedAt = 0;
let lastError = '';
let reconnectTimer = null;
let reconnectDelay = 1500;
const MAX_RECONNECT_DELAY = 15000;
let attention = null;
let activity = [];
let revision = 0;
const helloTimers = new Map();

function log(...args) {
  try {
    console.log('[mcode-firefox]', ...args);
  } catch {}
}

function bump() {
  revision += 1;
}

function broadcast() {
  try {
    const p = api.runtime.sendMessage({ type: 'mcode-state-changed', revision });
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

function updateBadge() {
  let text = 'OFF';
  let color = '#6b7280';
  let title = 'MiniMax Code — 未连接（点此查看安装指引）';
  if (connected) {
    text = 'ON';
    color = '#15803d';
    title = `MiniMax Code — 已连接${hostName ? ` (${hostName})` : ''}`;
    if (attention) {
      text = attention.kind === 'login' ? '登录' : attention.kind === 'captcha' ? '验证' : '!';
      color = '#b45309';
      title = `MiniMax Code — 需要你接手：${attention.reason || attention.kind}`;
    }
  }
  try {
    api.browserAction.setBadgeBackgroundColor({ color });
  } catch {}
  try {
    api.browserAction.setBadgeText({ text });
  } catch {}
  try {
    if (api.browserAction.setBadgeTextColor) api.browserAction.setBadgeTextColor({ color: '#ffffff' });
  } catch {}
  try {
    api.browserAction.setTitle({ title });
  } catch {}
}

function nextReconnectDelay() {
  const delay = reconnectDelay;
  reconnectDelay = Math.min(MAX_RECONNECT_DELAY, Math.round(reconnectDelay * 1.6));
  return delay;
}

function scheduleConnect(delay = null) {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay == null ? nextReconnectDelay() : delay);
}

function connect(force = false) {
  if (connecting) return;
  if (port && !force) return;
  if (port && force) {
    const old = port;
    port = null;
    try {
      old.disconnect();
    } catch {}
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  connecting = true;
  let p;
  try {
    p = api.runtime.connectNative(HOST_NAME);
  } catch (e) {
    connecting = false;
    connected = false;
    lastError = e?.message || String(e);
    updateBadge();
    bump();
    broadcast();
    scheduleConnect();
    return;
  }
  port = p;
  const helloTimer = setTimeout(() => {
    if (port === p && !connected) {
      log('native hello timeout; reconnecting');
      try {
        p.disconnect();
      } catch {}
    }
  }, 4500);
  helloTimers.set(p, helloTimer);
  p.onMessage.addListener((msg) => onNativeMessage(msg, p));
  p.onDisconnect.addListener(() => onDisconnect(p));
  connecting = false;
}

function reconnectNow() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  connected = false;
  hostName = '';
  hostVersion = '';
  connectedAt = 0;
  reconnectDelay = 1500;
  if (port) {
    const old = port;
    port = null;
    try {
      old.disconnect();
    } catch {}
  }
  updateBadge();
  bump();
  broadcast();
  scheduleConnect(80);
}

function onDisconnect(p) {
  const timer = helloTimers.get(p);
  if (timer) {
    clearTimeout(timer);
    helloTimers.delete(p);
  }
  if (port !== p) return;
  port = null;
  let reason = '';
  try {
    reason = api.runtime.lastError?.message || '';
  } catch {}
  const wasConnected = connected;
  connected = false;
  hostName = '';
  hostVersion = '';
  connectedAt = 0;
  if (reason) lastError = reason;
  if (wasConnected || reason) log('native port disconnected', reason || '(no reason)');
  updateBadge();
  bump();
  broadcast();
  scheduleConnect();
}

function onNativeMessage(msg, p) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'hello') {
    const timer = helloTimers.get(p);
    if (timer) {
      clearTimeout(timer);
      helloTimers.delete(p);
    }
    connected = true;
    connecting = false;
    lastError = '';
    hostName = typeof msg.hostName === 'string' ? msg.hostName : '';
    hostVersion = typeof msg.hostVersion === 'string' ? msg.hostVersion : '';
    connectedAt = Date.now();
    reconnectDelay = 1500;
    log('connected', hostName || '(host)', hostVersion ? `v${hostVersion}` : '');
    try {
      p.postMessage({ type: 'ext_hello', version: EXTENSION_VERSION, userAgent: navigator.userAgent, platform: navigator.platform || '' });
    } catch {}
    updateBadge();
    bump();
    broadcast();
    return;
  }
  if (msg.type === 'call') void handleCall(msg, p);
}

function recordActivity(tool, reply, ms) {
  let summary = '';
  if (reply.ok) {
    const r = reply.result || {};
    if (tool === 'screenshot') summary = 'viewport screenshot';
    else summary = String(r.text || '').split('\n').find((l) => l.trim()) || 'ok';
  } else {
    summary = String(reply.error || 'failed').split('\n')[0];
  }
  activity.unshift({ at: Date.now(), tool, ok: Boolean(reply.ok), ms: Math.max(0, Math.round(ms)), summary: summary.slice(0, 140) });
  if (activity.length > 30) activity.length = 30;
}

async function handleCall(msg, replyPort) {
  const { id, tool, args } = msg;
  const started = Date.now();
  let reply;
  try {
    if (tool !== 'need_human' && tool !== 'version' && attention) {
      attention = null;
      updateBadge();
    }
    if (typeof tool !== 'string') throw new Error('Tool name missing.');
    const result = await svc.dispatch(tool, args && typeof args === 'object' ? args : {});
    if (tool === 'need_human' && result?.meta?.needHuman) attention = result.meta.needHuman;
    reply = { type: 'result', id, ok: true, result: result || { text: '' } };
  } catch (e) {
    reply = { type: 'result', id, ok: false, error: e?.message || String(e), code: e?.code || 'TOOL_ERROR' };
  }
  recordActivity(tool, reply, Date.now() - started);
  updateBadge();
  bump();
  broadcast();
  try {
    replyPort.postMessage(reply);
  } catch (e) {
    log('failed to post tool result', e?.message || e);
  }
}

async function getUiState() {
  await svc.ensureLoaded();
  let groups = [];
  try {
    groups = await svc.getUiGroups();
  } catch (e) {
    log('getUiGroups failed', e?.message || e);
  }
  if (attention && attention.tabId != null) {
    const exists = await api.tabs.get(attention.tabId).then(() => true, () => false);
    if (!exists) attention = null;
  }
  return {
    connected,
    hostName,
    hostVersion,
    connectedAt,
    lastError,
    extensionVersion: EXTENSION_VERSION,
    host: HOST_NAME,
    groups,
    attention,
    activity,
    revision,
  };
}

api.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg !== 'object') return undefined;
  if (sender && sender.id && sender.id !== api.runtime.id) return undefined;
  switch (msg.type) {
    case 'mcode-ui-get-state':
      return getUiState();
    case 'mcode-ui-reconnect':
      reconnectNow();
      return getUiState();
    case 'mcode-ui-focus-tab':
      return svc.focusTab(Number(msg.tabId)).then(
        () => ({ ok: true }),
        (e) => ({ ok: false, error: e?.message || String(e) }),
      );
    default:
      return undefined;
  }
});

api.tabs.onRemoved.addListener((tabId) => {
  if (attention && attention.tabId === Number(tabId)) {
    attention = null;
    updateBadge();
  }
  svc
    .handleTabRemoved(tabId)
    .then((changed) => {
      if (changed) {
        bump();
        broadcast();
      }
    })
    .catch((e) => log('tabs.onRemoved handler failed', e?.message || e));
});

api.tabs.onCreated.addListener((tab) => {
  svc
    .handleTabCreated(tab)
    .then((adopted) => {
      if (adopted) {
        bump();
        broadcast();
      }
    })
    .catch((e) => log('tabs.onCreated handler failed', e?.message || e));
});

try {
  api.alarms.create('mcode-firefox-keepalive', { periodInMinutes: 1 });
} catch {}
api.alarms.onAlarm.addListener((alarm) => {
  if (!alarm || alarm.name !== 'mcode-firefox-keepalive') return;
  if (!port && !connected) connect();
  svc
    .reapIdle(30 * 60 * 1000)
    .then((removed) => {
      if (removed && removed.length) {
        if (attention && removed.some((r) => (r.closedTabIds || []).includes(attention.tabId))) attention = null;
        updateBadge();
        bump();
        broadcast();
      }
    })
    .catch(() => {});
  updateBadge();
});

api.commands.onCommand.addListener((command) => {
  if (command === 'toggle-sidebar') {
    Promise.resolve(api.sidebarAction.toggle()).catch((e) => log('toggle sidebar failed', e?.message || e));
  }
});

api.runtime.onInstalled.addListener(() => {
  updateBadge();
  bump();
  broadcast();
  if (!port) connect();
});
api.runtime.onStartup.addListener(() => {
  updateBadge();
  bump();
  broadcast();
  connect(true);
});

updateBadge();
svc
  .ensureLoaded()
  .catch((e) => log('state load failed', e?.message || e))
  .then(() => {
    if (!port) connect();
  });
