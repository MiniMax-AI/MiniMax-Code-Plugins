#!/usr/bin/env node
'use strict';

// Swarm Board MCP server: append-only message board + shared task board for multi-agent swarms.
// State lives in <tmp>/mcode-swarm/<team>/events.jsonl so independent sessions share one log.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const readline = require('node:readline');

const SERVER_NAME = 'swarmboard';
const VERSION = '1.1.3';
const STATE_ROOT = process.env.SWARM_STATE_DIR && process.env.SWARM_STATE_DIR.trim()
  ? path.resolve(process.env.SWARM_STATE_DIR.trim())
  : path.join(os.tmpdir(), 'mcode-swarm');
const BOARD_STATE_FILE = path.join(STATE_ROOT, 'board.json');
const TEAM_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;
const TASK_STATUS = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'];
const MSG_KINDS = ['chat', 'finding', 'question', 'answer', 'handoff', 'blocker', 'decision', 'result', 'system'];
const MEMBER_KINDS = ['session', 'subagent'];
const MAX_BODY = 12000;

class ToolError extends Error {}
function fail(message) { throw new ToolError(message); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();
const shortHash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 4);

function slug(s, fallback) {
  const out = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
  return out || (fallback || 'x');
}
function memberIdFor(name, taken) {
  const base = slug(name, 'm-' + shortHash(name));
  let id = base;
  let n = 2;
  while (taken.has(id)) { id = base + '-' + n; n += 1; }
  return id;
}
function reqStr(v, name) {
  if (typeof v !== 'string' || !v.trim()) fail('参数 ' + name + ' 不能为空');
  return v.trim();
}
function optStr(v) { return v === undefined || v === null ? '' : String(v); }
function clipText(v, max) {
  const s = String(v === undefined || v === null ? '' : v);
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
function strList(v, name) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) fail('参数 ' + name + ' 必须是字符串数组');
  return v.map((x) => x.trim()).filter(Boolean);
}
function intIn(v, name, min, max, dflt) {
  if (v === undefined || v === null) return dflt;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail('参数 ' + name + ' 必须是 ' + min + ' 到 ' + max + ' 之间的整数');
  return n;
}

function teamDir(teamId) {
  if (typeof teamId !== 'string' || !TEAM_ID_RE.test(teamId)) {
    fail('团队标识无效: ' + JSON.stringify(teamId) + '。请使用 swarm_init 返回的 team 值，或用 swarm_teams 查看现有团队。');
  }
  return path.join(STATE_ROOT, teamId);
}
function eventsFile(teamId) { return path.join(teamDir(teamId), 'events.jsonl'); }
function teamExists(teamId) {
  try { return typeof teamId === 'string' && TEAM_ID_RE.test(teamId) && fs.existsSync(eventsFile(teamId)); }
  catch { return false; }
}

function readEvents(teamId) {
  let raw;
  try { raw = fs.readFileSync(eventsFile(teamId), 'utf8'); }
  catch { fail('团队不存在: ' + teamId + '。请先调用 swarm_init 创建团队，或用 swarm_teams 查看现有团队。'); }
  const out = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const ev = JSON.parse(t);
      if (ev && typeof ev === 'object' && typeof ev.seq === 'number') out.push(ev);
    } catch { /* ignore a torn trailing line while another process appends */ }
  }
  return out;
}
function appendEvents(teamId, list) {
  if (!list.length) return;
  fs.appendFileSync(eventsFile(teamId), list.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
}

async function withTeamLock(teamId, fn) {
  const lock = path.join(teamDir(teamId), '.lock');
  const start = Date.now();
  for (;;) {
    try { fs.mkdirSync(lock); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        const st = fs.statSync(lock);
        if (Date.now() - st.mtimeMs > 15000) { fs.rmSync(lock, { recursive: true, force: true }); continue; }
      } catch { /* lock vanished, retry */ }
      if (Date.now() - start > 10000) fail('共享看板正忙（等待团队锁超时），请稍后重试。');
      await sleep(15 + Math.floor(Math.random() * 25));
    }
  }
  try { return await fn(); }
  finally { try { fs.rmSync(lock, { recursive: true, force: true }); } catch { /* ignore */ } }
}

// ---------- scope overlap ----------
function normScope(s) {
  return String(s || '').replace(/\\/g, '/').trim().replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
}
function scopeOverlap(a, b) {
  a = normScope(a); b = normScope(b);
  if (!a || !b) return false;
  if (a === b) return true;
  const wildA = a.includes('*'), wildB = b.includes('*');
  const baseA = a.replace(/\/\*+$/, ''), baseB = b.replace(/\/\*+$/, '');
  if (!wildA && !wildB) return a.startsWith(b + '/') || b.startsWith(a + '/');
  if (!wildA) return a === baseB || a.startsWith(baseB + '/') || a.startsWith(baseA + '/');
  if (!wildB) return b === baseA || b.startsWith(baseA + '/') || b.startsWith(baseB + '/');
  return baseA === baseB || baseA.startsWith(baseB + '/') || baseB.startsWith(baseA + '/');
}
function overlapFindings(tasks) {
  const active = tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress' || t.status === 'blocked');
  const found = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i], b = active[j];
      if (a.owner && b.owner && a.owner === b.owner) continue;
      const hit = [];
      for (const sa of a.writeScopes) for (const sb of b.writeScopes) if (scopeOverlap(sa, sb)) hit.push(sa + ' ~ ' + sb);
      if (hit.length) found.push({ a: a.id, b: b.id, titleA: a.title, titleB: b.title, ownerA: a.owner, ownerB: b.owner, scopes: [...new Set(hit)] });
    }
  }
  return found;
}

// ---------- state derivation ----------
function derive(events, teamId, untilSeq) {
  const cutoff = untilSeq === undefined || untilSeq === null ? Infinity : untilSeq;
  const list = events.filter((e) => e.seq <= cutoff);
  const state = {
    team: teamId, name: '', goal: '', workspace: '', status: 'open', summary: '',
    createdAt: null, closedAt: null,
    members: [], tasks: [], messages: [], overlaps: [],
    totalSeq: list.length, lastSeq: list.length, nextTaskNumber: 1,
  };
  const memberMap = new Map();
  const taskMap = new Map();
  let taskCounter = 0;
  let maxTaskNo = 0;
  const setAction = (memberId, kind, summary, ev) => {
    const m = memberMap.get(memberId);
    if (m) m.lastAction = { seq: ev.seq, kind, summary: clipText(summary, 120), at: ev.ts };
  };
  for (const ev of list) {
    switch (ev.type) {
      case 'team.created':
        state.goal = ev.goal || ''; state.name = ev.name || ''; state.workspace = ev.workspace || '';
        state.createdAt = ev.ts || null; break;
      case 'team.closed':
        state.status = 'closed'; state.summary = ev.summary || ''; state.closedAt = ev.ts || null; break;
      case 'member.joined': {
        let m = memberMap.get(ev.memberId);
        if (!m) {
          m = { id: ev.memberId, name: ev.name, role: ev.role, kind: ev.kind || 'session', sessionId: ev.sessionId || null, status: 'idle', note: ev.note || '', joinedAt: ev.ts, updatedAt: ev.ts, lastAction: null };
          memberMap.set(m.id, m); state.members.push(m);
        } else {
          if (ev.role) m.role = ev.role;
          if (ev.kind) m.kind = ev.kind;
          if (ev.sessionId) m.sessionId = ev.sessionId;
          if (ev.note !== undefined) m.note = ev.note;
          m.updatedAt = ev.ts;
        }
        setAction(ev.memberId, 'join', '注册成员' + (ev.role ? '（' + ev.role + '）' : ''), ev);
        break;
      }
      case 'member.updated': {
        const m = memberMap.get(ev.memberId);
        if (m) {
          if (ev.sessionId) m.sessionId = ev.sessionId;
          if (ev.status) m.status = ev.status;
          if (ev.note !== undefined) m.note = ev.note;
          m.updatedAt = ev.ts;
        }
        setAction(ev.memberId, 'status', '状态 ' + (ev.status || '更新') + (ev.note ? '：' + ev.note : ''), ev);
        break;
      }
      case 'message.posted':
        state.messages.push({ id: ev.id, seq: ev.seq, ts: ev.ts, from: ev.from, to: ev.to, kind: ev.kind, body: ev.body, replyTo: ev.replyTo || null });
        setAction(ev.from, 'message', '发给 ' + (ev.to === 'board' ? '消息板' : ev.to === 'all' ? '全体' : ev.to) + '：' + clipText(ev.body, 80), ev);
        break;
      case 'task.created': {
        taskCounter += 1;
        const tn = /^T-(\d+)$/.exec(String(ev.taskId || ''));
        if (tn) maxTaskNo = Math.max(maxTaskNo, Number(tn[1]));
        const t = { id: ev.taskId, title: ev.title, description: ev.description || '', owner: ev.owner || null, status: 'todo', writeScopes: ev.writeScopes || [], blockedBy: ev.blockedBy || [], priority: ev.priority || 'normal', createdBy: ev.createdBy || null, createdAt: ev.ts, updatedAt: ev.ts, notes: [] };
        taskMap.set(t.id, t); state.tasks.push(t);
        if (ev.createdBy) setAction(ev.createdBy, 'task', '创建 ' + ev.taskId + ' ' + clipText(ev.title, 50), ev);
        else if (ev.owner) setAction(ev.owner, 'task', '被指派 ' + ev.taskId + ' ' + clipText(ev.title, 50), ev);
        break;
      }
      case 'task.updated': {
        const t = taskMap.get(ev.taskId);
        if (t) {
          for (const k of ['status', 'owner', 'title', 'description', 'priority']) if (ev[k] !== undefined) t[k] = ev[k];
          if (ev.writeScopes) t.writeScopes = ev.writeScopes;
          if (ev.blockedBy) t.blockedBy = ev.blockedBy;
          t.updatedAt = ev.ts;
          if (ev.note) t.notes.push({ by: ev.by || null, note: ev.note, status: t.status, at: ev.ts, seq: ev.seq });
        }
        setAction(ev.by, 'task', ev.taskId + ' ' + (ev.status ? '→ ' + ev.status : '更新') + (ev.note ? '：' + clipText(ev.note, 70) : ''), ev);
        break;
      }
      default: break;
    }
  }
  for (const t of state.tasks) {
    t.blockedByOpen = t.blockedBy.filter((id) => {
      const b = taskMap.get(id);
      return !b || (b.status !== 'done' && b.status !== 'cancelled');
    });
  }
  state.overlaps = overlapFindings(state.tasks);
  state.nextTaskNumber = Math.max(taskCounter, maxTaskNo) + 1;
  state.totalSeq = events.length;
  state.lastSeq = list.length;
  const counts = { todo: 0, in_progress: 0, blocked: 0, done: 0, cancelled: 0 };
  for (const t of state.tasks) { if (counts[t.status] !== undefined) counts[t.status] += 1; }
  state.taskCounts = counts;
  state.memberCount = state.members.length;
  state.messageCount = state.messages.length;
  return { state, memberMap, taskMap, list };
}

