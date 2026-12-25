---
name: swarm-mode-visualizer
description: 当 Swarm 集群正在运行或刚收工、需要在对话里直接呈现「运行中的集群简报」时使用。只消费 swarm-mode 业务流程已取得的 swarm_status、swarm_board、swarm_task_list 结构化结果，按 mavis.widget.v1 输出一张 interactive 简报（成员忙闲、阻塞、写入范围重叠、最新消息与两个中文推理跟进），不自行取数，也不替代完整的文本业务流程。
---

# Swarm 运行简报可视化（swarm-mode-visualizer）

本 Skill 是 `swarm-mode` 的派生可视化 Skill，用 `mavis.widget.v1` 把集群当前状态渲染成对话内的交互式简报。它只负责展示与两个推理跟进，取数和业务动作仍由 `swarm-mode` 业务流程完成。

## 何时渲染，何时保留文本

渲染「运行中的集群简报」的条件（满足其一且数据完整）：

- 团队处于 `open`，成员或任务至少 2 条，用户或协调者想一屏看清谁在忙、哪项任务阻塞、是否存在写入范围重叠、最新消息是什么。
- 用户直接要求「集群运行简报」「团队状态面板」「现在卡在哪」。
- 团队刚 `closed` 但仍存在阻塞任务或未解决重叠，需要提示后续处理。

保留 `swarm-mode` 文本汇报的情况：

- 团队只有 1 个简单任务、没有阻塞和重叠，一句话文字更清楚。
- 数据缺失、只有部分字段或来源不明：不补造行、指标或结论，改用文本说明缺了什么。
- swarm_board 工具不可用、被权限策略拒绝，或用户明确只要文字。
- 数据含密钥、令牌或用户不希望展示的敏感内容：先脱敏，无法脱敏就不渲染。

## 数据来源与边界

1. 先由业务流程调用 `swarm_status` 和 `swarm_board`（需要任务备注时再调用 `swarm_task_list`），拿到结构化结果。
2. 本 Skill 不调用任何取数工具，不发起 `fetch`、`XMLHttpRequest`，也不读取 DOM 或本地存储里的数据；它只把上一步的结果映射成 `references/data-schema.json` 描述的 `brief` 对象。
3. 字段映射：
   - `team、name、goal、status、summary、members、tasks、overlaps` 取自 `swarm_status`。
   - `messages` 取 `swarm_board` 返回的最近 6 条消息（需要含私信时传 `scope: "all"`；字段 `seq、from、to、kind、body`），正文上限 160 字符（含截断时的省略号），超出时保留前 159 字符并加省略号。不要把 `swarm_inbox` 的系统事件（`task.updated`、`member.updated`、`team.closed`）映射成消息行；字段缺失时用空字符串或省略该行，界面不出现 `undefined`。
   - `tasks[].latestNote` 取 `swarm_task_list` 或 `swarm_status` 中该任务最后一条备注的 `by` 与 `note`；没有备注时为 `null`；`tasks[].description` 截断到 200 字符。
   - `members[].note` 截断到 80 字符，`members[].activeTasks` 取 `swarm_status.members[].activeTasks`。
   - `sourceTools` 记录本次用到的工具名，`sourceSeq` 取 `swarm_status.lastSeq`（或 `swarm_board.nextSeq`），`generatedAt` 取当前时间的 ISO 字符串。
4. 裁剪规则：不把完整 `sessionId`、访问令牌、密钥、环境变量或原始异常写进 Widget 数据；成员只保留 `id、name、role、kind、status、note、activeTasks`。
5. 先读本目录的 `references/components.md` 选择配方，再对照 `references/examples.md` 的完整示例和 `references/data-schema.json` 的字段约束；字段名、类型、枚举与长度上限冲突时以 `references/data-schema.json` 为准。

## 先读 foundation

开始设计或修改 Widget 之前，完整阅读本 Skill 内置的 foundation，并把它当作单一契约：

- `references/genui-widget/SKILL.md`
- `references/genui-widget/references/color-system.md`
- `references/genui-widget/references/visual-rules.md`
- `references/genui-widget/references/widget-patterns.md`
- `references/genui-widget/references/widget-recipes.md`

这些文件从 Creator 复制而来（fork 来源见 `genui.json`）。可以调整本 Skill 的组件与规则，但不要弱化宿主强制的沙箱、CSP、能力声明、输出大小或协议校验。

## 输出契约

