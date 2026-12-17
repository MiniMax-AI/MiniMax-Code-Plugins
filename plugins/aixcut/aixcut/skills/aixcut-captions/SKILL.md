---
name: aixcut-captions
description: "Create, edit, split, and style Aixcut captions and sync them with voice or speech. Do not use for voice synthesis or full assembly. Chinese triggers: 字幕、台词、高亮、双语字幕、字幕不同步."
---

# Aixcut Captions

## Conversation guidance

State the caption task's current status and next step when useful. Continue safe work with the information already available. Ask only for a missing choice that materially changes the captions, and ask one question at a time. Distinguish an accepted update from captions verified by reading the Project back.

Caption content belongs to this Skill. Do not edit captions with the generic text Tool. The caption track may contain only real spoken words or user-provided subtitle copy. Visual annotations such as ingredient labels, arrows, callouts, titles, dashed or dotted circles, animated highlights, and Motion Graphs belong to their dedicated visual tracks and must never be represented as captions.

The caption track contains spoken or user-supplied subtitle copy only. Ingredient labels, arrows, callouts, titles, dashed or dotted circles, and Motion Graphs are separate visual elements; do not add them as captions or treat them as satisfied by subtitle text.

## Determine the caption source first

| Video type | Caption source | Action |
| --- | --- | --- |
| Narrated video (visuals + voiceover) | Transcript of the voiceover audio already placed on the timeline | Confirm the audio source has `transcript_status=available`, call `aixcut_caption(action="regenerate")`, then read the result back. |
| Talking-head video | The speech script/transcript | Captions may be derived from the speech track. |
| User supplied copy | The user's copy | Use that copy and align timing to the visuals or voiceover. |

Visual source clips usually do not have a usable transcript. For narrated videos, read the transcript for the voiceover audio. A saved voice script is not proof that transcription finished; do not copy the script and present it as ASR output.

Read source word timestamps for speech and generation. For saved captions, read `aixcut_read(view="captions", include_word_timing=true)` to check whether the entire text has measured clip-relative word windows. Moving, copying and styling preserve complete word timing. Constant-speed retiming scales the complete mapping. An actual trim or extension clears the measured windows, including when combined with retiming. In linked edits, check how each individual caption changed. A timeline blade keeps the full text and independent motion phase on both sides. Use a character boundary to divide the text. Changing text, splitting or merging clears the measured windows for the result. Each template controls its own rhythm when measured windows are unavailable. Verify placement after structural edits. When measured timing survives, capture frames on either side of an edited word boundary. When timing was cleared, capture representative frames for the template rhythm.

## Short path

1. Read `aixcut_read(view="captions")` for current captions and stable refs.
2. For narration, reread the audio source's `transcript_status`. Regenerate only when it is `available`; if pending, wait and reread; report missing, outdated, or empty transcripts accurately.
3. Read `captions` again to confirm the count, first/last timing, and that generated text came from the transcript.
4. Before reporting captions complete, verify the caption track has no Motion Graph, `art-text`, or other visual annotation clips. Those elements must remain on their dedicated tracks.

## Choose the content language

Use the language the user requested for the finished captions, not the language of this Skill or the conversation by default. Preserve supplied wording unless translation is requested. If the user asks for translated subtitles, translate the source transcript into the explicit target language; if they ask for bilingual captions, preserve both languages in the requested format. Ask only when the target language is unclear and materially affects the result. Apply the shared language policy from `aixcut-basics`.

## Source rules

- A voice script is not ASR. Confirm the voiceover is placed and its transcript is `available`, then regenerate from the actual transcript.
- For a talking-head transcript, derive captions from the speech track; do not copy it manually.
- If neither source exists, create or confirm the intended copy with the user. Never invent captions.

## Timing

- Align captions to speech, not to visual cuts alone.
- Keep each caption to at most two lines. Split long sentences at punctuation or semantic boundaries.
- Preserve meaningful pauses between adjacent captions. After splitting, verify that both sides meet at the cut.
- Apply a word-highlight template to the complete caption. A speech-following template uses complete measured clip-relative windows when available, including the speech gaps. Otherwise preview the default rhythm supplied by the template.
- If voiceover placement changes and the request calls for synchronization, move or explicitly regenerate the captions.

## Readable grouping

Server-derived captions already group adjacent transcript fragments when they belong to the same speaker, source media, and uninterrupted source speech. A visual cut is allowed inside that group when the audio is continuous. Do not merge them again merely because the source transcript used several lines.

- Read the derived track once and check for a fragment that is unreadably short or that splits one spoken sentence from its completion.
- Repair all residual grouping problems in one batched call. Never issue one merge call per caption.
- Never merge across a speaker change, a different source clip, or a pause that is already a meaningful sentence boundary.
- With an active `plan_context`, list the exact existing caption clip refs in `delete_refs`. Never put the timeline id there; re-read caption refs after any structural revision so stale refs are not reused.

## Writing and editing

- Replace the whole track with the set action; append new captions with the add action.
- Per-item `style`, `x`, `y`, and `highlight_ranges` belong inside the `items[]` entry when the track is created or replaced. When uniformly restyling, highlighting, or deleting multiple already-created captions, pass `targets: [...]` in one atomic call (`style`, `highlight`, and `delete` accept `target` or `targets`) instead of looping one caption at a time.
- For a repeated-text word highlight, derive each segment's end from the next start and create the complete sequence in one `set` or `add` call. Each item carries its own `duration_ms` and `highlight_ranges`. Do not loop over `highlight`.
- Use a new `idempotency_key` for each structural write and reread after each one. Position edits require the latest ref.
- See [references/actions.md](references/actions.md) for fields and actions.

## Explicit regeneration

Read the target caption track, choose `regenerate`, and pass `track` when more than one caption track is present. Pass `source_track` to use a specific video or audio track. Regeneration replaces every caption on the target track, including handwritten captions. Use the returned revision and read the resulting captions.

Ordinary clip edits and transcript corrections preserve saved captions. Caption style defaults to the target track. Use `style_scope: "clip"` for one caption or `"all"` for every caption track on the active timeline. Ordinary text commands also accept caption tracks and clips.

## Completion

Confirm the copy matches the request, timing and count align with the audio, and read-back shows the correct result. Report the count, first/last timing, and new revision.
