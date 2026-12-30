---
name: claude-code-theme-preview
description: 检查并解释 Claude Code 主题插件的配色、明暗模式、对比度、代码高亮、字体、启动画面与桌宠设置，生成确定性的主题预览数据与文本摘要；需要交互式预览时交给 claude-code-theme-preview-visualizer。当用户要求预览、检查或对比 Claude Code 主题外观时使用，只读取插件声明，不修改 MiniMax Code 设置。
---

# Claude Code 主题预览与检查

## 目标

从本插件声明的 `appearance/appearance.json` 生成一份可复核的 Claude Code 主题检查结果，并先用纯文本完整回答。可视化是可选增强，不是本流程的前置条件。

## 何时使用

- 用户要求预览「Claude Code 主题」的配色、明暗模式、代码高亮、字体、对比度、启动画面或桌宠设置。
- 用户想确认主题的可读性阈值，或想决定是否启用主题、启动画面与桌宠。
- 用户只想要文字摘要时，仍然完整执行本流程，不输出 Widget。

## 数据来源

- 只读读取本插件根目录的 `appearance/appearance.json`（相对本 Skill 文件为 `../../appearance/appearance.json`）和 `.minimax-plugin/plugin.json`（仅取版本号）。
- 完整结构定义见 `../claude-code-theme-preview-visualizer/references/data-schema.json`。
- 不修改插件文件、不读写 MiniMax Code 设置或缓存、不读取用户其它文件、不访问网络；可以用本地计算核对对比度。

## 步骤

1. **选定主题**：取 `themes[0]`（当前仅 `claude-code-terminal`）。如果用户点名其它 `id` 且不存在，明确说明没有该主题，不要编造。
2. **收集声明值**：保留主题的 `id`、`label`、`description`、`recipe.elevation`、`recipe.shape`、`fonts.code.font`，以及两种模式 `light` / `dark` 的 `colors`（46 个颜色 token）、`code`（9 个代码 token）和 `backdrop`；`theme.defaultMode` 固定为 `"dark"`（暗色是 Claude Code 终端风的代表模式）。同时收集 `fonts`、`pages`、`settings`。
3. **计算 7 项对比度检查**：按 WCAG 2.x 相对亮度计算，比值四舍五入到两位小数。
   - RGB 通道：`c = v / 255`；`c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ^ 2.4`。
   - 相对亮度：`L = 0.2126 * R + 0.7152 * G + 0.0722 * B`；对比度：`(max(L1, L2) + 0.05) / (min(L1, L2) + 0.05)`。
   - 若颜色是 8 位十六进制（带 alpha），先把前景按 alpha 合成到背景上：`fg * a + bg * (1 - a)`。
   - 检查项（前景 / 背景 → 最低阈值）：
     1. `primary-on-default`：「主文字 / 主背景」`text_default_primary` / `bg_default_primary` → ≥ 7
     2. `secondary-on-default`：「次文字 / 主背景」`text_default_secondary` / `bg_default_primary` → ≥ 4.5
     3. `tertiary-on-default`：「三级文字 / 主背景」`text_default_tertiary` / `bg_default_primary` → ≥ 3
     4. `accent-on-default`：「强调文字 / 主背景」`text_default_accent` / `bg_default_primary` → ≥ 4.5
     5. `inverted-on-primary`：「主按钮文字 / 主按钮」`text_default_inverted` / `bg_interaction_primary_default` → ≥ 4.5
     6. `primary-on-secondary`：「主文字 / 次背景」`text_default_primary` / `bg_default_secondary` → ≥ 7
     7. `code-on-grouped`：「代码文字 / 代码面板」`code.default` / `bg_grouped_primary` → ≥ 7
   - 每项输出 `id`、`label`、`foregroundToken`、`backgroundToken`、`foreground`、`background`、`ratio`、`minimum`、`pass`（前 6 项取 `colors`，第 7 项前景取 `code.default`，同时保留解析后的十六进制值）。
   - 缺失 token 时 `ratio` 为 `null`、`pass` 为 `false`，并把缺失的 token 名写入 `warnings`；不要补值或用默认色替代。
4. **组装结构化结果**：按 `data-schema.json` 输出一份对象，包含 `schemaVersion`（`"claude-code-theme-preview/v1"`）、`source`、`theme`、`modes.light`、`modes.dark`、`fonts`、`pages`、`settings`、`warnings`。
5. **先给出纯文本结果**：不论是否可视化，都先形成可独立交付的文字摘要，包括：
   - 主题名称与版本，暗色 / 亮色的关键色（主背景、主文字、强调色、主按钮）；
   - 7 项对比度的比值、阈值与通过数量，未通过项明确列出；
   - 代码高亮与代码字体，启动画面、桌宠与 4 个设置项的当前声明；
   - `warnings`（如有）逐条列出；
   - 结尾注明「以上是插件声明的预览，不代表当前是否已应用；应用状态与开关以插件详情页为准」，并附上链接 `minimax-cn://plugin/details?name=claude-code-theme`。
6. **可选交互式可视化**：只有当用户想要交互查看 / 切换明暗预览，并且 Visualizer 可用时，才读取运行时限定名 `claude-code-theme:claude-code-theme-preview-visualizer` 对应的 Skill，把第 4 步完整结构化结果交给它输出一个 `<mavis-widget>`。不要在本 Skill 里重复输出 Widget；用户没有要求可视化或 Visualizer 不可用时，停留在第 5 步。绝不代用户点击应用、取消应用或开关。

## 边界与降级

- 只展示插件声明值，不检查、不修改宿主当前主题 / 字体 / 页面启用状态；不要把预览说成「已应用」。
- 不依赖外部服务或网络、不编造 token 或数值；所有计算都必须可由 `appearance/appearance.json` 复现。
- `appearance.json` 不存在、不是有效 JSON 或缺少主题时，如实说明错误并保留已能读到的信息，不生成预览数据。
- 权限 / 认证不适用于本流程（纯本地声明数据）。
