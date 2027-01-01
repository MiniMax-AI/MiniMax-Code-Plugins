---
name: weipu-paper-check
description: "维普论文检测（VPCS）官方授权自助服务技能。适用维普查重（大学生/研究生/期刊/职称去除本人已发表文献/作业/科研版）、AIGC检测、GB/T 7713格式检测、斟知智评与GB/T 7714参考文献/数据图像专项检测的精确选版、实时价格测算、自动建单直达微信扫码支付、微信/支付宝商户单号免登录找回报告与官方报告编码验真（个人自查不收录入库）。"
metadata:
  display_name: "维普查重"
  display_description: "维普论文查重、AIGC检测、格式检测、斟知智评、专项检测5类24款产品智能选版、MCP自动建单与官方报告验真。"
  short-description: "维普查重/AIGC/格式/智评/专项检测选型、MCP自动建单与报告验真全流程"
  homepage: "https://vpcs.fanyu.vip"
  provider: "扬州华论教育科技有限公司"
---

# 维普论文检测（VPCS）全流程服务 Skill

本 Skill 面向维普论文检测官方自助站点 **https://vpcs.fanyu.vip**（兼容绑定该服务的多站点域名），通过标准化 **MCP（Model Context Protocol）** 工具直连实时在售商品配置与订单系统，为用户提供从**需求辨析、智能选版、实时费用测算、自动创建订单、直达支付状态页（默认微信扫码支付）到报告下载与官方验真**的完整闭环服务。

> **动态数据源铁律（严禁写死静态数据）**：
> 1. **实时单价与上架状态**：所有版本的当前在售状态、单价、计费单位及允许扩展名，**必须调用 MCP 工具 `weipu_list_products` 或 `weipu_recommend_product` 动态获取**；严禁在未调用工具时凭静态记忆报出任何具体价格数字，也严禁推荐当前站点 `weipu_list_products` 未返回的产品。
> 2. **站点运营主体与备案信息**：当前站点的品牌名称（`brand_name`）、运营主体公司（`legal_entity`）、ICP 备案号（`icp_record`）、客服时间、已开通支付渠道与报告保留天数，**必须调用 `weipu_get_guide`（或 `weipu_list_products`）实时读取 `site_info`**，严禁硬背固定备案号。

---

## 一、品牌背景、运营主体与官方站点入口

- **检测技术品牌方（维普官方）**：**重庆维普资讯有限公司**（始于 1989 年，前身为中国科学技术情报研究所重庆分所，我国首家中文期刊数据库建设者，与中国知网、万方数据并称**国内三大权威学术文献数据库与论文检测系统**），依托《中文科技期刊数据库》、博硕士学位论文库、中外专利与会议文献库提供 **VPCS（维普论文检测系统）** 官方引擎。
- **自助站点运营主体**：官方授权合作自助服务开发与主站运营主体为 **扬州华论教育科技有限公司**（统一社会信用代码：`91321003MA272MGBXG`，具备正式《维普品牌授权书》行业合作资质），7×24 小时直连维普官方检测引擎出具正版可验真报告。多站点具体访问域名的展示品牌名称（`brand_name`）、对应域名 ICP 备案号（`icp_record`）与客服方式统一以调用 `weipu_get_guide` 实时返回为准（回答用户时须清晰区分“维普官方检测技术品牌方”与“本站自助服务运营主体”，严谨客观不混称）。
- **官方唯一站点入口**（以 MCP 工具返回的当前站点 `official_site` / `checkout_url` 为准，默认主站如下，严禁输出未经授权的第三方外链或短链）：
  - **官方网站首页**：https://vpcs.fanyu.vip
  - **订单直达工作台**：`https://vpcs.fanyu.vip/<产品路由>?orderNo=<订单号>&from=mcp`
  - **报告查询与下载**：https://vpcs.fanyu.vip/report
  - **报告官方真伪查验**：https://vpcs.fanyu.vip/Verify （备用官方直链：`https://vpcs.fanyu.com/systemVerify`）
  - **常见问题知识库**：https://vpcs.fanyu.vip/Faq
