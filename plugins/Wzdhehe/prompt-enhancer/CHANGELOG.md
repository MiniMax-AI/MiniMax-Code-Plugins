# Changelog

## 0.5.3

- Simplified the status band to a single row: the prompt input (fills the remaining width), 增强,
  and 打开面板.
- Moved the other controls into the side panel: 原始提示词 is an editable multiline field synced
  with the band input (展开 / 收起 for long prompts, 清空 resets the task), alongside 关闭面板,
  version tabs, 填入输入框, 补充信息 and 重试.
- 22 host-run tests in `hooks/register.test.tsx`.

## 0.5.2

- Reworked the status band into two compact rows so the prompt input is never squeezed by the
  action buttons: the input spans the full band width on its own row (one line collapsed, six
  lines when expanded), and the second row shows the 提示词增强 label on the left with 清空,
  展开/收起, 填入输入框, 关闭面板/打开面板, and the main 增强/换一版/重试 button on the right.
- The band keeps 填入输入框 and 关闭面板/打开面板 alongside 清空 and 展开/收起; 填入输入框 remains
  available in the side panel as well.
- 21 host-run tests in `hooks/register.test.tsx`.

## 0.5.1

Fixes from the first public release feedback:

- Long inputs no longer fail with “模型返回了空内容”: the enhance call now asks for up to 16000
  output tokens (the host caps it at the model's own limit) instead of 2000, which used to be
  consumed entirely by a long reasoning phase, and waits up to 180 s. The empty-reply message now
  says the output budget ran out.
- Long prompts can be expanded: when the input is longer than 40 characters or contains a line
  break, an 展开 button turns the band input into a 6-line editor (收起 collapses it, 清空 resets it).
- The clear button was moved out of the input so it stays visible when the input is full
  (it is now a 清空 button with a × icon).
- 21 host-run tests in `hooks/register.test.tsx`.

## 0.5.0 — first public release

First public package of the Prompt Enhancer extension for MiniMax Code Desktop.
The extension code is the same as developer build 0.4.11; the manifest metadata
was adjusted for publication (description, author `Wzdhehe`, category `Productivity`).

### Features

- Status band above the prompt: short prompt input, 增强 / 换一版 / 重试, 填入输入框,
  clear button, open/close panel.
- Side panel: original prompt, enhanced Markdown result, version tabs,
  填入输入框, supplement items.
- Session state for input, versions, supplements, pending snapshot, and error.
- 19 host-run tests in `hooks/register.test.tsx`.
