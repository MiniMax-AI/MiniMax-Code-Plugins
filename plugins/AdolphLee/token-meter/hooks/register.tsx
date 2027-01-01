import type { McpResult, Register, RenderNode } from '@minimax/mcode-plugin-extension';
import {
  Box,
  Button,
  Code,
  Input,
  Markdown,
  Progress,
  Spinner,
  Svg,
  Switch,
  Tag,
  Text,
  createPortal,
} from '@minimax/mcode-plugin-extension/ui';

import type { FavEntry, FavSummary, ModelRow, Report, ToolUsage, ToolUse, TurnRow } from './state';
import { isDefaultModel } from './state';
import { breakdown, estimate, fmtMoney } from './pricing';

export { state } from './state';

// 账本读得太频繁会被宿主限流（每分钟 60 次），所以两重保险：
// 两次读取至少隔 REFRESH_GAP_MS，一分钟内不超过 MAX_CALLS_PER_MINUTE 次。
const REFRESH_GAP_MS = 5000;
const MAX_CALLS_PER_MINUTE = 40;
const callTimes: number[] = [];

// 宿主那 60 次是按插件算的，跨会话一起数。这边每个会话各有一份计数，
// 几百个会话一起来读，整个插件就超了。撞上限不硬撞：退避一分钟再试，
// 否则每 5 秒撞一次，越撞越恢复不了，屏上的数字就一直停在旧快照。
const RATE_LIMIT_BACKOFF_MS = 60_000;
let rateLimitedUntil = 0;

// 距离现在一分钟内的调用次数。
function callsInLastMinute(now: number): number {
  while (callTimes.length > 0 && now - callTimes[0] > 60000) callTimes.shift();
  return callTimes.length;
}

// 撞的是宿主那个每分钟 60 次的上限。
function isRateLimited(error: unknown): boolean {
  return message(error).includes('exceeded 60 per minute');
}

// 「原理」那一页的正文。
const PRINCIPLE = `**面板上的三个数**

- 合计：整个会话到此刻的总消耗
- 明细：每一轮各自的消耗
- 本轮：你最后一次发言起算的那一轮

**数据从哪来**

只读本机账本的一张表。模型每被调用一次就落一行：属于哪个会话、哪一轮、用哪个模型、输入与输出与缓存读各花多少 token。读取用 \`sqlite3 -readonly\` 打开，全程不写库、不估算、不补数。

- 账本位置：\`~/.minimax/v2/sqlite/runtime-state.sqlite\`
- 表名：\`local_runtime_token_usage\`

宿主输入框下面那个 token 条（形如「287M tok · 缓存命中 97%」）也是这份账本：它就是这个对话累计的 token，只算主会话。2026-12-31 实测对账：这个对话的主会话累计 287,340,372（输入 7,934,158 + 输出 1,052,906 + 缓存读 278,353,308），条上显示 287M，插件把「含子会话」关掉后的三个数加起来取整后也是这个数。它不是上下文窗口的大小——窗口上限一百万，装不下这么大的数。

**一轮 = 一次发言**

轮次（\`turn_id\`）由宿主分配，一轮就是你的一次发言，连同我这轮里的所有调用。所以每行的「N 次调用」是模型调用次数——我每跑一次工具就算一次——不是轮数。

「本轮」的起点取消息表里你最后一条发言的时间，之后的调用都算进这一轮。子代理与侧边对话都算子会话，面板上「含子会话」这个开关可以把它们关掉。

**skill 与 MCP 工具**

每轮行上的小标签是这一轮用过哪些 skill、哪些扩展带来的 MCP 工具。名字从消息表的工具调用里取：skill 名在调用的参数里，MCP 工具名在 \`mcp_invoke\` 的参数里。

合计那行的「N 个 skill · M 个 MCP 工具」算的是整棵树：开着「含子会话」时把子代理与侧边对话一起算。**明细只列主会话的轮次**，所以明细里看得见的名字只是合计的一部分，多出来的那部分就是子会话用过的。按模型那几行跟合计同一份数据。

明细里的发言原文按 4000 字裁过：宿主对单段文字有上限（10000 字符），一条长提示词顶穿上限时，整棵面板树会被拒，面板只剩一句报错。裁掉的部分标了原字数。

**三项消耗**

- 输入：本轮新送进模型的内容
- 输出：模型写出来的内容
- 缓存读：命中已有上下文、被重读的那部分

三项都是实际消耗的 token，都会计入消耗量。数字最多两位小数，单位按量级挑：1 万以上用 M（4.00M、0.02M），1 千以上用 k（5.00k），再小给原数（300）。

**「预估」是什么**

合计那行末尾的「预估 ¥xx」，是按 MiniMax 开放平台的公开 API 单价，把这个会话的输入、输出、缓存读折算成钱。它是等价成本，拿来比较不同会话、不同模型的贵贱，不是账单——MiniMax Code 走订阅，不按 token 结算。鼠标悬在「预估」上，会列出这笔钱逐项怎么算的。

输入框上方那行是总结：只留输入、输出、缓存、预估金额四个字段，模型名不在这儿显示。前三个数是本轮的（你最后一次发言起算），末尾那个「预估」是整个会话折成多少钱，与面板合计行是同一个数；逐项算式在面板里那个「预估」上悬停看。输入框上方那个「预估」悬停只给一行算式：主会话多少 + 几条子会话多少 = 合计多少；「含子会话」关掉时只写主会话，并标「不含 N 子」。这句话里的 token 数与面板合计行取自同一批账本行；算式里的合计按显示值相加，所以与面板合计最多差 0.01M。

- 单价出处：平台定价页（platform.minimax.cn/docs/pricing/overview），取价日期 2026-12-31。官方价变了就改插件里的价格表，别处不用动。
- 算法：每条调用记录按发生时间（中国标准时间）判闲时还是忙时，按「模型 × 时段」分档；每档各算 输入×输入价 + 输出×输出价 + 缓存读×缓存读价，闲时那档再 ×0.5，最后全部加起来。
- 闲时怎么判：MiniMax 语言模型每日 23:00 至次日 09:00；DeepSeek-Flash 非工作时段——周末与法定节假日全天，工作日 09:00–12:00、14:00–18:00 以外。没有闲时规则的模型一律按忙时（原价）算。
- 法定节假日按国务院办公厅 2026、2027 两年通知（国办发明电〔2025〕7 号、〔2026〕10 号），调休上班的周末按工作日算。2026、2027 以外的年份只按周末与工作时段判。
- 优先服务 1.5 倍、缓存写入都不算。
- 账本里没有的也不在里面：顾问模型那一次调用、缓存写入。所以这个数的口径比真实账单窄。
- 官方价目表里没有的模型不计，面板上会标出有几个模型没算进去。

**会话的闲 / 忙标记**

面板合计行与收藏页每个会话都带一个标记：按这个会话的 token 占比（输入 + 输出 + 缓存读），闲时 token 超过一半标「闲时 N%」，否则标「忙时 N%」，百分数是标出的那一档的占比。面板合计行的标记跟「含子会话」开关用同一份数据；收藏页只算那个会话自己的 token，不含子会话。

**账本里看不到的两样**

- 顾问模型那一次调用不走这个账本，面板里没有它。
- 正在生成的这条回复，要等生成完、账本落行才出现。

**宿主给的硬规则**

这个扩展能写成现在这样，是被一堆限制框出来的。左边是规则，右边是这个扩展怎么绕过去的。宿主限制的出处都在宿主自己的文档里（\`reference.md\` 的 Limits 表、\`diagnostics.md\` 的错误码表、\`sites.md\`）。

| 规则 | 这个扩展怎么绕 |
| --- | --- |
| MCP 工具每分钟每插件最多 60 次，超了报 \`mcp.call exceeded 60 per minute\` | 自己再压一层：两次读取至少隔 5 秒、一分钟最多 40 次（\`hooks/register.tsx\`） |
| 换版本时宿主给所有会话重跑一遍「开始」，每个会话都要读一次账本 | 节流计数跟着源码摘要走，换版就清零，所以换版后第一波最容易撞上限；会话多的机器上，一换版就是几百次读取挤在一起 |
| 一个 hook 自己最多跑 10 秒，同步代码 2 秒 | 读账本放在插件里的服务进程里做，面板渲染不阻塞 |
| 同一个 hook 连着失败 3 次，宿主会把它停掉 | 读取失败只记错误、留着上一次的好数据，面板不会空着 |
| 渲染体里写 state 会被拒（\`EXTENSION_RENDER_SIDE_EFFECT\`） | 写 state 只写在 onPress、onInput、onSubmit 里；回调名还得是宿主认的那个，自定义的会被拒 |
| ctx 不能当值传给别的函数、不能解构、不能动态取（\`EXTENSION_CALL_SHAPE_INVALID\`） | 每个回调都在 hook 内部写死，不用辅助函数接 ctx |
| 一棵树的体积上限 200 KB；单段文字实测 10000 字符，顶穿就整棵树被拒 | 发言原文裁到 4000 字，裁掉的部分标出原字数（\`usage-server.mjs\`） |
| 元素只有 relative 与 absolute 两种位置，没有 fixed 与 sticky | 面板里做不出吸顶吸底，操作条因此改放第一行 |
| 背景色只认 tone token 与 hex，\`surface-1\` 这类主题锚点会被拒（\`TREE_INVALID\`） | 底色用 tone token，特殊色用 hex |
| 输入框上方那行不能画 Markdown 与 Code，最多约十二行 | band 里只放数字与图标，正文放面板 |
| \`ctx.ui.open({ focus: true })\` 在有弹窗、你在打字、窗口在后台时会被拒 | 页面自己记一份当前页（state 的 \`page\`），点哪个页内就换哪个 |
| 远程控制会话没有面板 | 面板上的按钮在那儿按不到，输入框上方那行还在 |
| toast 每分钟 6 条、500 字 | 一次操作只弹一句 |

**这个扩展自己定的几条**

- 账本用 \`sqlite3 -readonly\` 打开，不写库、不估算、不补数。
- 同步只做这几件：缺仓时建仓、提交、取回、推送。从不强推、从不 \`reset --hard\`、从不删未跟踪的文件；远端地址与 \`git-sync.json\` 里写的逐字比对，不符就拒绝推送（\`git-server.mjs\`）。

**这个扩展自己耗 token 吗**

不耗。这个扩展不调模型，只读本机账本再画界面。三条证据：

- 账本里每一行都对应一次模型请求，扩展的读取不落行。单独跑一次读取，账本行数前后一样，一行没多。
- 那行「本轮 输入…」是画在输入框上方的界面文字，不进对话上下文。全库含这行字的记录全在助手消息里，你的消息里一条没有。
- 账本行数与助手消息数大致相当，多出的消息是压缩摘要之类不发请求的记录。扩展的读取若算消耗，账本会多出没有对应回复的行。

唯一的例外：模型主动调这个扩展挂的那个读账本工具时，工具返回的 JSON 会进上下文，下一轮就得多读这些。

另外有一笔固定开销：这个扩展往模型的工具清单里加了一条读账本工具，每轮都在。那条描述 51 个字符，折十几 token，可以忽略。`;

