# ComfyUI 可视化组件配方

本文件定义 comfyui-mcp-visualizer 的三个领域组件。每个配方给出业务问题、选择规则、输入字段、Widget 形态、交互、追问与各状态呈现。

通用约束：所有组件只消费业务层已经产出的结构化结果，不得自行发起 MCP 调用、不得补造缺失行。主题敏感颜色一律用 `--mw-*` token，禁止硬编码色值与 fallback 写法。缺失值显示为「—」或省略该行，不得用 0 冒充。

---

## A. 出图结果对比看板

### 业务问题
这一轮批量出图里，哪些版本可用、哪些需要重跑？下一轮该调哪个参数？

### 选择规则
当业务层拿到 ≥2 条出图记录（含完成与失败）时使用。单条结果且只有一张图时用文本回答更清楚，不出组件。

### 输入字段
来自 `generations` 数据集：`prompt_id`、`prompt`、`checkpoint`、`status`、`duration_seconds`、`width`、`height`、`outputs[]`、`error_code`、`error_message`。

- 单位：`duration_seconds` 秒、`width`/`height` 像素、`outputs[].size_bytes` 字节。
- 空值：底模未知为 null（显示「模板默认」）、尺寸未知省略该列、耗时未知显示「—」。
- 来源：generate_image 返回的 prompt_id 与 outputs，fetch_outputs(inline_images=true) 的产物清单。图片本体由业务层以内联 MCP 图片返回，不在 Widget 内二次加载。

### Widget 形态
kind=`dashboard`，capabilities=`resize,sendPrompt`。

- 顶部 KPI 行（4 张）：本轮出图数、完成数、失败数、平均耗时。
- 主体：结果表格，每行一张出图 —— prompt 摘要、底模、尺寸、耗时、状态徽标、产物数。失败行显示归一化错误码对应的中文说明。
- 底部操作条：3 个建议动作按钮。

### 语义层级
状态用语义 token：完成 `--mw-success`、失败 `--mw-danger`、运行中 `--mw-warning`、超时 `--mw-text-muted`。表格斑马纹与边框用 `--mw-border`。

### 本地交互
- 按状态筛选（全部 / 完成 / 失败 / 运行中）与按耗时排序，均在前端完成，不回传模型。
- 点击表格行选中该行，高亮并在下方面板显示该行的完整 prompt 与产物清单。

### 追问（sendPrompt）
最多 2-4 个高价值目标：

1. 点击某行「分析这张图」→ `selectedData` 带该行完整记录（含 prompt_id）。
2. 点击「对比这两次出图」→ `selectedData` 带所选两行。
3. 底部「按这轮结果调参重跑」→ 带全部行摘要。

`text` 与 `userIntent` 必须为中文（conversationLanguage=zh）。

### 状态呈现
- 加载：KPI 显示「--」，表格保留行骨架。
- 空：本轮没有出图记录时，说明原因并保留 KPI 框架。
- 错误：表格区保留，说明失败任务数与首个错误码，不显示内部堆栈。
- 文本回退：按 prompt / 底模 / 状态列出结果，附失败原因。

---

## B. 队列与显存面板

### 业务问题
现在队列里有什么？显存还够不够跑下一张？该不该先卸载模型？

### 选择规则
当业务层同时取得 job 队列与 system_stats 时使用。任一缺失时降级为仅显示可得的一侧，并注明另一侧未获取。

### 输入字段
来自 `queue` 数据集：

- `jobs[]`：`prompt_id`、`status`、`progress`、`nodes_done`、`nodes_total`、`error_code`。
- `devices[]`：`name`、`type`、`vram_total`、`vram_free`（字节）。
- `system`：`ram_total`、`ram_free`（字节）、`comfyui_version`、`os`。

禁止字段：`system.argv`、`comfy_package_versions`、`python_version`、`pytorch_version`。`argv` 是 ComfyUI 完整启动命令行，可能含密钥，任何情况下不得进入 Widget 数据。

### Widget 形态
kind=`dashboard`，capabilities=`resize,sendPrompt`。

