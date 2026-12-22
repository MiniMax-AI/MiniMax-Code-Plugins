<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/SKILL.md, polish.md and archetypes/app.md (gate and state parts only). Licence notice: NOTICE.md in this skill's folder. -->
# Gate usage

Run from `<scratch>/gate` after `npm ci`. Exit 0 is `RESULT: PASS` (no errors), 1 is `RESULT: FAIL`, 2 is a usage error.

```
node run.mjs <page.html|url> [--type landing|app|report] [--dark] [--audit|--tokens] [--states a,b]
             [--no-interact] [--no-break] [--out dir] [--design DESIGN.md] [--allow-http-error]
node run.mjs http://127.0.0.1:5173/ --type app --dark --design /abs/to/project/DESIGN.md   # preview URL
node compare.mjs a.html b.html c.html [--type landing|app|report] [--out dir] [--states a,b] [--design DESIGN.md]
```

- **Target:** a built HTML file or a URL. For a framework app, start its dev or preview server and pass the URL; the gate checks what the browser gets, not the source. A URL that answers HTTP 400 or above fails the run before any check (`--allow-http-error` checks an error page on purpose).
- **Preview URLs and `--design`:** the gate reads the nearest `DESIGN.md` above the page or URL, which for a preview URL is not the project. Pass `--design` with the absolute path of the project's `DESIGN.md` when the project has one (otherwise its bans and ignores are never evaluated), or run `<scratch>/gate/run.mjs` by absolute path from the project root so the lookup walks the project tree. `--design` on a file that does not exist exits 2.
- **Variants:** `compare.mjs` runs each page with the same `--type`, `--states` and `--design` as the comparison and writes their results side by side; two URL-state variants can be compared with `--states filled,error --design <project DESIGN.md>`.
- **Options:** `--type=app` equals `--type app` (also `--out`, `--design`, `--states`); a bare flag given a value (`--no-interact=false`, or `--no-interact false`, which reads as a second page), an option the gate does not know, a valued option given twice or without a value (`--out` last, `--states --no-break`), or more than one page exits 2.
- **`--type`:** `landing` (default), `app` (requires view states) or `report` (always adds dark); anything else exits 2.
- **`--dark`:** repeats every width with `prefers-color-scheme: dark`.
- **Modes:** with a `--bg` custom property on `:root` the page is in tokens mode and colours, fonts, sizes, spacing, radii, durations and easings are held to the scales it declares. Without one it is in audit mode: token rules run only for the scales it does declare (Tailwind v4 names count), and A01 counts how many radii, text colours, font families and durations it uses. `--audit` forces audit mode; `--tokens` turns a missing `--bg` into R00 and stops.
- **`--no-interact`, `--no-break`:** skip the hands-on and long-content passes, for colour or type-only edits.
- **Output:** `out/<page-slug>/` beside `run.mjs` unless `--out` (the slug ends in a short hash of the full path or URL, so two `index.html` files or two `?state=` URLs never share a folder): `1440.png`, `768.png`, `390.png` (and `-dark`), `state-<n>-<name>[-390].png` (position and a filename-safe name), `break-1440.png`, `break-390.png`, `1440-nocopy.png` (secondary text hidden), `motion-<n>-<trigger>.png` (six frames opening, six closing), `report.json` (mode, every finding, every file).

## Rule families

