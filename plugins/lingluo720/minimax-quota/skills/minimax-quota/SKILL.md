---
name: minimax-quota
description: 查询用户 MiniMax 账户的剩余额度与余额。当用户说“查一下我的 MiniMax 额度 / 剩余额度 / 套餐额度 / 还剩多少”“MiniMax 账户余额”“额度什么时候重置”等时使用。区分订阅套餐（M Plan / Token Plan）窗口额度与按量计费钱包余额两类。
---

# MiniMax 额度查询

本插件提供两个只读工具，查询的是用户自己的 MiniMax 账户，不产生费用。

## 查询步骤

1. 用户问套餐额度、额度用了多少、什么时候重置 → 调用 `get_minimax_plan_usage`。
2. 用户问账户余额、还剩多少钱、是否欠费 → 调用 `get_minimax_wallet_balance`。
3. 用户只说“剩余额度”、不确定指哪一种 → 先查套餐额度；如果工具提示未配置订阅 Key，再说明余额查询需要 Admin Key。工具没有返回数字时不要编造。

`region` 参数一般不用填，默认自动尝试国内站（api.minimax.cn）和海外站（api.minimax.io）。

## 结果解读

- 工具返回的文字已带进度条和分栏；回复用户时原样展示，不要改写成纯数字罗列。
- 套餐额度按窗口计算：5 小时窗口和周窗口各自独立重置。返回的百分比是“已用比例”，剩余 = 总额 − 已用；状态为“无此限制”表示该档位不受这个窗口限制。
- 钱包余额只反映按量付费钱包，不含资源包余量、M Plan 套餐额度和积分。可用总额 = 现金余额 + 通用代金券 + 授信透支额度 − 欠费金额，可能为负。
- 余额接口约有 10 秒缓存延迟，与控制台数字略有出入属正常。

## 密钥未配置时

工具会返回配置说明，把说明转述给用户即可：

- 订阅 Key 在套餐管理页获取（国内站 https://platform.minimax.cn/console/plan ，海外站 https://platform.minimax.io/console/plan ）。
- Admin Key 需要开通 Admin API（Beta 定向开放）；订阅 Key 和普通按量计费 API Key 都不能查询钱包余额。
- 配置方式：运行插件目录下的 `scripts/save-key.mjs`，或设置环境变量 `MINIMAX_API_KEY` / `MINIMAX_ADMIN_API_KEY` 后重启 MiniMax Code。

不要让用户把密钥粘贴到对话里，也不要在回复中展示密钥内容。

## 常见失败

- 套餐查询提示 Key 无效：普通按量计费 API Key 不能查套餐额度，需换用订阅 Key。
- 余额查询提示“不是 Admin Key”：需换用 Admin Key。
- 提示限流：按提示的秒数稍后重试。
