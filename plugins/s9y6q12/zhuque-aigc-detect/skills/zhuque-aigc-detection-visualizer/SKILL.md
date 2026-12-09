---
name: zhuque-aigc-detection-visualizer
description: 把朱雀 AIGC 文本检测已经拿到的结构化结果渲染成 mavis.widget.v1 可视化——逐段标出人工 / AI / 疑似 AI 与置信度（分段高亮检视），或一屏展示占比、整体置信度与额度消耗（整体占比结论卡）。仅在 zhuque-aigc-detect:zhuque-aigc-detection 已完成检测、且用户需要看图或逐段定位时使用。
---

# 朱雀检测结果可视化

本 Skill 只负责把已经拿到的检测结果画出来。它不发起检测、不重复调用接口、不补造数据。

## 使用前提

1. 先由 `zhuque-aigc-detect:zhuque-aigc-detection` 完成检测，拿到 `detect_ai_text` 的原始返回。
2. 只使用那份返回里的字段与出处：不改写原文，不重算未提供的指标，不推测缺失的分段。
3. 动手前阅读本 Skill 的 `references/genui-widget/SKILL.md` 及其 `references/` 下的全部文件。它们是本 Skill 自带的完整 Widget 基础，约束原样生效。

## 何时渲染、何时保持文字

- 渲染：用户要求看图、可视化或逐段标出；需要在一屏内比较占比与置信度；需要定位可疑段落。
- 保持文字：只有一两个分段且用户只问"是不是 AI 写的"；检测失败；未配置密钥；数据缺失到无法诚实展示。
- 默认只输出一个 Widget。用户明确要求两种视图时才输出两个。

## 选择组件

按 `references/components.md` 的选择规则：

- 需要定位可疑段落 → 配方 A「分段高亮检视」，`kind="interactive"`，只用 CSS，不使用 Chart.js。
- 只需要整体结论 → 配方 B「整体占比结论卡」，`kind="dashboard"`，占比只有 3 类，用 CSS 堆叠条，不使用 Chart.js。

## 数据

按 `references/data-schema.json` 把原始返回整理成 `summary` 与 `segments` 两个数据集。缺失字段用 `null`，在 Widget 里显示 `--`，不要用 0 冒充。`label` 的含义按 `labels_ratio` 的 0/1/2 约定展示。

## 输出要求

- 最终消息里恰好一个完整的 `<mavis-widget>`：meta、style、html、data、script、fallback 齐全。
- 主题只用 `--mw-*` 令牌，不写固定颜色，不给 `var(--mw-*)` 加兜底值。
- 脚本只读 `window.__mavisData`，用 `addEventListener` 绑定；不内联事件，不使用 `fetch`、`eval`、`localStorage`、`document.cookie`。
- 每个 `sendPrompt` 的 `text` 与 `userIntent` 都使用对话语言（中文）。
- 状态覆盖：正常、载入占位、空结果、错误、未配置密钥；任何状态都不展示密钥或内部错误堆栈。
- `<mavis-fallback>` 要包含结论与最关键的 3–5 个数据点。

## 参考

- `references/genui-widget/`：本 Skill 自带的完整 Widget 基础（DSL、主题令牌、渲染器选择、交互与安全约束）
- `references/components.md`：两个领域组件配方
- `references/data-schema.json`：检测结果与数据集结构
- `references/examples.md`：两个可直接参照的完整示例
- `genui.json`：协议版本、来源与摘要
