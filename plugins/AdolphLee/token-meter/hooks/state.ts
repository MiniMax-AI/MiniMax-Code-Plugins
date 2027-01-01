import { defineState } from '@minimax/mcode-plugin-extension';

export type UsageTotal = {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
};

// 按模型的一行；offpeak 只在「模型 × 时段」分档里出现（true = 闲时档，算钱 ×0.5）。
export type ModelRow = UsageTotal & { model: string; offpeak?: boolean };

export type TurnRow = UsageTotal & {
  turnId: string;
  // 这一轮属于哪个会话：主会话，或某个侧边对话、子代理。
  sid: string;
  model: string;
  ts: number;
  // 这一轮是你的一次发言：时间与发言原文。
  time: string;
  userText: string;
  // 侧边对话的会话标题。
  title?: string;
};

// 本轮：用户最后一次发言之后的消耗，子代理的调用算在里面。
export type Round = UsageTotal & {
  turnId: string;
  since: number;
  sinceLabel: string;
  sessions: number;
  models: ModelRow[];
  // 同一轮只算主会话的数字（不含子代理），供开关切换。
  root: UsageTotal;
};

// 这一段用过的工具：用了几种、调了几次、用了哪些 skill、哪些 MCP 工具。
export type ToolUse = {
  kinds: number;
  calls: number;
  skills: string[];
  mcps: string[];
};

// 工具用量的几个视角：主会话、含子会话、每轮、按模型。
export type ToolUsage = {
  session: ToolUse;
  tree: ToolUse;
  turns: Record<string, ToolUse>;
  models: Record<string, ToolUse>;
  modelsTree: Record<string, ToolUse>;
};

export type Report = {
  status: string;
  error: string;
  total: UsageTotal;
  models: ModelRow[];
  // 连子会话一起算的按模型分布，开着「含子会话」时用这份。
  modelsTree: ModelRow[];
  // 按「模型 × 闲/忙」分档：算钱用这份，同模型跨两档就分两行。
  tiers: ModelRow[];
  // 连子会话一起算的分档。
  tiersTree: ModelRow[];
  turns: TurnRow[];
  // 侧边对话、子代理的轮次。面板不在明细里逐条列它们，只用来汇总与计数。
  childTurns: TurnRow[];
  // 本会话一共有多少轮（发言）。
  turnCount: number;
  // 整棵树（主会话 + 子会话）一共有多少轮。
  treeTurnCount: number;
  tree: UsageTotal & { sessions: number };
  round: Round;
  // 每一轮用过哪些工具、skill、扩展带来的 MCP 工具。
  tools: ToolUsage;
};

// 收藏的一条：会话 id、备注、收藏时间。
export type FavEntry = {
  sessionId: string;
  note: string;
  addedAt: number;
};

// 收藏会话的概要：标题、用量、轮数、子会话数、起止时间。
export type FavSummary = {
  sessionId: string;
  title: string;
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  // 这个会话自己在闲时用掉的 token 与全部 token（判闲/忙标记用）。
  offPeakTokens: number;
  allTokens: number;
  turns: number;
  children: number;
  firstAt: number;
  lastAt: number;
  updatedAt: number;
};

// 存的都是 JSON 文本：`defineState` 的默认值必须是字面量，对象默认值会被拒。
// report：本会话的账本读数。
// error 单独存：读取失败时保留上一次的好数据，只把错误记在这里。
// includeSubs：子代理与侧边对话的消耗算不算进来。
// favs：收藏清单的本会话镜像（真的那份存在 store 里，跨会话可见）。
// favSummary：收藏会话的用量概要，账本读出来的。
// favDraft：备注草稿：会话 id → 正在写的那句话。
// page：用量页当前画哪一页：usage（用量）/ principle（原理）/ favorites（收藏）。
// syncReport：上一次同步的结果：做成了什么、缺什么、怎么补。
// memo：备忘录的正文（Markdown），真的那份存在 store 里，跨会话可见。
// memoDraft：备忘录正在写的内容。
// memoEdit：备忘录处于编辑状态时是 '1'。
export const state = defineState({
  report: { default: '' },
  error: { default: '' },
  includeSubs: { default: true },
  favs: { default: '[]' },
  favSummary: { default: '{}' },
  favDraft: { default: '{}' },
  page: { default: 'usage' },
  syncReport: { default: '' },
  memo: { default: '' },
  memoDraft: { default: '' },
  memoEdit: { default: '' },
});

// 会话当前用的模型与账本里的写法可能差一个 provider 前缀，比短名。
export function isDefaultModel(sessionModel: string, rowModel: string): boolean {
  const short = (model: string) => {
    const parts = String(model ?? '').split('/');
    return parts[parts.length - 1] || '';
  };
  const a = short(sessionModel).toLowerCase();
  const b = short(rowModel).toLowerCase();
  return a !== '' && a === b;
}

// Gives `ctx.state` literal keys and value types in the editor.
declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
