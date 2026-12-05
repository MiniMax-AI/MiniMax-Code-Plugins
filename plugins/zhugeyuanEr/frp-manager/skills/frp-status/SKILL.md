---
name: frp-status
description: 查询本机 frp（frpc）配置与服务的真实状态并给出文字结论，支持多个 frp 服务端实例。当用户问「frp/隧道现在正常吗」「公网入口能不能访问」「frp 服务在不在跑」「连通性怎么样」「改了配置会有什么影响」「另一个 frp 实例怎么样」时使用。只读采集，不写配置、不启停服务。
---

# 本机 FRP 状态与配置检查

这个技能负责把本机 frp 的真实状态取出来，用文字讲清楚。它不修改任何东西：

- 不写 `frpc.toml`，不启停 frpc，不动 LaunchAgent。
- 需要保存、启停、重启、恢复备份时，只能由用户在 Mini App「本机 FRP 管理」面板里操作（有二次确认与自动备份）。
- 明文密钥不进输出；快照里的密钥字段一律是脱敏占位符。

## 多实例

一个实例 = 一个 frp 服务端在本机的对应物：自己的 LaunchAgent、自己的 `frpc.toml`、自己的日志和备份目录。

frpc 一份配置只能连一个 frps（`[[servers]]` 这类写法 frpc 0.66 会直接报 `unknown field`），所以「管理多个服务端」在本机就是「管理多个实例」，不是一份配置里写多个服务端。

快照里的 `instances[]` 给出所有实例的概要（id、名称、标签、状态、pid），`instance` 是本次详查的那一个，`activeInstance` 是面板里当前选中的实例。

## 采集

脚本在本技能目录下（`skills/frp-status/scripts/frp-snapshot.mjs`）。它相对本文件定位，插件装在哪都能跑：

```bash
node <本 SKILL.md 所在目录>/scripts/frp-snapshot.mjs                  # 当前实例的状态快照
node <本 SKILL.md 所在目录>/scripts/frp-snapshot.mjs --instance <id>   # 指定实例
node <本 SKILL.md 所在目录>/scripts/frp-snapshot.mjs --check          # 额外做连通性自检
node <本 SKILL.md 所在目录>/scripts/frp-snapshot.mjs --changes '<json>'  # 预览一组改动（不写入）
```

输出是一段 JSON，包含 `instance`、`instances`、`service`、`tunnels`、`config`、`connectivity`。

选项：

| 选项 | 作用 |
| --- | --- |
| `--instance <id>` | 查哪个实例。不给就是当前实例。id 来自 `instances[].id`。 |
| `--check` | 额外做连通性自检。会向 frps 发起一次 TCP 连接、并请求一次公网入口——这是只读探测，但确实对外发出网络请求，用户问到连通性时再做。 |
| `--changes '<json>'` | 预览一组改动：合并、校验、跑 `frpc verify`（用临时副本），返回 `changes` / `errors` / `warnings` / `verify`。不写文件。 |
| `--public-url <url>` | 自检用的公网入口地址。 |
| `--config <path>` | 临时指定别的 frpc 配置文件。 |
| `--backups-dir <dir>` | 覆盖备份目录。默认读该实例自己的备份目录（插件数据目录下的 `instances/<id>/backups`）。 |

## 读懂快照

- `service.state`：运行中 / 未运行 / 未加载。`pid` 为空说明 frpc 没起来。
- `service.autostart.disabled`：为 true 表示 launchd 把这个作业禁用了，此时启停会失败，需要用户先恢复自启。
- `service.configPendingRestart`：为 true 表示配置文件已经变了但服务还在跑旧配置。
- `tunnels[]`：每条隧道的名称、类型、本地地址、是否加密、是否配了密钥（只给 `secretKeySet` 布尔值）。
- `connectivity`：`frps`（到服务端）、`proxies`（本地端口是否在监听）、`public`（公网入口 HTTP 状态）。没跑 `--check` 时为 null。
- `instances[]`：所有实例的概要；`instance` 是本次详查的那个。
- `backups`：该实例已有的备份数量与最近一次时间。备份按实例分目录，别把 A 实例的备份恢复到 B 实例上。

## 回答的写法

先给结论，再给依据：

1. 一句话结论：能不能远程访问、服务在不在跑、哪一条隧道有问题。
2. 支撑数据：服务状态与 PID、两条隧道的监听情况、公网入口的 HTTP 状态码与耗时。
3. 要用户动手时，说清在哪一步操作：例如「隧道 demo-ws 没在监听，先确认 127.0.0.1:8080 上有服务在跑」。

用户问的是某一个实例时，就只讲那一个实例的结论，并说清实例名；问「几个实例都怎么样」时，先给一张实例状态一览，再挑异常的下钻。

如果配置本身有问题（`config.problems` 非空、`editable` 为 false），说明是配置文件里有表单处理不了的写法，请用户手工看一眼，不要自己改写。

## 预览改动

用户描述了想改的配置时，用 `--changes` 预览，而不是直接改文件。提交的 JSON 要带**完整的** `proxies` 列表（快照里的脱敏模型原样带上即可，密钥是占位符时会视为「不修改」）：

```json
{
  "serverAddr": "frps.example.com",
  "serverPort": 7000,
  "authMethod": "token",
  "authToken": "••••••••",
  "tlsEnable": true,
  "logLevel": "info",
  "proxies": [{ "originalName": "demo-web", "name": "demo-web", "type": "stcp", "secretKey": "••••••••", "localIP": "127.0.0.1", "localPort": 3000, "useEncryption": true }]
}
```

改动预览要针对正确的实例：带 `--instance <id>`，别把 A 实例的改动算到 B 实例头上。

配置里没写过的开关（`tlsEnable`、`logLevel`、隧道的 `useEncryption` / `useCompression`）**不要替用户补上**：不提交这个字段就是「保持原样」。只有用户明确要求打开时才提交 `true`；提交 `false` 不会写入，因为没写过的开关不补 `false`。隧道类型不在表单支持列表里时原样带上，校验会明确报「类型不支持」，不要悄悄换成别的类型。

结果里的 `changes[]` 每条都有 `risk`：

- `cloud`：这条改动需要同步改云端（服务端地址、端口、鉴权、隧道密钥、隧道增删改名），只改本机会让隧道连不上。
- `local`：只影响本机（本地端口、日志级别等），云端不用动。

`errors` 非空表示配置不合法，`verify.ok` 为 false 表示 `frpc verify` 没通过——这两种情况都**不能保存**。把问题讲清楚，让用户在 Mini App 面板里改。

## 什么时候用可视化

默认给文字结论。只有用户明确要看卡片，或状态信息多条、结构化（多条隧道 + 自检结果 + 改动清单）时，才用配套的 `frp-manager:frp-status-visualizer` 技能把同一份结果渲染成卡片。

可视化不能替代文字：卡片之外仍然要用一两句话讲清结论，卡片只承载数据和可点的追问入口。

## 边界

- 输出里不要出现绝对路径、密钥明文或内部错误栈；`configPath` 之类只用于自己核对，不要放进卡片。
- 不要为了「让状态好看」去调 `frpc verify` 以外的写操作。
- 自检是只读网络探测，但确实对外发请求；用户没问连通性时不要主动跑。
- 新增/移除实例、切换当前实例这些动作都在面板的「实例」页里做，技能只读。
