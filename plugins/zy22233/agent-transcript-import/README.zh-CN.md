# Agent 工作内容导入

你在另一个 AI 编码工具（Codex、Claude Code、CodeBuddy、Trae、WorkBuddy、Qoder）里刚把一个任务做完，现在想回到 MiniMax Code 接着做。手工把那份会话记录复制回来既慢又丢信息。这个插件把磁盘上的会话转录转成可读 Markdown，让 Agent 直接读取，再提炼成一份简短的交接摘要。

## 试一下

```text
列出这台机器上存的 Codex 会话，把最近一个导入到当前对话，并总结它改了什么、定了什么、还有什么没做完。
```

预期结果：生成一份 `imported/codex-2026-12-10.md` 这样的 Markdown 转录，Agent 给出总结，并额外产出 `imported/<名字>-handoff.md`，写清做了什么、产出了哪些文件、做了哪些决策及原因、还剩哪些未完成项。

## 插件里有什么

- `skills/agent-transcript-import/SKILL.md` —— 扫描本机转录、转换、并把结果带进当前对话
- `skills/mcode-cross-session-import/SKILL.md` —— 把 MiniMax Code 内其它对话、其它 Agent、子 Agent 的产出带进当前对话
- `scripts/discover_transcripts.py` —— 跨多个 agent 目录列出候选转录，按时间倒序
- `scripts/Import-AgentTranscript.ps1` —— PowerShell 5.1 转换器，不需要 Python
- `scripts/import_agent_transcript.py` —— 跨平台转换器，支持 `--clean-only`、`--tail`、`--grep`、`--max-chars`
- `scripts/labels.zh-CN.json` —— PowerShell 转换器的输出标签，单独放是为了让 Windows PowerShell 5.1 能按 ASCII 解析脚本

支持的转录格式：Codex rollout JSONL（`type` 为 `session_meta` / `response_item` / `event_msg`）、Claude Code 与 CodeBuddy 风格（`type` 为 `user` / `assistant` 且内嵌 `message`）、以及带 `role` 和 `content` 的通用 JSONL。环境信息、系统提示这类噪音块会被自动丢弃。

## 运行要求

- **Windows 10/11**：系统自带 Windows PowerShell 5.1 即可完成转换；另可选任意 Python 3.8+ 用于扫描和 Python 转换器
- **macOS / Linux**：Python 3.8+（`python3`）；PowerShell 转换器仅限 Windows
- 不需要账号、API Key、付费服务，也不需要安装任何依赖包

## 这个插件不会做的事

- **不碰凭据**：绝不读取、写入、索取或传输 API Key、令牌、密码、Cookie 等任何认证信息
- **不联网**：脚本全部在本机运行，不建立任何 TCP / UDP / WebSocket 连接，不调用远程服务，没有任何遥测或统计
- **不改原始数据**：脚本只读取你指定的转录文件，只写出你指定的输出文件，原 agent 目录始终不被修改
- **不捆绑安装包、原生二进制或软链接**

## 数据处理

- **读取**：主目录下已存在的转录 JSONL，例如 `~/.codex/sessions`、`~/.claude/projects`、`~/.codebuddy/projects`、`~/.trae-cn/memory/projects`、`~/.workbuddy/projects`、`~/.qoder/logs/sessions`。选中的文件在内存中解析
- **写出**：你指定路径上的一份 Markdown，以及同目录下可选的交接摘要
- **不会读取或外传**：不上传任何内容，不会有数据离开本机

## 支持平台

- **Windows 10/11** —— 已验证。Windows PowerShell 5.1 转换一份 7.6 MB 的 Codex 转录（85 次工具调用）约 3 秒，Python 转换器产出的转录结构一致
- **macOS / Linux** —— Python 转换器可移植（仅用标准库，无第三方依赖），但本次提交未在非 Windows 主机上实际执行

## 兼容性说明

根目录 `plugin.json` 是可移植的 Agent Plugins 1.0 清单，直接从本仓库安装时获得两个 Skill 和全部脚本。MiniMax 专用的 `.minimax-plugin/plugin.json` 额外声明了显示名、图标、深色图标、分类与示例提问，这些声明在通过 MiniMax Code 桌面端或市场同步安装时才会生效。