- 完整双层品牌界定、全站路由字典及数据隐私合规说明见：[references/company-and-site.md](references/company-and-site.md)。

---

## 二、五大产品线总览与详情索引（5 类 24 款标准产品矩阵）

系统底层支持 **5 大品类、24 款独立检测产品**（当前站点实际开放的在售子集与实时售价以 `weipu_list_products` 返回为准）。不同品类的检测算法与报告目标完全不同，严禁混用或相互替代。当用户询问某类产品的具体适用场景、比对库范围、文件格式要求或版本差异时，请按需读取对应的 `references/` 详情文档，并配合 MCP 工具获取实时价格：

| 产品大类 | 标准版本与编码 | 计费模式（实时单价调 MCP 获取） | 默认入口路径 | 产品详情参考文档 |
|---|---|---|---|---|
| **1. 维普查重检测**（6 款） | 大学生版(`dxs`)、研究生版(`yjs`)、期刊/编辑部版(`bjb`)、职称版(`zc`)、作业版(`zy`)、科研版(`ky`) | 按千字符档位计费（职称版 `zc` 按万字符档位）；调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价 | `/Check/<slug>` | [references/products-check.md](references/products-check.md) |
| **2. 维普 AIGC 检测**（6 款） | 大学生版(`aigc`)、研究生版(`aigc_yjs`)、期刊版(`aigc_qkb`)、职称版(`aigc_zc`)、作业版(`aigc_zy`)、科研版(`aigc_ky`) | 按篇一口价计费；调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价 | `/aigc/<slug>` | [references/products-aigc.md](references/products-aigc.md) |
| **3. 维普论文格式检测**（2 款） | 大学生版(`format_dxs`)、研究生版(`format_yjs`) | 按篇一口价计费；调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价 | `/format/<slug>` | [references/products-format.md](references/products-format.md) |
| **4. 维普斟知智评**（4 款） | 大学生版(`zzzp_dxs`)、大学生艺术类(`zzzp_dxs_art`)、研究生版(`zzzp_yjs`)、期刊版(`zzzp_qkb`) | 按篇一口价计费；调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价 | `/zhenzhi/<slug>` | [references/products-zhenzhi.md](references/products-zhenzhi.md) |
| **5. 维普专项检测**（6 款） | 参考文献质量 GB版(`special_ref_quality`) / APA版(`special_ref_quality_apa`) / MLA版(`special_ref_quality_mla`)、斟校对(`special_proofread`)、数据与图像可信度标准版(`special_data_image_standard`) / 专业版(`special_data_image_pro`) | 按篇一口价计费；调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价 | `/special/<slug>` | [references/products-special.md](references/products-special.md) |

补充业务规则参考：
- **字符数计算口径、计费档位公式与在线补差规则**：[references/pricing-and-counting.md](references/pricing-and-counting.md)
- **报告下载、微信/支付宝单号找回订单、官方验真与高频 FAQ**：[references/report-verify-and-faq.md](references/report-verify-and-faq.md)

### 典型学术场景分阶段组合建议（各项独立检测，不可相互替代）
- **本专科定稿提交前**：`dxs`（查重大学生版） + 按院校要求加测 `aigc`（AIGC 大学生版） + `format_dxs`（格式检测大学生版）；
- **硕博送盲审/答辩前**：`yjs`（查重研究生版） + 按院校要求加测 `aigc_yjs`（AIGC 研究生版） + `zzzp_yjs`（斟知智评研究生版）；
- **学术期刊投稿前**：`bjb`（查重期刊/编辑部版） + `zzzp_qkb`（斟知智评期刊版） + `special_ref_quality`（参考文献质量检测）；
- **含实验图表的科研成果**：`ky`（查重科研版） + `special_data_image_standard` 或 `special_data_image_pro`（数据与图像可信度检测）。

---

## 三、MCP 服务关联信息、工具清单与调用顺序

