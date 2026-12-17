# mcode-quota-bar（套餐用量）

[English](README.md) | 简体中文

<p align="center"><img src="icon.png" width="96" alt="mcode-quota-bar icon" /></p>

**mcode-quota-bar**（在 MiniMax Code 中显示为「套餐用量」）是一个 MiniMax Code 桌面端扩展（Desktop Extension），让你不用离开对话，就能看到 **OpenCode Go** 与 **智谱 GLM Coding Plan** 订阅的套餐用量。

## 预览

输入框上方状态栏：

![状态栏](docs/preview-band-zh.png)

详情面板：

![套餐用量面板](docs/preview-pane-zh.png)

## 功能

- **状态栏（输入框上方）**：为每个在 MiniMax Code 自定义模型（`~/.minimax/config.yaml` 的 `custom_provider`）中已添加并启用的受支持套餐显示一行紧凑状态，按额度窗口显示已用百分比：
  - `OpenCode Go`：5 小时、每周、每月窗口。
  - `智谱 Coding`：5 小时 Token、每周 Token、每月 MCP 窗口。
  - 未添加任何受支持套餐或套餐已停用时，状态栏整体隐藏。
- **详情面板**：点击状态栏中的 **详情** 按钮，在侧边面板中查看进度条、已用百分比、重置倒计时，并可手动刷新。「说明」卡片只显示已添加套餐对应的控制台链接。
- **提醒**：任一窗口达到 80% 显示「偏高」标签；达到 100% 显示「已用尽」标签。
- **自动刷新**：会话启动时、每 1 分钟、每轮对话结束后（15 秒节流）以及手动刷新。
- **更稳的刷新与清晰状态**：缺少凭据、HTTP 错误和网络失败都会在面板中说明。自带服务会对瞬时错误自动重试一次（网络失败、超时、HTTP 408/425/429/5xx、无效 JSON 或响应缺少预期字段；会遵循 `Retry-After`，401/403 不重试），成功结果缓存 20 秒，并合并同时发起的刷新请求。单次刷新失败保持静默。同一套餐连续 2 次失败后，继续显示上一次成功的数据并标注「数据过期」和错误原因；只有没有任何历史数据时才显示「查询失败」。用量服务本身的调用连续 2 次失败才显示「刷新失败」。

## 示例

在 MiniMax Code 桌面端对话中发送下面这句话，或直接看输入框上方的状态栏：

```text
查看 OpenCode Go 和智谱 Coding Plan 的套餐用量
```

预期结果：状态栏显示两行，例如 `OpenCode Go 5h 2% · 周 13% · 月 85%` 和 `智谱 Coding 5h 1% · 周 82% · MCP 9%`；任一窗口达到 80% 会出现「偏高」标签。点击 **详情** 打开「套餐用量」面板，每个窗口都有进度条、已用百分比和重置时间。

## 安装到 MiniMax Code

本仓库本身就是一个桌面扩展包，仓库根目录就是扩展包根目录（`.minimax-plugin/plugin.json` 直接在根目录下）。有两种安装方式：

**从 Git 仓库导入（桌面端）：** 在 MiniMax Code 桌面端打开「导入插件」对话框，选择「从 Git 仓库导入」，填入 `https://github.com/chimyves/mcode-quota-bar`。仓库必须公开；GitHub 仓库也可指定子目录。该界面可识别 MiniMax Plugin 格式的扩展包。导入完成后，在插件管理中确认「套餐用量」已启用。

**克隆到插件目录：** 把仓库克隆或下载到 MiniMax Code 插件目录下的 `mcode-quota-bar` 文件夹，然后打开 MiniMax Code，在插件管理中确认「套餐用量」已启用（若未立即出现可重启 MiniMax Code）。它是本地插件，无需上架市场即可运行。

```powershell
git clone https://github.com/chimyves/mcode-quota-bar "$env:USERPROFILE\.minimax\plugins\mcode-quota-bar"
```

```bash
git clone https://github.com/chimyves/mcode-quota-bar ~/.minimax/plugins/mcode-quota-bar
```

文件夹名保持为 `mcode-quota-bar`，且仓库根目录就是扩展包根目录，不要再套一层。如果 MiniMax Code 使用了自定义数据目录，则放到该数据目录的 `plugins/mcode-quota-bar` 下。

更新已克隆的安装：在已安装的 `mcode-quota-bar` 文件夹中执行 `git pull` 后重新加载或重启 MiniMax Code（或重新从 Git 仓库导入）。如果从其他目录的开发副本复制，不要带 `.minimax-plugin/types/` 和 `tsconfig.json`（它们由扩展工具生成）。

