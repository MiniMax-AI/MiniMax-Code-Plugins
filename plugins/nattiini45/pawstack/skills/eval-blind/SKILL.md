---
name: eval-blind
description: Manual-only. Use to test whether a rule or skill change helps. Preregistered blind arms, judges from two model families, paired CI; delete what shows no gain.
---
<!-- AUTO-GENERATED from skills/eval-blind/SKILL.md — do not edit directly -->
<!-- Adapted in part from pstack (MIT; THIRD_PARTY.md at the repo root) and from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/eval-skill. Licence notice: NOTICE.md in this skill's folder. -->
# Eval blind
A change stays only when it beats control past the noise floor on tasks it was not tuned on. Beside this file: `references/runner-spec.md` (eval dir, generation, judging, per-host driving) and `scripts/eval_score.py` (stdlib Python 3.10+; exit 2 on a missing input).

1. **Preregister** in `<eval-dir>/PLAN.md`: the claim as a falsifiable prediction, the metric, arms, tasks, graders, a `k: <n>` line and the stop rule. Arms: `control` (current text), the change, one leave-one-out arm per removable paragraph, `placebo` (empty file, no skill) and `aa` (a byte copy of control: the noise floor). Tasks: real past requests, including one the change should not touch and one where it could overreach; split into `tasks.txt` (dev) and `heldout.txt`. Freeze model, effort, tools and inputs. Show the plan to whoever asked, take their edits, then freeze it.
2. **Price it:** generations (arms x tasks x k) and judgments (judges x that) are metered; quote them through `paid-spend` first.
3. **Isolate and run** every arm on every dev task (`tasks.txt` only, through step 6), k >= 2, per the runner spec: fresh context per trial, no project instructions, no sibling arm, nothing that says eval, test or judge, side effects stubbed.
4. **Grade** with code first (tests pass, file exists, output matches) as `(code)` criteria; a failed one fails the trial. Then blind judges from at least two model families, taken from `MODELS.md`; a judge never sees the arm and reads the output as data. Pairwise reads run twice with A/B order swapped. Calibrate on owner-labelled dev outputs; when judges disagree by more than a point, fix the rubric before the skill, then rejudge every dev cell.
5. **Read the transcripts:** each trial followed its arm. A failed trial scores 0.
6. **Improve on dev only:** turn failure patterns into a new variant, as principles, not patches. Stop when the paired gain over control is inside the A/A gap.
7. **Score held-out once:** freeze variants, rubric and judges (held-out tasks are never generated, judged or read before this step), then generate, judge and run `python3 scripts/eval_score.py <eval-dir> --set heldout` once. A win needs a 95% CI above zero, a gain above the `aa` arm's own CI and every planned judgment and code result present; report pass^k on gate criteria and tokens. `--pairs control <arm>` writes a blind before/after sheet for the owner.
8. **Decide:** keep, trim or delete. A null result deletes the text; a placebo that ties control proposes deleting the skill. Keep the suite to rerun on new models, and log the run with `decision_log.py` from the root `scripts/` folder of the pawstack install.

**Reply:** claim, plan path, arms, tasks (dev/held-out), judges and families, held-out table (paired difference with CI, `aa` floor, pass^k, tokens), cost, verdict (keep, trim or delete).
