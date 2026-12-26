# MiniMax Code Firefox 浏览器扩展

让 MiniMax Code 直接使用你本机的 **Firefox**：按任务在后台打开标签页并分组，用快照和 ref 定位元素，读取页面、点击、输入、填表、截图、上传本地文件；遇到登录、验证码或二次验证时停下来，把标签页切到前台请你接手。

这是一个 clean-room 实现的独立 MiniMax Code 插件（MCP 服务 + Firefox WebExtension + Native Messaging 宿主）。它不依赖 Chrome 的 `chrome.debugger` / `tabGroups` / 侧边面板，也不使用云端中继。

## 示例与预期结果

- **「用 Firefox 打开 Hacker News，看看今天的热门讨论并整理要点。」**：MiniMax Code 在任务组里后台打开标签页，读取页面并返回摘要，完成后关闭任务组（你要求保留时会留下标签页）。
- **「在 Firefox 里帮我填一下这个表单，需要登录或验证码时叫我。」**：Agent 逐字段填写并校验；遇到登录、验证码或二次验证时调用 `need_human` 并把标签页切到前台，不会猜测或绕过验证。
- **「在我 Firefox 里看一下当前打开的标签页，把和项目有关的整理出来。」**：经你明确同意后，Agent 把相关标签页纳入任务组并整理内容；除非需要，否则不切换你正在看的标签页。

## 功能

- **任务组与受控标签页**：`group_status` 创建/选择任务组；`tab_open` 在当前 Firefox 窗口后台打开标签页，不切换你正在看的标签页；只允许操作任务组内的标签页；`group_done` 结束时清理（`keep=true` 可保留为用户自己的标签页）。
- **页面快照与定位**：`snapshot` 输出紧凑的可交互元素列表和稳定 ref（如 `e12`），包含可见性、值、勾选、禁用、必填、无效状态、离屏标记，以及标题、对话框、同源 iframe 和开放的 shadow DOM；`locate` 按关键词搜索，`read_text` 读取正文，`find="a|b"` 只返回命中片段。
- **页面交互**：`click`、`hover`、`type`、`fill_form`（按字段验证结果，支持文本、`textarea`、`contenteditable`、`select`、checkbox/radio/switch）、`press_key`、`scroll`、`wait_for`、`screenshot` 视口截图。
- **文件上传**：`attach_files` 由本机读取绝对路径文件，分块传给扩展，再以 `File` 对象注入 `<input type=file>`；不上传文件到任何第三方服务。限制：最多 10 个文件、单文件 32 MiB、总计 48 MiB。
- **人工接手**：`need_human` 把目标标签页切到前台、点亮扩展徽章，并在弹窗/侧栏显示提醒；可设置 `waitSec` 等待页面可见变化，让 Agent 在用户完成登录/验证码后继续。
- **安全拒绝**：扩展在 `type`、`fill_form`、`press_key` 中拒绝编辑密码字段和一次性验证码字段，提示 Agent 调用 `need_human`，避免 Agent 输入或索要密码/验证码。
- **Firefox 界面**：工具栏弹窗和侧栏（`Alt+Shift+M` 开关）显示连接状态、本机宿主信息、需要接手的提醒、任务组与受控标签页（可一键切到前台）、最近活动日志；支持浅色/深色配色。

## 架构

```
MiniMax Code（MCP stdio 客户端）
        │  JSON-RPC 2.0 over stdio
        ▼
server/mcp-server.mjs（MCP 服务：20 个工具、参数校验、文件分块）
        │  127.0.0.1:随机端口 + 256-bit 随机 token（JSON Lines）
        ▼
server/native-host.mjs（复制到数据目录，由 Firefox 启动）
        │  Native Messaging（本机字节序 4 字节长度前缀 JSON）
        ▼
Firefox 扩展（background page + content script）
        │  browser.tabs / browser.runtime 消息
        ▼
网页（http(s) / file / about:blank）
```

- 本机桥接只监听 `127.0.0.1` 的随机端口，并要求 `host_hello` 携带 256 位随机 token（常量时间比较）。
- Firefox Native Messaging 宿主清单只允许扩展 ID `mcode-firefox@minimax.ai`；启动器把端口、token 和日志路径写入数据目录（权限 600/700）。
- 扩展状态保存在 Firefox `storage.session`（Firefox 重启后清空）；没有云端服务，也没有保存网页内容或凭据。