## 环境要求
- MiniMax Code 桌面端（支持 Plugin Extension；状态栏与面板只在桌面端本地会话中显示）。
- `PATH` 中有 Node.js（`node`）：扩展自带的 MCP 服务 `usage-server.mjs` 通过 `node ./usage-server.mjs` 启动。
- 在 MiniMax Code 自定义模型（`~/.minimax/config.yaml` → `custom_provider`）中至少添加并启用一个受支持套餐，并有其本机凭据。当前支持用量查询的套餐类型为 OpenCode Go 与智谱 Coding Plan；其他自定义模型没有公开用量接口，不会显示：
  - **OpenCode Go**：OpenCode 保存在 `~/.local/share/opencode/auth.json` 的 key（provider `opencode-go`）、环境变量 `OPENCODE_GO_API_KEY`，或 `~/.minimax/config.yaml` 中的 `custom_provider.opencode-go` 条目。
  - **智谱 GLM Coding Plan**：`~/.minimax/config.yaml` 中智谱 `custom_provider` 条目的 key（例如 `zhipu-ai-coding-plan`）、环境变量 `ZHIPU_API_KEY` 或 `ZAI_API_KEY`、OpenCode auth 条目（如 `zhipu` / `zai` / `zai-coding-plan`），或 Claude Code `~/.claude/settings.json` 中指向 `bigmodel.cn` / `z.ai` 的 `ANTHROPIC_AUTH_TOKEN` + `ANTHROPIC_BASE_URL`。
- 可选覆盖配置：`~/.config/mcode-quota-bar/config.json`，字段 `opencodeGoKey`、`zhipuKey`、`zhipuPlatform`（`"cn"` 或 `"global"`）；可用环境变量 `MCODE_QUOTA_BAR_CONFIG` 指定其他路径。

## 支持的平台

- Windows / macOS / Linux 上的 MiniMax Code 桌面端本地会话，且 `PATH` 中有 Node.js。
- 主 Agent 也能看到本插件 `mcode-quota-bar` MCP 服务提供的单个无参数工具 `get_usage`。

## 数据与网络

- **本地读取**：OpenCode 的 `auth.json`、MiniMax Code 的 `~/.minimax/config.yaml`（`custom_provider` 条目）、`~/.claude/settings.json`、上述可选配置文件、相关环境变量，以及 MiniMax Agent 的 `minimax-agent-config.json`（仅读取 `config.language` 以决定界面语言）。凭据只留在本机。
- **网络请求**：只请求服务方的用量接口：
  - `https://opencode.ai/zen/go/v1/usage`，请求头 `Authorization: Bearer <OpenCode Go key>`。
  - `https://open.bigmodel.cn/api/monitor/usage/quota/limit`（国内）或 `https://api.z.ai/api/monitor/usage/quota/limit`（国际），请求头 `Authorization: <智谱 key>`。
- **返回与展示**：已用百分比、重置时间、套餐名以及可选的 MCP 用量计数。不读取也不发送对话内容，不收集遥测；密钥不会写入日志或扩展状态。
- **MCP 权限**：自带服务是本地 stdio 进程，只在扩展启用期间由 MiniMax Code 启动；`ctx.mcp.call` 遵循 Agent 的权限规则。

## 包结构

```text
mcode-quota-bar/
  .minimax-plugin/plugin.json   扩展清单（hooks 与自带 MCP 服务）
  hooks/hooks.json              "modules": ["./register.tsx"]
  hooks/register.tsx            状态栏、面板与刷新逻辑
  hooks/state.ts                会话内状态定义
  hooks/register.test.tsx       扩展宿主测试
  usage.mcp.json                自带 stdio MCP 服务定义
  usage-server.mjs              本地用量查询服务（Node.js）
  docs/preview-*.png            README 预览截图（中文与英文）
  icon.png, README.md, README.zh-CN.md, LICENSE
```

这是 Desktop Extension 包：故意没有根 `plugin.json`，因此 MiniMax Code 桌面端会读取 `.minimax-plugin/plugin.json` 及其 hook 模块。

## 开发与验证

- 在 MiniMax Code 桌面端对包目录运行 `extension test`：11 个测试全部通过。
- 运行 `extension preview`：可在当前对话的状态栏与侧边面板中查看实时用量。

## 界面语言

状态栏、面板与用量提示会自动跟随 MiniMax Code 的界面语言：自带 MCP 服务读取 MiniMax Agent 用户数据目录下 `minimax-agent-config.json` 的 `config.language`（读不到时回退到 `MAVIS_ELECTRON_LOCALE`、`LANGUAGE`/`LANG` 与系统语言），支持中文和英文。切换 MCode 语言后，下一次刷新（最长 1 分钟，或手动点「刷新」）即生效。
