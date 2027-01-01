# 万方文本 AIGC 检测与站点动态扩展产品说明

## 一、万方文本 AIGC 检测（`WF_TEXT_AIGC`）

- **精确产品编码**：`WF_TEXT_AIGC`
- **官方入口**：`https://www.wanfangsvip.com/pwf?productCode=WF_TEXT_AIGC`（实际以 `wanfang_list_products` 返回的 `entry_url` 为准）
- **核心功能**：识别中文及英文学术论文、课程作业、期刊稿件中**疑似由生成式人工智能（大语言模型）撰写的文本比例与具体风险段落**，输出全文 AIGC 疑似率、不同风险等级占比及分段标注报告。
- **计费方式与实时查价**：按当前站点配置的单位字数（`unit_word_count`，常见每 **1,000 字符** 计 1 件）向上取整计费；**本文档不写死单价，实时单价与上架状态必须调用 MCP 工具 `wanfang_list_products(category="aigc")` 或 `wanfang_recommend_product(product_code="WF_TEXT_AIGC", ...)` 动态获取**。
- **严格文件格式限制**：常规仅支持 **`doc`、`docx`、`txt`、`pdf`** 四种格式（**不支持 `.rtf`**，具体以接口实时返回的 `allowed_extensions` 为准，上传前请务必帮用户核对扩展名）；单篇字符上下限见实时返回的 `min_word_count`–`max_word_count`，单文件大小不超过 50MB（建议 20MB 以内）。

### 重要业务边界
1. **AIGC 检测 ≠ 文字重复率查重**：`WF_TEXT_AIGC` 仅评估文本的机器生成语言特征，不比对传统文献复制比。若学校同时规定了“查重率 ≤ X%”和“AIGC 率 ≤ Y%”，需分别选定一笔对应查重版（如 `WF_UNDERGRADUATE` / `WF_GRADUATE`）和一笔 `WF_TEXT_AIGC` 分开建单检测。
2. **理性解读 AI 率**：AIGC 检测结果是基于语言特征的概率性风险提示，不能单独作为学术违纪的唯一证据；对高疑似段落建议回归个人真实实验数据、案例调研与个性化论证表达进行人工修改，并妥善留存创作过程底稿。

---

## 二、站点动态上下架与其他扩展产品规则

- 各销售站点可根据上游通道与运营策略动态调整在售产品目录。
- **唯一权威准绳**：任何产品是否在当前站点开放销售，**一律以调用 `wanfang_list_products` 实时返回的 `products` 列表为准**；严禁向用户推荐、报价或尝试创建 `wanfang_list_products` 未返回的未上架产品编码。
