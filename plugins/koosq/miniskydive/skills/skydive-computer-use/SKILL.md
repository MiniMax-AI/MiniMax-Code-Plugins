---
name: skydive-computer-use
description: 在 macOS 上通过 MiniSkydive 插件（miniskydive MCP）观察并操作桌面：截图、按截图像素坐标点击/输入/滚动/拖拽、在画布上绘制图形、在屏幕最上层叠加墨迹/标签/字幕、启动应用或打开网址。当用户要求"帮我点/打开/输入/截图/在屏幕上画/圈出这个按钮/看看屏幕上是什么"等桌面操作时使用。
---

# MiniSkydive Computer Use（macOS 桌面操作）

使用 `miniskydive` MCP 服务的 `computer_screenshot` / `computer_action` / `computer_open` / `skydive_status`。
操作前如不确定权限/环境，先调用 `skydive_status`（会显示辅助功能、屏幕录制权限、显示器、当前光标与前台应用）。

## 操作闭环（必须遵守）

1. 先用 `computer_screenshot` 看当前屏幕，记下返回的 `resolution=WxH`。所有坐标都是这张**最新截图**的像素坐标：左上角 `(0,0)`，右下角 `(W,H)`。
2. 每个坐标必须从最新截图里读出（从左边缘量 x、从上边缘量 y），不要凭记忆猜。
3. 普通 UI 操作一次只发一条命令，看返回的后置截图确认结果后再发下一条；不要盲点连招。
4. 坐标失效时（窗口滚动/缩放/切换后）重新 `computer_screenshot`。
5. 破坏性或不可逆操作（删除文件、发送消息/邮件、付款、提交表单、改系统安全设置）必须先向用户确认。
6. 后台改了窗口状态时（切应用、打开新页面），等 `settle_ms`（默认 220，可调大到 600–1500）再截图确认。
7. 若返回里出现权限警告，按提示让用户在 系统设置 → 隐私与安全性 中给 MiniMax Code 授权“辅助功能”和“屏幕录制”。

## computer_action 命令语法

一次可传多行（字符串或数组），按顺序执行，默认返回后置截图。`dry_run: true` 只校验不真正操作。

- **鼠标**：`move X Y`、`click X Y [left|right|middle]`、`double_click X Y`、`right_click X Y`、`drag X1 Y1 X2 Y2`、`mouse_down X Y`、`mouse_up X Y`、`scroll X Y DX DY`（DY>0 向下滚，DY<0 向上滚；像素单位）
- **键盘**：`type "文本"`（≤64 个可打印 ASCII 字符用真实键码+Shift 输入；中文/换行/长文本自动走剪贴板粘贴并恢复原剪贴板）；`press KEY`（enter/return、esc/escape、tab、space、delete/backspace、forwarddelete/del、home/end、pageup/pagedown、left/right/up/down、f1–f12、字母、数字、符号）；`hotkey KEY+KEY`（修饰键 cmd/command、ctrl/control、alt/opt/option、shift，如 `hotkey cmd+shift+4`、`hotkey cmd+q`）
- **应用/网址**：`open_app "App 名"`（内置别名：微信、浏览器/Chrome、Safari、访达/Finder、终端/Terminal、备忘录/Notes、计算器、日历、邮件、音乐、飞书/Lark、钉钉、VS Code、预览、无边记/Freeform、系统设置…；找不到时会再按 .app 名搜索 /Applications）；`open_url "https://..."`
- **等待/语音/收尾**：`wait MS`（≤5000）、`say "要念出来的话"`（macOS TTS 朗读并记入 Computer Memory）、`done "总结"`、`escalate "原因"`、`noop`
- **画布内绘制**（拖真实鼠标，用于画图应用/白板/网页画布；需先把画笔或画板准备好）：`stroke X1 Y1 X2 Y2 ...`（Catmull-Rom 平滑曲线）、`circle CX CY R [SEGMENTS]`、`ellipse CX CY RX RY [ANGLE]`
- **叠加层 HUD**（透明置顶、不抢鼠标、不会点中任何东西，默认显示 10000 ms，可用 `ttl=MS` 调整）：
  - `pen X1 Y1 X2 Y2 ... [color=...] [width=N] [ttl=MS]` — 不透明墨迹曲线
  - `marker X1 Y1 X2 Y2 ... [color=...] [width=N] [ttl=MS]` — 半透明荧光笔
  - `circle CX CY R color=... [width=N] [ttl=MS]` / `ellipse CX CY RX RY [ANGLE] color=... [width=N] [ttl=MS]` — **带 `color=`** 时画在叠加层（零鼠标抢占）；**不带 `color=`** 时拖鼠标在画布上画
  - `label X Y "文本" [color=...] [bg=on|off] [ttl=MS]`、`caption "字幕" [ttl=MS]`、`clear`（清除所有叠加层）
  - 颜色：`coral rose amber gold sky mint violet white ink`，以及 `red blue green yellow purple pink orange cyan teal indigo brown gray black` 等，或 `#RRGGBB`
- 也支持 JSON 行：`{"verb":"click","x":100,"y":200}`

## 常用套路

- **回答“屏幕上有什么/总结这个页面”**：`computer_screenshot`（需要文字细节时加 `ocr: true`，或读记忆里已有的 OCR）后直接回答，不必点击。
- **圈出/标注某个按钮或文字**：先截图量出中心与半宽/半高，发 `ellipse CX CY RX RY 0 color=coral width=6 ttl=8000`（矩形/宽目标，RX/RY 取目标一半宽高）或 `circle CX CY R color=coral width=6`（圆形目标），需要说明时配 `label`，底部字幕用 `caption`。这些命令不移动鼠标、不会点中页面；用完可以 `clear`。
- **在画板里画一朵花/图形**：`open_app "Freeform"` → 截图确认画板 → 一次发多条叠加层 `circle ... color=... width=16`（花瓣用 `ellipse ... ANGLE color=...`）+ `pen ... color=...` 曲线；若用户要画进别的绘图应用（Preview/备忘录画笔/网页画布），则用不带 `color=` 的 `circle/ellipse/stroke/drag` 拖鼠标。
- **需要打开应用/网址时**优先 `computer_open` 或 `open_app`/`open_url`，不要用 Spotlight 或点地址栏。
- **自主代理/校验**：见技能 `skydive-fast-slow`；**历史屏幕回溯**：见技能 `skydive-computer-memory`。

## 限制与说明

- 坐标基准是最近一次截图（`computer_screenshot` 或动作返回的后置截图，保存在插件数据目录 `state/latest-frame.json`）；超过 15 分钟没有截图时 `computer_action` 会先自动补一张。
- `computer_delegate` 仅在用户本机运行原版 MiniSkydive 守护进程（`http://127.0.0.1:8790`）时可用，否则会返回明确提示。
- 本插件的系统操作后端只支持 **macOS** 主机；原版的 Windows/Linux/Android ADB 执行器未移植。
- 应用/窗口标题来自 CGWindowList；缺少“屏幕录制”权限时截图为空且拿不到窗口标题，缺少“辅助功能”权限时键鼠事件会被系统吞掉。
