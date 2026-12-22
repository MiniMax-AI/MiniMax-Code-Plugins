# Licence notice

Parts of this skill (marked "sorrycc/skills (MIT)" in each file) are adapted from sorrycc/skills, github.com/sorrycc/skills at commit 46dcafce7ec7a8a0ba3524a4647b370661a09465, folder skills/eval-skill. Adapted under the MIT License below: the method in `SKILL.md` (from upstream SKILL.md), `references/runner-spec.md` (rewritten from upstream `run.sh` as a host-neutral spec; no shell code kept) and `scripts/eval_score.py` (from upstream `score.py`; modified: explicit UTF-8 on every read, write and stdout, exit 2 on a missing eval dir, rubric, task file, judge list or control arm, at least two judge model families with no default judge, out-of-range judge scores treated as missing, judge replies decoded as whole JSON, the noise floor taken from the A/A arm's confidence interval, no win without an A/A arm or while a planned judgment is missing, a conservative t value past 30 degrees of freedom, k read from PLAN.md so every planned trial is scored, arms read from variants/ so an arm with no outputs still shows, empty replies and missing trials scored as failed, no win while any planned judgment is missing, no noise floor while an A/A trial never ran and no win while a control trial never ran, unknown arguments refused, tokens shown as n/a when a reply has no integer token count, judge disagreement printed with the right judge names, colliding judge ids refused, a seeded pairs sheet, judge replies that repeat a field treated as malformed, a CI above zero with no noise floor never called a tie, token sidecars checked before reading, `(code)` criteria read from per-cell result files and enforced as gates, cells awaiting a code result left out of scores and the noise floor, token counts past 12 digits shown as n/a, a failed code check scored 0 before any judge replies, no noise floor while an aa or control trial, judgment or code result is missing, nesting too deep to parse treated as malformed, arm names starting with '-' refused, table columns always space-separated, a non-empty placebo (even after empty frontmatter) refused, t critical values rounded upward, pairs.md and pairs-key written under out/<set>/, a non-UTF-8 reply or variant refused). The upstream LICENSE file follows verbatim.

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