function resolveMember(memberMap, ref) {
  if (typeof ref !== 'string' || !ref.trim()) fail('需要提供成员名或成员 id');
  const key = ref.trim().toLowerCase();
  for (const m of memberMap.values()) {
    if (m.id.toLowerCase() === key || String(m.name).toLowerCase() === key) return m;
  }
  fail('找不到成员 ' + JSON.stringify(ref) + '。新成员需要先用 swarm_join 注册（team + name）再被引用，或改用下面已注册的成员名。当前成员: ' + (Array.from(memberMap.values()).map((m) => m.id).join(', ') || '（无，先调用 swarm_join 注册 lead 与队友）'));
}
function resolveTask(taskMap, ref) {
  if (typeof ref !== 'string' || !ref.trim()) fail('需要提供 taskId，例如 T-1');
  const key = ref.trim().toUpperCase();
  for (const t of taskMap.values()) if (t.id.toUpperCase() === key) return t;
  fail('找不到任务 ' + JSON.stringify(ref) + '。当前任务: ' + (Array.from(taskMap.values()).map((t) => t.id).join(', ') || '（无）'));
}

async function mutate(teamId, options, fn) {
  return withTeamLock(teamId, async () => {
    const events = readEvents(teamId);
    const ctx = derive(events, teamId);
    if (options.requireOpen && ctx.state.status !== 'open') fail('团队 ' + teamId + ' 已收工（' + (ctx.state.summary || '无总结') + '），不能再修改。');
    const newEvents = [];
    const append = (ev) => {
      const full = Object.assign({}, ev);
      full.seq = events.length + 1;
      full.ts = nowIso();
      events.push(full);
      newEvents.push(full);
      return full;
    };
    const result = await fn({ append, state: ctx.state, memberMap: ctx.memberMap, taskMap: ctx.taskMap });
    appendEvents(teamId, newEvents);
    return result;
  });
}

// ---------- tool implementations ----------
function toolInit(args) {
  const goal = reqStr(args.goal, 'goal');
  const name = optStr(args.name).trim();
  const workspace = optStr(args.workspace).trim();
  const createdBy = optStr(args.createdBy).trim() || 'user';
  fs.mkdirSync(STATE_ROOT, { recursive: true });
  const base = slug(name || 'team', 'team').slice(0, 24) || 'team';
  let team = '';
  for (let i = 0; i < 20; i += 1) {
    const candidate = base + '-' + crypto.randomBytes(3).toString('hex');
    if (!fs.existsSync(path.join(STATE_ROOT, candidate))) { team = candidate; break; }
  }
  if (!team) fail('无法生成唯一的团队标识，请稍后重试');
  fs.mkdirSync(path.join(STATE_ROOT, team), { recursive: true });
  const ev = { seq: 1, ts: nowIso(), type: 'team.created', goal, name, workspace, createdBy };
  appendEvents(team, [ev]);
  return {
    team, name: name || team, goal, workspace: workspace || null, status: 'open',
    next: '团队已创建。接下来: swarm_join 注册协调者与队友 -> swarm_task_create 拆任务 -> swarm_open_board 打开看板 -> 派发队友。',
  };
}

async function toolJoin(args) {
  const team = reqStr(args.team, 'team');
  const name = reqStr(args.name, 'name');
  const role = optStr(args.role).trim() || 'member';
  const kind = optStr(args.kind).trim() || 'session';
  if (!MEMBER_KINDS.includes(kind)) fail('参数 kind 只能是 ' + MEMBER_KINDS.join('、'));
  const sessionId = optStr(args.sessionId).trim();
  const note = args.note === undefined ? undefined : optStr(args.note);
  return mutate(team, { requireOpen: true }, ({ append, memberMap, state }) => {
    let existing = null;
    for (const m of memberMap.values()) if (String(m.name).toLowerCase() === name.toLowerCase()) existing = m;
    const roster = state.members.map((m) => ({ id: m.id, name: m.name, role: m.role, kind: m.kind, sessionId: m.sessionId || null }));
    if (existing) {
      append({ type: 'member.joined', memberId: existing.id, name: existing.name, role, kind, sessionId: sessionId || undefined, note: note !== undefined ? note : existing.note });
      for (const r of roster) if (r.id === existing.id) { r.role = role; r.kind = kind; if (sessionId) r.sessionId = sessionId; }
      return { team, memberId: existing.id, updated: true, roster };
    }
    const id = memberIdFor(name, new Set(memberMap.keys()));
    append({ type: 'member.joined', memberId: id, name, role, kind, sessionId: sessionId || undefined, note: note || '' });
    roster.push({ id, name, role, kind, sessionId: sessionId || null });
    return { team, memberId: id, updated: false, roster };
  });
}

async function toolBind(args) {
  const team = reqStr(args.team, 'team');
  const memberRef = reqStr(args.member, 'member');
  const sessionId = reqStr(args.sessionId, 'sessionId');
  return mutate(team, { requireOpen: true }, ({ append, memberMap }) => {
    const m = resolveMember(memberMap, memberRef);
    append({ type: 'member.updated', memberId: m.id, sessionId });
    return { team, memberId: m.id, sessionId, bound: true };
  });
}

async function toolStatus(args) {
  const team = reqStr(args.team, 'team');
  const events = readEvents(team);
  const { state } = derive(events, team);
  return {
    team: state.team, name: state.name, goal: state.goal, workspace: state.workspace || null, status: state.status, summary: state.summary,
    createdAt: state.createdAt, closedAt: state.closedAt, lastSeq: state.totalSeq,
    taskCounts: state.taskCounts, overlaps: state.overlaps,
    members: state.members.map((m) => ({ id: m.id, name: m.name, role: m.role, kind: m.kind, status: m.status, sessionId: m.sessionId, note: m.note || undefined, activeTasks: state.tasks.filter((t) => t.owner === m.id && (t.status === 'in_progress' || t.status === 'blocked')).map((t) => t.id), lastAction: m.lastAction || null })),
    tasks: state.tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, owner: t.owner, priority: t.priority, writeScopes: t.writeScopes, blockedBy: t.blockedBy, blockedByOpen: t.blockedByOpen })),
    unownedTasks: state.tasks.filter((t) => !t.owner && t.status === 'todo').map((t) => t.id),
    recentMessages: state.messages.slice(-5).map((m) => ({ seq: m.seq, from: m.from, to: m.to, kind: m.kind, body: m.body.length > 160 ? m.body.slice(0, 159) + '…' : m.body })),
  };
}

