---
name: aerospace-design-prompt
description: Generate a copy-ready Chinese prompt for non-weapon aerospace research or engineering design, then drive the resulting engineering workflow. Use when the user asks for an aerospace design prompt or task brief, wants to start an aircraft concept, airfoil, aerodynamics, CFD or flight-mechanics workflow, or needs to frame an aerospace engineering assignment before any modelling.
---

# 航空航天设计提示词生成

把一个模糊的航空航天需求，变成一段结构完整、可复核的中文工程提示词，并按它执行。

## 何时使用

- 用户要求生成航空航天（总体、翼型、气动、CFD、飞行力学）设计提示词、任务书或工作契约。
- 用户给出需求但缺少任务定义、约束、交付物等结构化信息。
- 需要在建模或求解之前先固定问题边界与验收标准。

## 工具

MCP 服务器 `minimax-aerospace-design`，工具 `minimax_aerospace_design_prompt`。

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `task` | 是 | 任务描述与已知约束 |
| `cad_tool` | 否 | 指定 CAD/分析工具与版本；留空或填 `recommend one` 表示由模型推荐 |
| `deliverables` | 否 | 期望交付物；留空则由模型选择最小且充分的交付物 |

调用示例：

```json
{
  "task": "为 1.2 m 轴距民用多旋翼设计巡航段机翼",
  "cad_tool": "SolidWorks 2025",
  "deliverables": "参数化模型与工程图"
}
```

工具返回一段完整的中文提示词正文。它是下一步的工作契约，用户也可直接复制使用。

## 工作流程

1. **抽取要素**：目标、设计变量、性能指标、约束、工况、已知输入；区分用户给定事实、合理假设与待确认项。
2. **判断是否需要调用工具**：需要一份结构化、可复制的任务书时调用；已经能直接进入建模时不必调用。
3. **补齐缺项**：缺少会改变结论的关键参数时，先向用户提精简问题，不要臆造数据。
4. **调用工具**，把返回的提示词作为工作契约。
5. **执行**：按提示词的「输出格式」六段交付，区分验证（verification）与确认（validation），标注误差、不确定度与待验证项。
6. **衔接技能**：需要参数化 CAD 与工程图时用 `aerospace-3d-modeling`；需要气动、结构、材料、载荷与热分析时用 `aerospace-3d-analysis`；需要方案评审、需求澄清与标准核对时用 `aerospace-research-design`；需要把结果做成可视化产物时用 `aerospace-3d-modeling-visualizer`。

## 边界

只开展民用、学术或学生研究中的非武器航空航天科研与工程设计。不设计、优化或改进武器、弹药、制导或打击系统。不得把仿真结果表述为适航、结构安全或飞行安全结论。
