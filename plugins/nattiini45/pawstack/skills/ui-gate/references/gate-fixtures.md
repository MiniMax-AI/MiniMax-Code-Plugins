<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/gate/fixtures/tokens.css, fixtures/base.css, fixtures/clean.html, fixtures/app.html, fixtures/bad.html, fixtures/plain.html, fixtures/DESIGN.md, plus pawstack's own fixtures/shift.html, fixtures/remove.html, fixtures/twins.html, fixtures/inline.html, fixtures/imported.html, fixtures/xorigin.html, fixtures/ignore.html, fixtures/scope.html, fixtures/split.html, fixtures/pinned.html, fixtures/loadfirst.html, fixtures/retry.html, fixtures/escape.html, fixtures/motion.html, fixtures/reduced.css, fixtures/login.html, fixtures/retitle.html, fixtures/proto.html, fixtures/toolbar.html, fixtures/urlbar.html, fixtures/tworoots.html, fixtures/fieldset.html, fixtures/contents.html, fixtures/urlbadge.html, fixtures/shared.html, fixtures/delayed.html, fixtures/footer.html, fixtures/nested.html, fixtures/nofilled.html, fixtures/twoviews.html, fixtures/urlplain.html, fixtures/responsive.html, fixtures/twotext.html, fixtures/urlretry.html, fixtures/urlheading.html, fixtures/sharedhead.html, fixtures/urlcount.html, fixtures/alonetext.html, fixtures/iconretry.html, fixtures/imgretry.html, fixtures/explain.html, fixtures/labelimg.html, fixtures/hiddenalt.html, fixtures/nestedref.html, fixtures/visref.html, fixtures/urlaside.html, fixtures/veiled.html, fixtures/collapsed.html, fixtures/wide.html. Changes: clean.html, app.html and bad.html link fixture-local tokens.css and base.css (pawstack's own CSS, written fresh) instead of the upstream themes and primitives.css; Google Fonts links removed so the self-test runs offline on system fonts; app.html drops data-tip; bad.html's sample person name is replaced with a made-up one; plain.html's title is reworded for the audit default; DESIGN.md unchanged. tokens.css, base.css, shift.html (a header link hidden in one state), remove.html (a header link removed in one state), twins.html (two same-named header links, the first hidden in one state), ignore.html (a link styled as a button beside a real button), scope.html (a title that moves outside .exception in one state and sits inside it in another), imported.html (tokens through @import), split.html (one off-token colour in two ignored places), pinned.html (a data-stable title), loadfirst.html (opens in loading), retry.html (retry hidden on phones), escape.html (a state named with ../), motion.html with reduced.css (reduced motion in an import), login.html (password, text, editable, wrapped-editor, CSS-forced draft, preselected select and GET-form fields for the walk), urlbar.html (a ?state= error beside a Settings toolbar), tworoots.html (an error view beside another view's button), fieldset.html (a retry in a disabled fieldset), contents.html (a display: contents error block with a retry), urlbadge.html (a ?state= error whose toolbar label changes), shared.html (a toolbar block shared by filled and error), delayed.html (a button that appears above Save after a second), footer.html (a retry in the error block's own footer), nested.html (a nested view inside the error block), nofilled.html (no filled state, a toolbar block shared by loading and error), twoviews.html (two views in error, one with a retry), urlplain.html (a ?state= page with a Settings button in a plain div), responsive.html (a desktop and a phone view, one hidden at each width), twotext.html (two views in error, only one saying what failed, the other keeping its heading), urlretry.html (a ?state= page whose error adds a retry), urlheading.html (a ?state= error with a retry alone under a heading shown on every view), sharedhead.html (no filled view; a heading in a block shared by loading and error), urlcount.html (a ?state= page whose Inbox button outside the chrome loses its count), alonetext.html (no filled view; an explanation nested in a loading/error wrapper, and a view with only a loading block), iconretry.html (a ?state= page whose icon-only Settings becomes an icon-only Retry), imgretry.html (the same with image-only buttons told apart by alt text), explain.html (a heading in a loading/error block beside a filled view, a nested explanation, a retry labelled by a sibling span, a switch labelled by a span, a listbox labelled by a span, one with a fallback role list, a splitter labelled by a span, one taking focus only by script, a focusable native rule), labelimg.html (an empty button labelled by an image whose alt turns from Settings to Retry), hiddenalt.html (an Open button whose hidden image's alt changes), nestedref.html (an empty button whose hidden label holds a nested hidden image), visref.html (a Settings label made visible inside a hidden wrapper gains a hidden Retry image), urlaside.html (a ?state= error adding links only in a roled aside and footer), veiled.html (a label's visible text under an invisible wrapper turns from Settings to Retry), collapsed.html (a visibility: collapse label turns from Settings to Retry), retitle.html (a title retitled without data-stable), proto.html (a state named __proto__), toolbar.html (an error state beside a toolbar), wide.html (wide rows in and outside an ignored block), inline.html (tokens only inline on <html>) and xorigin.html (token CSS from another origin) are pawstack's own files. Also pawstack's own: navtab.html (a link-backed tab that navigates), tabselected.html (the selected tab does nothing while an inactive tab ignores clicks), twoviewstate.html (two views, only one declaring error), twoviewerror.html (two error views, one marked .readonly), phoneview.html (a view mounted only on phone loads), pushstate.html (a history-updating dialog that ignores Escape), opacity.html (translucent paragraph, translucent wrapper, and translucent dark card), treeitem.html (a selected expandable treeitem with no click handler), ignoreorder.html (ignored-first and unignored-second BAN, R17, and R18 pairs), and movedaction.html (a filled-view action moved into error, a data-recovery override, and a nested view's button). Licence notice: NOTICE.md in this skill's folder. -->
# Gate fixtures

Pages the self-test runs: `clean.html` (landing) and `app.html` (app with six view states, a popover menu and a dialog) must pass with zero errors; `bad.html` must trip every rule id in `test.mjs`; `plain.html` has no token file and is read in audit mode. `tokens.css` and `base.css` exist only for these pages; they are not a theme to ship.

Unpack into a scratch folder, never into the project (SKILL.md step 1):

```
python3 scripts/embedded_files.py check references/*.md
python3 scripts/embedded_files.py extract references/gate-*.md --out <scratch>
```

## gate/fixtures/tokens.css

<!-- embedded-file: gate/fixtures/tokens.css sha256=b7ddca59a258c0cc3f9b4bc32227620c163aeec0f7a856a857b2251fbec7d9d6 -->
```css
/* Fixture tokens for the ui-gate self-test (pawstack's own values, not a theme to ship).
   Names follow what rules.mjs recognises: --bg, --space-*, --fs-*, --radius-*, --dur-*, --ease-*, --font-*. */
:root {
  color-scheme: light dark;
  --bg: #f7f7f5;
  --surface: #ffffff;
  --surface-2: #ececea;
  --text: #1b1c1e;
  --text-muted: #5b5e63;
  --border: #d3d4d0;
  --accent: #1f5fbf;
  --accent-hover: #194f9f;
  --accent-contrast: #ffffff;
  --link: #1f5fbf;
  --success: #16703a;
  --success-subtle: #def3e4;
  --warning: #85560a;
  --warning-subtle: #fbf0d6;
  --danger: #b4232c;
  --danger-subtle: #fbe4e3;
  --info: #1d5fa8;
  --info-subtle: #e0ecf8;
  --focus: #1f5fbf;

  --font-display: system-ui, sans-serif;
  --font-body: system-ui, sans-serif;
  --font-mono: ui-monospace, monospace;
  --fs-xs: 0.75rem;
  --fs-sm: 0.875rem;
  --fs-base: 1rem;
  --fs-lg: 1.125rem;
  --fs-xl: 1.25rem;
  --fs-2xl: 1.5rem;
  --fs-3xl: 1.875rem;
  --fs-4xl: 2.25rem;
  --measure: 68ch;

  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 0.75rem;
  --space-4: 1rem;
  --space-5: 1.25rem;
  --space-6: 1.5rem;
  --space-7: 2rem;
  --space-8: 3rem;
  --space-9: 4rem;

  --control-h: 2.75rem;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 10px;
  --radius-full: 9999px;
  --shadow-float: 0 8px 24px rgb(20 20 20 / 0.14);

  --dur-fast: 120ms;
  --dur-base: 200ms;
  --dur-slow: 300ms;
  --ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #121315;
    --surface: #1b1d20;
    --surface-2: #26292d;
    --text: #ececea;
    --text-muted: #a3a6ab;
    --border: #3a3d42;
    --accent: #7eaaf0;
    --accent-hover: #9bbdf4;
    --accent-contrast: #121315;
    --link: #7eaaf0;
    --success: #6fcf8e;
    --success-subtle: #173322;
    --warning: #e0b25c;
    --warning-subtle: #332712;
    --danger: #f08a8f;
    --danger-subtle: #3a1a1c;
    --info: #7fb2ea;
    --info-subtle: #16283b;
    --focus: #7eaaf0;
  }
}
```

## gate/fixtures/base.css

<!-- embedded-file: gate/fixtures/base.css sha256=96d182b15cdfb22d9dc7b500c4351e6d133eceebb0812b17023254024c1ef40b -->
```css
/* Fixture components for the ui-gate self-test: just enough layout for clean.html and app.html.
   pawstack's own CSS; in a real project ui-sdk owns component behaviour and the project owns the look. */
*, *::before, *::after { box-sizing: border-box; }
html { scrollbar-gutter: stable; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--font-body); font-size: var(--fs-base); line-height: 1.5; }
h1, h2, h3, p, ul, ol, figure { margin: 0; }
h1, h2, h3 { font-family: var(--font-display); line-height: 1.2; font-weight: 600; }
h1 { font-size: var(--fs-4xl); }
h2 { font-size: var(--fs-2xl); }
h3 { font-size: var(--fs-lg); }
code { font-family: var(--font-mono); font-size: var(--fs-sm); }
a { color: var(--link); }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.container { width: min(72rem, 100%); margin-inline: auto; padding-inline: var(--space-4); }
.section { padding-block: var(--space-8); }
.stack { display: flex; flex-direction: column; gap: var(--space-4); }
.stack-sm { display: flex; flex-direction: column; gap: var(--space-2); }
.cluster { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); }
.split { display: grid; gap: var(--space-7); }
@media (min-width: 48rem) { .split { grid-template-columns: 1fr 1fr; align-items: center; } }
.lead { font-size: var(--fs-lg); max-width: var(--measure); }
.muted { color: var(--text-muted); }
.prose { max-width: var(--measure); }

.nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3); padding-block: var(--space-2); }
.nav ul { display: flex; flex-wrap: wrap; gap: var(--space-1); list-style: none; padding: 0; }
.nav a { display: inline-flex; align-items: center; min-height: var(--control-h); padding-inline: var(--space-2); color: var(--text); text-decoration: none; }
.nav a:hover { color: var(--link); }
.footer { border-top: 1px solid var(--border); padding-block: var(--space-6); color: var(--text-muted); }

.btn, .icon-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2);
  min-height: var(--control-h); padding: 0 var(--space-4); border: 1px solid var(--border); border-radius: var(--radius-md);
  background: var(--surface); color: var(--text); font: inherit; font-weight: 600; text-decoration: none; cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}
.icon-btn { width: var(--control-h); padding: 0; }
.btn:hover, .icon-btn:hover { background: var(--surface-2); }
.btn:active, .icon-btn:active { transform: scale(0.97); }
.btn-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast); }
.btn-primary:hover { background: var(--accent-hover); }

.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: var(--space-6); }
.field { display: flex; flex-direction: column; gap: var(--space-1); }
.field label { font-weight: 600; }
.hint { color: var(--text-muted); font-size: var(--fs-sm); }
.input { min-height: var(--control-h); padding: 0 var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font: inherit; }
.check { display: inline-flex; align-items: center; gap: var(--space-2); min-height: var(--control-h); cursor: pointer; }
.check input { margin: 0; width: var(--space-5); height: var(--space-5); accent-color: var(--accent); }

.table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); }
.table { width: 100%; border-collapse: collapse; }
.table th, .table td { padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--border); text-align: left; }
.table th { font-size: var(--fs-sm); color: var(--text-muted); font-weight: 600; }
.table tbody tr:last-child td { border-bottom: 0; }
.table .num { text-align: right; font-variant-numeric: tabular-nums; }

.badge { display: inline-block; padding: 0 var(--space-2); border-radius: var(--radius-full); font-size: var(--fs-sm); font-weight: 600; }
.badge-success { background: var(--success-subtle); color: var(--success); }
.badge-info { background: var(--info-subtle); color: var(--info); }
.badge-danger { background: var(--danger-subtle); color: var(--danger); }
.alert { padding: var(--space-4); border: 1px solid var(--border); border-radius: var(--radius-lg); }
.alert-danger { background: var(--danger-subtle); color: var(--text); }
.alert-warning { background: var(--warning-subtle); color: var(--text); }
.empty { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-4); padding: var(--space-8) var(--space-6); border: 1px dashed var(--border); border-radius: var(--radius-lg); }
.skeleton { display: block; border-radius: var(--radius-sm); background: var(--surface-2); }

[data-state="filled"] > [data-when]:not([data-when~="filled"]),
[data-state="loading"] > [data-when]:not([data-when~="loading"]),
[data-state="empty"] > [data-when]:not([data-when~="empty"]),
[data-state="error"] > [data-when]:not([data-when~="error"]),
[data-state="denied"] > [data-when]:not([data-when~="denied"]),
[data-state="offline"] > [data-when]:not([data-when~="offline"]),
[data-state="partial"] > [data-when]:not([data-when~="partial"]) { display: none; }

.menu, .dialog { border: 1px solid var(--border); background: var(--surface); color: var(--text); box-shadow: var(--shadow-float); border-radius: var(--radius-md); }
.menu { margin: var(--space-1) 0 0; padding: var(--space-1); inset: auto; position-area: block-end span-inline-start; min-width: 12rem;
  opacity: 0; translate: 0 calc(-1 * var(--space-1));
  transition: opacity var(--dur-fast) var(--ease-out), translate var(--dur-fast) var(--ease-out), display var(--dur-fast) allow-discrete, overlay var(--dur-fast) allow-discrete; }
.menu:popover-open { opacity: 1; translate: 0 0; transition-duration: var(--dur-base); }
@starting-style { .menu:popover-open { opacity: 0; translate: 0 calc(-1 * var(--space-1)); } }
.menu-item { display: flex; width: 100%; min-height: var(--control-h); align-items: center; padding: 0 var(--space-3); border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.menu-item:hover, .menu-item:focus-visible { background: var(--surface-2); }
.dialog { width: min(30rem, 100% - 2 * var(--space-4)); padding: var(--space-6); border-radius: var(--radius-lg);
  opacity: 0; transition: opacity var(--dur-fast) var(--ease-out), display var(--dur-fast) allow-discrete, overlay var(--dur-fast) allow-discrete; }
.dialog[open] { opacity: 1; transition-duration: var(--dur-base); }
@starting-style { .dialog[open] { opacity: 0; } }
.dialog::backdrop { background: rgb(20 20 20 / 0.4); }
input.switch { appearance: none; width: var(--space-8); height: var(--space-6); border-radius: var(--radius-full); background: var(--border); position: relative; cursor: pointer; }
input.switch::before { content: ""; position: absolute; inset: var(--space-1) auto auto var(--space-1); width: var(--space-4); height: var(--space-4); border-radius: var(--radius-full); background: var(--surface); transition: translate var(--dur-fast) var(--ease-out); }
input.switch:checked { background: var(--accent); }
input.switch:checked::before { translate: var(--space-6) 0; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-property: opacity, color, background-color, border-color !important; }
  .btn:active, .icon-btn:active { transform: none; }
}
```

## gate/fixtures/clean.html

<!-- embedded-file: gate/fixtures/clean.html sha256=7977fc5355d50cfb9e85404486a66ea73d618d370287d1122fc6dae863582676 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Hearth Roasters</title>
  <link rel="stylesheet" href="./tokens.css">
  <link rel="stylesheet" href="./base.css">
  <style>
    .hero { padding-block: var(--space-8) var(--space-7); }
    .hero h1 { max-width: 14ch; }
    .photo { aspect-ratio: 4 / 3; border-radius: var(--radius-lg); background: var(--surface-2); display: grid; place-items: center; color: var(--text-muted); }
    .steps { counter-reset: step; list-style: none; padding: 0; display: grid; gap: var(--space-5); }
    .steps li { display: grid; grid-template-columns: var(--space-7) 1fr; gap: var(--space-4); }
    .steps li::before { counter-increment: step; content: counter(step); font-family: var(--font-display); font-size: var(--fs-2xl); color: var(--accent); }
    details { border-bottom: 1px solid var(--border); padding-block: var(--space-4); }
    summary { cursor: pointer; font-weight: 600; min-height: var(--control-h); display: flex; align-items: center; }
  </style>
</head>
<body>
  <header class="container nav">
    <a href="./clean.html"><strong>Hearth Roasters</strong></a>
    <ul>
      <li><a href="#beans">Beans</a></li>
      <li><a href="#plans">Plans</a></li>
      <li><a href="#faq">FAQ</a></li>
    </ul>
  </header>

  <main>
    <section class="container hero split">
      <div class="stack">
        <h1>Coffee roasted on Tuesday, at your door by Friday.</h1>
        <p class="lead">We roast small batches in Leeds and ship them the same week. Pick a plan, pause whenever you like.</p>
        <div class="cluster">
          <a class="btn btn-primary" href="#plans">See plans</a>
          <a class="btn" href="#beans">This month's beans</a>
        </div>
      </div>
      <div class="photo" role="img" aria-label="Roaster at work">Photo: the roaster at work</div>
    </section>

    <section id="beans" class="container section">
      <div class="split">
        <div class="stack">
          <h2>How a bag gets to you</h2>
          <p class="muted">No warehouse, no shelf time.</p>
        </div>
        <ol class="steps">
          <li><div class="stack-sm"><h3>We buy green beans directly</h3><p class="muted">From four farms we have worked with for six years.</p></div></li>
          <li><div class="stack-sm"><h3>We roast on Tuesday</h3><p class="muted">Light to medium, rested for two days before packing.</p></div></li>
          <li><div class="stack-sm"><h3>Royal Mail on Wednesday</h3><p class="muted">Letterbox-sized bags, so nobody has to be home.</p></div></li>
        </ol>
      </div>
    </section>

    <section id="plans" class="container section stack">
      <h2>Plans</h2>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Plan</th><th class="num">Bags / month</th><th class="num">Price</th></tr></thead>
          <tbody>
            <tr><td>Solo</td><td class="num">2</td><td class="num">£18.00</td></tr>
            <tr><td>Household</td><td class="num">4</td><td class="num">£32.00</td></tr>
            <tr><td>Office</td><td class="num">10</td><td class="num">£70.00</td></tr>
          </tbody>
        </table>
      </div>
      <form class="card stack" action="./clean.html">
        <h3>Start with one bag</h3>
        <div class="field">
          <label for="email">Email</label>
          <input class="input" id="email" type="email" required>
          <span class="hint">We send one email per roast.</span>
        </div>
        <label class="check"><input type="checkbox" checked> Whole beans</label>
        <div><button class="btn btn-primary" type="submit">Order a bag</button></div>
      </form>
    </section>

    <section id="faq" class="container section">
      <div class="prose">
        <h2>Questions</h2>
        <details><summary>Can I skip a month?</summary><p class="muted">Yes. Skip from your account page up to Monday night before the roast.</p></details>
        <details><summary>Do you ship outside the UK?</summary><p class="muted">Not yet. We are working on Ireland first.</p></details>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="container cluster">
      <span>© 2026 Hearth Roasters, Leeds</span>
      <a href="mailto:hello@example.com">hello@example.com</a>
    </div>
  </footer>
</body>
</html>
```

## gate/fixtures/app.html

<!-- embedded-file: gate/fixtures/app.html sha256=6480981e3e3bdd7182bc3b7801cead91eb70f23edf741b0f0855b494a6b6f2b9 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Deploys — Harbor</title>
  <link rel="stylesheet" href="./tokens.css">
  <link rel="stylesheet" href="./base.css">
  <style>
    .page-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-4); }
    .skeleton-row { height: var(--space-7); }
    .dialog-actions { display: flex; justify-content: flex-end; gap: var(--space-3); }
  </style>
</head>
<body>
  <header class="container nav">
    <a href="./app.html"><strong>Harbor</strong></a>
    <ul>
      <li><a href="./app.html">Deploys</a></li>
      <li><a href="./app.html#logs">Logs</a></li>
      <li><a href="./app.html#team">Team</a></li>
    </ul>
  </header>

  <main class="container section stack">
    <div class="page-head">
      <h1>Deploys</h1>
      <div class="cluster" role="toolbar" aria-label="Deploy actions">
        <button class="icon-btn" aria-label="Refresh">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>
        </button>
        <button class="btn" popovertarget="env-menu">Environment</button>
        <div id="env-menu" popover class="menu">
          <button class="menu-item">Production</button>
          <button class="menu-item">Staging</button>
          <button class="menu-item">Preview</button>
        </div>
        <button class="btn btn-primary" command="show-modal" commandfor="new-deploy">New deploy</button>
      </div>
    </div>

    <section class="stack" data-states="filled loading empty error denied offline" data-state="filled">
      <div class="table-wrap" data-when="filled offline">
        <table class="table">
          <thead><tr><th>Commit</th><th>Branch</th><th>Status</th><th class="num">Duration (s)</th><th>Started</th></tr></thead>
          <tbody>
            <tr><td>Fix retry on 502</td><td><code>main</code></td><td><span class="badge badge-success">Live</span></td><td class="num">42</td><td>3 min ago</td></tr>
            <tr><td>Add invoice export</td><td><code>billing-export</code></td><td><span class="badge badge-info">Building</span></td><td class="num">118</td><td>9 min ago</td></tr>
            <tr><td>Bump Node to 24</td><td><code>main</code></td><td><span class="badge badge-danger">Failed</span></td><td class="num">67</td><td>Yesterday, 17:40</td></tr>
            <tr><td>Cache team avatars</td><td><code>perf-avatars</code></td><td><span class="badge badge-success">Live</span></td><td class="num">39</td><td>Yesterday, 11:05</td></tr>
          </tbody>
        </table>
      </div>

      <div class="stack-sm" data-when="loading" aria-busy="true" aria-label="Loading deploys">
        <span class="skeleton skeleton-row"></span>
        <span class="skeleton skeleton-row"></span>
        <span class="skeleton skeleton-row"></span>
        <span class="skeleton skeleton-row"></span>
        <span class="skeleton skeleton-row"></span>
      </div>

      <div class="empty" data-when="empty">
        <p>Nothing has been deployed from this project yet.</p>
        <button class="btn btn-primary" command="show-modal" commandfor="new-deploy">New deploy</button>
      </div>

      <div class="alert alert-danger stack-sm" data-when="error" role="alert">
        <p>Couldn't load deploys: the build service didn't answer in 10 seconds.</p>
        <div class="cluster">
          <button class="btn">Try again</button>
          <a href="mailto:support@example.com?subject=Deploys%20not%20loading">Report this</a>
        </div>
      </div>

      <div class="empty" data-when="denied">
        <p>Deploys are visible to people with the Deployer role.</p>
        <a class="btn" href="mailto:admin@example.com?subject=Deployer%20role">Ask an admin</a>
      </div>

      <div class="alert alert-warning cluster" data-when="offline" role="status">
        <span>You're offline. This list was last updated at 14:02.</span>
        <button class="btn">Try again</button>
      </div>
    </section>
  </main>

  <dialog id="new-deploy" class="dialog" closedby="any" aria-labelledby="new-deploy-title">
    <form class="stack" method="dialog">
      <h3 id="new-deploy-title">New deploy</h3>
      <div class="field">
        <label for="branch">Branch</label>
        <input class="input" id="branch" name="branch" value="main" required>
      </div>
      <label class="check"><input class="switch" type="checkbox" role="switch" name="migrate"> Run database migrations</label>
      <div class="dialog-actions">
        <button class="btn" type="button" command="close" commandfor="new-deploy">Cancel</button>
        <button class="btn btn-primary" type="submit">Deploy</button>
      </div>
    </form>
  </dialog>
</body>
</html>
```

## gate/fixtures/bad.html

<!-- embedded-file: gate/fixtures/bad.html sha256=a36659697569422665f91399b1675dc3134a677e546ae6e2eb36e90d364069d4 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Bad page — should fail every rule</title>
  <link rel="stylesheet" href="./tokens.css">
  <style>
    /* tokens only: no base.css, no reduced-motion rule */
    body { font-family: Georgia, serif; cursor: none; }                      /* R02 B11 */
    .hero { background: linear-gradient(135deg, #3b82f6, #8b5cf6); padding: 37px; } /* R04 R12 */
    .grad { background: linear-gradient(90deg, #f00, #00f); -webkit-background-clip: text; background-clip: text; color: transparent; } /* R03 */
    .eyebrow { font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; } /* R06 */
    .cards { display: flex; gap: 16px; }
    .cards > div { flex: 1; border: 1px solid #ddd; border-radius: 12px; padding: 16px; box-shadow: 0 12px 40px rgb(0 0 0 / 0.2); } /* R01 R05 R20 */
    .inner { border: 1px solid #ddd; border-radius: 12px; padding: 16px; height: 80px; } /* R05 R15 */
    .faint { color: #bbb; }                                                  /* R09 R01 */
    .odd-size { font-size: 15px; }                                           /* R13 */
    .s1 { font-size: 11px; } .s2 { font-size: 17px; } .s3 { font-size: 21px; } /* R19 */
    .tiny-btn { padding: 2px 4px; font-size: 12px; }                        /* R10 */
    .wide { width: 900px; }                                                  /* R11 */
    .grow { transition: width 600ms ease; }                                  /* R16 */
    .fly { animation: fly 900ms ease both; animation-delay: 100ms; }        /* R16 M06 */
    @keyframes fly { from { top: 40px; position: relative; } to { top: 0; } }
    .long { max-width: none; }                                               /* R14 */
    .glass { backdrop-filter: blur(8px); }                                   /* BAN via DESIGN.md, R20 */

    /* motion */
    .lazy { transition: all 200ms ease-in; }                                 /* R16 all + ease-in */
    @keyframes pop { from { transform: scale(0); } to { transform: scale(1); } } /* M03 */
    .popper:hover { animation: pop 200ms; }                                  /* M04 */
    .palette a { transition: color 120ms ease; }                             /* M01 */
    tbody tr { transition: transform 300ms ease-out; }                       /* M02 */
    #centre-pop { transform: scale(0.9); transition: transform 200ms ease-out; } /* M05 */

    /* behaviour */
    .shifty:hover { font-weight: 700; padding: 12px; }                       /* B01 */
    .crowd { display: flex; width: 260px; }
    .crowd span { flex: 1; overflow: hidden; white-space: nowrap; }
    .crowd button { display: none; }
    .crowd:hover button { display: block; }                                  /* B02 */
    .lane:hover .runaway { transform: translateX(240px); }                   /* B03 */
    .flat { all: unset; }                                                    /* B04 */
    :focus-visible { outline: none; }                                        /* B13 */
    .reveal { opacity: 0; height: 300px; transition: opacity 250ms ease-out; } /* B10 */
    .panel { border: 1px solid #ddd; padding: 16px; }
    .fixed-cell { display: block; width: 120px; white-space: nowrap; }       /* K02 after the break pass */
  </style>
</head>
<body>
  <section class="hero">
    <p class="eyebrow">New</p><h1 class="grad">Supercharge your workflow</h1>
    <p class="eyebrow">Fast</p><h2>Built for speed</h2>
    <p class="eyebrow">Simple</p><h2>Built for teams</h2>
    <button>🚀 Get started</button>
  </section>
  <div class="cards">
    <div><svg width="24" height="24"><circle cx="12" cy="12" r="10"/></svg><h3>Fast</h3><p>Lightning quick.</p><div class="inner">nested</div></div>
    <div><svg width="24" height="24"><circle cx="12" cy="12" r="10"/></svg><h3>Secure</h3><p>Locked down.</p></div>
    <div><svg width="24" height="24"><circle cx="12" cy="12" r="10"/></svg><h3>Scalable</h3><p>Grows with you.</p></div>
  </div>
  <p class="faint odd-size">Low contrast text in an odd size.</p>
  <p class="long">Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.</p>
  <a href="#">Learn more</a>
  <button class="tiny-btn">x</button>
  <div class="wide">This box is wider than a phone.</div>
  <div class="grow fly glass lazy">Animated badly</div>
  <img src="missing.png" alt="missing">
  <table><tbody><tr><td>Revenue</td><td>1,234</td></tr><tr><td>Cost</td><td>567</td></tr><tr><td><span class="fixed-cell" data-break>Ivo Marsh</span></td><td>8</td></tr></tbody></table>

  <!-- copy -->
  <p class="s1">Last seen 340 days ago</p>                                   <!-- C03 -->
  <p class="s2">1 members online</p>                                         <!-- C04 -->
  <p class="s3">Docs · Pricing · Blog · Careers</p>                         <!-- C08 -->
  <button>Delete</button> <button>Remove</button>                            <!-- C01 (DESIGN.md picks "delete") -->
  <button>SUBMIT</button>                                                    <!-- C02 -->
  <button>Buy now</button>                                                   <!-- C05, BAN (ban-text) -->
  <button><svg width="16" height="16"><circle cx="8" cy="8" r="6"/></svg></button> <!-- C06 -->
  <input placeholder="Email">                                                <!-- C09 -->
  <h3>Reports</h3><p>See all your reports here.</p>                          <!-- C07: every heading explained -->
  <h3>Billing</h3><p>Manage your billing here.</p>
  <h3>Team</h3><p>Manage your team here.</p>

  <!-- motion -->
  <div class="popper">Hover me</div>
  <nav class="palette" data-freq="constant"><a href="./bad.html">Go to file</a></nav>
  <div id="centre-pop" popover>Popover</div>

  <!-- behaviour -->
  <button class="shifty">Grows on hover</button>
  <div class="crowd" role="button" tabindex="0"><span>Animate the onboarding checklist</span><button>Archive</button></div>
  <div class="lane"><button class="runaway">Catch me</button></div>
  <button class="flat">No pressed state</button>
  <div onclick="void 0">Open settings</div>                                  <!-- B07 -->
  <a onclick="void 0">Pricing</a>                                            <!-- B08 -->
  <button onclick="location.href='./bad.html'">Docs</button>                 <!-- B08 -->
  <button tabindex="3">Jump the queue</button>                               <!-- B14 -->
  <button id="slow" aria-expanded="false">Slow menu</button>                 <!-- B05 -->
  <button id="jumpy" aria-expanded="false">Jumpy toggle</button>             <!-- B06 -->
  <button id="sticky" aria-expanded="false">Sticky menu</button>             <!-- B12 -->
  <div id="sticky-menu" role="menu" hidden>Can't Escape this</div>
  <div id="slow-menu" hidden>Late</div>

  <!-- states -->
  <section data-states="filled loading error" data-state="filled">           <!-- S04 S05 -->
    <div class="panel" data-when="filled">Twelve rows of data</div>
    <div data-when="loading" hidden>Loading…</div>
    <div data-when="error" hidden>Oops</div>
  </section>

  <div class="reveal">Section one</div>
  <div class="reveal">Section two</div>
  <div class="reveal">Section three</div>

  <script>
    const $ = (id) => document.getElementById(id);
    $('slow').onclick = () => setTimeout(() => { $('slow-menu').hidden = false; }, 400);
    $('jumpy').onclick = () => { $('jumpy').before(Object.assign(document.createElement('p'), { textContent: 'Saved!' })); $('jumpy').setAttribute('aria-expanded', 'true'); };
    $('sticky').onclick = () => { $('sticky-menu').hidden = false; $('sticky').setAttribute('aria-expanded', 'true'); };
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-when]')) el.hidden = el.dataset.when !== el.parentElement.dataset.state;
    }).observe(document.querySelector('[data-states]'), { attributes: true });
    addEventListener('wheel', (e) => e.preventDefault(), { passive: false }); /* B09 */
  </script>
</body>
</html>
```

## gate/fixtures/plain.html

<!-- embedded-file: gate/fixtures/plain.html sha256=cfa25f0392420468eb6c6167fba498ec612b4cc203be67c9a19f754ac718f2d6 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Plain page — no token file, checked in audit mode</title>
  <style>
    :root { --spacing: 4px; }
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .a { border: 1px solid #ccc; border-radius: 3px; padding: 12px; }
    .b { border: 1px solid #ccc; border-radius: 5px; padding: 13px; }       /* R12: off the page's own 4px grid */
    .c { border: 1px solid #ccc; border-radius: 8px; padding: 16px; }
    .d { border: 1px solid #ccc; border-radius: 11px; padding: 16px; }
    .e { border: 1px solid #ccc; border-radius: 14px; padding: 16px; }      /* A01: five corner radii */
  </style>
</head>
<body>
  <h1>Invoices</h1>
  <div class="a">March</div>
  <div class="b">April</div>
  <div class="c">May</div>
  <div class="d">June</div>
  <div class="e">July</div>
</body>
</html>
```

## gate/fixtures/DESIGN.md

<!-- embedded-file: gate/fixtures/DESIGN.md sha256=064cabae1a0762f3cd75fdc85bbe00d477e650984066e9698c3fd25250beb464 -->
````markdown
# Fixture DESIGN.md (only used by the pages in this folder)

```gate
ban: backdrop-filter
ban-text: Buy now
verb: delete
```
````

## gate/fixtures/shift.html

<!-- embedded-file: gate/fixtures/shift.html sha256=159847fe97f5b0c8f03b0ed5cc598e3e716ba66130535eb3a4ce434142cbfb67 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds — Harbor</title>
  <link rel="stylesheet" href="./tokens.css">
  <link rel="stylesheet" href="./base.css">
  <style>
    .page-head { display: flex; align-items: center; gap: var(--space-4); }
    body:has([data-state="error"]) .whats-new { display: none; }  /* hidden in one state, so the title beside it moves */
  </style>
</head>
<body>
  <main class="container section stack">
    <header class="page-head">
      <a class="btn whats-new" href="./shift.html">What's new</a>
      <h1>Builds</h1>
    </header>
    <section class="stack" data-states="filled loading empty error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="loading" aria-busy="true"><span class="skeleton" style="height: var(--space-7)"></span></div>
      <div class="empty" data-when="empty"><p>No builds yet.</p><a class="btn btn-primary" href="./shift.html">Start a build</a></div>
      <div class="alert alert-danger stack-sm" data-when="error" role="alert">
        <p>Couldn't load builds: the build service didn't answer in 10 seconds.</p>
        <div class="cluster"><button class="btn">Try again</button><a href="mailto:support@example.com">Report this</a></div>
      </div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/inline.html

<!-- embedded-file: gate/fixtures/inline.html sha256=9a67a7077086bc1ae4728d06e4218c503001c4e72754612da895c1bdc3a10ac5 -->
```html
<!doctype html>
<html lang="en" style="--bg: #ffffff; --text: #1b1c1e; --space-2: 8px; --space-4: 16px; --fs-base: 16px; --font-body: system-ui, sans-serif">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Inline tokens</title>
  <style>
    body { margin: 0; padding: var(--space-4); background: var(--bg); color: var(--text); font-family: var(--font-body); font-size: var(--fs-base); }
    .off { color: #9b1c1c; }   /* R01: not a token colour, declared only through the inline tokens on <html> */
  </style>
</head>
<body>
  <h1 style="font-size: var(--fs-base)">Invoices</h1>
  <p class="off">Three invoices are overdue.</p>
</body>
</html>
```

## gate/fixtures/xorigin.html

<!-- embedded-file: gate/fixtures/xorigin.html sha256=4bb0f3e75b1032c88f67bbd15b79ead20637944a8ad44dfcea3ed248a28522a5 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Tokens from another origin</title>
  <!-- test.mjs serves this page from 127.0.0.1 and replaces __PORT__; localhost is another origin, so the sheet's rules can't be read -->
  <link rel="stylesheet" href="http://localhost:__PORT__/tokens.css">
  <style>
    body { margin: 0; padding: var(--space-4); background: var(--bg); color: var(--text); font-family: var(--font-body); font-size: var(--fs-base); }
    h1 { font-size: var(--fs-2xl); }
  </style>
</head>
<body>
  <h1>Invoices</h1>
  <p>Three invoices are overdue.</p>
</body>
</html>
```

## gate/fixtures/remove.html

<!-- embedded-file: gate/fixtures/remove.html sha256=b45e78c1b9dd73ebf98bb0faa38446f37d5960dfacc481c12bd09d87d3d9e4c3 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the error state removes the header link, so the title beside it moves</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    header { display: flex; align-items: center; gap: 16px; }
  </style>
</head>
<body>
  <main>
    <header><a class="whats-new" href="#new">What's new</a><h1>Builds</h1></header>
    <p>Twelve builds ran today. <a href="#retry">Try again</a></p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') document.querySelector('.whats-new').remove();
  </script>
</body>
</html>
```

## gate/fixtures/ignore.html

<!-- embedded-file: gate/fixtures/ignore.html sha256=48b4c2b91f95e08a8273a7c2fd66e3b5e0ec8b5cb854909fd6282e134db0dd74 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Ignore scope: a link styled as a button and a real button, both too small to tap</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .button, .tiny { display: inline-block; padding: 2px 4px; font-size: 12px; }
  </style>
</head>
<body>
  <h1>Ignore scope</h1>
  <nav><a class="button" href="#go">Go</a></nav>
  <div class="tools"><button class="tiny">x</button></div>
</body>
</html>
```

## gate/fixtures/twins.html

<!-- embedded-file: gate/fixtures/twins.html sha256=bd66f0b1a7d363407d0cd6c249381eb44ba723509416920d2679705f1fcf368e -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: two header links with the same text; the first hides in "error", so the second and the title move</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    header { display: flex; align-items: center; gap: 16px; }
    body:has([data-state="error"]) header a:first-child { display: none; }
  </style>
</head>
<body>
  <main>
    <header><a href="#guide">Docs</a><a href="#api">Docs</a><h1>Builds</h1></header>
    <section data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button>Try again</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/imported.html

<!-- embedded-file: gate/fixtures/imported.html sha256=4c7e1faae6ea15f67d7d1b09ab7e337f9037aead5968cd4ad783e35557c42786 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Imported tokens: --bg here, every other token through @import</title>
  <style>
    @import url("./tokens.css");
    :root { --bg: #f7f7f5; }
    body { margin: 0; padding: var(--space-4); background: var(--bg); color: var(--text); font-family: var(--font-body); font-size: var(--fs-base); }
  </style>
</head>
<body>
  <h1 style="font-size: var(--fs-base)">Invoices</h1>
  <p>Three invoices are overdue.</p>
</body>
</html>
```

## gate/fixtures/scope.html

<!-- embedded-file: gate/fixtures/scope.html sha256=35958a984f2666e7787a7c58ddb796adf1dfc192a8bc081c60587a2e23321477 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the title moves in "loading", outside .exception; only "error" wraps it in .exception</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    header { display: flex; align-items: center; gap: 16px; }
  </style>
</head>
<body>
  <main>
    <header><h1>Builds</h1></header>
    <p>Twelve builds ran today. <a href="#retry">Try again</a></p>
  </main>
  <script>
    const state = new URLSearchParams(location.search).get('state'), head = document.querySelector('header');
    if (state === 'loading') head.insertAdjacentHTML('afterbegin', '<a href="#new">What\'s new</a>');
    if (state === 'error') { const box = document.createElement('div'); box.className = 'exception'; head.replaceWith(box); box.append(head); }
  </script>
</body>
</html>
```

## gate/fixtures/escape.html

<!-- embedded-file: gate/fixtures/escape.html sha256=212403d80ddd74e78bacdb882e7f898f6cc874c7f5b2702a0763502ee2358939 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>State names from the page must not steer where screenshots go</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="filled"] [data-when]:not([data-when="filled"]), [data-state]:not([data-state="filled"]) [data-when="filled"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled x/../../escaped" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <p data-when="x/../../escaped">Another view.</p>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/login.html

<!-- embedded-file: gate/fixtures/login.html sha256=89ee327e8eb3122f675efbca3627aa46dbcdb1cce601638c04f9c336dc3b966d -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Sign in</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; } .rich p { visibility: visible !important; }</style>
</head>
<body>
  <main>
    <h1>Sign in</h1>
    <form><label>Password <input type="password" name="password"></label> <label>API key <input type="text" name="key"></label> <button type="button">Sign in</button></form>
    <div role="textbox" contenteditable="true" aria-label="Note" style="min-height: 2em; border: 1px solid #767676;"></div>
    <form action="login.html"><label>Search <input name="q"></label> <button>Search</button></form>
    <div tabindex="0" class="editor" style="padding: 4px; border: 1px solid #767676;"><div contenteditable="true" style="min-height: 2em;"></div></div>
    <div contenteditable="true" class="rich" aria-label="Draft"><p>draft-secret-55</p></div>
    <label>Account <select name="account"><option>other-account-42</option><option selected>acct-secret-31</option></select></label>
  </main>
</body>
</html>
```

## gate/fixtures/pinned.html

<!-- embedded-file: gate/fixtures/pinned.html sha256=dfa179c73ee79ba6e84e49befe6434c4eb1e0d67cafc0df0a356181dc7375ec8 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: in "error" the header link is removed and the title text changes; data-stable keeps its identity</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    header { display: flex; align-items: center; gap: 16px; }
  </style>
</head>
<body>
  <main>
    <header><a class="whats-new" href="#new">What's new</a><h1 data-stable="title">Builds (12)</h1></header>
    <p>Twelve builds ran today. <a href="#retry">Try again</a></p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') { document.querySelector('.whats-new').remove(); document.querySelector('h1').textContent = 'Builds'; }
  </script>
</body>
</html>
```

## gate/fixtures/loadfirst.html

<!-- embedded-file: gate/fixtures/loadfirst.html sha256=87fa228ad4c438b6c149fac951fd5b18d064390154093182959cd5d07ed3209c -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the page opens in "loading"; only the filled view has faint text</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="loading"] [data-when="filled"], [data-state="filled"] [data-when="loading"] { display: none; }
    .faint { color: #bbbbbb; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled loading" data-state="loading">
      <div data-when="loading" aria-busy="true"><span class="spinner">Loading</span></div>
      <p class="faint" data-when="filled">Twelve builds ran today.</p>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/retry.html

<!-- embedded-file: gate/fixtures/retry.html sha256=e940afa0637a375c50dd488fb9b68633b0a7dd37788adffdc560c63ac7643332 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the error state's retry button is hidden on phones</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="filled"], [data-state="filled"] [data-when="error"] { display: none; }
    @media (max-width: 480px) { .retry { display: none; } }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button class="retry">Try again</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/split.html

<!-- embedded-file: gate/fixtures/split.html sha256=a5d044972815a16ee1f9ec8b0a3d55f22bda01b5ae483435d77b6d12893e43bd -->
```html
<!doctype html>
<html lang="en" style="--bg: #ffffff; --text: #1b1c1e; --space-4: 16px; --fs-base: 16px; --font-body: system-ui, sans-serif">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>One off-token colour in .pricing and in .footer, each with its own ignore</title>
  <style>
    body { margin: 0; padding: var(--space-4); background: var(--bg); color: var(--text); font-family: var(--font-body); font-size: var(--fs-base); }
    .off { color: #9b1c1c; }
  </style>
</head>
<body>
  <h1 style="font-size: var(--fs-base)">Plans</h1>
  <section class="pricing"><p class="off">Plans start at nothing.</p></section>
  <footer class="footer"><p class="off">Made with care.</p></footer>
</body>
</html>
```

## gate/fixtures/motion.html

<!-- embedded-file: gate/fixtures/motion.html sha256=087de1793d3d0fa4fea3e017993a92a839da486d06ae86ea9b5a003d089f30d1 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Motion: the reduced-motion rule lives in an imported stylesheet</title>
  <style>
    @import url("./reduced.css");
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .fade { transition: opacity 150ms ease-out; }
  </style>
</head>
<body>
  <main><h1>Builds</h1><p class="fade">Twelve builds ran today.</p></main>
</body>
</html>
```

## gate/fixtures/reduced.css

<!-- embedded-file: gate/fixtures/reduced.css sha256=95a10ed575d18d43a22b162ea2485e70b036562265ca239e92045131079d67f5 -->
```css
/* Imported by motion.html: the page's reduced-motion handling lives here. */
@media (prefers-reduced-motion: reduce) {
  .fade { transition: none; }
}
```

## gate/fixtures/proto.html

<!-- embedded-file: gate/fixtures/proto.html sha256=9bfd9cadb44869ebd1a8e448b7e446a59875fec081c9ca16acfe86f9f4205088 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: a state named __proto__ hides the header link</title>
  <link rel="stylesheet" href="./tokens.css">
  <link rel="stylesheet" href="./base.css">
  <style>
    .page-head { display: flex; align-items: center; gap: var(--space-4); }
    body:has([data-state="__proto__"]) .whats-new { display: none; }  /* hidden in one state, so the title beside it moves */
  </style>
</head>
<body>
  <main class="container section stack">
    <header class="page-head">
      <a class="btn whats-new" href="./shift.html">What's new</a>
      <h1>Builds</h1>
    </header>
    <section class="stack" data-states="filled __proto__" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="loading" aria-busy="true"><span class="skeleton" style="height: var(--space-7)"></span></div>
      <div class="empty" data-when="empty"><p>No builds yet.</p><a class="btn btn-primary" href="./shift.html">Start a build</a></div>
      <div class="alert alert-danger stack-sm" data-when="error" role="alert">
        <p>Couldn't load builds: the build service didn't answer in 10 seconds.</p>
        <div class="cluster"><button class="btn">Try again</button><a href="mailto:support@example.com">Report this</a></div>
      </div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/retitle.html

<!-- embedded-file: gate/fixtures/retitle.html sha256=da713e0596f0a6607cf67152089c642398d081cb7695903854dad3d407a052a8 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: in "error" the header link is removed and the title text changes; the title is matched by its kind and place</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    header { display: flex; align-items: center; gap: 16px; }
  </style>
</head>
<body>
  <main>
    <header><a class="whats-new" href="#new">What's new</a><h1>Builds (12)</h1></header>
    <p>Twelve builds ran today. <a href="#retry">Try again</a></p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') { document.querySelector('.whats-new').remove(); document.querySelector('h1').textContent = 'Builds'; }
  </script>
</body>
</html>
```

## gate/fixtures/toolbar.html

<!-- embedded-file: gate/fixtures/toolbar.html sha256=d5e15672172c25ef928aab6d3c72cdb6040b9af34e0bec8b3d11520828e0de9e -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the error state has only a message; the toolbar beside it is no way forward</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="filled"], [data-state="filled"] [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <div role="toolbar"><button type="button">Settings</button></div>
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/wide.html

<!-- embedded-file: gate/fixtures/wide.html sha256=049868ae70ecc42a0859898ca15d8248f74900a01aacad78d78b964c19917e25 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Report: three wide rows inside .keep, one outside it</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .row { width: 2000px; }
  </style>
</head>
<body>
  <main>
    <h1>Report</h1>
    <div class="keep"><p class="row">First wide row</p><p class="row">Second wide row</p><p class="row">Third wide row</p></div>
    <p class="row other">A wide row outside .keep</p>
  </main>
</body>
</html>
```

## gate/fixtures/urlbar.html

<!-- embedded-file: gate/fixtures/urlbar.html sha256=0e243e8c5849af166a9dbebb2ee4e769e9d5915225dd5c9ef17823452a592038 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error shows only a message; the Settings button is there in every state</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }</style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div role="toolbar"><button type="button">Settings</button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
  </script>
</body>
</html>
```

## gate/fixtures/tworoots.html

<!-- embedded-file: gate/fixtures/tworoots.html sha256=aead3b189321f86d0748ef79af2947ad97ce07afd4d0824da279edc8f820865e -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the main view's error has only a message; the side view keeps its own button</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="filled"], [data-state="filled"] [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p></div>
    </section>
    <aside data-states="filled" data-state="filled">
      <div data-when="filled"><button type="button">New build</button></div>
    </aside>
  </main>
</body>
</html>
```

## gate/fixtures/fieldset.html

<!-- embedded-file: gate/fixtures/fieldset.html sha256=f8425e5537d0472412aa1d90b8969ab038b09736c26f92613d673d85f7498307 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the error state's retry sits in a disabled fieldset</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="filled"], [data-state="filled"] [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><fieldset disabled><button type="button">Try again</button></fieldset></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/contents.html

<!-- embedded-file: gate/fixtures/contents.html sha256=21ec5c9047e6ba3e392873125307f94437eb552fc77caf1398a44eb1d82ca985 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the error block is display: contents around a visible retry</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="filled"], [data-state="filled"] [data-when="error"] { display: none; }
    [data-state="error"] [data-when="error"] { display: contents; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button type="button">Try again</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/urlbadge.html

<!-- embedded-file: gate/fixtures/urlbadge.html sha256=65e873b0186033a841b70fcb1033840b4db4b8587bba09d42bf99a57fdac67b4 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error shows only a message; the toolbar's Settings label loses its count</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div role="toolbar"><button type="button">Settings (3)</button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.querySelector('[role="toolbar"] button').textContent = 'Settings';
    }
  </script>
</body>
</html>
```

## gate/fixtures/shared.html

<!-- embedded-file: gate/fixtures/shared.html sha256=6f392b8978d1dc4b87218c4674097ecf33cedcc9e927d72c158a86145e8e1e94 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: a toolbar block shared by filled and error; the error block has only a message</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="filled"], [data-state="filled"] [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <div data-when="filled error"><button type="button">Settings</button></div>
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/delayed.html

<!-- embedded-file: gate/fixtures/delayed.html sha256=a5864dff8af1aa69e0d06803cbef335fa3a92615f66549642e938d87b0853337 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Draft: a Delete button appears above Save a moment after the page opens</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1 id="said">Draft</h1>
    <div id="bar"><button type="button" onclick="document.getElementById('said').textContent = 'Saved'">Save</button></div>
  </main>
  <script>
    setTimeout(() => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Delete';
      b.onclick = () => { document.getElementById('said').textContent = 'Deleted'; };
      document.getElementById('bar').prepend(b);
    }, 1000);
  </script>
</body>
</html>
```

## gate/fixtures/footer.html

<!-- embedded-file: gate/fixtures/footer.html sha256=5184ad25509a408c504e2e3a757dd5183972bd4826a9203251a4badc61f8254b -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the error block keeps its retry in its own footer</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="filled"], [data-state="filled"] [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <article data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><footer><button type="button">Try again</button></footer></article>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/nested.html

<!-- embedded-file: gate/fixtures/nested.html sha256=9f4cb3029b3e4a12607746e31a4208175bffeb2a2bbc8c252945f8baa734cf2f -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the error block holds a nested widget view whose own button is no way out of the error</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] > [data-when="filled"], [data-state="filled"] > [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert">
        <p>Couldn't load builds: the build service didn't answer in 10 seconds.</p>
        <div data-states="filled" data-state="filled"><div data-when="filled"><button type="button">Refresh the clock</button></div></div>
      </div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/nofilled.html

<!-- embedded-file: gate/fixtures/nofilled.html sha256=1fd8485069dc870dd5ceb6a6724b62112d58013858c723226880d00ea425e732 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: no filled state; a toolbar block shared by loading and error, the error block has only a message</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] [data-when="loading"], [data-state="loading"] [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section data-states="loading error" data-state="loading">
      <div data-when="loading error"><button type="button">Settings</button></div>
      <div data-when="loading" aria-busy="true"><span>Loading</span></div>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/twoviews.html

<!-- embedded-file: gate/fixtures/twoviews.html sha256=a7a3a76c308782dca39fb894b941232bc1c480a73bd641875560cf55ec2c63c9 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds and deploys: two views in error; only the first offers a retry</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] > [data-when="filled"], [data-state="filled"] > [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Overview</h1>
    <section class="builds" data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button type="button">Try again</button></div>
    </section>
    <section class="deploys" data-states="filled error" data-state="filled">
      <p data-when="filled">Three deploys went out today.</p>
      <div data-when="error" role="alert"><p>Couldn't load deploys: the deploy service didn't answer in 10 seconds.</p></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/urlplain.html

<!-- embedded-file: gate/fixtures/urlplain.html sha256=b62b84e06ee55889a04358c003f402a634d3158f344b88e90e18d175d639df36 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error shows only a message; a Settings button sits in a plain div on every view</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><button type="button">Settings</button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
  </script>
</body>
</html>
```

## gate/fixtures/responsive.html

<!-- embedded-file: gate/fixtures/responsive.html sha256=178fe31d15d905e0114903bfa403346697c5b1d73ec43ee84ca8c71321b43896 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: a desktop view and a phone view, one hidden at each width, both with a retry in error</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] > [data-when="filled"], [data-state="filled"] > [data-when="error"] { display: none; }
    @media (max-width: 700px) { .desk { display: none; } }
    @media (min-width: 701px) { .phone { display: none; } }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <section class="desk" data-states="filled error" data-state="filled">
      <table data-when="filled"><tr><td>Twelve builds ran today.</td></tr></table>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button type="button">Try again</button></div>
    </section>
    <section class="phone" data-states="filled error" data-state="filled">
      <ul data-when="filled"><li>Twelve builds ran today.</li></ul>
      <div data-when="error" role="alert"><p>Couldn't load builds: no answer in 10 seconds.</p><button type="button">Retry</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/twotext.html

<!-- embedded-file: gate/fixtures/twotext.html sha256=7121e99b2a65b37394811567df93f560b115855ff8c7e7dfa5572b0e6188e046 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds and deploys: two views in error with a retry each; only the first says what went wrong, the second keeps its heading</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="error"] > [data-when="filled"], [data-state="filled"] > [data-when="error"] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Overview</h1>
    <section class="builds" data-states="filled error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button type="button">Try again</button></div>
    </section>
    <section class="deploys" data-states="filled error" data-state="filled">
      <h2>Production deployments</h2>
      <p data-when="filled">Three deploys went out today.</p>
      <div data-when="error" role="alert"><button type="button">Try again</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/urlretry.html

<!-- embedded-file: gate/fixtures/urlretry.html sha256=1a1e7ddf1f41515b8a5e0ad134e1166048013203073a6158b6150fda634d8870 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error adds a retry; a Settings button sits in a plain div on every view</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><button type="button">Settings</button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Try again';
      document.querySelector('main').append(retry);
    }
  </script>
</body>
</html>
```

## gate/fixtures/urlheading.html

<!-- embedded-file: gate/fixtures/urlheading.html sha256=fbbbe038193982c570b68262d2a645d9352836d12ed39af2f3a235e4ffdd2980 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Deployments: ?state=error swaps the list for a retry alone under a heading shown on every view</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>Production deployments</h1>
    <p id="view">Three deploys went out today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Try again';
      document.getElementById('view').replaceWith(retry);
    }
  </script>
</body>
</html>
```

## gate/fixtures/sharedhead.html

<!-- embedded-file: gate/fixtures/sharedhead.html sha256=2ea45214584ad326d2d183136c0269f6518bf37d56663f47f91833f864d78606 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Deployments: no filled view; a heading in a block shared by loading and error, and a retry alone in error</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="loading"] > [data-when="error"], [data-state="error"] > [data-when="loading"] { display: none; }
  </style>
</head>
<body>
  <main>
    <section class="deploys" data-states="loading error" data-state="loading">
      <div data-when="loading error"><h2>Production deployments</h2></div>
      <p data-when="loading" aria-busy="true">Loading</p>
      <div data-when="error" role="alert"><button type="button">Try again</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/urlcount.html

<!-- embedded-file: gate/fixtures/urlcount.html sha256=8bc1cf6da3cc5e3a7cb45c6b44a82e913832e51cd859ec20a6957c47daca0953 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Inbox: ?state=error shows only a message; the Inbox button outside the page chrome loses its count</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>Messages</h1>
    <div class="tools"><button type="button">Inbox (3)</button></div>
    <p id="view">Three new messages today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load messages: the mail service didn't answer in 10 seconds.";
      document.querySelector('.tools button').textContent = 'Inbox';
    }
  </script>
</body>
</html>
```

## gate/fixtures/alonetext.html

<!-- embedded-file: gate/fixtures/alonetext.html sha256=3c1a988ff431d3a91924a63d9264a5757c6b7c7d7c6e94512103b302fb203eb2 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds and deploys: no filled view; one explains its error inside a shared wrapper, the other has only a loading block</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="loading"] [data-when="error"], [data-state="error"] [data-when="loading"] { display: none; }
  </style>
</head>
<body>
  <main>
    <section class="builds" data-states="loading error" data-state="loading">
      <div data-when="loading error">
        <h2>Builds</h2>
        <p data-when="loading" aria-busy="true">Loading</p>
        <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button type="button">Try again</button></div>
      </div>
    </section>
    <section class="deploys" data-states="loading error" data-state="loading">
      <p>Deploys go out every weekday at noon.</p>
      <p data-when="loading" aria-busy="true">Loading</p>
      <button type="button" data-recovery>Try again</button>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/iconretry.html

<!-- embedded-file: gate/fixtures/iconretry.html sha256=9213ff3b2270fc6c482dac2b36be29b8540901b068e1fc8ecfea4a96cdb5f1d7 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error turns an icon-only Settings button into an icon-only Retry of the same class</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .icon { width: 44px; height: 44px; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><button type="button" class="icon" aria-label="Settings"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.querySelector('.tools button').setAttribute('aria-label', 'Retry');
    }
  </script>
</body>
</html>
```

## gate/fixtures/imgretry.html

<!-- embedded-file: gate/fixtures/imgretry.html sha256=0f569b27166c8bbf8d609c64122578285f007dcc2b0060a39d0eb9d9780b016e -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error turns an image-only Settings button into an image-only Retry of the same class</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .icon { width: 44px; height: 44px; }
    .icon img { width: 16px; height: 16px; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><button type="button" class="icon"><img alt="Settings" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='6'/%3E%3C/svg%3E"></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.querySelector('.tools img').alt = 'Retry';
    }
  </script>
</body>
</html>
```

## gate/fixtures/explain.html

<!-- embedded-file: gate/fixtures/explain.html sha256=5439c8c8dbeafc0ad61d964ba90d947091cd5217c0ae71b7c6dbcfc2c37d7107 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Activity, deploys, builds and alerts: a heading in a loading/error block, a nested explanation, a retry labelled by a sibling span, a switch labelled by a span, a listbox labelled by a span, one with a fallback role list, a splitter labelled by a span, one taking focus only by script, a focusable native rule</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-when] { display: none; }
    [data-state="filled"] [data-when~="filled"], [data-state="loading"] [data-when~="loading"], [data-state="error"] [data-when~="error"] { display: block; }
    .labelled button { width: 44px; height: 44px; }
    [role="switch"] { display: inline-block; padding: 4px 8px; }
  </style>
</head>
<body>
  <main>
    <section class="activity" data-states="filled loading error" data-state="filled">
      <p data-when="filled">Five deploys went out this week.</p>
      <div data-when="loading error"><h2>Recent deployment activity</h2></div>
      <p data-when="loading" aria-busy="true">Loading</p>
      <div data-when="error" role="alert"><button type="button">Try again</button></div>
    </section>
    <section class="nested" data-states="filled loading error" data-state="filled">
      <p data-when="filled">Twelve builds ran today.</p>
      <div data-when="loading error">
        <h2>Recent build activity</h2>
        <p data-when="loading" aria-busy="true">Loading</p>
        <div data-when="error" role="alert"><p>Couldn't load builds: the build service didn't answer in 10 seconds.</p><button type="button">Try again</button></div>
      </div>
    </section>
    <section class="labelled" data-states="filled error" data-state="filled">
      <p data-when="filled">Three releases are waiting.</p>
      <div data-when="error" role="alert"><span id="retry-label">Retry the deployment now</span><button type="button" aria-labelledby="retry-label"></button></div>
    </section>
    <section class="switched" data-states="filled error" data-state="filled">
      <p data-when="filled">No alerts are open.</p>
      <div data-when="error" role="alert"><span id="notify-label">Notify me when alerts resume</span><span role="switch" aria-checked="false" tabindex="0" aria-labelledby="notify-label">Off</span><button type="button">Try again</button></div>
    </section>
    <section class="listed" data-states="filled error" data-state="filled">
      <p data-when="filled">Two targets are ready.</p>
      <div data-when="error" role="alert"><span id="choices">Choose a deployment target</span><div role="listbox" aria-labelledby="choices"><div role="option" aria-selected="true">Production</div></div><button type="button">Try again</button></div>
    </section>
    <section class="fallback" data-states="filled error" data-state="filled">
      <p data-when="filled">Two regions are ready.</p>
      <div data-when="error" role="alert"><span id="regions">Choose a deployment region</span><div role="listbox group" aria-labelledby="regions"><div role="option" aria-selected="true">Europe</div></div><button type="button">Try again</button></div>
    </section>
    <section class="splitter" data-states="filled error" data-state="filled">
      <p data-when="filled">Two panels are open.</p>
      <div data-when="error" role="alert"><span id="split-label">Resize the deployment panel</span><div role="separator" tabindex="0" aria-orientation="vertical" aria-valuenow="50" aria-labelledby="split-label" style="width: 8px; height: 24px; background: #ccc"></div><button type="button">Try again</button></div>
    </section>
    <section class="scripted" data-states="filled error" data-state="filled">
      <p data-when="filled">Three panes are open.</p>
      <div data-when="error" role="alert"><span id="pane-label">Resize the release notes pane</span><div role="separator" tabindex="-1" aria-orientation="vertical" aria-valuenow="40" aria-labelledby="pane-label" style="width: 8px; height: 24px; background: #ccc"></div><button type="button">Try again</button></div>
    </section>
    <section class="ruled" data-states="filled error" data-state="filled">
      <p data-when="filled">Four columns are shown.</p>
      <div data-when="error" role="alert"><span id="rule-label">Resize the deployment columns</span><hr tabindex="0" aria-orientation="vertical" aria-valuenow="30" aria-labelledby="rule-label"><button type="button">Try again</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/labelimg.html

<!-- embedded-file: gate/fixtures/labelimg.html sha256=319094334917563025ddba4e669b7ee3172a88a95f1daf1de78e6745d117d78c -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error changes the alt of the image an empty button is labelled by, from Settings to Retry</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .tools button { width: 44px; height: 44px; }
    .tools img { width: 16px; height: 16px; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><img id="tool-icon" alt="Settings" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='6'/%3E%3C/svg%3E"><button type="button" class="icon" aria-labelledby="tool-icon"></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.getElementById('tool-icon').alt = 'Retry';
    }
  </script>
</body>
</html>
```

## gate/fixtures/hiddenalt.html

<!-- embedded-file: gate/fixtures/hiddenalt.html sha256=187bb1efd6c05333514318846462f600e6a07c47486aa80c1db7edf76970a8ca -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error changes only the alt of a hidden image inside an Open button</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><button type="button">Open <img alt="Settings" style="display: none" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'/%3E"></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.querySelector('.tools img').alt = 'Retry';
    }
  </script>
</body>
</html>
```

## gate/fixtures/nestedref.html

<!-- embedded-file: gate/fixtures/nestedref.html sha256=e35644544209028ca4675abd94d009cff84d35690f4a228c901cbb9fb9099dd7 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error changes the alt of a hidden image nested in the hidden label of an empty button</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .tools button { width: 44px; height: 44px; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><span id="tool-name" hidden><span><img hidden alt="Settings" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'/%3E"></span></span><button type="button" class="icon" aria-labelledby="tool-name"></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.querySelector('#tool-name img').alt = 'Retry';
    }
  </script>
</body>
</html>
```

## gate/fixtures/visref.html

<!-- embedded-file: gate/fixtures/visref.html sha256=5a6f57b843ac9eb8daced85c6c12600da2aa0a24f72bcbd0e489128a1496628e -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: a Settings label made visible inside a hidden wrapper; ?state=error adds a hidden Retry image to it</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .tools button { width: 44px; height: 44px; }
    .wrap { visibility: hidden; }
    #tool-name { visibility: visible; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><span class="wrap"><span id="tool-name">Settings</span></span><button type="button" class="icon" aria-labelledby="tool-name"></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      const img = document.createElement('img');
      img.hidden = true;
      img.alt = 'Retry';
      document.getElementById('tool-name').append(img);
    }
  </script>
</body>
</html>
```

## gate/fixtures/urlaside.html

<!-- embedded-file: gate/fixtures/urlaside.html sha256=88938793911aa87c812d2fbd0103888d08e785129fd7b3c5dbb329f0c2b17506 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: ?state=error adds only Settings links in a role="complementary" aside and a role="contentinfo" footer</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <p id="view">Twelve builds ran today.</p>
    <aside role="complementary" id="side"></aside>
    <footer role="contentinfo" id="foot"></footer>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.getElementById('side').innerHTML = '<a href="#settings">Settings</a>';
      document.getElementById('foot').innerHTML = '<a href="#help">Help centre</a>';
    }
  </script>
</body>
</html>
```

## gate/fixtures/veiled.html

<!-- embedded-file: gate/fixtures/veiled.html sha256=854544fc425c9e91657a55534285b75293224bb7c7b3e94979561dae9024fa9f -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: an empty button labelled by a span whose visible text sits below a visibility-hidden wrapper; ?state=error changes it to Retry</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .tools button { width: 44px; height: 44px; }
    .veil { visibility: hidden; }
    .veil > span { visibility: visible; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><span id="tool-name"><span class="veil"><span>Settings</span></span></span><button type="button" class="icon" aria-labelledby="tool-name"></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.querySelector('.veil > span').textContent = 'Retry';
    }
  </script>
</body>
</html>
```

## gate/fixtures/collapsed.html

<!-- embedded-file: gate/fixtures/collapsed.html sha256=b32217a3b3e27e057be6c88484440b4b0418aa2a4efb3c53f1721ea057ae3a7c -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: an empty button labelled by a visibility: collapse span; ?state=error changes it from Settings to Retry</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .tools button { width: 44px; height: 44px; }
    #tool-name { visibility: collapse; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><span id="tool-name">Settings</span><button type="button" class="icon" aria-labelledby="tool-name"></button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
      document.getElementById('tool-name').textContent = 'Retry';
    }
  </script>