| Ids | What it checks |
|---|---|
| R00 | Error: `--tokens` given and no `--bg` on `:root`. Warning: token discovery may be incomplete (a stylesheet it can't read, so keyframes and rules there go unchecked); those scale checks were skipped, not passed |
| R01-R20 | Looks at 1440, 768 and 390 px: token colours and fonts, gradient text, card nesting, emoji icons, contrast (4.5, 3 for large), tap targets (24 min, 44 aim), sideways overflow, spacing, type and radius scales, line length, concentric corners, motion timing, table numbers, placeholders and broken images, type size count, shadows and glass |
| M01-M07 | Motion: how often a part is seen, scale(0) entrances, keyframes on hover, popover origin, reduced motion keeps only fades, exits shorter than entrances |
| S01-S05 | View states: required states present, title, nav and toolbar stay put (a warning when one vanishes in a state), loading has a skeleton shaped like the content, empty and error offer a way forward |
| K01-K03 | Break pass: doubled labels, long words and big numbers must not spill, scroll sideways or cut text |
| B01-B14 | Behaviour: hover never moves layout, press feedback, clicks answer within 100 ms, Escape closes, focus ring on Tab, keyboard reach, links have real hrefs, native scrolling |
| C01-C09 | Copy: one verb per action, sentence case, stale relative dates, plurals, pushy wording, nameless controls, manual-like subtitles, dot chains, unlabelled inputs |
| A01 | Audit mode inventory (warning) |
| BAN | A `ban:` or `ban-text:` line in DESIGN.md |

Errors must be fixed; warnings when cheap. Taste rules (easing curves, flat surfaces, shadows only on floating layers) rank options; they never overrule what the owner picked.

## DESIGN.md `gate` block

The gate reads the first ```gate``` fenced block of the nearest `DESIGN.md` above the page (or `--design`). One line each, `#` starts a comment:

- `ignore: R07 .pricing`: skip a rule, optionally only on elements a CSS selector matches on the page, or inside them (`.pricing` covers `section.pricing a`, not `div.pricing-card`; `button` covers buttons, not `a.button`), judged in the state the finding came from. Page-wide findings are never covered by a scoped ignore. Write the reason beside it.
- `ban: backdrop-filter` or `ban: text-transform: uppercase`: any use, or one value, is an error.
- `ban-text: Get started`: wording the owner rejected.
- `verb: delete`: the one word for that action; its synonyms become errors.
- `freq: constant .command-palette` (or `often`): how often people see it, which decides whether it may move.
- `states: filled loading empty error`: states a page shows for `?state=<name>` when it has no markup for them; list `filled` too, it is the view every other state is compared with.

When the owner rejects something, record it here as well as in words, so the next page fails on it.

## View states

Plain markup the gate can flip: the view carries `data-states="filled loading empty error"` and `data-state="filled"`, each block `data-when="<state>"`, and the page's CSS shows only the blocks matching `data-state`. Give a title or toolbar whose text changes between states `data-stable="<name>"` so S03 still knows it (without it, S03 falls back to the same tag and classes at the same place among same-tag siblings). S05 counts as a way forward only an enabled action the state adds: inside its own `data-when` blocks and in the same view as the block (whose nearest `data-states` view is showing that state; a `display: contents` block counts through its actions, a footer inside the block too) or, with `?state=` and no markup, outside the page chrome (header, nav, aside, footer, toolbar, menubar, or their landmark roles), and not also shown in that view's filled state (for `?state=` without `filled`, the page loaded without `?state`, which is dropped from a direct link too). Each view on screen showing the state is checked on its own, so one view's retry or explanation does not cover another's error; a view the page hides at that width (`display: none` on it or above it) is skipped. A view's error explanation is the visible text in its own blocks for that state (with `?state=`, the page's text), less anything the same view's filled snapshot or the plain page also shows (with neither, only blocks for that state alone, nested ones included, less headings; a view with no such block has no explanation), so a heading kept in every state or in a block shared with another state, a button's label, or text that labels a control (an ARIA widget such as a switch, listbox or splitter, `role="separator"` or a native `<hr>`, with any `tabindex` included; a role list counts by its first role ARIA defines) through `aria-labelledby` never counts. A button whose badge or count changes between states is still the same button, not a new way forward. Actions without an `id` or `data-stable` are told apart by their accessible name (`aria-labelledby` read from the referenced element itself, all of it when that label is itself hidden (`visibility: hidden` or `collapse` included) or sits under a removed subtree, `aria-label`, image `alt`, then visible content, where text under an invisible wrapper counts again once made visible, `title`), so an icon- or image-only Retry is not taken for an icon-only Settings. With no filled view to compare in markup, only actions in a block for that state alone count. An action marked `data-recovery` always counts. A toolbar beside the blocks or in a shared block, a nested view's controls and a disabled or inert action do not. Every state is audited and compared at 1440 and 390 px. A framework app can instead honour `?state=<name>` and list the names with `--states` or `states:`. App pages need filled, loading, empty and error; add denied, offline and partial when the view can hit them.

- **loading:** a skeleton the shape and height of the content; a spinner only for small areas.
- **empty:** why it is empty and a button for the first thing to do.
- **error:** what went wrong in plain words, retry, and a way to report it.
- **denied / offline / partial:** who has access and how to get it; the last data plus retry; what loaded and what failed.

Title, toolbar and nav stay exactly in place in every state.
