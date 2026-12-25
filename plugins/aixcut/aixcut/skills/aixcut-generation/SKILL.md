---
name: aixcut-generation
description: "Generate and track images, video, music, narration, and sound in Aixcut. Use only for asset generation, dialogue translation, stem separation, and generation jobs. Chinese triggers: 生成图片、生成视频、生成音乐、旁白、对白翻译、人声分离、查看生成进度."
---

# Aixcut Generation

## Conversation guidance

State whether generation is being prepared, queued, running, or complete, and what happens next. Continue safe status checks when possible. Pause before an unaccepted cost or credits, or when a missing creative choice would materially change the result. Do not describe a submitted Job as a finished asset.

Generation creates a durable Job; it is not a synchronous operation.

## Short path

1. Confirm the target Project; read `aixcut_read(view="project")` if needed.
2. Read the kind's catalog first and keep only `selectable: true` models; for every other model say which `locked_reason` applies, so the user learns what is usable here.
3. Quote the candidate models with `aixcut_generate(action="quote")`. It does not create a Job and it now echoes the `model` and `provider` the quote is for.
4. For `kind="audio"`, quote the selectable Seed Audio 1.5 model from the catalog. Respect the user's previous model choices and exclusions. If several applicable models remain and the choice is open, offer **model + quoted price** and ask exactly once. State that the quote is an estimate. Audio settles on the original generated duration, summed across stems for separation.
5. Submit the accepted quote with the same model, prompt, mode, and references. Pass `accepted_quoted_credits` and include `quote_confirmation` when returned. For retries, follow the original Job and operation identity.
6. If the envelope returns `status: "async"`, retain its top-level `job_id` and use `aixcut_generate(action="get")` to read the durable Job; ClipOS runs accepted Jobs independently of polling or the browser connection. Never resubmit a queued or running Job.
7. Use top-level `next_action.after_seconds` for the next poll. Stop when top-level `terminal` is true.
8. Report `result.data.job.phase`: `waiting` (queued), `processing` (generating), or `finalizing` (publishing to the Project). Do not report only “in progress.”
9. After generation, place the result on a timeline when the user asked for it.

## Warnings

A terminal Job may still not be what the user asked for: `warnings` on the Job and on the envelope name what the model could not honour. `generation_duration_ignored` means the track is longer or shorter than the requested length, `generation_frame_resized` means the frame is not the requested pixels, and `generation_layer_decomposition_incomplete` means a layer request came back as a single image. Report every warning verbatim with the produced value, and never present the asset as matching the request without it; the request was accepted, the result is what changed.

For multiple video versions, the assembly Skill first lists and duplicates timelines with `aixcut_timeline(action="list")`. The generation operations create Project-level assets that can be reused by multiple `timeline_id`s. Place and verify the result on each requested timeline.

## Content language and prompt

Follow the user's requested content language and target audience for visible text, dialogue, lyrics, or other language-bearing parts of the asset. A prompt may be written in English for model reliability, but the prompt must still explicitly state the requested spoken/on-screen language when relevant. Do not silently translate the user's creative brief or switch the asset to English because this Skill is in English. Preserve the creative direction and wording unless asked to adapt it. Apply the shared language policy from `aixcut-basics`.

Resolve only the language choice relevant to the requested asset: visible text for images; dialogue and on-screen text for videos; lyrics for songs (instrumental music has no content language); and script language for voiceover. If the user says “song” but does not indicate lyrics or instrumental music, ask which they want before quoting or submitting. Do not ask about language for instrumental music.

## Generation types

- `kind` is `image`, `video`, `music`, or `audio` (Seed Audio); music and audio both reach ClipOS as audio Jobs.
- Use `kind="audio"` for Seed Audio 1.5. Use `kind="music"` for a separate music track.
- If the user does not specify a provider, use the server default. Override only on explicit request.
- Prompt, style, duration, and language-bearing content should follow the user's brief; do not rewrite the creative direction without reason.

## Seed Audio 1.5

- **New narration, commentary, dialogue, podcast, effects, or ambience:** use `input.mode="generate"`. Default standalone narration to clean, close-miked speech. Describe the sound mix when the brief calls for a complete sound scene. A script-only request ends with the script.
- **Video dialogue translation:** read the original transcript with `aixcut_read(view="source_lines", source="…")`, translate the lines, and generate a separate voice track in `generate` mode with clean audio references from the original speakers. Place the translated lines against the original speech intervals.
- **Explicit lip-sync request:** use `input.mode="dub"` with one video and a target language. It fits the original speech intervals and preserves the picture. If the user expects the mouth animation to change, clarify this limit before quoting. Video-conditioned generation and video dubbing require active membership.
- **Noise reduction, ambience removal, or voice isolation:** use `input.mode="separate"` and describe the stem to keep, such as “提取清晰人声，保留原台词和自然换气”. For a video source, use the audio extraction workflow in `aixcut-timeline-editing` first and wait for registered audio Media.
- **Traditional TTS:** load `aixcut-voice` for a Project voice draft, explicitly requested traditional TTS, or a fallback the user accepts. Keep permission, credit, and unknown-submission states on the original route.

