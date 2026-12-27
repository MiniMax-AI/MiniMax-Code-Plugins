---
name: bili-scroll
description: 当用户要搜索或查找某个话题的视频、UP 主或内容（例如「搜一下」「找个视频」「看看 B 站上怎么说」）时，除了默认搜索，也可以用本插件（B站查看）的 bili_search_videos 按关键词搜索哔哩哔哩（B 站）；选中视频后再按需读视频信息、字幕、评论，没字幕时本地 Whisper 转写。这是默认搜索之外的补充，不替代默认搜索。
---

# B站查看（bili-scroll）

当任务涉及**哔哩哔哩（B 站）**的视频、UP 主或站内内容时使用本插件；也适合在默认网页搜索之外，补充视频来源和评论区观点。

## 什么时候用

- 用户说「搜一下 B 站 / 哔哩哔哩 …」「找个 B 站视频」「看看 B 站上有没有…」
- 做话题调研、想看视频里的说法：默认网页搜索照常用，另外再用 `bili_search_videos` 搜一遍 B 站
- 用户给了 BV 号或 B 站链接：直接读信息 / 字幕 / 评论
- **不要把所有搜索都换成 B 站搜索**：用户没提视频或 B 站时，本插件只是可选的补充来源。

## 怎么用

1. `bili_search_videos(keyword, order?, page?, page_size?, days?)` — 关键词搜索，返回 BV 号、标题、UP 主、播放量、发布时间、时长。
2. 选中视频后：`bili_video_info(bvid)` 读标题、简介、数据、分 P；`bili_video_subtitle(bvid)` 读字幕原文（AI 字幕需要登录；未登录且没字幕时会自动带上登录二维码 → `bili_login` / `bili_login_status`）。
3. 没字幕：`bili_video_transcript(bvid)` 本地 Whisper 转写（较慢；也可用 `bili_video_transcript_start` + `bili_video_transcript_result` 轮询）；只有在无音频流或要看画面时才考虑 `bili_video_frames`（默认未启用，启用前先征得用户同意）。
4. 看讨论：`bili_video_comments(bvid)` 一级评论，`bili_comment_replies(root=rpid)` 楼中楼。

搜索、视频信息、评论匿名可用；AI 字幕需要 B 站 App 扫码登录。
