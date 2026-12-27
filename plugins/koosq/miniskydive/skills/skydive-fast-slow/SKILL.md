---
name: skydive-fast-slow
description: MiniSkydive 的"快执行 + 慢思考"工作流：先用 computer_action 快速一步步操作桌面，再用 miniskydive:slow-thinker 子 Agent 独立校验目标是否真正完成并给出下一步计划，把反思结果写入 Computer Memory。当桌面任务多步、容易做一半就停、或卡住需要回溯历史画面重新规划时使用。
---

# 快执行 + 慢思考（Fast Execute + Slow Think）

MiniSkydive 原版把任务拆成两个角色：**FAST_ACTION** 只看最新截图、一次一条命令直接操作；**LOW_THINK_REFLECT** 慢思考校验员看全部目标、历史截图与动作记录，严格判断是否真的完成并给出有序的下一步计划。在 MiniMax Code 中：

- 快执行 = 你直接用 `computer_screenshot` / `computer_action` 循环（技能 `skydive-computer-use`）。
- 慢思考 = 用 `task` 工具委托插件子 Agent `miniskydive:slow-thinker`（只读：能截图、回忆、读文件、跑只读命令，不会操作键鼠）。

## 何时启用

- 多步 GUI 任务（≥3 次操作）、需要绘图/标注质量检查、用户说“做完检查一下 / 确认真的弄好了”。
- 快执行连续 2 次操作后画面没有朝目标推进（疑似循环或点错坐标）。
- 需要回溯几分钟前的屏幕/操作再决定下一步。

## 流程

1. **记录目标**：开始前 `memory_record {kind:"user_goal", text:"<用户原始目标>"}`。
2. **快执行闭环**：截图 → 量坐标 → 一次一条命令 → 看后置截图确认 → 重复。坐标失效就重新截图；优先 `open_app`/`open_url`。
3. **停下并校验**：当画面显示目标完成、或快执行卡住/达到 8 步时，调用 `task`：
   - `agent_name`: `miniskydive:slow-thinker`
   - prompt 必须包含：`Goal`（用户目标原文）、`Step`（当前步数）、`Executed`（按时间顺序列出执行过的命令与结果，可摘自 `memory_recall` 或你的操作历史）、`Status`（你认为完成了什么 / 卡在哪里）。
   - 子 Agent 会自己截图/回忆，返回严格 JSON：`{"task_completed": bool, "should_continue": bool, "next_action_plan": "..."}`。
4. **处理结论**：
   - `task_completed=true` 且 `should_continue=false`：结束，向用户汇报结果。
   - `should_continue=true`：按 `next_action_plan` 的第一步继续快执行；若计划要求回溯历史，先 `memory_recall`。
   - 被阻塞：如实告诉用户阻塞点，不要假装完成。
5. **归档反思**：调用 `skydive_slow_think {decision: <JSON>, goal}` 把反思写入 Computer Memory（它会返回最近 30 分钟摘要）。不要在没拿到子 Agent 结论时编造 decision。

## 慢思考校验员的严格标准（原版 reflector 语义）

- 必须从最新截图确认**视觉上真的发生了**目标变化（关闭窗口 / 打开页面 / 播放媒体 / 画出形状 / 输入了正确文字），不能因为快执行只说了 `say` 或 `noop` 就判定完成。
- 绘图/标注类任务检查图形完整度、位置与颜色；多部分要求逐项核对。
- 需要历史画面时用 `memory_recall`（会带出历史截图）；需要查文件/日志时用只读 `bash`。
- 如果当前策略一直失败，换更简单的方案（例如直接 `open_url` 而不是点地址栏），不要无意义地反复要求同一操作。