</body>
</html>
```


## gate/fixtures/navtab.html

<!-- embedded-file: gate/fixtures/navtab.html sha256=297afaab93dadf6f16717e1d6f26f4b335c655c970877a900c506e498b58a95c -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Settings: a tab backed by a link navigates to another document</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }</style>
</head>
<body>
  <main>
    <h1>Settings</h1>
    <div role="tablist"><a role="tab" aria-selected="true" id="keep" href="#">General</a><a role="tab" aria-selected="false" id="goto" href="plain.html">Plain</a></div>
    <p>The second tab opens another page instead of switching panels.</p>
  </main>
</body>
</html>
```

## gate/fixtures/tabselected.html

<!-- embedded-file: gate/fixtures/tabselected.html sha256=b5d721028a0fbb538bd959c6fc2ca3924f34c51d73bc397fa671c12a94f7cff3 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: the selected tab is already showing its panel; the inactive one ignores clicks</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [role="tab"][aria-selected="true"] { font-weight: 600; }</style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div role="tablist">
      <button type="button" role="tab" aria-selected="true" id="tab-on">Active</button>
      <button type="button" role="tab" aria-selected="false" id="tab-off">Inactive</button>
    </div>
    <div role="tabpanel">Twelve builds ran today.</div>
  </main>
</body>
</html>
```

## gate/fixtures/twoviewstate.html

<!-- embedded-file: gate/fixtures/twoviewstate.html sha256=fb520dfc098cf471baa0d6a169ff0b21fbba5fe4f743cedcfc989c1c09820067 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: two views, only the first declares every required state</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }</style>
</head>
<body>
  <main>
    <section id="first" data-states="filled loading empty error">
      <h1>Builds</h1>
      <div data-when="filled">Twelve builds ran today.</div>
      <div data-when="loading" class="spinner">Loading…</div>
      <div data-when="empty">No builds yet. <button type="button">Start a build</button></div>
      <div data-when="error">The build service did not answer. <button type="button">Try again</button></div>
    </section>
    <section id="second" data-states="filled loading empty">
      <h2>History</h2>
      <div data-when="filled">No older builds.</div>
      <div data-when="loading" class="spinner">Loading…</div>
      <div data-when="empty">Nothing to show. <button type="button">Run one</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/twoviewerror.html

<!-- embedded-file: gate/fixtures/twoviewerror.html sha256=3783dddfe4f567da81ce28f8f233a5bdd1ead78a8b1eb58ad14cfd60d1153039 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Builds: two views in error, one of them marked .readonly</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }</style>
</head>
<body>
  <main>
    <section id="one" class="readonly" data-states="filled error" data-state="error">
      <h1>Builds</h1>
      <div data-when="filled">Twelve builds ran today.</div>
      <div data-when="error">The build service did not answer in time.</div>
    </section>
    <section id="two" data-states="filled error" data-state="error">
      <h2>History</h2>
      <div data-when="filled">No older builds.</div>
      <div data-when="error">The history service did not answer in time.</div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/phoneview.html

<!-- embedded-file: gate/fixtures/phoneview.html sha256=2ce22d4005fe7708d2f40236b4675a9302be615fd43f6bff066844dfade4ced1 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Phone-only view mounted only at narrow widths</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="filled"] > [data-when]:not([data-when~="filled"]),
    [data-state="loading"] > [data-when]:not([data-when~="loading"]),
    [data-state="empty"] > [data-when]:not([data-when~="empty"]),
    [data-state="mobile-only"] > [data-when]:not([data-when~="mobile-only"]) { display: none; }
    .faint { color: #ccc; }
  </style>
</head>
<body>
  <main id="host"><h1>Builds</h1><p>Desktop summary.</p></main>
  <script>
    if (window.innerWidth <= 480) {
      const s = document.createElement('section');
      s.id = 'mobile-sheet';
      s.dataset.states = 'filled loading empty mobile-only';
      s.dataset.state = 'filled';
      s.innerHTML = '<h2>Mobile builds</h2>' +
        '<div data-when="filled"><p>Twelve builds ran today.</p></div>' +
        '<div data-when="loading" class="spinner">Loading…</div>' +
        '<div data-when="empty"><p>No builds yet.</p><button type="button">Run build</button></div>' +
        '<div data-when="mobile-only"><p class="faint">Phone-only notice</p></div>';
      document.getElementById('host').append(s);
    }
  </script>
</body>
</html>
```

