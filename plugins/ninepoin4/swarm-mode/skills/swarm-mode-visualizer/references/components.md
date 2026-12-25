# 组件配方（Swarm 运行简报）

所有配方共享同一份数据契约 `references/data-schema.json`、同一套 `mavis.widget.v1` foundation 和同一套 `--mw-*` 主题 token。字段名、类型、枚举与长度上限冲突时以 `references/data-schema.json` 为准。Widget kind 固定为 `interactive`，不加载 Chart.js；成员、任务、消息等数据点用 DOM 与 CSS/SVG 呈现，不手写 Canvas 图表。

## 配方 A：team-brief（集群运行简报，主配方）

### 业务问题与选择规则

- 回答的问题：这个 swarm 团队现在是否在健康推进，谁在忙、哪项任务被阻塞、有没有写入范围重叠、最近在讨论什么、下一步该由谁处理。
- 选择条件：团队 `status` 为 `open`（或刚 `closed` 但仍有阻塞或重叠），且成员数加任务数不少于 2，需要一屏总览时使用。
- 不使用的条件：只有 1 个任务且无阻塞、无重叠、无消息时，用 `swarm-mode` 的一句话文本汇报；数据缺失或来源不明时也不渲染。

### 输入、单位、空值策略与来源

| 字段 | 必需 | 说明与空值策略 | 来源 |
| --- | --- | --- | --- |
| team、name、goal、status、summary | 是（summary 可为空串） | name 为空时展示回退为 team；goal 与 summary 展示上限 120 字符（含省略号） | swarm_status |
| generatedAt、sourceSeq、sourceTools | 是 | ISO 时间、看板游标、来源工具名，展示在页脚 | 生成快照时写入 |
| members[] | 是 | id、name、role、kind、status、note（上限 80 字，含省略号）、activeTasks；没有成员时显示空态 | swarm_status |
| tasks[] | 是 | id、title、status、owner（可为 null，显示「未指派」）、priority、writeScopes、blockedByOpen、description（不超过 200 字）、latestNote（可为 null） | swarm_status、swarm_task_list |
| overlaps[] | 是 | a、b、scopes、ownerA、ownerB；没有时显示「暂无阻塞与写入范围重叠」 | swarm_status |
| messages[] | 是（最多 6 条） | seq、from、to、kind、body（上限 160 字，含省略号）；没有时显示空态 | swarm_board |

计数单位是任务条数或冲突组数，用 `Intl.NumberFormat('zh-CN')` 格式化。可选字段缺失时显示兜底文案或整行省略，不补造数据。Widget 数据不包含完整 sessionId、令牌、密钥或原始异常文本。

### 展示列与 KPI 规则

- 阻塞列：`status` 为 `blocked`，或 `status` 为 `todo` 且 `blockedByOpen` 非空（依赖未满足）。
- 进行中列：`status` 为 `in_progress`。
- 完成列：`status` 为 `done`；`status` 为 `cancelled` 的任务也放入该列并带「已取消」标签，但不计入完成数。
- 待办列：其余任务。
- KPI：任务进度为 done 数除以 tasks 总数；进行中为 in_progress 数；阻塞为阻塞列数量（大于 0 时数值用警示色）；写入重叠为 overlaps 条数（大于 0 时数值用提醒色）。

### Widget 布局与语义层级

- 开头标签：`kind="interactive"`、`height="600"`、`min-height="380"`、`max-height="860"`、`capabilities="resize,sendPrompt"`、`theme="app"`、`token-set="mavis.semantic.v1"`。
- 自上而下：标题行（团队名、目标、状态标签「协作中」或「已收工」）→ 4 个 KPI 卡 → 告警列表（阻塞行与重叠行，可点击；无告警时显示一行「暂无阻塞与写入范围重叠」）→ 成员卡网格 → 任务板 2×2 列与任务详情区 → 最新消息（不超过 6 条）→ 操作行（两个推理跟进按钮加 aria-live 状态行）→ 来源页脚。
- 视觉规则：字号不小于 12px；字重只用 400 与 500，KPI 数字可用 700；不使用渐变、投影、发光、大写转换、字距调整、表情图标或左侧色条卡片；卡片圆角 10 到 12px，内部元素圆角 6px。
- 颜色只用 foundation 白名单 token：阻塞与取消用 danger，等待依赖、重叠与决策用 warning，完成与工作中用 success，进行中与主按钮用 accent，其余用 text、text-muted、text-subtle。
- 状态传意不能只靠颜色：状态点旁必须有文字标签（idle 显示「空闲」、working 显示「工作中」、blocked 显示「阻塞」、done 显示「完成」），等待前置与写入重叠的 chip 同样带文字。
- 消息的 kind 显示为中文标签（chat 交流、finding 发现、question 提问、answer 回答、handoff 交接、blocker 阻塞、decision 决策、result 结果、system 系统），阻塞与提问用 danger，决策用 warning，其余用中性色。
- 交互控件使用原生 button 并写 :focus-visible 焦点样式，选中态用 aria-pressed 反映，状态行带 aria-live="polite"。

