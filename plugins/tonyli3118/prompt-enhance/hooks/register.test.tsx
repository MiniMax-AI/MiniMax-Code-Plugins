/**
 * Tests for the prompt-enhance extension.
 *
 * Every test runs against the real extension host through
 * `@minimax/mcode-plugin-extension/testing`: the band is mounted for the
 * composer row, the pane is mounted for the side panel, and the model is a
 * fake so no network call happens.
 *
 * The tests cover the six behaviours the extension promises:
 * - a successful rewrite ends in the `success` state with the new text;
 * - a failed model call never touches the draft;
 * - the guards refuse an empty draft and an over-long draft;
 * - the panel fills the rewritten prompt back into the composer;
 * - the panel undoes that fill;
 * - the `/enhance` command rewrites its argument and fills it back.
 * @module prompt-enhance/register.test
 */

import { expect, find, listCommands, mount, press, runCommand, test } from '@minimax/mcode-plugin-extension/testing'
import type { MountedSite } from '@minimax/mcode-plugin-extension/testing'

import { register } from './register'

/** One recorded composer write. */
interface PromptFillEffect {
  readonly type: 'prompt.fill'
  readonly plugin: string
  readonly text: string
  readonly mode: 'replace' | 'append'
}

/** One recorded toast. */
interface ToastEffect {
  readonly type: 'ui.toast'
  readonly plugin: string
  readonly text: string
}

/**
 * The composer writes the mount recorded.
 * @param site - the mounted site.
 * @returns every `prompt.fill` effect, in order.
 */
function promptFills(site: MountedSite): PromptFillEffect[] {
  return site.effects.filter((effect): effect is PromptFillEffect => effect.type === 'prompt.fill')
}

/**
 * The toasts the mount recorded.
 * @param site - the mounted site.
 * @returns every `ui.toast` effect, in order.
 */
function toasts(site: MountedSite): ToastEffect[] {
  return site.effects.filter((effect): effect is ToastEffect => effect.type === 'ui.toast')
}

/**
 * The first toast the mount recorded.
 * @param site - the mounted site.
 * @returns the toast text, or an empty string when there was none.
 */
function firstToast(site: MountedSite): string {
  const all = toasts(site)
  return all.length > 0 ? all[0].text : ''
}

test('band 按钮：模型成功后写入增强结果并显示完成状态', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: '帮我写个计划' },
    model: async () => ({ isAnswered: true, text: '角色：产品经理\n任务：产出计划' }),
  })

  expect(find(site, { label: '增强草稿' })).toBeDefined()

  await press(site, { label: '增强草稿' })

  expect(site.state().status).toBe('success')
  expect(site.state().enhanced).toBe('角色：产品经理\n任务：产出计划')
  expect(site.state().original).toBe('帮我写个计划')
  expect(site.state().reason).toBe('')
  // A successful run never writes into the composer on its own.
  expect(promptFills(site)).toEqual([])
})

test('band 按钮：模型失败时不动草稿，只提示中文原因', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: '帮我写个计划' },
    model: async () => ({ isAnswered: false, reason: 'timeout' }),
  })

  await press(site, { label: '增强草稿' })

  expect(site.state().status).toBe('error')
  expect(site.state().reason).toBe('timeout')
  expect(site.state().enhanced).toBe('')
  // The draft is untouched: no composer write at all.
  expect(promptFills(site)).toEqual([])
  expect(firstToast(site)).toContain('超时')
  expect(firstToast(site)).toContain('原输入未改动')
})

test('band 按钮：空草稿被守卫拒绝，不调用模型', async () => {
  let modelCalls = 0
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: '' },
    model: async () => {
      modelCalls++
      return { isAnswered: true, text: '不该被调用' }
    },
  })

  await press(site, { label: '增强草稿' })

  expect(modelCalls).toBe(0)
  expect(site.state().status).toBe('idle')
  expect(site.state().enhanced).toBe('')
  expect(firstToast(site)).toContain('输入框为空')
})

test('band 按钮：超过 12000 字符的草稿被拒绝，不截断', async () => {
  let modelCalls = 0
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: '啊'.repeat(12001) },
    model: async () => {
      modelCalls++
      return { isAnswered: true, text: '不该被调用' }
    },
  })

  await press(site, { label: '增强草稿' })

  expect(modelCalls).toBe(0)
  expect(site.state().status).toBe('idle')
  expect(firstToast(site)).toContain('超过')
  expect(firstToast(site)).toContain('12000')
})

test('band 按钮：面板按钮打开提示词增强面板', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: '帮我写个计划' },
  })

  await press(site, { label: '面板' })

  const opened = site.effects.filter((effect) => effect.type === 'ui.open')
  expect(opened.length).toBe(1)
  expect(opened[0].id).toBe('prompt-enhance')
  expect(opened[0].title).toBe('提示词增强')
})