// 那一页里贴出来的边界查询。
const BOUNDARY_SQL = `-- 一轮的起点：你最后一条发言的时间
select max(created_at_ms) from local_runtime_message_rows
 where session_id = ? and role = 'user'`;

// 原理页里的扩展机制流程图。底色跟已认可的 hover 气泡同一套（深底浅字）。
const FLOW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 250" width="760" height="250" font-family="-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', sans-serif">
  <defs>
    <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0 L10 5 L0 10 Z" fill="#9aa0a6"/>
    </marker>
  </defs>
  <g>
    <rect x="16" y="16" width="216" height="64" rx="10" fill="#1f2023" stroke="#3a3d44"/>
    <text x="124" y="44" text-anchor="middle" font-size="15" fill="#f4f4f5">1 你的一次发言</text>
    <text x="124" y="64" text-anchor="middle" font-size="12" fill="#a8adb5">就是一轮</text>
  </g>
  <g>
    <rect x="272" y="16" width="216" height="64" rx="10" fill="#1f2023" stroke="#3a3d44"/>
    <text x="380" y="44" text-anchor="middle" font-size="15" fill="#f4f4f5">2 宿主分配轮次</text>
    <text x="380" y="64" text-anchor="middle" font-size="12" fill="#a8adb5">模型每被调用一次落一行</text>
  </g>
  <g>
    <rect x="528" y="16" width="216" height="64" rx="10" fill="#1f2023" stroke="#3a3d44"/>
    <text x="636" y="44" text-anchor="middle" font-size="15" fill="#f4f4f5">3 写入本机账本</text>
    <text x="636" y="64" text-anchor="middle" font-size="12" fill="#a8adb5">local_runtime_token_usage</text>
  </g>
  <g>
    <rect x="160" y="156" width="216" height="64" rx="10" fill="#1f2023" stroke="#3a3d44"/>
    <text x="268" y="184" text-anchor="middle" font-size="15" fill="#f4f4f5">4 插件钩子读账本</text>
    <text x="268" y="204" text-anchor="middle" font-size="12" fill="#a8adb5">MCP 只读查询</text>
  </g>
  <g>
    <rect x="440" y="156" width="216" height="64" rx="10" fill="#1f2023" stroke="#3a3d44"/>
    <text x="548" y="184" text-anchor="middle" font-size="15" fill="#f4f4f5">5 画成一行与面板</text>
    <text x="548" y="204" text-anchor="middle" font-size="12" fill="#a8adb5">band + 明细 + 原理</text>
  </g>
  <path d="M232 48 H268" fill="none" stroke="#9aa0a6" stroke-width="1.5" marker-end="url(#flow-arrow)"/>
  <path d="M488 48 H524" fill="none" stroke="#9aa0a6" stroke-width="1.5" marker-end="url(#flow-arrow)"/>
  <path d="M636 80 V116 H268 V152" fill="none" stroke="#9aa0a6" stroke-width="1.5" marker-end="url(#flow-arrow)"/>
  <path d="M376 188 H436" fill="none" stroke="#9aa0a6" stroke-width="1.5" marker-end="url(#flow-arrow)"/>
  <text x="380" y="140" text-anchor="middle" font-size="12" fill="#8b9098">每轮结束或账本落行时触发</text>
</svg>`;

let lastFetchAt = 0;

const EMPTY_TOOL_USE: ToolUse = { kinds: 0, calls: 0, skills: [], mcps: [] };

const EMPTY: Report = {
  status: 'idle',
  error: '',
  total: { calls: 0, input: 0, output: 0, cacheRead: 0 },
  models: [],
  modelsTree: [],
  tiers: [],
  tiersTree: [],
  turns: [],
  childTurns: [],
  turnCount: 0,
  treeTurnCount: 0,
  tree: { sessions: 0, calls: 0, input: 0, output: 0, cacheRead: 0 },
  tools: {
    session: EMPTY_TOOL_USE,
    tree: EMPTY_TOOL_USE,
    turns: {},
    models: {},
    modelsTree: {},
  },
  round: {
    calls: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    turnId: '',
    since: 0,
    sinceLabel: '',
    sessions: 0,
    models: [],
  },
};

// 数字写法：最多两位小数，单位按量级挑。
// 1 万以上用 M（4.00M、0.02M），1 千以上用 k（5.00k），再小给原数（300）。
function fmtM(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e4) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(2)}k`;
  return String(Math.round(value));
}

function shortModel(model: string): string {
  if (!model) return '未知模型';
  const parts = model.split('/');
  return parts[parts.length - 1] || model;
}

// 把 fmtM 写出来的数读回去（"239.23M" → 239230000）。
// 只为了下面那条算式：显示出来的主 + 显示出来的子 = 显示出来的合计，
// 不让三个数各舍各的、看起来算不平。
function parseFmt(text: string): number {
  const m = /^([0-9.]+)([kMB])?$/.exec(text);
  if (!m) return 0;
  const n = Number(m[1]);
  const unit = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'k' ? 1e3 : 1;
  return n * unit;
}