### 本地交互（不调用模型）

- 点击成员卡：只显示该成员负责的任务，以及 from 或 to 涉及该成员的消息；再次点击取消。按钮 `aria-pressed` 反映选中状态，状态行更新为「成员筛选：成员名」。
- 点击任务卡或告警行：详情区显示任务标题、状态、负责人、优先级、描述、写入范围、等待的前置任务、相关重叠与最新备注；再次点击取消。
- 「仅看告警」开关（`aria-pressed`）：任务板只保留阻塞列与涉及重叠的任务，消息只保留 `blocker、decision、question` 三类。
- 筛选后无结果时保留布局，显示一行空态说明，不清空 KPI。

### 推理跟进（sendPrompt）

| action | 按钮 | 启用条件 | text 要点（中文） | selectedData |
| --- | --- | --- | --- | --- |
| triage-alerts | 请协调者处理告警 | 存在阻塞任务或 overlaps | 点名团队、阻塞任务 id 与重叠任务对，请协调者先看消息板再给出拆分、改派或解除阻塞方案并同步到消息板 | team、sourceSeq、blockedTasks（最多 5 条：id、title、owner、blockedByOpen）、overlaps（最多 5 条：a、b、scopes） |
| followup-member | 请协调者跟进所选成员 | 已选中成员 | 点名成员与角色、在办任务，请协调者先看消息板与任务备注再决定私聊或调整任务 | team、sourceSeq、member（id、name、role、status、activeTasks） |

- 两个按钮的 `text` 与 `userIntent` 都用中文（userIntent 分别为「请协调者处理集群告警」「请协调者跟进所选成员」），每次点击只调用一次 `window.mavis.sendPrompt(text, metadata)`。
- 如果 `window.mavis.sendPrompt` 不可用，在状态行提示「当前界面暂不支持发送跟进消息，请直接在输入框告诉协调者。」且不抛错。
- 禁用时按钮不可点击；不自动发送任何消息，不提供 `submitForm`。

### 状态表现

| 状态 | 表现 |
| --- | --- |
| 载入 | 首次绘制显示标题「正在载入集群状态…」、KPI 为 `--`、占位说明；脚本就绪后替换为真实数据 |
| 正常 | 按上面的层级渲染 |
| 空 | 成员、任务、消息都为空时，KPI 为 0，告警区显示「团队刚刚建立，还没有成员、任务或消息。先注册成员并拆分任务。」，两个跟进按钮禁用 |
| 错误 | 数据不是对象或缺少必需数组或字段时，KPI 为 `--`，告警区显示「集群状态暂时无法读取，请让协调者重新调用 swarm_status 与 swarm_board 后重试。」，不显示堆栈或原始异常 |
| 权限/认证 | swarm-board 为本机免登录 MCP；工具不可用或被权限拒绝时不渲染 Widget，由 swarm-mode 用文本说明并建议重试或调用 swarm_teams；Widget 内不出现凭据 |
| 已收工 | 状态标签「已收工」，显示 summary；无告警时禁用处理告警按钮；全部完成且无告警时优先直接文本总结 |
| 文本回退 | mavis-fallback 输出同源简报；宿主不支持 Widget 时直接输出该段文本 |

## 配方 B：alerts-focus（告警聚焦变体）

- 业务问题与选择规则：用户只问「现在卡在哪、谁被阻塞、有没有写入冲突」，或任务超过 8 条、一屏放不下全部列时使用。复用配方 A 的组件、数据契约与两个 sendPrompt 动作，不另建数据格式。
- 布局差异：告警列表放在 KPI 之后的最上方；任务板初始 `state.alertsOnly = true`，即「仅看告警」开关初始为按下；消息区只显示 `blocker、decision、question`；已完成任务在关闭「仅看告警」后出现。
- 本地交互：与配方 A 相同；状态行初始显示「仅显示告警，点击『仅看告警』查看全部任务」。
- 推理跟进：同配方 A 的 `triage-alerts` 与 `followup-member`，payload 与启用条件相同。
- 状态：同配方 A；没有任何告警时保留告警区的一行「暂无阻塞与写入范围重叠」，不输出空 Widget，并在用户只是随口询问时改用文本回答。
