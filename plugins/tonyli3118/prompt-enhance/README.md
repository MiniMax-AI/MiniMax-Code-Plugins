# prompt-enhance — 提示词增强（MCode 桌面扩展包）

把输入框里的粗糙草稿重写为**结构化提示词**：明确角色与目标、可执行步骤、输出格式、验收标准与边界条件。
不改变原意、不编造需求、不加废话；**任何失败路径都不动你的草稿**。

本包是 [dsh-prompt-enhance](https://github.com/rongxingda/dsh-prompt-enhance)（DSH Web GUI 插件）的
**MiniMax Code 桌面扩展**移植版，只做桌面扩展形态。

---

## 三个入口

| 入口 | 位置 | 行为 |
|---|---|---|
| **增强草稿** 按钮 | 输入框上方的 band 行 | 读取当前草稿 → 本地守卫 → 调模型改写 → 结果进面板，**不动草稿** |
| **面板** 按钮 | 输入框上方的 band 行（图标按钮） | 打开侧栏面板：状态 / 原始提示词 / 增强结果，可回填、可撤销 |
| `/enhance <文本>` | 命令行 | 改写这段文本并**写回输入框**（命令文本会被宿主拿出输入框，所以能真正生效） |

面板内展示的增强结果全文可以选中复制，无需剪贴板 API。

---

## 示例

示例 prompt（粘贴到输入框后点「增强草稿」）：

> 帮我做一个批量重命名本地文件的小工具，能先预览结果再确认执行

预期结果：侧栏面板的「增强结果」显示结构化提示词（角色与目标、可执行步骤、输出格式、验收标准、边界条件），原草稿不变；点「复制提示词」后提示已复制，在输入框 Ctrl+A、Ctrl+V 粘贴覆盖即可发送。

## 依赖、平台与数据

- **依赖**：无第三方 npm 依赖；扩展本体走宿主模型 `ctx.model.complete`；内置剪贴板 MCP 服务（`mcp/clipboard-server.mjs`）需要本机 `node`。
- **平台**：MiniMax Code 桌面扩展；剪贴板依赖系统命令——Windows `powershell.exe`（`Set-Clipboard`，失败时回退 `clip.exe`）、macOS `pbcopy`、Linux `wl-copy` / `xclip` / `xsel`（缺少时复制失败并提示）。
- **网络与数据**：扩展自身不发起网络请求、无遥测；增强时把输入框草稿文本发给用户当前会话配置的模型服务；剪贴板服务只在本地把文本写入系统剪贴板，不读文件、不联网。

---

## 功能对照（对 dsh-prompt-enhance 0.3.5）

| 原功能（DSH Web） | 本扩展（MCode 桌面） | 状态 |
|---|---|---|
| 输入框工具行「增强」按钮 | 输入框上方 band 一行：主按钮「增强草稿」+ plain 图标按钮「面板」 | 保留（位置不同） |
| 预览面板（原文 / 增强对照 + 模型 + 耗时） | 侧栏 pane 三组分组：状态 / 原始提示词 / 增强结果 | 保留 |
| 一键回填输入框 | 面板「回填到输入框」（普通按钮，仅空输入框可写） | **降级**，见下 |
| 一键撤销 | 面板「撤销」 | **降级**，见下 |
| 复制增强结果 | 面板主按钮「复制提示词」→ 内置 MCP 剪贴板服务写系统剪贴板 | 保留（首次调用可能弹授权卡） |
| `/enhance` 命令 | `/enhance <文本>`，改写后写回输入框 | 保留（语义有别，见下） |
| 失败不动草稿 | 同 | 保留 |
| 零凭据（走宿主 LLM 服务） | 用会话模型 `ctx.session.model` | 保留 |
| 快捷键 `Ctrl+Alt+E` | 无 | **删除**（扩展无快捷键 API） |
| 上下文感知（消解「它 / 上一个」） | 无 | **删除**（扩展无历史读取 API） |
| 流式增量展示 | 一次性返回 | **删除**（`ctx.model.complete` 不支持流式） |
| 命令 chip / @引用随回填保留 | 无 | **删除** |
| 温度、推理强度可调 | 不可调 | **删除**（`ctx.model.complete` 无这两个参数） |
| 自定义系统提示词 | 内置策略提示词（改 `hooks/core.ts` 的 `DEFAULT_SYSTEM_PROMPT`） | **降级** |
| 设置面板（`/enhance-config`） | 无 | **删除** |
| 可调长度上限 | 固定 12000 码点 | **降级** |
| 模型路由（设置 → 会话模型 → 默认） | 仅会话模型；可改 `hooks/core.ts` 的 `MODEL_OVERRIDE` 常量 | **降级** |

---

## 降级说明：为什么和原版不一样

1. **回填与撤销只能写空输入框。**
   宿主的 `ctx.prompt.fill({text, mode:'replace'})` 只在输入框为空时写入；输入框已有内容时返回
   `{written:false, reason:'draft'}` 且**不改任何内容**。所以面板点「回填到输入框」前请先清空输入框；
   被拒绝时会明确提示「输入框已有内容：先点输入框按 Ctrl+A 全选、Delete 清空，再点「回填」。」「撤销」同理（它也是 `replace` 写回原文）。

2. **剪贴板走内置 MCP 小服务。** 扩展 API 没有剪贴板接口，所以包内自带 `mcp/clipboard-server.mjs`（Windows `powershell.exe` 的 `Set-Clipboard`，失败时回退 `clip.exe`；macOS `pbcopy`；Linux `wl-copy`、`xclip`、`xsel`）。面板主按钮是「复制提示词」：复制后在输入框 Ctrl+A 全选、Ctrl+V 粘贴覆盖；输入框为空时也可用「回填到输入框」一键写回；「撤销」同样要求输入框为空。首次调用若弹授权卡（Allow once），允许即可；想在以后不再弹，可在 MCode 设置→权限里给 `copy_text` 加一条允许规则。

3. **没有快捷键 API。** 用 band 按钮或 `/enhance`。

4. **没有会话历史读取 API。** 不做上下文消解，策略提示词里的“上下文与约束”只依据草稿本身推导。

5. **不是流式的。** `ctx.model.complete` 一次性返回；单次按钮 / 命令 / 观察钩子只有 10 秒预算，
   所以模型调用 `timeoutMs` 取 8000，`maxTokens` 显式取 4096（宿主默认 1024 会截断长改写）。

6. **`/enhance` 命令的语义。** 命令文本会被宿主从输入框拿走，此时输入框为空，改写结果可以直接
   `replace` 写回并真正生效。命令返回的 `{text}` 只有一句短句（宿主上限 500 字），
   **不含改写全文**——全文在输入框与面板里。

7. **`/enhance` 不会把原文留在输入框。** 原文保存在面板的「原始提示词」分组里，可随时对照。

---

## 守卫与硬约束

| 约束 | 行为 |
|---|---|
| 空 / 纯空白 / 只有零宽字符 | 拒绝，toast「输入框为空，请先输入要增强的提示词。」 |
| 码点计数 > 12000 | 拒绝并报 `{count, max}`，**不截断**（截断会改变原意） |
| 草稿以 `/` 开头 | 不增强，提示这是斜杠命令 |
| 正在运行中再点 | 直接忽略，不并发 |
| 增强期间草稿被改动 | 结果标 `stale`（面板显示「草稿已变更」），**不自动覆盖**，只提示 |
| 模型失败 | 提示中文原因（超时 / 空回复 / 被中断 / 模型不可用 / 服务错误），**绝不动草稿** |
| 读不到输入框 | toast「读取输入框失败：当前没有可用的输入框。」 |

模型调用参数（`hooks/core.ts`）：`model` 取 `ctx.session.model`（已是 `provider/model` 形式），
可被 `MODEL_OVERRIDE` 常量覆盖；`system` 用内置策略提示词；`maxTokens=4096`；`timeoutMs=8000`。

---

## 文件结构

```
prompt-enhance/
├── .minimax-plugin/
│   └── plugin.json          # schemaVersion 1, name prompt-enhance, hooks: hooks/hooks.json
├── hooks/
│   ├── hooks.json           # { "modules": ["./register.tsx"] }
│   ├── register.tsx         # 入口：band + pane + /enhance 命令
│   ├── state.ts             # defineState：status/original/enhanced/model/durationMs/reason/undo
│   ├── core.ts              # 纯函数：策略提示词、输入守卫、输出归一化、错误中文映射
│   └── register.test.tsx    # 测试 13 条：生成/失败/守卫/回填/撤销//enhance/复制提示词
├── clipboard.mcp.json       # 内置 MCP 服务声明（stdio，command: node）
├── mcp/
│   └── clipboard-server.mjs # 无依赖 stdio MCP：copy_text 写系统剪贴板
├── icon.png                 # 512×512 插件图标
├── LICENSE                  # Apache License 2.0（保留上游 dsh-prompt-enhance 版权归属）
└── README.md
```

包内**没有** `package.json`、`node_modules`、`.minimax-plugin/types`——这些由宿主管理。

---

## 归属与许可

本扩展移植自 **[dsh-prompt-enhance](https://github.com/rongxingda/dsh-prompt-enhance)**（DSH Web GUI 插件，
作者 rongxingda），其许可证为 **Apache License 2.0**。移植部分为：

- `hooks/core.ts` 中的**策略提示词**（`DEFAULT_SYSTEM_PROMPT`）、**输入守卫**
  （`checkInputText` / `countText` / 零宽字符与双向控制字符识别）、**输出归一化**
  （`normalizeOutput`，含代码围栏剥离与多余空行折叠）、以及失败原因的中文映射口径。

本扩展为该 Apache-2.0 项目的衍生作品，按 Apache-2.0 授权条款发布。
完整许可证全文见本包根目录的 `LICENSE`（Apache License 2.0；保留上游 dsh-prompt-enhance 的版权与归属声明）。


---

## 本机自测结果（2026-12-19，Windows MCode 桌面）

| 检查 | 结果 |
|---|---|
| `extension test` | **13 / 13 通过**（成功生成、失败不动草稿、空草稿、超长、斜杠命令、纯空白/零宽、打开面板、回填、输入框非空回填被拒、撤销、`/enhance`、复制提示词成功、复制提示词失败） |
| `tsc --noEmit`（宿主生成的 `.minimax-plugin/types`） | 通过，0 报错 |
| `extension preview` + `inspect` | 已激活；above-prompt 行成功渲染；无诊断、无控制台错误 |

审核时按 MCode 扩展校验器修正的几处（原交付在无桌面环境只做了语法级校验）：

- manifest 补 `"icon": "icon.png"`（必填）。
- `ctx` 不能作为参数传给辅助函数 → 改写逻辑内联进钩子的 `onPress` 回调。
- `state.set` 只允许出现在渲染钩子的内联 `onPress` 里 → 已移入；面板去掉「开始/重试」按钮，统一用 band 的「增强草稿」。
- pane 的 `id`、`command.run` 的 `command`、`ctx.command.register` 的 `name` 全部改为字面量。


补充（2026-12-19 用户实测反馈）：MCode 扩展没有清空/覆盖输入框的接口（宿主生成的类型里 `ExtensionPrompt` 只有 fill(replace|append) / suggest / read，`replace` 只在空输入框时写入）。面板按钮下方已常驻提示「点回填前先 Ctrl+A 全选、Delete 清空」，被拒 toast 也给出同样步骤。单行文本想免清空，可用 `/enhance <文本>` 命令（命令文本会被宿主拿出输入框，此时为空，结果直接写回）。
