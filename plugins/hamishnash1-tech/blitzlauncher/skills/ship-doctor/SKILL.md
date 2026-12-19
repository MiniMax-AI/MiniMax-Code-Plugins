---
name: ship-doctor
description: Diagnose a project that will not ship - redacted diagnostics, tool sign-in state, the failing checklist items and the reason a step failed. Use when something is broken, a deploy fails, a build will not compile, the user asks why a step did not work, or before reporting a problem to someone else.
---

# Ship doctor

Find out why shipping stopped, and say it in a way the owner can act on.

## Standing rules

1. **The report is redacted by construction.** Every value that looks like a
   credential is replaced before the report is built. You can paste the output
   into a chat, a bug report or a public thread without editing it. Do not
   un-redact it, and do not go looking for the original values.
2. **Diagnose before you suggest.** Run the report, read the failure, then
   propose the fix. A list of plausible causes is not a diagnosis.
3. **Do not "fix" by removing the check.** If a security check is failing
   because a secret is committed, untracking the file is not the whole job -
   the credential has to be rotated.

## The report

Call `blitzlauncher_report`. It returns:

- the project, directory, Node version and platform;
- the git branch and remote, if it is a repository;
- the detected surfaces;
- **every relevant tool** - installed or not, signed in or not;
- the score and what is outstanding;
- the human steps still waiting;
- what is live.

The tool table is usually the whole answer. A deploy that fails because
`vercel` is not signed in shows up there in one line.

## Common failures and what they mean

**"no host CLI is signed in"** - the CLIs are installed but nobody has logged
in. `vercel login`, `wrangler login`, `stripe login`, `supabase login`. These
open a browser and need the owner.

**"the app is not a git repository"** or a step that expects git fails -
the project is not under version control, or it has no commits. Several checks
depend on git to know what is tracked.

**"npm audit could not run"** - the audit needs the network. It is not a
finding, it is an absence of a finding. Do not report it as a clean bill of
health.

**A build fails** - the step output carries the compiler's own error lines.
Quote them. Do not paraphrase "something went wrong in the build"; the owner
needs `error: cannot find symbol` or the Gradle "what went wrong" block.

**A step says "needs a human"** - it is not broken. It is legal, financial or
irreversible: a store account, a payment account, a domain, an app review.
Hand it over with the URL.

**A step says "unknown"** - Blitzlauncher could not tell. Say that it could not
tell, and name the check that was inconclusive, rather than guessing either
way.

## After the diagnosis

1. Fix what is fixable, then re-run the step and show the result.
2. For anything that needs the owner, give the exact command or URL and the
   one sentence of why it has to be them.
3. Update the dashboard so the score reflects reality.

If the same step fails twice for the same reason, stop retrying it. Report
that it is blocked, with the error, and move to the next thing that can move.