Use Project Media IDs and file revisions from current reads. Sample original speakers with the audio extraction workflow if necessary. After the Job succeeds, read the published Media for each requested track. For captions, use the generated SRT already registered as a timed Media transcript. Check `transcript_status` and `source_lines` before starting any separate transcription. Listen for correct lines, performance, and unwanted noise. See [provider fields and the MCP quote example](references/providers.md).

### Write the audio prompt

Name the spoken language or accent, voice, and intent, then quote the exact lines. Keep performance instructions outside the quotes and describe audible changes such as emphasis, pauses, or breaths. In dialogue, bind each role to `@音频1`, `@音频2`, and so on in reference order. For sound scenes, describe the continuous sounds, what brings each new sound in, and how the scene ends. Use time windows only for important cues and align cuts to the actual audio.

Examples adapted from the [Ark template gallery](https://console.volcengine.com/ark/region:cn-beijing/experience/audio-generation?model=doubao-seed-audio-1-5-261128). Replace lines, roles, and timing with the current brief.

**Memory monologue · 青春回忆**

```text
普通话女声，偏低，略沙哑，沿用 @音频1。她先笑一下：“下雪那天，我们把店里的暖灯开到了天亮。”停半拍，放轻“再也”：“第二年，我再也没见过那条街。”收在短短一口气。只出近距离人声。
```

**Dialogue with ambience · 凌晨早餐摊**

```text
清早门口，远处清扫声持续。@音频1 饰演姐姐，语气利落：“又跑这么急？”@音频2 饰演弟弟，刚跑到门口，略喘：“怕你没等我。”她等他站稳才放轻语气：“先进去，汤还热着。”门合上，环境声始终在人声后面。
```

**Two-host timing · 播客聊天**

```text
两位普通话主持人近讲。@音频1 轻快：“我第一天上班，把工作证挂反了。”@音频2 低声笑着接：“还好认得出脸。”甲笑过才说：“其实那天我一进门就想走。”乙停一拍，再问：“后来是什么让你留下的？”
```

**Timed sound scene · 极地救援**

```text
约 15 秒，站外风声持续，台词时压低。[0.0s:3.0s] 铁梯响两下，广播说：“东侧入口已打开。”[3.0s:9.0s] 对讲机轻响，队长带喘回答：“收到。看见黄灯了。”[9.0s:15.0s] 脚步从远到近，安全门合上，留半秒风声收尾。
```

## Asset source

Generation publishes images, video, music, and audio to the Project library. Do not use a generic video-generation Job as a substitute for an editable Motion Graph. If no supported MG asset or creation path is available, report that limitation rather than substituting captions. Use `aixcut-timeline-editing` to place, trim, mix, or fade audio, and use its local-media flow to import media. Documents must be uploaded through the Project page because the hosted MCP service cannot read a path on the user's computer. Provider-supported image editing with reference images remains a generation operation.

Generated media does not guarantee exact beat alignment, lyric timing, or caption timing. Do not promise frame-accurate synchronization from a generation prompt; use timeline tools and read-back evidence for placement and synchronization.

- Generated assets enter the Project library. Final video export happens in the open Project page.
- Do not invent URLs or send local paths as links.

## Boundaries

- Submission is not completion. Do not report success while the Job is `queued`, `running`, or `publishing`.
- On failure, report `result.data.job.error_code`.
- Top-level `retryable` appears only for failed Jobs. `true` means the same request may work later; `false` means fix parameters, media, or configuration first. Do not retry automatically when absent.
- Use `action="cancel"` to cancel and `action="list"` to list Jobs.
- Generation download URLs are short-lived signed URLs. Do not store them in Project documents or retain them long term.

## Completion

The Job must be terminal, the asset must be placed if requested, and a timeline read must show the corresponding clip. Report `job_id`, final status, and placed ref.

## Brief, anchors, and recovery

For video or image generation, keep a compact brief with subject, action, camera/composition, lighting/style, duration/aspect ratio, language-bearing text or dialogue, negative constraints, and acceptance evidence. Use stable reference media or first/last-frame anchors when continuity matters; inspect the returned asset before placing it. A `submission_unknown` result is recovered with the original idempotency identity and the same request through the durable Job state. Never submit a fresh Job to resolve an uncertain submission.

After two failed attempts for the same creative goal, inspect the failure evidence and change the approach: use supported reference/edit or anchor inputs, reduce scope with the user's existing authorization, or report the capability limit. Never loop through new paid Jobs just by rewriting prompts. Each separately authorized retry preserves completed assets and records what changed.
