# context-memory

给 MiniMax Code 用的长期记忆：会话笔记只追加不改写，压缩检查点可留存，主题按层级整理并支持
全文检索。跨项目偏好仍交给 MCode 自带记忆；本插件补的是自带记忆没有的部分——可以事后检索的
会话事实。

## 提供什么

- **MCP 服务器 `context-memory`**，共九个工具：`memory_note`、`memory_notes`、`memory_search`、
  `memory_read`、`memory_topics`、`memory_topic_write`、`memory_promote`、`memory_checkpoint`、
  `memory_doctor`。
- **Skill `memory-dream`**：说「整理记忆」时把未提炼的笔记归并进主题。
- **两个命令 Hook**（mcode 0.4.0+）：
  - `SessionStart` 最多向会话注入 4000 个字符：本会话自己未提炼笔记的摘要（最多 8 条，超过时
    标题里写明总数）、本会话最近一条压缩检查点（仅在压缩后或恢复会话时；首行的 trigger / 时间 /
    cwd 与最新的消息合计不超过 1800 字符，章节标题另计）、主题索引和一段用法说明。笔记与检查点只取本会话；
    主题索引（名称、层级、字数，最多 20 个主题）覆盖整个库，会注入每个会话。不带 `session_id` 的
    笔记不会被注入，但仍可用 `memory_search`、`memory_notes`、`memory_read` 找到。
  - `PreCompact` 在上下文压缩前不经询问往插件自己的 `mem.db` 写一条检查点：transcript 末尾的消息，
    最多 14 条，每条截断到 500 字符，正文总长不超过 6000 字符（放不下时先丢最旧的）。它不调用
    模型，不写宿主会话库；同一会话同一 trigger 在 120 秒内已有检查点时跳过不写，没有 `session_id` 的
    检查点按 trigger 单独去重。给了 transcript 路径却读不到时在 stderr 留一行诊断，不写检查点。
    宿主给的异常 trigger 会先规整而不是丢掉这次检查点：控制字符换成空格、截到 200 字符、空白按
    `auto`。把环境变量 `CONTEXT_MEMORY_AUTO_CHECKPOINT` 设成 `0` 可以关掉自动写入。

## 试一试

提示词：

> 记一条笔记：接口 MB1527 的返回字段不要改

预期结果：Agent 调用 `memory_note` 并报告新笔记的 id。接着问：

> 查一下之前记的接口约束

预期结果：`memory_search` 命中这条笔记，`memory_read` 返回全文。说「整理记忆」会运行
`memory-dream` Skill，把未提炼笔记并入主题，并报告超限主题。

## 运行要求

- `PATH` 上有 Node.js 22.13 及以上。服务器使用内置的 `node:sqlite`，22.13 是第一个不需要
  `--experimental-sqlite` 标志的版本。Node.js 22 上首次加载会在 stderr 打印一行
  `ExperimentalWarning`，无害。
- MCP 服务器与 Skill 需要支持 Agent Plugins 1.0 的 MiniMax Code。
- 两个 Hook 需要 mcode 0.4.0 及以上，它们内联声明在 `.claude-plugin/plugin.json` 里，脚本放在
  `io.minimax.mcode/hooks/scripts/`，即 `proposals/hooks-v0.4-spec.md` 规定的位置；每个 Hook 的
  `timeout` 是 `8`（秒）：单位与写法跟规范里的示例一致（规范示例的值是 `5`）。Hook 不属于可移植的 Agent Plugins 1.0 能力面，
  所以在 mcode 0.3.x 上只加载 MCP 服务器与 Skill。
- 不需要账号、付费服务或 API Key。

## 数据与网络

- 所有内容存在一个本地 SQLite 文件 `mem.db`（打开时还有 `-wal`、`-shm`）里，位于插件数据目录；
  插件写的另一个文件是下面说的指针 `dir.txt`。目录以 `0700` 创建，文件以 `0600` 创建。不写
  MiniMax Code 自己的会话库，也不改它的自带记忆。
