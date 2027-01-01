---
name: wanfang-paper-check
description: "万方数据文献相似性查重与文本AIGC检测自助服务技能。适用万方本科版/硕博版/高职高专版/期刊版/职称版（排除本人已发表文献）/新文献版/专著版/课程作业版与万方文本AIGC检测的实时在售查价测算、精确编码自动解析建单直达微信扫码支付界面、微信/支付宝商户单号免登录找回报告与万方四段式报告编号官方验真（个人自查不收录入库）。"
metadata:
  display_name: "万方查重"
  display_description: "万方论文查重（本科/硕博/高职/期刊/职称等）与文本AIGC检测智能选版、MCP自动建单直达支付页与官方验真。"
  short-description: "万方查重/文本AIGC选型、MCP自动建单直达支付界面与报告验真全流程"
  homepage: "https://www.wanfangsvip.com"
  provider: "扬州华论教育科技有限公司"
---

# 万方论文检测全流程服务 Skill

本 Skill 面向万方自助检测官方站点 **https://www.wanfangsvip.com/**（兼容绑定该服务的多站点域名），通过标准化 **MCP（Model Context Protocol）** 工具直连实时在售商品目录与订单系统，为用户提供从**需求辨析、精确选版、实时费用测算、自动解析建单、直达订单支付界面（默认微信扫码支付）到报告下载与官方验真**的完整闭环。

> **动态数据源铁律（严禁写死静态数据）**：
> 1. **实时在售商品与单价**：当前站点的实际在售版本清单、精确 `product_code`、单位字符单价、起检/上限字数及允许文件格式，**必须调用 MCP 工具 `wanfang_list_products` 动态获取**；费用测算调用 `wanfang_recommend_product`。严禁在未调用工具时凭静态记忆报出任何价格数字，也严禁推荐 `wanfang_list_products` 未返回的未上架产品。
> 2. **站点运营主体与备案信息**：当前站点的品牌名称（`brand_name`）、运营主体公司（`legal_entity`）、ICP 备案号（`icp_record`）、客服时间及已开通支付渠道，**必须调用 `wanfang_get_guide` 实时读取返回的 `site_info`**，严禁硬背固定备案号。

---

## 一、万方品牌背景、运营主体与官方站点入口

- **检测技术品牌方（万方官方）**：**北京万方数据股份有限公司**（由中国科学技术信息研究所〔中信所〕联合组建的国家级大型科技信息数据库服务商，与中国知网、维普资讯并称**国内三大权威学术文献数据库与论文相似性检测系统**），依托《万方数据知识服务平台》（学术期刊、博硕士学位论文、会议、中外专利、标准及法律法规库）提供万方相似性检测与文本 AIGC 检测官方引擎。
- **自助站点运营主体**：官方合作自助服务开发与主站运营主体为 **扬州华论教育科技有限公司**（统一社会信用代码：`91321003MA272MGBXG`），7×24 小时直连万方官方引擎实时解析计费并出具正版可验真报告。多站点具体访问域名的展示品牌名称（`brand_name`）、对应域名 ICP 备案号（`icp_record`）与客服方式统一以调用 `wanfang_get_guide` 动态返回的 `site_info` 为准（回答用户时须清晰区分“万方数据官方技术品牌方”与“本站自助服务运营主体”，严谨客观不混称）。
- **官方唯一站点入口**（实际交互中以 MCP 工具返回的当前域名链接为准，默认主站如下，严禁输出非官方授权的第三方外链或短链）：
  - **官方网站首页 / 自助下单入口**：https://www.wanfangsvip.com/ （及 `https://www.wanfangsvip.com/pwf`）
  - **MCP 订单支付直达界面**：`https://www.wanfangsvip.com/pwf?orderNo=<订单号>&stage=payment&from=mcp`
  - **订单进度与报告查询下载页**：`https://www.wanfangsvip.com/pwf/check?orderNo=<订单号>`
  - **万方数据唯一官方真伪核验平台**：https://truth.wanfangdata.com.cn/
  - **常见问题知识库**：https://www.wanfangsvip.com/faq
- 完整双层品牌界定、站点路由字典与隐私安全说明见：[references/company-and-site.md](references/company-and-site.md)。

---

## 二、万方产品线总览与详情索引（以 `wanfang_list_products` 实时在售为准）

