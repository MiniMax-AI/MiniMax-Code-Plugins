# 组件配方

两个配方都只消费 `frp-status` 的采集结果。字段名以 `data-schema.json` 为准。

## status-dashboard

### 业务问题

「这台机器的 frp 现在能不能从公网访问？」——用户要的是一个能一眼看出结论的卡片，而不是一段描述。多实例时还要回答「是哪个服务端」。

### 选择规则

结果里 `service` 有值、`config.exists` 为 true，且用户想看状态总览时用这个。有待复核的改动时优先用 `change-review`。

### 需要的输入

| 字段 | 用途 | 单位 | 空值处理 |
| --- | --- | --- | --- |
| `generatedAt` | 采集时间，显示在卡片底部 | ISO 时间 | 缺失就不显示时间行 |
| `instance.name` | 卡片标题里说明是哪个实例 | 文本 | 缺失就不写实例名 |
| `instances[]` | 多实例时的状态一览 | 数组 | 空数组不显示这一块 |
| `service.state` | 服务状态主结论 | 文本 | 用「未知」 |
| `service.pid` | 进程号 | 整数 | 空显示「—」 |
| `service.uptimeText` | 运行时长 | 中文文本 | 空显示「—」 |
| `service.version` | frpc 版本 | 文本 | 空显示「—」 |
| `service.autostart.disabled` | 自启被禁用要显红 | 布尔 | null 视为 false |
| `service.configPendingRestart` | 配置未生效要提示 | 布尔 | null 视为 false |
| `tunnels[]` | 隧道行 | 数组 | 空数组显示「配置里没有隧道」 |
| `connectivity` | 连通性结论 | 对象或 null | null 显示「未检测」 |
| `connectivity.frps.ms` | 到服务端耗时 | 毫秒 | 无结果显示「—」 |
| `connectivity.proxies[].ms` | 隧道本地端口耗时 | 毫秒 | 同上 |
| `connectivity.public.status` | 公网入口 HTTP 状态码 | 整数 | 无结果显示「未检测」 |

### 布局与语义层级

1. 顶部标题：`实例名 · 服务状态`，让人一眼知道这张卡讲的是哪个服务端。
2. KPI 行：服务状态、隧道条数、公网入口 HTTP 状态。3 个，用 `grid-template-columns: repeat(3, 1fr)`。
3. 多实例时（`instances[]` 长度 > 1）在 KPI 下面加一行实例一览：实例名 + 状态标签，异常的那条用警示配色。
4. 隧道表：名称、类型、本地地址、是否加密、是否配了密钥、本地端口监听结果。
5. 连通性列表：frps、每条隧道、公网入口，每项带 ok 与耗时。
6. 底部一行元信息：采集时间。

### 组件选择

数据点少（隧道 2～3 条），用 CSS 与表格即可，**不使用 Chart.js**。`kind="dashboard"`，`capabilities="resize,sendPrompt"`，至少两个可见可点元素：异常的隧道行、公网入口状态卡。

### 本地交互

- 「只看异常」开关：本地过滤表格与连通性列表，只留不正常的项。
- 「只看异常」也适用于实例一览：多实例时只留状态不是「运行中」的实例。
- 隧道名排序：本地按名称排序，不回问模型。

### 追问

- 点异常的隧道行 → 问「这条隧道为什么连不上」。`selectedData` 带 `name`、`target`、`error`。
- 点公网入口状态卡 → 问「公网入口返回的是隧道问题还是 Nginx 问题」。`selectedData` 带 `url`、`status`、`ms`。
- 多实例时点异常实例 → 问「这个实例的 frp 为什么没跑起来」。`selectedData` 带该实例的 `id`、`name`、`state`。
- 底部动作条：「把这次自检结果整理成排障步骤」→ `selectedData` 带整份 `connectivity`。

### 各状态的表现

- 工作态：KPI 有值，表格有行。
- 加载态：KPI 显示 `--`，表格区保留行高。
- 空态：隧道为空时表格区显示一行「配置里没有隧道」。
- 错误态：保留 KPI 行，隧道区显示一句中文说明。

## change-review

### 业务问题

「这组改动改了会不会把远程访问弄断？」——重点是区分「只影响本机」和「必须同步云端」。

### 选择规则

结果里 `review` 存在时用这个（`review.changes` 非空，或 `review.errors` 有内容）。

### 需要的输入

| 字段 | 用途 | 空值处理 |
| --- | --- | --- |
| `instance.name` | 说明这份改动属于哪个实例 | 缺失就不写 |
| `review.changes[]` | 改动条目 | 空数组显示「没有待保存的改动」 |
| `review.changes[].text` | 改了什么 | 必有 |
| `review.changes[].risk` | `cloud` 需同步云端 / `local` 只影响本机 | 缺省按 `local` |
| `review.errors[]` | 校验不通过的项 | 空表示校验通过 |
| `review.warnings[]` | 提醒 | 空表示无提醒 |
| `review.verify.ok` | frpc verify 结果 | null 表示没跑 |
| `review.saved` | 永远是 false，卡片不写配置 | — |

### 布局与语义层级

1. 顶部结论条：`实例名 · 有 N 项改动` + 「可保存 / 不能保存」结论。不能保存时给明确原因。
2. 分组改动清单：`需要同步云端` 一组、`只影响本机` 一组，每条一行文字。`cloud` 组用警示配色，`local` 组用中性配色。
3. 校验结论块：errors（逐条列）、warnings（逐条列）、verify 结果。
4. 备份状态行：已有多少份备份、最近一次时间。
5. 底部动作条：把改动交给用户去面板应用。

### 组件选择

`kind="form"`：结构化的清单 + 结论 + 动作，不需要 Chart.js。`capabilities="resize,sendPrompt"`。可见可点元素至少两个：`cloud` 组的每一条改动、以及底部动作条。

### 本地交互

- 「只看需同步云端」开关：本地过滤改动清单。

### 追问

- 点一条 `cloud` 改动 → 问「这条改动不改云端会怎样」。`selectedData` 带 `text` 与 `risk`。
- 底部动作条 → 问「给我一份改本机并同步云端的操作顺序」。`selectedData` 带全部 `changes`。

### 各状态的表现

- 工作态：改动清单有行。
- 加载态：清单区保留行高。
- 空态：无改动时显示「没有待保存的改动」。
- 错误态：`errors` 非空时，结论条直接写明「不能保存」并列出第一条错误；`verify.ok` 为 false 时说明 frpc 校验没通过。

### 边界

卡片**不写配置**。保存、启停、重启、恢复备份都必须由用户在 Mini App「本机 FRP 管理」面板里操作（有二次确认与自动备份）。卡片只负责把风险讲清楚，并把人送到面板。
