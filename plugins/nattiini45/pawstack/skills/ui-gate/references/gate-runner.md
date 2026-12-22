<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/gate/package.json, package-lock.json, run.mjs, probe.mjs, walk.mjs, compare.mjs. Changes: run.mjs: an ignore: selector is a CSS selector, and a finding is dropped only when its element(s) sat inside a match when and where the finding was made (rules, states, break pass and interaction record that per finding); every default output folder name ends in a hash of the full page path or URL, query included; a page with no --bg custom property on :root is checked in audit mode by default (upstream: R00 error unless --audit); new --tokens flag restores the R00 stop; --audit with --tokens exits 2; an unknown or missing --type value exits 2 with the usage line, and playwright loads only after the argument checks (upstream: any --type was accepted, so a typo skipped the app-only S01 state checks and passed); default output is out/<page-slug>/ beside run.mjs (upstream: .gate/ next to the page, inside the project); report.json and the summary line name the mode. walk.mjs: typed text is never echoed (a step reads type <n> (<count> characters)) and no field's or editable area's contents are printed, only (filled, <count> characters); the on-screen text leaves out what fields hold and query values in the address read …; labels and on-screen text are gathered text node by text node, skipping everything inside a field or editable area whatever the page's CSS; a select shows only how many options it has and whether one is chosen, and the select command's option is not echoed; start reserves the folder (an exclusive state file) before Chromium starts, refuses while a walk runs or is opening its page and never takes over a dead walk's state (stop clears it); the walk hands its port to the start command, which alone publishes it (written whole, with a random session), and a start that times out ends the walk before giving the reservation back; commands go only to a walk whose side-effect-free health check answers with that session within 2 s (a silent port is reported; while the walk's recorded process still runs its session, read from procfs or else ps -ww, stop keeps the folder however its port behaves; a start record is matched by when its process began, read the same way on the same machine (ps in UTC and the C locale), so a reused pid is cleared and a record from another machine or reading is kept; a live process neither can identify keeps the folder too, with a note on clearing it by hand and no advice to end it), so no hidden look renumbers the controls, and a command waits at most 60 s; the idle timer is armed before the port is handed out; a walk that ends removes the state file only if it still names its session. run.mjs, compare.mjs: --name=value is read as --name value for valued options, a bare flag given a value, a valued option given twice or without a value, a second page argument and an unknown option exit 2 (upstream: --type=app fell back to landing); a URL answering HTTP 400 or above fails the run before any check unless --allow-http-error (upstream: the error page was graded); report.json keeps every state and width a finding was seen at. run.mjs: a DESIGN.md gate block with CRLF line endings is read. walk.mjs: walk state file is out/walk-state.json beside walk.mjs (upstream: the OS temp dir). compare.mjs: each run writes to a fresh out/compare/run-* folder beside compare.mjs (upstream: .gate/compare next to the first page, reused); a variant whose gate run fails or writes no report for that page and type fails the comparison with exit 1 and no sheet (upstream: an earlier run's report could be shown); an unknown --type exits 2. package.json: named ui-gate, playwright pinned to exactly 1.65.0 (upstream ^1.65.0), engines node >=20; package-lock.json regenerated for it (same playwright and playwright-core 1.65.0 integrity hashes as upstream). probe.mjs: stable elements (title, nav, toolbar) are keyed by id, else tag, classes, text and their place among same-named elements counting hidden ones, with a fallback when the text changes of the same tag and classes at the same place among same-tag siblings, not by their index among the visible ones (upstream: one stable element hiding in a state shifted every later key, so their moves went unchecked). probe.mjs: S05 counts only actions in the state's own data-when blocks or marked data-recovery, only actions the state adds: in blocks whose nearest view is showing that state and in that same view (a display: contents block counts through its actions) or, with ?state=, outside the page chrome, never disabled or inert, and never one the same view's filled snapshot also shows (for ?state= without filled, the page loaded without ?state, dropped from a direct link too; in markup with no filled view, only actions in a block for that state alone), checked per view on screen showing the state (a view hidden at that width is skipped), its error text too (from its own blocks for the state, or the page with ?state=, less what the same view's baseline shows, or with none only blocks for the state alone, nested ones included; never a control's label, text a control or ARIA widget (composite ones and splitters, role=separator or a native hr, with any tabindex included, a role list read by its first ARIA role) names through aria-labelledby, or a heading in a block shared with other states), and an unkeyed action is known by kind and accessible name (aria-labelledby read from the referenced element itself, its whole subtree when that label is itself hidden (visibility: collapse included) or under a removed subtree, aria-label, image alt, then visible content, text made visible again under an invisible wrapper included; landmark roles count as chrome) and matches the baseline by place, kind and name without numbers when unclaimed; data-recovery always counts (upstream: any button in the view, a toolbar included); the hover, press and click steps return ignore membership read at that moment; every overflowing element is returned for K01. probe.mjs: stateGroups() reports each markup view's states and ignore scope, stateInfo views carry their ignore membership for S05, arm() records an already-selected tab (aria-selected=true) and the armed document's timeOrigin, hold() reports selected. states.mjs: S01/S02 check required and nice states for every markup view (naming the incomplete view) and only page-wide for ?state= pages; S05 passes each view's ignore membership. interact.mjs: clicking a trigger that navigates treats the committed document change as a response (framenavigated or a destroyed context whose new document differs) and skips the old document's film and Escape probes; an already-selected tab is exempt from B05. compare.mjs: accepts and validates --states and --design, excludes their values from the page list, and forwards both to each child run. Licence notice: NOTICE.md in this skill's folder. -->
# Gate runner

The entry points: `run.mjs` (the gate), `walk.mjs` (the code-blind browser for `references/walkthrough.md`), `compare.mjs` (the variant sheet), `probe.mjs` (the in-page helper the others inject), plus the pinned `package.json` and its lockfile. Flags and outputs: `references/gate-usage.md`.

Unpack into a scratch folder, never into the project (SKILL.md step 1):

```
python3 scripts/embedded_files.py check references/*.md
python3 scripts/embedded_files.py extract references/gate-*.md --out <scratch>
```

## gate/package.json

<!-- embedded-file: gate/package.json sha256=a40c8bf84bc2c52ffb712f9cb845bfeb5c3379b0a4bb88665fb1e75a8b060490 -->
```json
{
  "name": "ui-gate",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=20"
  },
  "scripts": {
    "test": "node test.mjs"
  },
  "dependencies": {
    "playwright": "1.65.0"
  }
}
```

## gate/package-lock.json

<!-- embedded-file: gate/package-lock.json sha256=444b1c3578688fd8032f9398b84654ce93472823729607680b4866525db5a9cf -->
```json
{
  "name": "ui-gate",
  "lockfileVersion": 3,
  "requires": true,
  "packages": {
    "": {
      "name": "ui-gate",
      "dependencies": {
        "playwright": "1.65.0"
      },
      "engines": {
        "node": ">=20"
      }
    },
    "node_modules/playwright": {
      "version": "1.65.0",
      "resolved": "https://registry.npmjs.org/playwright/-/playwright-1.65.0.tgz",
      "integrity": "sha512-F3AMWcR44qMBt4kq+6Kb6mX7bjGXshktKFOPULd7reED6ZJWevjbNRqysP7q+AATE9kdPEZBibex1BYsvpVoeA==",
      "license": "Apache-2.0",
      "dependencies": {
        "playwright-core": "1.65.0"
      },
      "bin": {
        "playwright": "cli.js"
      },
      "engines": {
        "node": ">=20"
      }
    },
    "node_modules/playwright-core": {
      "version": "1.65.0",
      "resolved": "https://registry.npmjs.org/playwright-core/-/playwright-core-1.65.0.tgz",
      "integrity": "sha512-vNSKgH6YqtN7cdT/L334zo0a+YwkrpicyrHJlWWPIm/Q+Nn2SWInil01oT0mbu96U4GgoRtCYQD9CzJQgju+lA==",
      "license": "Apache-2.0",
      "bin": {
        "playwright-core": "cli.js"
      },
      "engines": {
        "node": ">=20"
      }
    }
  }
}
```

## gate/run.mjs

<!-- embedded-file: gate/run.mjs sha256=8a592a9ad1b4320cb63e49b9fa16e889f782d10f616705de0639e8baa6adbff6 -->
````js
#!/usr/bin/env node
// Adapted from sorrycc/skills frontend-rails gate (MIT); pawstack changes: references/gate-runner.md.
// Usage: node run.mjs <page.html|url> [--type landing|app|report] [--dark] [--audit|--tokens] [--states a,b]
//                     [--no-interact] [--no-break] [--out dir] [--design DESIGN.md]
// A page with no --bg custom property on :root is checked in audit mode; --tokens makes that an R00 error instead.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { audit } from './rules.mjs';
import { probe } from './probe.mjs';
import { interact } from './interact.mjs';
import { nocopy, states, stress } from './states.mjs';

const USAGE = 'usage: node run.mjs <page.html|url> [--type landing|app|report] [--dark] [--audit|--tokens] [--states a,b] [--no-interact] [--no-break] [--out dir] [--design DESIGN.md] [--allow-http-error]';
// --name=value is the same as --name value; an option the gate doesn't know exits 2 instead of being ignored.
const VALUED = ['--type', '--out', '--design', '--states'], BARE = ['--dark', '--audit', '--tokens', '--no-interact', '--no-break', '--allow-http-error'];
const args = process.argv.slice(2).flatMap((a) => (VALUED.includes(a.split('=')[0]) && a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]));
// Each valued option at most once, with a value that is neither empty nor another option.
for (const name of VALUED) {
  const at = args.flatMap((a, i) => (a === name ? [i] : []));
  const value = args[at[0] + 1];
  if (at.length > 1 || (at.length && (!value || value.startsWith('--')))) {
    console.log(`${name} ${at.length > 1 ? 'is given more than once' : 'needs a value'}\n${USAGE}`);
    process.exit(2);
  }
}
const strange = args.filter((a, i) => a.startsWith('--') && !VALUED.includes(a) && !BARE.includes(a) && !VALUED.includes(args[i - 1]));
if (strange.length) {
  const bare = BARE.find((b) => strange[0].startsWith(b + '='));
  console.log(`${bare ? `${bare} takes no value` : `unknown option ${strange[0]}`}\n${USAGE}`);
  process.exit(2);
}
// One page per run: a second plain argument is a mistake (for example a value after a bare flag), not something to drop.
const plain = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
if (plain.length > 1) {
  console.log(`unexpected argument ${plain[1]}\n${USAGE}`);
  process.exit(2);
}
const flag = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const target = args.find((a, i) => !a.startsWith('--') && !['--type', '--out', '--design', '--states'].includes(args[i - 1]));
if (!target) {
  console.log(USAGE);
  process.exit(2);
}
const isUrl = /^https?:\/\//.test(target);
const type = flag('--type', 'landing');
if (!['landing', 'app', 'report'].includes(type)) {
  console.log(`unknown --type ${JSON.stringify(type ?? '')}: use landing, app or report\n${USAGE}`);
  process.exit(2);
}
const pageDir = isUrl ? process.cwd() : dirname(resolve(target));
const here = dirname(fileURLToPath(import.meta.url));
const slug = ((isUrl ? new URL(target).host + new URL(target).pathname : basename(target)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'page')
  + '-' + createHash('sha256').update(isUrl ? target : resolve(target)).digest('hex').slice(0, 8);
const outDir = resolve(flag('--out', join(here, 'out', slug)));
const widths = [1440, 768, 390];
const schemes = args.includes('--dark') || type === 'report' ? ['light', 'dark'] : ['light'];

// DESIGN.md ```gate block, one rule per line:
//   ignore: R07 .pricing        skip a rule (optionally only where the selector matches)
//   ban: backdrop-filter        any use of a property is an error; "ban: text-transform: uppercase" bans one value
//   ban-text: Get started       this wording is an error
//   verb: delete                the one word for that action; its synonyms become errors
//   freq: constant .palette     how often it's seen (constant | often); decides whether it may animate
//   states: filled loading empty error states the page shows for ?state=<name> (when it has no data-states markup)
function findDesign() {
  const given = flag('--design');
  if (given) return resolve(given);
  for (let d = pageDir; ; d = dirname(d)) {
    if (existsSync(join(d, 'DESIGN.md'))) return join(d, 'DESIGN.md');
    if (dirname(d) === d) return null;
  }
}
const designPath = findDesign();
const ignores = [], bans = [], banText = [], verbs = [], freq = [];
let urlStates = (flag('--states', '') || '').split(/[\s,]+/).filter(Boolean);
if (designPath) {
  let rawDesign;
  try { rawDesign = readFileSync(designPath, 'utf8'); }
  catch (e) {
    console.log(`cannot read --design file ${designPath}: ${e.code || e.message}`);
    process.exit(2);
  }
  const block = rawDesign.replace(/\r\n?/g, '\n').match(/```gate\n([\s\S]*?)```/);
  for (const line of block ? block[1].split('\n') : []) {
    const [k, ...rest] = line.replace(/(^|\s)#(\s.*)?$/, '').trim().split(/:\s*/);
    const v = rest.join(':').trim();
    if (!v) continue;
    if (k === 'ignore') { const [id, ...s] = v.split(/\s+/); ignores.push({ id, sel: s.join(' ') }); }
    if (k === 'ban') bans.push(v);
    if (k === 'ban-text') banText.push(v);
    if (k === 'verb') verbs.push(v.toLowerCase());
    if (k === 'freq') { const [level, ...s] = v.split(/\s+/); if (s.length) freq.push({ level, sel: s.join(' ') }); }
    if (k === 'states' && !urlStates.length) urlStates = v.split(/[\s,]+/).filter(Boolean);
  }
}
if (args.includes('--audit') && args.includes('--tokens')) {
  console.log('--audit and --tokens exclude each other');
  process.exit(2);
}
const opts = { type, bans, banText, verbs, freq, audit: args.includes('--audit'), tokens: args.includes('--tokens'), scopes: [...new Set(ignores.map((ig) => ig.sel).filter(Boolean))], ignores: ignores.filter((ig) => ig.sel) };
let mode = opts.audit ? 'audit' : opts.tokens ? 'tokens' : null;

const { chromium } = await import('playwright'); // after argument checks, so bad arguments exit 2 even without dependencies
let browser;
const launchArgs = ['--allow-file-access-from-files'];
try { browser = await chromium.launch({ args: launchArgs }); } catch { browser = await chromium.launch({ channel: 'chrome', args: launchArgs }); }
mkdirSync(outDir, { recursive: true });
const url = isUrl ? target : pathToFileURL(resolve(target)).href;
const merged = new Map();
const shots = [], extra = [];

// A scoped ignore is a CSS selector. Each finding carries, for every such selector, whether the element(s) it is about
// sat inside a match when the finding was made (f.in); the ignore drops it only then. Page-wide findings carry none.
const scopes = [...new Set(ignores.map((ig) => ig.sel).filter(Boolean))];
let scopesChecked = false;
const record = async (page, list, tag) => {
  if (!scopesChecked) {
    scopesChecked = true;
    for (const s of await page.evaluate(() => window.__gate.badScopes())) console.log(`ignore selector ${JSON.stringify(s)} is not valid CSS, so it drops nothing`);
  }
  for (const f of list) {
    if (ignores.some((ig) => ig.id === f.id && (!ig.sel || (f.in && f.in[ig.sel] === true)))) continue;
    const key = `${f.id}|${f.sev}|${f.sel}|${f.detail}`;
    if (!merged.has(key)) merged.set(key, { id: f.id, sev: f.sev, sel: f.sel, detail: f.detail, at: [] });
    const at = f.at || tag;
    if (!merged.get(key).at.includes(at)) merged.get(key).at.push(at);
  }
};
const open = async (scheme, reducedMotion = 'no-preference') => {
  const context = await browser.newContext({ colorScheme: scheme, reducedMotion, viewport: { width: 1440, height: 900 } });
  await context.addInitScript(probe, scopes);
  const page = await context.newPage();
  const load = async (to = url) => {
    const res = await page.goto(to, { waitUntil: 'load' });
    // An HTTP error page is not the page under review: stop rather than grade it (unless --allow-http-error).
    if (res && res.status() >= 400 && !args.includes('--allow-http-error')) {
      console.log(`gate: ${to} answered HTTP ${res.status()}, so there is nothing to check. Fix the preview (or pass --allow-http-error to check an error page on purpose).\nRESULT: FAIL`);
      await browser.close();
      process.exit(1);
    }
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
  };
  return { context, page, load };
};

// 1. How it looks: every width, light and dark
for (const scheme of schemes) {
  const { context, page, load } = await open(scheme);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await load();
    const tag = `${width}${scheme === 'dark' ? '-dark' : ''}`;
    const shot = join(outDir, `${tag}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    shots.push(shot);
    if (!mode) mode = (await page.evaluate(() => !!getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())) ? 'tokens' : 'audit';
    await record(page, await page.evaluate(audit, { ...opts, width }), tag);
  }
  await context.close();
}

// 2. Reduced motion: fades may stay, movement may not
{
  const { context, page, load } = await open('light', 'reduce');
  await load();
  await record(page, await page.evaluate(audit, { ...opts, width: 1440, reduced: true }), 'reduced-motion');
  await context.close();
}

// 3. How it behaves: states, long content, then hands on
{
  const { context, page, load } = await open('light');
  const auditAt = async (width, tag) => record(page, await page.evaluate(audit, { ...opts, width }), tag);
  const run = async (step, tag) => { const r = await step; await record(page, r.found, tag); extra.push(...r.shots); };
  await run(states(page, { load, url, type, urlStates, outDir, auditAt, ignores: opts.ignores }), 'states');
  extra.push(...await nocopy(page, { load, outDir }));
  if (!args.includes('--no-break')) await run(stress(page, { load, outDir, ignores: opts.ignores }), 'break');
  if (!args.includes('--no-interact')) await run(interact(page, { load, outDir, ignores: opts.ignores }), 'interact');
  await context.close();
}
await browser.close();

const findings = [...merged.values()].sort((a, b) => a.id.localeCompare(b.id));
const errors = findings.filter((f) => f.sev === 'error');
const warns = findings.filter((f) => f.sev === 'warn');
writeFileSync(join(outDir, 'report.json'), JSON.stringify({ target, type, mode, design: designPath, errors, warnings: warns, screenshots: shots, extra }, null, 2));

const line = (f) => `  ${f.id} @${f.at.join(',')}  ${f.sel} — ${f.detail}`;
const print = (title, list) => {
  if (!list.length) return;
  console.log(title);
  const perRule = {};
  for (const f of list) {
    perRule[f.id] = (perRule[f.id] || 0) + 1;
    if (perRule[f.id] <= 6) console.log(line(f));
    else if (perRule[f.id] === 7) console.log(`  ${f.id} … more in report.json`);
  }
};
const names = (list) => list.map((s) => s.split('/').pop().replace('.png', '')).join(',');
console.log(`gate: ${target} (${type}, ${mode} mode) — ${errors.length} errors, ${warns.length} warnings${designPath ? `, rules from ${designPath}` : ''}`);
print('ERRORS (must fix)', errors);
print('WARNINGS (fix if easy)', warns);
console.log(`screenshots: ${outDir}/{${names(shots)}}.png`);
if (extra.length) console.log(`states, motion strips, break, no-copy: ${outDir}/{${names(extra)}}.png`);
console.log(`report: ${join(outDir, 'report.json')}`);
console.log(errors.length ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(errors.length ? 1 : 0);
````

## gate/probe.mjs

<!-- embedded-file: gate/probe.mjs sha256=9ad5c84daa6b25cc30206f16f2f4aa55e6aa2cdcde8ddf5bf88897777717b664 -->
```js
// Adapted from sorrycc/skills frontend-rails gate (MIT); pawstack changes: references/gate-runner.md.
// Installed in every page before its own scripts run (context.addInitScript).
// Gives the Node side (interact.mjs, states.mjs) a handle on the page: window.__gate.
// Must stay self-contained: no imports, no outer variables.
export function probe(scopes = []) {
  const clicks = new Set();
  const listen = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (type === 'click' && this instanceof Element) clicks.add(this);
    return listen.call(this, type, ...rest);
  };
  const cs = (el) => getComputedStyle(el);
  const CONTROLS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [tabindex]:not([tabindex="-1"])';
  const PRESS = 'button, [role="button"], .btn, input[type="submit"], input[type="button"]';
  const NON_ROLE_TRIGGERS = '[popovertarget], [commandfor], [aria-expanded], [aria-haspopup], summary, [data-gate-click]';
  const STABLE = 'h1, h2, nav a, header a, header button, [role="toolbar"] > *, [data-stable]';
  const BUSY = '.skeleton, .spinner, [aria-busy="true"], [role="progressbar"]';
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const ARIA = new Set(('alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox comment ' +
    'complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img image ' +
    'insertion link list listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note ' +
    'option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton ' +
    'status strong subscript suggestion superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem').split(' '));
  const roleOf = (e) => (e.getAttribute('role') || '').trim().toLowerCase().split(/\s+/).find((r) => ARIA.has(r)) || '';
  const triggerEls = () => G.list(`${NON_ROLE_TRIGGERS}, [role]`).filter((e) => roleOf(e) === 'tab' || e.matches(NON_ROLE_TRIGGERS));

  const G = (window.__gate = {
    clicks,
    armSeq: 0,
    // For each DESIGN.md ignore selector: is this element inside it, right now?
    within(el) { return Object.fromEntries(scopes.map((s) => { try { return [s, !!el.closest(s)]; } catch { return [s, false]; } })); },
    badScopes() { return scopes.filter((s) => { try { document.querySelector(s); return false; } catch { return true; } }); },
    sel(el) {
      let s = el.tagName.toLowerCase();
      if (el.id) return `${s}#${el.id}`;
      const cls = [...el.classList].slice(0, 2);
      if (cls.length) s += '.' + cls.join('.');
      const t = el.textContent.trim().replace(/\s+/g, ' ');
      return t && t.length <= 24 ? `${s} "${t}"` : s;
    },
    visible(el) {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && cs(el).visibility !== 'hidden';
    },
    // Identity that survives other elements leaving the page: the id, else tag, classes and text.
    ident(el) {
      if (el.dataset.stable) return `[data-stable=${el.dataset.stable}]`; // the page's own name for it wins
      if (el.id) return `#${el.id}`;
      return `${el.tagName.toLowerCase()}${[...el.classList].map((c) => '.' + c).join('')} "${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60)}"`;
    },
    // Fallback identity when the text changes between states: the id, else the path from <body>, counting each step
    // among siblings of the same tag only, so a sibling of another kind leaving the page does not renumber it.
    path(el) {
      const steps = [];
      for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
        if (e.id) { steps.unshift(`#${e.id}`); break; }
        steps.unshift(`${e.tagName.toLowerCase()}:${[...e.parentElement.children].filter((c) => c.tagName === e.tagName).indexOf(e) + 1}`);
      }
      return steps.join('>');
    },
    // Layout box, ignoring transforms: a press scale or hover lift is not a layout shift.
    box(el) {
      let x = 0, y = 0;
      for (let e = el; e; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
      return [x, y, el.offsetWidth, el.offsetHeight];
    },
    sig(el) {
      const s = cs(el);
      return ['transform', 'translate', 'scale', 'backgroundColor', 'color', 'boxShadow', 'opacity', 'borderTopColor', 'filter', 'outlineColor', 'outlineWidth', 'outlineStyle', 'textDecorationLine'].map((p) => s[p]).join('|');
    },
    list(q) {
      return [...document.querySelectorAll(q)].filter((e) => e instanceof HTMLElement && G.visible(e) && !e.disabled && !e.closest('[inert]'));
    },
    snap() {
      return G.tracked.map((e) => [...G.box(e), e.scrollWidth > e.clientWidth + 1 && /hidden|clip/.test(cs(e).overflowX) ? 1 : 0]);
    },

    // ---- hover and press
    collect() {
      G.items = G.list(CONTROLS);
      // watched for movement: every control and everything that holds text
      G.tracked = [...document.body.querySelectorAll('*')]
        .filter((e) => e instanceof HTMLElement && e.offsetWidth > 0 && (e.matches(CONTROLS) || ownText(e))).slice(0, 1500);
      G.rest = new Map(G.items.map((e) => [e, G.sig(e)]));
      return G.items.map((e) => ({ sel: G.sel(e), in: G.within(e), press: e.matches(PRESS) }));
    },
    aim(i) {
      const el = G.items[i];
      if (!el.isConnected || !G.visible(el)) return null;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) return null; // covered, or an inline link wrapped over two lines
      G.before = G.snap();
      return { x, y };
    },
    hovered(i, x, y) {
      const el = G.items[i], after = G.snap(), moved = [], cut = [];
      G.tracked.forEach((e, k) => {
        const a = G.before[k], b = after[k];
        if (!a[2] || !b[2]) return; // appeared or went away: that's not a shift
        const d = [0, 1, 2, 3].map((j) => Math.round(b[j] - a[j]));
        if (d.some((v) => Math.abs(v) > 1)) moved.push(`${G.sel(e)} (x ${d[0]}, y ${d[1]}, w ${d[2]}, h ${d[3]})`);
        if (!a[4] && b[4]) cut.push(G.sel(e));
      });
      return { moved, cut, off: !el.contains(document.elementFromPoint(x, y)), sig: G.sig(el), in: G.within(el) };
    },

    // ---- click triggers
    open() {
      return [...document.querySelectorAll(':popover-open:not([popover="manual"]), dialog[open], [role="dialog"], [role="menu"], [role="listbox"]')].filter(G.visible);
    },
    triggers() { return triggerEls().map((e) => ({ sel: G.sel(e), in: G.within(e) })); },
    arm(i) {
      const el = triggerEls()[i];
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) return null;
      G.trig = el;
      G.trigBox = G.box(el);
      G.trigIn = G.within(el);
      G.openBefore = G.open().length;
      G.trigSelected = roleOf(el) === 'tab' && el.getAttribute('aria-selected') === 'true';
      G.armDoc = `${performance.timeOrigin}:${++G.armSeq}`;
      G.running = new Set(document.getAnimations());
      G.mutated = false;
      new MutationObserver(() => { G.mutated = true; }).observe(document.body, { attributes: true, childList: true, characterData: true, subtree: true });
      return { x, y, doc: G.armDoc };
    },
    // Freeze whatever is animating so it can be stepped through frame by frame.
    hold() {
      G.anims = document.getAnimations().filter((a) => !G.running.has(a) && a.effect && a.effect.getComputedTiming().endTime !== Infinity);
      let end = 0, others = 0;
      for (const a of G.anims) {
        a.pause();
        if (!/^(display|overlay)$/.test(a.transitionProperty || '')) end = Math.max(end, a.effect.getComputedTiming().endTime);
        if (a.effect.target && !G.trig.contains(a.effect.target)) others++;
      }
      const now = G.open().length, connected = G.trig.isConnected, b = connected ? G.box(G.trig) : null;
      return {
        end: Math.round(end),
        responded: G.mutated || now !== G.openBefore || others > 0,
        opened: now > G.openBefore,
        selected: G.trigSelected,
        moved: !!b && (Math.abs(b[0] - G.trigBox[0]) > 1 || Math.abs(b[1] - G.trigBox[1]) > 1),
        in: connected ? G.within(G.trig) : G.trigIn,
      };
    },
    seek(t) {
      for (const a of G.anims) a.currentTime = Math.max(0, Math.min(t, a.effect.getComputedTiming().endTime - 1));
    },
    // Area to film: the trigger plus everything that animates, measured near the end state.
    clip() {
      const rects = [G.trig, ...G.anims.map((a) => a.effect.target), ...G.open()].filter((e) => e && e.isConnected).map((e) => e.getBoundingClientRect()).filter((r) => r.width);
      const l = Math.max(0, Math.min(...rects.map((r) => r.left)) - 24), t = Math.max(0, Math.min(...rects.map((r) => r.top)) - 24);
      const r = Math.min(innerWidth, Math.max(...rects.map((q) => q.right)) + 24), b = Math.min(innerHeight, Math.max(...rects.map((q) => q.bottom)) + 24);
      return { x: l, y: t, width: Math.max(1, r - l), height: Math.max(1, b - t) };
    },
    release() { for (const a of G.anims) { G.running.add(a); try { a.finish(); } catch { /* already gone */ } } },

    // ---- keyboard
    focused() {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      return { sel: G.sel(el), in: G.within(el), known: G.rest.has(el), same: G.rest.get(el) === G.sig(el) };
    },

    // ---- view states
    stateGroups() {
      return [...document.querySelectorAll('[data-states]')].map((r) => ({ sel: G.sel(r), in: G.within(r), states: r.dataset.states.split(/[\s,]+/).filter(Boolean) }));
    },
    setState(name) {
      for (const r of document.querySelectorAll('[data-states]')) if (r.dataset.states.split(/[\s,]+/).includes(name)) r.dataset.state = name;
    },
    stateInfo(name) {
      const roots = [...document.querySelectorAll('[data-states]')];
      const scope = roots.length ? roots : [document.querySelector('main') || document.body];
      const inScope = (q) => scope.flatMap((r) => [...r.querySelectorAll(q)]).filter(G.visible);
      const firstWhen = document.querySelector('[data-when]');
      return {
        height: scope.reduce((h, r) => h + r.offsetHeight, 0),
        busy: inScope(BUSY).length,
        // Recovery is an action the state adds, kept per view showing the state so one view's retry never covers another's
        // (one entry for the whole page without markup). In a view: actions inside its blocks for this state and in that same
        // view, not a nested one; without markup: actions outside the page chrome. states.mjs drops any the same view's
        // filled snapshot also shows (a toolbar in a block shared by several states, or an action moved from the filled view);
        // with no filled snapshot only actions in a block for this state alone count ("sole"). One marked data-recovery always
        // counts ("own") in its own view, or in every view when it sits outside them. A disabled or inert action is no way
        // forward; a block needs no box of its own (display: contents). A view the page hides at this width (display: none on
        // it or above it) is not on screen and is skipped. Each view also carries its visible text, never a nested view's or a
        // control's label: all of it ("shows", the baseline a later state is compared with) and what may explain this state
        // ("said": its own blocks for the state, else its text less headings and page chrome; "alone": only blocks for this
        // state alone, less headings, for a view with no baseline). states.mjs drops from "said" whatever the same view's
        // baseline also shows, so a heading kept in every state, or in a block shared with another state, never passes for the
        // explanation. An action is known by its id or data-stable, else by kind and accessible name (aria-labelledby,
        // aria-label, text, title), so two icon-only buttons with different names differ; it also carries its place, kind and
        // name without numbers or marks, so a button whose badge or count changes is still the same button.
        views: (() => {
          const shown = (r) => { for (let e = r; e; e = e.parentElement) if (cs(e).display === 'none') return false; return true; };
          const range = document.createRange();
          // An element's role is the first token of its role list that ARIA defines (a fallback list such as "listbox group"
          // is a listbox), else its native kind. Controls are native ones and every interactive or composite widget role,
          // so their labels never pass for explanation text; headings and page chrome resolve the same way.
          const WIDGET = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'slider',
            'spinbutton', 'textbox', 'searchbox', 'combobox', 'treeitem', 'gridcell', 'listbox', 'radiogroup', 'tree', 'grid', 'treegrid', 'menu', 'menubar',
            'tablist', 'scrollbar']);
          // A separator (role="separator", or a native <hr> with no role of its own) is a control, a splitter, when it can take
          // focus (any tabindex, -1 included); a static one is structure.
          const isControl = (e) => WIDGET.has(roleOf(e)) || ((roleOf(e) || (e.matches('hr') ? 'separator' : '')) === 'separator' && e.hasAttribute('tabindex')) || (!roleOf(e) && e.matches('button, a[href], input, select, textarea, label, [contenteditable]'));
          const isHeading = (e) => roleOf(e) === 'heading' || (!roleOf(e) && e.matches('h1, h2, h3, h4, h5, h6'));
          const isChrome = (e) => ['toolbar', 'menubar', 'navigation', 'banner', 'complementary', 'contentinfo'].includes(roleOf(e)) || (!roleOf(e) && e.matches('header, nav, aside, footer'));
          const up = (e, test) => { for (let x = e; x; x = x.parentElement) if (test(x)) return true; return false; };
          const plain = (e) => isControl(e) || isHeading(e) || isChrome(e);
          // Text that names a control through aria-labelledby is that control's label, not an explanation.
          const labels = [...document.querySelectorAll('[aria-labelledby]')].filter(isControl)
            .flatMap((e) => e.getAttribute('aria-labelledby').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean));
          const segments = (froms, root, skip, keep = () => true) => {
            const out = [];
            for (const from of froms) {
              for (let t, w = document.createTreeWalker(from, NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
                const p = t.parentElement, s = t.data.trim().replace(/\s+/g, ' ');
                if (!s || (root && p.closest('[data-states]') !== root) || up(p, skip) || labels.some((l) => l.contains(p)) || !keep(p) || cs(p).visibility !== 'visible') continue;
                range.selectNodeContents(t);
                if (range.getClientRects().length) out.push(s);
              }
            }
            return out;
          };
          const says = (root) => {
            if (!root) { const all = segments(scope, null, isControl); return { shows: all, said: all, alone: segments(scope, null, plain) }; }
            const mine = [...root.querySelectorAll('[data-when]')].filter((b) => b.closest('[data-states]') === root && b.dataset.when.split(/[\s,]+/).includes(name));
            const blocks = mine.filter((b) => !mine.some((o) => o !== b && o.contains(b)));
            const shows = segments([root], root, isControl);
            // Blocks for this state alone are picked before nesting is resolved, so one inside a shared wrapper still counts;
            // with none, nothing in the view explains the state on its own.
            const only = mine.filter((b) => b.dataset.when.split(/[\s,]+/).filter(Boolean).length === 1);
            const alone = only.filter((b) => !only.some((o) => o !== b && o.contains(b)));
            // A heading counts only inside a block for this state alone: one in a block shared with other states (loading
            // and error) titles the view, whatever the baseline shows.
            const own = (p) => !up(p, isHeading) || p.closest('[data-when]')?.dataset.when.split(/[\s,]+/).filter(Boolean).length === 1;
            return { shows, said: blocks.length ? segments(blocks, root, isControl, own) : segments([root], root, plain), alone: segments(alone, root, plain) };
          };
          const usable = (e) => e.matches('button, a[href]') && G.visible(e) && !e.matches(':disabled') && !e.closest('[inert], [aria-disabled="true"]');
          const views = roots.length
            ? roots.filter((r) => r.dataset.state === name && shown(r)).map((r) => ({ key: String(roots.indexOf(r)), sel: G.sel(r), root: r, in: G.within(r), found: new Map() }))
            : [{ key: 'page', sel: 'page', root: null, in: undefined, found: new Map() }];
          const note = (v, e, how) => { if (v.found.get(e) !== 'marked' && v.found.get(e) !== true) v.found.set(e, how); };
          for (const b of document.querySelectorAll('[data-when]')) {
            const v = views.find((x) => x.root && x.root === b.closest('[data-states]')), when = b.dataset.when.split(/[\s,]+/).filter(Boolean);
            if (!v || !when.includes(name)) continue;
            for (const e of [b, ...b.querySelectorAll('button, a[href]')]) if (e.closest('[data-states]') === v.root) note(v, e, when.length === 1);
          }
          if (!roots.length) for (const e of inScope('button, a[href]')) if (!up(e, isChrome)) note(views[0], e, false);
          for (const e of document.querySelectorAll('[data-recovery]')) {
            const home = e.closest('[data-states]');
            for (const v of views) if (!home || !v.root || home === v.root) v.found.set(e, 'marked');
          }
          // Accessible name, after the accname steps that tell actions apart: aria-labelledby (each referenced element read
          // itself, its own aria-label or alt first), aria-label, an image's alt or a button input's value, then the content
          // (text, and descendants named the same way), then title. Hidden content is skipped, except throughout a
          // referenced label that is itself hidden (on it or above it): its whole subtree counts.
          const hiddenEl = (e) => e.hidden || e.getAttribute('aria-hidden') === 'true' || cs(e).display === 'none' || cs(e).visibility !== 'visible';
          // A referenced label is hidden by its own computed style (which honours a visibility override inside a hidden
          // wrapper) or by an ancestor that removes its whole subtree (display: none, the hidden attribute, aria-hidden).
          const hiddenUp = (e) => {
            if (hiddenEl(e)) return true;
            for (let x = e.parentElement; x; x = x.parentElement) if (x.hidden || x.getAttribute('aria-hidden') === 'true' || cs(x).display === 'none') return true;
            return false;
          };
          // Outside a hidden referenced label, a removed subtree (display: none, hidden, aria-hidden) gives nothing, while an
          // element that is only invisible (visibility) gives nothing of its own but its children may be visible again.
          const removed = (e) => e.hidden || e.getAttribute('aria-hidden') === 'true' || cs(e).display === 'none';
          const nameOf = (e, withHidden, inLabel) => {
            if (!withHidden && removed(e)) return '';
            const veiled = !withHidden && cs(e).visibility !== 'visible';
            if (!veiled) {
              const ids = inLabel ? [] : (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
              const by = ids.map((id) => document.getElementById(id)).filter(Boolean).map((r) => nameOf(r, hiddenUp(r), true)).join(' ').trim();
              if (by) return by;
              const label = (e.getAttribute('aria-label') || '').trim();
              if (label) return label;
              if (e.matches('img, area, input[type="image"]')) return (e.getAttribute('alt') || '').trim();
              if (e.matches('input[type="button"], input[type="submit"], input[type="reset"]')) return (e.value || '').trim();
            }
            const inner = [...e.childNodes].map((c) => (c.nodeType === Node.TEXT_NODE ? (veiled ? '' : c.data) : c.nodeType === Node.ELEMENT_NODE ? ` ${nameOf(c, withHidden, inLabel)} ` : '')).join('').trim();
            return inner || (veiled ? '' : (e.getAttribute('title') || '').trim());
          };
          const named = (e) => nameOf(e, false, false).replace(/\s+/g, ' ').trim();
          const act = (e, how) => {
            const keyed = !!(e.dataset.stable || e.id), kind = `${e.tagName.toLowerCase()}${[...e.classList].map((c) => '.' + c).join('')}`, name = named(e);
            const sameKind = `${e.tagName.toLowerCase()}:${roleOf(e)}`;
            return { id: keyed ? G.ident(e) : `${kind} "${name.slice(0, 60)}"`, keyed, place: `${G.path(e)}|${sameKind}|${name.replace(/[^\p{L}\s]+/gu, ' ').trim().replace(/\s+/g, ' ')}`, own: how === 'marked', sole: how === true };
          };
          const visibleOwned = (v) => (v.root
            ? [...v.root.querySelectorAll('button, a[href]')].filter((e) => e.closest('[data-states]') === v.root && usable(e))
            : inScope('button, a[href]').filter((e) => !up(e, isChrome) && usable(e)))
            .map((e) => act(e, false));
          return views.map((v) => ({ key: v.key, sel: v.sel, ...(v.in ? { in: v.in } : {}), ...says(v.root), actions: [...v.found].filter(([e]) => usable(e)).map(([e, how]) => act(e, how)), baseline: visibleOwned(v) }));
        })(),
        stable: [...document.querySelectorAll(STABLE)].filter((e) => !e.closest('[data-when]')).map((e, i, all) => {
          const key = G.ident(e), nth = all.slice(0, i).filter((o) => G.ident(o) === key).length;
          if (!G.visible(e)) return null;
          const b = G.box(e);
          // Anything before the first swapped block (title, toolbar) must not move at all; below it, only sideways counts.
          const above = firstWhen ? !!(e.compareDocumentPosition(firstWhen) & Node.DOCUMENT_POSITION_FOLLOWING) : !!e.closest('header, nav, [data-stable]');
          return { key: `${key} @${nth}`, path: G.path(e), kind: e.tagName + [...e.classList].map((c) => '.' + c).join(''), sel: G.sel(e), in: G.within(e), x: b[0], y: above ? b[1] : null, w: b[2] };
        }).filter(Boolean),
      };
    },

    // ---- break pass: real content is longer than the mock-up
    spills() {
      const all = [...document.body.querySelectorAll('*')].filter((e) => e instanceof HTMLElement && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1);
      const out = new Map();
      for (const e of all) {
        const s = cs(e);
        if (s.overflowX === 'visible' && !all.some((o) => o !== e && e.contains(o))) out.set(e, 'spill');
        else if (/hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && ownText(e)) out.set(e, 'cut');
      }
      return out;
    },
    stress() {
      const before = G.spills();
      for (const el of document.querySelectorAll('h1, h2, h3, h4, button, a, th, td, label, dt, dd, li, summary, .badge, .stat-value, .tab, [data-break]')) {
        for (const n of el.childNodes) {
          const t = n.nodeType === 3 ? n.textContent.trim() : '';
          if (!t) continue;
          // Labels double (a long translation); data also gets a word that can't wrap (an email, a URL, a surname).
          const data = el.matches('td, dd, li, .stat-value, [data-break]');
          n.textContent = /^[\s\d.,%$€£¥+−-]+$/.test(t) ? '9,999,999,999' : `${t} ${t}${data ? ' Featherstonehaughington' : ''}`;
        }
      }
      const cw = document.documentElement.clientWidth, found = [];
      if (document.documentElement.scrollWidth > cw + 1) {
        const wide = [...document.body.querySelectorAll('*')].filter((e) => {
          if (e.getBoundingClientRect().right <= cw + 1) return false;
          for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (/auto|scroll|hidden|clip/.test(cs(a).overflowX)) return false;
          return true;
        });
        for (const e of wide.filter((w) => !wide.some((o) => o !== w && w.contains(o)))) found.push(['K01', G.sel(e), G.within(e)]);
        if (!wide.length) found.push(['K01', 'page']);
      }
      for (const [e, kind] of G.spills()) if (!before.has(e)) found.push([kind === 'spill' ? 'K02' : 'K03', G.sel(e), G.within(e)]);
      return found;
    },

    // ---- hide secondary copy, to see whether the layout explains itself
    nocopy() {
      const muted = cs(document.documentElement).getPropertyValue('--text-muted').trim();
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.color = muted || 'inherit';
      const mutedRgb = muted && cs(probe).color;
      probe.remove();
      let n = 0;
      for (const el of document.body.querySelectorAll('*')) {
        if (!(el instanceof HTMLElement) || !ownText(el) || !G.visible(el)) continue;
        if (el.closest('th, label, button, a, nav, footer, .badge, .stat-label, .tab, [data-when]:not([data-when~="filled"])')) continue;
        const named = el.matches('.muted, .lead, .hint, small, [class*="subtitle"], [class*="description"], [class*="helper"], [class*="muted"], [class*="hint"]');
        if (named || cs(el).color === mutedRgb) { el.style.visibility = 'hidden'; n++; }
      }
      return n;
    },
  });
}
```

## gate/walk.mjs

<!-- embedded-file: gate/walk.mjs sha256=64f538f1e7a84a082247c34199a222fbfd602e8a0eb0a88b700cd74ae3d3760d -->
```js
#!/usr/bin/env node
// Adapted from sorrycc/skills frontend-rails gate (MIT); pawstack changes: references/gate-runner.md.
// A browser for the first-time-user walk (references/walkthrough.md): the walker sees what a person would see
// (the visible text and a numbered list of things to press), never the code.
//
//   node walk.mjs start <page.html|url> [--width 390]   open the page, print what's on screen
//   node walk.mjs look                                  print it again
//   node walk.mjs click <n> | type <n> <text> | select <n> <option> | press <key> | back
//   node walk.mjs stop                                  close, print how many steps it took
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STATE = join(dirname(fileURLToPath(import.meta.url)), 'out', 'walk-state.json');
mkdirSync(dirname(STATE), { recursive: true });
const [cmd, ...rest] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs inside the page: numbers every control a person could use and returns the screen as text.
function screen() {
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  for (const el of document.querySelectorAll('[data-walk]')) el.removeAttribute('data-walk');
  const modal = document.querySelector('dialog:modal'); // a modal blocks everything behind it
  const scope = modal || document.body;
  const controls = [...scope.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="textbox"], [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])')]
    .filter((el) => visible(el) && !el.disabled);
  // Field and editor contents never reach a label or the on-screen text, whatever the page's CSS: text is gathered node by
  // node, skipping anything inside a field or an editable area. Query values are blanked in the address too (a GET form
  // puts what was typed there).
  const secret = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
  const textOf = (root) => {
    const out = [];
    let last = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement, t = n.data.replace(/\s+/g, ' ').trim();
      if (!t || el.closest(secret) || el.closest('script, style, template, noscript') || !el.checkVisibility({ visibilityProperty: true })) continue;
      let block = el;
      while (block !== root && /^(inline|contents)/.test(getComputedStyle(block).display)) block = block.parentElement;
      out.push(block === last ? ' ' : '\n', t);
      last = block;
    }
    return out.join('').trim();
  };
  const lines = controls.map((el, i) => {
    el.setAttribute('data-walk', i + 1);
    const kind = el.tagName === 'A' ? 'link' : el.getAttribute('role') || (el.tagName === 'INPUT' ? `input ${el.type}` : el.tagName.toLowerCase());
    const editable = el.isContentEditable || el.getAttribute('role') === 'textbox';
    const label = (el.getAttribute('aria-label') || (el.labels?.[0] ? textOf(el.labels[0]) : '') || (editable ? '' : textOf(el)) || el.placeholder || el.querySelector('img[alt]')?.alt || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    // Field contents are never printed (they may be a password, key, account or other secret): only that the field is
    // filled, or for a select how many options it has and whether one is chosen.
    const value = el.tagName === 'SELECT' ? ` = (${el.options.length} options, ${el.selectedIndex >= 0 ? 'one chosen' : 'none chosen'})` : editable && !('value' in el) ? (el.textContent.trim() ? ` = (filled, ${el.textContent.trim().length} characters)` : '') : !('value' in el) || !el.value || /button|submit|checkbox|radio/.test(el.type) ? '' : ` = (filled, ${String(el.value).length} characters)`;
    const on = el.checked || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-expanded') === 'true' ? ' (on)' : '';
    return `[${i + 1}] ${kind} ${label ? `"${label}"` : '(no label)'}${value}${on}`;
  });
  const text = textOf(scope).replace(/\n{2,}/g, '\n').slice(0, 2500);
  const at = new URL(location.href);
  for (const k of new Set(at.searchParams.keys())) at.searchParams.set(k, '…');
  return `${document.title} — ${decodeURI(at.href)}\n\nON SCREEN${modal ? ' (dialog)' : ''}\n${text}\n\nYOU CAN USE\n${lines.join('\n') || '(nothing)'}`;
}