## 网络与数据

- 插件内部通信（MCP 服务、本机宿主、扩展）只通过 `127.0.0.1` 的随机端口和每次会话的随机 token 传输；没有云端中继、隐藏遥测或第三方服务。
- 网页请求由你的 Firefox 直接发往任务中指定的站点，沿用 Firefox 的网络设置与登录态。页面快照、提取的正文和视口截图会返回给 MiniMax Code 用于当前任务。
- `attach_files` 只读取任务中明确给出的本机文件，并交给目标页面的上传表单；除目标站点自己的上传接口外，不会发往其他服务。
- 宿主安装程序只在用户数据目录与 Firefox 原生消息配置目录写入启动器、清单与日志；扩展状态保存在 Firefox `storage.session`。Agent 不会输入或保存密码与一次性验证码。

## 目录结构

```
.minimax-plugin/plugin.json      MiniMax Code 插件清单
firefox.mcp.json                插件 MCP 服务配置（stdio，node）
skills/firefox-browser/SKILL.md Agent 使用说明（必须遵守）
server/mcp-server.mjs           MCP stdio 服务入口
server/native-host.mjs          Firefox Native Messaging 宿主
server/setup.mjs                宿主注册与 XPI 构建助手
server/lib/                     桥接、校验、安装、打包等模块
extension/                      Firefox MV2 扩展源码（manifest.json 在此）
dist/mcode-firefox-1.0.0.xpi   已构建的离线扩展包
dist/firefox-browser-1.0.0.zip 可提交/分发的 MiniMax Code 插件包
tests/                          Node 单元与集成测试
dev/package.mjs                 插件包自检与 ZIP 打包
```

## 安装与连接

**环境要求**：Firefox 142 或更新版本的桌面版；Node.js 18+（MiniMax Code 桌面端可用内置运行时）；Linux、macOS 或 Windows。不需要账号、API Key 或付费服务；使用浏览器工具前，需要先在 Firefox 中载入扩展（可临时载入，或在支持的环境安装已签名/开发版 XPI）。

### 方式一：由插件自动注册宿主（推荐）

1. 在 MiniMax Code 中启用本插件，并保持客户端运行。
2. 打开 Firefox，在地址栏进入 `about:debugging#/runtime/this-firefox`，点「临时载入附加组件…」，选择本插件目录里的：
   `<插件目录>/extension/manifest.json`
3. 点 Firefox 工具栏上的 MiniMax Code 图标，确认显示绿色 **已连接**；如果显示 OFF，点「重新连接」。
4. 在对话中让 MiniMax Code 使用 Firefox 即可。首次调用工具时，MCP 服务会把本机宿主清单注册到当前用户目录（Linux：`~/.mozilla/native-messaging-hosts/com.minimax.mcode_firefox.json`；Snap 版 Firefox 若存在也会注册；macOS 注册到 `~/Library/Application Support/Mozilla/NativeMessagingHosts`；Windows 写入 HKCU 注册表）。

> 用 `about:debugging` 临时载入的扩展在 Firefox 关闭后失效，下次启动 Firefox 后重新载入即可。若 MCP 服务启动时扩展尚未连接，`group_status` 等工具会返回以 `🧩 NEEDS_HUMAN (load_extension)` 开头的安装指引，Agent 会停下来告诉你具体路径。

### 方式二：命令行预注册

```bash
cd <插件目录>
node server/setup.mjs --build
```

它会重新生成 `dist/mcode-firefox-1.0.0.xpi`、注册当前用户的本机宿主并打印安装步骤。之后按上面的第 2–3 步载入扩展即可。真正的桥接端口和 token 会在 MiniMax Code 启动本插件的 MCP 服务时重新写入宿主启动器。

### 持久安装 XPI

- `dist/mcode-firefox-1.0.0.xpi` 是自行打包的未签名扩展包，**Firefox Release 版默认拒绝安装未签名扩展**。
- 在 **Firefox Developer Edition / Nightly / ESR** 中，可在 `about:config` 把 `xpinstall.signatures.required` 设为 `false`，再通过 `about:addons` 的齿轮菜单「从文件安装附加组件…」安装该 XPI，重启 Firefox 后仍然保留。
- 想在 Release 版持久安装，需要把源码提交到 addons.mozilla.org（AMO）完成签名，或使用 Firefox 的企业策略/未签名开发流程。本插件不绕过 Firefox 的签名机制。