平台核心覆盖 **万方学位与学术文献查重系列** 与 **万方文本 AIGC 检测系列**。不同版本的比对资源库、格式限制与必填字段不同，严禁混用。当用户询问具体产品的适用场景、支持格式或版本对比时，请按需读取对应的 `references/` 详情文档，并调用 `wanfang_list_products` 获取当前站点实时在售列表与单价：

| 产品系列 | 常见标准版本与 `product_code`（以实时在售为准） | 计费模式（实时单价调 MCP 获取） | 官方下单入口 | 产品详情参考文档 |
|---|---|---|---|---|
| **1. 万方学位与学术文献查重** | 万方本科版(`WF_UNDERGRADUATE`)、万方硕博版(`WF_GRADUATE`)、万方高职高专版(`WF_VOCATIONAL`)、万方期刊版(`WF_JOURNAL`)、万方职称版(`WF_TITLE`)、万方新文献版(`WF_NEW_LITERATURE`)、万方专著版(`WF_MONOGRAPH`)、万方课程作业版(`WF_COURSEWORK`) | 按站点配置的单位字数（常见每 1,000 字符）向上取整计费；调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价 | `https://www.wanfangsvip.com/pwf` | [references/products-plagiarism.md](references/products-plagiarism.md) |
| **2. 万方文本 AIGC 检测** | 万方文本AIGC检测(`WF_TEXT_AIGC`)（其他站点动态扩展产品亦通过 `wanfang_list_products` 实时识别） | 按站点配置的单位字数（常见每 1,000 字符）向上取整计费；调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价 | `https://www.wanfangsvip.com/pwf` | [references/products-aigc-and-special.md](references/products-aigc-and-special.md) |

补充业务规则参考：
- **字符数解析口径、计费档位公式与补差规则**：[references/pricing-and-counting.md](references/pricing-and-counting.md)
- **报告下载、支付单号查单、万方四段编码官方验真与高频 FAQ**：[references/report-verify-and-faq.md](references/report-verify-and-faq.md)

---

## 三、MCP 服务关联信息、工具清单与调用顺序

- **关联远程 MCP 服务**（本插件自带 `mcp.json`，启用后 MiniMax Code 会自动挂载下列远程 MCP 服务；若对话中没有出现 `wanfang_*` 工具，请提示用户确认本插件已启用）：
  - **专属端点**：`https://www.wanfangsvip.com/api/mcp/wanfang`（亦兼容多品牌聚合入口 `https://www.wanfangsvip.com/api/mcp`）
  - **协议与鉴权**：`streamable-http`（免鉴权直连，无需 API Key 或额外请求头）
  - **签名直传端点**：由 `wanfang_create_order` 动态返回一次性 `upload_url`（`POST https://www.wanfangsvip.com/api/mcp/wanfang/upload?token=...`，`multipart/form-data`，字段名 `file`，15 分钟有效）
- **标准调用顺序**：
  `wanfang_list_products`（查在售与实时价） → 辨清查重/AIGC 与用途（不明必追问） → `wanfang_recommend_product`（精确编码算价） → **用户明确确认** → `wanfang_create_order`（建单/获取 `upload_url`） →〔若有本地文件：`curl -sS -F "file=@<路径>" "<upload_url>"` 一步转存解析出准确金额与扫码页〕→ `wanfang_get_order_status`（跟进进度与报告） → `wanfang_get_guide`（主体/备案/验真/FAQ）

以下 **5 个工具** 为全部合法业务入口，严禁脱离工具编造价格、订单号或逆向未公开接口：

