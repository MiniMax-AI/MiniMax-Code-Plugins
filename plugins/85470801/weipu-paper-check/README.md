# 维普查重（weipu-paper-check）

面向 MiniMax Code 的维普论文检测插件：1 个 Skill + 1 个远程 MCP 服务（`https://vpcs.fanyu.vip/api/mcp/weipu`，`streamable-http`，免鉴权）。在对话里完成维普查重、AIGC 检测、格式检测、斟知智评与专项检测的选版、算价、建单、扫码支付指引、报告下载与官方报告编码验真。

## 解决什么问题

- 不知道自己该用大学生版、研究生版、期刊版、职称版还是斟知智评 / 专项检测；
- 不知道自己的字数按哪个档位计费、大概要花多少钱；
- 分不清官方入口和仿冒站，也不清楚报告怎么下载、怎么验真；
- 忘记订单号时不知道还能不能用微信 / 支付宝的商户单号找回报告。

本插件把上述流程接进 MiniMax Code 对话：AI 先通过 MCP 读取实时在售版本与单价，按用途精确选版、算价，把确认摘要发给用户；用户明确确认后才创建订单，并引导到维普官方自助站点（`vpcs.fanyu.vip`）的收银台由用户本人扫码支付。插件不代付、不触碰支付凭证，未确认前不会静默建单。

## 示例提示词（可直接复制）

```text
帮我用维普查重一篇本科毕业论文，题目《基于深度学习的图像识别研究》，作者张三，全文约 12000 字，该选哪个版本、大概多少钱？
```

其他可用的提示：

```text
帮我查一下维普订单 123456789 现在到哪一步了？
```

```text
我有一份维普报告，报告编码是 XXXX-XXXX-XXXX，帮我确认是不是真的。
```

### 预期结果

1. 助手调用 `weipu_list_products` 读取当前站点在售版本与实时单价，推荐“维普查重-大学生版（`dxs`）”；
2. 助手调用 `weipu_recommend_product` 按约 12000 字测算计费档位与预估总价，并给出确认摘要（版本、标题、作者、单价、预估费用）；
3. 用户回复“确认”后，助手调用 `weipu_create_order`，返回订单号 `order_no` 与维普官网订单直达链接 `checkout_url`；
4. 用户打开 `checkout_url` 上传论文（或在支持 `curl` 的客户端中，由助手把本地文件直接 POST 到工具返回的一次性 `upload_url`），在官网收银台用微信扫码完成支付；
5. 支付后，助手可用 `weipu_get_order_status` 查询同一订单的进度；报告生成后在官网 `/report` 下载，也可在维普官方验真页 `https://vpcs.fanyu.vip/Verify` 用报告编码验真。

## 插件包内容

```text
weipu-paper-check/
├── plugin.json                 # Agent Plugins 1.0 清单
├── mcp.json                    # 远程 MCP：weipu -> https://vpcs.fanyu.vip/api/mcp/weipu
├── README.md
├── LICENSE                     # Apache-2.0
└── skills/
    └── weipu-paper-check/
        ├── SKILL.md            # 选版、算价、建单、下载、验真的完整流程与合规边界
        └── references/         # 产品详情、计费口径、站点信息、报告验真与 FAQ
```

## 依赖与运行要求

- 需要支持 Agent Plugins 1.0 便携插件格式、并能加载远程 `streamable-http` MCP 服务的 MiniMax Code（mcode 0.3.x 及以上）。
- 无本地依赖：不需要 Node.js、Python、任何可执行文件或安装器，插件包内没有任何脚本或原生二进制。
- 不需要注册账号、API Key 或密码；MCP 端点免鉴权直连。
- 需要可访问外网 `https://vpcs.fanyu.vip`（及备用验真域名 `https://vpcs.fanyu.com`）。

## 付费服务与账号说明

- 维普论文检测是付费的第三方检测服务，由维普官方授权自助站点（运营主体：扬州华论教育科技有限公司）按实时单价收费；插件本身免费（Apache-2.0）。
- 下单前助手必须展示确认摘要并得到用户明确确认；支付由用户在维普官网收银台本人扫码完成，插件不代付、不索取银行卡号、支付密码、验证码或 Cookie。
- 检测报告由维普官方引擎出具，可通过维普官方报告编码验真；个人自查报告不收录入库，是否满足学校 / 期刊要求请以院校或单位通知为准。
- 本站点的展示品牌名称、运营主体、ICP 备案号、客服时间与报告保留天数以 `weipu_get_guide` 返回的 `site_info` 及官网公示为准。

## 网络访问与数据处理

| 用途 | 目的地 | 说明 |
|---|---|---|
| 查询在售版本 / 实时价格、测算费用、创建订单、查询订单进度、读取站点与验真指引 | `POST https://vpcs.fanyu.vip/api/mcp/weipu` | 远程 MCP 端点（`streamable-http`，免鉴权），工具名 `weipu_list_products`、`weipu_recommend_product`、`weipu_create_order`、`weipu_get_order_status`、`weipu_get_guide` |
| 上传待检测论文文档 | `https://vpcs.fanyu.vip/api/mcp/weipu/upload?token=...` | 由 `weipu_create_order` 动态返回的一次性签名地址（15 分钟有效）；仅在用户同意上传时使用，服务端转存对象存储（OSS）并自动解析字符数 |
| 支付、下载报告与验真 | `https://vpcs.fanyu.vip/...`、`https://vpcs.fanyu.com/systemVerify` | 用户在浏览器中打开官网页面完成支付、下载与验真 |

- 发送给服务端的数据：选版所需的检测品类与版本编码、论文题目、作者姓名（职称版需真实发表日期，斟知智评可提供学科信息）、预估字符数；用户同意上传的论文文档会从本地或临时链接上传至服务端用于解析字符数与检测。
- 不收集手机号、学号、身份证号、银行卡号、微信 / 支付宝密码、短信验证码或平台账号密码；不读取与本次检测无关的文件。
- 无隐藏遥测、无广告、无第三方统计；除上述维普检测服务外不会向其他方发送数据。
- MCP 网关仅记录请求追踪 ID、平台标识、工具名、耗时与状态码，不对论文正文做明文日志留存（详见 Skill 内 `references/company-and-site.md`）。

## 许可

Apache-2.0，见 [LICENSE](LICENSE)。
