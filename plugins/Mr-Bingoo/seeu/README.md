# SeeU for MiniMax Code

SeeU lets MiniMax Code use the desktop apps on your Mac or Windows PC in the background. It looks at a window, clicks, types and scrolls, then checks whether each step worked. In most cases your mouse and front window are left alone, so you can keep working.

This package contains a Skill and an MCP configuration. The server itself is the open-source [SeeU](https://github.com/Mr-Bingoo/seeu-computeruse) package, pinned to version 2.0.0 on [PyPI](https://pypi.org/project/seeu-computeruse/2.0.0/).

## Example

> Use SeeU to open a new TextEdit document and type today's to-do list: reply to Li, book the train, back up photos.

Expected result: a TextEdit document with those three lines. MiniMax Code reports whether the text was checked in the window. On Windows, ask for Notepad instead.

More things to ask for:

- "Use SeeU to work out 12 × 34 in Calculator and read me the result."
- "Look at the form open in Safari and tell me which fields are still empty."

## Requirements

| | |
|---|---|
| Executable | [uv](https://docs.astral.sh/uv/getting-started/installation/). MiniMax Code must be able to find `uvx`. |
| macOS | 12.3 or later (14+ recommended), with the Accessibility and Screen Recording permissions |
| Windows | Windows 10 or 11 (SeeU's Windows version is a preview) |
| Linux | Not supported by this plugin. SeeU has a Linux preview that is installed separately. |
| Account or payment | None |

The first start downloads about 60 MB of dependencies and can time out. To finish the download beforehand, run this in a terminal:

```bash
uvx --from seeu-computeruse@2.0.0 seeu version
```

Then ask MiniMax Code to "check what permissions SeeU is missing". On a Mac it names the app that needs each permission.

If you already added SeeU to MiniMax Code's MCP settings, remove that entry first so the tools don't appear twice.

## Network and data

- **PyPI** (`pypi.org`, `files.pythonhosted.org`): `uvx` downloads SeeU and its dependencies. uv may also download Python from GitHub if your computer has no suitable version.
- **GitHub** (`api.github.com`): about once a day SeeU asks for its latest version number. Tell the AI to "turn update check off" to stop this.
- **Your model provider**: window text and screenshots that SeeU reads become part of your MiniMax Code conversation.
- SeeU has no telemetry and runs no server of its own. Pages you ask it to open load as usual.

## Safety and limits

- It runs locally with your user permissions.
- It refuses terminals, password managers, Keychain and system permission dialogs, and does not type into password fields it recognizes. These rules are in the code.
- Web pages work only on sites in an allow list that you approve.
- Some steps, such as most drags, need your real mouse. SeeU waits until you pause, borrows it briefly and puts it back. You can turn this off.

## License

MIT. Made by [@Mr_Bingoo](https://github.com/Mr-Bingoo).
