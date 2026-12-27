---
name: agents-md-refine
description: Manual-only. Use to keep a repo's AGENTS.md true and lean. Lint it, fix dead lines, add only facts proven by run, one in one out, land as a small diff.
---
<!-- AUTO-GENERATED from skills/agents-md-refine/SKILL.md — do not edit directly -->
# AGENTS.md refine
1. Scope: the repo's own `AGENTS.md` (or `CLAUDE.md`/`GEMINI.md`) and nested copies. Never touch the `PAWSTACK:START`/`END` block, owner rulings, `OWNER.md`/`DECISIONS.md`, or lines ending `<!-- keep -->`.
2. Run the gate's `agents-md` subcommand (python -B "~/.minimax/plugins/pawstack/hooks/shims/cli_gate.py" pre-pr, with `pre-pr` swapped for `agents-md`). It lists every E27 finding: dead path, dead command, duplicate, budget (4 KB target, 8 KB cap outside the block), leak, markers.
3. Fix each finding: correct the line when a run shows the right path or command, else delete it. Tighten wording without changing meaning.
4. Add a line only when this work proved it by run (command ran and output was read, or the file exists at HEAD), it will hold in six months, and it happened twice or the owner said it. Prefer lines that name a path or command, so the lint can expire them later. Drop SHAs, versions, counts and dates.
5. Over the 4 KB target, every addition removes at least as many bytes. A line that was broken twice becomes a check, test or skill instead, and the prose goes.
6. Scrub: no person or device names, home paths, internal hosts or IPs, private URLs, session or thread ids. The file may be public.
7. Landing: a fix for a finding the current branch introduced rides in that branch's PR; older rot and new facts (and each weekly sweep) go out as one small docs PR per repo that waits for the owner's merge; on repos with `protect-rules`, put the diff in the report instead.
8. Re-run the subcommand; it must show no new findings and no fail.

**Reply:** findings fixed, lines added or removed with their evidence, bytes before and after, where it landed.
