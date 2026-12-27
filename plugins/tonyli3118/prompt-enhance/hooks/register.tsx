/**
 * The prompt-enhance extension: a band row above the composer, a side panel
 * with the result, and the `/enhance` command.
 *
 * Pure parts (strategy prompt, guards, normalization, copy) live in ./core.
 * State writes in the render hooks stay inside the inline `onPress` callbacks:
 * the host validator rejects `state.set` anywhere else in a render body.
 * @module prompt-enhance/register
 */

import type { ModelCompleteResult, Register, RenderCatalogElement } from '@minimax/mcode-plugin-extension'
import { Box, Button, Spinner, Tag, Text } from '@minimax/mcode-plugin-extension/ui'

import {
  DEFAULT_SYSTEM_PROMPT,
  MAX_INPUT_CHARS,
  MAX_TOKENS,
  MODEL_OVERRIDE,
  MODEL_TIMEOUT_MS,
  checkInputText,
  describeModel,
  formatFillReasonZh,
  formatInputCheckZh,
  formatModelReasonZh,
  frameUserPrompt,
  isSlashCommandText,
  normalizeOutput,
} from './core'

export { state } from './state'

/**
 * The state tag for the current run state. A state is always a Tag; the text
 * around it stays neutral.
 * @param status - the run state.
 * @returns the tag, or undefined when there is nothing to report.
 */
function statusTag(status: string): RenderCatalogElement | undefined {
  if (status === 'running') return Tag({ label: '增强中', tone: 'accent' })
  if (status === 'success') return Tag({ label: '已完成', tone: 'success' })
  if (status === 'stale') return Tag({ label: '草稿已变更', tone: 'warning' })
  if (status === 'error') return Tag({ label: '失败', tone: 'danger' })
  return undefined
}

