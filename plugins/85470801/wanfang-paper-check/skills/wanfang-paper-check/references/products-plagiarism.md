# 万方学位与学术文献查重系列产品详情（8 款标准版本）

万方文献相似性检测基于万方数据海量学术资源库（中国学术期刊数据库、中国学位论文全文数据库、中国学术会议文献数据库、中外专利数据库、互联网学术资源等，各子版本比对库配置不同），输出**总相似比、去除引用相似比、去除本人已发表相似比、相似片段对照及详细来源列表**。

> **动态查价与在售核验铁律**：
> 1. 本表**不写死静态单价**——各版本的当前在售状态、实时单价、单位字数（`unit_word_count`）与字符范围，**必须调用 MCP 工具 `wanfang_list_products(category="check")` 动态获取**；
> 2. 测算费用时，由 **AI 根据用户明确用途精确选定下表中的在售 `product_code`**，调用 `wanfang_recommend_product(product_code=..., char_count=...)`，严禁凭静态记忆报价或推荐当前站点未上架的版本。

---

## 产品对比总表

| 产品名称 | 精确 `product_code` | 适用人群与典型场景 | 计费口径与实时价格获取 | 常规支持格式 / 字符范围（以实时返回为准） | 必须填发表日期 |
|---|---|---|---|---|---|
| **万方本科版** | `WF_UNDERGRADUATE` | 普通全日制/成人本科、专升本毕业论文与毕业设计初稿及定稿自查 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | 否 |
| **万方硕博版** | `WF_GRADUATE` | 硕士、博士研究生（含 MBA/MPA）学位论文开题、中期、盲审及答辩前检测 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | 否 |
| **万方高职高专版** | `WF_VOCATIONAL` | 高职、高专、大专院校毕业论文与毕业实践报告查重 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | 否 |
| **万方期刊版** | `WF_JOURNAL` | 学术期刊投稿、会议论文投稿及编辑部初审预检 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | 否 |
| **万方职称版** | `WF_TITLE` | 职称晋升评审、课题结题及**已公开发表成果**复核查重 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | **是（必填 `accept_time`）** |
| **万方新文献版** | `WF_NEW_LITERATURE` | 通用未发表学术初稿、调研报告与新收录文献比对自查 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | 否 |
| **万方专著版** | `WF_MONOGRAPH` | 学术专著、教材编纂与长篇学术图书出版前相似性排查 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | 否 |
| **万方课程作业版** | `WF_COURSEWORK` | 高校平时课程论文、结课作业与读书报告自查 | 按单位字符档位计费（调 `wanfang_list_products` / `wanfang_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/rtf`；见实时 `min_word_count`–`max_word_count` | 否 |

---

## 核心选型规则与注意事项

1. **严格按培养层次区分本、硕、专（绝不笼统替选）**：
   - 本科毕业论文选 `WF_UNDERGRADUATE`，硕士/博士选 `WF_GRADUATE`，大专/高职高专选 `WF_VOCATIONAL`；三者的学位论文比对子库和报告模板不同，切勿混选，更不能把 `WF_COURSEWORK`（课程作业版）用于毕业学位论文终检。
   - 当用户只说“大学生论文”或“专业论文”时，因万方明确区分本科（`WF_UNDERGRADUATE`）与高职高专（`WF_VOCATIONAL`），**AI 必须先追问清楚培养层次后再精确选择 `product_code`**，严禁盲猜。
2. **万方职称版（`WF_TITLE`）必填日期规则**：
   - `WF_TITLE` 的 `accept_time_required = true`；调用 `wanfang_create_order` 时**必须提供真实的发表/收稿/录用日期 `accept_time`（格式 `yyyy-MM-dd`）**，以便系统正确排除该日期之后收录的本人文献干扰；若用户尚未发表或无法提供日期，应先与用户确认是否改选 `WF_JOURNAL`（期刊未发表投稿预检）或 `WF_NEW_LITERATURE`。
3. **文件排版建议**：
   - 优先推荐上传原始 `.docx` / `.doc` 文档，比 `.pdf` 更有利于万方引擎准确识别封面、目录、脚注与参考文献列表，减少因 PDF 双栏/页眉断行造成的误标红。
