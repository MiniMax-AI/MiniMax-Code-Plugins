import { STATE_KEY, EXTENSION_VERSION } from './constants.js';

const api = globalThis.browser;
const AGENT_FILE = '/content/agent.js';
const IDLE_MS = 30 * 60 * 1000;
const MAX_UPLOAD_TOTAL_B64 = Math.ceil((48 * 1024 * 1024 * 4) / 3) + 65536;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clampInt = (v, lo, hi, d) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return d;
  return Math.max(lo, Math.min(hi, Math.trunc(n)));
};
const normalizeTask = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const normText = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

export class ToolError extends Error {
  constructor(message, code = 'TOOL_ERROR') {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

function formatTab(t) {
  const title = t.title ? JSON.stringify(t.title) : '""';
  return `  • tabId ${t.id}: ${title} — ${t.url || '(no url)'}${t.active ? ' [active]' : ''}${t.status === 'loading' ? ' [loading]' : ''}`;
}

function normalizeUrl(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) throw new ToolError('url must not be empty.', 'BAD_URL');
  const lower = s.toLowerCase();
  if (['back', 'forward', 'reload'].includes(lower)) return { action: lower };
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) s = `https://${s}`;
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new ToolError(`Invalid URL: ${raw}`, 'BAD_URL');
  }
  const protocol = u.protocol.toLowerCase();
  if (protocol === 'http:' || protocol === 'https:' || protocol === 'file:') return { url: u.href };
  if (protocol === 'about:' && u.href.toLowerCase() === 'about:blank') return { url: 'about:blank' };
  throw new ToolError(
    `Unsupported URL scheme "${protocol}". Only http(s), file and about:blank URLs can be opened (not javascript:, data:, about:config, etc.).`,
    'BAD_URL',
  );
}

export class ToolService {
  constructor() {
    this.state = { groups: {}, nextGroupId: 1, tabOwner: {} };
    this.loaded = false;
    this._loading = null;
    this.uploads = new Map();
  }

  // ---------- state persistence (storage.session: survives extension reload, cleared on Firefox restart) ----------
  _storageArea() {
    try {
      return api.storage.session || null;
    } catch {
      return null;
    }
  }

  async ensureLoaded() {
    if (this.loaded) return;
    if (!this._loading) this._loading = this._load();
    await this._loading;
  }

  async _load() {
    let raw = null;
    const area = this._storageArea();
    if (area) {
      try {
        const data = await area.get(STATE_KEY);
        raw = data ? data[STATE_KEY] : null;
      } catch {
        raw = null;
      }
    }
    const groups = {};
    const storedGroups = raw && typeof raw === 'object' && raw.groups && typeof raw.groups === 'object' ? raw.groups : {};
    for (const [key, g] of Object.entries(storedGroups)) {
      const id = Number(key);
      if (!Number.isInteger(id) || id < 1 || !g || typeof g !== 'object') continue;
      const task = normalizeTask(g.task);
      if (!task) continue;
      let windowId = Number.isInteger(g.windowId) ? g.windowId : null;
      if (windowId != null) {
        const ok = await api.windows.get(windowId).then(() => true, () => false);
        if (!ok) windowId = null;
      }
      const tabIds = [];
      for (const tid of Array.isArray(g.tabIds) ? g.tabIds : []) {
        const tabId = Number(tid);
        if (!Number.isInteger(tabId)) continue;
        const exists = await api.tabs.get(tabId).then(() => true, () => false);
        if (exists) tabIds.push(tabId);
      }
      groups[id] = {
        id,
        task,
        windowId,
        tabIds,
        createdAt: Number(g.createdAt) || Date.now(),
        lastActivityAt: Number(g.lastActivityAt) || Date.now(),
      };
    }
    const maxId = Object.keys(groups).reduce((m, k) => Math.max(m, Number(k)), 0);
    const storedNext = Number.isInteger(raw?.nextGroupId) ? raw.nextGroupId : 1;
    this.state = {
      groups,
      nextGroupId: Math.max(storedNext, maxId + 1, 1),
      tabOwner: {},
    };
    for (const g of Object.values(groups)) for (const tid of g.tabIds) this.state.tabOwner[tid] = g.id;
    this.loaded = true;
    this._loading = null;
  }

  async save() {
    const area = this._storageArea();
    if (!area) return;
    try {
      await area.set({ [STATE_KEY]: this.state });
    } catch (e) {
      console.warn('[mcode-firefox] state save failed', e?.message || e);
    }
  }

  // ---------- groups ----------
  async pickWindowId() {
    try {
      const w = await api.windows.getLastFocused({ windowTypes: ['normal'] });
      if (w && w.id != null) return w.id;
    } catch {}
    try {
      const ws = await api.windows.getAll({ windowTypes: ['normal'] });
      if (ws && ws.length) return ws[0].id;
    } catch {}
    return null;
  }

  async windowExists(id) {
    if (id == null) return false;
    return api.windows.get(id).then(() => true, () => false);
  }

  findGroupByTask(task) {
    const name = normalizeTask(task);
    if (!name) return null;
    return Object.values(this.state.groups).find((g) => g.task === name) || null;
  }

  async ensureGroup(task) {
    const name = normalizeTask(task);
    if (!name) throw new ToolError('task must not be empty.', 'BAD_TASK');
    const existing = this.findGroupByTask(name);
    if (existing) return existing;
    const windowId = await this.pickWindowId();
    const now = Date.now();
    const id = this.state.nextGroupId;
    this.state.nextGroupId += 1;
    const g = { id, task: name, windowId, tabIds: [], createdAt: now, lastActivityAt: now };
    this.state.groups[id] = g;
    await this.save();
    return g;
  }

  async resolveGroup(args, { create = false } = {}) {
    if (args.groupId != null) {
      const g = this.state.groups[Number(args.groupId)] || null;
      if (g) return g;
      if (create && args.task) return this.ensureGroup(args.task);
      return null;
    }
    const task = normalizeTask(args.task);
    if (task) {
      const g = this.findGroupByTask(task);
      if (g) return g;
      return create ? this.ensureGroup(task) : null;
    }
    const all = Object.values(this.state.groups);
    if (all.length === 1) return all[0];
    return null;
  }

  touch(g) {
    if (g) g.lastActivityAt = Date.now();
  }

  dropGroup(g) {
    delete this.state.groups[g.id];
    for (const tid of g.tabIds || []) delete this.state.tabOwner[tid];
  }

