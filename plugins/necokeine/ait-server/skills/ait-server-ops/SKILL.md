---
name: ait-server-ops
description: 通过 AIT 远程 MCP 服务（ait）查看与管理 AIT 上运行的 workspaces 与 agents，并覆盖脚本、终端、定时任务、心跳、权限审批、供应商与用量等全部 AIT 能力。当用户提到 AIT、aitapp.cn、AIT 工作区、AIT agent、AIT 定时任务/心跳/终端/脚本，或要求查看、启动、停止、归档 AIT 上的任何东西时使用。
---

# AIT Server 操作指南

本 Skill 指导你通过插件声明的远程 MCP 服务 `ait`（Streamable HTTP，`https://aitapp.cn/mcp`）操作 AIT 服务器。
所有结论必须来自真实工具调用结果；调用失败或未授权时如实说明，不要凭印象编造 AIT 上的状态。

## 1. 先确认连接与授权

- 插件只声明端点地址，不包含任何凭据；OAuth 授权由 MiniMax Code 运行时保管。
- 如果 `ait` 的工具不可用、调用返回 `401` / `unauthorized` / `Valid bearer credentials are required`，不要重试猜测凭据，也不要向用户索要 token。直接给出授权动作：
  - 终端命令：`mcode mcp login ait --plugin ait-server`（浏览器登录 AIT 账号，授权 scope `mcp:manage`）。
  - 或在 MiniMax Code 的 MCP 服务页面中对该服务器执行授权。
- 授权完成后重新调用工具确认可用，再继续用户任务。

## 2. 先发现工具，再调用

AIT 的工具名存在两套命名风格，实际暴露的可能只有其中一套或两者并存：

- 动宾式：`list_workspaces`、`create_agent`、`get_agent_status`、`send_agent_prompt`、`cancel_agent`、`archive_agent`、`kill_agent`、`update_agent`、`get_agent_activity`、`set_agent_mode`、`wait_for_agent`、`create_workspace`、`rename_workspace`、`archive_workspace`、`list_workspace_scripts`、`start_workspace_script`、`stop_workspace_script`、`list_terminals`、`create_terminal`、`kill_terminal`、`capture_terminal`、`send_terminal_keys`、`create_schedule`、`list_schedules`、`inspect_schedule`、`pause_schedule`、`resume_schedule`、`delete_schedule`、`run_schedule_once`、`schedule_logs`、`update_schedule`、`create_heartbeat`、`delete_heartbeat`、`list_profiles`、`list_providers`、`list_models`、`inspect_provider`、`list_pending_permissions`、`respond_to_permission`、`get_workspace_script_run`、`wait_for_workspace_script`。
- 名动式：`agent_create`、`agent_prompt`、`agent_get`、`agent_activity_read`、`agent_list`、`agent_wait`、`agent_update`、`agent_mode_set`、`agent_cancel`、`agent_archive`、`workspace_create`、`workspace_list`、`workspace_rename`、`workspace_archive`、`script_list`、`script_start`、`script_stop`、`script_run_get`、`script_run_wait`、`terminal_list`、`terminal_create`、`terminal_kill`、`terminal_capture`、`terminal_send`、`schedule_create`、`schedule_list`、`schedule_get`、`schedule_update`、`schedule_pause`、`schedule_resume`、`schedule_run`、`schedule_log_read`、`schedule_delete`、`heartbeat_create`、`heartbeat_list`、`heartbeat_delete`、`provider_list`、`provider_model_list`、`provider_get`、`profile_list`、`permission_list`、`permission_respond`、`notepad_read`、`notepad_write`、`host_list`、`provider_usage_get`、`browser_list_hosts`、`browser_list_tabs`、`browser_new_tab`、`browser_close_tab`、`browser_snapshot`、`browser_screenshot`、`browser_navigate`、`browser_back`、`browser_forward`、`browser_reload`、`browser_click`、`browser_fill`、`browser_type`、`browser_keypress`、`browser_select`、`browser_hover`、`browser_drag`、`browser_upload`、`browser_scroll`、`browser_resize`、`browser_wait`、`browser_logs`、`browser_evaluate`。

调用前先确认工具确实存在（用工具检索或服务器工具列表），按工具真实的入参 schema 传参。
不要因为名字相近就假设某个工具存在，也不要把两套命名的工具当作两个不同能力重复调用。

## 3. 操作分级（必须遵守）

