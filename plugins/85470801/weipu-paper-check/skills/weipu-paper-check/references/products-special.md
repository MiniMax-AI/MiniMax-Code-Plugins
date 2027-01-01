# 维普专项检测系列产品详情（共 6 款）

维普专项检测针对学术写作中的**参考文献引用规范、语言文字校对、科研实验数据与图表图像真实性**提供高精度的单点专项核查服务。

> **重要边界与动态查价要求**：
> 1. 专项检测不能替代全文文字查重或 AIGC 检测；
> 2. 各专项产品对**上传文档格式有严格的独立要求**（例如 `special_ref_quality` 和 `special_proofread` 仅接受 `.docx`），建单前务必帮用户核对文件扩展名；
> 3. 专项产品价格与上架配置会随站点策略动态调整，本表**不写死静态单价**，回答前**必须调用 MCP 工具 `weipu_list_products(category="special")` 或 `weipu_recommend_product(category="special", ...)` 获取当前站点实时在售列表与真实单价**。

---

## 产品对比总表（按篇一口价计费）

| 产品全称 | `product_type` | 官网路径 | 适用人群与检测重点 | 计费方式与实时价格获取 | 严格格式限制 |
|---|---|---|---|---|---|
| **维普斟知·参考文献质量检测GB版** | `special_ref_quality` | `/special/ref-gb` | 按中国国家标准（GB/T 7714）核查参考文献真实性、引用匹配度与著录规范 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | **仅 `docx`**，≤50MB |
| **维普斟知·参考文献质量检测APA版** | `special_ref_quality_apa` | `/special/ref-apa` | 按国际 APA 引用格式核查社科/心理学等论文参考文献著录与质量风险 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | 仅 `doc/docx`，≤50MB |
| **维普斟知·参考文献质量检测MLA版** | `special_ref_quality_mla` | `/special/ref-mla` | 按国际 MLA 引用格式核查人文/文学/外语类论文参考文献规范与质量 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | 仅 `doc/docx`，≤50MB |
| **维普斟知·斟校对** | `special_proofread` | `/special/proofread` | 智能排查论文与稿件中的错别字、标点误用、病句语法及学术表达不规范问题 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | **仅 `docx`**，≤50MB |
| **维普斟知·数据与图像可信度检测标准版** | `special_data_image_standard` | `/special/data-std` | 面向含实验数据表与科研图表的论文，进行基础数据逻辑与图像规范性筛查 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | 仅 `doc/docx/pdf`，≤50MB |
| **维普斟知·数据与图像可信度检测专业版** | `special_data_image_pro` | `/special/data-pro` | 面向高水平期刊投稿与科研结题材料，深度排查数据异常及图像重复、拼接、篡改风险 | 按篇一口价（调 `weipu_list_products` / `weipu_recommend_product` 获取实时单价） | 仅 `doc/docx/pdf`，≤50MB |

---

## 选型指导

1. **参考文献引用体系怎么选**：
   - 国内高校中文毕业论文、中文期刊投稿 → 默认选 **`special_ref_quality`（GB版）**；
   - 心理学、教育学、管理学英文稿或明确要求 APA 格式 → 选 **`special_ref_quality_apa`（APA版）**；
   - 外国文学、语言学、人文艺术类明确要求 MLA 格式 → 选 **`special_ref_quality_mla`（MLA版）**。
2. **数据与图像可信度标准版 vs 专业版**：
   - 日常学位论文自查、常规图表一致性初筛 → 选 `special_data_image_standard`（标准版）；
   - 核心/SCI 期刊投稿前、生物医学/材料化学等含大量电镜图、条带图、统计数据的严谨科研成果 → 推荐 `special_data_image_pro`（专业版），但注意结果仅作科研风险自查参考，不具有司法或行政法定鉴定效力。