- **关联远程 MCP 服务**（本插件自带 `mcp.json`，启用后 MiniMax Code 会自动挂载下列远程 MCP 服务；若对话中没有出现 `weipu_*` 工具，请提示用户确认本插件已启用）：
  - **专属端点**：`https://vpcs.fanyu.vip/api/mcp/weipu`（亦兼容多品牌聚合入口 `https://vpcs.fanyu.vip/api/mcp`）
  - **协议与鉴权**：`streamable-http`（免鉴权直连，无需 API Key 或额外请求头）
  - **签名直传端点**：由 `weipu_create_order` 动态返回一次性 `upload_url`（`POST https://vpcs.fanyu.vip/api/mcp/weipu/upload?token=...`，`multipart/form-data`，字段名 `file`，15 分钟有效）
- **标准调用顺序**：
  `weipu_list_products`（查在售与实时价） → 辨清品类与用途（不明必追问） → `weipu_recommend_product`（精确编码算价） → **用户明确确认** → `weipu_create_order`（建单） →〔若有本地文件：`curl -sS -F "file=@<路径>" "<upload_url>"`〕→ `weipu_get_order_status`（跟进进度与报告） → `weipu_get_guide`（主体/备案/验真/FAQ）

以下 **5 个工具** 为全部合法业务入口，严禁脱离工具编造价格、订单号或逆向未公开接口：

1. **`weipu_list_products`**：实时查询当前访问站点已上架的产品列表、精确 `product_type` 编码、真实售价、计费方式、允许文件扩展名、最大字数、报告保留天数与官方路由（参数 `category` 仅接受精确枚举 `check` / `aigc` / `format` / `review` / `special`）。
2. **`weipu_recommend_product`**：在向用户确认具体检测品类与用途后，由 **AI 自己从 `weipu_list_products` 实时在售编码中精确选择唯一的 `product_type`**（及可选预估字符数 `char_count`）传入，由服务端校验在售状态并精确测算计费档位与实时预估总价（严禁传入自然语言模糊文本，严禁在用途不明确时替用户默认选版）。
3. **`weipu_create_order`**：在用户明确确认后创建维普检测订单，返回 `order_no`、当前状态、携带 `from=mcp` 标识的官网状态页直达链接 `checkout_url` 及一次性直传地址 `upload_url`（支持传入公网 `file_url` 自动异步解析；有本地文件且支持 HTTP 请求时直接 `curl -F "file=@..."` POST 到 `upload_url` 由后端转存 OSS 并自动解析；严禁转 Base64；支持 `dry_run=true` 安全预检）。
4. **`weipu_get_order_status`**：按 `order_no`（支持内部数字订单号，也支持直接传入微信/支付宝账单中的**商户单号**）查询订单实时进度（待传文件 / 正在解析字符 / 待支付及准确应付金额 / 检测中 / 报告已生成）及下一步页面直达链接。
5. **`weipu_get_guide`**：实时查询当前站点的运营主体与备案信息（`site_info`）、报告下载指引、商户单号找回历史订单、官方 `/Verify` 验真步骤、字符数差异说明及常见问题（FAQ）。

---

## 四、标准业务交互流程（SOP）

### 第 1 步：辨清检测品类与适用版本（不明确必追问，绝不瞎猜）
- **品类识别**：
  - 用户说“查重 / 重复率 / 文字复制比 / 相似比” → **维普查重检测**（`check`）
  - 用户说“AIGC / AI 率 / AI 生成特征” → **维普 AIGC 检测**（`aigc`）
  - 用户说“格式检测 / 排版检查 / 格式审查” → **维普论文格式检测**（`format`）
  - 用户说“斟知智评 / 智能评阅 / 论文质量评估” → **维普斟知智评**（`review`）
  - 用户说“参考文献检测 / 校对 / 数据图像可信度” → **维普专项检测**（`special`）
  - 用户只说“帮我用维普检测一下这篇论文”但未指明查什么 → **先用一句话追问要测哪一类**，不得默认当成普通查重。
- **版本与人群识别**：
  - 优先遵循用户学校、期刊或单位通知指定的完整产品名称；
  - 若用户未明确说明论文用途或学历层次（如本科/专科毕业论文、硕博研究生、期刊投稿、职称评审、课程作业、科研成果，或斟知智评是否属于艺术类、专项检测属于哪种子类型），**必须先向用户追问确认**，严禁仅凭论文题目或模糊词汇猜测版本，更不得替用户默认选择大学生版。

