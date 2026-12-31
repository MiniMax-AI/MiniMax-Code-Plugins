// 只读读取宿主 token 账本，按会话和模型汇总。
// 只用 /usr/bin/sqlite3 的 -readonly 模式，绝不写库。
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SQLITE = '/usr/bin/sqlite3';
const SESSION_RE = /^[A-Za-z0-9_.:-]{1,160}$/;

// 插件自己的目录。MCP 服务进程的 cwd 是用户家目录，不是插件目录，
// 所以相对路径不行，得按脚本自身的位置算。
const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url));

function dataDir() {
  return process.env.MCODE_DATA_DIR || process.env.MAVIS_DATA_DIR || join(homedir(), '.minimax');
}

function dbPath() {
  return join(dataDir(), 'v2', 'sqlite', 'runtime-state.sqlite');
}

function query(sql) {
  const out = execFileSync(SQLITE, ['-readonly', '-json', dbPath(), sql], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
  if (!out) return [];
  return JSON.parse(out);
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// 本轮从用户最后一次发言起算。发言时间取自消息表，没有用户消息时退回最近一轮的起始时间。
function roundSince(sessionId) {
  const user = query(`select max(created_at_ms) ts from local_runtime_message_rows
                        where session_id='${sessionId}' and role='user'`)[0];
  if (num(user?.ts) > 0) return num(user.ts);
  const turn = query(`select min(ts) ts from local_runtime_token_usage
                        where session_id='${sessionId}' and turn_id is not null
                        group by turn_id
                        order by max(ts) desc
                        limit 1`)[0];
  return num(turn?.ts);
}

function hhmm(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 发言原文原样带出，截断交给界面（显示一行，悬停看全文）。
// 宿主注入的上下文块（选区批注等）不是用户自己说的话，显示时去掉。
function oneLine(text) {
  const raw = String(text ?? '').trim();
  const stripped = raw.replace(/<user-provided-context>[\s\S]*?<\/user-provided-context>/g, '').trim();
  return stripped || raw;
}

// 原文再裁一刀才往外送。宿主对单段文字有上限（10000 字符），
// 一条几万字的提示词顶穿上限时，整棵面板树会被拒，面板只剩一句报错。
// 面板上的原文只是给人认领这一轮用，裁掉的部分标出原字数。
const MAX_PROMPT_CHARS = 4000;

function clipPrompt(text) {
  const raw = String(text ?? '');
  if (raw.length <= MAX_PROMPT_CHARS) return raw;
  return `${raw.slice(0, MAX_PROMPT_CHARS)}…（原文共 ${raw.length} 字）`;
}

// 有些运行时没有 sidechats 表，先看有没有再决定树怎么长。
let hasSidechats = null;
function sidechatsAvailable() {
  if (hasSidechats === null) {
    const row = query(`select count(*) c from sqlite_master
                        where type='table' and name='local_runtime_session_sidechats'`)[0];
    hasSidechats = num(row?.c) > 0;
  }
  return hasSidechats;
}

// 主会话连同它派生的子会话：
// - 子代理（task）：parent_session_id 指向主会话；
// - 侧边对话（侧边栏里的「原理页」这类并行会话）：记在 session_sidechats 表里。
// 两类都算子会话，否则侧边对话的消耗会整段漏掉。
function treeCte(sessionId) {
  const side = sidechatsAvailable()
    ? `union
            select c.side_session_id from local_runtime_session_sidechats c join tree t on c.main_session_id = t.session_id`
    : '';
  return `with recursive tree(session_id) as (
            select '${sessionId}'
            union
            select s.session_id from local_runtime_sessions s join tree t on s.parent_session_id = t.session_id
            ${side}
          )`;
}

// 工具用量：每一轮用过哪些工具、skill、MCP 工具。
// 老轮次不会再变，查过一次就缓存住；每次只补新轮次。
const toolCache = new Map();

function newAgg() {
  return { tools: new Set(), skills: new Set(), mcps: new Set(), calls: 0 };
}

function mergeInto(agg, entry) {
  if (!entry) return;
  for (const tool of entry.tools) agg.tools.add(tool);
  for (const skill of entry.skills) agg.skills.add(skill);
  for (const mcp of entry.mcps) agg.mcps.add(mcp);
  agg.calls += entry.calls;
}

function packAgg(agg) {
  return {
    kinds: agg.tools.size,
    calls: agg.calls,
    skills: [...agg.skills],
    mcps: [...agg.mcps],
  };
}

// 轮次 id 要拼进 SQL，先过一道白名单。
function safeTurnIds(ids) {
  return ids.map((id) => String(id ?? '')).filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id));
}

// 某几个轮次里的工具调用。
// 技能名在 skill 调用的参数里（{"name":"..."}），
// MCP 工具名在 mcp_invoke 的参数里（{"tool_name":"mcp__usage__report"}）。
function toolCalls(sessionId, turnIds) {
  const ids = safeTurnIds(turnIds);
  if (ids.length === 0) return [];
  const list = ids.map((id) => `'${id}'`).join(',');
  return query(`select m.turn_id turn,
                       json_extract(j.value,'$.tool_name') tool,
                       json_extract(json_extract(j.value,'$.tool_call_args'),'$.name') arg_name,
                       json_extract(json_extract(j.value,'$.tool_call_args'),'$.tool_name') arg_tool
                  from (select turn_id, data_json
                          from local_runtime_message_rows
                         where session_id='${sessionId}'
                           and turn_id in (${list})
                           and json_valid(data_json)) m,
                       json_each(m.data_json,'$.tool_calls') j`);
}

// 工具用量：会话级、每轮、按模型。
// shownKeys 是要显示的轮次，格式「会话 id|轮次 id」——子会话的轮次 id 可能和主会话重名，
// 所以带上会话 id 才认得清。
function toolUsage(sessionId, shownKeys) {
  // 树里每个轮次属于哪个会话、哪个模型。
  const index = query(`${treeCte(sessionId)}
    select u.session_id sid, u.turn_id tid, max(u.model) model, max(u.ts) ts
      from local_runtime_token_usage u
     where u.session_id in (select session_id from tree) and u.turn_id is not null
     group by u.session_id, u.turn_id`);

  // 最新那一轮每次都重查：它还在长，缓存里的会过时。
  let newestKey = '';
  let newestTs = -1;
  for (const row of index) {
    const ts = num(row.ts);
    if (ts > newestTs) {
      newestTs = ts;
      newestKey = `${row.sid}|${row.tid}`;
    }
  }
  if (newestKey) toolCache.delete(newestKey);

  const missing = new Map();
  for (const row of index) {
    const key = `${row.sid}|${row.tid}`;
    if (toolCache.has(key)) continue;
    const list = missing.get(row.sid) ?? [];
    list.push(row.tid);
    missing.set(row.sid, list);
  }
  for (const [sid, turnIds] of missing) {
    for (const call of toolCalls(sid, turnIds)) {
      const key = `${sid}|${call.turn}`;
      let entry = toolCache.get(key);
      if (!entry) {
        entry = { tools: new Set(), skills: new Set(), mcps: new Set(), calls: 0 };
        toolCache.set(key, entry);
      }
      const tool = String(call.tool ?? '');
      if (!tool) continue;
      entry.calls += 1;
      entry.tools.add(tool);
      if (tool === 'skill') {
        const name = String(call.arg_name ?? '');
        if (name) entry.skills.add(name);
      } else {
        // mcp_invoke 的真名在参数里；直接写成 mcp__开头的也一样。
        const raw = tool === 'mcp_invoke' ? String(call.arg_tool ?? '') : tool;
        if (raw.startsWith('mcp__')) entry.mcps.add(raw.replace(/^mcp__/, '').replace('__', '.'));
      }
    }
  }

  const sessionAgg = newAgg();
  const treeAgg = newAgg();
  const turns = {};
  const models = new Map();
  const modelsTree = new Map();
  for (const row of index) {
    const entry = toolCache.get(`${row.sid}|${row.tid}`);
    // 每一轮都记一份，主会话与侧边对话都算：明细里逐轮显示的标签就是它。
    turns[`${row.sid}|${row.tid}`] = entry
      ? { kinds: entry.tools.size, calls: entry.calls, skills: [...entry.skills], mcps: [...entry.mcps] }
      : { kinds: 0, calls: 0, skills: [], mcps: [] };
    if (row.sid === sessionId) {
      let agg = models.get(row.model);
      if (!agg) {
        agg = newAgg();
        models.set(row.model, agg);
      }
      mergeInto(agg, entry);
    }
    let tree = modelsTree.get(row.model);
    if (!tree) {
      tree = newAgg();
      modelsTree.set(row.model, tree);
    }
    mergeInto(tree, entry);
    mergeInto(treeAgg, entry);
    if (row.sid === sessionId) mergeInto(sessionAgg, entry);
  }

  // 只把面板上要显示的那些轮次带出去，剩下的不进状态。
  const shown = {};
  for (const key of shownKeys) {
    if (turns[key]) shown[key] = turns[key];
  }
  const packModels = (map) => {
    const out = {};
    for (const [model, agg] of map) out[model] = packAgg(agg);
    return out;
  };

  return {
    session: packAgg(sessionAgg),
    tree: packAgg(treeAgg),
    turns: shown,
    models: packModels(models),
    modelsTree: packModels(modelsTree),
  };
}

// 本轮：用户最后一次发言之后的全部调用，子代理的调用算在里面。
function reportRound(sessionId) {
  const since = roundSince(sessionId);
  const turn = query(`select turn_id from local_runtime_token_usage
                       where session_id='${sessionId}' and turn_id is not null
                       group by turn_id
                       order by max(ts) desc
                       limit 1`)[0];
  const base = {
    turnId: String(turn?.turn_id ?? ''),
    since,
    sinceLabel: hhmm(since),
    sessions: 0,
    calls: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    models: [],
    rootModels: [],
  };
  if (!since) return base;

  const totals = query(`${treeCte(sessionId)}
    select count(*) calls,
           coalesce(sum(u.input_tokens),0) input,
           coalesce(sum(u.output_tokens),0) output,
           coalesce(sum(u.cache_read_tokens),0) cache_read,
           count(distinct u.session_id) sessions
      from local_runtime_token_usage u
     where u.session_id in (select session_id from tree)
       and u.ts >= ${since}`)[0];

  // 只算主会话的同一轮，供「含子会话」开关切换。
  const rootTotals = query(`select count(*) calls,
                                  coalesce(sum(input_tokens),0) input,
                                  coalesce(sum(output_tokens),0) output,
                                  coalesce(sum(cache_read_tokens),0) cache_read
                             from local_runtime_token_usage
                            where session_id='${sessionId}' and ts >= ${since}`)[0];

  const models = query(`${treeCte(sessionId)}
    select u.model,
           count(*) calls,
           coalesce(sum(u.input_tokens),0) input,
           coalesce(sum(u.output_tokens),0) output,
           coalesce(sum(u.cache_read_tokens),0) cache_read
      from local_runtime_token_usage u
     where u.session_id in (select session_id from tree)
       and u.ts >= ${since}
       and u.model is not null
     group by u.model
     order by (sum(u.input_tokens) + sum(u.output_tokens)) desc`).map((row) => ({
    model: String(row.model ?? ''),
    calls: num(row.calls),
    input: num(row.input),
    output: num(row.output),
    cacheRead: num(row.cache_read),
  }));

  // 只算主会话的按模型分布：开关关掉时也要能折出预估。
  const rootModels = query(`select u.model,
                                   count(*) calls,
                                   coalesce(sum(u.input_tokens),0) input,
                                   coalesce(sum(u.output_tokens),0) output,
                                   coalesce(sum(u.cache_read_tokens),0) cache_read
                              from local_runtime_token_usage u
                             where u.session_id='${sessionId}'
                               and u.ts >= ${since}
                               and u.model is not null
                             group by u.model
                             order by (sum(u.input_tokens) + sum(u.output_tokens)) desc`).map((row) => ({
    model: String(row.model ?? ''),
    calls: num(row.calls),
    input: num(row.input),
    output: num(row.output),
    cacheRead: num(row.cache_read),
  }));

  return {
    ...base,
    sessions: num(totals?.sessions),
    calls: num(totals?.calls),
    input: num(totals?.input),
    output: num(totals?.output),
    cacheRead: num(totals?.cache_read),
    models,
    rootModels,
    root: {
      calls: num(rootTotals?.calls),
      input: num(rootTotals?.input),
      output: num(rootTotals?.output),
      cacheRead: num(rootTotals?.cache_read),
    },
  };
}

// 收藏页用：一次查多个会话的概要（标题、用量、轮数、子会话数、起止时间）。
// 三条查询搞定，不按会话逐个查。
function summaries(ids) {
  const list = [];
  for (const raw of ids) {
    const id = String(raw ?? '');
    if (SESSION_RE.test(id) && !list.includes(id)) list.push(id);
  }
  if (!list.length) return [];
  const inList = list.map((id) => `'${id}'`).join(',');

  const usage = new Map();
  for (const row of query(`select session_id,
                                  count(*) calls,
                                  coalesce(sum(input_tokens),0) input,
                                  coalesce(sum(output_tokens),0) output,
                                  coalesce(sum(cache_read_tokens),0) cache_read,
                                  count(distinct turn_id) turns,
                                  min(ts) first_at,
                                  max(ts) last_at
                             from local_runtime_token_usage
                            where session_id in (${inList})
                            group by session_id`)) {
    usage.set(String(row.session_id), row);
  }

  const meta = new Map();
  for (const row of query(`select session_id, title, updated_at_ms
                              from local_runtime_sessions
                             where session_id in (${inList})`)) {
    meta.set(String(row.session_id), row);
  }

  const children = new Map();
  for (const row of query(`select parent_session_id, count(*) c
                              from local_runtime_sessions
                             where parent_session_id in (${inList})
                             group by parent_session_id`)) {
    children.set(String(row.parent_session_id), num(row.c));
  }
  // 侧边对话也算子会话。
  for (const row of query(`select main_session_id, count(*) c
                              from local_runtime_session_sidechats
                             where main_session_id in (${inList})
                             group by main_session_id`)) {
    const id = String(row.main_session_id);
    children.set(id, (children.get(id) ?? 0) + num(row.c));
  }

  return list.map((id) => {
    const u = usage.get(id) ?? {};
    const m = meta.get(id) ?? {};
    return {
      sessionId: id,
      title: String(m.title ?? ''),
      calls: num(u.calls),
      input: num(u.input),
      output: num(u.output),
      cacheRead: num(u.cache_read),
      turns: num(u.turns),
      children: children.get(id) ?? 0,
      firstAt: num(u.first_at),
      lastAt: num(u.last_at),
      updatedAt: num(m.updated_at_ms),
    };
  });
}

// 常见疑问：读插件目录里的 faq.md。文件跟代码一起走，换电脑时跟着仓库过去。
function faq() {
  const path = join(PLUGIN_DIR, 'faq.md');
  try {
    return { ok: true, markdown: readFileSync(path, 'utf8'), path };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, markdown: '', path, error: message };
  }
}

