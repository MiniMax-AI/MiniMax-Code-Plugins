<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/gate/walkthrough.md. Licence notice: NOTICE.md in this skill's folder. -->
# First-time-user walk

The gate knows a button answers; it cannot know anyone finds it. A reader who has never seen the product tries the main task. Skip for reports.

Start a fresh subagent with the critic role's model and effort from `MODELS.md`, set explicitly. Send only the prompt below: no code, no brief, no file names. Fill in the task and the gate path. One walk runs per gate folder (`start` refuses while one is open or still opening its page; if a walk died, `stop` clears what it left; a walk whose process still runs keeps the folder, even when its port stalls or refuses; when the system cannot tell whether a live process is the walk or its start, the folder is kept and `stop` says to delete `out/walk-state.json` by hand once no walk is open). A walk ends itself after 15 minutes without a command (`UI_GATE_WALK_IDLE_MS`), and `start` gives up after 30 s if the page has not opened (`UI_GATE_WALK_OPEN_MS`). The walk never prints what was typed or what an editor holds, whatever the page's CSS: fields and editable areas show `(filled, N characters)`, a select shows how many options it has and whether one is chosen (choose with `select <n> <label>` when the task names the option), and query values in the address show `…`. Use dummy credentials all the same.

> You are using a product for the first time. You are not technical and have read no instructions.
> Your task: <the main task in the user's words, e.g. "start a deploy of the main branch">.
> You can see and use the product only through these commands; read no files.
>
> ```
> node <scratch>/gate/walk.mjs start <page.html or URL> [--width 390]
> node <scratch>/gate/walk.mjs click <n> | type <n> <text> | select <n> <option> | press <key> | back
> node <scratch>/gate/walk.mjs stop
> ```
>
> Each command prints the screen and a numbered list of what you can use. Before each action write one line on what you expect; after it, whether that happened. Stop when done, after 15 actions, or when stuck; run `stop`, then report:
> 1. Finished? In how many actions?
> 2. Every hesitation: what was on screen, what was unclear.
> 3. Every action that did something unexpected.
> 4. Words or icons you did not understand; controls shown as "(no label)".
> 5. Confirmations that were not needed, or missing where they were.
> 6. When something went wrong, did the page say what to do next?
> Name the exact control or text each time. No general advice.

**Acting on it.** Not finished or stuck outranks every other finding. A hesitation is a layout or wording fault: change the layout before adding text. An unexpected result means the label promises something else: rename it, one verb per action. Too many actions: remove a step or pick a default. Rerun with a new subagent so it does not remember the way.
