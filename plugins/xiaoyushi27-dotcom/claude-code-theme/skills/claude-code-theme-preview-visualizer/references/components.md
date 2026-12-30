# 组件配方

本 Visualizer 默认只使用一个配方 `theme-preview-interactive`，对应 `kind="interactive"`、`capabilities="resize"`。所有输入来自上游业务 Skill 的结构化结果，不读取文件、不调用网络。

## theme-preview-interactive

### 业务问题与选择规则

- **业务问题**：Claude Code 主题在暗色 / 亮色下分别是什么效果？主文字、次文字、强调文字、主按钮和代码在各自背景上是否达到可读性阈值？
- **选择规则**：结构化结果同时包含 `modes.dark` 和 `modes.light`，两个模式都有 `colors`、`code` 与 `checks`，且 `theme.label`、`theme.defaultMode` 存在时使用本配方。只有一个模式可用时，仅启用存在的模式并禁用另一个切换按钮；没有可用模式、`checks` 缺失或预览所需 token 缺失时，不进入正常态，按「空 / 错误」状态显示内联说明并保留布局。
- **不使用本配方的情况**：用户只要文字结果；或结构化结果不满足上述条件，返回上游文本摘要。

### 输入字段、单位、空值与来源

| 字段 | 用途 | 单位 / 约束 | 空值策略 | 来源 |
| --- | --- | --- | --- | --- |
| `theme.label`、`theme.id` | 标题与界面示例名称 | 非空字符串 | 缺失 → 错误态 | `appearance/appearance.json` 的 `themes[0]` |
| `theme.defaultMode` | 初始选中的模式 | `dark` 或 `light` | 缺失 → 取 `dark`（存在时） | 业务 Skill 固定值 |
| `theme.shape.controlRadius`、`messageRadius`、`surfaceRadius` | 预览按钮、消息 / 代码块、窗口圆角 | px，0-64 | 缺失 → 错误态 | `themes[0].recipe.shape` |
| `theme.codeFont` + `fonts[]` | 代码块与色值文本的字体栈 | 字体 id 必须命中 `fonts[]` | 未命中 → 使用通用等宽回退 | `themes[0].fonts.code.font` 与 `fonts` |
| `modes[mode].colors.bg_default_primary`、`bg_default_primary_elevated`、`bg_default_secondary`、`bg_grouped_primary`、`bg_grouped_secondary`、`text_default_primary`、`text_default_secondary`、`text_default_accent`、`text_default_inverted`、`border_default`、`icon_default_secondary`、`text_default_tertiary` | 预览窗口、气泡、按钮、色板 | 十六进制颜色字符串 | 任一缺失 → 错误态 | `themes[0].modes[mode].colors` |
| `modes[mode].code.default`、`comment`、`keyword`、`string`、`function`、`number` | 示例代码着色 | 十六进制颜色字符串 | 任一缺失 → 错误态 | `themes[0].modes[mode].code` |
| `modes[mode].checks[]` | 关键对比度列表 | `ratio` 为数字或 `null`；`minimum` 为数字 | `ratio === null` → 显示「—」与「未计算」；空数组 → 显示空说明 | 业务 Skill 按 WCAG 2.x 计算 |
| `source.plugin`、`source.pluginVersion`、`source.file`、`theme.id` | `mavis-meta.dataSource` 与回退说明 | 字符串 | 缺失时使用「Claude Code 主题声明数据」 | `appearance/appearance.json` |

- 所有对比度按两位小数显示（`Number(ratio).toFixed(2)`），阈值显示为 `≥ N`；不显示未四舍五入的原始浮点。
- 预览区的颜色、圆角和字体由脚本从 `window.__mavisData['themePreview']` 读取并写入内联样式，属于数据值；Widget 外壳的背景、文字、边框、按钮与状态只使用 `--mw-*` 宿主 token。

### Widget 类型、布局与层级

- **类型**：`kind="interactive"`；`capabilities="resize"`；参考尺寸 `height="600"`、`min-height="420"`、`max-height="700"`（以示例实测为准）。
- **层级**：
  1. 标题区：小标题「Claude Code 主题预览」+ `theme.label`（18px，字重 500）+ 右侧模式切换（暗色 / 亮色两个按钮）。
  2. 主体两栏（窄屏自动堆叠）：
     - 左栏「界面示例」卡片：模拟终端窗口（侧栏 + 主区），含欢迎消息、代码块与主按钮；下方 4×2 关键色板（主背景、面板、分组背景、主文字、次文字、强调、主按钮、边框），每个色板显示角色名与十六进制值。
     - 右栏「关键对比度」卡片：标题 + `n/7 通过` 计数 + 7 行检查（标签、比值、阈值、状态）。
  3. 底部说明：`以上为插件声明的预览，不代表当前是否已应用；应用状态以插件详情页为准。`
- 关键值（比值、阈值、色板十六进制值、通过计数）直接可见，不依赖悬停提示。

### 本地交互

- 点击「暗色 / 亮色」按钮：更新 `aria-pressed` 与 `.is-active` 选中样式，重绘界面示例颜色、色板颜色与十六进制文本、7 项对比度与 `n/7 通过` 计数。全部在本地完成，不发送消息、不调用模型。
- 按钮支持键盘操作（原生 `<button>` + `focus-visible` 描边），单次点击只切换模式，无自动循环或自动发送。
- 不做筛选、排序或假设性参数计算，避免制造不存在的业务数据。

### 推理型后续操作

- 本配方不提供 `sendPrompt` 后续操作：对比度与配色检查完全由本地数据决定；`capabilities` 仅声明 `resize`，`mavis-meta.interactions` 为空数组。若未来 Host 验证后需要增加后续操作，只能使用最小稳定标识（`theme.id`、模式名、检查项 `id`）并配中文用户可读的 `text` 与中文 `userIntent`；当前版本不生成。

### 状态呈现

- **加载中**：首屏显示标题框架、`aria-busy="true"`、`—` 占位、`n/7` 处 `--` 与「正在读取主题数据…」；预览窗与卡片用宿主 token 绘制边框。
- **正常**：按上述布局与交互呈现；`aria-busy="false"`。
- **空**：`modes` 缺失或没有任何可用模式时，保留布局，对比度列表显示「暂无主题预览数据，请查看文本摘要。」，色板为空，模式按钮禁用，底部说明更新为「暂无主题预览数据；请回到对话查看文本摘要。」。
- **错误**：缺少预览所需 token、`checks` 不是数组、模式数据结构异常或脚本异常时，保留布局，列表显示「预览数据不完整，请查看文本摘要。」，底部说明更新为「预览数据不完整；请回到对话查看文本摘要。」，不输出原始错误或堆栈。
- **权限 / 认证**：不适用；不显示登录、凭据或授权提示，也不请求任何密钥。
- **文本回退**：Widget 的 `<mavis-fallback>` 给出主题名、通过数、关键比值与明暗关键色；上游业务 Skill 的纯文本摘要始终可独立交付。
