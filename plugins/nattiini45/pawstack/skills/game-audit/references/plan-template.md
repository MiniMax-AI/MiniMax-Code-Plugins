<!-- Adapted from z-stack (MIT), github.com/duolahypercho/z-stack at 61d2853, plugins/z-stack/skills/game-audit/references/plan-template.md. Licence notice: NOTICE.md in this skill's folder. -->
# GAME-IMPROVEMENT-PLAN.md template

Replace every `<…>`. Keep the section order. Write plainly: short sentences, numbers over adjectives, no marketing.

```markdown
# <Game> improvement plan

Draft, <date>. Built from [GAME-AUDIT.md](GAME-AUDIT.md), which grades <N> terms of the
game-dev vocabulary against the code: <h> HAVE, <p> PARTIAL, <m> MISSING, <n> N/A
(totals from audit_tally.py). Every PARTIAL and MISSING term that fits the game is a
work item below; the rest are under "Left out on purpose".
<One line on how this relates to existing plans, and who decides conflicts.>

## What the audit says, in five lines

1. <strongest area vs weakest area>
2. <the most surprising finding, with file:line>
3. <real bugs found>
4. <largest quality gaps>
5. <safety-net gaps>

## Rules every item follows

- Frame budget <x> ms; <quality rule>.
- Kill switch per feature; off equals the previous output.
- Cost per bench path for every runtime item (p50 and p95, machine and load named).
- No visual claim from functional checks: look items close with matched real-build
  before/after captures and the owner's pick; feel items with frame-step captures or numbers.
- <owner priorities, standards, commit and text rules>

## Left out on purpose

| term | why |
|---|---|
| <term> | <one line> |

## Lanes

- **Lane <A>** (<folders>): <scope>.
- **Lane <B>** (<folders>): <scope>.

The lanes touch different files and can run in parallel. Phase 0 runs first in both.

## Phase 0: fix and measure (<duration>)

| id | terms | work | switch | check | size |
|---|---|---|---|---|---|
| P0.1 | <terms> | <work, with file:line> | <switch or "bug fix"> | <measurable check> | S |

## Phase 1: <name> (Lane <A>, <duration>)

| id | terms | work | switch | check | size |
|---|---|---|---|---|---|

<…more phases, one table each…>

## Order and timing (estimate, <confidence>)

| weeks | Lane <A> | Lane <B> |
|---|---|---|

## Decisions for the owner

1. <question only the owner can answer, with the options and your pick first>
```

## Item rules

- **id**: phase letter + number (P0.1, F3, W12). Stable once published.
- **terms**: the vocabulary terms it closes, so audit and plan cross-reference.
- **work**: what changes and where (file:line when known). One subsystem per item.
- **switch**: the kill switch name, "opt-in until reviewed", "debug only", or "bug fix".
- **check**: something a reviewer can run or look at: a test, a number with a threshold, a matched capture, a playtest measure. A check must be able to fail; name the planted failure for new gates.
- **size**: S (2 days or less), M (1-2 weeks), L (more). Split anything bigger than L.
- Look and sound items name the variants the owner will pick from before the build.
