# 维普 AIGC 检测系列产品详情（共 6 款）

维普 AIGC（人工智能生成内容）检测用于识别中文及英文学术文本中**疑似由大语言模型（AI）生成的文本比例与风险段落**，输出**疑似 AIGC 生成占比、人工撰写占比及分段风险定位报告**。

> **重要边界与动态查价要求**：
> 1. **AIGC 检测不是文字查重**：查重率很低的文章可能 AI 率很高，反之亦然；两项指标必须分开检测、分开解读。
> 2. **概率性风险提示**：AIGC 检测结果是基于语言统计学与深度模型特征的概率性评估，不能脱离写作过程记录单独作为学术不端的绝对定性依据。
> 3. **动态查询实时单价**：本表不写死单价，当前站点的在售版本与单篇实时价格**必须调用 MCP 工具 `weipu_list_products(category="aigc")` 或 `weipu_recommend_product(category="aigc", ...)` 动态获取**。

---

## 产品对比总表（全部按篇一口价计费）

| 产品全称 | `product_type` | 官网路径 | 适用人群与场景 | 计费方式与实时价格获取 | 允许格式 / 上限 |
|---|---|---|---|---|---|
| **维普AIGC检测·大学生版** | `aigc` | `/aigc/dxs` | 大专、高职、本科毕业论文及毕业设计 AI 生成风险自查 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/wps`，≤50MB |
| **维普AIGC检测·研究生版** | `aigc_yjs` | `/aigc/yjs` | 硕士、博士学位论文长篇文本 AI 风险定位及表达风格分析 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/wps`，≤50MB |
| **维普AIGC检测·期刊版** | `aigc_qkb` | `/aigc/qkb` | 期刊投稿与编辑部初审稿件 AI 辅助写作风险核查 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/wps`，≤50MB |
| **维普AIGC检测·职称版** | `aigc_zc` | `/aigc/zc` | 职称评审材料、课题申报与成果验收文本 AI 风险检测 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/wps`，≤50MB |
| **维普AIGC检测·作业版** | `aigc_zy` | `/aigc/zy` | 高校课程作业、平时作业与结课报告 AI 率自查 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/wps`，≤50MB |
| **维普AIGC检测·科研版** | `aigc_ky` | `/aigc/ky` | 科研论文、项目材料与学术成果 AI 生成风险排查 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | `doc/docx/txt/pdf/wps`，≤50MB |

---

## 选型与报告解读要点

1. **按篇一口价计费**：维普 AIGC 系列均**按篇收费**（1 次付款检测 1 篇，单篇最大字符上限以 `weipu_list_products` 实时返回的 `max_word_count` 及页面展示为准），无需按千字符折算件数。
2. **明确用途后再推荐**：若用户只说“想测维普 AIGC”而未说明是本专科、硕博研究生、期刊还是课程作业，必须先向用户追问学历或用途（硕士、博士长篇学位论文须选 `aigc_yjs`，本专科毕业论文选 `aigc`，两者单价与单篇字符容量不同，切勿混选）。
3. **如何正确看待并优化高 AI 率段落**：
   - 关注报告中标示为高疑似度的段落是否存在句式过度工整对称、连接词机械堆砌、论述空泛缺乏具体实验数据或真实案例支撑等特征；
   - 建议结合本人真实实验记录、调研数据与个人学术表达进行人工重写，并妥善保存历次修改底稿与实验原始材料以备学校核查；
   - 不同高校对 AIGC 比例的阈值规定差异很大，**必须以用户所在院校当年度正式书面通知为准**，不得将经验数字承诺为校方合格线。