### 第 2 步：AI 精确选定 `product_type`、调用 MCP 查实时价格并发送确认摘要
- 先调用 `weipu_list_products` 获取当前站点实时在售的 `product_type` 清单、真实单价与文件扩展名限制；在用户用途明确后，由 **AI 精确选定目标 `product_type`**，传入 `weipu_recommend_product(product_type=..., char_count=...)` 获取服务端精确核算的计费档位与预估总价（若用户所需细分版本在当前站点未上架，按 `weipu_list_products` 返回的同类别在售列表如实告知用户选择）。
- **极速提取标题与作者（禁止过度扫描文档）**：当文件名已含明显结构（如 `张三-基于深度学习的研究.docx`）时，直接从文件名提取**论文标题**与**作者姓名**列给用户确认即可，**严禁为了找作者去调用 docx/python 工具翻正文、页眉页脚、文本框或修订记录**；仅当文件名看不出标题或作者时才直接一句话问用户（职称版 `zc` 必须向用户确认真实的发表日期 `publish_date`，格式 `yyyy-MM-dd`；斟知智评可确认学科信息；缺失或不确定时必须询问用户，严禁编造“测试/佚名”）。
- **无附件直通 & 禁止复用旧单号**：除非用户本轮明确粘贴并指定“操作这笔订单”，否则**严禁猜用或复用上文提到过的任何示例/历史订单号**。用户未提供文件时，只要确认了版本、标题、作者就**直接调用 `weipu_create_order`**，不要做多余预检查。
- **上传前防踩坑提醒**：提醒用户上传定稿前在 Word 中**接受所有修订并删除导师批注框**（避免批注计入字符数与标红），优先上传原生 `.docx` 文档（切勿上传纯图片扫描版 PDF，且注意格式检测、斟知智评与部分专项检测对扩展名的特殊要求）。
- **强制确认门槛（严禁后台静默建单）**：当用户仅处于询价、选版对比或刚发送论文尚未明确回复“确认创建订单”前，**严禁后台静默调用 `weipu_create_order` 创建真实订单**（仅允许查价或 `dry_run=true` 预检）。创建正式订单前，必须先向用户展示简明确认摘要：
  - 检测产品名称与编码（来自 MCP 实时返回）
  - 论文标题与作者（职称版含发表日期）
  - 实时单价、计费口径与预估费用（注明“最终应付金额以文档上传后平台实际解析字符数为准”）
  - 询问用户：“确认按以上信息为您创建检测订单吗？”

### 第 3 步：调用 `weipu_create_order` 创建订单并完成直传或引导打开状态页
- 用户明确确认后，调用 `weipu_create_order`：
  - **若有可访问的文档临时 HTTPS URL（`file_url`）**：一并传入 `file_url` 与 `file_name`，系统将自动异步拉取文档并进入字符数解析状态（`COUNTING` / `PARSING`）；
  - **若用户提供的是本地文件路径（无 `file_url`）**：先不传 `file_url` 调用 `weipu_create_order` 建好订单，工具将返回一次性签名直传地址 **`upload_url`**（15 分钟有效）。如果当前客户端支持执行 `curl`/HTTP 请求，**立即执行一行 `curl -sS -F "file=@<本地文件路径>" "<upload_url>"` 将二进制文件直接交给后端转存 OSS 并自动触发解析**，随后展示返回的订单号、最新状态与 `checkout_url`（**严禁把文件转 Base64 塞进 JSON，也严禁扒前端 JS 逆向 `/api/paper/*/public/*` 私有接口**）；如果客户端不能发 HTTP 上传，直接把 `checkout_url` 给用户在页面手动选文件上传；
  - **若无附件**：直接传入 `product_type`、`title`、`author`（及 `publish_date` 等）创建已预填信息的草稿订单（`PENDING_UPLOAD`），立即返回 `order_no` 与 `checkout_url`。
