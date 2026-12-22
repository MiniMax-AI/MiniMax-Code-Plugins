# sorrycc/skills (MIT)

Source: `github.com/sorrycc/skills`, commit `46dcafce7ec7a8a0ba3524a4647b370661a09465` (2026-12-19). The repository carries one MIT licence and no nested terms or art. Each adapted skill ships the full licence below as `NOTICE.md` beside its `SKILL.md` (Hark's `hark-skills.json` appends it to the skill's content), and every adapted file names the source in a header comment.

| pawstack files | Upstream | Adapted | Not taken |
|---|---|---|---|
| `skills/eval-blind` (SKILL.md, `references/runner-spec.md`, `scripts/eval_score.py`) | `skills/eval-skill` | Preregistered arms (control, change, leave-one-out, no-skill placebo, A/A), dev/held-out split, code graders first, blind judges from at least two model families, paired CI and pass^k, in pawstack wording; `run.sh` rewritten as a host-neutral runner spec; `score.py` modified (explicit UTF-8, exit 2 on missing inputs, no default judge) | `run.sh` itself (host-specific CLI calls and default judge models) |
| `skills/ui-gate` (SKILL.md, `references/*.md` with the gate code embedded as sha256-checked blocks, `scripts/embedded_files.py`) | `skills/frontend-rails` (gate/*.mjs except check-theme.mjs, gate fixtures, copy.md, motion/motion.md, gate/walkthrough.md, gate/vision-questions.md) | The Playwright gate (widths, dark mode, tokens, contrast, tap targets, overflow, motion, view states, break pass, hover/press/Escape/Tab, copy), its self-test, walk and compare tools, and the copy, motion, walkthrough and screenshot-review guides in pawstack wording; audit mode is the default for pages without a token file, playwright pinned exactly, output beside the gate, fixtures rewritten to use local CSS | The eight themes, `primitives.css`, components and archetypes (ui-sdk owns behaviour, impeccable the look), `check-theme.mjs`, polish.md and the build-a-page flow |
| `skills/first-principles` (SKILL.md) | `skills/first-principles` | Goal without a solution, beliefs split into checked facts and assumptions with pawstack evidence labels, five questions on the load-bearing assumptions, priced parts, three options, cheapest disproof; owner questions go through the ask ladder | `AskUserQuestion` and slash-command arguments |
| `skills/hillclimb/references/perf-targets.md` (and its pointer line in `skills/hillclimb/SKILL.md`) | `skills/go-faster` | User-perceived latency targets at p99 and worst case (input response, frame budget, cold start, layout shift, hidden waits, incremental work, bursty input, scale, idle), measuring method, statistical before/after, regression check | The fixed 10-100x speed-up goal (the brief sets the bar) and the slash-command framing |
| `skills/prune` (SKILL.md) | `skills/prune-dead`, `skills/prune-complexity`, `skills/prune-tests` | Merged into one manual-only skill with three modes: reachability-based dead-code removal, behaviour-preserving complexity cuts, and a full mutant-by-test kill matrix solved as a weighted set cover; behaviour pinned first, before/after tables, every deletion on a branch, an owner go per `tests` run | Fixed cut targets (at least 15%, 3-10x, 10x) |
| `skills/review/references/finder-angles.md` (and its pointer in `skills/review/SKILL.md`) | `skills/review-like-cc` (ideas only) | The idea of named finder angles, a confirmed/plausible/refuted verify step, a gap sweep and trust rules for in-repo review guides, written fresh in pawstack wording; pawstack keeps "a finding counts only with a run that shows it". No upstream text is used, so no notice ships with `review` | All text: the upstream skill states that its recipe files reproduce another vendor's proprietary review prompt, which this MIT grant cannot cover; recall-first targets |

Not adapted: `ambition`, `go-better` and `create-skill`.

### Licence text

```
MIT License

Copyright (c) 2026 sorrycc

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
