# minimax-bili-scroll（B站查看）

在 MiniMax Code 里通过本地 stdio MCP 服务查看 B 站（哔哩哔哩）内容：搜索视频、读视频信息、读字幕、读一级评论与楼中楼；没有字幕时用本地 Whisper 把音频转写；可选通过 B 站 App 扫码登录来读 AI 字幕；可选按需启用故事板抽帧。中文名：B站查看（MiniMax Code 版）。

## 解决什么问题

B 站视频的内容往往藏在音频里，或者 AI 字幕轨需要登录才能读。这个插件给 Agent 提供一组只读工具来查内容：搜索、视频信息、字幕、评论、楼中楼、可选的本地 Whisper 转写、可选的故事板抽帧。大部分功能匿名即可用，登录后可以读 AI 字幕。

## 示例提示

```text
用 B站查看读一下 BV1qokazkEsM 的字幕和评论，总结这个视频。
```

预期结果：Agent 调用 `bili_video_subtitle` 和 `bili_video_comments`，然后给出视频内容摘要和评论要点。

## 工具（默认 11 个，启用抽帧后 12 个）

- `bili_status` — 看当前是已登录还是匿名访问，以及凭证文件路径。
- `bili_login` / `bili_login_status` — 生成 B 站登录二维码 PNG 并轮询扫码状态。
- `bili_search_videos` — 关键词搜索（排序、页码、每页条数、最近 N 天）。
- `bili_video_info` — 标题、UP 主、简介、数据、时长、分 P。
- `bili_video_subtitle` — 字幕原文；没有字幕且未登录时，会自动带上新的登录二维码。
- `bili_video_comments` — 一级评论（含 rpid 与回复数；按热度或时间，分页）。
- `bili_comment_replies` — 某条评论下的楼中楼，按 parent 关系输出缩进树。
- `bili_video_transcript` / `bili_video_transcript_start` / `bili_video_transcript_result` — 本地 Whisper 转写音频（走 DASH 流，不用 yt-dlp），按 BV 号缓存。
- `bili_video_frames`（默认未启用）— 从 B 站故事板裁 1–6 帧画面。

## 给 AI 的搜索提示（Skill）

插件自带一个 Skill：`skills/bili-scroll/SKILL.md`（name：`bili-scroll`）。它告诉 AI：当用户要搜索/查找某话题的视频或内容时，**除了默认搜索，也可以用本插件的 `bili_search_videos` 按关键词搜索哔哩哔哩（B 站）**——是默认搜索之外的补充，不替代默认搜索；选中视频后再按需读信息、字幕、评论或转写。`bili_search_videos` 的工具描述和 MCP `initialize` 的 `instructions` 也带同样的提示。

## 运行要求

- Node.js 18 或更高（MCP 服务是纯 Node.js，没有 npm 依赖）。
- Windows 10/11 + PowerShell 5.1 或更高（辅助脚本 `scripts/setup-env.ps1`、`scripts/enable-frames.ps1`、`scripts/login-qr.ps1`）。MCP 服务本身跨平台。
- Python 3.10–3.12 可选，仅用于本地 Whisper 转写、二维码 PNG 渲染与裁帧。`scripts/setup-env.ps1` 会先找现成的 Python；找不到就从 python.org 下载官方 Python 3.12.10 Windows 安装包并按用户静默安装，在数据目录建独立 venv，从 PyPI 安装 `faster-whisper`、`qrcode`、`av==16.1.0`，并从 huggingface.co 下载 `Systran/faster-whisper-small` 模型（失败时换 hf-mirror.com）。
- 启用抽帧时才会安装 Pillow（`scripts/enable-frames.ps1`）。
- B 站账号可选：匿名可用搜索、视频信息、评论与音频转写；AI 字幕需要扫码登录。不需要任何付费服务。

## 支持的平台

Windows 10/11 为主（PowerShell 辅助脚本面向 Windows）。MCP 服务与附带的 Python 脚本是通用 Node.js / Python，在 macOS 或 Linux 上手动配好 Python 环境也可以运行（`venv/bin/python`）。

## 网络与数据

插件会代你访问以下站点：

- `api.bilibili.com` — 视频信息、评论、字幕列表、playurl、故事板、用户信息。
- `passport.bilibili.com` — 扫码登录的生成与轮询。
- `aisubtitle.hdslb.com` 以及 playurl 返回的 bilivideo CDN — 字幕 JSON 与音频流。
- `i0.hdslb.com`、`bimp.hdslb.com` — 故事板图片（仅启用抽帧时）。
- `huggingface.co` / `hf-mirror.com` — Whisper 模型下载（仅安装时）。
- `python.org`、`pypi.org` — Python 安装包与 pip 包（仅安装时）。

本地数据都在 `~/.minimax/bili-scroll/` 下：`bili_credential.json`（扫码登录后保存的 Cookie，删掉它即退出登录）、`config.json`（`{"frames": false}`）、`tmp/`（转写缓存与任务记录）、`frames/`（裁出的帧，60 分钟 TTL）、`login/`（二维码 PNG）、`venv/` 与 `models/`。不发送任何遥测。

## 从本地目录安装（MiniMax Code Desktop）

把包放到 `~/.minimax/plugins/minimax-bili-scroll/`，MiniMax Code 会自动识别。

兼容性说明：这个仓库包里同时带根 `plugin.json`（portable 格式）与 `.minimax-plugin/plugin.json`（MiniMax Code 清单）。MiniMax Code Desktop 会优先加载有效的根 `plugin.json`，因此 `.minimax-plugin/plugin.json` 里只有桌面端才有的声明（icon、darkIcon、displayName、category、exampleQueries）仅在你从本地插件目录安装时生效；直接从 GitHub 安装时得到的是 MCP 服务与它的工具。

## 手动步骤

1. 可选的转写环境：`powershell -ExecutionPolicy Bypass -File scripts/setup-env.ps1`（创建 `~/.minimax/bili-scroll/venv` 并下载 Whisper small 模型）。
2. 可选登录：调用 `bili_login` 工具并把返回的 `png_path` 作为图片附件给用户扫，或者运行 `pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/login-qr.ps1`（弹出窗口；扫码后自动关闭并写入凭证文件）。
3. 可选抽帧：`powershell -ExecutionPolicy Bypass -File scripts/enable-frames.ps1`（安装 Pillow 并把 `"frames": true` 写入 `config.json`）。

## 许可证

Apache-2.0（见 `LICENSE`）。参考 dsh-bili-scroll（MIT，Copyright (c) 2026 c1overzz）的功能与交互，独立重写为 MiniMax Code 插件。