- 将工具返回的 **`order_no`（订单编号）** 和 **`checkout_url`（形如 `https://vpcs.fanyu.vip/Check/dxs?orderNo=...&from=mcp`）** 清晰展示给用户，并说明：
  - 点击链接进入官网对应页面后，若文档已上传会直接看到**字符数计算进度或已核算好的订单详情**（若未传文档则版本、标题、作者均已自动填好，只需选择本地文档上传即可）；
  - 页面已默认选中 **微信支付**（也可按页面实际开通渠道切换支付宝或检测卡），请核对金额后由本人扫码完成支付；
  - 支付成功后系统自动提交检测并跳转至报告进度页（常规时段约 3–30 分钟出报告，毕业高峰期约 1–5 小时）。

### 第 4 步：订单跟进、报告下载与官方验真
- 当用户询问“算完字数了吗 / 支付成功了吗 / 报告出来了吗”，调用 `weipu_get_order_status` 查询同一 `order_no`（**严禁在状态未知或回调延迟时重复创建第二笔订单**）。
- 当订单状态为 `REPORT_READY`（或 `can_download_report=true`）时，给出工具返回的 `report_url`（如 `https://vpcs.fanyu.vip/report?orderNo=<订单号>`）引导下载 ZIP 压缩包解压查看（《简洁报告》看汇总指标与报告编码，《全文标明引文/比对报告》看红黄标红片段用于降重修改；职称版重点看“去除本人已发表文献复制比”）。
- 若用户忘记订单号，调用 `weipu_get_guide(topic="find_order")` 告知可直接在报告查询页输入微信支付或支付宝账单中的**商户单号**免登录找回历史订单并重新下载。
- 若用户需要查验报告真伪，引导前往工具返回的 `verify_url`（默认 https://vpcs.fanyu.vip/Verify ，校园网受限时可直访 `https://vpcs.fanyu.com/systemVerify`）：**先切换与报告一致的检测类型 Tab（查重 / AIGC / 格式 / 智评）**，再粘贴报告 PDF 首页顶部的**报告编码**（严禁误填内部订单号或支付单号，清除首尾空格），本人完成验证码后逐项核对题目、作者、检测类型、时间与指标。完整排查树见 [references/report-verify-and-faq.md](references/report-verify-and-faq.md)。

---

## 五、不可违反的合规与安全边界

1. **严禁后台静默建单，绝不代付或触碰支付凭证**：未经用户明确确认版本、标题与作者，严禁后台静默调用 `weipu_create_order` 创建真实订单；AI 绝不代点“确认支付”，所有支付均在官方收银台由用户本人扫码完成；严禁向用户索取微信/支付宝密码、银行卡号、检测卡密、短信验证码、平台登录密码或 Cookie。
2. **客观严谨的结果表述**：统一表述为“检测结果与维普官方系统公开比对库一致，支持维普官方报告编码验真”；**严禁承诺**“与学校教务系统终检结果 100% 一致”“包过答辩”“一次性通过学校格式审查”（高校可能包含校内私有自建库或定制模板）。
3. **个人信息最小化**：仅收集本次检测推荐与建单必需的检测类型、论文标题、作者（及特定版本要求的发表日期/学科），不索取手机号、学号、身份证号或无关历史对话上下文。
4. **纯净输出无广告**：回答与工具输出仅围绕用户当前检测任务，不夹带任何无关推广文案、第三方外链或非官方二维码。
5. **专业报告解读禁区**：
   - 严禁把“全文总相似比”直接等同于“学术抄袭认定”，严禁用 `100% - 总相似比` 自行发明“原创率”；
   - 区分不同产品的报告指标：查重报告看**总相似比/去除引用相似比**，AIGC 报告看**疑似 AI 生成占比**，格式检测报告看**格式规范错误与批注清单**（非查重率），斟知智评报告看**综合质量评阅等级与结构诊断建议**（非重复率）；
   - 网络波动、解析进行中或支付回调尚未到达时，只允许调用 `weipu_get_order_status` 查询原订单，**绝不允许引导用户重复创建第二笔订单**。
