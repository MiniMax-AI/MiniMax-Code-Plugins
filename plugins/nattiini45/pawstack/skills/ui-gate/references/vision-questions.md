<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/gate/vision-questions.md. Licence notice: NOTICE.md in this skill's folder. -->
# Screenshot review

Start a fresh subagent with the critic role's model and effort from `MODELS.md`, set explicitly. Give it the brief and the screenshot paths from `out/<page-slug>/`, never the code. Its answers are leads: open the screenshot yourself before acting, and the owner's eye still decides the look.

> You are reviewing screenshots of a web page. Brief: <brief>. Screenshots: <paths>.
> `1440`, `768`, `390` are widths; `-dark` is dark mode; `state-<name>` is one view state; `break-*` has long content forced in; `1440-nocopy` hides secondary text; `motion-*` is six frames opening (top row) and closing (bottom row) with the time under each.
> Answer each question YES or NO, then name the exact element or area. No general advice.
> <questions below for this page type>

**All pages**
1. One clear focal point on the first screen? If not, what competes?
2. Can you name the three most important things at a glance?
3. Any block that looks like a generic template (three equal feature cards, stock hero)?
4. At 390 px, any text squeezed, cut off or wrapping badly?
5. Anything broken: overlap, misaligned edges, empty gaps, missing images?
6. More than one accent colour, or shadow, glow or glass on something that does not float?
7. `1440` against `1440-nocopy`: which hidden text would a first-time user miss? Unnamed text gets deleted.
8. In `break-1440` and `break-390`, does anything overlap, spill or push a button off screen?

**Motion strips**
9. Does it grow from the control that opened it?
10. Is any single frame ugly: text over text, half-drawn shadow, larger than its final size?
11. Is closing quicker and smaller than opening?

**Landing**: 12. Does the headline say what it is and for whom? 13. Exactly one primary action that stands out?

**App**: 12. Are loading, empty and error designed, not plain text? 13. Between `state-filled` and the others, does title, toolbar or nav move or resize? 14. Is the skeleton shaped like the filled content? 15. From the empty state alone, is the first step clear? 16. Are numbers aligned for scanning?

**Report**: 12. Is the section structure visible without reading? 13. Does dark look as finished as light?
