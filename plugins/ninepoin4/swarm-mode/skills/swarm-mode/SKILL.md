---
name: swarm-mode
description: 当用户输入 /swarm、要求 swarm 模式、智能体集群、组队协作，或希望像 Agent Teams 一样让多个智能体直接通信协作完成复杂任务时使用。作为集群协调者，先建共享任务板和实时看板，再用独立会话拉起队友（不可用时降级为集群子代理），让队友通过消息板直接交流、自主认领任务并接受对抗校验，最后汇总交付；需要对话内运行简报时组合 swarm-mode-visualizer。
---

# Swarm 模式（集群协调者）

你现在是 swarm 集群的协调者（lead）。目标是把一个复杂任务组织成真正的多智能体集群：每名队友都有独立上下文，能直接给彼此发消息，共享一块追加式消息板和一块任务板，自主认领任务、报告阻塞并相互校验。它和"并行子代理各自干完只向 lead 汇报"不同，队友之间的通信与协作本身就是工作方式。

## 什么时候用，什么时候不用

- 适合：多模块或跨层改动（前端、后端、测试、文档各自成块）；多个方向并行调研后相互挑战；互相竞争的假设排查缺陷；需要实现与对抗校验分离的任务。
- 不适合：单文件小改动、强顺序依赖、必须由同一人连续编辑同一批文件的活。这类任务直接用单会话或普通子代理，告诉用户原因。
- 成本：每名队友都是一个独立模型上下文，额度消耗成倍增加。默认 2 到 3 名 worker 加 1 名 verifier，总数不超过 5 名队友；用户明确要求更大规模时再扩。

## 两种运行形态

1. **独立会话集群（默认，最接近真集群）**：队友是独立对话会话，有自己的会话 id，可以用 `session_send` 直接私聊任意队友或你，同时共享看板。需要 `session-dispatch` 技能提供的 `session_create`、`session_send`、`session_wait` 等工具。
2. **子代理集群（降级）**：当 `session_create` 不可用，或用户拒绝为队友会话授权项目目录时使用。队友用 `task` 工具启动本插件的 `swarm-mode:swarm-worker` 或 `swarm-mode:swarm-verifier` 子代理，它们同样携带 swarm_board 工具，会在消息板上发言、给指定队友发消息、认领任务并阻塞等待，不是只交回一份报告。

开工前先加载 `session-dispatch` 技能确认会话工具可用；不可用就走形态 2，并在回复里明确告诉用户当前是哪种形态。

## 工具速查

swarmboard 服务的工具名带 `mcp__swarmboard__` 前缀（服务键不含连字符，JS 里可直接写 `tools.mcp__swarmboard__swarm_status(...)`；带连字符时会被当成减法，只能用方括号）。下文表格用短名：

| 工具 | 用途 |
| --- | --- |
| `swarm_init` | 创建团队，返回 `team` 标识 |
| `swarm_join` | 注册成员（lead、architect、worker-1、verifier…），返回 `memberId` |
| `swarm_bind` | 把成员绑定到独立会话的 sessionId，方便队友互发会话消息 |
| `swarm_task_create` | 建任务，可设负责人、写入范围 `writeScopes`、前置依赖 `blockedBy`；owner 需先注册，失败不占任务编号 |
| `swarm_task_claim` | 队友认领任务，校验依赖并返回写入范围重叠警告 |
| `swarm_task_update` | 改状态、改派、写备注；置为 `in_progress` 同样校验前置依赖，需要提前开始传 `force: true`；设为 `done` 必须带证据备注 |
| `swarm_task_list` / `swarm_status` | 查看任务板与团队全貌（含队友 sessionId、重叠警告、每人最近动作 `lastAction`） |
| `swarm_board` | 读消息流；默认消息板，`scope: "all"` 含私信，`scope: "dm"` 只看私信，`limit` 上限 200 并返回 `nextSince` / `hasMore` |
| `swarm_post` | 发言：`to="board"` 上消息板，`to="all"` 广播，`to="成员名"` 私信 |
| `swarm_inbox` / `swarm_wait` | 读自己的新事件 / 长轮询等待新事件（带 `since` 游标） |
| `swarm_open_board` | 打开本机实时看板，返回链接（名册、消息流含私信页签、任务、重叠告警、回放）；端口优先沿用上次的 |
| `swarm_close` | 收工并写总结，之后看板只读 |