export const register: Register = (on) => {
  on('session.start', async (ctx) => {
    // A run that was in flight when the plugin was reloaded or the session
    // restarted leaves `running` behind; reset it so the band does not spin
    // forever.
    try {
      if (ctx.state.get('status') === 'running') {
        await ctx.state.set('status', 'idle')
        await ctx.state.set('reason', '')
        await ctx.state.set('durationMs', 0)
      }
    } catch {
      // A state write that fails must not stop the plugin from loading.
    }
    try {
      await ctx.command.register({
        name: 'enhance',
        description: '提示词增强：把一段粗糙描述重写为结构化提示词，结果填回输入框，确认后按 Enter 发送',
        argumentHint: '<文本>',
      })
    } catch {
      // The name may be taken or reserved. The button and the panel keep
      // working; only the command is unavailable.
    }
  })

  on('ui.render', { site: 'above-prompt' }, (ctx) => {
    const status = ctx.state.get('status')
    return Box({
      direction: 'row',
      wrap: true,
      gap: '2',
      align: 'center',
      children: [
        Text({ size: 'sm', weight: 'medium', children: '提示词增强' }),
        status === 'running' ? Spinner({ label: '增强中' }) : undefined,
        statusTag(status),
        Button({
          key: 'enhance-draft',
          label: '增强草稿',
          icon: 'edit',
          onPress: async () => {
            // Rewrite the composer draft. The draft is never modified here:
            // the result only lands in state, and the panel offers write-back.
            if (ctx.state.get('status') === 'running') return

            let draft = ''
            try {
              const read = await ctx.prompt.read()
              draft = read.text
            } catch {
              await ctx.ui.toast('读取输入框失败：当前没有可用的输入框。', { tone: 'warning' })
              return
            }

            const check = checkInputText(draft, MAX_INPUT_CHARS)
            if (!check.ok) {
              await ctx.ui.toast(formatInputCheckZh(check), { tone: 'warning' })
              return
            }
            if (isSlashCommandText(draft)) {
              await ctx.ui.toast('以「/」开头的内容是斜杠命令，不做增强。', { tone: 'warning' })
              return
            }

            await ctx.state.set('status', 'running')
            await ctx.state.set('original', draft)
            await ctx.state.set('enhanced', '')
            await ctx.state.set('reason', '')
            await ctx.state.set('durationMs', 0)
            await ctx.state.set('undo', '')

            const model = MODEL_OVERRIDE !== '' ? MODEL_OVERRIDE : ctx.session.model
            const startedAt = ctx.clock.now()
            let result: ModelCompleteResult | undefined
            try {
              result = await ctx.model.complete({
                model,
                prompt: frameUserPrompt(draft),
                system: DEFAULT_SYSTEM_PROMPT,
                maxTokens: MAX_TOKENS,
                timeoutMs: MODEL_TIMEOUT_MS,
              })
            } catch {
              result = undefined
            }
            const durationMs = Math.max(0, ctx.clock.now() - startedAt)
            await ctx.state.set('model', model)
            await ctx.state.set('durationMs', durationMs)

            if (result === undefined) {
              await ctx.state.set('status', 'error')
              await ctx.state.set('reason', 'provider-error')
              await ctx.ui.toast('增强失败：模型调用异常，请重试；原输入未改动。', { tone: 'warning' })
              return
            }
            if (!result.isAnswered) {
              await ctx.state.set('status', 'error')
              await ctx.state.set('reason', result.reason)
              await ctx.ui.toast(formatModelReasonZh(result.reason), { tone: 'warning' })
              return
            }

            const enhanced = normalizeOutput(result.text)
            if (enhanced === '') {
              await ctx.state.set('status', 'error')
              await ctx.state.set('reason', 'empty-reply')
              await ctx.ui.toast(formatModelReasonZh('empty-reply'), { tone: 'warning' })
              return
            }

            await ctx.state.set('enhanced', enhanced)

            // The draft may have changed while the model was working. The
            // rewrite is based on the older text, so mark it stale instead of
            // pushing it back over the user's newer edit.
            let stale = false
            try {
              const read = await ctx.prompt.read()
              stale = read.text !== draft
            } catch {
              stale = false
            }
            await ctx.state.set('status', stale ? 'stale' : 'success')
          },
        }),
        Button({
          key: 'open-panel',
          variant: 'plain',
          icon: 'plugin',
          label: '面板',
          onPress: () => ctx.ui.open({ id: 'prompt-enhance', title: '提示词增强' }),
        }),
      ],
    })
  })

  on('ui.render', { site: 'pane', id: 'prompt-enhance' }, async (ctx, _e, next) => {
    const status = ctx.state.get('status')
    const original = ctx.state.get('original')
    const enhanced = ctx.state.get('enhanced')
    const model = ctx.state.get('model')
    const durationMs = ctx.state.get('durationMs')
    const reason = ctx.state.get('reason')
    const undoText = ctx.state.get('undo')
    const hasResult = enhanced !== ''

    let result: RenderCatalogElement
    if (status === 'running') {
      result = Spinner({ label: '正在增强，稍候…' })
    } else if (status === 'error') {
      result = Box({
        direction: 'column',
        gap: '2',
        children: [
          Tag({ label: '失败', tone: 'danger' }),
          Text({ size: 'sm', tone: 'secondary', children: formatModelReasonZh(reason) }),
          Text({
            size: 'sm',
            tone: 'secondary',
            children: '点输入框上方的「增强草稿」重新试一次。',
          }),
        ],
      })
    } else if (!hasResult) {
      result = Text({
        size: 'sm',
        tone: 'secondary',
        children: '还没有增强结果。点输入框上方的「增强草稿」按钮开始。',
      })
    } else {
      result = Box({
        direction: 'column',
        gap: '2',
        children: [
          status === 'stale'
            ? Tag({ label: '草稿已变更', tone: 'warning' })
            : undefined,
          status === 'stale'
            ? Text({
              size: 'sm',
              tone: 'secondary',
              children: '草稿在增强期间有改动——增强结果基于增强前的文本。回填会覆盖你的最新编辑。',
            })
            : undefined,
          Text({ children: enhanced }),
        ],
      })
    }

    return Box({
      direction: 'column',
      gap: '4',
      children: [
        Text({ size: 'lg', weight: 'semibold', children: '提示词增强' }),
        Text({
          size: 'sm',
          tone: 'secondary',
          children: '把输入框里的草稿重写为结构化提示词。结果先在面板展示，确认后再回填到输入框。',
        }),
        Box({
          direction: 'column',
          gap: '4',
          children: [
            Box({
              direction: 'column',
              border: true,
              radius: 'md',
              padding: '4',
              gap: '3',
              children: [
                Text({ size: 'sm', weight: 'medium', children: '状态' }),
                Box({
                  direction: 'row',
                  align: 'center',
                  gap: '2',
                  children: [
                    statusTag(status),
                    Text({ size: 'sm', tone: 'secondary', children: `模型：${describeModel(model)}` }),
                    Text({ size: 'sm', tone: 'secondary', children: `耗时 ${durationMs} ms` }),
                  ],
                }),
              ],
            }),
            Box({
              direction: 'column',
              border: true,
              radius: 'md',
              padding: '4',
              gap: '3',
              children: [
                Text({ size: 'sm', weight: 'medium', children: '原始提示词' }),
                original === ''
                  ? Text({ size: 'sm', tone: 'secondary', children: '（没有草稿）' })
                  : Text({ children: original }),
              ],
            }),
            Box({
              direction: 'column',
              border: true,
              radius: 'md',
              padding: '4',
              gap: '3',
              children: [
                Text({ size: 'sm', weight: 'medium', children: '增强结果' }),
                result,
              ],
            }),
          ],
        }),
        Box({
          direction: 'row',
          wrap: true,
          gap: '2',
          align: 'center',
          children: [
            Button({
              key: 'copy',
              label: '复制提示词',
              tone: 'primary',
              icon: 'copy',
              disabled: !hasResult,
              onPress: async () => {
                const enhancedNow = ctx.state.get('enhanced')
                if (enhancedNow === '') return
                try {
                  const copied = await ctx.mcp.call('clipboard', 'copy_text', { text: enhancedNow })
                  const message = copied.content
                    .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
                    .filter(Boolean)
                    .join('\n')
                  if (copied.isError) {
                    await ctx.ui.toast(message || '复制失败：剪贴板服务返回错误。', { tone: 'warning' })
                    return
                  }
                  await ctx.ui.toast('已复制增强后的提示词，到输入框粘贴覆盖即可。', { tone: 'success' })
                } catch {
                  await ctx.ui.toast('复制失败：剪贴板服务不可用。', { tone: 'warning' })
                }
              },
            }),
            Button({
              key: 'apply',
              label: '回填到输入框',
              icon: 'check',
              disabled: !hasResult,
              onPress: async () => {
                const enhancedNow = ctx.state.get('enhanced')
                if (enhancedNow === '') return
                const originalNow = ctx.state.get('original')
                const fill = await ctx.prompt.fill({ text: enhancedNow, mode: 'replace' })
                if (!fill.written) {
                  await ctx.ui.toast(formatFillReasonZh(fill.reason, '回填'), { tone: 'warning' })
                  return
                }
                await ctx.state.set('undo', originalNow)
                await ctx.ui.toast('已回填到输入框，确认后按 Enter 发送。', { tone: 'success' })
              },
            }),
            Button({
              key: 'undo',
              label: '撤销',
              variant: 'plain',
              icon: 'refresh',
              disabled: undoText === '',
              onPress: async () => {
                const undoNow = ctx.state.get('undo')
                if (undoNow === '') return
                const fill = await ctx.prompt.fill({ text: undoNow, mode: 'replace' })
                if (!fill.written) {
                  await ctx.ui.toast(formatFillReasonZh(fill.reason, '撤销'), { tone: 'warning' })
                  return
                }
                await ctx.state.set('undo', '')
                await ctx.ui.toast('已撤销回填，输入框恢复为原始提示词。', { tone: 'success' })
              },
            }),
          ],
        }),
        Text({
          size: 'sm',
          tone: 'secondary',
          children: '推荐用「复制提示词」：在输入框按 Ctrl+A 全选、Ctrl+V 粘贴覆盖。「回填到输入框」和「撤销」仅在输入框为空时生效；非空时请先清空（Ctrl+A、Delete）再点。',
        }),
        await next(),
      ],
    })
  })

  on('command.run', { command: 'enhance' }, async (ctx, e) => {
    const args = e.args.trim()
    if (args === '') {
      return { text: '用法：/enhance <文本>。要增强输入框里的草稿，请点输入框上方的「增强草稿」按钮。' }
    }
    if (isSlashCommandText(args)) {
      return { text: '以「/」开头的内容是斜杠命令，不做增强。' }
    }
    const check = checkInputText(args, MAX_INPUT_CHARS)
    if (!check.ok) {
      return { text: formatInputCheckZh(check) }
    }

    const model = MODEL_OVERRIDE !== '' ? MODEL_OVERRIDE : ctx.session.model
    const startedAt = ctx.clock.now()
    let result: ModelCompleteResult | undefined
    try {
      result = await ctx.model.complete({
        model,
        prompt: frameUserPrompt(args),
        system: DEFAULT_SYSTEM_PROMPT,
        maxTokens: MAX_TOKENS,
        timeoutMs: MODEL_TIMEOUT_MS,
      })
    } catch {
      result = undefined
    }
    const durationMs = Math.max(0, ctx.clock.now() - startedAt)
    await ctx.state.set('model', model)
    await ctx.state.set('durationMs', durationMs)

    if (result === undefined) {
      await ctx.state.set('status', 'error')
      await ctx.state.set('reason', 'provider-error')
      await ctx.ui.toast('增强失败：模型调用异常，请重试；原输入未改动。', { tone: 'warning' })
      return { text: '增强失败：模型调用异常，请重试。' }
    }
    if (!result.isAnswered) {
      await ctx.state.set('status', 'error')
      await ctx.state.set('reason', result.reason)
      await ctx.ui.toast(formatModelReasonZh(result.reason), { tone: 'warning' })
      return { text: formatModelReasonZh(result.reason) }
    }
    const enhanced = normalizeOutput(result.text)
    if (enhanced === '') {
      await ctx.state.set('status', 'error')
      await ctx.state.set('reason', 'empty-reply')
      await ctx.ui.toast(formatModelReasonZh('empty-reply'), { tone: 'warning' })
      return { text: formatModelReasonZh('empty-reply') }
    }

    await ctx.state.set('status', 'success')
    await ctx.state.set('original', args)
    await ctx.state.set('enhanced', enhanced)
    await ctx.state.set('reason', '')

    // The host takes the command text out of the composer, so the composer is
    // empty here and the rewritten prompt can be written straight back.
    const written = await ctx.prompt.fill({ text: enhanced, mode: 'replace' })
    if (!written.written) {
      await ctx.ui.toast(formatFillReasonZh(written.reason, '回填'), { tone: 'warning' })
      return { text: '增强成功，但结果未能填入输入框，请到面板复制。' }
    }
    await ctx.state.set('undo', args)
    await ctx.ui.toast('已填入输入框，确认后按 Enter 发送。', { tone: 'success' })
    return { text: '已填入输入框，确认后按 Enter 发送。' }
  })
}