- KPI 行（4 张）：队列任务数、运行中数、显存占用率、内存占用率。
- 显存区：每张设备一条 bench bar，显示已用/总量与百分比；总量与空闲由业务层换算为字节后在脚本内格式化。
- 队列区：任务表 —— 状态、进度（CSS 进度条）、完成节点数、错误码。
- 底部操作条：「卸载模型释放显存」「查看失败任务原因」。

### 语义层级
占用率 ≥90% 用 `--mw-danger`，75-90% 用 `--mw-warning`，其余用 `--mw-accent`。进度条底槽用 `--mw-surface-muted`。

### 本地交互
- 点击队列行高亮该任务，并在侧板显示 prompt_id 与状态详情。
- 显存区在主题切换时无需脚本处理（CSS token 自动更新）。

### 追问（sendPrompt）
1. 点击某个运行中任务 → 询问该任务当前状态与是否需要等待。
2. 点击失败任务 → 询问失败原因（业务层需先用 job(action=error) 取归一化错误信息）。
3. 底部「显存不足如何处理」→ 带 devices 与 jobs 摘要。

### 状态呈现
- 加载：KPI 显示「--」，bench bar 显示空槽。
- 空：队列为空且显存正常，说明当前没有待处理任务。
- 错误：ComfyUI 未运行时（server_not_running），保留框架并提示先启动服务，不显示伪造数值。
- 权限/认证：远程目标需认证时说明需要登录，不展示任何凭据。
- 文本回退：列出队列任务与显存占用百分比。

---

## C. 本地模型资源库

### 业务问题
本地到底装了哪些模型？该用哪个底模？缺什么？

### 选择规则
当业务层取得 search_models 结果（folders / folder / query 任一模式）时使用。仅返回少量文件名时出组件；只有 1 个文件时用文本更直接。

### 输入字段
来自 `models` 数据集，模式不同取不同字段：

- mode=folders：`folders[].name`、`folders[].count`。
- mode=folder：`files[].name`、`files[].pathIndex`、`files[].folder`。
- mode=query：`rows[].name`、`rows[].type`、`rows[].tags`、`rows[].base_model`、`rows[].size`。

空值：`size` 未登记为 null（显示「—」），不推算文件大小。`base_model` 为 null 表示未登记。

来源：search_models 直接返回，文件名逐次实时读盘，无登记元数据。

### Widget 形态
kind=`dashboard`，capabilities=`resize,sendPrompt`。

- KPI 行（3-4 张）：模型目录数、已登记体积合计（仅当 size 非空时显示，否则显示「—」）、主要类型数。
- 主体：按 type 分组的模型清单表 —— 名称、类型、大小（可空）、标签。
- 图表：类型分布用横向 bench bar（类别数 ≤5 用 CSS/SVG；≥6 用 Chart.js 柱状图，容器必须有显式高度）。
- 底部操作条：「用这个模型出图」「查还缺哪些模型」。

### 语义层级
类型分组标题用 `--mw-text-muted`，名称用 `--mw-text`。分布条用 `--mw-chart-1`。

### 本地交互
- 按类型筛选、按名称过滤（前端完成）。
- 点击某行模型高亮，显示所属目录与是否登记体积。

### 追问（sendPrompt）
1. 点击「用这个模型出图」→ `selectedData` 带该模型 name 与 type，交给业务层发起 generate_image。
2. 点击「查还缺哪些模型」→ 需要业务层持有 workflow 路径，带 workflow 标识。
3. 底部「按类型汇总」→ 带全部分组摘要。

### 状态呈现
- 加载：KPI 显示「--」，清单区保留表头。
- 空：目录存在但无文件时，说明该目录为空。
- 错误：读取失败时说明原因，不虚构模型条目。
- 文本回退：按类型分组列出模型名称与大小。

---

## 通用：何时不出组件

- 结果少于 2 条可比记录 → 直接文本回答。
- 只有叙述性描述、没有结构化字段 → 文本。
- 数据涉及凭据、令牌或启动命令行 → 文本，且明确说明已省略的内容。
- 用户明确要求只给文字 → 文本。