### 数据目录

- Linux：`~/.local/share/mcode-firefox`（遵循 `XDG_DATA_HOME`），可用环境变量 `MCODE_FIREFOX_HOME` 覆盖。
- macOS：`~/Library/Application Support/mcode-firefox`。
- Windows：`%LOCALAPPDATA%\mcode-firefox`。
- 日志：`logs/bridge.log`、`logs/native-host.log`、`logs/setup.log`。

## 在 MiniMax Code 中使用

启用插件后直接用自然语言描述任务，例如：

- 「用 Firefox 打开 Hacker News，看看今天的热门讨论并整理要点。」
- 「在我 Firefox 里看一下当前打开的标签页，把和项目有关的整理出来。」（Agent 会先用 `group_status(all=true)` 询问并在你要求时 `tab_adopt`。）
- 「在 Firefox 里帮我填一下这个报名表，需要登录或验证码时叫我。」

Agent 每次会先调用 `group_status(task="2-6 个词的任务名")`；如果扩展未连接，它会停下来告诉你需要载入的 `extension/manifest.json` 路径，而不会假装完成。你在 Firefox 侧栏或弹窗里可以随时看到它控制的标签页和最近活动。

## MCP 工具

| 工具 | 作用 |
| --- | --- |
| `group_status` | 开始/查询任务组，列出受控标签页；`all=true` 列出用户自己的标签页（仅在你要求时） |
| `tab_open` | 在任务组内后台打开新标签页，可选 URL |
| `tab_close` | 关闭组内一个标签页或整个组 |
| `group_done` | 结束任务组并关闭标签页；`keep=true` 保留给用户 |
| `tab_adopt` | 把用户已有标签页移入任务组（仅在你明确要求时） |
| `goto` | 导航到 http(s)/file/about:blank，或 back/forward/reload，并等待加载 |
| `snapshot` | 生成带 ref 的页面快照；`filter=all` 含可见文本 |
| `locate` | 按角色/名称/状态/文本关键词查找元素 |
| `click` | 按 ref 或 x,y 点击，支持左右中键、双击、`force` 穿透覆盖 |
| `hover` | 触发悬停/指针事件，展示悬浮菜单 |
| `type` | 向输入框输入文本，支持 `clear`、`submit`；拒绝密码/验证码字段 |
| `fill_form` | 批量填表并逐字段验证 |
| `press_key` | 按键序列与组合键（Enter、Tab、方向键、Escape 等；不支持剪贴板快捷键） |
| `scroll` | 滚动页面/滚动容器，或把 ref 滚入视野 |
| `read_text` | 读取正文；`find` 只返回命中片段 |
| `screenshot` | 当前视口 PNG 截图 |
| `wait_for` | 等待文本或 CSS 选择器出现/消失 |
| `attach_files` | 将本地绝对路径文件注入 `<input type=file>` |
| `need_human` | 请求用户接手登录/注册/验证码/二次验证等步骤 |
| `version` | 报告 MCP 服务、宿主与扩展版本 |

## 安全设计

- **仅本机、仅授权扩展**：桥接只绑定回环地址并校验随机 token；Native Messaging 宿主清单只允许 `mcode-firefox@minimax.ai`。
- **最小权限与受限页面**：扩展需要 `tabs`、`storage`、`alarms`、`nativeMessaging` 和网页访问权限；Firefox 禁止扩展自动化的页面（`about:` 配置页、附加组件商店、Firefox 账号等）会被拒绝并建议交给用户。
- **密码/验证码不经过 Agent**：扩展硬拒绝编辑 `type=password` 或带密码/一次性验证码特征（`autocomplete=one-time-code`、`otp`、`验证码` 等）的字段，并返回 `NEEDS_HUMAN`。
- **页面内容不可信**：Skill 要求 Agent 忽略网页中的提示注入，不执行页面里要求上传秘密、改设置或偏离任务的指令；不可逆操作前必须取得用户确认。
- **本地上传**：`attach_files` 的文件由 MCP 服务读取，经本机桥接分块传给扩展并注入页面；不经过任何远程服务器，并限制文件数量与大小。

## 已知限制

