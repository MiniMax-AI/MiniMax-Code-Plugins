# mcode-repowiki 是怎么工作的

[English](DESIGN.md) · [README](README.zh-CN.md)

这份文档说明插件算了什么、存了什么、怎么跟着代码更新，以及测出了什么。插件全部在本地用 Node.js 运行，不依赖任何第三方包。

## 1. 整体流程

```mermaid
flowchart LR
  A["1 建索引（不调模型）<br/>扫描 · 解析符号 · 依赖图"] --> B["2 做规划（不调模型）<br/>分模块 · 每个模块的证据材料"]
  B --> C["3 写文档（MiniMax Code）<br/>wiki_write_page 核对引用、记录锚点、写作检查"]
  C --> D["4 阅读与保鲜（不调模型）<br/>本地网页 · 提交后同步行号 · 过期检测"]
  D -- "引用的代码变了" --> C
```

只有第 3 步用到模型，用的就是你在 MiniMax Code 里正在用的那个模型。第 1、2、4 步都是确定性计算，不花 Token。

### 第 1 步：建索引
- `scanner.mjs` 列出源码文件（认 git，跳过构建产物和 `node_modules`），并从 git 远程地址或 `package.json` 读出项目名。
- `parser.mjs` 提取符号（函数、类、类方法、类型、接口）及精确的起止行号，支持 TypeScript/JavaScript、Python、Go、Rust、Java 等用大括号的语言。它是一个能识别注释和字符串的扫描器，不是完整的编译器。
- `resolver.mjs` 把 import 语句解析成真实文件路径，包括 monorepo 里的包名。
- `graph.mjs` 建立导入关系图，用 PageRank 给文件排序（被引用越多排越前），用 Tarjan 算法找循环依赖。
- `cache.mjs` 把解析结果按文件内容存进 SQLite（`node:sqlite`，不可用时跳过）。81 万行的仓库改动不多时，重建索引远不到一秒。

### 第 2 步：做规划
- `planner.mjs` 按包或顶层目录给文件分组，再按“其他代码有多依赖它”给分组排序。CLI、应用这类产品包没人引用，排名会很低，所以规定：代码量占全仓 10% 以上的包一定单独成章。最多 10 个模块各写一章，其余合成一章“其他包”。
- 对每个模块，`wiki_plan` 传 `module_id` 会返回这个模块的证据材料：关键文件、带行号的符号、谁依赖它、它依赖谁。

### 第 3 步：写文档
技能说明（`skills/SKILL.md`）告诉 AI 怎么写，`wiki_write_page` 在保存时检查写得怎么样。
- **章节结构**：概览章节有六段（仓库是什么、心智模型、模块地图、想改什么去哪里改、术语表、阅读路线）。模块章节也有六段（它做什么、它在哪一层、核心概念、一次调用逐步走一遍、怎么修改它、关键文件）。
- **同时写给人和 AI 看**：每段先用一两句白话说清楚，再讲符号；每个 `##` 小节要能单独看懂，因为 `wiki_locate` 是按小节返回给 AI 的；引用写成 `[符号 · 文件:Lx-Ly](路径#Lx-Ly)`，只引用正在讲的那个函数，不要一次引用整个大类；正文里不写行数、文件数、版本号这种很快会过时的数字；代码里确认不了的地方要明说。
- **核对引用**：每条引用都对照源码检查，文件不存在或行号越界会返回警告让 AI 修正。
- **记录锚点**：每条引用记下它指向的符号（与引用范围重叠最多的那个函数、方法或类型），以及被引用那几行的内容哈希，存进 `manifest.json`。第 4 步靠它们同步和检测过期。
- **写作检查**（`lint.mjs`）：缺了模块小节、逐步讲解里有步骤没给引用、引用超过 200 行、引用没落在任何声明上、正文里写死了数字、段落太长、概览没链接到章节或没引用代码、Mermaid 标签里的括号没加引号，都会作为警告返回。AI 修正后重新保存整章。这些检查只提示，不会拒绝保存。
- AI 还会写 `.repowiki/descriptions.json`：每个文件、每个模块一句话说明。缺的条目由 `describe.mjs` 依次从章节副标题、文件开头的注释、包清单里补。

### 第 4 步：阅读与保鲜
- `site-builder.mjs` 把 `.repowiki/` 编译成一个离线的 `index.html`：章节、直接读真实文件的源码抽屉、依赖图谱（`portal-graph.js`）和同步页。
- `live-server.mjs` 在 `127.0.0.1` 上提供这个页面，监听仓库和 Wiki 的改动，通过 SSE 推送给页面。
- `wiki_serve` 会安装一个 git 提交后钩子：每次提交后运行 `sync`。
- `sync.mjs` 在代码移动后修正引用：重新解析改动过的文件，按锚点记下的符号找到它的新位置，改写行号；引用整个符号的就跟着符号的新范围走，引用符号一部分的就保持长度、跟着平移。文件改名通过 `git log -M` 跟上。没有锚点的引用，退回到在引用附近的文字里找符号名。
- **过期检测**：对每条锚点，比较被引用那几行现在的哈希和写入时的哈希：
  - 一致：没变。
  - 不一致，但顺着符号在别处找到了一模一样的代码：只是移动了，同步一下行号就好，文字不用改。
  - 不一致，也找不到一样的代码：代码内容变了，这段文字可能过时，报告这一章和这条引用。
  - 文件不存在或行号超出文件末尾：报告“文件已删”或“行号失效”。
