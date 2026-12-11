# 朱雀检测结果组件配方

两个配方都只消费 `detect_ai_text` 已经返回的结果，不重新调用接口。字段出处：`labels_ratio`、`ratio_confidence`、`softmax_confidence`、`segment_labels`、`usage`、`makers_models_usage` 均来自朱雀接口响应；`makers_models_usage.total_tokens` 是免费额度核算口径。

## 选择规则

| 情况 | 配方 |
| --- | --- |
| 用户要定位哪几段可疑，或需要逐段看置信度 | A 分段高亮检视 |
| 用户只要整体结论、占比或额度消耗 | B 整体占比结论卡 |
| 两者都想要 | 先给 A；用户明确要求两种视图时才再输出 B |

## 配方 A：分段高亮检视

- 业务问题：哪几段被判为 AI 或疑似 AI？要不要改写这些段落？
- 选择规则：`segment_labels` 至少有一段，且用户需要定位或逐段判断时使用。
- Widget kind：`interactive`，只用 CSS，不使用 Chart.js。
- 必需字段：`segment_labels[].order`（整数段序）、`.label`（0 人工 / 1 AI / 2 疑似 AI）、`.conf`（0–1 置信度）、`.text`（原文）；`.position`（字符区间）可选。
- 单位与空值：置信度与占比显示为百分比，保留 1 位小数；缺失显示 `--`，不要用 0 冒充；`text` 缺失的分段不渲染。
- 语义层级：标题与整体占比 → 图例 → 过滤控件 → 分段列表 → 选中段详情 → 操作。
- 颜色语义：人工 `--mw-success`、AI `--mw-danger`、疑似 AI `--mw-warning`，并配一行图例说明含义。
- 本地交互：只看可疑分段（过滤）、选中某段查看全文与置信度、再次点击取消选中。
- 推理跟进：按钮「改写选中分段」。`selectedData` 只带该段的 `order`、`label`、`conf`、`text`、`position`，以及当前过滤状态；不带整篇原文或任何凭证。
- 状态：载入时列表显示占位行；`segments` 为空显示"本次结果没有分段数据"；出错保留布局并显示一行短消息；未配置密钥时不渲染 Widget，改为文字说明如何配置。
- 文字回退：按置信度降序列出可疑分段及其百分比。

## 配方 B：整体占比结论卡

- 业务问题：整体偏人工还是偏 AI？是否需要处理？这次消耗了多少额度？
- 选择规则：用户只要整体结论，或 `segment_labels` 为空时使用。
- Widget kind：`dashboard`，`capabilities="resize,sendPrompt"`，至少两个可见操作与对应的 `sendPrompt` 处理。
- 必需字段：`labels_ratio["0"|"1"|"2"]`（0–1 占比）、`ratio_confidence`、`softmax_confidence`、`makers_models_usage.total_tokens`（整数 token）。
- 单位与空值：占比与置信度显示为百分比；token 显示整数；缺失显示 `--`。
- 语义层级：KPI 行（人工 / AI / 疑似 AI / 额度）→ 占比堆叠条与图例 → 整体置信度读数 → 操作。
- 本地交互：无，全部为只读展示。
- 推理跟进：两个按钮——「解释这次结果」带占比与两个置信度；「给出处理建议」带占比与额度。
- 状态：KPI 初始显示 `--`；占比缺失时堆叠条显示占位；出错保留布局并显示一行短消息；未配置密钥时不渲染 Widget。
- 文字回退：一行占比、两个置信度与额度消耗。
