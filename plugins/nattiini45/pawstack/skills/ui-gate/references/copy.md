<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/copy.md. Licence notice: NOTICE.md in this skill's folder. -->
# Copy

The gate's C rules and the no-copy screenshot enforce this. Wording the owner already chose wins.

**Cut.** Generated pages read like manuals: a tagline per section, a subtitle per heading, a hint per field. Delete what the layout can say: group related things, order them the way people work, make the main action the biggest thing. Compare `1440.png` with `1440-nocopy.png`; text nobody would miss goes. No "·" chains: use rows or columns.

**Keep.** Every form control keeps a visible label; every icon-only button an accessible name. A first-time user sees the first thing to do without reading; empty states say it outright. Errors say what happened and what to do next.

**Words.**
- One action, one verb across the product ("Delete" here is not "Remove" there); record it as `verb:` in the DESIGN.md `gate` block.
- Buttons say what happens ("Create invoice"), sentence case; not "Submit", "OK" or capitals.
- No pressure: no "Buy now", "Hurry", "Only 3 left".
- The platform's and the user's own words; menu and nav items one or two words, descriptions under 20.

**Numbers and dates.** Units written the way people write them; `Intl.PluralRules` for counts ("1 member"); relative time up to a week, then the date. Lay out for the longest translation: reword if needed, never shrink type or cut text.