## gate/fixtures/pushstate.html

<!-- embedded-file: gate/fixtures/pushstate.html sha256=b82dcdd61d32909af37d2406a29537c573fcb7ca307a1db00b254ffb56e1d2f0 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SPA dialog that updates history and ignores Escape</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [role="dialog"] { position: fixed; top: 40px; left: 40px; padding: 16px; border: 1px solid #111; background: #fff; }</style>
</head>
<body>
  <main>
    <h1>Settings</h1>
    <button type="button" id="open-dlg" aria-haspopup="dialog">Open details</button>
    <div id="dlg" role="dialog" hidden><p>Account details</p></div>
  </main>
  <script>
    document.getElementById('open-dlg').addEventListener('click', () => {
      history.pushState({ dialog: true }, '', '#details');
      document.getElementById('dlg').hidden = false;
    });
  </script>
</body>
</html>
```

## gate/fixtures/opacity.html

<!-- embedded-file: gate/fixtures/opacity.html sha256=8d3514a92fdc77b59c7de524b069b1cb992c3722cfda788df9def703d73fd682 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Translucent text and wrappers lose contrast; zero opacity is unpainted</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #000; background: #fff; }
    #muted-p { opacity: 0.3; }
    .muted-wrap { opacity: 0.35; }
    .card-wrap { background: #000; opacity: 0.3; padding: 8px; }
    #card-p { color: #fff; }
    #tip-zero { opacity: 0; background: #fff; color: #111; }
    .zero-bg { background: #eee; padding: 4px; }
    .zero-wrap { opacity: 0; }
  </style>
</head>
<body>
  <main>
    <h1>Instructions</h1>
    <p id="solid-p">Solid black text passes contrast.</p>
    <p id="muted-p">Translucent paragraph fails contrast.</p>
    <div class="muted-wrap"><p id="wrapped-p">Text in a translucent wrapper fails contrast.</p></div>
    <div class="card-wrap"><p id="card-p">White text on a translucent black card fails contrast.</p></div>
    <p id="tip-zero" role="tooltip">Inactive tooltip hidden with opacity zero.</p>
    <div class="zero-bg"><div class="zero-wrap"><p id="anc-zero">Text inside a zero-opacity ancestor.</p></div></div>
  </main>
</body>
</html>
```

## gate/fixtures/treeitem.html

<!-- embedded-file: gate/fixtures/treeitem.html sha256=ea37a64fa9b1e4d60860c1693d4db570d06fd2303f330158af72dc3e885ce08f -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Selected expandable treeitem with no click handler</title>
  <style>body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [role="treeitem"] { padding: 8px; cursor: pointer; }</style>
</head>
<body>
  <main>
    <h1>Files</h1>
    <div role="tree">
      <div role="treeitem" id="folder" tabindex="0" aria-selected="true" aria-expanded="false">Source folder</div>
    </div>
  </main>
</body>
</html>
```

## gate/fixtures/ignoreorder.html

<!-- embedded-file: gate/fixtures/ignoreorder.html sha256=e6ac62788e47b1f2829677f6a4ae98078a8c08a04c2b1ffef507e4eeeddc4fcc -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Ignored-first elements must not hide unignored-second violations</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .shout { text-transform: uppercase; }
    td { text-align: left; }
    .wide { width: 2000px; height: 8px; }
  </style>
</head>
<body>
  <main>
    <h1>Reports</h1>
    <p><span class="skip shout">Ignored banner</span> <span id="ban-keep" class="shout">Real banner</span></p>
    <p class="skip"><button type="button">Get <strong>started</strong></button></p>
    <button type="button" id="ban-inline">Get <strong>started</strong></button>
    <table><tbody>
      <tr class="skip"><td>42</td></tr>
      <tr><td id="num-keep">99</td></tr>
    </tbody></table>
    <p class="skip">Lorem ipsum dolor sit amet.</p>
    <p id="lorem-keep">Lorem ipsum second paragraph.</p>
    <div class="skip wide">1</div>
    <div class="skip wide">2</div>
    <div class="skip wide">3</div>
    <div class="skip wide">4</div>
    <div class="skip wide">5</div>
    <div class="skip wide">6</div>
    <div id="wide-keep" class="wide">7</div>
  </main>
</body>
</html>
```

## gate/fixtures/movedaction.html

<!-- embedded-file: gate/fixtures/movedaction.html sha256=416da1da90303722ae4c84c08cd792a0dac486ec706d62c8a09f03763dc939eb -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Moving an existing filled-view action into error is not recovery</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    [data-state="filled"] > [data-when]:not([data-when~="filled"]),
    [data-state="error"] > [data-when]:not([data-when~="error"]) { display: none; }
    [data-state="error"] > .header-bar { display: none; }
  </style>
</head>
<body>
  <main>
    <section id="view" data-states="filled error" data-state="filled">
      <h1>Builds</h1>
      <div class="header-bar"><button type="button">Settings</button></div>
      <div data-when="filled"><p>Twelve builds ran today.</p></div>
      <div data-when="error"><p>The build service did not respond in time.</p><button type="button">Settings</button></div>
    </section>
    <section id="override" data-states="filled error" data-state="filled">
      <h2>Deploys</h2>
      <div class="header-bar"><button type="button">Help</button></div>
      <div data-when="filled"><p>All deploys healthy.</p></div>
      <div data-when="error"><p>The deploy service did not respond in time.</p><button type="button" data-recovery>Help</button></div>
    </section>
    <section id="outer" data-states="filled error" data-state="filled">
      <h2>Queue</h2>
      <section id="inner" data-states="filled error" data-state="filled">
        <button type="button">Retry</button>
        <div data-when="filled"><p>Queue worker active.</p></div>
        <div data-when="error"><p>Worker stalled on job.</p><button type="button" data-recovery>Restart</button></div>
      </section>
      <div data-when="filled"><p>Queue empty.</p></div>
      <div data-when="error"><p>The queue service did not respond in time.</p><button type="button">Retry</button></div>
    </section>
  </main>
</body>
</html>
```

## gate/fixtures/fadeclose.html

<!-- embedded-file: gate/fixtures/fadeclose.html sha256=d78ddc0551c6d9ec26a6f0bc945f41a6ab842f9e029e8d31934b2aa82f6666a8 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Animated exit dialog, SPA link removal, and fallback tab role</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    #fade-dlg { position: fixed; top: 40px; left: 40px; padding: 16px; border: 1px solid #111; background: #fff; opacity: 1; transition: opacity 150ms ease-out; }
    #fade-dlg.leaving { opacity: 0; }
    #spa-link { display: inline-block; margin-top: 80px; margin-left: 80px; }
    @media (prefers-reduced-motion: reduce) { #fade-dlg { transition: none; } }
  </style>
</head>
<body>
  <main id="app">
    <h1>Workspace</h1>
    <button type="button" id="open-fade" aria-haspopup="dialog">Open modal</button>
    <div id="fade-dlg" role="dialog" hidden><p>Preferences</p></div>
    <p><a id="spa-link" href="#next" data-gate-click>Open next view</a></p>
    <div role="tablist"><div id="fallback-tab" role="tab button" tabindex="0">Specs</div></div>
  </main>
  <script>
    const dlg = document.getElementById('fade-dlg');
    document.getElementById('open-fade').addEventListener('click', () => {
      dlg.classList.remove('leaving');
      dlg.hidden = false;
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !dlg.hidden) {
        dlg.classList.add('leaving');
        dlg.addEventListener('transitionend', () => { dlg.hidden = true; }, { once: true });
      }
    });
    document.getElementById('spa-link').addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.currentTarget.remove();
      const p = document.createElement('p');
      p.textContent = 'Next view loaded';
      document.getElementById('app').append(p);
    });
  </script>
</body>
</html>
```

## gate/fixtures/urlmuted.html

<!-- embedded-file: gate/fixtures/urlmuted.html sha256=dc8cdcea4f0fdf33c4268b24343d9a2bec223e1efe0e275c0523f6b5a9338fa6 -->
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>URL-driven error adding a presentation class to the same Settings button is not recovery</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .muted { color: #555; }
  </style>
</head>
<body>
  <main>
    <h1>Builds</h1>
    <div class="tools"><button type="button" class="btn">Settings</button></div>
    <p id="view">Twelve builds ran today.</p>
  </main>
  <script>
    if (new URLSearchParams(location.search).get('state') === 'error') {
      document.querySelector('.btn').classList.add('muted');
      document.getElementById('view').textContent = "Couldn't load builds: the build service didn't answer in 10 seconds.";
    }
  </script>
</body>
</html>
```