- `<数据根目录>` 是 `MINIMAX_DATA_DIR`；没设时是 `MAVIS_DATA_DIR`；都没设时是 `~/.minimax`。
- 数据目录按这个顺序解析：宿主提供 `PLUGIN_DATA`（或 `MINIMAX_PLUGIN_DATA`）时用它的值；
  否则用 `<数据根目录>/plugin-data/context-memory/dir.txt` 里记的路径（拿到 `PLUGIN_DATA` 的
  进程会把它写进去，给拿不到这个变量的进程用）；指针不可用时，若回退目录里还没有库而宿主约定
  目录 `<数据根目录>/v2/plugin-data/hooks/context-memory` 已存在，就用约定目录；否则用回退目录
  `<数据根目录>/plugin-data/context-memory`。指针只在目标目录确认可用之后才写，值没变时不重写，
  写不进去时在 stderr 留一行诊断；写的时候先写临时文件再原子改名，写失败会删掉这个临时文件。`PLUGIN_DATA` 在数据根目录之外、或真实路径在根目录之外（经
  符号链接）时照用，但不会写进指针。指针按真实路径比较，数据根目录是符号链接时也能认；Windows 上
  跨盘符或 UNC 路径算作根目录之外，照用但不写进指针。若指针指向数据根目录内一个已经不存在的目录，
  工具会报错，而不是静默改用另一个库；回退目录与约定目录里都有库时用回退目录，并在 stderr 提示一次。
- 指针建立或改写时，如果回退目录或约定目录里已经有库，会在 stderr 提示一行：先前写在那里的内容
  不会出现在新的位置。
- 五个只读工具（`memory_notes`、`memory_search`、`memory_read`、`memory_topics`、`memory_doctor`）
  只解析数据目录，不建目录、不建库、不写指针；数据目录里还没有库时按空库回答。打开已有的库时，
  SQLite 仍可能自己补出 `-wal`、`-shm`。
- 检索在 SQLite 支持 FTS5 trigram 时走全文索引，否则退化为包含匹配并在 stderr 留一行诊断；
  `memory_doctor` 的 `search_mode` 字段显示当前方式（`fts5-trigram`、`like`，还没有库时为 `none`）。
- 参数不合法（类型不对、正文为空、limit 不在 1-50、未知工具或未知参数、可选参数传空字符串、
  正文或检索词含 NUL、主题名、笔记的 topic 标签、parent 或 trigger 含控制字符、读 topic 没给 name
  或 id、`expect_updated_at` 为空）回 JSON-RPC 错误 `-32602`；当前 kind 用不到的参数同样会校验。
  运行时失败（笔记不存在、CAS 冲突、库被锁、已有主题的 level 或 parent 与传入不一致）回带
  `isError: true` 的工具结果。
- 不联网、不遥测、不依赖第三方服务、不含任何凭据。

## 目录结构

```text
context-memory/
├── README.md
├── README.zh-CN.md
├── LICENSE
├── plugin.json                  # 可移植 Agent Plugins 1.0 清单（校验器与 mcode 0.3.x）
├── mcp.json                     # 可移植 MCP 声明
├── .claude-plugin/plugin.json   # mcode 0.4.0+ 清单：skills、mcpServers、内联 hooks
├── server/                      # MCP 服务器与存储层（node:sqlite，零依赖）
├── io.minimax.mcode/hooks/scripts/   # SessionStart 与 PreCompact Hook 脚本
├── skills/memory-dream/SKILL.md
└── tests/                       # node:test 用例
```

## 开发与验证

```bash
node --test "tests/*.test.mjs"
```

65 个用例覆盖存储层、MCP 协议边界、两个 Hook 脚本和并发写入；全部使用临时数据目录，不会碰真实
数据。在本仓库的克隆里，`npm run check` 会跑校验器和同一批用例。

已在 macOS 15（arm64）、Node.js 22.24 与 26.7 上本地验证：两个版本上 65 个用例全部通过。Hook 脚本
还在 macOS 的 MiniMax Code Desktop 里被真实事件跑过（走的是桌面本地清单 `hooks/hooks.json`，它只存在
于本地完整版、不在本包里，是同一批脚本、另一个路径）：真实的压缩事件从真实 transcript 文件里提取
并写入了检查点，`SessionStart` 的注入内容也被宿主消费。未验证：Linux 与 Windows；本包的
`.claude-plugin/plugin.json` 布局（含内联 Hook）在真实 mcode 0.4.0+ 宿主里的运行。清单与 Hook 脚本位置遵循
`proposals/hooks-v0.4-spec.md` 与 `examples/hello-mcode-hooks-v04/`；Skill 用的是按 Skill 分目录的
布局，目录名与 frontmatter 的 `name` 一致。

## 许可证

Apache-2.0，见 [LICENSE](LICENSE)。
