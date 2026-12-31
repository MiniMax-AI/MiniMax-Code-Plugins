# OpenCode Go 用量

简体中文 | [English](README.md)

一个 MiniMax Code 桌面端插件扩展：在输入框上方的状态栏实时显示 OpenCode Go 套餐额度，并在详情面板里提供月度用量趋势折线图和到期预测。

> 非官方社区插件，与 OpenCode 或 MiniMax 官方无隶属或背书关系。“OpenCode Go” 是 OpenCode 提供的独立付费订阅。

## 功能

- **输入框上方状态栏**：显示 `OpenCode Go`、最紧额度窗口的小圆环，以及 `5h x% · 周 x% · 月 x%`。只有在用量偏高（≥70%）、接近上限、已用尽、数据过期或读取失败时才显示提示标签。点击轻量「详情」按钮打开侧边面板，右侧刷新按钮可立即刷新；末尾的 × 仅在当前对话隐藏整条状态栏（新对话会自动显示），发送 `/opencode-go show` 可随时恢复。
- **详情面板**：显示月度已用额度、线性预测（“按当前速度，将达到 x%”）、SVG 折线图（绿色为已记录用量，橙色虚线为预测，灰色虚线为 100% 月度上限）、日均用量，以及 5 小时 / 每周 / 每月三个窗口和重置时间。
- **自动刷新**：MiniMax Code 运行期间每 5 分钟自动刷新；也可以在状态栏点刷新图标、在详情页点刷新，或运行 `/opencode-go refresh`。
- **斜杠命令**：`/opencode-go` 输出文字版额度报告；`/opencode-go refresh` 立即刷新；`/opencode-go hide` / `/opencode-go show` 隐藏或恢复当前对话的状态栏；`/opencode-go help` 查看用法。
- **MCP 工具**：内置的 `opencode-go-usage` 服务提供只读工具 `get_usage`，Agent 可以直接查询额度。

## 示例

向 Agent 提问：

> 看一下我的 OpenCode Go 套餐 5 小时、每周和每月额度

预期结果：Agent 调用 `opencode-go-usage/get_usage`，报告 5 小时滚动、每周、每月三个窗口的百分比；状态栏与详情面板显示相同的读数。

## 环境要求

- 支持插件扩展（Plugin Extension）的 MiniMax Code 桌面端。
- `PATH` 中有 Node.js 18 或更新版本（内置 MCP 服务是无第三方依赖的 Node.js ESM 脚本）。
- 一个 OpenCode Go 订阅及 API Key。OpenCode Go 是 OpenCode 的付费服务，本插件不提供订阅或额度。

## 安装

1. 把整个文件夹复制到 MiniMax Code 数据目录下的 `plugins/opencode-go-usage/`（数据目录通常为 `~/.minimax`，Windows 默认为 `%USERPROFILE%\.minimax`，自定义过则以设置为准）；或者在 MiniMax Code 的插件市场 →「创建」→「从 Git 仓库导入」中填入包含 `.minimax-plugin/plugin.json` 的目录地址。
2. 如果插件没有立即出现，重启 MiniMax Code；作为本地插件默认启用。
3. 确保 `PATH` 中有 Node.js，并准备好 OpenCode Go API Key（见下文）。

### 凭据

插件按顺序读取 OpenCode Go API Key：

1. 环境变量 `OPENCODE_GO_API_KEY`，其次 `OPENCODE_API_KEY`。
2. `$XDG_DATA_HOME/opencode/auth.json`，其次 `~/.local/share/opencode/auth.json`（OpenCode 登录后生成的文件，读取 `opencode-go` 或 `opencode` 条目）。

请勿把密钥写进插件包，也不要把 `auth.json` 提交到仓库。

## 隐私与数据

- **网络目标**：内置 MCP 服务只向 `https://opencode.ai/zen/go/v1/usage` 发送带 `Authorization: Bearer <key>` 的 `GET` 请求；点击「OpenCode Console」会在浏览器打开 `https://opencode.ai/console`。没有其他主机、遥测或统计。
- **凭据**：Key 仅在本机读取并用于上面的请求，不会写入磁盘、日志，也不会通过 MCP 工具返回。
- **本地数据**：MiniMax Code 插件存储会保存当前重置周期的月度百分比采样（最多 400 个点，存储键 `monthly-history.v1`），用于绘制本地趋势；除向 OpenCode 查询用量外，不上传任何数据。
- **预测**：预测线是按周期已过天数做的线性外推（`当前百分比 × 周期总天数 / 已过天数`）。OpenCode 用量接口不提供历史数据，因此历史曲线由本机每次刷新逐步累计；更新后尚未记录的前段会用虚线估算显示。

## 兼容性

本包是 **MiniMax Code 桌面端插件扩展（Plugin Extension）** 加内置 MCP 服务。状态栏、详情面板、`/opencode-go` 命令、自动刷新、图标/分类/示例问法都依赖桌面扩展运行时（`.minimax-plugin/plugin.json`）；MCP 工具 `get_usage` 也需要通过 MiniMax 清单加载。请不要在包根目录放 `plugin.json`：桌面端会优先加载根目录的 `plugin.json`，从而不再加载扩展模块。

## 开发与测试

在 MiniMax Code 桌面端用扩展工具对该目录运行 `test` / `preview`（测试运行器会识别 `hooks/*.test.tsx`）。项目没有构建步骤、npm 依赖或安装脚本。MCP 服务是标准输入输出版 JSON-RPC 进程，可直接运行 `node opencode-go-usage-server.mjs` 并发送 `initialize`、`tools/list`、`tools/call` 进行冒烟测试。

测试覆盖：状态栏摘要与详情按钮、面板窗口与图表、预测数学计算、历史采样与周期重置、SVG 图表标记、刷新失败与 Key 过期处理，以及 `/opencode-go` 命令。

## 许可证

[Apache-2.0](LICENSE)