// 输入框上方那行「预估」悬停时的一句话：这笔钱覆盖的范围。
// 写成一行算式：主{主会话}+{条数}子{子会话}={合计}。
// 三个数都由账本算出来，不写死；合计拿显示值相加，
// 保证这张算式本身算得平。
// 「含子会话」关掉时，那个数只覆盖主会话，不能再写等号——会和面板合计对不上。
export function subsScopeText(
  includeSubs: boolean,
  childCount: number,
  mainTokens: number,
  subsTokens: number,
): string {
  const mainText = fmtM(mainTokens);
  const subsText = fmtM(subsTokens);
  if (!includeSubs) {
    return childCount > 0 ? `主${mainText}（不含${childCount}子）` : `主${mainText}`;
  }
  if (childCount <= 0) return `主${mainText}`;
  return `主${mainText}+${childCount}子${subsText}=${fmtM(parseFmt(mainText) + parseFmt(subsText))}`;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 一段（会话、模型、轮次）用过的 skill 与 MCP 工具，画成小标签。
// 只画这两样：宿主自带的那些工具（bash、read 之类）是噪音，不占位置。
// 颜色按含义固定：skill 一个色，MCP 工具一个色。
// 明细里的标签要全列出来：合计报了几个 skill、几个 MCP 工具，
// 明细里就该能一个一个对上，藏起来就又对不上了。
function toolTags(prefix: string, use: ToolUse | undefined): RenderNode[] {
  if (!use) return [];
  const out: RenderNode[] = [];
  for (const skill of use.skills) {
    out.push(Tag({ key: `${prefix}-skill-${skill}`, label: skill, tone: 'accent' }));
  }
  for (const mcp of use.mcps) {
    out.push(Tag({ key: `${prefix}-mcp-${mcp}`, label: mcp, tone: 'secondary' }));
  }
  return out;
}

// 按模型那几行位置有限：前面留几个，剩下分开写清楚是 skill 还是 MCP，
// 数字照样能对上。
function toolTagsBrief(prefix: string, use: ToolUse | undefined, max = 2): RenderNode[] {
  if (!use) return [];
  const out: RenderNode[] = [];
  const hiddenSkills = Math.max(0, use.skills.length - max);
  const hiddenMcps = Math.max(0, use.mcps.length - max);
  for (const skill of use.skills.slice(0, max)) {
    out.push(Tag({ key: `${prefix}-skill-${skill}`, label: skill, tone: 'accent' }));
  }
  for (const mcp of use.mcps.slice(0, max)) {
    out.push(Tag({ key: `${prefix}-mcp-${mcp}`, label: mcp, tone: 'secondary' }));
  }
  if (hiddenSkills > 0) {
    out.push(Tag({ key: `${prefix}-more-skill`, label: `等 ${hiddenSkills} 个 skill`, tone: 'tertiary' }));
  }
  if (hiddenMcps > 0) {
    out.push(Tag({ key: `${prefix}-more-mcp`, label: `等 ${hiddenMcps} 个 MCP`, tone: 'tertiary' }));
  }
  return out;
}

// 某一轮用过的 skill 与 MCP 工具。键是「会话 id|轮次 id」：
// 侧边对话的轮次 id 可能和主会话重名，带上会话 id 才认得清。
function turnTools(use: ToolUsage, row: TurnRow): ToolUse | undefined {
  return use.turns[`${row.sid ?? ''}|${row.turnId}`] ?? use.turns[row.turnId];
}

// 会话级的概览：一句话。
function toolSummary(use: ToolUse | undefined): string {
  if (!use) return '';
  const parts: string[] = [];
  if (use.skills.length > 0) parts.push(`${use.skills.length} 个 skill`);
  if (use.mcps.length > 0) parts.push(`${use.mcps.length} 个 MCP 工具`);
  return parts.join(' · ');
}

// 一个会话是闲时还是忙时：按 token 占比，哪一档过半就标哪一档，百分数是标出那一档的占比。
// 0 token 不标（返回 null）。纯函数，不碰 ctx。
export function tierMark(
  offPeakTokens: number,
  allTokens: number,
): { label: string; offpeak: boolean } | null {
  if (!(allTokens > 0)) return null;
  const share = Math.max(0, Math.min(1, offPeakTokens / allTokens));
  if (share > 0.5) return { label: `闲时 ${Math.round(share * 100)}%`, offpeak: true };
  return { label: `忙时 ${Math.round((1 - share) * 100)}%`, offpeak: false };
}

// 一组分档行的闲时 token 与全部 token（面板合计旁边那个标记用这份）。
// known：这一组行是不是服务端分过档的（每条都带布尔 offpeak）。
// 老版本存下来的 report 只有按模型的行、没有 offpeak，这时 known 为 false，不标闲/忙——
// 不然会把它当成「全是忙时」，报一个假标签。
export function tierTokens(rows: ModelRow[]): { offPeak: number; all: number; known: boolean } {
  let offPeak = 0;
  let all = 0;
  let known = rows.length > 0;
  for (const row of rows) {
    const tokens = row.input + row.output + row.cacheRead;
    all += tokens;
    if (typeof row.offpeak !== 'boolean') known = false;
    if (row.offpeak === true) offPeak += tokens;
  }
  return { offPeak, all, known };
}

// 悬浮气泡里的算式：逐行文本。纯函数，不碰 ctx。
export function estimateFormula(rows: ModelRow[]): { text: string; strong?: boolean }[] {
  const lines = breakdown(rows);
  const cost = estimate(rows);
  const out: { text: string; strong?: boolean }[] = [{ text: '预估怎么算的', strong: true }];
  for (const line of lines) {
    // 闲时那一行单独标出来；忙时行就是价目表上的原价，不另打标签。
    out.push({ text: line.offpeak ? `${line.model} · 闲时 ×0.5` : line.model, strong: true });
    const factor = line.offpeak ? ' × 0.5' : '';
    out.push({
      text: `输入 ${fmtM(line.input)} × ¥${line.price.input.toFixed(2)}${factor} = ¥${fmtMoney(line.inputCost)}`,
    });
    out.push({
      text: `输出 ${fmtM(line.output)} × ¥${line.price.output.toFixed(2)}${factor} = ¥${fmtMoney(line.outputCost)}`,
    });
    out.push({
      text: `缓存读 ${fmtM(line.cacheRead)} × ¥${line.price.cacheRead.toFixed(2)}${factor} = ¥${fmtMoney(line.cacheCost)}`,
    });
  }
  if (cost.unknown.length > 0) {
    out.push({ text: `没有公开单价：${cost.unknown.join('、')}` });
  }
  if (lines.length > 0) {
    out.push({ text: `合计 ¥${fmtMoney(cost.total)}`, strong: true });
  }
  out.push({ text: '单价：platform.minimax.cn/docs/pricing/overview（2026-12-31 取）' });
  out.push({ text: '闲时 ×0.5：MiniMax 每日 23:00–09:00；DeepSeek-Flash 非工作时段' });
  out.push({ text: '优先服务 1.5 倍、缓存写入不计' });
  out.push({ text: '按公开价折算的等价成本，不是账单' });
  return out;
}

// 账本读取器的返回 → 状态对象。纯函数，不碰 ctx。
function toReport(result: McpResult): Report {
  const text = result.content
    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  if (result.isError) throw new Error(text || '读取账本失败');
  const payload = JSON.parse(text);
  if (!payload?.ok) throw new Error(text || '读取账本失败');
  return {
    ...EMPTY,
    status: 'ready',
    total: payload.total,
    models: payload.models,
    modelsTree: payload.modelsTree ?? payload.models ?? [],
    // 老版本服务端没有分档：回落到按模型那份，offpeak 没标就按原价算。
    tiers: payload.tiers ?? payload.models ?? [],
    tiersTree: payload.tiersTree ?? payload.modelsTree ?? payload.models ?? [],
    turns: payload.turns,
    childTurns: payload.childTurns ?? [],
    turnCount: payload.turnCount ?? payload.turns?.length ?? 0,
    treeTurnCount: payload.treeTurnCount ?? 0,
    tree: payload.tree,
    tools: {
      session: payload.tools?.session ?? EMPTY_TOOL_USE,
      tree: payload.tools?.tree ?? EMPTY_TOOL_USE,
      turns: payload.tools?.turns ?? {},
      models: payload.tools?.models ?? {},
      modelsTree: payload.tools?.modelsTree ?? {},
    },
    round: { ...EMPTY.round, ...(payload.round ?? {}) },
  };
}

function parseReport(raw: string): Report {
  if (!raw) return EMPTY;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return EMPTY;
    // 老版本存下来的 report 可能缺 round 里的字段，兜底补齐，别让渲染炸。
    const round = { ...EMPTY.round, ...(parsed.round ?? {}) };
    return {
      ...EMPTY,
      ...parsed,
      tiers: parsed.tiers ?? parsed.models ?? [],
      tiersTree: parsed.tiersTree ?? parsed.modelsTree ?? parsed.models ?? [],
      round: { ...round, models: round.models ?? [] },
    };
  } catch {
    return EMPTY;
  }
}

// 同步报告：做成了什么、缺什么、怎么补。
type SyncReport = {
  ok: boolean;
  at: number;
  summary: string;
  steps: string[];
  problems: { code: string; text: string; detail: string; fix: string }[];
};

const EMPTY_SYNC: SyncReport = { ok: false, at: 0, summary: '', steps: [], problems: [] };

// 报告文本 → 报告。state 里存的就是这份 JSON 文本。
function readSync(raw: string): SyncReport {
  if (!raw) return EMPTY_SYNC;
  try {
    const payload = JSON.parse(raw);
    return {
      ok: Boolean(payload?.ok),
      at: Number(payload?.at ?? 0) || 0,
      summary: String(payload?.summary ?? ''),
      steps: Array.isArray(payload?.steps) ? payload.steps.map((step) => String(step)) : [],
      problems: Array.isArray(payload?.problems)
        ? payload.problems.map((problem) => ({
            code: String(problem?.code ?? ''),
            text: String(problem?.text ?? ''),
            detail: String(problem?.detail ?? ''),
            fix: String(problem?.fix ?? ''),
          }))
        : [],
    };
  } catch {
    return { ...EMPTY_SYNC, summary: raw };
  }
}

// git 服务给的同步结果 → 报告。
function toSync(result: McpResult): SyncReport {
  const text = result.content
    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  if (result.isError) return { ...EMPTY_SYNC, summary: text || '同步没做成' };
  return readSync(text);
}

// 常见疑问：账本读取器给的 Markdown 原文。
function faqText(result: McpResult): string {
  const text = result.content
    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  if (!text) return '';
  try {
    const payload = JSON.parse(text);
    if (payload?.ok === false) return '';
    return typeof payload?.markdown === 'string' ? payload.markdown : '';
  } catch {
    return '';
  }
}

// 常见疑问的正文：所有会话共用同一份（插件目录里的 faq.md），不是会话数据。
// 模块作用域跟着版本走（宿主按源码摘要建作用域），换版本就是新的一份，这里自然空掉，
// 下次打开原理页重读一遍，不会留着上一页的问答。
let faqCache = '';

// 收藏概要的备份：state 里读不到时用这份。渲染里不能写 state，只能放模块变量。
let favSummaryCache: Record<string, FavSummary> = {};

// 收藏：会话 id → 备注。真的那份存在 store 里，跨会话可见。
const FAVORITES_KEY = 'token-meter.favorites';

// 备忘录：一份自己的笔记，正文是 Markdown。存在 store 里，跨会话可见。
const MEMO_KEY = 'token-meter.memo';

// 收藏清单。store 里是数组，state 里是同一份的 JSON 文本。
function favEntries(value: unknown): FavEntry[] {
  let data: unknown = value;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(data)) return [];
  const out: FavEntry[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const sessionId = String(row.sessionId ?? '');
    if (!sessionId) continue;
    out.push({
      sessionId,
      note: String(row.note ?? ''),
      addedAt: Number(row.addedAt ?? 0) || 0,
    });
  }
  return out;
}

function favSummaryOf(row: Record<string, unknown>): FavSummary {
  return {
    sessionId: String(row.sessionId ?? ''),
    title: String(row.title ?? ''),
    calls: Number(row.calls ?? 0) || 0,
    input: Number(row.input ?? 0) || 0,
    output: Number(row.output ?? 0) || 0,
    cacheRead: Number(row.cacheRead ?? 0) || 0,
    offPeakTokens: Number(row.offPeakTokens ?? 0) || 0,
    allTokens: Number(row.allTokens ?? 0) || 0,
    turns: Number(row.turns ?? 0) || 0,
    children: Number(row.children ?? 0) || 0,
    firstAt: Number(row.firstAt ?? 0) || 0,
    lastAt: Number(row.lastAt ?? 0) || 0,
    updatedAt: Number(row.updatedAt ?? 0) || 0,
  };
}

// 概要表：会话 id → 概要。
function favSummaries(value: unknown): Record<string, FavSummary> {
  let data: unknown = value;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return {};
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out: Record<string, FavSummary> = {};
  for (const [sessionId, item] of Object.entries(data as Record<string, unknown>)) {
    if (!item || typeof item !== 'object') continue;
    out[sessionId] = { ...favSummaryOf(item as Record<string, unknown>), sessionId };
  }
  return out;
}

// 账本读取器给的概要 → 表。
function toSummaries(result: McpResult): Record<string, FavSummary> {
  const text = result.content
    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
  if (result.isError) throw new Error(text || '读取概要失败');
  const payload = JSON.parse(text);
  const list = Array.isArray(payload?.summaries) ? payload.summaries : [];
  const out: Record<string, FavSummary> = {};
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const summary = favSummaryOf(item as Record<string, unknown>);
    if (summary.sessionId) out[summary.sessionId] = summary;
  }
  return out;
}

// 描述草稿：会话 id → 正在写的那句话。
function favDrafts(value: unknown): Record<string, string> {
  let data: unknown = value;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return {};
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out: Record<string, string> = {};
  for (const [sessionId, item] of Object.entries(data as Record<string, unknown>)) {
    out[sessionId] = String(item ?? '');
  }
  return out;
}