test('面板：回填把增强结果写回输入框', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'prompt-enhance',
    // An empty composer: the host only accepts a `replace` write while the
    // composer is empty.
    composer: { draft: '' },
    state: {
      status: 'success',
      original: '帮我写个计划',
      enhanced: '角色：产品经理\n任务：产出计划',
    },
  })

  await press(site, { label: '回填到输入框' })

  const fills = promptFills(site)
  expect(fills.length).toBe(1)
  expect(fills[0].text).toBe('角色：产品经理\n任务：产出计划')
  expect(fills[0].mode).toBe('replace')
  // The original draft is kept so the panel can undo the fill.
  expect(site.state().undo).toBe('帮我写个计划')
})

test('面板：撤销把原文写回输入框', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'prompt-enhance',
    composer: { draft: '' },
    state: {
      status: 'success',
      original: '帮我写个计划',
      enhanced: '角色：产品经理\n任务：产出计划',
      undo: '帮我写个计划',
    },
  })

  await press(site, { label: '撤销' })

  const fills = promptFills(site)
  expect(fills.length).toBe(1)
  expect(fills[0].text).toBe('帮我写个计划')
  expect(fills[0].mode).toBe('replace')
  expect(site.state().undo).toBe('')
})

test('/enhance 命令：改写参数并填回输入框', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: '' },
    model: async () => ({ isAnswered: true, text: '改写后的提示词' }),
  })

  const commands = await listCommands(site)
  expect(commands.some((command) => command.name === 'enhance')).toBe(true)

  const answer = await runCommand(site, 'enhance', '帮我写个计划')

  expect(answer.text).toBe('已填入输入框，确认后按 Enter 发送。')
  const fills = promptFills(site)
  expect(fills.length).toBe(1)
  expect(fills[0].text).toBe('改写后的提示词')
  expect(fills[0].mode).toBe('replace')
})

test('band 按钮：以 / 开头的草稿被当作斜杠命令拒绝，不调用模型', async () => {
  let modelCalls = 0
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: '/plan 做个计划' },
    model: async () => {
      modelCalls++
      return { isAnswered: true, text: '不该被调用' }
    },
  })

  await press(site, { label: '增强草稿' })

  expect(modelCalls).toBe(0)
  expect(site.state().status).toBe('idle')
  expect(firstToast(site)).toContain('斜杠命令')
})

test('band 按钮：纯空白和零宽字符的草稿被拒绝', async () => {
  let modelCalls = 0
  const site = await mount({
    register,
    site: 'above-prompt',
    composer: { draft: ' \u200b\u200c\n\t ' },
    model: async () => {
      modelCalls++
      return { isAnswered: true, text: '不该被调用' }
    },
  })

  await press(site, { label: '增强草稿' })

  expect(modelCalls).toBe(0)
  expect(site.state().status).toBe('idle')
  expect(firstToast(site)).toContain('输入框为空')
})

test('面板：输入框非空时回填被拒，提示先清空，不记撤销', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'prompt-enhance',
    composer: { draft: '输入框里已经有内容' },
    state: {
      status: 'success',
      original: '帮我写个计划',
      enhanced: '角色：产品经理\n任务：产出计划',
    },
  })

  await press(site, { label: '回填到输入框' })

  expect(promptFills(site)).toEqual([])
  expect(site.state().undo).toBe('')
  expect(firstToast(site)).toContain('清空')
})

test('面板：复制提示词调用剪贴板服务并提示已复制', async () => {
  const calls: { server: string; tool: string; args: unknown }[] = []
  const site = await mount({
    register,
    site: 'pane',
    id: 'prompt-enhance',
    composer: { draft: '原有草稿' },
    state: {
      status: 'success',
      original: '帮我写个计划',
      enhanced: '角色：产品经理\n任务：产出计划',
    },
    mcp: async (server: string, tool: string, args: unknown) => {
      calls.push({ server, tool, args })
      return { content: [{ type: 'text', text: 'copied 12 chars' }] }
    },
  })

  await press(site, { label: '复制提示词' })

  expect(calls.length).toBe(1)
  expect(calls[0].server).toBe('clipboard')
  expect(calls[0].tool).toBe('copy_text')
  expect(calls[0].args).toEqual({ text: '角色：产品经理\n任务：产出计划' })
  expect(firstToast(site)).toContain('已复制')
})

test('面板：剪贴板服务失败时提示失败原因', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'prompt-enhance',
    composer: { draft: '原有草稿' },
    state: {
      status: 'success',
      original: '帮我写个计划',
      enhanced: '角色：产品经理\n任务：产出计划',
    },
    mcp: async () => ({ content: [{ type: 'text', text: 'clipboard write failed: clip.exe: exit 1' }], isError: true }),
  })

  await press(site, { label: '复制提示词' })

  expect(firstToast(site)).toContain('clipboard write failed')
})
