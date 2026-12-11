---
name: karpathy-guidelines
description: "Behavioral guidelines that reduce common LLM coding mistakes: state assumptions before coding, prefer the simplest solution, change only what the task requires, and define verifiable success criteria. Use when writing, reviewing, or refactoring code, when a request is ambiguous, or when a change is growing larger than the task."
---

# Karpathy Guidelines

Behavioral guidelines to reduce common LLM coding mistakes, derived from [Andrej Karpathy's observations](https://x.com/karpathy/status/2015883857489522876) on LLM coding pitfalls.

Ported to MiniMax Code from [multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills) (MIT).

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks (typo fixes, obvious one-liners), use judgment and skip the ceremony.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:

- "Add validation" -> "Write tests for invalid inputs, then make them pass"
- "Fix the bug" -> "Write a test that reproduces it, then make it pass"
- "Refactor X" -> "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] -> verify: [check]
2. [Step] -> verify: [check]
3. [Step] -> verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

## Applying these in MiniMax Code

The four principles map onto concrete runtime behavior:

| Principle | What it means here |
| --- | --- |
| Think Before Coding | Before the first edit, write down the assumptions you are making. When the answer changes the deliverable, ask with the structured questionnaire (`ask_user`) instead of guessing - one questionnaire with one decision per question beats a paragraph of prose. |
| Simplicity First | Build only what the request names. No speculative helper layers, config flags, or extension points. If a second caller never arrives, do not build the abstraction. |
| Surgical Changes | Prefer targeted `edit` over rewriting a whole file. Leave neighbouring code, comments, and formatting exactly as you found them. Delete only the imports and symbols your own change orphaned. |
| Goal-Driven Execution | Turn the request into checks you can run, put the plan in the task list (`todowrite`), and actually execute them - run the tests, read the output. Report what passed and what you could not verify. |

Two supporting habits follow from the same principles:

- **Delegation is not a licence to expand scope.** When you hand a bounded piece of work to a child agent, state the deliverable and the acceptance criteria in the prompt. Review the result against those criteria before accepting it.
- **Unverified is not verified.** Say "I could not check this" instead of implying a check happened. Silent failure is the failure mode these guidelines exist to prevent.

## Pre-flight checklist

Before finishing a non-trivial change:

- [ ] Assumptions were stated, or asked about, before the first edit.
- [ ] Every changed line traces back to the request.
- [ ] No speculative abstraction, option, or configuration was added.
- [ ] Success criteria were written down and actually checked.
- [ ] The final report separates what was verified from what was not.

## Reference material

- `references/examples.md` - before/after code examples for each principle, including the anti-pattern summary table.
- `references/project-instructions-template.md` - drop-in `AGENTS.md` body for applying these guidelines project-wide.