function report(args) {
  const sessionId = String(args?.sessionId ?? '');
  if (!SESSION_RE.test(sessionId)) throw new Error('无效的会话 ID');
  const limit = Math.max(1, Math.min(200, Math.round(Number(args?.turns ?? 100) || 100)));

  const Total = (row) => ({
    calls: num(row?.calls),
    input: num(row?.input),
    output: num(row?.output),
    cacheRead: num(row?.cache_read),
  });

  const total = Total(
    query(`select count(*) calls,
                  coalesce(sum(input_tokens),0) input,
                  coalesce(sum(output_tokens),0) output,
                  coalesce(sum(cache_read_tokens),0) cache_read
             from local_runtime_token_usage where session_id='${sessionId}'`)[0],
  );

  const models = query(`select model,
                                count(*) calls,
                                coalesce(sum(input_tokens),0) input,
                                coalesce(sum(output_tokens),0) output,
                                coalesce(sum(cache_read_tokens),0) cache_read
                           from local_runtime_token_usage
                          where session_id='${sessionId}' and model is not null
                          group by model
                          order by (sum(input_tokens) + sum(output_tokens)) desc`).map((row) => ({
    model: String(row.model ?? ''),
    calls: num(row.calls),
    input: num(row.input),
    output: num(row.output),
    cacheRead: num(row.cache_read),
  }));

  // 连子会话一起算的按模型分布：面板上「含子会话」开着时用它，
  // 这样按模型各行加起来正好等于合计。
  const modelsTree = query(`${treeCte(sessionId)}
    select u.model,
           count(*) calls,
           coalesce(sum(u.input_tokens),0) input,
           coalesce(sum(u.output_tokens),0) output,
           coalesce(sum(u.cache_read_tokens),0) cache_read
      from local_runtime_token_usage u
     where u.session_id in (select session_id from tree)
       and u.model is not null
     group by u.model
     order by (sum(u.input_tokens) + sum(u.output_tokens)) desc`).map((row) => ({
    model: String(row.model ?? ''),
    calls: num(row.calls),
    input: num(row.input),
    output: num(row.output),
    cacheRead: num(row.cache_read),
  }));

  // 一轮 = 一次用户发言。发言原文从消息表取，时间取那条用户消息的时间。
  const turns = query(`select u.turn_id,
                              max(u.model) model,
                              count(*) calls,
                              coalesce(sum(u.input_tokens),0) input,
                              coalesce(sum(u.output_tokens),0) output,
                              coalesce(sum(u.cache_read_tokens),0) cache_read,
                              max(u.ts) ts,
                              (select min(m.created_at_ms) from local_runtime_message_rows m
                                where m.session_id=u.session_id and m.turn_id=u.turn_id and m.role='user') user_at,
                              (select json_extract(m.data_json,'$.msg_content') from local_runtime_message_rows m
                                where m.session_id=u.session_id and m.turn_id=u.turn_id and m.role='user'
                                order by m.id limit 1) user_text
                         from local_runtime_token_usage u
                        where u.session_id='${sessionId}' and u.turn_id is not null
                        group by u.turn_id
                        order by max(u.ts) desc
                        limit ${limit}`).map((row) => ({
    sid: sessionId,
    turnId: String(row.turn_id ?? ''),
    model: String(row.model ?? ''),
    calls: num(row.calls),
    input: num(row.input),
    output: num(row.output),
    cacheRead: num(row.cache_read),
    ts: num(row.ts),
    time: hhmm(num(row.user_at)),
    userText: clipPrompt(oneLine(row.user_text)),
  }));

  // 树里除主会话外的那些会话（子代理、侧边对话）的轮次。
  // 明细里要把它们列出来，否则合计里的 skill、MCP 数字在明细里找不到出处。
  // 每个会话各留最近 limit 轮，免得某个会话把名额占满。
  const childTurns = query(`${treeCte(sessionId)}
    select sid, turn_id, model, calls, input, output, cache_read, ts, user_at, user_text, title
      from (select u.session_id sid, u.turn_id, max(u.model) model, count(*) calls,
                   coalesce(sum(u.input_tokens),0) input, coalesce(sum(u.output_tokens),0) output,
                   coalesce(sum(u.cache_read_tokens),0) cache_read, max(u.ts) ts,
                   (select min(m.created_at_ms) from local_runtime_message_rows m
                     where m.session_id=u.session_id and m.turn_id=u.turn_id and m.role='user') user_at,
                   (select json_extract(m.data_json,'$.msg_content') from local_runtime_message_rows m
                     where m.session_id=u.session_id and m.turn_id=u.turn_id and m.role='user'
                     order by m.id limit 1) user_text,
                   (select s.title from local_runtime_sessions s where s.session_id=u.session_id) title,
                   row_number() over (partition by u.session_id order by max(u.ts) desc) rn
              from local_runtime_token_usage u
             where u.session_id in (select session_id from tree) and u.session_id <> '${sessionId}'
               and u.turn_id is not null
             group by u.session_id, u.turn_id)
     where rn <= ${limit}
     order by ts desc`).map((row) => ({
    sid: String(row.sid ?? ''),
    turnId: String(row.turn_id ?? ''),
    model: String(row.model ?? ''),
    calls: num(row.calls),
    input: num(row.input),
    output: num(row.output),
    cacheRead: num(row.cache_read),
    ts: num(row.ts),
    time: hhmm(num(row.user_at)),
    userText: clipPrompt(oneLine(row.user_text)),
    title: String(row.title ?? ''),
  }));

  // 本会话连同它派生的子会话（子代理与侧边对话）。
  // 会话数要一起带出来：Total() 只挑四个用量字段，sessions 得单独接上。
  const treeRow = query(`${treeCte(sessionId)}
         select (select count(*) from tree) sessions,
                count(u.id) calls,
                coalesce(sum(u.input_tokens),0) input,
                coalesce(sum(u.output_tokens),0) output,
                coalesce(sum(u.cache_read_tokens),0) cache_read
           from local_runtime_token_usage u where u.session_id in (select session_id from tree)`)[0];
  const tree = { sessions: num(treeRow?.sessions), ...Total(treeRow) };

  // 本会话一共多少轮（发言），用来判断列出来的轮次是不是全部。
  const turnCount = num(
    query(`select count(distinct turn_id) c from local_runtime_token_usage
            where session_id='${sessionId}' and turn_id is not null`)[0]?.c,
  );

  // 整棵树一共多少轮（含侧边对话、子代理）。
  const treeTurnCount = num(
    query(`${treeCte(sessionId)}
            select count(*) c from (select distinct u.session_id, u.turn_id
                                     from local_runtime_token_usage u
                                    where u.session_id in (select session_id from tree)
                                      and u.turn_id is not null)`)[0]?.c,
  );

  return {
    ok: true,
    sessionId,
    total,
    models,
    modelsTree,
    turns,
    // 侧边对话、子代理的轮次：面板不在明细里逐条列它们，
    // 它们的消耗只汇总进合计、按模型与本轮。留着一份是为了知道有多少次。
    childTurns,
    turnCount,
    treeTurnCount,
    tree,
    // 每轮用过哪些工具、skill、MCP 工具。面板上那几个标签就是它。
    tools: toolUsage(sessionId, [
      ...turns.map((turn) => `${sessionId}|${turn.turnId}`),
      ...childTurns.map((turn) => `${turn.sid}|${turn.turnId}`),
    ]),
    round: reportRound(sessionId),
  };
}

