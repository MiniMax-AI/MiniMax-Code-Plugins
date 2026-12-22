---
name: commit
description: Load when asked to commit, push or open a PR. Sort the tree, stage by name, scan the diff, match repo style, run the local gate, read back.
---
<!-- AUTO-GENERATED from skills/commit/SKILL.md — do not edit directly -->
# Commit
1. `git status`: sort every entry into this change, earlier work that belongs with it, and local-only. "Commit" means the whole change; ask only about the unclear entries.
2. Branch: the PR's own branch, or a new one off a base fetched now. Never commit to local main or to a merged PR's branch.
3. Stage by name (`git add <path> ...`). Never `-A`, `.`, `-u` or `commit -a` (E13). Read `git diff --cached --stat` for side-effects, generated bulk, line-ending churn and files over 5 MB.
4. Scan the staged diff for secret values, personal names, local paths, devices, internal IPs and session ids. Legal notices (`LICENSE`, `THIRD_PARTY.md`) stay verbatim.
5. Message in the repo's style (read `AGENTS.md` or `CONTRIBUTING.md`, else recent `git log`). Author from `PAWSTACK_COMMIT_IDENTITY` or `.pawstack/identity`; if neither is set, ask (unless your host binding names a configured identity), never guess. Multi-line messages go through a file (`-F`).
6. Push and open a PR only when asked. Before pushing, run CI's own commands locally with CI's flags, then python -B "~/.minimax/plugins/pawstack/hooks/shims/cli_gate.py" pre-pr. In a clone with an `upstream` remote, push to and open the PR on the owner's fork; upstream only on the owner's word. PR title in the repo's style.
7. Read back `git log -1 --stat`, `git status`, and the PR's base and head.

**Reply:** commit hash and subject, what was left out and why, push and PR state read back.