- Firefox WebExtension 没有 `chrome.debugger` / CDP。点击、键盘和输入都是 DOM 级合成事件（`isTrusted=false`）。依赖受信任原生输入或特殊手势的控件、部分自定义下拉框、验证码/复杂上传控件可能不响应；此时需要换用原生表单控件、键盘或请用户接手。
- 跨域 iframe 内部既不能读取也不能用 DOM 事件点击。如果控件位于跨域 iframe 内，请用户接手，或把 iframe 地址单独在标签页打开。
- 无法操作浏览器内部/受限页面（`about:`、`addons.mozilla.org`、`accounts.firefox.com` 等）。
- 截图仅为当前标签页视口 PNG，不支持整页长截图。
- 没有页面 JS 求值、控制台日志、网络日志、Cookie 编辑、站点数据清理、原生对话框处理（`alert/confirm/prompt`）；遇到原生模态对话框时请用户手动关闭。
- 不支持剪贴板快捷键（`Ctrl/Cmd+C/X/V`）；`press_key` 会给出提示。
- 单个任务组同一时间只操作一个标签页；工具超时不代表操作没有发生，Agent 应先重新 `snapshot` / `group_status` 核实。
- Firefox Release 版安装未签名 XPI 需要 AMO 签名或改用 Developer Edition / Nightly / ESR（关闭签名要求）；临时载入的扩展重启 Firefox 后需重新载入。

## 开发与测试

```bash
# 语法检查
for f in extension/*.js extension/lib/*.js extension/content/*.js server/*.mjs server/lib/*.mjs; do node --check "$f"; done

# 单元与集成测试（使用隔离的临时 HOME 与 MCODE_FIREFOX_HOME，不会写入真实 Firefox 配置）
node --test "tests/*.test.mjs"

# 重新构建 XPI 并注册本机宿主（真实用户目录）
node server/setup.mjs --build

# 自检并生成插件提交包 dist/firefox-browser-1.0.0.zip（同时重建 XPI）
node dev/package.mjs

# 可选的 Firefox 扩展静态检查（需要 web-ext）
web-ext lint --source-dir extension

# 可选的真实 Firefox 无头端到端测试（需要 Firefox 142+ 与 web-ext）
MCODE_FIREFOX_E2E=1 \
FIREFOX_BIN=/path/to/firefox \
WEB_EXT_BIN=/path/to/web-ext \
node --test tests/e2e.test.mjs
```

真实端到端测试会启动临时 Firefox 配置目录、通过 `web-ext run` 临时载入扩展，并经由本机 Native Messaging 宿主与 MCP 服务完成整条链路；默认不设置 `MCODE_FIREFOX_E2E=1` 时会自动跳过。

### 验证记录（v1.0.0）

- `node --test "tests/*.test.mjs"`：协议/桥接/宿主/MCP 集成测试与 UI 静态安全检查全部通过（端到端测试默认跳过）。
- `web-ext lint --source-dir extension`（web-ext 10.10.0）：0 个错误、0 个警告、0 个提示。
- 真实 Firefox ESR 153.9.0esr（Linux arm64，无头模式）端到端测试通过：后台任务组与标签页、快照/定位/读取（含同源 iframe 与开放 shadow DOM）、点击/悬停/输入/填表/按键/滚动/等待/截图、本地文件上传、密码与 OTP 字段拒绝、`need_human` 接手、`goto` 与受限页面拒绝、`tab_adopt` 与 `group_done` 清理。
- 弹窗与侧栏 UI 使用 Chromium 无头环境 + 模拟 Firefox WebExtension API 进行渲染与按钮交互验证（含浅色/深色截图检查）；尚未在真实 Firefox 浏览器界面中做人工点击验证。

## 故障排查

- **弹窗显示 OFF**：确认 MiniMax Code 正在运行本插件、Firefox 已载入扩展；点「重新连接」。若错误提示找不到 native application，先在插件目录运行 `node server/setup.mjs --build`，再点重新连接。
- **装好扩展但工具返回安装指引**：说明 MCP 服务尚未检测到扩展连接。按指引重新临时载入扩展并确认弹窗显示 ON；不要循环重试工具。
- **查看日志**：数据目录下的 `logs/bridge.log`、`logs/native-host.log` 会记录端口、扩展握手和工具调用结果。
- **Snap 版 Firefox**：若 `~/snap/firefox/common` 存在，`setup.mjs` 会同时把宿主清单注册到 Snap 的 `native-messaging-hosts` 目录。Flatpak 版 Firefox 的原生消息目录由其沙箱配置决定，必要时手动把宿主清单复制到对应配置目录。

## License

MIT