  async _cleanGroup(g) {
    let changed = false;
    const alive = [];
    for (const tid of g.tabIds) {
      const ok = await api.tabs.get(tid).then(() => true, () => false);
      if (ok) alive.push(tid);
      else {
        delete this.state.tabOwner[tid];
        changed = true;
      }
    }
    if (alive.length !== g.tabIds.length) {
      g.tabIds = alive;
      changed = true;
    }
    if (g.windowId != null && !(await this.windowExists(g.windowId))) {
      g.windowId = null;
      changed = true;
    }
    return changed;
  }

  async groupView(g) {
    const changed = await this._cleanGroup(g);
    if (changed) await this.save();
    const tabs = [];
    for (const tid of g.tabIds) {
      const t = await api.tabs.get(tid).catch(() => null);
      if (!t) continue;
      tabs.push({ id: t.id, title: t.title || '', url: t.url || '', active: Boolean(t.active), status: t.status || '', windowId: t.windowId });
    }
    return { id: g.id, task: g.task, windowId: g.windowId, tabs, createdAt: g.createdAt, lastActivityAt: g.lastActivityAt };
  }

  async getUiGroups() {
    const views = [];
    for (const g of Object.values(this.state.groups)) {
      views.push(await this.groupView(g));
    }
    views.sort((a, b) => a.createdAt - b.createdAt);
    return views;
  }

  async reapIdle(idleMs = IDLE_MS) {
    await this.ensureLoaded();
    const now = Date.now();
    const removed = [];
    for (const g of Object.values(this.state.groups)) {
      if (now - g.lastActivityAt <= idleMs) continue;
      const alive = [];
      for (const tid of g.tabIds) {
        const exists = await api.tabs.get(tid).then(() => true, () => false);
        if (exists) alive.push(tid);
      }
      await Promise.allSettled(alive.map((tid) => api.tabs.remove(tid)));
      removed.push({ groupId: g.id, task: g.task, closedTabIds: alive });
      this.dropGroup(g);
    }
    if (removed.length) await this.save();
    return removed;
  }

  async handleTabCreated(tab) {
    if (!tab || tab.id == null || tab.openerTabId == null) return false;
    await this.ensureLoaded();
    if (this.state.tabOwner[tab.id] != null) return false;
    const gid = this.state.tabOwner[tab.openerTabId];
    if (gid == null) return false;
    const g = this.state.groups[gid];
    if (!g) return false;
    g.tabIds.push(tab.id);
    this.state.tabOwner[tab.id] = gid;
    this.touch(g);
    await this.save();
    return true;
  }

  async handleTabRemoved(tabId) {
    await this.ensureLoaded();
    const tid = Number(tabId);
    const gid = this.state.tabOwner[tid];
    if (gid == null) return false;
    const g = this.state.groups[gid];
    if (g) g.tabIds = g.tabIds.filter((x) => x !== tid);
    delete this.state.tabOwner[tid];
    await this.save();
    return true;
  }

  // ---------- tab / content plumbing ----------
  async getOwned(tabId) {
    const tid = Number(tabId);
    if (!Number.isInteger(tid) || tid < 0) throw new ToolError('tabId is required (get one from group_status or tab_open).', 'NO_TAB');
    const gid = this.state.tabOwner[tid];
    const group = gid != null ? this.state.groups[gid] : null;
    if (!group) {
      throw new ToolError(
        `Tab ${tid} is not in any MiniMax Code task group. Use tabIds from group_status or tab_open; if the user asked you to work on their own tab, call tab_adopt first (never without the user's request).`,
        'NOT_OWNED',
      );
    }
    const tab = await api.tabs.get(tid).catch(() => null);
    if (!tab) {
      group.tabIds = group.tabIds.filter((x) => x !== tid);
      delete this.state.tabOwner[tid];
      await this.save();
      throw new ToolError(`Tab ${tid} no longer exists (it may have been closed). Call group_status or tab_open.`, 'TAB_CLOSED');
    }
    this.touch(group);
    return { tab, group };
  }

  async getTab(tabId) {
    const tid = Number(tabId);
    if (!Number.isInteger(tid) || tid < 0) throw new ToolError('tabId is required (get one from group_status or tab_open).', 'NO_TAB');
    const tab = await api.tabs.get(tid).catch(() => null);
    if (!tab) throw new ToolError(`Tab ${tid} no longer exists. Call group_status or tab_open.`, 'TAB_CLOSED');
    return tab;
  }

  isRestrictedUrl(url) {
    const u = String(url || '');
    if (u === 'about:blank') return false;
    if (/^(about|moz-extension|resource|view-source|jar|chrome|data|blob):/i.test(u)) return true;
    try {
      const h = new URL(u).hostname.toLowerCase();
      if (h === 'addons.mozilla.org' || h === 'accounts.firefox.com' || h === 'addons-dev.allizom.org') return true;
    } catch {}
    return false;
  }

  async _agentPing(tabId) {
    try {
      const res = await api.tabs.sendMessage(tabId, { __mcode: 'agent', op: 'ping', args: {} });
      return Boolean(res && res.ok);
    } catch {
      return false;
    }
  }

