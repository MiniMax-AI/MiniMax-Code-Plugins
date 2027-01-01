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

// —— 闲时 / 忙时 ——
// 时段判定只在这里做一次（按每一次调用的时间戳），插件只按「桶 × 单价 × 0.5」算钱，
// 不重算时段。时间一律按中国标准时间（固定 +8，不跟机器时区走）。
//
// MiniMax 语言模型（定价页「闲时消耗减半」）：每日 23:00 至次日 09:00 算闲时。
// DeepSeek Flash：非工作时段算闲时——周末与法定节假日全天，
//   工作日 09:00-12:00、14:00-18:00 以外。
//
// 法定节假日按国务院办公厅通知：
//   2026 年：国办发明电〔2025〕7 号
//   2027 年：国办发明电〔2026〕10 号
// 通知里调休上班的那个周末按工作日算（不算周末）。
// 只收 2026、2027 两年：别的年份只按「周末 + 工作时段」判，法定节假日不加成。
const HOLIDAYS = [
  // 2026：元旦 1/1-1/3；春节 2/15-2/23；清明 4/4-4/6；劳动节 5/1-5/5；
  // 端午 6/19-6/21；中秋 9/25-9/27；国庆 10/1-10/7
  '2026-01-01', '2026-01-02', '2026-01-03',
  '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19',
  '2026-02-20', '2026-02-21', '2026-02-22', '2026-02-23',
  '2026-04-04', '2026-04-05', '2026-04-06',
  '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05',
  '2026-06-19', '2026-06-20', '2026-06-21',
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05',
  '2026-10-06', '2026-10-07',
  // 2027：元旦 1/1-1/3；春节 2/5-2/13；清明 4/3-4/5；劳动节 5/1-5/5；
  // 端午 6/9；中秋 9/15；国庆 10/1-10/7
  '2027-01-01', '2027-01-02', '2027-01-03',
  '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09',
  '2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13',
  '2027-04-03', '2027-04-04', '2027-04-05',
  '2027-05-01', '2027-05-02', '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09',
  '2027-09-15',
  '2027-10-01', '2027-10-02', '2027-10-03', '2027-10-04', '2027-10-05',
  '2027-10-06', '2027-10-07',
];
// 调休上班的周末（按工作日算）。
const WORK_WEEKENDS = [
  '2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10',
  '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09',
];

// 一行用量是不是闲时：1 是闲时，0 是忙时（也包含没有闲时规则的模型）。
// 时间用调用发生那一刻的 ts 算，不按现在。
function offpeakSql(tsCol = 'ts', modelCol = 'model') {
  const t = `${tsCol} / 1000`;
  const date = `strftime('%Y-%m-%d', ${t}, 'unixepoch', '+8 hours')`;
  const hour = `cast(strftime('%H', ${t}, 'unixepoch', '+8 hours') as integer)`;
  const dow = `cast(strftime('%w', ${t}, 'unixepoch', '+8 hours') as integer)`;
  const hol = HOLIDAYS.map((d) => `'${d}'`).join(',');
  const work = WORK_WEEKENDS.map((d) => `'${d}'`).join(',');
  const name = `lower(coalesce(${modelCol},''))`;
  return `case
    when ${name} = 'deepseek-flash' or ${name} like '%/deepseek-flash' then
      case
        when ${date} in (${hol}) then 1
        when ${dow} in (0,6) and ${date} not in (${work}) then 1
        when (${hour} >= 9 and ${hour} < 12) or (${hour} >= 14 and ${hour} < 18) then 0
        else 1
      end
    when ${name} like 'minimax-%' or ${name} like '%/minimax-%' then
      case when ${hour} >= 23 or ${hour} < 9 then 1 else 0 end
    else 0
  end`;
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

  return {
    ...base,
    sessions: num(totals?.sessions),
    calls: num(totals?.calls),
    input: num(totals?.input),
    output: num(totals?.output),
    cacheRead: num(totals?.cache_read),
    models,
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
                                  coalesce(sum(case when offpeak = 1
                                    then input_tokens + output_tokens + cache_read_tokens
                                    else 0 end),0) offpeak_tokens,
                                  coalesce(sum(input_tokens + output_tokens + cache_read_tokens),0) all_tokens,
                                  count(distinct turn_id) turns,
                                  min(ts) first_at,
                                  max(ts) last_at
                             from (select session_id, turn_id, ts,
                                          input_tokens, output_tokens, cache_read_tokens,
                                          ${offpeakSql('ts', 'model')} offpeak
                                     from local_runtime_token_usage
                                    where session_id in (${inList}))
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
      offPeakTokens: num(u.offpeak_tokens),
      allTokens: num(u.all_tokens),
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

  // 按「模型 × 闲/忙」分档：算钱用这份，闲时那一档 ×0.5。
  // 同一条记录只落一个档，GROUP BY 用子查询算好的 offpeak 列，跟 SELECT 是同一个表达式。
  const packTiers = (rows) =>
    rows.map((row) => ({
      model: String(row.model ?? ''),
      offpeak: num(row.offpeak) === 1,
      calls: num(row.calls),
      input: num(row.input),
      output: num(row.output),
      cacheRead: num(row.cache_read),
    }));

  const tiers = packTiers(
    query(`select model, offpeak,
                  count(*) calls,
                  coalesce(sum(input_tokens),0) input,
                  coalesce(sum(output_tokens),0) output,
                  coalesce(sum(cache_read_tokens),0) cache_read
             from (select model,
                          ${offpeakSql('ts', 'model')} offpeak,
                          input_tokens, output_tokens, cache_read_tokens
                     from local_runtime_token_usage
                    where session_id='${sessionId}' and model is not null)
            group by model, offpeak
            order by (sum(input_tokens) + sum(output_tokens)) desc`),
  );

  const tiersTree = packTiers(
    query(`${treeCte(sessionId)}
      select model, offpeak,
             count(*) calls,
             coalesce(sum(input_tokens),0) input,
             coalesce(sum(output_tokens),0) output,
             coalesce(sum(cache_read_tokens),0) cache_read
        from (select u.model model,
                     ${offpeakSql('u.ts', 'u.model')} offpeak,
                     u.input_tokens, u.output_tokens, u.cache_read_tokens
                from local_runtime_token_usage u
               where u.session_id in (select session_id from tree)
                 and u.model is not null)
       group by model, offpeak
       order by (sum(input_tokens) + sum(output_tokens)) desc`),
  );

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
    tiers,
    tiersTree,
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
