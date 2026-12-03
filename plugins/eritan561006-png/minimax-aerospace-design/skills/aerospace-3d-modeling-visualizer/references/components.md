# 组件配方

本 Visualizer 只转换 aerospace-3d-modeling 已经产出的校验结果与交付清单，不取数、不重跑业务调用、不补造缺失行。字段定义见 `data-schema.json`，完整示例见 `examples.md`。

## 配方 A：模型校验面板

- **业务问题**：这次建模的校验结果能否放行发布或导出？哪一项在卡住？
- **选择规则**：`checks.length >= 4` 且至少一项 `verdict != "pass"`。校验项少于 4 项，或全部通过时，保留技能自身的文本结论，不出面板。
- **必需输入**：`model_id, model_name, toolchain, unit_system, coordinate_system, summary, checks[]`，每行 `check_id, check_name, verdict, measured, expected, deviation, source`。
- **单位与口径**：单位制与坐标系来自 context，在面板抬头原样显示；每行的 measured 与 expected 必须自带单位，不得由面板推断或换算。
- **null 策略**：`measured`、`expected` 为 null 时显示 `—`；`deviation` 为 null 时显示 `—`，并且不得参与任何数值比较或排序。`verdict = "not_run"` 计入 `total` 但不计入通过。
- **provenance**：每行末尾显示 `source`，让每个判定都能回溯到工具调用、参数表版本或回读文件。
- **Widget 类型**：`dashboard`。
- **布局与语义层级**：
  1. 四张 KPI 卡 —— 校验项总数 / 通过 / 需确认 / 阻断，数值用 `--` 作加载占位。
  2. 判定分布 —— 三条 CSS 基准条（通过 / 需确认 / 阻断）。只有三个类别，属于 5 个以内可比较数据点，用 CSS 而非 Chart.js。
  3. 校验明细表 —— 列为 校验项 / 实测值 / 期望值 / 偏差 / 判定。
  4. 行动条 —— 补做未通过项、输出文本版报告两个按钮。
- **局部交互**：按判定在本地 JS 中筛选表格行、悬停高亮。不把筛选与排序回传模型。
- **推理跟进**（sendPrompt，仅 2-4 个高价值目标）：
  - 点击非 `pass` 行的判定徽标 —— 请求解释该判定并给出补做步骤，selectedData 带 `check_id, check_name, verdict, measured, expected, deviation, source`。
  - 行动条「补做未通过的校验项」—— 请求按验证清单补做，selectedData 带 `model_id` 与待补做项的 check_id 列表。
  - 行动条「输出文本版校验报告」—— 请求纯文本报告，selectedData 只带 `model_id`。
- **状态**：
  - working：数据齐备时的常态。
  - loading：KPI 显示 `--`、基准条空、表格空骨架。
  - empty：`checks` 为空时保留完整骨架，中间单行说明「本次建模没有产生校验记录」，不显示任何数字。
  - error：业务调用失败时在表格位置内联一句短消息，同时由技能本身输出文本结论，不显示半截数据。
  - permission / auth：MCP 未连接或未授权时，内联说明「当前没有可用的 CAD 引擎，校验尚未执行」，全部判定视为 `not_run`，不得显示为通过。
- **文本回退**：面板不可用时，技能自身必须给出等价的文本结论：总体判定、阻断项与需确认项的实测值与期望值、证据来源、以及仍需实物试验或合格工程评审的环节。

## 配方 B：导出与交接清单

- **业务问题**：交给下游的到底是哪些文件，单位与坐标系是什么，验证过没有？
- **选择规则**：`exports.length >= 3`。少于 3 个文件时，在正文里用列表说明即可。
- **必需输入**：每项 `file_name, format, units, coordinate_system, parametric, verified_against`。
- **单位与口径**：`units` 与 `coordinate_system` 必须逐行显示。STL 无单位语义时如实写明，不得沿用模型的单位。
- **null 策略**：`parametric` 为 null 时显示 `—`；`size_bytes` 为 null 时不显示体积列。
- **Widget 类型**：`table`。
- **布局**：紧凑表格，列为 文件 / 格式 / 单位 / 坐标系 / 参数化 / 验证依据。
- **局部交互**：无数据交互；仅行悬停。
- **推理跟进**：点击文件名，请求补充该文件的交接说明与下游注意事项。
- **状态**：loading 空表头；empty 单行说明「没有导出文件」；error 内联短句；auth 同样内联说明。
- **文本回退**：以表格形式在正文列出同样字段。

## 什么时候不画

- 校验项少于 4 项、且全部通过：结论就是一句「已通过」，面板没有信息增量。
- 只有一项未通过且没有其他上下文：直接用文字指出该项与依据。
- 结果尚未取得或引擎不可用：面板会暗示已经校验过，这比没有面板更糟 —— 改用文本说明未执行。
- 数值处于估算状态且尚未由分析技能定级：面板不能替代 `aerospace-3d-analysis` 的结果分级说明。