1. **`wanfang_list_products`**：实时查询当前站点已上架的万方产品清单、精确 `product_code`、真实单价、单位字数、允许上传的文件扩展名、单篇字符上下限与日期必填要求（参数 `category` 仅接受精确枚举 `check` / `aigc` / `special`）。
2. **`wanfang_recommend_product`**：在向用户确认具体检测类别与论文用途后，由 **AI 自己从 `wanfang_list_products` 返回的实时在售编码中精确选定唯一的 `product_code`**（及可选预估字符数 `char_count`）传入，由服务端校验在售状态并精确测算计费件数与参考总价（严禁传入自然语言模糊文本，严禁在用途不明时默认替选本科版）。
3. **`wanfang_create_order`**：按精确 `product_code` 自动创建万方检测订单并返回**直接进入订单支付界面**的链接 `checkout_url`（默认自动选中并弹出**微信扫码支付**）。支持传入公网 `file_url` 或纯文本 `content_text` 一步完成字符数实时解析与准确金额核算；无公网链接时同时返回 15 分钟有效的一次性 **`upload_url`**（支持直接 `curl -F "file=@..."` POST 上传二进制文件由后端转存 OSS 并同步解析建单；严禁转 Base64）；支持 `dry_run=true` 预检。
4. **`wanfang_get_order_status`**：按 `order_no`（支持内部数字订单号，也支持直接传入微信支付或支付宝账单中的**商户单号**）查询实时订单进度（待支付及准确金额 / 已支付检测中 / 检测完成及总相似比或 AIGC 率）与下一步直达链接。
5. **`wanfang_get_guide`**：实时查询当前站点的运营主体与备案信息（`site_info`）、万方报告下载（`/pwf/check`）、订单找回、官方 `truth.wanfangdata.com.cn` 四段报告编码验真步骤及常见问题。

---

## 四、标准业务交互流程（SOP）

### 第 1 步：先查实时在售清单，辨清需求层级（不明确必追问，绝不替选）
- 先调用 `wanfang_list_products` 获取当前站点真实在售的 `product_code` 列表、单价与规则。
- 区分用户是要测 **文字相似性查重** 还是 **文本 AIGC（AI 生成率）**；若用户只说“帮我测一下万方”，先用一句话追问清楚。
- 查重必须确认论文具体用途/培养层次（如本科 `WF_UNDERGRADUATE`、硕博研究生 `WF_GRADUATE`、高职高专/大专 `WF_VOCATIONAL`、期刊投稿 `WF_JOURNAL`、职称评审 `WF_TITLE`、新文献 `WF_NEW_LITERATURE`、专著 `WF_MONOGRAPH`、课程作业 `WF_COURSEWORK`，以当前站点实际在售为准），遵循“学校/期刊/单位书面通知 > 平台场景推荐”。**注意：若用户只说“大学生”或“专业论文”，未明确是本科还是大专/高职高专或硕博，必须先追问确认，严禁默认替选 `WF_UNDERGRADUATE`！**
- 若所选版本的 `accept_time_required=true`（如 **万方职称版 `WF_TITLE`**），必须向用户确认真实的发表/收稿/录用日期 `accept_time`（格式 `yyyy-MM-dd`），严禁编造日期。

### 第 2 步：AI 精确选定 `product_code` 测算实时费用并发送确认摘要
- 用户明确用途后，由 **AI 精确选定对应的在售 `product_code`**，调用 `wanfang_recommend_product(product_code=..., char_count=...)` 获取实时单价、预估件数与预估总价，并核对格式限制（注意：`WF_TEXT_AIGC` 通常仅支持 `doc/docx/txt/pdf`，不支持 `rtf`，以接口返回 `allowed_extensions` 为准）。
- 确认**论文标题**与**作者姓名**（不得使用“测试/论文”等假名占位）。
- **上传前防踩坑提醒**：提醒用户定稿上传前在 Word 中**接受所有修订并删除导师批注框**（防止批注计入字符数与标红），优先上传原生 `.docx`/`.doc`（避免纯图片扫描版 PDF 无法提取有效文字流）。
- **强制确认门槛（严禁后台静默建单）**：当用户仅处于询价、选版对比或刚发送论文尚未明确回复“确认创建订单”前，**严禁后台静默调用 `wanfang_create_order` 创建真实订单**（仅允许查价或 `dry_run=true` 预检）。在调用 `wanfang_create_order` 前，必须先向用户展示确认摘要：**检测版本名称与 `product_code`、论文标题、作者（及职称版日期）、实时单价与预估金额（注明最终金额以系统实际解析字符数为准）**，获得用户明确确认后再建单。

