---
name: comfyui-mcp-visualizer
description: 把 ComfyUI MCP 的出图结果、任务队列与显存占用、本地模型清单渲染成可交互看板。当用户要求用图表/看板/可视化查看 ComfyUI 出图对比、队列状态或模型资源时使用。
---

# ComfyUI MCP 可视化

本 Skill 是 `comfyui-mcp` 业务 Skill 的可视化层。它**不发起任何 MCP 调用**，只把业务层已经产出的结构化结果转换为 `mavis.widget.v1` Widget。

## 何时使用

先由 `comfyui-mcp:comfyui-mcp` 完成业务取证，拿到结构化结果，再决定是否渲染：

| 业务结果 | 组件 | 选择规则 |
| --- | --- | --- |
| 一轮出图结果 | A. 出图结果对比看板 | ≥2 条出图记录时使用 |
| job 队列 + system_stats | B. 队列与显存面板 | 两个来源都取到时使用，否则降级为单侧 |
| search_models 返回 | C. 本地模型资源库 | 模型条目 ≥2 时使用 |

以下情况**保持业务 Skill 的纯文本回答**，不要出 Widget：记录少于 2 条且不可比；结果只有叙述没有结构化字段；数据涉及凭据、令牌或启动命令行；用户明确要求只给文字。

## 执行步骤

1. **取证**：按业务 Skill 的流程调用 comfy-mcp 工具，拿到 `generations` / `queue` / `models` 三类数据之一。字段定义见 `references/data-schema.json`。
2. **校验**：确认字段与 schema 一致；缺失字段用 null，**不要用 0 或空串冒充**，不要补造未取到的行。
3. **选型**：按上表选组件，读 `references/components.md` 里对应配方（选择规则、Widget 形态、交互、追问、各状态呈现）。
4. **读取基础规范**：读本 Skill 的 `references/genui-widget/SKILL.md`（DSL 协议、主题安全门、Chart.js 规则、sendPrompt 约定）及其 `references/` 下的 color-system.md、visual-rules.md、widget-patterns.md、widget-recipes.md。这些是同一份契约，不可只取样例或削弱约束。
5. **渲染**：输出**恰好一个**完整 `<mavis-widget>`。结构与数据形状参考 `references/examples.md`。
6. **收尾**：Widget 必须是最终助手消息的一部分。所有取证、文件、校验动作必须在输出 Widget 之前完成；**输出 Widget 后不再调用任何工具**。

## 硬性约束

- **禁止字段**：`system_stats.system.argv`（ComfyUI 完整启动命令行，可能含令牌与密钥）、`comfy_package_versions`、`python_version`、`pytorch_version` 一律不进入 Widget 数据。`argv` 出现即视为安全缺陷。
- **主题安全门**：只用 `--mw-bg`、`--mw-surface`、`--mw-surface-muted`、`--mw-text`、`--mw-text-muted`、`--mw-text-subtle`、`--mw-border`、`--mw-accent`、`--mw-success`、`--mw-danger`、`--mw-warning`、`--mw-chart-1..6`、`--mw-chart-grid`、`--mw-chart-axis`。不得自造 `--mw-*` 别名，不得给 `var(--mw-*)` 加 fallback 色值，不得写死浅色或深色调色板。
- **渲染器选择**：≤5 条可比数据用 CSS/SVG，**不写** `new Chart(...)`；≥6 条标准图表才用 Chart.js，且 `kind` 必须是 `chart` 或 `dashboard`，每个 canvas 必须包在有显式高度的容器里。
- **安全**：Widget 内无 `<script>` 标签、无 eval、无 fetch/XHR、无 localStorage/cookie 读取、无远程字体与图片；脚本只放 `<mavis-script>`，用 `addEventListener` 绑定。
- **数据来源唯一**：脚本只从 `window.__mavisData['<name>']` 读数据，不得从 DOM 反推或把数据硬编码进脚本体。
- **语言**：`sendPrompt` 的 `text` 与 `userIntent` 必须与对话语言一致；`conversationLanguage=zh` 时两者都用中文。
- **交互分工**：筛选、排序、切换、确定性计算全部留在前端本地；`sendPrompt` 只用于真正需要模型推理的追问，且最多 2-4 个高价值目标。
- **禁止 `submitForm`**：不得生成或宣传 `window.mavis.submitForm`。
- **禁止编造**：不伪造用户点击，不伪造数据来源，不在追问文案里编造未发生的操作。

## 状态处理

每个组件都要实现四种状态：

- **加载**：KPI 显示「--」，表格保留表头与行骨架。
- **空**：保留布局，用一行居中文字说明为什么没有数据。
- **错误**：保留周边布局，给一句简短内联说明，不展示完整堆栈或内部路径细节。
- **权限/认证**：远程目标需要登录时说明需要认证，绝不展示任何凭据。

## 文本回退

每个 Widget 都要有 `<mavis-fallback>`：2-4 句结论 + 3-5 条要点 + 趋势判断。它是渲染失败时的兜底，不要在 Widget 外再重复一份 Markdown 表格。

## 边界

- 本 Skill 与复制进来的 `genui-widget` 基础都是用户自有的派生副本（见 `genui.json` 的 `mode: forked`）。可以自由修改组件与规则，但不能放宽 Host 的 iframe 沙箱、CSP、能力白名单、输出大小与协议校验。
- 新协议或新 Host 能力需要产品侧变更，改这个 Skill 本身不会获得该能力。
