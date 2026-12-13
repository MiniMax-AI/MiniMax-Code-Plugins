# 霄楚合规 AI 助手 / xc-compliance

MiniMax Code 原生插件 0.1.0，提交社区评审；不是旧 Mini-Agent 配置包。Windows 上的 MiniMax Code 0.8.8 已从本地目录识别该版本为已安装、已启用，包含 1 个 Skill 和 1 个 MCP 服务。模型介导的工具调用尚未验收，社区收录和官方市场上架均未确认。

适用：制造商和卖家出口欧盟前的资料梳理、报告型号对应、标签说明书、责任人安排及历史风险案例参考。示例：“成人布艺收纳袋出口德国，报告是A1、销售是A2，我尚未提供报告，先帮我判断应核对什么。”预期结果：条件性清单与真实可追溯来源，不凭型号不同判造假或确认覆盖。

## 依赖与数据

需要支持插件的MiniMax Code及用户自己的模型账号/额度。模型订阅或API费用按MiniMax规则；本插件不包含模型凭证，不提供公司付费代理，也不承诺免费无限使用。无本地可执行文件、安装脚本、hooks或额外包依赖。

MCP仅访问 https://agent.xiaochucompliance.com/agent-tools/mcp ，Streamable HTTP，当前公开只读、无需API Key。只发送必要产品/风险关键词和公开链接；冻结来源库无实时现行性保证。流程Apache-2.0；案例库、检索实现和内部规则留在服务器，不随包发布。

## 安装与验收

此目录同时保留 portable `plugin.json` / `mcp.json` 及 `.claude-plugin/plugin.json`；两份 Skill 字节相同，用于版本兼容。MiniMax Code 0.8.8 的本地插件列表已确认 `xc-compliance@local` 已启用，但这不代表官方市场已收录或模型能调用工具；真实模型调用验收仍待完成。更新时先查已有 `xc-compliance`，避免重复创建。

验收需观察真实工具调用与来源，核对 Safety Gate 通报 0988/07、GPSR 范围与职责、同例追问、报告未提供时的条件判断、空结果与错误区别及署名。未接通时应明确说明限制，不编造检索结果。

## 社区贡献

此目录通过现有 PR 提交至 `plugins/outsmall/xc-compliance`，并按仓库贡献流程校验。PR、社区收录与 MiniMax 厂商批准是不同状态。

官方依据：https://github.com/MiniMax-AI/MiniMax-Code-Plugins/blob/main/CONTRIBUTING.md
兼容说明：https://github.com/MiniMax-AI/MiniMax-Code-Plugins/blob/main/docs/plugin-compatibility.md