- 默认在最终回复里只输出一张 `<mavis-widget>`，放在所有取数、文件、校验与待办工具调用都结束之后；Widget 之后不再调用任何工具。需要一句引导语时放在 Widget 之前或之后，不重复 Widget 内容。
- 开头标签使用 `version="mavis.widget.v1"`、`kind="interactive"`、`height="600"`、`min-height="380"`、`max-height="860"`、`streaming="html-first"`、`capabilities="resize,sendPrompt"`、`theme="app"`、`token-set="mavis.semantic.v1"`。
- `kind="interactive"` 不加载 Chart.js，禁止出现 `new Chart(...)`；成员、任务、消息等数据点用 DOM 与 CSS/SVG 呈现，对比类数据点不超过 5 个时也不改用图表库。
- 子块顺序：`<mavis-meta>`、`<mavis-style>`、`<mavis-html>`、`<mavis-data name="brief">`、`<mavis-script>`、`<mavis-fallback>`。
- 主题：只使用 foundation 白名单里的 `--mw-*` token，`var(--mw-*)` 不带回退值；不使用固定十六进制颜色、`rgb()` 硬编码、Tailwind 类、远程字体或外部图片。视觉规则遵守 12px 最小字号、正文 400 与强调 500 两种字重（KPI 数字可用 700）、不使用渐变、投影、发光、大写转换、字距调整、表情图标或左侧色条卡片。
- `<mavis-meta>` 至少包含 `summary、dataSource、chartType、interactions`；`interactions` 只列两个 `capability: "sendPrompt"` 的推理跟进（`triage-alerts`、`followup-member`），本地交互写进 `localInteractions`。
- 所有由数据生成的文本用 `textContent` 写入，不用 `innerHTML` 拼接数据；加载、空、错误状态要保留外层布局，不显示堆栈或原始异常。

## 交互边界

本地交互（不调用模型，脚本内完成）：

- 点击成员卡筛选该成员负责的任务与 from/to 涉及该成员的消息，再次点击取消。
- 点击任务卡或告警行，在任务详情区查看状态、负责人、优先级、描述、写入范围、未满足的前置任务、相关重叠与最新备注；再次点击取消。
- 「仅看告警」开关：任务板只保留阻塞列与涉及重叠的任务，消息只保留 `blocker、decision、question` 三类。

推理跟进（`window.mavis.sendPrompt`，每次点击只调用一次）：

- `triage-alerts`「请协调者处理告警」：存在阻塞任务或写入范围重叠时可用。`selectedData` 只带 `team、sourceSeq、blockedTasks`（最多 5 条，含 `id、title、owner、blockedByOpen`）与 `overlaps`（最多 5 条，含 `a、b、scopes`）。
- `followup-member`「请协调者跟进所选成员」：选中成员后可用。`selectedData` 只带 `team、sourceSeq、member`（`id、name、role、status、activeTasks`）。
- 两个 `sendPrompt` 的 `text` 与 `userIntent` 必须与会话语言一致，中文会话全部用中文；不伪造用户点击，不使用 `submitForm`，不在未选成员时启用跟进按钮。
- 如果 `window.mavis.sendPrompt` 不可用，点击后在状态行提示「当前界面暂不支持发送跟进消息，请直接在输入框告诉协调者。」且不抛错。

## 状态处理

| 状态 | 表现 |
| --- | --- |
| 正常（working） | 数据有效且至少有一名成员或一个任务：渲染 KPI、告警、成员、任务板、详情区、消息与两个跟进按钮 |
| 载入（loading） | 首次绘制显示标题「正在载入集群状态…」、KPI 为 `--` 与占位说明；脚本就绪后替换为真实数据 |
| 空（empty） | 成员、任务、消息都为空：KPI 为 0，告警区显示「团队刚刚建立，还没有成员、任务或消息。先注册成员并拆分任务。」，两个跟进按钮禁用 |
| 错误（error） | 数据缺失、类型不对或无法解析：KPI 为 `--`，告警区显示「集群状态暂时无法读取，请让协调者重新调用 swarm_status 与 swarm_board 后重试。」，不显示原始异常或堆栈 |
| 权限/认证 | swarm_board 是本机免登录 MCP；工具被权限策略拒绝或不可用时不渲染 Widget，由 swarm-mode 用文本说明读取共享看板失败并建议重试或调用 `swarm_teams` 查团队；Widget 内不显示凭据 |
| 已收工（closed） | 状态标签显示「已收工」并展示 `summary`；告警为空时禁用处理告警按钮；全部完成且无告警时优先用文本总结 |
| 非可视化回退 | `<mavis-fallback>` 给出与 Widget 同源的简短 Markdown 简报；Host 不支持 Widget 时直接输出该文本 |

## 自检清单

- 恰好一张 `<mavis-widget>`，出现在最终回复且之后没有工具调用。
- 开头标签字段完整，`kind="interactive"`，`capabilities="resize,sendPrompt"`。
- `<mavis-data name="brief">` 是合法 JSON，`<mavis-script>` 只从 `window.__mavisData['brief']` 读数据。
- `--mw-*` 引用全部在白名单内、无回退值、无固定颜色，且不含 `eval`、`fetch`、`localStorage`、`document.cookie`、`submitForm`。
- `meta.interactions` 与可见跟进按钮一一对应，`text` 与 `userIntent` 为中文且每次点击只调用一次 `sendPrompt`。
- 两个跟进按钮的启用条件正确：无告警时 `triage-alerts` 禁用；未选成员时 `followup-member` 禁用。
- `<mavis-fallback>` 覆盖团队状态、任务进度、阻塞、重叠与下一步建议。
- 交互控件是原生 `button` 且有 `:focus-visible` 焦点样式；成员与任务状态在颜色点之外有文字标签，不靠颜色单独传意；等待前置与写入重叠用 warning，阻塞与取消用 danger。
- 消息 kind 显示为中文标签并按语义配色；筛选无结果、错误态与已收工态（展示 summary）都有对应文案。