// The state file holds {starting, pid, since, host} while a start opens its page (pid: that start command, since: when
// that process began and how that was read, host: the machine it ran on), then {port, session, pid}
// once the walk answers (pid: the walk itself). Only the start that created it publishes or releases it; `stop` clears one whose walk has exited.
const raw = () => (existsSync(STATE) ? readFileSync(STATE, 'utf8') : null);
const read = () => { const r = raw(); return r === null ? null : JSON.parse(r || '{}'); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
// The walk's own process: alive and still running this walk's session (read from procfs, else from ps), so a pid the
// system has since given to something else is not taken for it. 'unknown' when neither can show its command line.
const PROC = process.env.UI_GATE_WALK_PROC || '/proc';
const owner = (st) => {
  if (!st.pid || !alive(st.pid)) return false;
  if (existsSync(join(PROC, 'self', 'cmdline'))) {
    try { return readFileSync(join(PROC, String(st.pid), 'cmdline'), 'utf8').split('\0').includes(st.session); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ESRCH') return false; throw e; }
  }
  // Wide output: ps otherwise cuts the command line at the terminal width, and a cut line could drop the session.
  const ps = spawnSync('ps', ['-ww', '-o', 'command=', '-p', String(st.pid)], { encoding: 'utf8' });
  const line = ps.error || ps.status !== 0 ? '' : ps.stdout.trim();
  if (!line) return alive(st.pid) ? 'unknown' : false;
  return line.split(/\s+/).includes(st.session);
};
// When a process began, tagged with how it was read: "proc <boot id> <start ticks>" from procfs, else "psutc <lstart>"
// read in UTC and the C locale, so a start and a stop run under other time zones or languages read it alike.
// Only readings taken the same way on the same machine are compared; null when neither can show it.
const born = (pid) => {
  if (existsSync(join(PROC, 'self', 'stat'))) {
    const boot = existsSync(join(PROC, 'sys', 'kernel', 'random', 'boot_id')) ? readFileSync(join(PROC, 'sys', 'kernel', 'random', 'boot_id'), 'utf8').trim() : '-';
    try { const s = readFileSync(join(PROC, String(pid), 'stat'), 'utf8'), at = s.slice(s.lastIndexOf(')') + 2).split(' ')[19]; return at ? `proc ${boot} ${at}` : null; } catch (e) { if (e.code === 'ENOENT' || e.code === 'ESRCH') return null; throw e; }
  }
  const ps = spawnSync('ps', ['-ww', '-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, TZ: 'UTC0', LC_ALL: 'C' } });
  const at = ps.error || ps.status !== 0 ? '' : ps.stdout.trim().replace(/\s+/g, ' ');
  return at ? `psutc ${at}` : null;
};
// The start command still opening the page: alive and begun when it recorded. A record from another machine, one with
// no start time, or one read another way than now is 'unknown'; one from an earlier boot of this machine is stale.
const starter = (st) => {
  if (!st.pid || !alive(st.pid)) return false;
  if (!st.since || st.host !== hostname()) return 'unknown';
  const now = born(st.pid);
  if (now === null) return alive(st.pid) ? 'unknown' : false;
  const [how, boot] = st.since.split(' '), [nowHow, nowBoot] = now.split(' ');
  if (how !== nowHow) return 'unknown';
  if (how === 'proc' && boot !== nowBoot) return false;
  return now === st.since;
};
const byHand = (pid) => `process ${pid} is running, but this system cannot show whether it is the walk or its start, so the folder is kept. Try again in a moment. If no walk is open here, delete ${STATE} by hand.`;

if (cmd === 'serve') {
  const [target, width, session] = rest;
  const { chromium } = await import('playwright');
  let browser, page;
  await (async () => {
    try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'chrome' }); }
    page = await browser.newPage({ viewport: { width: +width, height: 900 } });
    await page.goto(/^https?:\/\//.test(target) ? target : pathToFileURL(resolve(target)).href);
  })().catch((e) => {
    console.error(`walk: ${e.message.split('\n')[0]}`);
    process.exit(1); // the start command sees the exit and gives its reservation back
  });
  let steps = 0, idle;
  // What was typed or chosen is never echoed: it may be a password, an account or other secret.
  const said = ([name, n, ...words]) => (name === 'type' ? ['type', n, `(${words.join(' ').length} characters)`] : name === 'select' ? ['select', n, '(an option)'] : [name, n, ...words]).filter(Boolean).join(' ');
  // Only the walk the state file names removes it, so an old walk timing out never ends a newer one.
  const quit = async () => {
    if (read()?.session === session) rmSync(STATE, { force: true });
    await browser.close();
    process.exit(0);
  };
  const act = async ([name, n, ...words]) => {
    const el = page.locator(`[data-walk="${n}"]`);
    if (name === 'click') await el.click({ timeout: 3000 });
    else if (name === 'type') await el.fill(words.join(' '), { timeout: 3000 });
    else if (name === 'select') await el.selectOption({ label: words.join(' ') }, { timeout: 3000 });
    else if (name === 'press') await page.keyboard.press(n);
    else if (name === 'back') await page.goBack();
    else if (name !== 'look') return `unknown command: ${name}`;
    if (name !== 'look') { steps++; await page.waitForTimeout(400); }
    return `${name === 'look' ? '' : `step ${steps}: ${said([name, n, ...words])}\n\n`}${await page.evaluate(screen)}`;
  };
  const server = createServer(async (req, res) => {
    res.setHeader('x-walk-session', session);
    // Health check: answers with this walk's session and touches nothing on the page, so the numbering stays as last shown.
    if (req.method === 'GET') return res.end(session);
    let body = '';
    for await (const chunk of req) body += chunk;
    const { session: asked, args } = JSON.parse(body);
    if (asked !== session) { res.writeHead(409); return res.end('not this walk'); }
    clearTimeout(idle);
    idle = setTimeout(quit, IDLE);
    if (args[0] === 'stop') { res.end(`walk ended after ${steps} steps`); return quit(); }
    try { res.end(await act(args)); } catch (e) { res.end(`COULD NOT ${said(args)}: ${(args[0] === 'type' ? 'the field did not take the text' : args[0] === 'select' ? 'that option is not there' : e.message.split('\n')[0])}\n\n${await page.evaluate(screen)}`); }
  });
  // The idle timer runs before the port is handed out, so a walk whose start command never comes back still shuts down.
  // The port goes to the start command, which alone publishes it.
  const IDLE = +(process.env.UI_GATE_WALK_IDLE_MS || 15 * 60 * 1000);
  server.listen(0, '127.0.0.1', () => {
    idle = setTimeout(quit, IDLE);
    process.stdout.write(`${server.address().port}\n`);
  });
} else {
  // A walk is live only if its port answers with its own session; a state file whose walk is gone (crashed, killed, its
  // port reused by something else) is never taken over or sent commands, and `stop` clears it.
  // The health check is bounded (2 s): something holding the port without answering is reported as such, never waited on.
  const probe = (st) => fetch(`http://127.0.0.1:${st.port}/`, { redirect: 'manual', signal: AbortSignal.timeout(2000) })
    .then((r) => (r.status === 200 && r.headers.get('x-walk-session') === st.session ? r.text().then((t) => t === st.session) : false))
    .then((ok) => ok, (e) => (e.name === 'TimeoutError' ? 'silent' : false));
  const live = (st) => (st.port ? probe(st) : Promise.resolve(starter(st)));
  const clear = (was) => { if (raw() === was) rmSync(STATE, { force: true }); console.log('cleared the state of a walk that is no longer running'); };
  const send = async (args) => {
    const was = raw(), st = read();
    if (!st) { console.log('no walk in progress. Start one: node walk.mjs start <page.html|url>'); process.exit(2); }
    const state = await live(st);
    if (state !== true) {
      if (state === 'silent') console.log('something holds the walk\'s port but does not answer within 2 s, so no command was sent.');
      if (state === 'unknown') { console.log(byHand(st.pid)); process.exit(2); }
      // A walk whose process still runs keeps its folder, however its port behaves: a stall is not an end. Its state is
      // cleared only once that process has exited.
      const own = st.port ? owner(st) : false;
      if (own === true) { console.log(`the walk (process ${st.pid}) is still running but did not answer as itself. Try again in a moment, or end that process, then run stop.`); process.exit(2); }
      // A live process this system cannot identify may be the walk or a stranger given its id: the folder is kept, and
      // nothing is ended on a guess.
      if (own === 'unknown') { console.log(byHand(st.pid)); process.exit(2); }
      if (args[0] === 'stop') return clear(was);
      console.log('the walk here is no longer running. Clear it with: node walk.mjs stop'); process.exit(2);
    }
    if (!st.port) { console.log('the walk is still opening the page. Try again in a moment.'); process.exit(2); }
    const reply = await fetch(`http://127.0.0.1:${st.port}/`, { method: 'POST', redirect: 'manual', body: JSON.stringify({ session: st.session, args }), signal: AbortSignal.timeout(60 * 1000) })
      .then((r) => (r.status === 200 && r.headers.get('x-walk-session') === st.session ? r.text() : 'the walk here did not answer as itself. Clear it with: node walk.mjs stop'), (e) => `the walk did not answer (${e.name === 'TimeoutError' ? 'no reply within 60 s' : e.message}). Try look, or end it with: node walk.mjs stop`);
    console.log(reply);
  };
  if (cmd === 'start') {
    const w = rest.indexOf('--width');
    const width = w >= 0 ? rest[w + 1] : '1280';
    const target = rest.find((a, i) => !a.startsWith('--') && rest[i - 1] !== '--width');
    if (!target) { console.log('usage: node walk.mjs start <page.html|url> [--width 390]'); process.exit(2); }
    // One walk per folder: the state file is created exclusively as a reservation before Chromium starts, so two
    // overlapping starts cannot both win, and no start ever deletes a state file it did not create.
    const session = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const reserved = await writeFile(STATE, JSON.stringify({ starting: session, pid: process.pid, since: born(process.pid), host: hostname() }), { flag: 'wx' }).then(() => true, (e) => (e.code === 'EEXIST' ? false : Promise.reject(e)));
    if (!reserved) {
      const st = read();
      const state = st && (await live(st)), own = st?.port && state !== true && state !== 'silent' ? owner(st) : false;
      if (!st) console.log('another walk just ended here. Start again.');
      else if (state === 'unknown' || own === 'unknown') console.log(byHand(st.pid));
      else if (state || own) console.log('a walk is already running or starting here. End it first: node walk.mjs stop');
      else console.log('a walk that is no longer running left its state here. Clear it with: node walk.mjs stop');
      process.exit(2);
    }
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', target, width, session], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const ended = new Promise((r) => child.once('exit', r));
    const port = await new Promise((done) => {
      let got = '';
      const timer = setTimeout(() => done(null), +(process.env.UI_GATE_WALK_OPEN_MS || 30000));
      child.stdout.on('data', (d) => { got += d; if (got.includes('\n')) { clearTimeout(timer); done(+got.trim()); } });
      ended.then(() => { clearTimeout(timer); done(null); });
    });
    if (!port) {
      // Timed out or failed: the walk is ended first, so it can never answer after its reservation is gone.
      if (child.exitCode === null && child.signalCode === null) { child.kill(); await ended; }
      if (read()?.starting === session) rmSync(STATE, { force: true });
      console.log('the walk could not open the page');
      process.exit(1);
    }
    // While this command runs, nothing else may replace its reservation, so publishing it is safe; written whole. If
    // publishing fails, the walk is ended and the reservation given back before the error is reported.
    try {
      writeFileSync(`${STATE}.${session}`, JSON.stringify({ port, session, pid: child.pid }));
      renameSync(`${STATE}.${session}`, STATE);
    } catch (e) {
      child.kill();
      await ended;
      if (read()?.starting === session) rmSync(STATE, { force: true });
      throw e;
    }
    child.stdout.destroy();
    child.unref();
    await send(['look']);
  } else if (['look', 'click', 'type', 'select', 'press', 'back', 'stop'].includes(cmd)) await send([cmd, ...rest]);
  else console.log('usage: node walk.mjs start <page.html|url> [--width 390] | look | click <n> | type <n> <text> | select <n> <option> | press <key> | back | stop');
}
```

## gate/compare.mjs

<!-- embedded-file: gate/compare.mjs sha256=0bd461825f967a791d61c7119e819713ffe10685b97c58d5a5111256df19d7c7 -->
```js
#!/usr/bin/env node
// Adapted from sorrycc/skills frontend-rails gate (MIT); pawstack changes: references/gate-runner.md.
// Puts variants of one page side by side so the user can pick: gate result plus desktop and phone screenshots for each.
// Usage: node compare.mjs a.html b.html c.html [--type landing|app|report] [--out dir] [--states a,b] [--design DESIGN.md]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: node compare.mjs a.html b.html c.html [--type landing|app|report] [--out dir] [--states a,b] [--design DESIGN.md]';
const VALUED = ['--type', '--out', '--states', '--design'];
const args = process.argv.slice(2).flatMap((a) => (/^--[^=]+=/.test(a) ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]));
// Each valued option at most once, with a value that is neither empty nor another option.
for (const name of VALUED) {
  const at = args.flatMap((a, i) => (a === name ? [i] : []));
  const value = args[at[0] + 1];
  if (at.length > 1 || (at.length && (!value || value.startsWith('--')))) {
    console.log(`${name} ${at.length > 1 ? 'is given more than once' : 'needs a value'}\n${USAGE}`);
    process.exit(2);
  }
}
const strange = args.filter((a, i) => a.startsWith('--') && !VALUED.includes(a) && !VALUED.includes(args[i - 1]));
if (strange.length) {
  console.log(`unknown option ${strange[0]}\n${USAGE}`);
  process.exit(2);
}
const flag = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const pages = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
if (pages.length < 2) {
  console.log(USAGE);
  process.exit(2);
}
const states = flag('--states');
if (states !== undefined && !states.split(/[\s,]+/).some(Boolean)) {
  console.log(`--states needs one or more state names\n${USAGE}`);
  process.exit(2);
}
const designArg = flag('--design');
const design = designArg === undefined ? undefined : resolve(designArg);
if (design !== undefined && !existsSync(design)) {
  console.log(`--design ${JSON.stringify(designArg)}: no such file\n${USAGE}`);
  process.exit(2);
}
const type = flag('--type', 'landing');
if (!['landing', 'app', 'report'].includes(type)) {
  console.log(`unknown --type ${JSON.stringify(type ?? '')}: use landing, app or report`);
  process.exit(2);
}
// Every comparison gets a fresh folder, so a variant whose run fails can never show an earlier run's report or screenshots.
const base = resolve(flag('--out', join(dirname(fileURLToPath(import.meta.url)), 'out', 'compare')));
mkdirSync(base, { recursive: true });
const outDir = mkdtempSync(join(base, 'run-'));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const failed = [];
const cols = pages.map((page, i) => {
  const name = String.fromCharCode(65 + i), dir = join(outDir, name);
  const extra = [...(states !== undefined ? ['--states', states] : []), ...(design !== undefined ? ['--design', design] : [])];
  const run = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'run.mjs'), page, '--type', type, '--out', dir, ...extra], { stdio: 'ignore' });
  // run.mjs exits 0 (pass) or 1 (findings) with a report for this page and type; anything else is a failed run.
  let r = null;
  try { r = existsSync(join(dir, 'report.json')) ? JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) : null; } catch { r = null; }
  if (![0, 1].includes(run.status) || !r || r.target !== page || r.type !== type || !Array.isArray(r.errors) || !Array.isArray(r.warnings)) {
    failed.push(`${name}  ${page}: the gate run failed (exit ${run.status ?? run.signal}${r ? '' : ', no report'})`);
    return '';
  }
  console.log(`${name}  ${page} — ${r.errors.length} errors, ${r.warnings.length} warnings`);
  return `<section><h2>${name} <small>${esc(basename(page))}</small></h2>
    <p>${r.errors.length} errors, ${r.warnings.length} warnings</p>
    <ul>${r.errors.slice(0, 5).map((e) => `<li>${esc(e.id)} ${esc(e.detail)}</li>`).join('')}</ul>
    <a href="${name}/1440.png"><img src="${name}/1440.png" alt="${name} at 1440px"></a>
    <a href="${name}/390.png"><img class="phone" src="${name}/390.png" alt="${name} at 390px"></a></section>`;
});

if (failed.length) {
  for (const f of failed) console.log(f);
  console.log('compare: FAILED, no sheet written. Fix or drop the failed variant and run again.');
  process.exit(1);
}
const file = join(outDir, 'compare.html');
writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>Variants</title>
<style>
  body { margin: 0; padding: 24px; font: 14px/1.5 system-ui, sans-serif; color: #111; background: #f4f4f2; }
  main { display: grid; grid-template-columns: repeat(${pages.length}, minmax(0, 1fr)); gap: 24px; align-items: start; }
  h2 { margin: 0; font-size: 20px; } small { font-weight: 400; color: #666; font-size: 14px; }
  p { margin: 4px 0; } ul { margin: 0 0 12px; padding-left: 18px; color: #666; font-size: 12px; }
  img { display: block; width: 100%; border: 1px solid #ccc; margin-bottom: 12px; background: #fff; } img.phone { width: 45%; }
  @media (max-width: 800px) { main { grid-template-columns: 1fr; } }
</style>
<main>${cols.join('\n')}</main>`);
console.log(`compare: ${file}`);
```