const TOOLS = [
  {
    name: 'report',
    description:
      '本会话（含子会话）的 token 用量：合计、按模型、按轮次，外加本轮（用户最后一次发言起算）。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: '会话 ID' },
        turns: { type: 'number', description: '返回最近多少轮，默认 100，最多 200' },
      },
      required: ['sessionId'],
    },
  },
  {
    name: 'summaries',
    description:
      '一次查多个会话的概要：标题、用量、轮数、子会话数、起止时间。收藏页用。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        sessionIds: {
          type: 'array',
          items: { type: 'string' },
          description: '会话 ID 列表',
        },
      },
      required: ['sessionIds'],
    },
  },
  {
    name: 'faq',
    description: '读插件目录里的常见疑问文档（faq.md），Markdown 原文。只读。',
    inputSchema: { type: 'object', properties: {} },
  },
];

function answer(method, params) {
  if (method === 'initialize') {
    return {
      protocolVersion: params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'usage', version: '0.1.0' },
    };
  }
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call' && params?.name === 'report') {
    try {
      const payload = report(params?.arguments);
      return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: 'text', text: message }], isError: true };
    }
  }
  if (method === 'tools/call' && params?.name === 'summaries') {
    try {
      const ids = Array.isArray(params?.arguments?.sessionIds)
        ? params.arguments.sessionIds
        : [];
      const payload = { ok: true, summaries: summaries(ids) };
      return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: 'text', text: message }], isError: true };
    }
  }
  if (method === 'tools/call' && params?.name === 'faq') {
    try {
      const payload = faq();
      return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: 'text', text: message }], isError: true };
    }
  }
  if (method === 'tools/call') {
    return { content: [{ type: 'text', text: `Unknown tool ${params?.name}` }], isError: true };
  }
  return undefined;
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.id === undefined) continue; // 通知类消息不回复
    const result = answer(message.method, message.params);
    const reply =
      result === undefined
        ? { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `Unknown method ${message.method}` } }
        : { jsonrpc: '2.0', id: message.id, result };
    process.stdout.write(`${JSON.stringify(reply)}\n`);
  }
});
