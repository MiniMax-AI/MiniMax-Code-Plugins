---
name: zhuque-aigc-detection
description: 用腾讯云 EdgeOne Makers 的朱雀（Zhuque）模型判断一段文本是否由 AI 生成，返回人工、AI、疑似 AI 的占比与分段置信度。当用户问某段文字、某份文档或某条回复是不是 AI 写的，想核对内容的 AI 生成比例，或在发布、投稿、提交前做 AIGC 检查时使用。
---

# 朱雀 AIGC 文本检测

本 Plugin 自带 MCP 服务器 `zhuque-detect`，用它调用朱雀文本检测模型（`@makers/zhuque-text`）。

## 调用前先确认环境

先调用 `check_zhuque_setup`：

- `keyConfigured: false` 说明用户还没配置密钥。按工具返回的说明告诉用户如何设置环境变量；不要索要密钥本身，也不要把密钥写进对话或文件。
- 需要确认网络或密钥是否有效时，用 `probe: true`（会消耗少量免费额度）。

## 检测文本

调用 `detect_ai_text`：

- `text`（必填）：待检测原文。原样传入，不要改写、翻译、截断或补标点，否则结果失真。
- `is_merge`（可选，默认 `true`）：`true` 合并段落给出整体结果；`false` 时每个段落独立输出置信度。想定位具体哪一段可疑时用 `false`。

一次只传一篇内容；多篇内容分开调用。

## 解读返回

| 字段 | 含义 |
| --- | --- |
| `status` | 推理状态，`success` 表示成功 |
| `labels_ratio` | 内容占比：`"0"` 人工、`"1"` AI、`"2"` 疑似 AI，取值 0–1 |
| `ratio_confidence` | 整体疑似风险内容占比，越大越可能命中风险 |
| `softmax_confidence` | 整体置信度，越大越可能命中风险内容 |
| `segment_labels` | 各分段的文本、标签、置信度、顺序与位置。文档未单独说明 `label` 的编号含义，按 `labels_ratio` 的 0/1/2 约定理解，汇报前先用一段已知文本核对一次 |
| `usage.total_tokens` | 朱雀模型自身用量，与免费额度核算无关 |
| `makers_models_usage.total_tokens` | 本次实际扣减的 Makers 免费额度，核算额度以它为准 |
| `msg` | 错误信息，正常为空 |

## 汇报结果

- 先给结论：人工 / AI / 疑似 AI 的占比，以及整体是否偏可疑。
- 再给依据：引用 `ratio_confidence`、`softmax_confidence`；用户需要定位时，列出可疑分段的原文与位置。
- 说明这是模型判断而非定论：置信度低不等于一定是人工所写，置信度高也不构成证据。避免"一定是 AI 写的"这类断言。
- 用户问额度消耗时，用 `makers_models_usage.total_tokens`。

## 结果可视化（可选）

先按上面的流程拿到结果并用文字汇报。只有当用户明确要求看图、逐段标出或一屏对比时，才调用 `zhuque-aigc-detect:zhuque-aigc-detection-visualizer`，由它把同一份返回渲染成 Widget。不要为了可视化重复调用检测接口；检测失败或未配置密钥时不渲染 Widget。

## 常见问题

- 401 / 403：密钥缺失或无效，检查环境变量后重启 MiniMax Code。
- 已设置环境变量仍提示未找到 API Key：MiniMax Code 启动时没有继承该变量，设置后必须重启应用。
- 超时或网络错误：先用 `check_zhuque_setup`（`probe: true`）确认可达性，再重试。
- 文本过长导致失败：按自然段落拆开分别检测，`is_merge` 保持默认。
- 目前只有文本检测能力；图片检测不在本接口范围内，遇到图片请求直接说明。
