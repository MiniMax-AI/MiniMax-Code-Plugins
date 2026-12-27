---
name: mission-control
description: Show where a project stands - readiness score, what is live, what is missing, what is waiting on a human, and a Mission Control dashboard for every project at once. Use when the user asks where a project is, what is left, for a status, a progress report, a dashboard, a score, or what they need to do next.
---

# Mission Control

One view of every project Blitzlauncher has touched. State lives in
`.blitzlauncher/state.json` inside each project, so this works across a whole
workspace rather than only the current folder.

## Standing rules

1. **Report what is actually true.** A step that was never run is not done. A
   step that failed is not done. Do not round a score up because it feels
   nearly there.
2. **The score is a summary, not a verdict.** It counts checks that are done.
   A manual step that is genuinely blocked on a human still counts against the
   score - say so when the score is low for that reason.
3. **Never print a secret** while summarising a project.

## The view

Call `blitzlauncher_status` for the project. It gives you:

- the **score** - `done` out of `total` checks;
- the **surfaces** - what was detected, and with which framework;
- **live** - every deployment with its URL;
- **waiting on a human** - how many steps need the owner.

Call `blitzlauncher_needs` for the outstanding work, and `blitzlauncher_plan` when the
user wants the full checklist grouped by area.

## Writing the summary

Lead with the outcome, then the detail:

```
fernvale - 62% ready (16/26 checks)

Live
  https://fernvale.vercel.app

Done
  Hosting on Vercel, production deployed, CI on every push, .env.example written

Still open
  - Custom domain (needs a registrar and a DNS record)
  - Privacy policy (written, still needs your contact address)

Waiting on you
  - Apple Developer Program enrolment - https://developer.apple.com/programs/enroll/
  - Stripe account - a KYC-checked legal entity, only you can create it
```

Keep it to what the owner can act on. "Still open" is the useful section;
"still open" is the same thing in fewer words.

## The dashboard

Call `blitzlauncher_dashboard` to write `.blitzlauncher/dashboard.html` - a single
self-contained file with a score ring, every checklist item grouped by area,
the live URLs and the human steps. It works offline and needs no build step, so
the owner can open it directly, email it, or drop it on any static host.

Refresh it after any run of `blitzlauncher_run`, so it never lies.

## Across several projects

When the user asks about several projects at once, walk the workspace for
`.blitzlauncher/state.json` directories and call `blitzlauncher_status` for each. Do
not load one project's state into another's report - they are separate files
with separate histories.

## When a score will not move

Some steps are permanently blocked on the owner: a store account, a domain, a
KYC-checked payment account, an app review. Say which ones those are, and
offer the next thing that *can* move. A stalled score is usually waiting on
someone to click a button in someone else's dashboard.