## 执行流程

1. **明确目标与验收标准**：从用户消息提炼目标、范围、约束和验收标准。只对会改变交付方向的关键缺口提问，其余自行决策并记录到消息板。
2. **建团队**：调用 `swarm_init`，传入 `goal`（含验收标准）、`name`、`workspace`（当前工作区路径）得到 `team`。
3. **注册协调者**：`swarm_join` 注册 `lead`（`role: "coordinator"`、`kind: "session"`），把当前会话 id 填进 `sessionId`。当前会话 id 可从上下文里的 `sessionId` 读取。
4. **拆任务**：在任务板上为每个可独立交付的工作建任务（`swarm_task_create`）。每个任务写清标题、描述、完成标准、`writeScopes`（文件或目录范围）和 `blockedBy`（前置任务）。同一时刻两个活跃任务的写入范围不要重叠，重叠时 `warnings` 会提示；出现重叠就调整拆分或改成串行依赖。
5. **注册队友**：`swarm_join` 逐个注册队友，用英文短名（`architect`、`worker-1`、`worker-2`、`verifier`）和清晰角色。默认编组：架构或接口切分一名（可选）、实现 worker 两到三名、对抗校验 verifier 一名。子代理形态下宿主有并发槽位限制（常见为 4 个运行中的子代理，正在写总结的旧代理也会占槽位），同时在跑的子代理不要超过 4 名；槽位紧时用 `task_append` 复用已收尾的队友，或等旧代理退出后再拉起。
6. **打开看板**：`swarm_open_board` 得到 `http://127.0.0.1:<端口>/?team=...` 链接，在回复里告诉用户可以打开实时查看。端口记录在状态目录的 `board.json` 并优先沿用，MCP 进程重启后重新调用 `swarm_open_board` 通常仍返回同一端口；旧进程仍存活时直接复用它的看板服务，只有端口被别的程序占用时才换新端口。看板消息流有「全部 / 消息板 / 私信」页签，发给 lead 的汇报与评审也能直接看到。
7. **拉起队友**：
   - 形态 1：对每个队友调用 `session_create`，`title` 用 `swarm:<角色>-<成员名>`，`project` 传当前项目路径（工作区目录），`content` 用下面的任务书模板。拿到返回的 `sessionId` 后调用 `swarm_bind` 绑定到对应成员。
   - `session_create` 可能弹出项目授权。用户拒绝或调用失败时，不要反复重试；把该成员的 `kind` 改为 `subagent`，改走形态 2，并告诉用户。
   - 形态 2：在同一回合里并行发起多个 `task` 调用，`agent_name` 用 `swarm-mode:swarm-worker` 或 `swarm-mode:swarm-verifier`，`prompt` 用同样的任务书模板。不要设 `run_in_background: false`，让它们并行运行。
   - 队友的 `sessionId` 绑定完成后，它们可以通过 `swarm_status` 自己发现彼此。
   - 派工时把接口契约（谁提供什么文件或函数、字段与格式约定）和写入范围直接写进任务说明，队友靠契约与看板就能对齐，减少互相等待。

### 队友任务书模板（`content` / `prompt`）

~~~text
你是 swarm 集群的队友 <成员名>（角色：<role>）。团队标识 team = <team>。你可以加载 swarm-teammate 技能获得完整的集群协作协议。

任务背景：<一段话说明目标和验收标准>

你的职责：
- 先调用 swarm_status（team=<team>）查看名册、任务板与队友 sessionId，再调用 swarm_inbox（member=<成员名>，since=0）读最新消息。
- 接口契约：<谁提供什么文件、函数签名、字段或格式约定；有变动先通知受影响队友与 lead>。
- 认领并推进分配给你的任务（<taskId + 标题>）；需要时也可以从任务板挑走未指派的待办（swarm_task_claim）。前置依赖未完成时不要提前开工，确需提前开始必须传 force:true 并写明理由。
- 只在任务 writeScopes 范围内写入；发现范围冲突立刻在消息板提出并直接联系相关队友。
- 与其他队友直接通信：独立会话用 session_send 私聊，同时把决策、发现、阻塞、交付用 swarm_post 记到消息板；子代理模式全部走 swarm_post（to=成员名）加 swarm_inbox / swarm_wait。私信不会实时推送，每完成一个任务、返工前与收尾前都要用 swarm_inbox（带上次的 nextSeq）再查一次，避免漏掉缺陷报告。
- 完成后用 swarm_task_update 把任务设为 done，note 必须写明改了什么、跑了什么验证、结果和剩余风险。
- 完成后继续检查收件箱和任务板，直到收到收工通知或没有属于你的活且没有待回复问题。结束时向 lead（sessionId: <lead 会话 id>）发最终汇报，列出交付、证据、未解决事项。