  async ensureAgent(tabId) {
    if (await this._agentPing(tabId)) return;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await api.tabs.executeScript(tabId, { file: AGENT_FILE, runAt: 'document_idle' });
      } catch (e) {
        lastErr = e;
      }
      await sleep(80 + attempt * 100);
      if (await this._agentPing(tabId)) return;
    }
    const tab = await api.tabs.get(tabId).catch(() => null);
    const url = tab ? tab.url || '' : '';
    throw new ToolError(
      `Cannot access this page with the extension (${url || 'unknown URL'}). Firefox does not allow extensions to operate browser-internal pages (about:, add-on pages, Mozilla accounts) or pages where scripts are blocked. Hand this step to the user with need_human(kind="other", reason="…"), or goto another http(s) URL in this tab.${lastErr ? ` (${lastErr.message || lastErr})` : ''}`,
      'RESTRICTED_PAGE',
    );
  }

  async callContent(tabId, op, args) {
    await this.ensureAgent(tabId);
    let res;
    try {
      res = await api.tabs.sendMessage(tabId, { __mcode: 'agent', op, args: args || {} });
    } catch (e) {
      await this.ensureAgent(tabId);
      try {
        res = await api.tabs.sendMessage(tabId, { __mcode: 'agent', op, args: args || {} });
      } catch (e2) {
        throw new ToolError(`Could not talk to the page (it may be navigating, reloading, or restricted): ${e2?.message || e2}`, 'PAGE_CONNECTION_LOST');
      }
    }
    if (!res || typeof res !== 'object') {
      throw new ToolError(`No response from the page for ${op}. Take a new snapshot and retry.`, 'NO_PAGE_RESPONSE');
    }
    if (!res.ok) throw new ToolError(res.error || `Page operation ${op} failed.`, res.code || 'PAGE_ERROR');
    return res.value;
  }

  async waitForSettled(tabId, { timeoutMs = 12000, quietMs = 450 } = {}) {
    const start = Date.now();
    let completeSince = 0;
    let lastTab = null;
    let sawLoading = false;
    while (Date.now() - start < timeoutMs) {
      const t = await api.tabs.get(tabId).catch(() => null);
      if (!t) return { tab: null, timedOut: false, closed: true, sawLoading };
      lastTab = t;
      if (t.status === 'loading') {
        sawLoading = true;
        completeSince = 0;
      } else if (t.status === 'complete') {
        if (!completeSince) completeSince = Date.now();
        if (Date.now() - completeSince >= quietMs) return { tab: t, timedOut: false, closed: false, sawLoading };
      } else {
        completeSince = 0;
      }
      await sleep(120);
    }
    return { tab: lastTab, timedOut: true, closed: false, sawLoading };
  }

  async _runLoadWait(tabId, trigger, timeoutMs) {
    const start = Date.now();
    const initial = await this.getTab(tabId);
    let sawLoading = false;
    let finished = false;
    let resolveDone;
    const done = new Promise((resolve) => {
      resolveDone = resolve;
    });
    let poller = null;
    let timer = null;
    const cleanup = () => {
      api.tabs.onUpdated.removeListener(onUpdated);
      api.tabs.onRemoved.removeListener(onRemoved);
      if (poller) clearInterval(poller);
      if (timer) clearTimeout(timer);
    };
    const finish = async (timedOut, why) => {
      if (finished) return;
      finished = true;
      cleanup();
      const tab = await api.tabs.get(tabId).catch(() => null);
      if (!tab) {
        resolveDone({ error: new ToolError(`Tab ${tabId} was closed during navigation.`, 'TAB_CLOSED') });
        return;
      }
      resolveDone({ tab, timedOut, why });
    };
    const onUpdated = (id, changeInfo) => {
      if (id !== tabId) return;
      if (changeInfo.status === 'loading' || changeInfo.url) sawLoading = true;
      if (changeInfo.status === 'complete') {
        setTimeout(() => {
          api.tabs
            .get(tabId)
            .then((t) => {
              if (t && t.status === 'complete' && (sawLoading || t.url !== initial.url || Date.now() - start > 500)) finish(false, 'event');
            })
            .catch(() => {});
        }, 30);
      }
    };
    const onRemoved = (id) => {
      if (id !== tabId || finished) return;
      finished = true;
      cleanup();
      resolveDone({ error: new ToolError(`Tab ${tabId} was closed during navigation.`, 'TAB_CLOSED') });
    };
    api.tabs.onUpdated.addListener(onUpdated);
    api.tabs.onRemoved.addListener(onRemoved);
    poller = setInterval(async () => {
      if (finished) return;
      const t = await api.tabs.get(tabId).catch(() => null);
      if (!t) {
        finish(false, 'removed');
        return;
      }
      if (t.status === 'loading') sawLoading = true;
      if (String(t.url || '').startsWith('about:neterror')) {
        finish(false, 'neterror');
        return;
      }
      if (t.status === 'complete') {
        if (sawLoading) finish(false, 'poll');
        else if (Date.now() - start > 1300) finish(false, 'poll-fallback');
      }
    }, 200);
    timer = setTimeout(() => finish(true, 'timeout'), timeoutMs);
    try {
      await trigger();
    } catch (e) {
      if (!finished) {
        finished = true;
        cleanup();
        resolveDone({ error: e instanceof ToolError ? e : new ToolError(`Navigation failed: ${e?.message || e}`, 'NAV_FAILED') });
      }
    }
    const outcome = await done;
    if (outcome.error) throw outcome.error;
    return outcome;
  }

  async navigateTab(tabId, rawUrl, timeoutMs = 30000) {
    const target = normalizeUrl(rawUrl);
    const before = await this.getTab(tabId);
    const waitMs = clampInt(timeoutMs, 1000, 110000, 30000);
    const res = await this._runLoadWait(
      tabId,
      async () => {
        if (target.action === 'back') {
          let ok;
          try {
            ok = await api.tabs.goBack(tabId);
          } catch (e) {
            throw new ToolError(`Cannot go back: ${e?.message || 'no previous page in this tab history'}.`, 'NAV_FAILED');
          }
          if (ok === false) throw new ToolError('Cannot go back: no previous page in this tab history.', 'NAV_FAILED');
        } else if (target.action === 'forward') {
          let ok;
          try {
            ok = await api.tabs.goForward(tabId);
          } catch (e) {
            throw new ToolError(`Cannot go forward: ${e?.message || 'no next page in this tab history'}.`, 'NAV_FAILED');
          }
          if (ok === false) throw new ToolError('Cannot go forward: no next page in this tab history.', 'NAV_FAILED');
        } else if (target.action === 'reload') {
          await api.tabs.reload(tabId);
        } else {
          await api.tabs.update(tabId, { url: target.url });
        }
      },
      waitMs,
    );
    const tab = res.tab;
    await sleep(180);
    const lines = [`URL: ${tab.url || ''}`, `Title: ${tab.title || ''}`];
    if (res.timedOut) lines.push(`Load timed out after ${Math.round(waitMs / 1000)}s — the page may still be loading. Call wait_for or snapshot again shortly.`);
    else lines.push('Loaded (complete).');
    const urlStr = String(tab.url || '');
    if (urlStr.startsWith('about:neterror')) {
      lines.push('⚠️ Firefox could not load this page (network error or blocked request). Check the URL/network, or ask the user.');
    } else if (this.isRestrictedUrl(urlStr)) {
      lines.push('⚠️ This is a browser-internal or restricted page; Firefox does not allow extensions to automate it. Use need_human(kind="other", reason="…") for the user to handle it, or goto another http(s) URL in this tab.');
    } else if (urlStr !== 'about:blank') {
      try {
        await this.ensureAgent(tabId);
      } catch (e) {
        lines.push(`⚠️ ${e.message}`);
      }
    }
    if (urlStr !== (before.url || '')) lines.push('Next: snapshot to get element refs.');
    return { text: lines.join('\n'), tab, timedOut: res.timedOut };
  }

  // ---------- tools ----------
  async dispatch(tool, args = {}) {
    await this.ensureLoaded();
    const a = args && typeof args === 'object' ? args : {};
    switch (tool) {
      case 'group_status': return this.groupStatus(a);
      case 'tab_open': return this.tabOpen(a);
      case 'tab_close': return this.tabClose(a);
      case 'group_done': return this.groupDone(a);
      case 'tab_adopt': return this.tabAdopt(a);
      case 'goto': return this.goto(a);
      case 'snapshot': return this.snapshot(a);
      case 'locate': return this.locate(a);
      case 'click': return this.click(a);
      case 'hover': return this.hover(a);
      case 'type': return this.typeText(a);
      case 'fill_form': return this.fillForm(a);
      case 'press_key': return this.pressKey(a);
      case 'scroll': return this.scroll(a);
      case 'read_text': return this.readText(a);
      case 'screenshot': return this.screenshot(a);
      case 'wait_for': return this.waitFor(a);
      case 'need_human': return this.needHuman(a);
      case 'version': return this.version();
      case 'attach_prepare': return this.attachPrepare(a);
      case 'attach_chunk': return this.attachChunk(a);
      case 'attach_commit': return this.attachCommit(a);
      case 'attach_abort': return this.attachAbort(a);
      default: throw new ToolError(`No such MiniMax Code Firefox tool "${tool}".`, 'UNKNOWN_TOOL');
    }
  }

  async groupStatus(args = {}) {
    await this.ensureLoaded();
    const hasTask = args.task != null && normalizeTask(args.task) !== '';
    let g = null;
    if (args.groupId != null) g = this.state.groups[Number(args.groupId)] || null;
    else if (hasTask) g = args.autoCreate === false ? this.findGroupByTask(args.task) : await this.ensureGroup(args.task);
    else {
      const all = Object.values(this.state.groups);
      if (all.length === 1) g = all[0];
    }
    const lines = [];
    let view = null;
    if (g) {
      this.touch(g);
      view = await this.groupView(g);
      await this.save();
      lines.push(`Your MiniMax Code task group #${g.id} "${g.task}" — in the user's current Firefox window; tabs are opened in the background and the user can watch/take over in the extension sidebar:`);
      if (view.tabs.length) for (const t of view.tabs) lines.push(formatTab(t));
      else lines.push('  (no tabs yet — call tab_open(url="…") to create the first tab, then use goto in that tab.)');
      lines.push('');
      lines.push('Work only in these tabs (use goto in an existing tab; tab_open only when you really need a second page). When the browser part of the task is done, call group_done (keep=true only if the user should look at the result).');
    } else if (args.autoCreate === false && hasTask) {
      lines.push(`No MiniMax Code task group for "${normalizeTask(args.task)}" yet. Call group_status with autoCreate=true (default).`);
    } else if (!hasTask) {
      const all = Object.values(this.state.groups);
      lines.push(all.length ? `Active MiniMax Code task groups: ${all.map((x) => `#${x.id} "${x.task}"`).join(', ')}. Pass task (2–6 words) to group_status to select or create your group.` : 'No MiniMax Code task group yet. Call group_status with task="<2–6 words describing this task>" to create one, then tab_open(url="…").');
    } else {
      lines.push(args.groupId != null ? `Group #${args.groupId} is not available any more (it was closed or finished). Call group_status with task="…" to create or find your group.` : 'No task group available; call group_status with task="…".');
    }
    const others = Object.values(this.state.groups).filter((o) => !g || o.id !== g.id);
    if (others.length) lines.push('', `Other MiniMax Code groups (belong to other conversations — do not touch): ${others.map((o) => `#${o.id} "${o.task}"`).join(', ')}.`);
    const meta = {};
    if (g && view) Object.assign(meta, { groupId: g.id, task: g.task, tabIds: view.tabs.map((t) => t.id) });
    if (args.all === true) {
      const managed = new Set(Object.values(this.state.groups).flatMap((x) => x.tabIds));
      const tabs = await api.tabs.query({});
      const own = tabs.filter((t) => t.id != null && !managed.has(t.id) && !String(t.url || '').startsWith('moz-extension://'));
      if (own.length) meta.userTabIds = own.map((t) => t.id).slice(0, 80);
      lines.push('', "User's own browser tabs (not controlled by this plugin; use tab_adopt only when the user asks you to work on one of them, and never close them):");
      if (!own.length) lines.push('  (none)');
      for (const t of own.slice(0, 40)) lines.push(`${formatTab(t)}${t.windowId != null ? ` [window ${t.windowId}]` : ''}`);
      if (own.length > 40) lines.push(`  … and ${own.length - 40} more tab(s).`);
    }
    return { text: lines.join('\n'), meta };
  }

  async tabOpen(args = {}) {
    await this.ensureLoaded();
    const g = await this.resolveGroup(args, { create: true });
    if (!g) {
      throw new ToolError(
        args.groupId != null ? `Group #${args.groupId} is not available any more. Call group_status first.` : 'No task group selected. Call group_status(task="…") first.',
        'NO_GROUP',
      );
    }
    let windowId = g.windowId;
    if (windowId == null || !(await this.windowExists(windowId))) {
      windowId = await this.pickWindowId();
      if (windowId == null) throw new ToolError('No normal Firefox window is open. Ask the user to open a Firefox window, then call tab_open again.', 'NO_WINDOW');
      g.windowId = windowId;
    }
    const tab = await api.tabs.create({ windowId, url: 'about:blank', active: false });
    g.tabIds.push(tab.id);
    this.state.tabOwner[tab.id] = g.id;
    this.touch(g);
    await this.save();
    if (args.url != null && String(args.url).trim()) {
      const nav = await this.navigateTab(tab.id, String(args.url), 30000);
      return { text: `Created tabId ${tab.id} in group #${g.id} "${g.task}".\n${nav.text}`, meta: { groupId: g.id, task: g.task, tabIds: [tab.id] } };
    }
    return {
      text: `Created tabId ${tab.id} in group #${g.id} "${g.task}" (about:blank, opened in the background).\nNext: call goto(tabId=${tab.id}, url="…") to load a page.`,
      meta: { groupId: g.id, task: g.task, tabIds: [tab.id] },
    };
  }

  async closeGroup(g, { keep = false } = {}) {
    const alive = [];
    for (const tid of [...g.tabIds]) {
      const exists = await api.tabs.get(tid).then(() => true, () => false);
      if (exists) alive.push(tid);
    }
    if (keep) {
      this.dropGroup(g);
      await this.save();
      return {
        text: `Kept ${alive.length} tab(s) from group #${g.id} "${g.task}" open for the user. They are now the user's own tabs (no longer controlled or auto-closed). Tell the user where to look.`,
        meta: { groupId: g.id, keptTabIds: alive, kept: alive.length },
      };
    }
    await Promise.allSettled(alive.map((tid) => api.tabs.remove(tid)));
    this.dropGroup(g);
    await this.save();
    return {
      text: `Done: closed group #${g.id} "${g.task}" (${alive.length} tab(s)).`,
      meta: { groupId: g.id, closedTabIds: alive, closed: alive.length },
    };
  }

  async tabClose(args = {}) {
    await this.ensureLoaded();
    if (args.tabId != null) {
      const { tab, group } = await this.getOwned(args.tabId);
      await api.tabs.remove(tab.id).catch(() => {});
      group.tabIds = group.tabIds.filter((x) => x !== tab.id);
      delete this.state.tabOwner[tab.id];
      this.touch(group);
      await this.save();
      return { text: `Closed tab ${tab.id}.`, meta: { tabId: tab.id, groupId: group.id } };
    }
    if (args.groupId != null || args.task != null) {
      const g = await this.resolveGroup(args, { create: false });
      if (!g) return { text: args.groupId != null ? `Group #${args.groupId} is not available any more — nothing to close.` : 'No matching MiniMax Code task group to close.' };
      return this.closeGroup(g, { keep: false });
    }
    throw new ToolError('Provide tabId (one tab) or groupId (whole group). To end your task, use group_done.', 'BAD_ARGS');
  }

  async groupDone(args = {}) {
    await this.ensureLoaded();
    let g = null;
    if (args.groupId != null) g = this.state.groups[Number(args.groupId)] || null;
    else if (args.task != null) g = this.findGroupByTask(args.task);
    else {
      const all = Object.values(this.state.groups);
      if (all.length === 1) g = all[0];
      else if (all.length > 1) throw new ToolError('Multiple task groups exist; pass groupId (from group_status) to group_done so the right group is finished.', 'AMBIGUOUS_GROUP');
    }
    if (!g) {
      return {
        text: args.groupId != null ? `Group #${args.groupId} is not available any more (closed or already finished) — nothing to clean up.` : 'Nothing to clean up: there is no open MiniMax Code task group for this task.',
      };
    }
    return this.closeGroup(g, { keep: args.keep === true });
  }

  async tabAdopt(args = {}) {
    await this.ensureLoaded();
    const g = await this.resolveGroup(args, { create: false });
    if (!g) {
      throw new ToolError(
        args.task ? `No task group for "${normalizeTask(args.task)}" yet. Call group_status(task="…") first.` : 'No task group selected. Call group_status(task="…") first.',
        'NO_GROUP',
      );
    }
    const tid = Number(args.tabId);
    if (!Number.isInteger(tid) || tid < 0) throw new ToolError('tabId is required (from group_status(all=true)).', 'NO_TAB');
    const owner = this.state.tabOwner[tid];
    if (owner === g.id) {
      this.touch(g);
      await this.save();
      return { text: `Tab ${tid} is already in group #${g.id} "${g.task}".`, meta: { groupId: g.id, tabIds: [tid] } };
    }
    if (owner != null) throw new ToolError(`Tab ${tid} belongs to another MiniMax Code task group (#${owner}); it cannot be adopted.`, 'TAB_OWNED');
    const tab = await api.tabs.get(tid).catch(() => null);
    if (!tab) throw new ToolError(`Tab ${tid} no longer exists.`, 'TAB_CLOSED');
    g.tabIds.push(tid);
    this.state.tabOwner[tid] = g.id;
    if (g.windowId == null) g.windowId = tab.windowId ?? null;
    this.touch(g);
    await this.save();
    return {
      text: `Moved tab ${tid} (${tab.title ? `${JSON.stringify(tab.title)} — ` : ''}${tab.url || ''}) into group #${g.id} "${g.task}". Use group_done(keep=true) at the end if the user may still want this tab.`,
      meta: { groupId: g.id, tabIds: [tid] },
    };
  }

  async goto(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const nav = await this.navigateTab(tab.id, args.url, clampInt(args.timeoutMs, 1000, 110000, 30000));
    this.touch(group);
    await this.save();
    return { text: nav.text, meta: { tabId: tab.id, groupId: group.id, url: nav.tab.url || '', title: nav.tab.title || '', timedOut: nav.timedOut } };
  }

  async snapshot(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const filter = args.filter === 'all' ? 'all' : 'interactive';
    const maxChars = clampInt(args.maxChars, 1000, 60000, 25000);
    const r = await this.callContent(tab.id, 'snapshot', { filter, maxChars });
    this.touch(group);
    const head = `URL: ${r.url}\nTitle: ${r.title}\nViewport ${r.vw}x${r.vh}, scrollY ${r.sy} of ${r.sh}${r.truncated ? '\n(truncated — use locate for specific elements, or scroll)' : ''}`;
    return { text: `${head}\n\n${r.text}`, meta: { tabId: tab.id, groupId: group.id, url: r.url, title: r.title, count: r.count, truncated: Boolean(r.truncated) } };
  }

  async locate(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const limit = clampInt(args.limit, 1, 50, 30);
    const r = await this.callContent(tab.id, 'locate', { query: args.query, limit });
    this.touch(group);
    let text;
    if (r.count) text = `${r.count} match(es):\n${r.text}`;
    else if (r.hidden && r.hidden.length) text = `No visible element matches ${JSON.stringify(args.query)}, but ${r.hidden.length} hidden one(s) do (likely shown only on hover or click of a menu): ${r.hidden.map((x) => JSON.stringify(x)).join(', ')}. Hover/click its trigger first, then locate again.`;
    else text = `No element matches ${JSON.stringify(args.query)}. Try snapshot, a shorter query, or scroll.`;
    return { text, meta: { tabId: tab.id, groupId: group.id, count: r.count } };
  }

  async readText(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const maxChars = clampInt(args.maxChars, 1000, 60000, 30000);
    const context = clampInt(args.context, 20, 400, 160);
    const r = await this.callContent(tab.id, 'read_text', { maxChars, find: args.find, context });
    this.touch(group);
    const head = `URL: ${r.url}\nTitle: ${r.title}`;
    if (r.mode === 'find') {
      if (!r.total) {
        return { text: `${head}\nNo match for ${JSON.stringify(args.find)} in page text (same-origin frames, shadow DOM and image alt text included). Try another wording, or the page may need a click/scroll first.`, meta: { tabId: tab.id, groupId: group.id, total: 0 } };
      }
      return {
        text: `${head}\n${r.total} match(es) for ${JSON.stringify(args.find)}${r.total > r.snippets.length ? ` (showing ${r.snippets.length})` : ''}:\n${r.snippets.map((s, i) => `[${i + 1}] …${s}…`).join('\n')}`,
        meta: { tabId: tab.id, groupId: group.id, total: r.total },
      };
    }
    const truncNote = r.truncated ? `\n(truncated: showing ${r.text.length} of ${r.totalChars} chars — raise maxChars or use find="…" to search the whole page)` : '';
    return { text: `${head}${truncNote}\n\n${r.text || '(no readable text found)'}`, meta: { tabId: tab.id, groupId: group.id, totalChars: r.totalChars, truncated: Boolean(r.truncated) } };
  }

  async click(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const beforeUrl = tab.url || '';
    const beforeTitle = tab.title || '';
    const beforeIds = new Set(group.tabIds);
    let r;
    try {
      r = await this.callContent(tab.id, 'click', {
        ref: args.ref,
        x: args.x,
        y: args.y,
        button: args.button || 'left',
        double: args.double === true,
        force: args.force === true,
      });
    } catch (e) {
      if (e?.code === 'PAGE_CONNECTION_LOST') {
        const settled = await this.waitForSettled(tab.id, { timeoutMs: 12000, quietMs: 450 });
        const after = settled.tab || (await api.tabs.get(tab.id).catch(() => null));
        if (after) {
          return {
            text: `Clicked ${args.ref || `(${args.x},${args.y})`}; the page navigated or reloaded during the click.\nURL: ${after.url || ''}\nTitle: ${after.title || ''}\nNext: call snapshot to see the updated page.`,
            meta: { tabId: tab.id, groupId: group.id, url: after.url || '', title: after.title || '' },
          };
        }
      }
      throw e;
    }
    await sleep(220);
    const newTabs = group.tabIds.filter((tid) => !beforeIds.has(tid));
    const settled = await this.waitForSettled(tab.id, { timeoutMs: 12000, quietMs: 450 });
    const after = settled.tab || (await api.tabs.get(tab.id).catch(() => null));
    let text = `Clicked ${r.desc}.${r.note ? ` ${r.note}` : ''}`;
    if (after) {
      if ((after.url || '') !== beforeUrl) text += `\nNavigated → ${after.url}${after.title ? ` (${after.title})` : ''}`;
      else if (after.title && beforeTitle && after.title !== beforeTitle) text += `\nPage title changed → ${after.title}`;
      if (after.status === 'loading' || settled.timedOut) text += '\nThe page is still loading — call wait_for or snapshot again in a moment.';
    } else {
      text += '\nThe original tab is no longer available (it may have been closed).';
    }
    if (newTabs.length) {
      text += `\nOpened ${newTabs.length} new tab(s) — continue there:`;
      for (const nid of newTabs) {
        const nt = await api.tabs.get(nid).catch(() => null);
        if (nt) text += `\n  • tabId ${nid}: ${JSON.stringify(nt.title || '')} — ${nt.url || ''}${this.state.tabOwner[nid] === group.id ? ' [adopted into group]' : ''}`;
        else text += `\n  • tabId ${nid}`;
      }
    }
    text += '\nNext: call snapshot to see the updated page.';
    return { text, meta: { tabId: tab.id, groupId: group.id, ...(after ? { url: after.url || '', title: after.title || '' } : {}), ...(newTabs.length ? { newTabIds: newTabs } : {}) } };
  }

  async hover(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const r = await this.callContent(tab.id, 'hover', { ref: args.ref, x: args.x, y: args.y });
    this.touch(group);
    return { text: `Hovering over ${r.desc} at (${r.x},${r.y}). Take a new snapshot/locate if a hover menu appeared.`, meta: { tabId: tab.id, groupId: group.id, x: r.x, y: r.y } };
  }

  async typeText(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const beforeUrl = tab.url || '';
    const text = String(args.text ?? '');
    let r = null;
    let lost = false;
    try {
      r = await this.callContent(tab.id, 'type', { ref: args.ref, text, clear: args.clear === true, submit: args.submit === true });
    } catch (e) {
      if (e?.code === 'PAGE_CONNECTION_LOST' && args.submit === true) lost = true;
      else throw e;
    }
    let out;
    if (lost) {
      out = `Typed ${text.length} char(s)${args.ref ? ` into ${args.ref}` : ''} + Enter; the page navigated or reloaded before the reply arrived.`;
    } else {
      out = `Typed ${r.charCount} char(s)${args.ref ? ` into ${args.ref}` : ''}${args.submit ? ' + Enter' : ''}.\nCurrent value: ${JSON.stringify(r.value)}`;
      if (r.note) out += `\nNote: ${r.note}`;
      if (r.submitAction) out += `\nEnter: ${r.submitAction}`;
    }
    const settled = await this.waitForSettled(tab.id, { timeoutMs: args.submit ? 12000 : 1800, quietMs: args.submit ? 500 : 260 });
    const after = settled.tab || (await api.tabs.get(tab.id).catch(() => null));
    if (after) {
      if ((after.url || '') !== beforeUrl) out += `\nNavigated → ${after.url}${after.title ? ` (${after.title})` : ''}`;
      else if (args.submit === true && (after.status === 'loading' || settled.timedOut)) out += '\nThe page is still loading…';
    }
    if (args.submit === true) out += '\nNext: call snapshot to see the result.';
    this.touch(group);
    return { text: out, meta: { tabId: tab.id, groupId: group.id, ...(after ? { url: after.url || '', title: after.title || '' } : {}) } };
  }

  async fillForm(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const mode = args.mode === 'set' ? 'set' : 'type';
    const r = await this.callContent(tab.id, 'fill_form', { fields: args.fields || [], mode });
    this.touch(group);
    const lines = Array.isArray(r.lines) ? r.lines.slice() : [];
    const total = lines.length;
    lines.push('', `Filled ${r.okCount}/${total} field(s).`);
    if (r.failCount > 0) lines.push('Failed fields are marked ✗ above. Adjust the value/ref and retry, or use click + snapshot for custom widgets; password/verification-code fields need need_human.');
    const beforeUrl = tab.url || '';
    const settled = await this.waitForSettled(tab.id, { timeoutMs: 2200, quietMs: 280 });
    const after = settled.tab || (await api.tabs.get(tab.id).catch(() => null));
    if (after && (after.url || '') !== beforeUrl) lines.push(`Navigated → ${after.url}${after.title ? ` (${after.title})` : ''}`);
    return { text: lines.join('\n'), meta: { tabId: tab.id, groupId: group.id, okCount: r.okCount, failCount: r.failCount } };
  }

  async pressKey(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const beforeUrl = tab.url || '';
    let r = null;
    let lost = false;
    try {
      r = await this.callContent(tab.id, 'press_key', { keys: args.keys });
    } catch (e) {
      if (e?.code === 'PAGE_CONNECTION_LOST') lost = true;
      else throw e;
    }
    const enterish = /enter/i.test(String(args.keys || ''));
    const settled = await this.waitForSettled(tab.id, { timeoutMs: enterish ? 10000 : 2000, quietMs: enterish ? 500 : 260 });
    const after = settled.tab || (await api.tabs.get(tab.id).catch(() => null));
    let out = `Pressed ${args.keys}.`;
    if (lost) out += ' The page navigated or reloaded while pressing keys.';
    else if (r && r.notes && r.notes.length) out += `\nNotes: ${r.notes.join('; ')}`;
    if (after) {
      if ((after.url || '') !== beforeUrl) out += `\nNavigated → ${after.url}${after.title ? ` (${after.title})` : ''}`;
      else if (enterish && (after.status === 'loading' || settled.timedOut)) out += '\nThe page is still loading…';
    }
    if (enterish) out += '\nNext: call snapshot to see the updated page.';
    this.touch(group);
    return { text: out, meta: { tabId: tab.id, groupId: group.id, ...(after ? { url: after.url || '', title: after.title || '' } : {}) } };
  }

  async scroll(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const r = await this.callContent(tab.id, 'scroll', { ref: args.ref, direction: args.direction || 'down', amount: args.amount });
    this.touch(group);
    const head = args.ref != null ? `Scrolled ${args.ref} into view.` : 'Scrolled.';
    return { text: `${head} Position y=${r.y} of ${r.h} (viewport ${r.vh}). Take a new snapshot for refs.`, meta: { tabId: tab.id, groupId: group.id, ...r } };
  }

  async waitFor(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const timeoutMs = clampInt(args.timeoutMs, 500, 110000, 15000);
    let r;
    try {
      r = await this.callContent(tab.id, 'wait_for', { text: args.text, selector: args.selector, gone: args.gone === true, timeoutMs });
    } catch (e) {
      if (e?.code === 'PAGE_CONNECTION_LOST' || e?.code === 'NO_PAGE_RESPONSE') {
        this.touch(group);
        return { text: `The page navigated or reloaded while waiting; call snapshot(tabId=${tab.id}) to check the current page.`, meta: { tabId: tab.id, groupId: group.id, navigated: true } };
      }
      throw e;
    }
    this.touch(group);
    const secs = (r.elapsedMs / 1000).toFixed(1);
    const text = r.found
      ? `Found ${r.description} after ${secs}s.`
      : `⏱ Timed out after ${secs}s waiting for ${r.description}. The page may still be loading or the wording differs; try snapshot, read_text, or a longer timeout.`;
    return { text, meta: { tabId: tab.id, groupId: group.id, found: Boolean(r.found), elapsedMs: r.elapsedMs } };
  }

  async screenshot(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    let dataUrl;
    try {
      dataUrl = await api.tabs.captureTab(tab.id, { format: 'png' });
    } catch (e) {
      throw new ToolError(`Screenshot failed: ${e?.message || e}. The tab may be restricted or unavailable; try bringing it to the front with need_human or reload it.`, 'SCREENSHOT_FAILED');
    }
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) throw new ToolError('Screenshot failed: Firefox returned no image data for this tab.', 'SCREENSHOT_FAILED');
    const comma = dataUrl.indexOf(',');
    if (comma < 0) throw new ToolError('Screenshot failed: malformed image data URL.', 'SCREENSHOT_FAILED');
    const header = dataUrl.slice(0, comma);
    const mimeType = /^data:(image\/[a-z0-9.+-]+)/i.exec(header)?.[1] || 'image/png';
    const data = dataUrl.slice(comma + 1).replace(/\s+/g, '');
    if (!data) throw new ToolError('Screenshot failed: image data is empty.', 'SCREENSHOT_FAILED');
    const latest = await api.tabs.get(tab.id).catch(() => tab);
    this.touch(group);
    return {
      text: `Screenshot of tab ${tab.id} (${latest?.url || tab.url || ''}) — viewport in CSS pixels. Use click x,y with these coordinates if needed.`,
      image: { mimeType, data },
      meta: { tabId: tab.id, groupId: group.id, url: latest?.url || tab.url || '', title: latest?.title || tab.title || '' },
    };
  }

  async needHuman(args = {}) {
    const { tab, group } = await this.getOwned(args.tabId);
    const kind = ['login', 'register', 'captcha', 'verify', 'other'].includes(args.kind) ? args.kind : 'other';
    const reason = normText(args.reason).slice(0, 200) || `Tab ${tab.id} needs the user's attention`;
    try {
      await api.tabs.update(tab.id, { active: true });
    } catch {}
    try {
      if (tab.windowId != null) await api.windows.update(tab.windowId, { focused: true });
    } catch {}
    const waitSec = clampInt(args.waitSec, 0, 100, 0);
    let waitNote = '';
    let changed = false;
    if (waitSec > 0) {
      const start = Date.now();
      const baselineSig = await this.callContent(tab.id, 'page_signature', {}).catch(() => null);
      const baseUrl = tab.url || '';
      const baseTitle = tab.title || '';
      let outcome = null;
      while (Date.now() - start < waitSec * 1000) {
        await sleep(1200);
        const t = await api.tabs.get(tab.id).catch(() => null);
        if (!t) {
          outcome = { closed: true };
          break;
        }
        let sig = null;
        try {
          sig = await this.callContent(tab.id, 'page_signature', {});
        } catch {}
        const urlChanged = (t.url || '') !== baseUrl;
        const titleChanged = (t.title || '') !== baseTitle;
        const sigChanged = Boolean(sig && baselineSig && sig.hash !== baselineSig.hash);
        if (urlChanged || titleChanged || sigChanged) {
          outcome = { closed: false, url: t.url || '', title: t.title || '', afterMs: Date.now() - start };
          break;
        }
      }
      if (!outcome) waitNote = `\n\nNote: waited ${waitSec}s and the page did not visibly change. The user may still be working; check with them, then call snapshot(${tab.id}).`;
      else if (outcome.closed) waitNote = '\n\nUpdate: the tab was closed while waiting.';
      else {
        changed = true;
        waitNote = `\n\nUpdate: the page changed after ${Math.max(1, Math.round(outcome.afterMs / 1000))}s (${outcome.url || 'new page'}). Call snapshot(${tab.id}) to verify the step is complete before continuing.`;
      }
    }
    this.touch(group);
    const text = `🧩 NEEDS_HUMAN (${kind})\nBrought tab ${tab.id} (${JSON.stringify(tab.title || '')} — ${tab.url || ''}) to the front of Firefox and flagged the extension badge.\nReason: ${reason}\n\nNow tell the user in the chat exactly what to do (use ask_user if available) and wait for their reply. Never ask for passwords or verification codes in chat, and never type them. After the user replies, call snapshot(${tab.id}) to confirm the step is complete before continuing.${waitNote}`;
    return { text, meta: { needHuman: { tabId: tab.id, kind, reason, at: Date.now() }, tabId: tab.id, groupId: group.id, changed } };
  }

  async version() {
    let fx = '?';
    try {
      fx = /Firefox\/([\d.]+)/.exec(navigator.userAgent || '')?.[1] || '?';
    } catch {}
    return { text: `Firefox extension v${EXTENSION_VERSION} on Firefox ${fx}` };
  }

  async focusTab(tabId) {
    const tid = Number(tabId);
    if (!Number.isInteger(tid) || tid < 0) throw new ToolError('tabId is required.', 'NO_TAB');
    const tab = await api.tabs.get(tid).catch(() => null);
    if (!tab) throw new ToolError('Tab no longer exists.', 'TAB_CLOSED');
    await api.tabs.update(tid, { active: true });
    if (tab.windowId != null) await api.windows.update(tab.windowId, { focused: true }).catch(() => {});
    return true;
  }

  // ---------- attach_files internals ----------
  async attachPrepare(args = {}) {
    const uploadId = String(args.uploadId || '');
    if (!uploadId) throw new ToolError('uploadId missing.', 'BAD_UPLOAD');
    const { tab, group } = await this.getOwned(args.tabId);
    if (!Array.isArray(args.files) || !args.files.length) throw new ToolError('files missing.', 'BAD_UPLOAD');
    const probe = await this.callContent(tab.id, 'upload_probe', { ref: args.ref });
    if (args.files.length > 1 && !probe.multiple) throw new ToolError(`Ref ${args.ref} is a single-file input; provide one path.`, 'SINGLE_FILE_INPUT');
    const files = args.files.slice(0, 10).map((f) => ({
      name: String(f.name || 'file'),
      type: String(f.type || 'application/octet-stream'),
      size: Number(f.size) || 0,
      lastModified: Number(f.lastModified) || Date.now(),
    }));
    for (const [id, up] of this.uploads) if (Date.now() - up.createdAt > 10 * 60 * 1000) this.uploads.delete(id);
    this.uploads.set(uploadId, { tabId: tab.id, groupId: group.id, ref: args.ref, files, chunks: files.map(() => []), totalB64: 0, createdAt: Date.now() });
    return { uploadId, label: probe.label, multiple: Boolean(probe.multiple), accept: probe.accept || '', text: '' };
  }

  async attachChunk(args = {}) {
    const id = String(args.uploadId || '');
    const up = this.uploads.get(id);
    if (!up) throw new ToolError('Upload session expired or unknown; retry attach_files.', 'UPLOAD_EXPIRED');
    const fi = Number(args.fileIndex);
    const ci = Number(args.chunkIndex);
    const data = args.data;
    if (!Number.isInteger(fi) || fi < 0 || fi >= up.files.length || !Number.isInteger(ci) || ci < 0 || typeof data !== 'string') {
      throw new ToolError('Invalid upload chunk.', 'BAD_UPLOAD');
    }
    if (up.totalB64 + data.length > MAX_UPLOAD_TOTAL_B64) {
      this.uploads.delete(id);
      throw new ToolError('Upload exceeds the 48 MiB limit.', 'UPLOAD_TOO_LARGE');
    }
    while (up.chunks[fi].length < ci) up.chunks[fi].push('');
    up.chunks[fi][ci] = data;
    up.totalB64 += data.length;
    return { received: true, chunks: up.chunks[fi].length, text: '' };
  }

  async attachCommit(args = {}) {
    const id = String(args.uploadId || '');
    const up = this.uploads.get(id);
    if (!up) throw new ToolError('Upload session expired or unknown; retry attach_files.', 'UPLOAD_EXPIRED');
    this.uploads.delete(id);
    const files = up.files.map((meta, i) => ({ ...meta, dataBase64: (up.chunks[i] || []).join('') }));
    const r = await this.callContent(up.tabId, 'upload_files', { ref: up.ref, files });
    const g = this.state.groups[up.groupId];
    if (g) this.touch(g);
    return {
      text: `Attached ${r.count} file(s) to ${up.ref}${r.label ? ` (${JSON.stringify(r.label)})` : ''}: ${r.names.map((n) => JSON.stringify(n)).join(', ')}. Take a snapshot to verify the page shows the attachment.`,
      meta: { tabId: up.tabId, groupId: up.groupId, names: r.names, count: r.count, ref: up.ref },
    };
  }

  attachAbort(args = {}) {
    const id = String(args.uploadId || '');
    if (id) this.uploads.delete(id);
    return { text: 'aborted' };
  }
}
