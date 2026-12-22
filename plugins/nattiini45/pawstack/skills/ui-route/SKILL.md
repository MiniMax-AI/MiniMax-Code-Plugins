---
name: ui-route
description: Load before web UI or design work. Routes platform, component and design questions to the right guide. Not for backend, infra or native apps.
---
<!-- AUTO-GENERATED from skills/ui-route/SKILL.md — do not edit directly -->
<!-- pawstack's own wording. Routes to github.com/GoogleChrome/modern-web-guidance@4dd968349e54ca45a05dd5c818fb035c9054b022, github.com/vercel-labs/ui@c53df2f45c7502bebf0f52619dfe75007a309eb6 and github.com/pbakaus/impeccable@924bbd194d02e5e15a227e75b5901fb0d7a4ecad (all Apache-2.0) without bundling them; see THIRD_PARTY.md. -->
# UI route
One owner per concern. Find each guide in this order and say which you used: in your skill list (read its SKILL.md and linked files); else `python -B "~/.minimax/plugins/pawstack/scripts/upstream_refs.py" status` and, when the family is verified, `python -B "~/.minimax/plugins/pawstack/scripts/upstream_refs.py" path <family> <file>` (`list <family> <dir>` to browse; links resolve relative to the file); else the fallback below, labelled. Fetching (`python -B "~/.minimax/plugins/pawstack/scripts/upstream_refs.py" fetch <family>`) is opt-in setup; run it only when the owner or brief asked.

| Concern | Owner (family) | Start with |
|---|---|---|
| Web platform: HTML, CSS, layout, forms, a11y, performance, browser APIs | `modern-web-guidance`, first | `SKILL.md`, then `list modern-web-guidance guides` and the matching guide, e.g. `guides/ui-components/dialog.md` |
| Web components and behaviour: dialogs, menus, selects, tabs, focus, keyboard, ARIA | `ui-sdk` | `SKILL.md`, `references/build-interface.md`; missing widget: `references/create-component.md` |
| Design: hierarchy, type, colour, motion, copy, critique, polish | `impeccable` | `SKILL.md`, then its playbook, e.g. `reference/critique.md`; before any edit `reference/craft-floor.md` |

**Web task order.** Platform guide first, then the ui-sdk component, then the look from impeccable through ui-sdk's `data-*` states and CSS variables. When a guide suggests a native element ui-sdk ships, use the ui-sdk component. No second primitive library for a widget ui-sdk ships; existing components stay until rewritten anyway.

**Design-only critique:** impeccable alone. **Native apps** (iOS, Android, React Native, game engines): ui-sdk and modern-web-guidance are DOM only; use platform guidance and impeccable's native references. **Backend, infra, scripts, data:** load none of this. **Visual approval stays:** any visible change goes through `look-change`; on a web page run `ui-gate` first where Node and Chromium exist.

**Boundaries a checkout does not lift.** Say so in one line; never claim the tool ran.
- modern-web-guidance `search`/`retrieve` need its npm CLI and network: browse `guides/` with `list` instead.
- ui-sdk API docs ship inside `@ui-sdk/*` in the project; not installed: propose adding it pinned (owner's call), meanwhile native elements with documented keyboard and ARIA.
- impeccable's `scripts/` launcher is never served: take its "launcher unavailable" path (read PRODUCT.md and DESIGN.md directly).
- Nothing verified: Baseline Widely available features, mark platform and design choices `unverified`.

**Reply:** concerns, owner per concern, source per guide (skill list, verified checkout, fallback), boundaries hit, approval gate state.