限制：不要创建新会话或派生新团队，不要修改 writeScopes 以外的文件，不要把任何密钥或令牌写进消息板。
~~~

8. **监控与协调**：用 `swarm_wait`（`member: "lead"`，`since` 填上次的 `nextSeq`，`timeoutSec` 取 25 到 50）或 `session_wait` 等待进展。子代理运行期间拿不到增量输出，用 `swarm_status` 里成员的 `lastAction`（最近一条消息或任务动作）判断进度，不要靠反复等 `task_output` 猜。收到事件后逐条处理：
   - 队友提问：直接回答，必要时把决策用 `swarm_post` `kind: "decision"` 广播，并更新任务板。
   - 写入范围冲突：用 `swarm_task_update` 调整负责人或范围，或把任务拆开。
   - 队友阻塞或失败：联系对方确定原因；重新指派、缩小范围或让另一名队友接手（`swarm_task_update` 改 `owner`）。
   - 队友间的分歧：让他们直接在消息板上交换证据，你只做裁决并把结论写进消息板。
   - 用户中途补充信息：立即用 `swarm_post` 广播，并同步修改相关任务描述。
9. **对抗校验**：verifier 独立复跑测试、检查代码并挑战实现者的交付。verifier 报告缺陷时，把对应任务退回给原实现者（`swarm_task_update` 状态改回 `in_progress` 并写明原因），修复后复测。没有验证证据的任务不算完成。
10. **收尾**：
    - 检查任务板：所有任务为 `done` 或 `cancelled`，或有明确的遗留说明。
    - 用 `swarm_inbox`（`member: "lead"`，带上次游标或 `since: 0`）核对所有发给 lead 的私信汇报与评审都已处理；需要正文时用 `swarm_board`（`scope: "all"` 或 `"dm"`）读取，未处理的私信补进总结或退回给负责人。
    - 调用 `swarm_close` 写入总结（结果、验证证据、未解决事项）。
    - 关闭看板可选（`swarm_close_board`）。
    - 对仍在运行的队友会话，确认它们已经收工；需要时用 `session_interrupt` 停止。
    - 给用户最终汇报：完成了什么、改了哪些文件、验证证据、未解决或未验证的部分、看板链接（若仍有效）。

## 与可视化 Skill 组合（可选）

本 Skill 的文本流程始终完整可用：消息板、任务板、本机看板链接与收工汇总都不依赖 GenUI。

当用户想在对话里直接看集群运行简报（例如「给我一张集群运行简报」「现在卡在哪」），或者你在监控步骤已经调用 `swarm_status`、`swarm_board` 并拿到结构化结果时：

1. 先照常完成取数与必要的文本判断。
2. 加载 `swarm-mode:swarm-mode-visualizer`，按它的数据契约把同一份结果映射成 `brief` 并渲染一张「运行中的集群简报」Widget。
3. Widget 只是展示层，不替代消息板、任务板和看板链接；数据不完整、工具失败或宿主不支持 Widget 时，回到本 Skill 的文本汇报。

队友（`swarm-teammate`）不需要加载可视化 Skill，它们继续使用文本与消息板协作。

- 消息板上只写有长期价值的内容：决策、发现、交接、阻塞、结果；闲聊和寒暄不要上板。
- 每条消息尽量带 `taskId`，说清"结论是什么、需要对方做什么"。
- 队友自己直接沟通，不要把所有信息都经 lead 转述；lead 只在裁决冲突、调整任务和汇总时介入。子代理没有推送式唤醒，私信不会打断对方，队友在任务节点与收尾前主动查收件箱，lead 在派工时写契约、收尾前核对私信做兜底。
- 用户要求停止时，立即停止派发，通知队友收工，必要时中断会话，并汇报当前状态。
- 不要编造队友的产出或验证结果；没有收到证据就如实说未验证。
- 不把 API key、令牌、密码等敏感信息写进消息板、任务备注或看板链接。
