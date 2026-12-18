---
name: frp-status-visualizer
description: 把本机 frp 的状态快照与配置改动预览渲染成聊天内卡片，支持多个 frp 服务端实例。当用户想要一张能一眼看清「frp 服务是否在跑、隧道通没通、公网入口能不能访问」的卡片，或想把一组配置改动按风险分级看明白时使用。只消费 frp-status 已经取到的结构化结果，不自己发请求、不自己读配置。
---

# FRP 状态可视化

这个技能只做一件事：把 `frp-status` 已经取到的结构化结果渲染成 `mavis.widget.v1` 卡片。它不读配置、不连网络、不启停服务。

## 前置

先由 `frp-status` 采集结果（`node skills/frp-status/scripts/frp-snapshot.mjs`，改动预览加 `--changes`，指定实例加 `--instance <id>`）。没有结构化结果就不要渲染卡片，直接给文字结论。

## 流程

1. 读 `references/data-schema.json` 确认字段含义。
2. 读 `references/genui-widget/SKILL.md` 及其 `references/`，那是完整的 Widget 契约（DSL、主题变量、安全、数据、fallback、交互），必须照它写。
3. 读 `references/components.md`，按里面的组件配方选一个：`status-dashboard` 或 `change-review`。
4. 只取结果里需要的字段放进 `<mavis-data>`，不要把整个快照塞进去。
5. 按 `references/examples.md` 里的完整示例写卡片，最后输出**恰好一个** `<mavis-widget>`。

## 两种卡片

### status-dashboard（`kind="dashboard"`）

服务与连通性总览。KPI 卡（服务状态、隧道数、公网入口）+ 隧道表 + 连通性列表。数据点少（隧道通常 2～3 条），用 CSS/SVG 和表格，**不要用 Chart.js**。

### change-review（`kind="form"`）

配置改动的风险复核。改动清单按 `risk` 分组（`cloud` 需同步云端、`local` 只影响本机）+ 校验结论 + 备份状态。**只展示，不写配置**：真正保存必须由用户在 Mini App 面板里完成（有二次确认与自动备份）。

## 多实例

一个实例 = 一个 frp 服务端在本机的对应物。快照里 `instances[]` 是所有实例的概要，`instance` 是本次详查的那个，`activeInstance` 是面板里当前选中的实例。

- 卡片要写清自己讲的是哪个实例：用实例名（`instance.name`），必要时补上服务标签。
- 多个实例时，可以在卡片顶部加一行实例一览（名称 + 状态），让用户一眼看到哪个实例有问题。
- 绝对路径（`configPath` 之类）不进卡片。
- 用户问某一个实例时，卡片只讲那一个；问「几个实例都怎么样」时，先给实例一览，再挑异常的下钻。

## 硬性约束

- 不把绝对路径放进卡片：`configPath`、`plistPath` 之类一律不出现在 Widget 里。
- 不放密钥明文，也不放占位符以外的任何密钥片段。`authTokenSet` / `secretKeySet` 这类布尔值可以放。
- 不在卡片里放内部错误栈、launchctl 原始输出这类实现细节；异常只给一句话的中文说明。
- `sendPrompt` 的 `text` 与 `userIntent` 都用中文（跟对话语言一致）。
- 追问只选 2～4 个高价值位置：异常隧道、公网入口失败、需要同步云端的改动。不要每个数据点都挂追问。
- 筛选、排序、切换视图留在 Widget 本地 JS，不要每次都回问模型。
- 快照是一次性数据：卡片要能看到采集时间，不能让人误以为是实时面板。

## 状态

- 服务未运行：保留整张卡，显示「服务未运行」，不显示空白隧道表。
- 自检没跑（`connectivity` 为 null）：连通性区块显示「未检测」并提示可以跑一次自检，不伪造结果。
- 隧道为空：显示「配置里没有隧道」。
- 实例列表为空：显示「还没有登记任何实例」。
- 采集失败：只给一行错误说明和重试建议，不渲染空卡。

## 文本兜底

`<mavis-fallback>` 里写同样的结论（2～4 句 + 3～5 条要点）。宿主渲染失败时它就是结果。