function toolTeams() {
  if (!fs.existsSync(STATE_ROOT)) return { teams: [] };
  const dirs = fs.readdirSync(STATE_ROOT, { withFileTypes: true }).filter((d) => d.isDirectory() && TEAM_ID_RE.test(d.name));
  const teams = [];
  for (const d of dirs) {
    try {
      const events = readEvents(d.name);
      const { state } = derive(events, d.name);
      teams.push({ team: d.name, name: state.name, goal: state.goal.length > 120 ? state.goal.slice(0, 119) + '…' : state.goal, status: state.status, createdAt: state.createdAt, lastSeq: state.totalSeq, members: state.memberCount, tasks: state.taskCounts });
    } catch { /* skip unreadable */ }
  }
  teams.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return { teams: teams.slice(0, 30) };
}

async function toolPost(args) {
  const team = reqStr(args.team, 'team');
  const fromRef = reqStr(args.from, 'from');
  const toRaw = optStr(args.to).trim() || 'board';
  const kind = optStr(args.kind).trim() || 'chat';
  const body = reqStr(args.body, 'body');
  if (body.length > MAX_BODY) fail('消息过长（超过 ' + MAX_BODY + ' 字符），请拆成多条并写清 taskId');
  if (!MSG_KINDS.includes(kind)) fail('参数 kind 只能是 ' + MSG_KINDS.join('、'));
  const replyTo = optStr(args.replyTo).trim() || null;
  return mutate(team, { requireOpen: true }, ({ append, memberMap, state }) => {
    const from = resolveMember(memberMap, fromRef);
    let to = toRaw;
    if (to !== 'board' && to !== 'all') to = resolveMember(memberMap, toRaw).id;
    if (replyTo) {
      const found = state.messages.find((m) => m.id.toLowerCase() === replyTo.toLowerCase());
      if (!found) fail('replyTo 指向的消息不存在: ' + replyTo);
    }
    const seq = (state.totalSeq || 0) + 1;
    const id = 'M' + seq;
    const ev = append({ type: 'message.posted', id, from: from.id, to, kind, body, replyTo: replyTo || undefined });
    return { team, id, seq: ev.seq, from: from.id, to, kind, ts: ev.ts };
  });
}

