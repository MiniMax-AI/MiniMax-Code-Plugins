<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/motion/motion.md. Licence notice: NOTICE.md in this skill's folder. -->
# Motion

Decide whether a thing moves before how. The gate's M rules and R16 hold the mechanics below; the look of the motion is the owner's call through `look-change`, and the curves here rank options, they never pick.

## Should it move?

| Seen per person per day | Examples | Motion |
|---|---|---|
| 100+ | command palette, keyboard-opened UI | None. Mark `data-freq="constant"` or `freq: constant <selector>`. |
| Dozens | list-row hover, tabs, menu items | Colour or opacity only, at most 150 ms (`data-freq="often"`). |
| Now and then | menus, dialogs, drawers, toasts | Yes, with a reason. |
| Rarely | onboarding, a first success | Room for a little delight. |

Reasons that count: where something came from or went, a changed state, an answer to a press, avoiding a jump. "It looks nice" is not one.

## Mechanics the gate checks

- Something changes within 100 ms of a press.
- At most 300 ms (a drawer 500 ms); exits shorter than entrances.
- No ease-in: it starts slow and feels late. Exits ease out too.
- Enter from `scale(0.95)` with opacity 0, never `scale(0)`; a popover grows from its trigger's side, dialogs stay centred.
- Transitions for interactive states, not `@keyframes` (a transition can reverse half-way).
- Animate transform and opacity (colours are fine), never width, height, position or margins; never `transition: all`.
- A `prefers-reduced-motion` rule keeps fades and drops movement, scale and blur.
- Motion is never the only signal: the state also changes colour, icon or text.

## Feeling fast

Show the result before the server answers when you can, and skip the spinner. Skeletons shaped like the content for waits over 300 ms. The page opens in place: no load-time fly-ins, no scroll reveals, no endless decorative loops, no scroll hijacking, custom cursors or parallax.

## Checking it

`motion-<n>-<trigger>.png` strips show shape, origin and overlap in six frames. They cannot show whether timing feels right at full speed: when motion is the point of the change, the owner judges it on the real build (real-fps MP4 per `look-change`).