- **更新办法**：`wiki_plan`（不带参数）和 `repowiki status` 会列出过期的章节和引用，并给出更新步骤：先同步行号，再用 `wiki_locate` 逐条看现在的代码，只改说错了的段落，用 `wiki_write_page` 保存（同时重新记录锚点）。如果文字仍然正确，用 `wiki_plan` 的 `mark_reviewed` 或 `repowiki status --reviewed` 标记为已核对，也就是按当前代码重新记录锚点。阅读网页里的“标记已核对”按钮做的是同一件事。
- `wiki_locate` 用 Wiki 和索引回答代码问题：相关章节和引用、实时代码片段、单个文件的符号大纲，或者某个符号的完整代码加上所有导入它的文件。导入方由 `importers.mjs` 按 import 语句解析得到：相对路径、工作区包名（读 `package.json` 的 `exports`，把 `dist/*.js` 对应回 `src/*.ts`）、再导出和 `export *` 都会一路跟下去，按包分组给出导入所在行；只是含有同名单词的文件不列出，只报个数。传入文件夹时返回所属包、入口和各文件的符号；文件夹加符号时，先在文件夹里找到声明它的文件。

### 一个例子
`pi-coding-agent` 一章里有这样一句：

> 会话文件格式有版本号 `CURRENT_SESSION_VERSION`：[session-manager.ts:L41-L41](packages/coding-agent/src/core/session-manager.ts#L41-L41)

1. 保存时记下锚点：符号 `CURRENT_SESSION_VERSION`、第 41 行，以及 `export const CURRENT_SESSION_VERSION = 3;` 的哈希。
2. 有人在文件开头加了 5 行并提交：钩子运行 `sync`，找到符号现在在第 46 行，把链接改成 `#L46-L46`。哈希仍然一致，所以不报过期。
3. 又有人把 3 改成 4 并提交：行号不用动，但哈希变了，`repowiki status` 报告这一章的 `CURRENT_SESSION_VERSION · session-manager.ts:L46-L46` 代码已改。
4. 把更新指令发给 MiniMax Code，它读到新值，把正文里的“版本是 3”改成 4，用 `wiki_write_page` 保存，锚点按新代码重新记录，这一章又回到一致状态。

## 2. 存了什么

所有内容都在仓库里的 `.repowiki/` 目录，通过 `.git/info/exclude` 隐藏，所以 `git status` 保持干净，也不会改团队的 `.gitignore`。

| 文件 | 内容 |
|---|---|
| `README.md`、`01-architecture/`、`02-modules/`、`03-guides/` | 各章节，普通 Markdown |
| `descriptions.json` | 文件和模块的一句话说明 |
| `manifest.json` | 每章的引用锚点（符号、行号、内容哈希）、被引用文件的哈希、同步记录 |
| `impact.json` | 每个文件被多少文件引用、主要引用方 |
| `delta-index.json` | Wiki 写完之后改过的符号，供 `wiki_locate` 使用 |
| `index.html` | 离线阅读页面 |

仓库外写的东西：`.git/hooks/post-commit` 里一段带标记的代码（`repowiki hook remove` 可以删掉）；`~/.repowiki/registry.json`，记录仓库和 Wiki 目录的对应关系；解析缓存，放在 `$PLUGIN_DATA`，没有这个变量时放在系统临时目录的 `mcode-repomap-cache/`。

## 3. 实测结果

在 earendil-works/pi 上让 MiniMax Code 用插件和不用插件分别跑，共 66 次（不用插件每类任务 6 次），结果见 [README](README.zh-CN.md#实测minimax-code-用插件-vs-不用插件)。简单说：6 类任务的 Token 全部下降，平均降约 20%，耗时平均降约 21%；跨模块找代码、追调用链省得最多，Token 降约 35%、耗时降 29%～37%，同一任务的工具调用次数也稳定了很多。

文档跟着代码更新的实测（移动、修改、改名、删除，再让 MiniMax Code 按报告更新）也写在 [README](README.zh-CN.md#代码改了文档怎么办) 里。

### 写作检查的实测
让 MiniMax Code 按现在的技能说明和写作检查写 pi 的“项目概览”和“pi-coding-agent”两章（约 8 分钟，输入 15.7 万、输出 3.1 万 Token）。AI 第一次保存模块章节后，写作检查报了 2 个问题（一个步骤没给引用；两条引用指向文件开头的注释，没落在任何声明上），它修正后第二次全部通过。

| | 项目概览 | pi-coding-agent |
|---|---|---|
| 代码引用 | 10 | 29 |
| 超过 200 行的引用 | 0 | 0 |
| 正文里写死的行数、文件数 | 0 | 0 |
| “逐步走一遍”里没有引用的步骤 | — | 0/8 |
| 写作检查警告 | 0 | 0 |

概览里有“想改什么，去哪里改”（10 个常见任务，每个都给了入口文件和引用）和术语表（11 个术语）。模块章节的每一步都写明了运行的函数并给了引用，“怎么修改它”一节是按步骤写的操作说明。

### Windows
在 Windows 11（npm 安装的 MiniMax Code 0.7.7、Node 24、Git for Windows，`core.autocrlf=true`）上，用同一个 pi 提交：
- 插件测试全部通过（20/20）；整仓 `npm run check` 只有别的插件里需要 `bash` 或 Pillow 的测试失败。
- 按 README 从源码安装，再让 MiniMax Code 生成文档：约 9 分钟写出 16 章、424 条引用，`git status` 干净，提交后钩子装好并由 Git for Windows 正常执行。
- 在被引用代码上方插入 5 行并提交：钩子把这个文件里的两条引用都移到了新行号（L43→L48，L183→L188），没有误报。给 `SessionHeader` 加一个字段并提交：只报了这一条引用。把 `repowiki status` 给出的更新指令交给 MiniMax Code：它用 `wiki_write_page` 保存了两次（第一次写作检查报了 7 条引用没指向声明），约 6 分钟后回到 17/17 篇一致。
- 阅读服务只监听 `127.0.0.1`，源码接口拒绝了 `..\`、`../`、盘符、`.git` 和 UNC 路径。

## 4. 已知局限
- 要不要调用 `wiki_locate` 由 AI 自己决定。MiniMax Code 0.7.7 不加载本地插件的钩子，也不使用 MCP 服务器的 instructions，所以插件没法强制 AI 先查 Wiki。
- 文字不会自动改。插件能指出哪条引用对应的代码变了，但要由 AI 或人去更新文字。
- 过期检测比较的是被引用那几行的原文，所以只改了注释或格式也会被标成“代码已改”；反过来，如果某段文字讲的行为在没被引用的代码里变了，就检测不到。
- 没落在任何声明上的引用（比如 import 语句、顶层语句）记不了符号，代码移动后只能靠引用附近文字里的符号名去找。
- 符号提取用的是快速扫描器，不是类型检查器：能找到声明和起止行号，找不到重载、推断出来的类型和动态 import。
- 导入追踪只认 `import`/`export … from` 语句，`require()` 和动态 `import()` 不在其中；非 JavaScript/TypeScript 语言退回到按整词搜索，这时同名但无关的符号也会被列出来。
- 章节质量取决于写它的 AI。写作检查能发现结构和引用上的问题，判断不了讲得对不对。
- 引用校验和写作检查是在 `wiki_write_page` 里做的。如果 AI 跳过 Skill、直接把章节当普通文件写（四次生成里出现过一次），构建时仍会补上锚点，但写作上的问题要等章节经 `wiki_write_page` 保存时才会报出来。

## 5. 给开发者：命令行、精简工具模式与测试

日常使用直接对 MiniMax Code 说中文就行，下面这些主要用于调试和自动化。

**命令行**：先在插件目录运行一次 `node scripts/install-local.mjs`，会装好 `repowiki` 命令（`~/.local/bin/repowiki`，Windows 上是 `repowiki.cmd`）；也可以不装，用 `node server/cli.mjs` 代替。

| 命令 | 作用 |
|---|---|
| `repowiki /path/to/repo --open` | 启动本地阅读服务并打开网页；还没有文档时，先生成一份不调模型的基础版（只有目录结构和符号列表） |
| `repowiki locate /path/to/repo "会话存储"` | 在终端里定位代码 |
| `repowiki status /path/to/repo` | 哪些章节引用的代码改了，以及一句更新指令 |
| `repowiki status /path/to/repo --reviewed <章节\|all>` | 确认章节仍然正确 |
| `repowiki sync /path/to/repo` | 手动修正行号（0 Token） |
| `repowiki hook install\|remove /path/to/repo` | 安装或移除提交后自动同步的钩子 |

**精简工具模式**：设置环境变量 `REPOWIKI_MCP_MODE=router` 后，只向 AI 暴露 `wiki_locate` 和 `wiki_plan`，查代码和检查新鲜度照常可用，但不能写章节，也不能启动阅读服务。

**运行测试**：

```bash
node --test ./test/*.test.mjs
node ./scripts/validate-plugin.mjs
```