async function toolInbox(args) {
  const team = reqStr(args.team, 'team');
  const memberRef = reqStr(args.member, 'member');
  const since = intIn(args.since, 'since', 0, 100000000, 0);
  const events = readEvents(team);
  const { state, memberMap } = derive(events, team);
  const me = resolveMember(memberMap, memberRef);
  const items = [];
  for (const ev of events) {
    if (ev.seq <= since) continue;
    if (!relevantTo(ev, me.id)) continue;
    items.push(slimEvent(ev));
  }
  const pending = state.tasks.filter((t) => t.owner === me.id && (t.status === 'todo' || t.status === 'in_progress' || t.status === 'blocked'))
    .map((t) => ({ id: t.id, title: t.title, status: t.status, blockedByOpen: t.blockedByOpen }));
  return { team, member: me.id, since, nextSeq: events.length, events: items, pendingTasks: pending, teamStatus: state.status };
}
function relevantTo(ev, memberId) {
  switch (ev.type) {
    case 'team.closed': return true;
    case 'message.posted': return ev.to === memberId || ev.to === 'all';
    case 'member.updated': return ev.memberId === memberId;
    case 'task.created': return ev.owner === memberId || ev.createdBy === memberId;
    case 'task.updated': return ev.owner === memberId || ev.by === memberId;
    default: return false;
  }
}
function slimEvent(ev) {
  if (ev.type === 'message.posted') {
    const m = { seq: ev.seq, ts: ev.ts, type: 'message', id: ev.id, from: ev.from, to: ev.to, kind: ev.kind, body: ev.body };
    if (ev.replyTo) m.replyTo = ev.replyTo;
    return m;
  }
  const out = { seq: ev.seq, ts: ev.ts, type: ev.type };
  for (const k of ['taskId', 'title', 'status', 'owner', 'note', 'by', 'memberId', 'sessionId', 'summary', 'priority', 'blockedBy', 'writeScopes', 'name', 'role', 'kind']) {
    const v = ev[k];
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out;
}

function toolBoard(args) {
  const team = reqStr(args.team, 'team');
  const since = args.since === undefined || args.since === null ? null : intIn(args.since, 'since', 0, 100000000, 0);
  const scope = optStr(args.scope).trim() || 'board';
  if (!['board', 'all', 'dm'].includes(scope)) fail('参数 scope 只能是 board、all 或 dm');
  let limit = 50;
  if (args.limit !== undefined && args.limit !== null) {
    const n = Number(args.limit);
    if (Number.isInteger(n) && Number.isFinite(n)) limit = Math.min(200, Math.max(1, n));
    else fail('参数 limit 必须是整数（上限 200，超出会按 200 处理）');
  }
  const events = readEvents(team);
  const matched = [];
  let totalMessages = 0;
  for (const ev of events) {
    if (ev.type !== 'message.posted') continue;
    totalMessages += 1;
    const direct = ev.to !== 'board' && ev.to !== 'all';
    if (scope === 'board' && direct) continue;
    if (scope === 'dm' && !direct) continue;
    if (since !== null && ev.seq <= since) continue;
    matched.push({ seq: ev.seq, ts: ev.ts, id: ev.id, from: ev.from, to: ev.to, kind: ev.kind, body: ev.body, replyTo: ev.replyTo || undefined });
  }
  const total = matched.length;
  const out = since === null ? matched.slice(-limit) : matched.slice(0, limit);
  const nextSince = out.length ? out[out.length - 1].seq : (since === null ? 0 : since);
  return {
    team, scope, limit, totalMessages, totalMatched: total,
    totalBoardMessages: totalMessages, nextSeq: events.length, nextSince,
    hasMore: total > out.length, messages: out,
  };
}

async function toolTaskCreate(args) {
  const team = reqStr(args.team, 'team');
  const title = reqStr(args.title, 'title');
  const description = optStr(args.description).trim();
  const ownerRef = optStr(args.owner).trim();
  const writeScopes = strList(args.writeScopes, 'writeScopes');
  const blockedByRaw = strList(args.blockedBy, 'blockedBy');
  const priority = optStr(args.priority).trim() || 'normal';
  if (!['low', 'normal', 'high'].includes(priority)) fail('参数 priority 只能是 low、normal、high');
  const createdByRef = optStr(args.createdBy).trim();
  return mutate(team, { requireOpen: true }, ({ append, memberMap, taskMap, state }) => {
    const owner = ownerRef ? resolveMember(memberMap, ownerRef).id : null;
    const createdBy = createdByRef ? resolveMember(memberMap, createdByRef).id : null;
    const blockedBy = blockedByRaw.map((id) => resolveTask(taskMap, id).id);
    const scopeWarnings = [];
    for (const t of taskMap.values()) {
      if (t.status === 'done' || t.status === 'cancelled') continue;
      if (owner && t.owner && owner === t.owner) continue;
      const hit = [];
      for (const a of writeScopes) for (const b of t.writeScopes) if (scopeOverlap(a, b)) hit.push(a + ' ~ ' + b);
      if (hit.length) scopeWarnings.push({ taskId: t.id, title: t.title, owner: t.owner, scopes: [...new Set(hit)] });
    }
    const blockedByOpen = blockedBy.filter((id) => { const b = taskMap.get(id); return !b || (b.status !== 'done' && b.status !== 'cancelled'); });
    const taskId = 'T-' + state.nextTaskNumber;
    const newTask = { id: taskId, title, owner, status: 'todo', writeScopes, blockedBy, priority, createdBy, description };
    append({ type: 'task.created', taskId, title, description, owner, writeScopes, blockedBy, priority, createdBy });
    return { team, task: newTask, blockedByOpen, warnings: scopeWarnings };
  });
}

async function _toolTaskClaim(args) {
  const team = reqStr(args.team, 'team');
  const memberRef = reqStr(args.member, 'member');
  const taskRef = reqStr(args.taskId, 'taskId');
  const force = args.force === true;
  const note = optStr(args.note).trim() || ('由 ' + memberRef + ' 认领');
  return mutate(team, { requireOpen: true }, ({ append, memberMap, taskMap, state }) => {
    const me = resolveMember(memberMap, memberRef);
    const task = resolveTask(taskMap, taskRef);
    if (task.status === 'done' || task.status === 'cancelled') fail('任务 ' + task.id + ' 已是 ' + task.status + ' 状态，不能再认领');
    if (task.owner && task.owner !== me.id) fail('任务 ' + task.id + ' 已属于 ' + task.owner + '。若需交接，请先由 lead 用 swarm_task_update 把 owner 改为 ' + me.id + '。');
    const open = task.blockedBy.filter((id) => { const b = taskMap.get(id); return !b || (b.status !== 'done' && b.status !== 'cancelled'); });
    if (open.length && !force) fail('任务 ' + task.id + ' 被阻塞，前置任务未完成: ' + open.join(', ') + '。完成前置任务后再试，或传 force:true 说明理由后强行开始。');
    if (task.status === 'in_progress' && task.owner === me.id) return { team, task: publicTask(taskMap, task.id), warnings: overlapWarnings(taskMap, task, me.id) };
    append({ type: 'task.updated', taskId: task.id, status: 'in_progress', owner: me.id, note, by: me.id });
    if (me.status !== 'working') append({ type: 'member.updated', memberId: me.id, status: 'working', note: '进行中: ' + task.id + ' ' + task.title });
    const updated = Object.assign({}, task, { owner: me.id, status: 'in_progress' });
    return { team, task: publicTask(taskMap, task.id), warnings: overlapWarnings(taskMap, updated, me.id), forced: open.length ? open : undefined };
  });
}
function overlapWarnings(taskMap, task, memberId) {
  const out = [];
  for (const t of taskMap.values()) {
    if (t.id === task.id) continue;
    if (t.status === 'done' || t.status === 'cancelled') continue;
    if (t.owner && t.owner === memberId) continue;
    const hit = [];
    for (const a of task.writeScopes) for (const b of t.writeScopes) if (scopeOverlap(a, b)) hit.push(a + ' ~ ' + b);
    if (hit.length) out.push({ taskId: t.id, title: t.title, owner: t.owner, scopes: [...new Set(hit)] });
  }
  return out;
}
function publicTask(taskMap, id) {
  const t = taskMap.get(id);
  if (!t) return { id };
  return { id: t.id, title: t.title, description: t.description, owner: t.owner, status: t.status, writeScopes: t.writeScopes, blockedBy: t.blockedBy, blockedByOpen: t.blockedBy.filter((x) => { const b = taskMap.get(x); return !b || (b.status !== 'done' && b.status !== 'cancelled'); }), priority: t.priority, notes: t.notes };
}

async function toolTaskUpdate(args) {
  const team = reqStr(args.team, 'team');
  const taskRef = reqStr(args.taskId, 'taskId');
  const memberRef = optStr(args.member).trim();
  const note = optStr(args.note).trim();
  const force = args.force === true;
  const patch = {};
  if (args.status !== undefined) {
    if (!TASK_STATUS.includes(args.status)) fail('参数 status 只能是 ' + TASK_STATUS.join('、'));
    patch.status = args.status;
  }
  if (args.owner !== undefined) patch.owner = args.owner === null || args.owner === '' ? null : args.owner;
  if (args.writeScopes !== undefined) patch.writeScopes = strList(args.writeScopes, 'writeScopes');
  if (args.blockedBy !== undefined) patch.blockedBy = strList(args.blockedBy, 'blockedBy');
  if (args.title !== undefined) patch.title = reqStr(args.title, 'title');
  if (args.priority !== undefined) {
    if (!['low', 'normal', 'high'].includes(args.priority)) fail('参数 priority 只能是 low、normal、high');
    patch.priority = args.priority;
  }
  if (Object.keys(patch).length === 0 && !note) fail('至少提供 status、owner、writeScopes、blockedBy、title、priority 或 note 中的一项');
  return mutate(team, { requireOpen: true }, ({ append, memberMap, taskMap }) => {
    const task = resolveTask(taskMap, taskRef);
    const by = memberRef ? resolveMember(memberMap, memberRef).id : null;
    let ownerId;
    if (patch.owner !== undefined) ownerId = patch.owner === null ? null : resolveMember(memberMap, patch.owner).id;
    if (patch.blockedBy !== undefined) patch.blockedBy = patch.blockedBy.map((id) => resolveTask(taskMap, id).id);
    if (patch.status === 'done' && !note) fail('完成任务时必须用 note 写明交付内容与验证证据（改了什么、跑了什么测试、结果如何、剩余风险）。');
    if (patch.status === 'in_progress' && !task.owner && ownerId === undefined) fail('把任务置为 in_progress 前需要指定 owner');
    const nextStatus = patch.status !== undefined ? patch.status : task.status;
    const nextBlockedBy = patch.blockedBy !== undefined ? patch.blockedBy : task.blockedBy;
    const mustCheckBlockers = patch.status === 'in_progress' || (patch.blockedBy !== undefined && nextStatus === 'in_progress');
    const openBlockers = mustCheckBlockers
      ? nextBlockedBy.filter((id) => { const b = taskMap.get(id); return !b || (b.status !== 'done' && b.status !== 'cancelled'); })
      : [];
    if (openBlockers.length && !force) fail('任务 ' + task.id + ' 被阻塞，前置任务未完成: ' + openBlockers.join(', ') + '。完成前置任务后再试，或用 swarm_task_claim / swarm_task_update 传 force:true 说明理由后强行开始。');
    const nextOwner = ownerId !== undefined ? ownerId : task.owner;
    const evPatch = Object.assign({}, patch);
    evPatch.owner = nextOwner === undefined ? null : nextOwner;
    if (note) evPatch.note = note;
    if (by) evPatch.by = by;
    if (openBlockers.length) evPatch.forced = true;
    evPatch.taskId = task.id;
    append(Object.assign({ type: 'task.updated' }, evPatch));
    // keep member status in sync
    if (nextOwner && memberMap.has(nextOwner)) {
      const m = memberMap.get(nextOwner);
      let desired = null;
      if (nextStatus === 'blocked') desired = 'blocked';
      else if (nextStatus === 'in_progress') desired = 'working';
      else if (nextStatus === 'done' || nextStatus === 'cancelled') {
        const stillBusy = Array.from(taskMap.values()).some((t) => t.id !== task.id && t.owner === nextOwner && (t.status === 'in_progress' || t.status === 'blocked'));
        desired = stillBusy ? 'working' : 'idle';
      }
      if (desired && m.status !== desired) append({ type: 'member.updated', memberId: m.id, status: desired, note: desired === 'idle' ? '空闲' : undefined });
    }
    return { team, task: publicTask(taskMap, task.id), warnings: overlapWarnings(taskMap, Object.assign({}, task, patch, ownerId !== undefined ? { owner: ownerId } : {}), nextOwner), forceBypassed: openBlockers.length ? openBlockers : undefined };
  });
}
// Wrappers so returned tasks reflect the appended events (derive() ran on the pre-update snapshot).
async function toolTaskClaim(args) {
  const r = await _toolTaskClaim(args);
  const fresh = derive(readEvents(r.team), r.team);
  return Object.assign({}, r, { task: publicTask(fresh.taskMap, r.task.id) });
}

const _taskUpdateRaw = toolTaskUpdate;
async function taskUpdateWrapped(args) {
  const r = await _taskUpdateRaw(args);
  const { state, taskMap } = derive(readEvents(r.team), r.team);
  return Object.assign({}, r, { task: publicTask(taskMap, r.task.id) });
}

async function toolTaskList(args) {
  const team = reqStr(args.team, 'team');
  const status = optStr(args.status).trim();
  const ownerRef = optStr(args.owner).trim();
  const events = readEvents(team);
  const { state, taskMap } = derive(events, team);
  let tasks = state.tasks;
  if (status) {
    if (!TASK_STATUS.includes(status)) fail('参数 status 只能是 ' + TASK_STATUS.join('、'));
    tasks = tasks.filter((t) => t.status === status);
  }
  if (ownerRef) { const me = resolveMember(taskMap.size ? new Map(state.members.map((m) => [m.id, m])) : new Map(), ownerRef); tasks = tasks.filter((t) => t.owner === me.id); }
  return { team, counts: state.taskCounts, tasks: tasks.map((t) => publicTask(new Map(state.tasks.map((x) => [x.id, x])), t.id)) };
}

async function toolWait(args) {
  const team = reqStr(args.team, 'team');
  const memberRef = reqStr(args.member, 'member');
  const timeoutSec = intIn(args.timeoutSec, 'timeoutSec', 1, 55, 25);
  const initial = readEvents(team);
  const d0 = derive(initial, team);
  const me = resolveMember(d0.memberMap, memberRef);
  let since = args.since === undefined || args.since === null ? initial.length : intIn(args.since, 'since', 0, 100000000, 0);
  const start = Date.now();
  for (;;) {
    const events = readEvents(team);
    const items = [];
    for (const ev of events) if (ev.seq > since && relevantTo(ev, me.id)) items.push(slimEvent(ev));
    if (items.length) return { team, member: me.id, events: items, nextSeq: events.length, timedOut: false };
    if (Date.now() - start >= timeoutSec * 1000) return { team, member: me.id, events: [], nextSeq: Math.max(since, events.length), timedOut: true };
    await sleep(300);
  }
}

async function toolClose(args) {
  const team = reqStr(args.team, 'team');
  const summary = optStr(args.summary).trim();
  return mutate(team, { requireOpen: true }, ({ append, state }) => {
    append({ type: 'team.closed', summary });
    return { team, status: 'closed', summary, taskCounts: state.taskCounts };
  });
}

// ---------- dashboard ----------
let activeBoard = null;

function dashboardHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Swarm 看板</title>
<style>
  :root { --bg:#0e1014; --panel:#161a22; --panel2:#1d222c; --line:#2a3140; --text:#e8ecf3; --muted:#8b96a8; --amber:#f5b942; --mint:#4fd1a5; --blue:#6aa9ff; --red:#ff6b6b; --violet:#b28dff; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:14px/1.5 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif; }
  header { position:sticky; top:0; z-index:5; background:linear-gradient(180deg,#12151c 70%,rgba(18,21,28,.92)); border-bottom:1px solid var(--line); padding:12px 18px; display:flex; flex-wrap:wrap; gap:12px 20px; align-items:center; }
  .brand { display:flex; align-items:center; gap:8px; font-weight:700; letter-spacing:.5px; color:var(--amber); font-size:16px; }
  .goal { flex:1 1 320px; min-width:220px; }
  .goal .name { font-weight:600; font-size:15px; }
  .goal .text { color:var(--muted); font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:70vw; }
  .pill { padding:2px 9px; border-radius:999px; font-size:12px; border:1px solid var(--line); background:var(--panel2); }
  .pill.open { color:var(--mint); border-color:rgba(79,209,165,.4); }
  .pill.closed { color:var(--amber); border-color:rgba(245,185,66,.4); }
  .replay { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--muted); }
  .replay input[type=range] { width:180px; accent-color:var(--amber); }
  .btn { background:var(--panel2); color:var(--text); border:1px solid var(--line); border-radius:7px; padding:4px 10px; font-size:12px; cursor:pointer; }
  .btn:hover { border-color:var(--amber); }
  .btn.hidden { display:none; }
  main { display:grid; grid-template-columns:270px minmax(0,1fr) minmax(320px,1.05fr); gap:14px; padding:14px 18px 40px; align-items:start; }
  @media (max-width:1100px) { main { grid-template-columns:1fr; } }
  .col { display:flex; flex-direction:column; gap:14px; min-width:0; }
  .panel { background:var(--panel); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
  .panel h2 { margin:0; padding:10px 14px; font-size:13px; letter-spacing:.4px; color:var(--muted); font-weight:600; border-bottom:1px solid var(--line); display:flex; justify-content:space-between; align-items:center; background:var(--panel2); }
  .panel h2 .count { color:var(--text); font-weight:500; }
  .pad { padding:10px 12px; }
  .member { border:1px solid var(--line); background:var(--panel2); border-radius:10px; padding:9px 11px; margin-bottom:8px; }
  .member:last-child { margin-bottom:0; }
  .member .top { display:flex; align-items:center; gap:7px; }
  .dot { width:8px; height:8px; border-radius:50%; background:var(--muted); flex:none; }
  .dot.working { background:var(--mint); box-shadow:0 0 0 3px rgba(79,209,165,.18); }
  .dot.idle { background:var(--blue); }
  .dot.blocked { background:var(--red); box-shadow:0 0 0 3px rgba(255,107,107,.18); }
  .dot.done { background:var(--amber); }
  .member .mname { font-weight:600; }
  .member .role { color:var(--muted); font-size:12px; }
  .member .meta { margin-top:5px; display:flex; flex-wrap:wrap; gap:5px; }
  .chip { display:inline-block; padding:1px 7px; border-radius:6px; font-size:11.5px; background:#232a36; color:#bfc9da; border:1px solid #2e3748; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chip.amber { color:var(--amber); border-color:rgba(245,185,66,.35); background:rgba(245,185,66,.08); }
  .chip.mint { color:var(--mint); border-color:rgba(79,209,165,.35); background:rgba(79,209,165,.08); }
  .chip.blue { color:var(--blue); border-color:rgba(106,169,255,.35); background:rgba(106,169,255,.08); }
  .chip.red { color:var(--red); border-color:rgba(255,107,107,.35); background:rgba(255,107,107,.08); }
  .chip.violet { color:var(--violet); border-color:rgba(178,141,255,.35); background:rgba(178,141,255,.08); }
  .tabs { display:inline-flex; gap:4px; }
  .tab { background:#232a36; color:#bfc9da; border:1px solid #2e3748; border-radius:6px; padding:1px 8px; font-size:11.5px; cursor:pointer; }
  .tab.active { color:var(--amber); border-color:rgba(245,185,66,.55); background:rgba(245,185,66,.1); }
  .feed { max-height:min(64vh,720px); overflow:auto; padding:10px 12px; display:flex; flex-direction:column; gap:8px; }
  .msg { border:1px solid var(--line); background:var(--panel2); border-radius:10px; padding:8px 11px; }
  .msg.dm { border-style:dashed; }
  .msg .mhead { display:flex; flex-wrap:wrap; gap:6px; align-items:center; font-size:12px; color:var(--muted); margin-bottom:4px; }
  .msg .from { color:var(--text); font-weight:600; }
  .msg .arrow { color:var(--muted); }
  .msg .to { color:var(--amber); }
  .msg .kind { padding:0 6px; border-radius:5px; font-size:11px; background:#2a3140; color:#c7d0e0; }
  .msg .kind.question, .msg .kind.blocker { background:rgba(255,107,107,.16); color:var(--red); }
  .msg .kind.finding { background:rgba(106,169,255,.16); color:var(--blue); }
  .msg .kind.decision { background:rgba(245,185,66,.16); color:var(--amber); }
  .msg .kind.result, .msg .kind.answer { background:rgba(79,209,165,.16); color:var(--mint); }
  .msg .body { white-space:pre-wrap; word-break:break-word; font-size:13.5px; }
  .msg .seq { margin-left:auto; font-size:11px; color:#5f6b80; }
  .board-cols { display:grid; grid-template-columns:1fr 1fr; gap:10px; padding:10px 12px; }
  .bcol h3 { margin:0 0 6px; font-size:12px; color:var(--muted); font-weight:600; display:flex; justify-content:space-between; }
  .bcol h3 .n { color:var(--text); }
  .task { border:1px solid var(--line); background:var(--panel2); border-radius:9px; padding:8px 9px; margin-bottom:7px; }
  .task .tid { font-size:11px; color:var(--amber); font-weight:700; margin-right:4px; }
  .task .ttitle { font-weight:600; font-size:13px; }
  .task .tmeta { margin-top:5px; display:flex; flex-wrap:wrap; gap:4px; }
  .task .note { margin-top:6px; font-size:12px; color:var(--muted); border-left:2px solid var(--line); padding-left:7px; white-space:pre-wrap; word-break:break-word; }
  .warn { margin:0 12px 10px; padding:8px 10px; border-radius:9px; background:rgba(255,107,107,.09); border:1px solid rgba(255,107,107,.35); color:#ffc2c2; font-size:12.5px; }
  .empty { color:var(--muted); font-size:12.5px; padding:14px; text-align:center; }
  .err { padding:40px; text-align:center; color:var(--red); }
  .summary { padding:10px 12px; color:#d7deea; font-size:13px; white-space:pre-wrap; }
  footer { text-align:center; color:#566176; font-size:12px; padding:0 0 18px; }
</style>
</head>
<body>
<header>
  <div class="brand">SWARM BOARD</div>
  <div class="goal"><div class="name" id="teamName">加载中…</div><div class="text" id="teamGoal"></div></div>
  <span class="pill" id="teamStatus">…</span>
  <span class="chip amber" id="seqLabel">seq 0</span>
  <div class="replay">
    <span>回放</span>
    <input type="range" id="replayRange" min="1" max="1" value="1" />
    <button class="btn hidden" id="liveBtn">回到实时</button>
  </div>
</header>
<main>
  <div class="col">
    <section class="panel"><h2>成员名册 <span class="count" id="memberCount">0</span></h2><div class="pad" id="roster"></div></section>
    <section class="panel"><h2>团队总结</h2><div class="summary" id="summary">进行中</div></section>
  </div>
  <div class="col">
    <section class="panel"><h2><span>消息流</span><span class="tabs" id="msgTabs"><button type="button" class="tab active" data-scope="all">全部</button><button type="button" class="tab" data-scope="board">消息板</button><button type="button" class="tab" data-scope="dm">私信</button></span><span class="count" id="msgCount">0</span></h2><div class="feed" id="feed"></div></section>
  </div>
  <div class="col">
    <section class="panel"><h2>任务板 <span class="count" id="taskCount">0</span></h2><div id="overlaps"></div><div class="board-cols" id="tasks"></div></section>
  </div>
</main>
<footer>Swarm Board · 本机只读看板 · 每 2 秒自动刷新</footer>
<script>
(function () {
  var TEAM = new URLSearchParams(location.search).get('team') || '';
  var maxSeq = 1, replayUntil = null, timer = null, dragging = false, msgScope = 'all';
  var el = function (id) { return document.getElementById(id); };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); }
  function fmtTime(ts) { if (!ts) return ''; var d = new Date(ts); return d.toLocaleTimeString('zh-CN', {hour12:false}); }
  function short(id) { return id ? String(id).replace('mvs_', '').slice(0, 10) : '—'; }
  var statusLabel = { todo:'待办', in_progress:'进行中', blocked:'阻塞', done:'完成', cancelled:'取消' };
  var memberLabel = { idle:'空闲', working:'工作中', blocked:'阻塞', done:'完成' };
  var kindLabel = { chat:'交流', finding:'发现', question:'提问', answer:'回答', handoff:'交接', blocker:'阻塞', decision:'决策', result:'结果', system:'系统' };

  function render(data) {
    var s = data.state;
    maxSeq = Math.max(1, data.totalSeq || 1);
    el('teamName').textContent = (s.name || s.team) + ' · ' + s.team;
    el('teamGoal').textContent = s.goal || '';
    el('teamGoal').title = s.goal || '';
    var st = el('teamStatus'); st.textContent = s.status === 'closed' ? '已收工' : '进行中'; st.className = 'pill ' + (s.status === 'closed' ? 'closed' : 'open');
    el('seqLabel').textContent = 'seq ' + (data.until || maxSeq) + ' / ' + maxSeq;
    var range = el('replayRange'); range.max = maxSeq;
    if (replayUntil === null) range.value = maxSeq; else range.value = replayUntil;
    el('liveBtn').classList.toggle('hidden', replayUntil === null);

    el('memberCount').textContent = s.members.length;
    el('roster').innerHTML = s.members.length ? s.members.map(function (m) {
      var active = (s.tasks || []).filter(function (t) { return t.owner === m.id && (t.status === 'in_progress' || t.status === 'blocked'); });
      return '<div class="member"><div class="top"><span class="dot ' + esc(m.status) + '"></span><span class="mname">' + esc(m.name) + '</span><span class="role">' + esc(m.role) + '</span></div>'
        + '<div class="meta"><span class="chip ' + (m.kind === 'subagent' ? 'violet' : 'blue') + '">' + esc(m.kind === 'subagent' ? '子代理' : '独立会话') + '</span><span class="chip">' + esc(memberLabel[m.status] || m.status) + '</span>'
        + (m.sessionId ? '<span class="chip" title="' + esc(m.sessionId) + '">会话 ' + esc(short(m.sessionId)) + '</span>' : '')
        + active.map(function (t) { return '<span class="chip amber">' + esc(t.id) + '</span>'; }).join('')
        + '</div>' + (m.note ? '<div class="tmeta"><span class="chip">' + esc(m.note) + '</span></div>' : '') + '</div>';
    }).join('') : '<div class="empty">还没有成员注册</div>';

    el('summary').textContent = s.status === 'closed' ? (s.summary || '团队已收工') : '任务进行中，等待团队成员协作完成…';

    var allMsgs = s.messages || [];
    var shownMsgs = allMsgs.filter(function (m) {
      var direct = m.to !== 'board' && m.to !== 'all';
      if (msgScope === 'dm') return direct;
      if (msgScope === 'board') return !direct;
      return true;
    });
    el('msgCount').textContent = shownMsgs.length + (shownMsgs.length !== allMsgs.length ? ' / ' + allMsgs.length : '');
    el('feed').innerHTML = shownMsgs.length ? shownMsgs.map(function (m) {
      var direct = m.to !== 'board' && m.to !== 'all';
      return '<div class="msg' + (direct ? ' dm' : '') + '"><div class="mhead"><span class="from">' + esc(m.from || '未知') + '</span><span class="arrow">' + (direct ? '→' : '↦') + '</span><span class="to">' + esc(m.to === 'board' ? '消息板' : (m.to === 'all' ? '全体' : (m.to || '未知'))) + '</span><span class="kind ' + esc(m.kind || 'chat') + '">' + esc(kindLabel[m.kind] || m.kind || '交流') + '</span><span class="seq">#' + esc(m.seq) + ' · ' + esc(fmtTime(m.ts)) + '</span></div><div class="body">' + esc(m.body) + '</div></div>';
    }).join('') : '<div class="empty">' + (msgScope === 'dm' ? '还没有私信，发给具体成员的汇报与评审会出现在这里' : msgScope === 'board' ? '消息板还是空的，队友发言后会出现在这里' : '还没有任何消息') + '</div>';

    el('taskCount').textContent = (s.tasks || []).length;
    el('overlaps').innerHTML = (s.overlaps && s.overlaps.length) ? s.overlaps.map(function (o) {
      return '<div class="warn">写入范围重叠：' + esc(o.a) + (o.ownerA ? '(' + esc(o.ownerA) + ')' : '') + ' 与 ' + esc(o.b) + (o.ownerB ? '(' + esc(o.ownerB) + ')' : '') + ' · ' + esc(o.scopes.join('；')) + '</div>';
    }).join('') : '';
    var groups = [['todo', '待办'], ['in_progress', '进行中'], ['blocked', '阻塞'], ['done', '完成'], ['cancelled', '已取消']];
    el('tasks').innerHTML = groups.map(function (g) {
      var list = (s.tasks || []).filter(function (t) { return t.status === g[0]; });
      if (g[0] === 'cancelled' && !list.length) return '';
      return '<div class="bcol"><h3>' + g[1] + ' <span class="n">' + list.length + '</span></h3>' + (list.length ? list.map(function (t) {
        var lastNote = t.notes && t.notes.length ? t.notes[t.notes.length - 1] : null;
        return '<div class="task"><div><span class="tid">' + esc(t.id) + '</span><span class="ttitle">' + esc(t.title) + '</span></div><div class="tmeta">'
          + (t.owner ? '<span class="chip blue">' + esc(t.owner) + '</span>' : '<span class="chip">未指派</span>')
          + (t.priority === 'high' ? '<span class="chip red">高优先</span>' : '')
          + (t.writeScopes || []).map(function (sc) { return '<span class="chip">' + esc(sc) + '</span>'; }).join('')
          + (t.blockedByOpen || []).map(function (id) { return '<span class="chip red">等待 ' + esc(id) + '</span>'; }).join('')
          + '</div>' + (lastNote ? '<div class="note">' + esc(lastNote.by ? lastNote.by + ': ' : '') + esc(lastNote.note) + '</div>' : '') + '</div>';
      }).join('') : '<div class="empty">空</div>') + '</div>';
    }).join('');
  }

  function load() {
    if (dragging) return;
    var url = '/api/state?team=' + encodeURIComponent(TEAM) + (replayUntil !== null ? '&until=' + replayUntil : '');
    fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
      if (replayUntil !== null && replayUntil > maxSeq) replayUntil = null;
      render(d);
    }).catch(function () { /* keep last frame */ });
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(function () { load(); schedule(); }, replayUntil === null ? 2000 : 5000); }

  var range = el('replayRange');
  range.addEventListener('pointerdown', function () { dragging = true; });
  range.addEventListener('input', function () { replayUntil = Number(range.value); el('liveBtn').classList.remove('hidden'); load(); });
  range.addEventListener('change', function () { dragging = false; replayUntil = Number(range.value); if (replayUntil >= maxSeq) replayUntil = null; load(); schedule(); });
  el('liveBtn').addEventListener('click', function () { replayUntil = null; load(); schedule(); });
  Array.prototype.forEach.call(document.querySelectorAll('#msgTabs .tab'), function (btn) {
    btn.addEventListener('click', function () {
      msgScope = btn.getAttribute('data-scope') || 'all';
      Array.prototype.forEach.call(document.querySelectorAll('#msgTabs .tab'), function (b) { b.classList.toggle('active', b === btn); });
      load();
    });
  });

  if (!TEAM) { document.body.innerHTML = '<div class="err">缺少 team 参数，请通过 swarm_open_board 返回的链接打开看板。</div>'; return; }
  load(); schedule();
})();
</script>
</body>
</html>`;
}

function readBoardState() {
  try { return JSON.parse(fs.readFileSync(BOARD_STATE_FILE, 'utf8')); }
  catch { return null; }
}
function writeBoardState(obj) {
  try { fs.mkdirSync(STATE_ROOT, { recursive: true }); fs.writeFileSync(BOARD_STATE_FILE, JSON.stringify(obj, null, 2) + '\n', 'utf8'); }
  catch { /* best effort */ }
}
function probeBoard(port) {
  return new Promise((resolve) => {
    if (!Number.isInteger(port) || port <= 0) { resolve(null); return; }
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 800 }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { raw += d; });
      res.on('end', () => { try { const j = JSON.parse(raw); resolve(j && j.app === 'swarm-board' ? j : null); } catch { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}
function startBoardServer(preferredPort) {
  return new Promise((resolve, reject) => {
    const html = dashboardHtml();
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/' || u.pathname === '/index.html') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html);
          return;
        }
        if (u.pathname === '/api/state') {
          const team = u.searchParams.get('team') || '';
          if (!teamExists(team)) {
            res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'team not found' }));
            return;
          }
          const events = readEvents(team);
          const untilRaw = u.searchParams.get('until');
          let until = null;
          if (untilRaw !== null && untilRaw !== '') {
            const n = Number(untilRaw);
            if (Number.isInteger(n) && n >= 1) until = Math.min(n, events.length);
          }
          const { state } = derive(events, team, until === null ? undefined : until);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ team, until: until === null ? events.length : until, totalSeq: events.length, state }));
          return;
        }
        if (u.pathname === '/api/health') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, app: 'swarm-board', version: VERSION, pid: process.pid }));
          return;
        }
        if (u.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('not found');
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: String(e && e.message || e) }));
      }
    });
    const listen = (port) => new Promise((res, rej) => {
      const onError = (e) => { server.removeListener('listening', onListening); rej(e); };
      const onListening = () => { server.removeListener('error', onError); res(server.address().port); };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    });
    (async () => {
      let port;
      if (preferredPort) {
        try { port = await listen(preferredPort); }
        catch (e) {
          if (e && e.code === 'EADDRINUSE') port = await listen(0);
          else throw e;
        }
      } else {
        port = await listen(0);
      }
      resolve({ server, port });
    })().catch(reject);
  });
}

async function toolOpenBoard(args) {
  const team = reqStr(args.team, 'team');
  if (!teamExists(team)) fail('团队不存在: ' + team);
  const saved = readBoardState();
  const savedPort = saved && Number.isInteger(saved.port) && saved.port > 0 ? saved.port : null;
  let reused = false;
  if (!activeBoard || !activeBoard.owned) {
    const wanted = activeBoard && activeBoard.port ? activeBoard.port : savedPort;
    const alive = wanted ? await probeBoard(wanted) : null;
    if (alive) {
      activeBoard = { server: null, port: wanted, owned: false };
      reused = true;
    } else {
      activeBoard = null;
      const started = await startBoardServer(wanted);
      activeBoard = { server: started.server, port: started.port, owned: true, preferredPort: wanted || null };
      reused = Boolean(wanted && started.port === wanted);
    }
  }
  const port = activeBoard.port;
  const base = 'http://127.0.0.1:' + port;
  const url = base + '/?team=' + encodeURIComponent(team);
  writeBoardState({ port, url, team, pid: activeBoard.owned ? process.pid : (saved && saved.pid) || null, updatedAt: nowIso() });
  return {
    team, url, port, localOnly: true, reused,
    note: '看板只监听本机 127.0.0.1。端口会记录到状态目录并在下次打开时优先沿用，MCP 进程重启后重新调用 swarm_open_board 通常仍返回同一端口；旧进程已退出且端口被别的程序占用时才会换新端口。',
  };
}
function toolCloseBoard() {
  if (!activeBoard) return { stopped: false, note: '当前进程没有运行中的看板' };
  const b = activeBoard;
  activeBoard = null;
  if (!b.owned || !b.server) return { stopped: false, note: '当前链接由另一个仍存活的 MCP 进程提供看板服务，本进程未关闭它。' };
  return new Promise((resolve) => {
    b.server.close(() => resolve({ stopped: true }));
    b.server.closeAllConnections && b.server.closeAllConnections();
    setTimeout(() => resolve({ stopped: true }), 800);
  });
}

// ---------- MCP plumbing ----------
const TOOLS = [
  { name: 'swarm_init', description: '创建一个 swarm 团队（共享消息板 + 任务板）。返回 team 标识，后续所有工具都需要它。', inputSchema: { type: 'object', properties: { goal: { type: 'string', description: '团队要完成的总体目标与验收标准' }, name: { type: 'string', description: '可选，团队短名（英文更利于生成标识）' }, workspace: { type: 'string', description: '可选，工作区路径或项目名' }, createdBy: { type: 'string', description: '可选，发起者' } }, required: ['goal'] } },
  { name: 'swarm_join', description: '注册一名团队成员（协调者 lead、worker、verifier 等）。同名重复调用会更新角色/会话绑定并返回同一个 memberId。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, name: { type: 'string', description: '成员名，英文短名更容易被队友引用，如 lead、architect、worker-1、verifier' }, role: { type: 'string', description: '角色定位，如 coordinator、architect、worker、verifier' }, kind: { type: 'string', enum: ['session', 'subagent'], description: 'session=独立会话队友（默认）；subagent=集群子代理' }, sessionId: { type: 'string', description: '可选，独立会话的 session id' }, note: { type: 'string', description: '可选备注' } }, required: ['team', 'name'] } },
  { name: 'swarm_bind', description: '把成员与它的独立会话 session id 绑定，方便队友之间直接用 session_send 私聊。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, member: { type: 'string' }, sessionId: { type: 'string' } }, required: ['team', 'member', 'sessionId'] } },
  { name: 'swarm_status', description: '查看团队全貌：目标、成员名册（含角色、状态、sessionId、在办任务与最近动作 lastAction）、任务列表、未认领任务、写入范围重叠与最近消息。队友启动时先调用它，运行中可用 lastAction 判断成员进度。', inputSchema: { type: 'object', properties: { team: { type: 'string' } }, required: ['team'] } },
  { name: 'swarm_teams', description: '列出本机已有的 swarm 团队（team 标识、目标、状态、成员与任务统计）。', inputSchema: { type: 'object', properties: {} } },
  { name: 'swarm_post', description: '在共享消息板上发言。to="board" 写入所有人可见的追加式消息板；to="all" 广播并通知全员收件箱；to="<成员名>" 私信某位队友（会进入对方收件箱）。kind 标记消息类型，方便看板着色与检索。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, from: { type: 'string', description: '发送者成员名或 id' }, to: { type: 'string', description: 'board（默认）| all | 成员名或 id' }, kind: { type: 'string', enum: MSG_KINDS, description: 'chat=交流 finding=发现 question=提问 answer=回答 handoff=交接 blocker=阻塞 decision=决策 result=结果 system=系统' }, body: { type: 'string', description: '消息正文，尽量带 taskId、结论、证据或需要对方做什么' }, replyTo: { type: 'string', description: '可选，回复的消息 id（如 M12）' } }, required: ['team', 'from', 'body'] } },
  { name: 'swarm_inbox', description: '读取发给自己的消息与任务相关事件（私信、广播、自己的任务变更、成员状态、收工通知）。返回 nextSeq，下次调用时把它作为 since，只取新事件。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, member: { type: 'string' }, since: { type: 'integer', description: '上次收到的 nextSeq，默认 0 读取全部' } }, required: ['team', 'member'] } },
  { name: 'swarm_board', description: '读取消息流（默认只含发给 board 或 all 的消息；scope="all" 同时包含私信，scope="dm" 只看私信）。省略 since 返回最近 limit 条；传入 since 返回之后最多 limit 条。limit 上限 200，超出按 200 处理；返回 nextSince 与 hasMore 用于翻页。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, since: { type: 'integer', description: '可选，只返回 seq 大于该值的消息' }, limit: { type: 'integer', description: '1-200，默认 50，超过 200 按 200 处理' }, scope: { type: 'string', enum: ['board', 'all', 'dm'], description: 'board=消息板（默认）；all=消息板加私信；dm=只看私信' } }, required: ['team'] } },
  { name: 'swarm_task_create', description: '在共享任务板上创建一个任务，可指定负责人、写入范围（writeScopes）与前置依赖（blockedBy）。owner 与 createdBy 必须是已用 swarm_join 注册的成员。会检测与其他未完成任务重叠的写入范围并在 warnings 中警告。创建失败不会占用任务编号。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, title: { type: 'string' }, description: { type: 'string', description: '任务说明与完成标准' }, owner: { type: 'string', description: '可选，指定负责人成员名' }, writeScopes: { type: 'array', items: { type: 'string' }, description: '写入范围，如 ["src/api/", "tests/api.spec.ts"] 或 ["docs/**"]' }, blockedBy: { type: 'array', items: { type: 'string' }, description: '前置任务 id，如 ["T-1"]' }, priority: { type: 'string', enum: ['low', 'normal', 'high'] }, createdBy: { type: 'string', description: '可选，创建者成员名' } }, required: ['team', 'title'] } },
  { name: 'swarm_task_claim', description: '队友认领一个任务：校验前置依赖（未完成会被拒绝，除非 force:true），把 owner 设为自己并置为 in_progress，同时把成员状态更新为 working，并返回写入范围重叠警告。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, taskId: { type: 'string' }, member: { type: 'string' }, force: { type: 'boolean', description: '前置未完成时是否强行开始' }, note: { type: 'string', description: '可选，认领说明或计划' } }, required: ['team', 'taskId', 'member'] } },
  { name: 'swarm_task_update', description: '更新任务：status（todo/in_progress/blocked/done/cancelled）、owner（交接）、writeScopes、blockedBy、title、priority、note。把 status 设为 in_progress 时同样校验前置依赖，未完成会被拒绝（传 force:true 可强行开始，并在 forceBypassed 返回被跳过的依赖）。把 status 设为 done 时必须提供 note 写明交付内容与验证证据；done/blocked 会自动同步负责人状态。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, taskId: { type: 'string' }, member: { type: 'string', description: '可选，操作者成员名（记入备注）' }, status: { type: 'string', enum: TASK_STATUS }, owner: { type: 'string', description: '可选，改派负责人；传 null 或空字符串取消指派' }, writeScopes: { type: 'array', items: { type: 'string' } }, blockedBy: { type: 'array', items: { type: 'string' } }, title: { type: 'string' }, priority: { type: 'string', enum: ['low', 'normal', 'high'] }, note: { type: 'string', description: '进度/阻塞原因/完成交付证据' }, force: { type: 'boolean', description: '前置任务未完成时是否强行把任务置为 in_progress' } }, required: ['team', 'taskId'] } },
  { name: 'swarm_task_list', description: '列出共享任务板的全部或筛选后的任务（可按 status、owner 过滤），含依赖是否解除、写入范围、备注记录。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, status: { type: 'string', enum: TASK_STATUS }, owner: { type: 'string' } }, required: ['team'] } },
  { name: 'swarm_wait', description: '长轮询等待新事件（私信/广播、自己的任务变更、成员状态变更、团队收工），最多等待 timeoutSec 秒。返回 nextSeq 作为下次 since。超时返回 timedOut:true 且 events 为空，不是错误。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, member: { type: 'string' }, since: { type: 'integer', description: '上次收到的 nextSeq；省略表示只看等待期间的新事件' }, timeoutSec: { type: 'integer', description: '1-55，默认 25' } }, required: ['team', 'member'] } },
  { name: 'swarm_open_board', description: '为团队打开本机只读实时看板（成员名册、消息流含私信页签、任务板、写入重叠告警、时间线回放），返回 http://127.0.0.1:<端口> 链接。端口会记录在状态目录并在下次打开时优先沿用；MCP 进程重启后重新调用通常返回同一端口，旧进程仍存活时直接复用它的看板服务。', inputSchema: { type: 'object', properties: { team: { type: 'string' } }, required: ['team'] } },
  { name: 'swarm_close_board', description: '关闭本进程打开的看板 HTTP 服务。', inputSchema: { type: 'object', properties: {} } },
  { name: 'swarm_close', description: '宣布团队收工并写入总结。收工后任务板与消息板进入只读状态。', inputSchema: { type: 'object', properties: { team: { type: 'string' }, summary: { type: 'string', description: '结果摘要、验证证据、未解决事项' } }, required: ['team', 'summary'] } },
];

const HANDLERS = {
  swarm_init: toolInit,
  swarm_join: toolJoin,
  swarm_bind: toolBind,
  swarm_status: toolStatus,
  swarm_teams: toolTeams,
  swarm_post: toolPost,
  swarm_inbox: toolInbox,
  swarm_board: toolBoard,
  swarm_task_create: toolTaskCreate,
  swarm_task_claim: toolTaskClaim,
  swarm_task_update: taskUpdateWrapped,
  swarm_task_list: toolTaskList,
  swarm_wait: toolWait,
  swarm_open_board: toolOpenBoard,
  swarm_close_board: toolCloseBoard,
  swarm_close: toolClose,
};

function ok(data) { return { content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] }; }
function failResult(message) { return { content: [{ type: 'text', text: '错误：' + message }], isError: true }; }

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return;
  const isNotification = msg.id === undefined || msg.id === null;
  if (isNotification) return;
  const id = msg.id;
  try {
    if (msg.method === 'initialize') {
      const requested = msg.params && typeof msg.params.protocolVersion === 'string' ? msg.params.protocolVersion : '2025-03-26';
      send({ jsonrpc: '2.0', id, result: {
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: VERSION },
        instructions: 'Swarm Board：多智能体集群的共享消息板与任务板。典型流程：swarm_init -> swarm_join -> swarm_task_create -> swarm_open_board -> 派发队友 -> swarm_post / swarm_inbox / swarm_task_claim / swarm_task_update / swarm_wait -> swarm_close。',
      } });
      return;
    }
    if (msg.method === 'ping') { send({ jsonrpc: '2.0', id, result: {} }); return; }
    if (msg.method === 'tools/list') { send({ jsonrpc: '2.0', id, result: { tools: TOOLS } }); return; }
    if (msg.method === 'resources/list') { send({ jsonrpc: '2.0', id, result: { resources: [] } }); return; }
    if (msg.method === 'prompts/list') { send({ jsonrpc: '2.0', id, result: { prompts: [] } }); return; }
    if (msg.method === 'tools/call') {
      const name = msg.params && msg.params.name;
      const handler = HANDLERS[name];
      if (!handler) { send({ jsonrpc: '2.0', id, result: failResult('未知工具: ' + name) }); return; }
      try {
        const args = msg.params && msg.params.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
        const result = await handler(args);
        send({ jsonrpc: '2.0', id, result: ok(result) });
      } catch (e) {
        send({ jsonrpc: '2.0', id, result: failResult(e && e.message ? e.message : String(e)) });
      }
      return;
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + msg.method } });
  } catch (e) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e && e.message || e) } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const t = line.trim();
  if (!t) return;
  let msg;
  try { msg = JSON.parse(t); } catch { return; }
  if (Array.isArray(msg)) { for (const m of msg) handleMessage(m); return; }
  handleMessage(msg);
});
rl.on('close', () => { if (activeBoard && activeBoard.server) { try { activeBoard.server.close(); } catch { /* ignore */ } } setTimeout(() => process.exit(0), 50); });
