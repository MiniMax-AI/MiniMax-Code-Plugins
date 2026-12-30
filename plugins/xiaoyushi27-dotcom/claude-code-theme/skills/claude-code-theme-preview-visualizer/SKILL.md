---
name: claude-code-theme-preview-visualizer
description: 把 Claude Code 主题预览与检查流程生成的结构化结果渲染为 mavis.widget.v1 交互式主题预览（暗色/亮色切换、界面示例、关键对比度与色板）。当用户要求可视化或交互式预览 Claude Code 主题外观时使用；只消费上游结构化结果，不读取文件、不访问网络、不修改任何设置。
---

# Claude Code 主题预览 Visualizer

## 输入契约

- 只消费 `claude-code-theme:claude-code-theme-preview` 产出的结构化结果（`schemaVersion: "claude-code-theme-preview/v1"`），字段定义见 `references/data-schema.json`。
- 不自行读取 `appearance.json`、不调用外部服务、不编造缺失行或指标。若上游还没有结构化结果，要求上游先按业务 Skill 生成；不要从正文猜测数值。
- 结构化结果自带 `source`（`plugin`、`pluginVersion`、`file`），在 `mavis-meta.dataSource` 中保留来源说明。

## 开始之前

阅读本 Skill 目录下的 `references/genui-widget/SKILL.md` 及其链接的 `color-system.md`、`visual-rules.md`、`widget-patterns.md`、`widget-recipes.md`，并把它们视为同一份协议约束。主题样式只使用 `--mw-*` 宿主 token；预览区里的主题颜色来自数据，不得在 CSS 里写死调色板。

## 何时渲染

- 用户要求交互式预览 / 查看明暗效果 / 展示 Claude Code 主题配色与对比度，且结构化结果同时包含 `modes.dark` 和 `modes.light`，每个模式都有 `colors`、`code` 与至少一项 `checks`。
- 用户只要文字摘要、结构化结果为空 / 不完整 / 校验失败、或可视化运行环境不可用时，不渲染 Widget，改用上游文本结果。

## 组件选择

默认使用 `references/components.md` 的 `theme-preview-interactive` 配方，输出 `kind="interactive"` 的单一 Widget：

- `capabilities="resize"`；本 Visualizer 不使用 `sendPrompt`，所有明暗切换都在本地完成，不产生新的对话回合。
- 只输出一个 `<mavis-widget>`，放在已完成所有工具调用后的最终回复中；最终回复只保留简短说明，不重复 Widget 内容。
- 必须包含开头标签的 `version`、`kind`、`title`、`height`、`min-height`、`max-height`、`streaming="html-first"`、`capabilities`、`theme="app"`、`token-set`；块顺序为 `<mavis-meta>`、`<mavis-style>`、`<mavis-html>`、`<mavis-data name="themePreview" type="json">`、`<mavis-script>`、`<mavis-fallback>`。
- `<mavis-meta>` 至少含 `summary`、`dataSource`、`chartType` 以及 `interactions`（本配方无 `sendPrompt`，可为空数组）。
- 脚本只能从 `window.__mavisData['themePreview']` 读取数据，并用 `addEventListener` 绑定按钮；不要用 `eval`、`new Function`、`fetch`、远程资源、`localStorage` 或 `document.cookie`。
- 语言跟随会话语言；本 Skill 的可见文案、状态说明与回退均为中文。

## 交互与状态

- 提供「暗色 / 亮色」模式切换按钮，默认选中 `theme.defaultMode`（当前为暗色）；按钮使用 `aria-pressed`、键盘可聚焦，并显示明显选中样式。切换后同步更新界面示例、关键色板与对比度列表，不依赖模型回合。
- 参考示例见 `references/examples.md`，它是基于真实 `appearance.json` 的完整有效 Widget；可按结构化结果的内容调整文案，但不要放宽 `references/genui-widget/` 的安全、主题、数据与回退规则。
- 覆盖以下状态，且不暴露原始异常信息或凭据：
  - **加载中**：首屏先给出结构框架、占位符 `—` 和 `aria-busy="true"`，脚本运行后填充数据。
  - **正常**：显示当前模式下的界面示例、8 个关键色板、7 项对比度（比值、阈值、通过 / 未达标 / 未计算）与通过计数 `n/7`。
  - **空**：缺少 `modes` 或没有任何可用模式时，保留布局并显示「暂无主题预览数据，请查看文本摘要。」，禁用模式切换。
  - **错误**：缺少预览所需 token、`checks` 不是数组或脚本异常时，保留布局并显示「预览数据不完整，请查看文本摘要。」，不显示堆栈或原始错误。
  - **权限 / 认证**：不适用（输入是本地插件声明数据，无账号与凭据）；不得向用户索要凭据。
- 文字回退：`<mavis-fallback>` 概括主题名称、通过数量、3-5 个关键比值与明暗关键色；Widget 渲染失败时必须仍能读到结论。上游业务 Skill 的纯文本结果始终可用。

## 自检

发出前确认：单一 `<mavis-widget>`；块顺序正确；JSON 可解析；`--mw-*` 仅来自宿主白名单且没有回退色值；Widget 外壳无硬编码色值；预览区颜色全部来自 `window.__mavisData`；`kind="interactive"` 时不引用 Chart.js；没有 `sendPrompt`、`submitForm` 或网络调用；暗色 / 亮色切换会改变可见内容；空数据与异常会显示内联说明；`<mavis-fallback>` 完整且与可见内容一致。
