---
name: skydive-computer-memory
description: 使用 MiniSkydive 插件的 Computer Memory 跨应用长期记忆：把当前屏幕做 OCR 快照、写入文字事件、按时间窗口/关键词/截图序号回溯历史画面与操作，或开启后台屏幕变化监听。当用户问"我刚才在浏览器/电脑上看到的那个…""昨天下午我干了什么""帮我回忆一下刚才的页面""后台记录一下屏幕变化"时使用。
---

# Computer Memory（跨应用屏幕记忆）

数据全部保存在本机插件数据目录（`skydive_status` 可查看 `Data dir`）：`memory/events.jsonl` + `memory/frames/YYYYMMDD/*.jpg`。
每次截图（包括 `computer_screenshot`、`computer_action` 的后置截图、`memory_capture`、后台监听）都自动带前台应用、窗口标题、时间戳、截图序号与 OCR 文本，并追加到时间线。动作（`computer_action`）、朗读、转写、笔记、反思也会入库。

## 工具

- **`memory_capture`**：立刻截屏 + Vision OCR + 记录应用/窗口（默认只返回 OCR 文本，不返回图片）。想把“现在屏幕上的内容”记住时用它；只是看图回答用 `computer_screenshot`。可传 `note`、`ocr:false`、`return_screenshot:true`。
- **`memory_record`**：写入文字事件（`kind`: `note` | `user_goal` | `observation` | `reflection` | `task`，可带 `tags`）。重要结论、用户目标、慢思考结果都记一笔。
- **`memory_recall`**：按时间/关键词回忆，返回事件行 + 均匀抽样的历史截图。参数：
  - `window`: `"last 5m"`、`"2h"`；`"15:00:00 15:10:00"` 或 `"15:00-15:10"`（只有时分秒时按最近含有记录的那天解析，支持跨午夜如 `23:50 00:10`）；`"2026-12-27 15:00 .. 2026-12-27 15:20"`；`"today"` / `"yesterday"`
  - `start` / `end`：`YYYY-MM-DD HH:MM[:SS]`、`HH:MM[:SS]`、`YYYY-MM-DD`
  - `last`: `"5m"`、`"120s"`、`"2h"`；`seq_start`+`seq_end`：按截图序号区间
  - 都不传 = 全部历史；`keyword` 在 OCR 文本/笔记/动作行里匹配（先要求全部词命中，再退化为任一词命中，并自动带上相邻截图）；`kinds` 过滤类型（screenshot/action/note/voice/asr/reflection/user_goal/observation/task）；`max_lines`（默认 80，保留最近）、`max_images`（默认 4，0–12）、`include_images`（默认 true）
- **`memory_digest`**：最近 N 分钟（默认 60）紧凑摘要：事件计数、常用应用、近期 OCR/动作/笔记行。会话开始时或用户问“我刚才在干嘛”时先看它。
- **`memory_watch`**：后台屏幕变化监听（7×24 记忆）。`start` 每 `interval_s` 秒（默认 5）截一次屏并与上一帧做差分，只有变化比例 ≥ `threshold`（默认 0.03）才 OCR 并写入记忆；`status` 查看 pid/记录数/上次捕获；`stop` 停止；`once` 立即抓一帧。监听进程是分离的后台进程，直到 `stop` 或机器重启。

## 工作流程

1. 用户提到“刚才/之前/上次看到的”而当前对话没有该信息时：先 `memory_recall`（例如 `last: "30m"` + `keyword`）；没命中就换 1–2 个最具特征性的关键词或扩大窗口；也可以先 `memory_digest {minutes: 60}` 看概览再定关键词。
2. 回看 `memory_recall` 返回的 `Window:` 头确认时间范围合理；结合返回的历史截图直接阅读作答，引用时给出时间点（`HH:MM:SS`）与来源应用/窗口。
3. 需要把当前屏幕内容长期记住：`memory_capture {note}`；需要跨会话保留的事实用 `memory_record` 记为 `observation`/`note`。
4. 用户要求“记录我接下来在电脑上的操作 / 帮我盯着屏幕变化”时：`memory_watch {action:"start", interval_s: 5, ocr: true}`，并告诉用户可用 `stop` 结束；任务结束或用户不想继续时务必 `memory_watch {action:"stop"}`。
5. 回答前如不确定当前能力/权限，先 `skydive_status`（显示数据目录、权限、记忆统计与监听状态）。

## 隐私与限制

- 所有记忆只保存在本机数据目录，不会上传。截图保留策略默认最多 4000 张 / 1 GiB（超出后按最旧 85% 水位清理，至少保留最新 64 张）；事件文件 `events.jsonl` 长期保留。需要清空时让用户先 `memory_watch stop`，再删除 `Data dir` 下的 `memory/` 目录。
- OCR 使用 macOS Vision（中英混合），单条入库上限 8000 字符；一次 OCR 约 0.6–2 秒。
- 时间窗口按本机时区解析；`last` 相对最后一条记录的时间，而不是当前时刻。
- 监听器只在画面变化时记录（静屏会被跳过），所以“一直盯着看”成本很低；但它是后台进程，用户未要求时不要自行开启。