**A. 只读查询 —— 可直接执行**
`workspace_list` / `list_workspaces`、`agent_list` / `list_agents`、`agent_get` / `get_agent_status`、`agent_activity_read` / `get_agent_activity`、`script_list`、`script_run_get`、`terminal_list`、`terminal_capture` / `capture_terminal`、`schedule_list`、`schedule_get` / `inspect_schedule`、`schedule_log_read` / `schedule_logs`、`heartbeat_list`、`provider_list`、`provider_model_list`、`provider_get` / `inspect_provider`、`profile_list`、`permission_list` / `list_pending_permissions`、`notepad_read`、`host_list`、`provider_usage_get`、`browser_list_*`、`browser_snapshot`、`browser_screenshot`、`browser_logs`。

**B. 可逆变更 —— 用户已明确要求时可直接执行；属于你自行推断的意图时先确认**
创建/重命名/更新工作区、创建 agent、`agent_prompt` / `send_agent_prompt`（向 agent 下达指令）、`agent_mode_set`、启动脚本、创建终端、创建/更新定时任务、暂停与恢复定时任务、`schedule_run`（立即执行一次）、创建心跳、`notepad_write`、浏览器导航与点击等交互。

**C. 破坏性或会中断运行的操作 —— 必须先向用户确认**
`agent_kill` / `kill_agent`、`agent_cancel` / `cancel_agent`、`agent_archive` / `archive_agent`、`workspace_archive` / `archive_workspace`、`terminal_kill`、`terminal_send`（向终端发送按键）、`script_stop` / `stop_workspace_script`、`schedule_delete`、`heartbeat_delete`、`permission_respond`（批准或拒绝权限请求）、`browser_close_tab`。

确认方式：先列出目标清单（名称、ID、所属 workspace、当前状态、将被执行的动作与影响），等用户明确同意后再调用。
用户拒绝或未回复时不要执行，也不要用别的工具绕过（例如用 `terminal_send` 代替 `agent_kill`）。
一次确认只覆盖用户同意的那批目标；新增目标要重新确认。

## 4. 常用流程

**总览（最常见入口）**
1. `workspace_list` 拿到全部工作区。
2. `agent_list` 拿到全部 agent 及其状态。
3. 汇总成一张表：工作区 → agent 名称、状态、模式、最近活动；标出运行中、空闲、异常的数量。

**工作区下钻**
对指定 workspace 依次查询：agents、`script_list`、`terminal_list`、`schedule_list`、`heartbeat_list`，说明各自的运行状况。

**Agent 生命周期**
1. 需要新任务时 `agent_create`（确认 workspace 与初始 prompt）。
2. 下达指令 `agent_prompt` / `send_agent_prompt`。
3. 跟进：`agent_get` / `get_agent_status` 看状态，`agent_activity_read` / `get_agent_activity` 看活动记录。
4. 等待完成优先用短轮询（状态查询 + 活动读取），`agent_wait` / `wait_for_agent` 单次调用可能超过 60 秒工具超时；超时不代表 agent 失败，改用轮询并如实说明。
5. 取消、归档、强杀属于 C 类，必须先确认。

**定时任务与心跳**
`schedule_list` → `schedule_get` 查看详情 → 需要时 `schedule_log_read` 看最近日志；删除属于 C 类。
心跳用 `heartbeat_list` 查看，`heartbeat_delete` 属于 C 类。

**权限审批**
`permission_list` / `list_pending_permissions` 列出待审批项，逐条说明请求方、动作、影响；用户明确批准或拒绝后再 `permission_respond`。

**终端与脚本**
读屏用 `terminal_capture`；`terminal_send` 与 `terminal_kill` 属于 C 类。
脚本运行结果用 `script_run_get` / `get_workspace_script_run` 查看，长任务用轮询而不是长阻塞等待。

**供应商、模型与用量**
`provider_list`、`provider_model_list`、`provider_get`、`provider_usage_get`、`profile_list` 用于汇报可用模型与用量，不做凭据相关操作。

## 5. 输出要求

- 用中文回答；数量、状态、ID 等关键字段以表格或清单呈现。
- 明确区分「实时查询到的结果」与「你的建议」，不要把建议写成已发生的事实。
- 调用失败时说明失败的工具、错误信息与下一步（例如需要授权、超时、参数不符），不要静默重试到成功为止。
- 不要在回复中回显 AIT 返回的密钥、token、cookie 等敏感内容。

## 6. 边界

- 本 Skill 不代替用户登录 AIT 网页或客户端，也不保存任何 AIT 账号凭据。
- 不修改本插件目录、运行时配置或用户的 `mcp.json`；需要变更配置时给出命令由用户执行。
- 用户要求批量操作时，先给全量清单与影响面，再按确认结果分批执行，并汇报每一批的实际结果。
