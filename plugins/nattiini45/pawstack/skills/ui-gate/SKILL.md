---
name: ui-gate
description: "Load before showing a web page for look review. Playwright gate at 3 widths and dark: states, motion, keyboard, copy, contrast, layout."
---
<!-- AUTO-GENERATED from skills/ui-gate/SKILL.md — do not edit directly -->
<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails. Licence notice: NOTICE.md in this skill's folder. -->
# UI gate
A browser gate for web pages, run before the owner's look review. It opens the page at 1440, 768 and 390 px (and dark), then uses it: view states, long content, hover, press, Escape, Tab, scroll and copy. ui-sdk still owns behaviour and impeccable the look (`ui-route`); the gate checks the result. Taste rules rank, they never pick.

**Needs** a shell, Python 3.10+, Node >= 20, and network once per scratch folder for `npm ci` and the Chromium download (nothing installs with pawstack). No shell or no browser (Hark's text export, chat-only hosts): say so, run nothing, label the page `unverified` and hand the owner the build.

1. **Unpack to scratch, never into the project.** From this skill's folder: `python3 scripts/embedded_files.py check references/*.md` (exit 0, else stop), then `extract references/gate-*.md --out <scratch>`. In `<scratch>/gate`: `npm ci`, `npx playwright install chromium`, then `node test.mjs`: every check prints `ok` and it exits 0, or the gate is not trusted.
2. **Run** on the real page: `node run.mjs <page.html|url> --type landing|app|report --dark` (`--states filled,loading,empty,error` for `?state=` apps; for a preview URL pass `--design /abs/to/project/DESIGN.md` when the project has one, or run `<scratch>/gate/run.mjs` by absolute path from the project root). No `--bg` token on `:root` means audit mode. Flags, rule ids, outputs, DESIGN.md `gate` block and state markup: `references/gate-usage.md`.
3. **Fix** every error, warnings when cheap; rerun, at most 3 rounds. The same error after two fixes goes to step 6. A rule wrong for the project: `ignore: <id> <selector>` in DESIGN.md with the reason.
4. **Screenshot review** by a fresh subagent, critic model and effort from `MODELS.md` set explicitly, screenshots only: `references/vision-questions.md`. Open every screenshot yourself too.
5. **Walk** the main task code-blind with another fresh subagent, same preflight, via `walk.mjs`: `references/walkthrough.md`. Skip for reports.
6. **Stuck:** two or three variants differing in one way, `node compare.mjs a.html b.html c.html --type app` (`--states a,b --design DESIGN.md` for `?state=` variants or a project rules file); `out/compare/run-*/compare.html` goes to the owner, who picks; a failed variant fails the comparison.
7. **Hand to `look-change`:** real-build before/after, desktop and 390 px, light and dark; the owner reviews before merge. A green gate is a stand-in, never the approval.

Wording and motion the C and M rules hold: `references/copy.md`, `references/motion.md`. Delete `<scratch>` when done. End-to-end user-path proof beyond web UI checks is `verify-app` (verify-and-qa pack).

**Reply:** gate command and RESULT per round with error ids, mode (tokens or audit), screenshots opened, reviewer and walker findings with fixes, what did not run and why, look-change state.