// 收藏页里的时间：月-日 时:分。
function fmtStamp(ms: number): string {
  if (!ms) return '';
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 面板的三个页面：用量、原理、收藏。
type PageId = 'usage' | 'principle' | 'favorites';

// 页面导航栏。三个面板页都画这一行，点哪个跳到哪个。
// 宿主不允许把 ctx 传给别的函数，所以三个回调由各自的 hook 内部定义，这里只管画。
// 回调要写成 { onPress } 的样子：宿主的静态扫描只认直接挂在交互回调上的 state 写入。
// actions 是右端的按钮组（收藏、刷新、同步），不给就只有左边三个页签。
function navRow(opts: {
  active: PageId;
  usage: { onPress: () => void | Promise<void> };
  principle: { onPress: () => void | Promise<void> };
  favorites: { onPress: () => void | Promise<void> };
  actions?: RenderNode[];
}): RenderNode {
  return Box({
    key: 'page-nav',
    direction: 'row',
    align: 'center',
    justify: 'between',
    gap: '2',
    wrap: true,
    children: [
      Box({
        key: 'page-tabs',
        direction: 'row',
        align: 'center',
        gap: '2',
        children: [
          Button({
            key: 'page-usage',
            label: '本会话',
            size: 'lg',
            tone: opts.active === 'usage' ? 'primary' : 'secondary',
            variant: 'plain',
            onPress: opts.usage.onPress,
          }),
          Button({
            key: 'pane-principle',
            label: '原理',
            size: 'lg',
            tone: opts.active === 'principle' ? 'primary' : 'secondary',
            variant: 'plain',
            onPress: opts.principle.onPress,
          }),
          Button({
            key: 'pane-favorites',
            label: '收藏',
            size: 'lg',
            tone: opts.active === 'favorites' ? 'primary' : 'secondary',
            variant: 'plain',
            onPress: opts.favorites.onPress,
          }),
        ],
      }),
      ...(opts.actions
        ? [
            Box({
              key: 'page-actions',
              direction: 'row',
              align: 'center',
              gap: '2',
              children: opts.actions,
            }),
          ]
        : []),
    ],
  });
}

export const register: Register = (on) => {
  // 读取账本。四处读取各自内联：宿主不允许把 ctx 当值传给别的函数。
  // 失败时只写 error，保留上一次的好数据——偶尔一次限流不该把数字清空。
  on('session.start', async (ctx) => {
    const now = ctx.clock.now();
    if (now < rateLimitedUntil) {
      // 刚被限流，退避中。这一分钟里不读账本，但收藏照读（store 不占额度）。
    } else if (callsInLastMinute(now) >= MAX_CALLS_PER_MINUTE) {
      // 本会话一分钟读太多次了，这次不读。
    } else {
      callTimes.push(now);
      lastFetchAt = now;
      try {
        const result = await ctx.mcp.call('usage', 'report', { sessionId: ctx.session.id, turns: 50 });
        await ctx.state.set('report', JSON.stringify(toReport(result)));
        await ctx.state.set('error', '');
      } catch (error) {
        if (isRateLimited(error)) rateLimitedUntil = now + RATE_LIMIT_BACKOFF_MS;
        await ctx.state.set('error', message(error) || '读取账本失败');
      }
    }

    // 收藏清单从 store 读进来（store 是跨会话的）。读 store 不占额度。
    //
    // 概要与常见疑问都不在这里取。宿主换版本时会给所有会话重跑一遍「开始」，
    // 几十个会话一口气就是几十次调用，排在后面的会被限流挡掉——
    // 常见疑问就是这么没的（20:42 那次主会话就被挡了）。
    // 所以这里只留一次账本读取：概要在打开收藏页时取，常见疑问在打开原理页时取。
    const readFavs = async (): Promise<FavEntry[]> => {
      try {
        const raw = await ctx.store.get(FAVORITES_KEY);
        if (raw !== undefined) return favEntries(raw);
      } catch {
        // store 读不到就用本会话的镜像
      }
      return favEntries(ctx.state.get('favs'));
    };
    const list = await readFavs();
    await ctx.state.set('favs', JSON.stringify(list));
  });

  // 账本在每轮结束与压缩提交后落账；密集时按间隔与每分钟上限节流。
  on('session.measure', async (ctx) => {
    const now = ctx.clock.now();
    if (now < rateLimitedUntil) return;
    if (now - lastFetchAt < REFRESH_GAP_MS) return;
    if (callsInLastMinute(now) >= MAX_CALLS_PER_MINUTE) return;
    callTimes.push(now);
    lastFetchAt = now;
    try {
      const result = await ctx.mcp.call('usage', 'report', { sessionId: ctx.session.id, turns: 50 });
      await ctx.state.set('report', JSON.stringify(toReport(result)));
      await ctx.state.set('error', '');
    } catch (error) {
      if (isRateLimited(error)) rateLimitedUntil = now + RATE_LIMIT_BACKOFF_MS;
      await ctx.state.set('error', message(error) || '读取账本失败');
    }
  });

  // 根节点声明 width: '100%'，band 的排布层会把这行单独放一行，其余插件的按钮留在另一行。
  on('ui.render', { site: 'above-prompt' }, (ctx) => {
    const report = parseReport(ctx.state.get('report'));
    const { round } = report;

    const left: RenderNode[] = [];
    const error = ctx.state.get('error');
    const includeSubs = ctx.state.get('includeSubs');
    const scope = includeSubs ? round : round.root;
    // 这个会话收藏了没有：band 里的星标要显示成已收藏的样子。
    const faved = favEntries(ctx.state.get('favs')).some((f) => f.sessionId === ctx.session.id);

    if (report.status === 'ready') {
      // 上一次读取失败时保留数字，只标一个失败，数字不空。
      if (error) left.push(Tag({ label: '读取失败', tone: 'danger' }));
      if (scope.calls > 0) {
        left.push(
          Text({
            size: 'sm',
            tone: 'secondary',
            children: `输入${fmtM(scope.input)} 输出${fmtM(scope.output)} 缓存 ${fmtM(scope.cacheRead)}`,
          }),
        );
        // 预估金额：这个会话一共折成多少钱，与面板合计行同一个数，
        // 也跟「含子会话」开关走同一份数据。这行是总结，不展开算式，
        // 算式在面板里那个「预估」上悬停看。
        const sessionRows = includeSubs ? report.tiersTree : report.tiers;
        const sessionCost = estimate(sessionRows);
        const roundCostText =
          sessionRows.length === 0
            ? ''
            : sessionCost.total > 0
              ? `预估 ¥${fmtMoney(sessionCost.total)}`
              : '预估 无法估算';
        if (roundCostText) {
          // 悬在「预估」上的一句话：这笔钱覆盖的范围。
          // 算式在面板里那个「预估」上悬停看，这里只说范围。
          // token 口径跟面板合计行一样（主会话或整棵树的账本行），
          // 这样两处显示的数天生对得上。
          const childCount = Math.max(0, (report.tree?.sessions ?? 0) - 1);
          const treeTokens =
            (report.tree?.input ?? 0) + (report.tree?.output ?? 0) + (report.tree?.cacheRead ?? 0);
          const mainTokens =
            (report.total?.input ?? 0) + (report.total?.output ?? 0) + (report.total?.cacheRead ?? 0);
          const subsTokens = Math.max(0, treeTokens - mainTokens);
          const scopeTip = Box({
            position: 'absolute',
            bottom: '100%',
            left: 0,
            marginBottom: '1',
            // 定宽：不定宽的话，气泡会缩到触发词「预估 ¥xx」那么窄，
            // 一个字一个字地换行。260 是照着一行算式（约 230px）留一点余量定的，
            // 再宽右边就空出一大块。
            width: 260,
            maxWidth: 520,
            padding: '2',
            radius: 'sm',
            border: true,
            background: '#1f2023',
            display: 'none',
            hover: { display: 'flex' },
            direction: 'column',
            gap: '1',
            children: [
              Text({
                key: 'scope-line',
                size: 'sm',
                tone: '#f4f4f5',
                children: subsScopeText(includeSubs, childCount, mainTokens, subsTokens),
              }),
            ],
          });
          const estimateTrigger = Text({
            key: 'band-estimate',
            size: 'sm',
            weight: 'medium',
            tone: 'accent',
            children: roundCostText,
          });
          // 气泡建不起来时，「预估」照常显示，只是没有那句话。
          left.push(createPortal(scopeTip, estimateTrigger) ?? estimateTrigger);
        }
        // 这行只留四个字段：输入、输出、缓存、预估金额。模型名不在这儿显示，
        // 面板里「按模型」那几行有。
      } else {
        left.push(Text({ size: 'sm', tone: 'secondary', children: '本轮还没有消耗' }));
      }
    } else if (report.status === 'error') {
      left.push(Tag({ label: '读取失败', tone: 'danger' }));
      left.push(Text({ size: 'sm', tone: 'secondary', children: report.error || '点刷新重试' }));
    } else {
      left.push(Spinner({ label: '读取账本' }));
    }

    return Box({
      key: 'usage-row',
      direction: 'row',
      width: '100%',
      align: 'center',
      justify: 'between',
      gap: '2',
      children: [
        Box({
          key: 'usage-left',
          direction: 'row',
          align: 'center',
          gap: '2',
          wrap: true,
          children: left,
        }),
        Box({
          key: 'usage-right',
          direction: 'row',
          align: 'center',
          gap: '2',
          children: [
            Button({
              key: 'open',
              label: '明细',
              onPress: async () => {
                // 打开用量页时回到用量这一页：面板里可能还停在原理或收藏上。
                await ctx.state.set('page', 'usage');
                await ctx.ui.open({ id: 'usage', title: '本会话', focus: true });
              },
            }),
            Button({
              key: 'fav',
              // 收藏这颗星放在 band 里：band 一直在，面板里要滚到底才按得到的按钮挪到这里，
              // 随时能按。面板底部那条操作条因此撤掉。
              label: '',
              icon: 'star',
              tone: faved ? 'warning' : 'secondary',
              onPress: async () => {
                // 清单在 store 里（跨会话），读不到就用本会话的镜像。
                let list = favEntries(ctx.state.get('favs'));
                try {
                  const raw = await ctx.store.get(FAVORITES_KEY);
                  if (raw !== undefined) list = favEntries(raw);
                } catch {
                  // store 读不到就用本会话的镜像
                }
                const id = ctx.session.id;
                const has = list.some((f) => f.sessionId === id);
                const next = has
                  ? list.filter((f) => f.sessionId !== id)
                  : [...list, { sessionId: id, note: '', addedAt: ctx.clock.now() }];
                try {
                  await ctx.store.set(FAVORITES_KEY, next);
                } catch {
                  // store 写不了就只留在本会话
                }
                await ctx.state.set('favs', JSON.stringify(next));
                ctx.ui.invalidate();
                await ctx.ui.toast(has ? '已取消收藏' : '已收藏');
              },
            }),
            Button({
              key: 'refresh',
              // 只留图标，不留字；和左边那颗星一样用默认样式，
              // 这样两个图标按钮都是同样的圆角小方块。
              // 宿主渲染图标按钮时，图标后面永远跟着一个空标签，
              // 两者之间有 4px 间距，所以图标会比方块中心偏左一点点，这是 API 下的极限。
              label: '',
              icon: 'refresh',
              onPress: async () => {
                const now = ctx.clock.now();
                if (now < rateLimitedUntil) {
                  await ctx.ui.toast('刚被限流，等一分钟再按刷新');
                  return;
                }
                callTimes.push(now);
                lastFetchAt = now;
                let failed = '';
                try {
                  const result = await ctx.mcp.call('usage', 'report', {
                    sessionId: ctx.session.id,
                    turns: 50,
                  });
                  await ctx.state.set('report', JSON.stringify(toReport(result)));
                  await ctx.state.set('error', '');
                } catch (error) {
                  failed = message(error) || '读取账本失败';
                  if (isRateLimited(error)) rateLimitedUntil = now + RATE_LIMIT_BACKOFF_MS;
                  await ctx.state.set('error', failed);
                }
                await ctx.ui.toast(failed ? `读取失败：${failed}` : '已刷新');
              },
            }),
          ],
        }),
      ],
    });
  });

  on('ui.render', { site: 'pane', id: 'usage' }, async (ctx, _e, next) => {
    const report = parseReport(ctx.state.get('report'));
    const { total, models, turns, tree, round, turnCount } = report;
    const error = ctx.state.get('error');
    const faved = favEntries(ctx.state.get('favs')).some((f) => f.sessionId === ctx.session.id);
    // 「含子会话」开关：子代理与侧边对话的消耗算不算进来。
    const includeSubs = ctx.state.get('includeSubs');
    const scope = includeSubs ? round : round.root;
    const sessionTotal = includeSubs ? tree : total;
    const childCount = Math.max(0, (tree.sessions ?? 0) - 1);
    // 上一次同步的结果：做成了什么、还缺什么。带同步按钮才有。
    const syncReport = readSync(ctx.state.get('syncReport'));
    const used = scope.input + scope.output + scope.cacheRead;
    const all = sessionTotal.input + sessionTotal.output + sessionTotal.cacheRead;
    const share = all > 0 ? Math.min(1, used / all) : 0;
    // 合计那行右边的工具概览：开着「含子会话」就连子会话一起算。
    const toolSummaryText = toolSummary(includeSubs ? report.tools.tree : report.tools.session);

    // 合计那行末尾的「预估」：按公开 API 单价把这一摊 token 折成钱。
    // 跟「含子会话」开关走同一份按模型数据：开着就含子会话。
    // 用「模型 × 闲/忙」分档算：闲时那一档 ×0.5，跟按模型那份同一批账本行。
    const costRows = includeSubs ? report.tiersTree : report.tiers;
    const cost = estimate(costRows);
    const costTokens = costRows.reduce((sum, row) => sum + row.input + row.output + row.cacheRead, 0);
    // 这个会话（跟「含子会话」开关同一份数据）偏闲还是偏忙：按 token 占比，过半定档。
    const tierTotals = tierTokens(costRows);
    const sessionTier = tierTotals.known ? tierMark(tierTotals.offPeak, tierTotals.all) : null;
    // 一个模型都没有公开单价时，不写「¥0.00」——那读起来像这次会话没花钱，
    // 其实是算不出来。
    const costText =
      costRows.length === 0
        ? ''
        : cost.total > 0
          ? `预估 ¥${fmtMoney(cost.total)}`
          : costTokens > 0
            ? `预估 无法估算（${cost.unknown.length} 个模型没有公开单价）`
            : '预估 ¥0.00';
    // 算出了一部分、还有模型没有单价的，这时才补一句说明。
    const costNote =
      cost.total > 0 && cost.unknown.length > 0
        ? `${cost.unknown.length} 个模型没有公开单价，未计入`
        : '';

    // 悬在「预估」上的气泡：把这笔钱逐项算出来。
    const formulaLines: RenderNode[] = estimateFormula(costRows).map((line, i) =>
      Text({
        key: `formula-${i}`,
        size: 'sm',
        weight: line.strong ? 'medium' : 'default',
        tone: line.strong ? '#f4f4f5' : '#a1a1aa',
        children: line.text,
      }),
    );
    // 气泡要盖住底下的字，所以给个不透明的底色。
    // 「预估」在行的右端，气泡往左展开，不越过面板右边。
    const formulaTip = Box({
      position: 'absolute',
      bottom: '100%',
      right: 0,
      marginBottom: '1',
      // 定宽：不定宽的话，气泡会缩到触发词「预估 ¥xx」那么窄，
      // 一行算式断成好几截。
      width: 420,
      maxWidth: 520,
      padding: '2',
      radius: 'sm',
      border: true,
      background: '#1f2023',
      display: 'none',
      hover: { display: 'flex' },
      direction: 'column',
      gap: '1',
      children: formulaLines,
    });
    const estimateTrigger = Text({
      size: 'sm',
      weight: 'medium',
      tone: 'accent',
      children: costText,
    });

    // 按模型各行跟着「含子会话」开关走：开着时算上子会话，各行加起来正好等于合计。
    const modelTools = includeSubs ? report.tools.modelsTree : report.tools.models;
    const modelRows: RenderNode[] = (includeSubs ? report.modelsTree : models).map((row) =>
      Box({
        key: `m-${row.model}`,
        direction: 'row',
        align: 'center',
        justify: 'between',
        gap: '2',
        padding: '2',
        radius: 'sm',
        children: [
          // 模型名后面跟着这一行用过哪些 skill、哪些 MCP 工具。
          Box({
            direction: 'row',
            align: 'center',
            gap: '1',
            wrap: true,
            children: [
              Text({ size: 'base', truncate: true, children: shortModel(row.model) }),
              ...toolTagsBrief(`m-${row.model}`, modelTools[row.model]),
            ],
          }),
          Text({
            size: 'base',
            weight: 'semibold',
            children: `输入${fmtM(row.input)} 输出${fmtM(row.output)} 缓存 ${fmtM(row.cacheRead)} · ${row.calls} 次调用`,
          }),
        ],
      }),
    );

    // 一轮 = 一次发言。上面是发言原文（一行，鼠标悬停看全文），下面是这一轮的模型与用量。
    // 主会话的轮次与侧边对话的轮次用同一个画法，只是键要带上会话 id 才不重名。
    const turnRow = (row: TurnRow): RenderNode => {
      const model = shortModel(row.model);
      const isDefault = isDefaultModel(ctx.session.model ?? '', row.model);
      // 本轮那一行跟着「含子会话」开关走；其余轮次只算自己那个会话。
      const isRound = row.turnId === round.turnId;
      const input = isRound ? scope.input : row.input;
      const output = isRound ? scope.output : row.output;
      const cacheRead = isRound ? scope.cacheRead : row.cacheRead;
      const calls = isRound ? scope.calls : row.calls;
      const key = `t-${row.sid ?? ''}-${row.turnId}`;

      const headline = `${row.time} · ${row.userText || row.turnId.slice(0, 8)}`;
      const trigger = Text({
        size: 'sm',
        tone: 'secondary',
        truncate: true,
        children: headline,
      });
      // 气泡要盖住底下的字，所以给个不透明的底色。
      const tip = Box({
        position: 'absolute',
        bottom: '100%',
        left: 0,
        marginBottom: '1',
        // 定宽：不定宽的话，气泡会缩到触发词（那行发言摘要）那么窄。
        width: 380,
        maxWidth: 520,
        padding: '2',
        radius: 'sm',
        border: true,
        background: '#1f2023',
        display: 'none',
        hover: { display: 'flex' },
        children: [Text({ size: 'sm', tone: '#f4f4f5', children: row.userText })],
      });

      return Box({
        key,
        direction: 'column',
        gap: '1',
        padding: '2',
        radius: 'sm',
        children: [
          // 悬停气泡建不起来时，就把原文整个显示出来。
          createPortal(tip, trigger) ??
            Text({ size: 'sm', tone: 'secondary', children: headline }),
          Box({
            key: `${key}-usage`,
            direction: 'row',
            align: 'center',
            justify: 'between',
            children: [
              Box({
                direction: 'row',
                align: 'center',
                gap: '2',
                wrap: true,
                children: [
                  Text({ size: 'sm', children: model }),
                  ...(isDefault ? [Text({ size: 'sm', tone: 'secondary', children: 'default' })] : []),
                  ...(isRound ? [Tag({ label: '本轮' })] : []),
                  // 这一轮用过哪些 skill、哪些 MCP 工具。名字全列出来，
                  // 合计报的数字才在明细里对得上。
                  ...toolTags(key, turnTools(report.tools, row)),
                ],
              }),
              Text({
                size: 'base',
                weight: 'semibold',
                children: `输入${fmtM(input)} 输出${fmtM(output)} 缓存 ${fmtM(cacheRead)} · ${calls} 次调用`,
              }),
            ],
          }),
        ],
      });
    };

    const turnRows: RenderNode[] = turns.map((row) => turnRow(row));

    // 明细只列主会话的轮次。侧边对话与子代理不逐条列出来，
    // 它们的消耗只汇总进合计、按模型与本轮。
    const childTurnCount = report.childTurns.length;

    // 轮次列不全时说清楚：列了多少，子会话的轮次去了哪儿。
    const noteLines: string[] = [];
    if (turnCount > turns.length) {
      noteLines.push(`本会话共 ${turnCount} 次发言，这里只列最近 ${turns.length} 次`);
    }
    if (includeSubs && childTurnCount > 0) {
      noteLines.push(
        `子会话的 ${childTurnCount} 次发言只计入合计与按模型，不在明细里逐条列出`,
      );
      noteLines.push('所以合计里的 skill 与 MCP 数量，比明细里看得见的更多');
    }

    // 备忘录：一份自己的笔记，正文是 Markdown。store 里那份是准的。
    let memo = String(ctx.state.get('memo') ?? '');
    try {
      const raw = await ctx.store.get(MEMO_KEY);
      if (typeof raw === 'string') memo = raw;
    } catch {
      // store 读不到就用本会话的镜像
    }
    const memoDraft = String(ctx.state.get('memoDraft') ?? '');
    const memoEditing = String(ctx.state.get('memoEdit') ?? '') === '1';

    const body: RenderNode[] = [];

    // 备忘录模块：写在合计上面。
    body.push(
      Box({
        key: 'memo',
        direction: 'column',
        border: true,
        radius: 'md',
        padding: '4',
        gap: '3',
        children: [
          Box({
            direction: 'row',
            align: 'center',
            justify: 'between',
            gap: '2',
            children: [
              Text({ size: 'sm', weight: 'medium', children: '备忘录' }),
              ...(memoEditing
                ? []
                : [
                    Button({
                      key: 'memo-edit',
                      label: memo.trim() ? '编辑' : '写一条',
                      icon: 'edit',
                      variant: 'plain',
                      onPress: async () => {
                        await ctx.state.set('memoDraft', memo);
                        await ctx.state.set('memoEdit', '1');
                      },
                    }),
                  ]),
            ],
          }),
          ...(memoEditing
            ? [
                Input({
                  key: 'memo-input',
                  rows: 4,
                  value: memoDraft,
                  placeholder: '写点备忘，支持 Markdown…',
                  submitLabel: '保存',
                  onInput: async (value: string) => {
                    await ctx.state.set('memoDraft', value);
                  },
                  onSubmit: async (value: string) => {
                    try {
                      await ctx.store.set(MEMO_KEY, value);
                    } catch {
                      // store 写不了就只留在本会话
                    }
                    await ctx.state.set('memo', value);
                    await ctx.state.set('memoDraft', '');
                    await ctx.state.set('memoEdit', '');
                    await ctx.ui.toast('已保存');
                  },
                }),
              ]
            : memo.trim()
              ? [Markdown({ key: 'memo-body', text: memo })]
              : [Text({ size: 'sm', tone: 'secondary', children: '还没有备忘。' })]),
        ],
      }),
    );

    if (report.status === 'error') {
      body.push(Tag({ label: '读取失败', tone: 'danger' }));
      body.push(Text({ size: 'base', children: report.error || '点刷新重试' }));
    } else if (report.status !== 'ready') {
      body.push(Text({ size: 'base', tone: 'secondary', children: '读取中…' }));
    } else {
      if (error) body.push(Tag({ label: `读取失败：${error}`, tone: 'danger' }));
      body.push(
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Box({
              direction: 'column',
              gap: '2',
              children: [
                Box({
                  direction: 'row',
                  align: 'center',
                  gap: '2',
                  wrap: true,
                  children: [
                    Text({
                      size: 'sm',
                      weight: 'medium',
                      children: `合计（${ctx.session.id}${
                        includeSubs && childCount > 0 ? ` + ${childCount} 个子会话` : ''
                      }）`,
                    }),
                  ],
                }),
                Box({
                  direction: 'row',
                  align: 'center',
                  gap: '2',
                  wrap: true,
                  children: [
                    Text({
                      size: 'base',
                      weight: 'semibold',
                      children: `输入${fmtM(sessionTotal.input)} 输出${fmtM(sessionTotal.output)} 缓存读 ${fmtM(sessionTotal.cacheRead)} · ${sessionTotal.calls} 次调用`,
                    }),
                    // 这个会话（开着子会话就算上子会话）用过多少工具、几个 skill。
                    ...(toolSummaryText
                      ? [Text({ size: 'sm', tone: 'secondary', children: toolSummaryText })]
                      : []),
                    // 闲时还是忙时：按 token 占比过半定档，百分数是这一档的占比。
                    ...(sessionTier
                      ? [
                          Tag({
                            key: 'session-tier',
                            label: sessionTier.label,
                            tone: sessionTier.offpeak ? 'accent' : 'secondary',
                          }),
                        ]
                      : []),
                    // 折成钱：按公开 API 单价算的等价成本，不是账单。
                    // 悬上去看逐项算式。
                    ...(costText
                      ? [createPortal(formulaTip, estimateTrigger) ?? estimateTrigger]
                      : []),
                    // 官方价目表里没有的模型，这部分钱没算进去。
                    ...(costNote
                      ? [
                          Text({
                            size: 'sm',
                            tone: 'secondary',
                            children: costNote,
                          }),
                        ]
                      : []),
                  ],
                }),
              ],
            }),
            Box({
              direction: 'row',
              align: 'center',
              justify: 'between',
              children: [
                Switch({
                  key: 'include-subs',
                  checked: includeSubs,
                  label: '含子会话',
                  onChange: async (checked: boolean) => {
                    await ctx.state.set('includeSubs', checked);
                  },
                }),
                Progress({
                  label: '本轮占本会话',
                  value: share,
                  max: 1,
                  valueText: `${Math.round(share * 100)}%`,
                }),
              ],
            }),
            Text({
              size: 'sm',
              tone: 'secondary',
              children:
                childCount > 0
                  ? includeSubs
                    ? `已计入 ${childCount} 个子会话（子代理与侧边对话）`
                    : `未计入 ${childCount} 个子会话：输入${fmtM(tree.input)} 输出${fmtM(tree.output)} 缓存 ${fmtM(tree.cacheRead)}`
                  : '本会话没有子会话',
            }),
            Text({
              size: 'sm',
              tone: 'secondary',
              children: '顾问模型的消耗不入账本；正在生成的这条回复，生成完才算进来。',
            }),
            Text({ size: 'sm', tone: 'secondary', children: '按模型' }),
            ...modelRows,
          ],
        }),
      );
      body.push(
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Box({
              direction: 'row',
              align: 'center',
              justify: 'between',
              children: [
                Text({
                  size: 'sm',
                  weight: 'medium',
                  children: `明细（主会话 ${turns.length} 次）`,
                }),
              ],
            }),
            ...noteLines.map((line, i) =>
              Text({
                key: `note-${i}`,
                size: 'sm',
                tone: 'secondary',
                children: line,
              }),
            ),
            ...(round.sessions > 1
              ? [
                  Text({
                    size: 'sm',
                    tone: 'secondary',
                    children: `标「本轮」的那行含 ${round.sessions - 1} 个子会话的消耗`,
                  }),
                ]
              : []),
            ...(turnRows.length > 0
              ? turnRows
              : [Text({ size: 'sm', tone: 'secondary', children: '还没有轮次记录' })]),
          ],
        }),
      );
    }

    // 当前画哪一页：用量 / 原理 / 收藏。
    // 实测：宿主在面板里点按钮时不一定肯把标签页切过去（从 band 里的「明细」点就会切），
    // 所以自己记一份当前页，点哪个画哪个，切换一定生效；
    // 同时仍然请宿主切到对应的标签页，宿主肯切就切到独立页。
    const rawPage = String(ctx.state.get('page') ?? 'usage');
    const page = rawPage === 'principle' || rawPage === 'favorites' ? rawPage : 'usage';

    // 常见疑问的正文按需读：读过一次存在模块变量里，这一页和别的会话都复用。
    let faq = faqCache;
    if (!faq) {
      try {
        const res = await ctx.mcp.call('usage', 'faq', {});
        const text = faqText(res);
        if (text) {
          faq = text;
          faqCache = text;
        }
      } catch {
        // 读不到就少这一段。
      }
    }

    // 原理的内容：面板里直接显示时用这一份。
    const principleNodes = (): RenderNode[] => [
      Text({
        size: 'sm',
        tone: 'secondary',
        children:
          '只读本机账本，不做估算。一轮 = 一次发言；「本轮」从用户最后一次发言起算。输入是本轮新增的内容，输出是模型的回答，缓存读是重读已有上下文的那部分——三项都是实际消耗的 token。这个扩展自己不调模型，打开它不消耗 token。',
      }),
      Svg({ source: FLOW_SVG, alt: '扩展机制流程图', width: 760, height: 250 }),
      Markdown({ text: PRINCIPLE }),
      Code({ source: BOUNDARY_SQL, wrap: true }),
      ...(faq ? [Markdown({ text: faq })] : []),
    ];

    // 收藏的数字还没读到就取一次。渲染里不能写 state，结果放模块变量。
    let favSummaryMap = favSummaries(ctx.state.get('favSummary'));
    const favList = favEntries(ctx.state.get('favs'));
    if (favList.length > 0 && Object.keys(favSummaryMap).length === 0) {
      if (Object.keys(favSummaryCache).length > 0) {
        favSummaryMap = favSummaryCache;
      } else {
        try {
          const res = await ctx.mcp.call('usage', 'summaries', {
            sessionIds: favList.map((f) => f.sessionId),
          });
          favSummaryMap = toSummaries(res);
          favSummaryCache = favSummaryMap;
        } catch {
          // 读不到就留着空，页面上写「还没读到用量」。
        }
      }
    }

    // 收藏的内容：面板里直接显示时用这一份。
    const favoritesNodes = (): RenderNode[] => {
      const list = favEntries(ctx.state.get('favs'));
      const summaries = favSummaryMap;
      const drafts = favDrafts(ctx.state.get('favDraft'));
      if (list.length === 0) {
        return [
          Text({
            size: 'sm',
            tone: 'secondary',
            children: '还没有收藏的会话。用底栏那颗星标点一下就收藏。',
          }),
        ];
      }
      return list.map((fav) => {
        const s = summaries[fav.sessionId];
        return Box({
          key: `fav-${fav.sessionId}`,
          direction: 'column',
          gap: '2',
          padding: '3',
          radius: 'sm',
          border: true,
          children: [
            Box({
              direction: 'row',
              align: 'center',
              justify: 'between',
              gap: '2',
              children: [
                Text({
                  size: 'base',
                  weight: 'medium',
                  truncate: true,
                  children: s?.title || '没有标题的会话',
                }),
                Button({
                  key: `fav-remove-${fav.sessionId}`,
                  label: '取消收藏',
                  icon: 'trash',
                  variant: 'plain',
                  tone: 'danger',
                  onPress: async () => {
                    // 以 store 为准，读不到就用本页看到的清单。
                    let current = list;
                    try {
                      const raw = await ctx.store.get(FAVORITES_KEY);
                      if (raw !== undefined) current = favEntries(raw);
                    } catch {
                      // store 读不到就用本页看到的清单
                    }
                    const next = current.filter((f) => f.sessionId !== fav.sessionId);
                    try {
                      await ctx.store.set(FAVORITES_KEY, next);
                    } catch {
                      // store 写不了就只留在本会话
                    }
                    await ctx.state.set('favs', JSON.stringify(next));
                    ctx.ui.invalidate();
                    await ctx.ui.toast('已取消收藏');
                  },
                }),
              ],
            }),
            Text({ size: 'sm', mono: true, tone: 'secondary', children: fav.sessionId }),
            Text({
              size: 'sm',
              children: s
                ? `输入${fmtM(s.input)} 输出${fmtM(s.output)} 缓存 ${fmtM(s.cacheRead)} · ${s.calls} 次调用 · ${s.turns} 轮`
                : '还没读到用量',
            }),
            Input({
              key: `fav-note-${fav.sessionId}`,
              value: drafts[fav.sessionId] ?? fav.note,
              placeholder: '写点说明…',
              submitLabel: '保存',
              onInput: async (value: string) => {
                const d = favDrafts(ctx.state.get('favDraft'));
                d[fav.sessionId] = value;
                await ctx.state.set('favDraft', JSON.stringify(d));
              },
              onSubmit: async (value: string) => {
                // 以 store 为准，读不到就用本页看到的清单。
                let current = list;
                try {
                  const raw = await ctx.store.get(FAVORITES_KEY);
                  if (raw !== undefined) current = favEntries(raw);
                } catch {
                  // store 读不到就用本页看到的清单
                }
                const next = current.map((f) =>
                  f.sessionId === fav.sessionId ? { ...f, note: value } : f,
                );
                try {
                  await ctx.store.set(FAVORITES_KEY, next);
                } catch {
                  // store 写不了就只留在本会话
                }
                await ctx.state.set('favs', JSON.stringify(next));
                const d = favDrafts(ctx.state.get('favDraft'));
                delete d[fav.sessionId];
                await ctx.state.set('favDraft', JSON.stringify(d));
                await ctx.ui.toast('描述已保存');
              },
            }),
          ],
        });
      });
    };

    // 右端的按钮组：收藏、刷新、同步。以前贴在面板底部，现在跟页签同一行。
    const actions: RenderNode[] = [
      Button({
        key: 'fav-toggle',
        label: faved ? '已收藏' : '收藏',
        icon: 'star',
        variant: 'plain',
        tone: faved ? 'warning' : 'secondary',
        onPress: async () => {
          // 清单在 store 里（跨会话），读不到就用本会话的镜像。
          let list = favEntries(ctx.state.get('favs'));
          try {
            const raw = await ctx.store.get(FAVORITES_KEY);
            if (raw !== undefined) list = favEntries(raw);
          } catch {
            // store 读不到就用本会话的镜像
          }
          const id = ctx.session.id;
          const has = list.some((f) => f.sessionId === id);
          const next = has
            ? list.filter((f) => f.sessionId !== id)
            : [...list, { sessionId: id, note: '', addedAt: ctx.clock.now() }];
          try {
            await ctx.store.set(FAVORITES_KEY, next);
          } catch {
            // store 写不了就只留在本会话
          }
          await ctx.state.set('favs', JSON.stringify(next));
          ctx.ui.invalidate();
          await ctx.ui.toast(has ? '已取消收藏' : '已收藏');
        },
      }),
      Button({
        key: 'pane-refresh',
        label: '刷新',
        icon: 'refresh',
        variant: 'plain',
        onPress: async () => {
          const now = ctx.clock.now();
          callTimes.push(now);
          lastFetchAt = now;
          let failed = '';
          try {
            const result = await ctx.mcp.call('usage', 'report', {
              sessionId: ctx.session.id,
              turns: 50,
            });
            await ctx.state.set('report', JSON.stringify(toReport(result)));
            await ctx.state.set('error', '');
          } catch (error) {
            failed = message(error) || '读取账本失败';
            await ctx.state.set('error', failed);
          }
          await ctx.ui.toast(failed ? `读取失败：${failed}` : '已刷新');
        },
      }),
      Button({
        key: 'pane-sync',
        label: '同步',
        icon: 'branch',
        variant: 'plain',
        onPress: async () => {
          // 同步：提交本地改动、取回远端新提交、推上去。
          // 扩展层跑不了命令，git 服务是插件里那个 Node 进程干的活。
          // 先在面板上写一句「同步中…」：连远端慢的时候要等好几秒，
          // 没有这句，用户会以为按钮没按到，又按一次。
          await ctx.state.set(
            'syncReport',
            JSON.stringify({ ok: false, at: 0, summary: '同步中…', steps: [], problems: [] }),
          );
          let report: SyncReport;
          try {
            const result = await ctx.mcp.call('git', 'sync', {});
            report = toSync(result);
          } catch (error) {
            report = { ...EMPTY_SYNC, summary: `同步没做成：${message(error)}` };
          }
          await ctx.state.set('syncReport', JSON.stringify(report));
          await ctx.ui.toast(report.summary);
        },
      }),
    ];

    // 页面导航栏：点哪个跳到哪个。
    // 宿主有时不肯把标签页切过去（面板正显示的是别的会话时就会这样），
    // 所以用量页自己记一份当前页，点哪个页内就换哪个内容，切换一定生效；
    // 同时仍然请宿主切到对应的标签页，宿主肯切就切到独立页。
    const nav = navRow({
      active: page,
      actions,
      usage: {
        onPress: async () => {
          await ctx.state.set('page', 'usage');
          await ctx.ui.open({ id: 'usage', title: '本会话', focus: true });
        },
      },
      principle: {
        onPress: async () => {
          await ctx.state.set('page', 'principle');
          await ctx.ui.open({ id: 'usage-principle', title: '原理', focus: true });
        },
      },
      favorites: {
        onPress: async () => {
          // 打开前取一次收藏清单与概要，页面上的数字才是新的。
          let list = favEntries(ctx.state.get('favs'));
          try {
            const raw = await ctx.store.get(FAVORITES_KEY);
            if (raw !== undefined) list = favEntries(raw);
          } catch {
            // store 读不到就用本会话的镜像
          }
          await ctx.state.set('favs', JSON.stringify(list));
          const ids = list.map((f) => f.sessionId);
          if (ids.length > 0) {
            const at = ctx.clock.now();
            if (callsInLastMinute(at) < MAX_CALLS_PER_MINUTE) {
              callTimes.push(at);
              try {
                const res = await ctx.mcp.call('usage', 'summaries', { sessionIds: ids });
                await ctx.state.set('favSummary', JSON.stringify(toSummaries(res)));
              } catch {
                // 概要读不到就留着上一次的
              }
            }
          }
          await ctx.state.set('page', 'favorites');
          await ctx.ui.open({ id: 'usage-favorites', title: '收藏', focus: true });
        },
      },
    });

    return Box({
      direction: 'column',
      gap: '4',
      children: [
        // 页面导航栏：本会话 / 原理 / 收藏，点哪个换哪个；右端是收藏、刷新、同步。
        nav,
        // 上一次同步的结果：做成了什么、还缺什么、怎么补。
        ...(syncReport.summary
          ? [
              Box({
                key: 'sync-report',
                direction: 'column',
                gap: '1',
                padding: '2',
                radius: 'sm',
                border: true,
                children: [
                  Text({
                    size: 'sm',
                    children: `上次同步${syncReport.at ? `（${fmtStamp(syncReport.at)}）` : ''}：${syncReport.summary}`,
                  }),
                  ...syncReport.problems.map((problem) =>
                    Text({
                      key: `sync-problem-${problem.code}`,
                      size: 'sm',
                      tone: 'danger',
                      children: problem.fix
                        ? `${problem.text}：${problem.fix}`
                        : problem.detail
                          ? `${problem.text}：${problem.detail.split('\n')[0]}`
                          : problem.text,
                    }),
                  ),
                ],
              }),
            ]
          : []),
        ...(page === 'principle'
          ? principleNodes()
          : page === 'favorites'
            ? favoritesNodes()
            : body),
        await next(),
      ],
    });
  });

  // 「原理」单独一页：把每一项的来龙去脉摊开讲。
  on('ui.render', { site: 'pane', id: 'usage-principle' }, async (ctx, _e, next) => {
    // 常见疑问的正文按需读：打开这一页才读，读过就存着给别的会话复用。
    // 渲染里不能写 state，所以读到的结果只放模块变量。
    let faq = faqCache;
    if (!faq) {
      try {
        const res = await ctx.mcp.call('usage', 'faq', {});
        const text = faqText(res);
        if (text) {
          faq = text;
          faqCache = text;
        }
      } catch {
        // 读不到就留空，下面显示提示。
      }
    }

    // 页面导航栏：三个页面都有这一行，点哪个跳到哪个。
    // 宿主有时不肯把标签页切过去（你在输入框里打字、窗口在后台、或者有弹窗时就会这样），
    // 所以这里先记一份当前页，同时请宿主切到对应的标签页，宿主肯切就切过去。
    const nav = navRow({
      active: 'principle',
      usage: {
        onPress: async () => {
          await ctx.state.set('page', 'usage');
          await ctx.ui.open({ id: 'usage', title: '本会话', focus: true });
        },
      },
      principle: {
        onPress: async () => {
          await ctx.state.set('page', 'principle');
          await ctx.ui.open({ id: 'usage-principle', title: '原理', focus: true });
        },
      },
      favorites: {
        onPress: async () => {
          await ctx.state.set('page', 'favorites');
          await ctx.ui.open({ id: 'usage-favorites', title: '收藏', focus: true });
        },
      },
    });

    return Box({
      direction: 'column',
      gap: '4',
      children: [
        nav,
        Text({
          size: 'sm',
          tone: 'secondary',
          children:
            '只读本机账本，不做估算。一轮 = 一次发言；「本轮」从用户最后一次发言起算。输入是本轮新增的内容，输出是模型的回答，缓存读是重读已有上下文的那部分——三项都是实际消耗的 token。这个扩展自己不调模型，打开它不消耗 token。',
        }),
        Svg({ source: FLOW_SVG, alt: '扩展机制流程图', width: 760, height: 250 }),
        Markdown({ text: PRINCIPLE }),
        Code({ source: BOUNDARY_SQL, wrap: true }),
        Box({
          direction: 'column',
          border: true,
          radius: 'md',
          padding: '4',
          gap: '3',
          children: [
            Box({
              direction: 'row',
              align: 'center',
              justify: 'between',
              children: [
                Text({ size: 'sm', weight: 'medium', children: '常见疑问' }),
                Button({
                  key: 'faq-refresh',
                  label: '重新读',
                  icon: 'refresh',
                  variant: 'plain',
                  onPress: async () => {
                    let failed = '';
                    try {
                      const res = await ctx.mcp.call('usage', 'faq', {});
                      const text = faqText(res);
                      if (text) {
                        // 正文存在模块变量里（渲染里不能写 state），写完让这一页重画。
                        faqCache = text;
                        ctx.ui.invalidate();
                      } else {
                        // 读空了不算成功，保留原来的内容。
                        failed = 'faq.md 没读到内容';
                      }
                    } catch (error) {
                      failed = message(error) || '读取失败';
                    }
                    await ctx.ui.toast(failed ? `读取失败：${failed}` : '已重新读');
                  },
                }),
              ],
            }),
            ...(faq
              ? [Markdown({ text: faq })]
              : [
                  Text({
                    size: 'sm',
                    tone: 'secondary',
                    children:
                      '没读到 faq.md：插件目录里可能没有这个文件，也可能刚才被宿主限流挡了。点「重新读」再试一次。',
                  }),
                ]),
          ],
        }),
        await next(),
      ],
    });
  });

  // 「收藏」单独一页：所有收藏过的会话，每个会话能写一句说明。
  on('ui.render', { site: 'pane', id: 'usage-favorites' }, async (ctx, _e, next) => {
    // 清单在 store 里，渲染时读它（读可以，写不行）。
    let list: FavEntry[] = [];
    try {
      const raw = await ctx.store.get(FAVORITES_KEY);
      list = raw === undefined ? favEntries(ctx.state.get('favs')) : favEntries(raw);
    } catch {
      list = favEntries(ctx.state.get('favs'));
    }
    let summaries = favSummaries(ctx.state.get('favSummary'));
    // 这一页的数字还没读到就取一次。渲染里不能写 state，结果放模块变量。
    if (list.length > 0 && Object.keys(summaries).length === 0) {
      if (Object.keys(favSummaryCache).length > 0) {
        summaries = favSummaryCache;
      } else {
        try {
          const res = await ctx.mcp.call('usage', 'summaries', {
            sessionIds: list.map((f) => f.sessionId),
          });
          summaries = toSummaries(res);
          favSummaryCache = summaries;
        } catch {
          // 读不到就留着空，页面上写「还没读到用量」。
        }
      }
    }

    const drafts = favDrafts(ctx.state.get('favDraft'));

    const cards: RenderNode[] = list.map((fav) => {
      const s = summaries[fav.sessionId];
      // 这个收藏的会话偏闲还是偏忙：概要里带了这个会话自己的闲时 token 与全部 token。
      const tierTag = s ? tierMark(s.offPeakTokens, s.allTokens) : null;
      return Box({
        key: `fav-${fav.sessionId}`,
        direction: 'column',
        gap: '2',
        padding: '3',
        radius: 'sm',
        border: true,
        children: [
          Box({
            direction: 'row',
            align: 'center',
            justify: 'between',
            gap: '2',
            children: [
              Text({
                size: 'base',
                weight: 'medium',
                truncate: true,
                children: s?.title || '没有标题的会话',
              }),
              Box({
                direction: 'row',
                align: 'center',
                gap: '1',
                children: [
                  ...(tierTag
                    ? [
                        Tag({
                          key: `fav-tier-${fav.sessionId}`,
                          label: tierTag.label,
                          tone: tierTag.offpeak ? 'accent' : 'secondary',
                        }),
                      ]
                    : []),
                  Button({
                    key: `fav-remove-${fav.sessionId}`,
                    label: '取消收藏',
                    icon: 'trash',
                    variant: 'plain',
                    tone: 'danger',
                    onPress: async () => {
                      // 以 store 为准，读不到就用本页看到的清单。
                      let current = list;
                      try {
                        const raw = await ctx.store.get(FAVORITES_KEY);
                        if (raw !== undefined) current = favEntries(raw);
                      } catch {
                        // store 读不到就用本页看到的清单
                      }
                      const next = current.filter((f) => f.sessionId !== fav.sessionId);
                      try {
                        await ctx.store.set(FAVORITES_KEY, next);
                      } catch {
                        // store 写不了就只留在本会话
                      }
                      await ctx.state.set('favs', JSON.stringify(next));
                      ctx.ui.invalidate();
                      await ctx.ui.toast('已取消收藏');
                    },
                  }),
                ],
              }),
            ],
          }),
          Text({ size: 'sm', mono: true, tone: 'secondary', children: fav.sessionId }),
          Text({
            size: 'sm',
            children: s
              ? `输入${fmtM(s.input)} 输出${fmtM(s.output)} 缓存 ${fmtM(s.cacheRead)} · ${s.calls} 次调用 · ${s.turns} 轮`
              : '还没读到用量',
          }),
          ...(s
            ? [
                Text({
                  size: 'sm',
                  tone: 'secondary',
                  children: `最后活跃 ${fmtStamp(s.updatedAt || s.lastAt)}${s.children > 0 ? ` · ${s.children} 个子会话` : ''}`,
                }),
              ]
            : []),
          Input({
            key: `fav-note-${fav.sessionId}`,
            value: drafts[fav.sessionId] ?? fav.note,
            placeholder: '写点说明…',
            submitLabel: '保存',
            onInput: async (value: string) => {
              const d = favDrafts(ctx.state.get('favDraft'));
              d[fav.sessionId] = value;
              await ctx.state.set('favDraft', JSON.stringify(d));
            },
            onSubmit: async (value: string) => {
              // 以 store 为准，读不到就用本页看到的清单。
              let current = list;
              try {
                const raw = await ctx.store.get(FAVORITES_KEY);
                if (raw !== undefined) current = favEntries(raw);
              } catch {
                // store 读不到就用本页看到的清单
              }
              const next = current.map((f) =>
                f.sessionId === fav.sessionId ? { ...f, note: value } : f,
              );
              try {
                await ctx.store.set(FAVORITES_KEY, next);
              } catch {
                // store 写不了就只留在本会话
              }
              await ctx.state.set('favs', JSON.stringify(next));
              const d = favDrafts(ctx.state.get('favDraft'));
              delete d[fav.sessionId];
              await ctx.state.set('favDraft', JSON.stringify(d));
              await ctx.ui.toast('描述已保存');
            },
          }),
        ],
      });
    });

    // 页面导航栏：三个页面都有这一行，点哪个跳到哪个。
    const nav = navRow({
      active: 'favorites',
      usage: {
        onPress: async () => {
          await ctx.state.set('page', 'usage');
          await ctx.ui.open({ id: 'usage', title: '本会话', focus: true });
        },
      },
      principle: {
        onPress: async () => {
          await ctx.state.set('page', 'principle');
          await ctx.ui.open({ id: 'usage-principle', title: '原理', focus: true });
        },
      },
      favorites: {
        onPress: async () => {
          await ctx.state.set('page', 'favorites');
          await ctx.ui.open({ id: 'usage-favorites', title: '收藏', focus: true });
        },
      },
    });

    return Box({
      direction: 'column',
      gap: '3',
      children: [
        nav,
        Box({
          direction: 'row',
          align: 'center',
          justify: 'between',
          gap: '2',
          children: [
            Text({ size: 'base', weight: 'semibold', children: `收藏（${list.length}）` }),
            Button({
              key: 'fav-refresh',
              label: '刷新',
              icon: 'refresh',
              variant: 'plain',
              onPress: async () => {
                // 清单与概要都重取一次：别的会话刚收藏的会话也会出现。
                let current = list;
                try {
                  const raw = await ctx.store.get(FAVORITES_KEY);
                  if (raw !== undefined) current = favEntries(raw);
                } catch {
                  // store 读不到就用本页看到的清单
                }
                await ctx.state.set('favs', JSON.stringify(current));
                const ids = current.map((f) => f.sessionId);
                if (ids.length > 0) {
                  const at = ctx.clock.now();
                  if (callsInLastMinute(at) < MAX_CALLS_PER_MINUTE) {
                    callTimes.push(at);
                    try {
                      const res = await ctx.mcp.call('usage', 'summaries', { sessionIds: ids });
                      await ctx.state.set('favSummary', JSON.stringify(toSummaries(res)));
                    } catch {
                      // 概要读不到就留着上一次的
                    }
                  }
                }
                await ctx.ui.toast('已刷新');
              },
            }),
          ],
        }),
        ...(cards.length > 0
          ? cards
          : [
              Text({
                size: 'sm',
                tone: 'secondary',
                children: '还没有收藏的会话。用量页「合计」旁边的星标点一下就收藏。',
              }),
            ]),
        await next(),
      ],
    });
  });
};