### 第 3 步：调用 `wanfang_create_order` 直传文件或直达支付界面
- **极速规则**：文件名形如 `作者-标题.docx` 时直接提取作者与标题列给用户确认即可，**严禁调用 docx/python 工具翻正文、页眉页脚、文本框或修订记录**；**严禁猜用或复用上文历史/示例订单号**。
- 用户确认后传入精确 `product_code` 调用 `wanfang_create_order`：
  - **优先传入 `file_url`（与 `file_name`）**，或当用户直接在对话中粘贴全文时传入 **`content_text`**：服务端将实时解析准确字符数并算出应付金额 `pay_amount`，返回 **`order_no`** 及 **`checkout_url`（`https://www.wanfangsvip.com/pwf?orderNo=<订单号>&stage=payment&from=mcp`）**；
  - **若用户提供的是本地文件路径（无 `file_url` 且无全文文本）**：不传 `file_url` 调用 `wanfang_create_order`，工具除预填页 `checkout_url` 外还会返回 15 分钟有效的一次性 **`upload_url`**。若当前客户端支持执行 `curl`/HTTP 请求，**立即执行一行 `curl -sS -F "file=@<本地文件路径>" "<upload_url>"` 直接上传二进制文件**，后端自动转存 OSS 并同步解析建单返回真实 `order_no`、`word_count`、`pay_amount` 与直达微信扫码页的 `checkout_url`（**严禁把文件转 Base64 塞进 JSON，也严禁扒前端 JS 逆向 `/api/paper/*/public/*` 私有接口**）；
  - **若无附件且无法发 HTTP 上传**：直接返回预填好版本、标题与作者的 `checkout_url`，用户选择本地文件上传后自动进入支付界面并弹出微信收款码（不做多余预检查）。
- 将订单信息与 `checkout_url` 展示给用户，并说明：
  - 打开该链接将**直接进入万方订单支付界面**，页面已默认选中 **微信支付** 并自动弹出微信付款二维码（也可按站点开通渠道切换支付宝或检测卡）；
  - 本人扫码完成支付后系统自动提交万方检测并跳转至进度与报告下载页（常规检测约 5–60 分钟，高峰期可能延长）。

### 第 4 步：进度查询、报告下载与官方验真
- 用户追问检测进度时，调用 `wanfang_get_order_status` 查询原 `order_no`（严禁重复建单）；检测完成后引导打开 `https://www.wanfangsvip.com/pwf/check?orderNo=<订单号>` 下载报告压缩包（建议在 **3 天保留期**内及时下载保存；《简明报告》看总相似比与四段式编号，《全文比对/详细片段报告》用于降重修改，职称版重点看“去除本人已发表文献相似比”）。
- **报告官方验真**：引导前往万方数据唯一官方真伪验证平台 **https://truth.wanfangdata.com.cn/** ，选择与报告一致的万方检测版本，从 PDF 报告首页复制**由连字符分隔的四段式报告编号**（严禁误填本站数字订单号或微信/支付宝单号，清除首尾空格），由本人识别验证码后核对文献名称、检测时间与总相似比/AIGC 率。完整排错树见 [references/report-verify-and-faq.md](references/report-verify-and-faq.md)。

---

## 五、不可违反的合规与安全边界

1. **严禁后台静默建单，绝不代付或索取支付敏感信息**：未经用户明确确认版本、标题与作者，严禁后台静默调用 `wanfang_create_order` 创建真实订单；AI 绝不代点“确认支付”，所有付款均由用户本人在官方支付界面扫码完成；严禁索取支付密码、银行卡号、检测卡密、短信验证码或账号密码。
2. **客观严谨的结果表述**：检测结果与万方对应版本官方算法及公开比对库一致，支持万方官方编码验真；**严禁承诺**“与学校/期刊终审结果 100% 完全一致”或“保证通过答辩/录用”。
3. **纯净输出与最小化采集**：不索取学号、手机号、身份证号等无关个人信息；输出中不夹带任何无关推广广告或非官方链接。
4. **专业学术解读禁区**：
   - 严禁将“总相似比”直接称为“抄袭率”，严禁用 `100% - 总相似比` 自行杜撰“论文原创率”；
   - 万方文字相似性查重与万方文本 AIGC 检测分属两套独立评估体系，严禁用其中一个指标替代另一个指标，也不得自创全国统一合格线（必须以用户学校、期刊或评委会当年度正式书面规定为准）；
   - 建单后如遇网络超时、支付确认中或报告生成中，只允许调用 `wanfang_get_order_status` 跟进原 `order_no`，**严禁引导用户重复创建新订单或重复付款**。
