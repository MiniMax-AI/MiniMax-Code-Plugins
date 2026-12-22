<!-- Adapted in part from sorrycc/skills (MIT), github.com/sorrycc/skills at 46dcafc, skills/frontend-rails/gate/interact.mjs, states.mjs, test.mjs. Changes: states.mjs: the S01 message points at references/gate-usage.md (upstream: archetypes/app.md); S03 matches stable elements by the identity key from probe.mjs (data-stable, else id, else tag, classes and text; element path when the text changes), and a stable element shown in filled but missing in another state is an S03 warning (upstream: silently skipped); every state, filled included, is audited, and S03-S05 run per width against that width's own filled view (upstream: filled never audited, states compared at 1440 only); S05 checks each view on screen on its own, its error text included (upstream: one page-wide text count); state screenshots are named state-<position>-<filename-safe name> (upstream: the page-provided name, which could point outside the output folder); a scoped ignore drops each element it covers before S03 and B13 count them. interact.mjs: findings record ignore-scope membership. test.mjs: reports go to out/selftest-* beside test.mjs (upstream: the OS temp dir); checks guard the page-matched ignore selector (ignore.html), its state (scope.html) and per-element ignores in a group (split.html), data-stable identity (pinned.html), the audited filled state (loadfirst.html), phone-only states (retry.html), page-named screenshot paths (escape.html), a CRLF DESIGN.md, imported reduced-motion rules (motion.html), no password echo in the walk (login.html), a neighbour removed in one state (remove.html), same-named twins (twins.html), imported tokens (imported.html), per-path and per-URL output folders and a compare run with a failed variant; a run that writes no report counts as FAIL instead of crashing; the clean pages must also report tokens mode; plain.html is checked in audit mode by default and must stop at R00 with --tokens (upstream: --audit, and R00 with no flag); runs are asynchronous so a local fixture server can answer, and four checks were added: --type appl exits 2, shift.html's moving title is caught, inline.html's inline tokens are checked, xorigin.html's unreadable token sheet is reported. states.mjs: state names are kept in a prototype-free map (a state named __proto__ is compared), and scoped ignores drop overflowing elements before three K01 examples are kept. interact.mjs: B01-B06, B12 and M07 carry the ignore membership read during the hover, press or click (upstream: no ignores). test.mjs also checks --type=app, unknown options and values on bare flags, S05 beside a toolbar in ?state= mode (urlbar.html), in another view (tworoots.html), behind a disabled fieldset (fieldset.html), in a display: contents block (contents.html), behind a toolbar whose label changes (urlbadge.html) or in a block shared with filled (shared.html), a control appearing above a numbered one (delayed.html), a stranger on a dead walk's port, a chosen select option, a start that times out, a retry in an error block's footer (footer.html), a nested view (nested.html), no filled view (nofilled.html), two views in error (twoviews.html), ?state= without filled (urlplain.html), a view hidden at one width (responsive.html), one view's error text (twotext.html), a direct ?state= link (urlretry.html), a stalled or refusing live walk, a reused walk pid, a walk pid no tool can identify, a heading kept in an error view, with ?state= (urlheading.html), a cut ps line, a start record whose pid was reused or that came from another machine or reading, a heading in a block shared with another state (sharedhead.html), a button whose count changes (urlcount.html), an explanation nested in a shared wrapper and a view with only a loading block (alonetext.html), icon-only buttons (iconretry.html), image-only buttons (imgretry.html), a shared-block heading beside a filled view and a retry labelled by a sibling span and a switch's or listbox's label (explain.html), a hidden label's nested image (nestedref.html), a fallback role list and a splitter's label, tabindex -1 or a focusable hr too (explain.html), a collapsed referenced label (collapsed.html), roled asides and footers (urlaside.html), visible text under an invisible label wrapper (veiled.html), a label made visible inside a hidden wrapper (visref.html), a button labelled by an image (labelimg.html), a hidden image's alt (hiddenalt.html), ps start times under another time zone, a silent port, an orphaned walk, and walk tests that run a private copy of walk.mjs so a walk already open in the folder gets nothing, a second page argument, missing or repeated option values, editor text forced visible by CSS, a dead walk's state, editable areas, an editor wrapper's label, GET-form addresses and second or overlapping starts in the walk, HTTP error previews, retitle.html, proto.html, toolbar.html, wide.html, hover-only ignores, R09 kept at both widths and no text-field echo in the walk. states.mjs: S01/S02 are checked per markup view and S05 carries each view's ignore membership; interact.mjs treats a navigating trigger as a response and exempts an already-selected tab from B05; test.mjs covers twoviewstate.html, navtab.html, tabselected.html, twoviewerror.html, and compare forwarding --states and --design to URL-state variants. Licence notice: NOTICE.md in this skill's folder. -->
# Gate checks

`interact.mjs` uses the page (hover, press, click triggers, Escape, Tab, wheel) and films six-frame motion strips; `states.mjs` flips view states, runs the break pass and the no-copy shot; `test.mjs` is the self-test: in `node test.mjs` every check must print `ok` and the run must exit 0.

Unpack into a scratch folder, never into the project (SKILL.md step 1):

```
python3 scripts/embedded_files.py check references/*.md
python3 scripts/embedded_files.py extract references/gate-*.md --out <scratch>
```

## gate/interact.mjs

<!-- embedded-file: gate/interact.mjs sha256=2f999e6d685b874f07795935a845123b434e2a162ea5f421bfc09d6c039b96c5 -->
```js
// Adapted from sorrycc/skills frontend-rails gate (MIT); no behaviour change.
// Uses the page instead of looking at it: hover, press, click, Tab, wheel.
// Everything in-page goes through window.__gate (probe.mjs).
import { join } from 'node:path';

const frame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'trigger';
// A navigation commit destroys the old document's context: a destroyed context is only tolerated when the document changed.
const destroyed = (e) => /Execution context was destroyed|Cannot find context|Frame was detached|Target page, context or browser has been closed/i.test(String(e && e.message || e));

// Six frames of whatever is paused right now, from start to end.
async function film(page, end) {
  const clip = await page.evaluate(() => window.__gate.clip());
  const frames = [];
  for (let j = 0; j <= 5; j++) {
    const t = Math.round((end * j) / 5);
    await page.evaluate((ms) => window.__gate.seek(ms), t);
    frames.push([t, await page.screenshot({ clip })]);
  }
  return frames;
}

async function strip(context, rows, file) {
  const p = await context.newPage();
  const html = rows.map(([label, frames]) => `<div class="row"><b>${label}</b>${frames.map(([t, buf]) =>
    `<figure><img src="data:image/png;base64,${buf.toString('base64')}"><figcaption>${t}ms</figcaption></figure>`).join('')}</div>`).join('');
  await p.setContent(`<style>body{margin:0;padding:12px;background:#fff;color:#111;font:12px system-ui}.row{display:flex;gap:8px;align-items:flex-end;margin-bottom:12px}
    b{flex:0 0 40px}figure{margin:0;min-width:0}img{display:block;max-width:100%;border:1px solid #ccc}figcaption{padding-top:4px}</style>${html}`);
  await p.locator('body').screenshot({ path: file });
  await p.close();
}

export async function interact(page, { load, outDir, ignores = [] }) {
  const found = [], shots = [];
  const add = (id, sev, sel, detail, within) => found.push({ id, sev, sel, detail, ...(within ? { in: within } : {}) });

  // ---- hover and press every control
  await load();
  const items = (await page.evaluate(() => window.__gate.collect())).slice(0, 40);
  for (let i = 0; i < items.length; i++) {
    await page.mouse.move(-1, -1);
    const pt = await page.evaluate((k) => window.__gate.aim(k), i);
    if (!pt) continue;
    await page.mouse.move(pt.x, pt.y);
    await page.waitForTimeout(150);
    const h = await page.evaluate(([k, x, y]) => window.__gate.hovered(k, x, y), [i, pt.x, pt.y]);
    const more = h.moved.length > 1 ? ` and ${h.moved.length - 1} more` : '';
    if (h.moved.length) add('B01', 'error', items[i].sel, `hovering it shifts the layout: ${h.moved[0]}${more}. Hover may change colour, never size or position.`, h.in);
    if (h.cut.length) add('B02', 'error', items[i].sel, `hovering it cuts off text in ${h.cut[0]}. Reserve the space for hover-only controls up front.`, h.in);
    if (h.off) add('B03', 'error', items[i].sel, 'on hover it moves out from under the pointer, so the click can miss', h.in);
    if (!items[i].press || h.off) continue;
    await page.mouse.down();
    await page.waitForTimeout(100);
    const { sig: pressed, in: pressedIn } = await page.evaluate((k) => ({ sig: window.__gate.sig(window.__gate.items[k]), in: window.__gate.within(window.__gate.items[k]) }), i);
    await page.mouse.move(-1, -1); // release off the button so nothing gets clicked
    await page.mouse.up();
    if (pressed === h.sig) add('B04', 'warn', items[i].sel, 'looks the same 100ms into a press. Add :active feedback (scale 0.97, or a darker fill).', pressedIn);
  }

  // ---- click things that open or switch something; film what moves
  const triggers = (await page.evaluate(() => window.__gate.triggers())).slice(0, 8);
  for (let i = 0; i < triggers.length; i++) {
    await load();
    const pt = await page.evaluate((k) => window.__gate.arm(k), i);
    if (!pt) continue;
    let navigated = false;
    const onNav = (f) => { if (f === page.mainFrame()) navigated = true; };
    const leftDoc = async () => {
      if (!navigated) return false;
      try { return (await page.evaluate(() => window.__gate?.armDoc ?? null)) !== pt.doc; }
      catch (e) { if (destroyed(e)) return true; throw e; }
    };
    page.on('framenavigated', onNav);
    try {
      await page.mouse.click(pt.x, pt.y);
      await frame(page);
      if (await leftDoc()) continue; // a committed document change is a response; the old document's probes do not apply
      let st = await page.evaluate(() => window.__gate.hold());
      if (!st.responded) {
        await page.evaluate(() => window.__gate.release());
        await page.waitForTimeout(100);
        if (await leftDoc()) continue;
        st = await page.evaluate(() => window.__gate.hold());
        if (!st.responded) {
          await page.evaluate(() => window.__gate.release());
          if (st.selected) continue; // an already-selected tab keeps its panel; that is correct, not unresponsive
          add('B05', 'error', triggers[i].sel, 'nothing changes within 100ms of the click. Show the result (or a pressed/loading state) at once.', st.in);
          continue;
        }
      }
      if (await leftDoc()) continue;
      if (st.moved) add('B06', 'error', triggers[i].sel, 'the trigger itself moves when toggled. A state change must not shift what was just clicked.', st.in);
      const rows = [];
      if (st.end > 0) rows.push(['open', await film(page, st.end)]);
      await page.evaluate(() => window.__gate.release());
      await frame(page);
      if (st.opened) {
        await page.keyboard.press('Escape');
        await frame(page);
        if (await leftDoc()) continue;
        const back = await page.evaluate(() => window.__gate.hold());
        if (back.end > 0) rows.push(['close', await film(page, back.end)]);
        await page.evaluate(() => window.__gate.release());
        let stillOpen = true;
        const deadline = Date.now() + Math.min(Math.max(back.end + 250, 350), 1000);
        while (Date.now() <= deadline) {
          await frame(page);
          if (await leftDoc()) { stillOpen = false; break; }
          stillOpen = await page.evaluate(() => window.__gate.open().length > window.__gate.openBefore);
          if (!stillOpen) break;
          await page.waitForTimeout(25);
        }
        if (stillOpen) {
          if (back.end > 0 && rows.length && rows[rows.length - 1][0] === 'close') rows.pop();
          add('B12', 'error', triggers[i].sel, 'Escape does not close what it opened', back.in);
        } else if (st.end > 0 && back.end > st.end) {
          add('M07', 'warn', triggers[i].sel, `closes in ${back.end}ms but opens in ${st.end}ms. Exits should be the shorter of the two.`, back.in);
        }
      }
      if (rows.length) {
        const file = join(outDir, `motion-${i + 1}-${slug(triggers[i].sel)}.png`);
        await strip(page.context(), rows, file);
        shots.push(file);
      }
    } catch (e) {
      if (!destroyed(e)) throw e;
      await page.waitForLoadState('domcontentloaded', { timeout: 2000 }).catch(() => {});
      let now = null;
      try { now = await page.evaluate(() => window.__gate?.armDoc ?? null); } catch { /* still navigating */ }
      if (now !== null && now === pt.doc) throw e; // same document: a real failure, not navigation
      continue;
    } finally {
      page.off('framenavigated', onNav);
    }
  }

  // ---- Tab through the page
  await load();
  const count = (await page.evaluate(() => window.__gate.collect())).length;
  const blind = [], blindIn = [];
  for (let i = 0; i < Math.min(count + 3, 50); i++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => window.__gate.focused());
    if (!f) break;
    if (f.known && f.same && !blind.includes(f.sel) && !ignores.some((ig) => ig.id === 'B13' && f.in[ig.sel])) { blind.push(f.sel); blindIn.push(f.in); }
  }
  if (blind.length) add('B13', 'error', blind[0], `no visible focus ring when reached with Tab${blind.length > 1 ? ` (and ${blind.length - 1} more: ${blind.slice(1, 4).join(', ')})` : ''}`, blindIn.reduce((a, b) => Object.fromEntries(Object.keys(a).map((s) => [s, a[s] && b[s]]))));
  const positive = await page.evaluate(() => [...document.querySelectorAll('[tabindex]')].filter((e) => e.tabIndex > 0).length);
  if (positive) add('B14', 'warn', 'page', `${positive} elements use tabindex above 0, which scrambles Tab order. Use 0 and fix the DOM order.`);

  // ---- wheel: the page must scroll when asked
  await load();
  const room = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  if (room > 500) {
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(250);
    const y = await page.evaluate(() => scrollY);
    if (y < 200) add('B09', 'error', 'page', `a 400px wheel scroll moved the page ${Math.round(y)}px. Don't hijack or smooth native scrolling.`);
  }
  return { found, shots };
}
```

## gate/states.mjs

<!-- embedded-file: gate/states.mjs sha256=2780f4752a86ba91a32e657be5803486426f80351b4888e3e3d828e3e45fbde2 -->
```js
// Adapted from sorrycc/skills frontend-rails gate (MIT); pawstack changes: references/gate-checks.md.
// View states (loading / empty / error / …), the break pass and the no-copy screenshot.
// Everything in-page goes through window.__gate (probe.mjs).
import { join } from 'node:path';

const NEED = ['filled', 'loading', 'empty', 'error'];
const NICE = ['denied', 'offline', 'partial'];

// States come from data-states in the markup, or from "states:" in DESIGN.md / --states (then the page reads ?state=<name>).
export async function states(page, { load, url, type, urlStates, outDir, auditAt, ignores = [] }) {
  const found = [], shots = [];
  const add = (id, sev, sel, detail, within, at) => found.push({ id, sev, sel, detail, ...(within ? { in: within } : {}), ...(at ? { at } : {}) });
  // A scoped ignore drops each element it covers (in every snapshot given) before the rest are counted.
  const covered = (id, ins) => ignores.some((ig) => ig.id === id && ig.sel && ins.every((m) => m && m[ig.sel]));
  // An ignore covers a finding about several elements only when it covers each of them.
  const all = (list) => list.reduce((a, b) => Object.fromEntries(Object.keys(a).map((s) => [s, a[s] && b[s]])));
  const withState = (name) => { const u = new URL(url); if (name) u.searchParams.set('state', name); else u.searchParams.delete('state'); return u.href; };
  // State names come from the page or DESIGN.md: file names use their position and a filename-safe form only.
  const allNames = [];
  const file = (name) => {
    if (!allNames.includes(name)) allNames.push(name);
    return `state-${allNames.indexOf(name) + 1}-${name.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 24)}`;
  };
  const info = {}, plain = {};
  for (const width of [1440, 390]) {
    const w = String(width);
    await page.setViewportSize({ width, height: 900 });
    await load();
    const groups = await page.evaluate(() => window.__gate.stateGroups());
    const declared = [...new Set(groups.flatMap((g) => g.states))];
    const names = declared.length ? declared : urlStates;
    info[width] = Object.create(null); // state names come from the page: __proto__ is a name like any other
    if (!names.length) {
      if (type === 'app') add('S01', 'error', 'page', 'no view states to check. Put data-states="filled loading empty error" on the view and data-when="…" on each state\'s block (ui-gate references/gate-usage.md), or list "states:" in DESIGN.md if the page reads ?state=.', undefined, w);
      continue;
    }
    if (type === 'app') {
      if (groups.length) {
        for (const g of groups) {
          const missing = NEED.filter((n) => !g.states.includes(n));
          if (missing.length) add('S01', 'error', g.sel, `no ${missing.map((n) => `"${n}"`).join(', ')} state in this view. Every view needs filled, loading, empty and error.`, g.in, w);
          const skipped = NICE.filter((n) => !g.states.includes(n));
          if (skipped.length) add('S02', 'warn', g.sel, `no ${skipped.join(' / ')} state in this view. Add the ones this view can really hit (no permission, no network, some rows failed).`, g.in, w);
        }
      } else {
        for (const n of NEED) if (!names.includes(n)) add('S01', 'error', 'page', `no "${n}" state. Every view needs filled, loading, empty and error.`, undefined, w);
        const skipped = NICE.filter((n) => !names.includes(n));
        if (skipped.length) add('S02', 'warn', 'page', `no ${skipped.join(' / ')} state. Add the ones this view can really hit (no permission, no network, some rows failed).`, undefined, w);
      }
    }
    // ?state= pages with no "filled" in the list: the page without ?state (dropped from a direct link) is what recovery is
    // compared with.
    if (!declared.length && !names.includes('filled')) { await load(withState('')); await page.waitForTimeout(100); plain[width] = await page.evaluate(() => window.__gate.stateInfo('')); }
    for (const name of ['filled', ...names.filter((n) => n !== 'filled')]) {
      if (!names.includes(name)) continue;
      if (declared.length) { await load(); await page.evaluate((n) => window.__gate.setState(n), name); } else await load(withState(name));
      await page.waitForTimeout(100);
      const shot = join(outDir, `${file(name)}${width === 1440 ? '' : `-${width}`}.png`);
      await page.screenshot({ path: shot, fullPage: true });
      shots.push(shot);
      await auditAt(width, `${width}/${name}`);
      info[width][name] = await page.evaluate((n) => window.__gate.stateInfo(n), name);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Each width against its own filled view: a control hidden only on a phone counts there.
  for (const width of [1440, 390]) compare(info[width], String(width), plain[width]);
  return { found, shots };

  function compare(byName, w, plainView) {
    const base = byName.filled;
    for (const [name, s] of Object.entries(byName)) {
      if (base && name !== 'filled') {
        // Same identity key, else (text changed) the same element kind at the same DOM path, claimed by nobody else.
        const byKey = new Map(s.stable.map((e) => [e.key, e])), byPath = new Map(s.stable.map((e) => [e.path + '|' + e.kind, e]));
        const keys = new Set(base.stable.map((b) => b.key));
        const at = new Map(base.stable.map((b) => { const p = byPath.get(b.path + '|' + b.kind); return [b.key, byKey.get(b.key) || (p && !keys.has(p.key) ? p : undefined)]; }).filter(([, e]) => e));
        const moved = base.stable.filter((b) => { const e = at.get(b.key); return e && (Math.abs(b.x - e.x) > 1 || Math.abs(b.w - e.w) > 1 || (b.y !== null && e.y !== null && Math.abs(b.y - e.y) > 1)) && !covered('S03', [b.in, e.in]); });
        if (moved.length) add('S03', 'error', moved[0].sel, `moves or resizes between "filled" and "${name}"${moved.length > 1 ? ` (${moved.length} elements)` : ''}. Titles, nav and toolbars stay put while the content changes.`, all(moved.flatMap((b) => [b.in, at.get(b.key).in])), w);
        const gone = base.stable.filter((b) => !at.has(b.key) && !covered('S03', [b.in]));
        if (gone.length) add('S03', 'warn', gone[0].sel, `shows in "filled" but not in "${name}"${gone.length > 1 ? ` (${gone.length} elements)` : ''}, so its place could not be compared. Keep titles, nav and toolbars in every state, or hide them without moving what is beside them.`, all(gone.map((b) => b.in)), w);
      }
      if (name === 'loading') {
        if (!s.busy) add('S04', 'warn', 'page', 'the loading state has no skeleton or spinner', undefined, w);
        if (base && base.height && Math.abs(s.height - base.height) / base.height > 0.4)
          add('S04', 'warn', 'page', `loading is ${s.height}px tall, filled is ${base.height}px, so the page jumps when data lands. Shape the skeleton like the content.`, undefined, w);
      }
      // Per view on screen: a way forward is an action the state adds (one that view's filled snapshot does not also show,
      // or with none one in a block for this state alone), or one marked data-recovery; and its own text, less what that
      // baseline also shows, says what failed.
      for (const v of s.views) {
        const was = (base || plainView)?.views.find((x) => x.key === v.key);
        const baseActs = was ? (was.baseline || was.actions) : [];
        // An unkeyed action matches a baseline one by identity, else by the same place, kind and label (numbers and marks
        // aside) when no action here already claims that baseline one by identity: a changing badge is not a new action.
        const mine = new Set(v.actions.map((a) => a.id));
        const free = new Set(baseActs.filter((b) => !mine.has(b.id)).map((b) => b.place));
        const known = (a) => baseActs.some((b) => b.id === a.id) || (!a.keyed && free.has(a.place));
        const ways = v.actions.filter((a) => a.own || (was ? !known(a) : a.sole)).length;
        const where = s.views.length > 1 ? v.sel : 'page';
        if (name === 'empty' && !ways) add('S05', 'warn', where, 'the empty state has no button or link. Tell a new user the first thing to do.', v.in, w);
        if (name === 'error' && !ways) add('S05', 'error', where, 'the error state offers no way forward. Add retry, and a way to report it.', v.in, w);
        // With no baseline, only text in blocks for this state alone counts, so a heading in a block shared with another
        // state never passes for the explanation.
        const seen = new Set(was ? was.shows : []);
        const told = was ? v.said.filter((t) => !seen.has(t)) : v.alone;
        if (name === 'error' && told.join(' ').length < 20) add('S05', 'warn', where, 'the error state does not say what went wrong', v.in, w);
      }
    }
  }
}

// Long names, long numbers, long words: does the layout hold?
export async function stress(page, { load, outDir, ignores = [] }) {
  const found = [], shots = [];
  const msg = {
    K01: 'with longer content the page scrolls sideways. Let it wrap, or give it min-width: 0 and an ellipsis.',
    K02: 'with longer content its children stick out of the box. Let them wrap, or truncate with an ellipsis.',
    K03: 'with longer content the text is cut off with no ellipsis',
  };
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await load();
    const hits = await page.evaluate(() => window.__gate.stress());
    const shot = join(outDir, `break-${width}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    shots.push(shot);
    // Scoped ignores drop their elements first; then at most three overflow examples are kept.
    const kept = hits.filter(([id, , within]) => !(within && ignores.some((ig) => ig.id === id && ig.sel && within[ig.sel])));
    const k01 = kept.filter(([id]) => id === 'K01');
    for (const [id, sel, within] of [...k01.slice(0, 3), ...kept.filter(([id]) => id !== 'K01')]) found.push({ id, sev: id === 'K03' ? 'warn' : 'error', sel, detail: msg[id], at: String(width), ...(within ? { in: within } : {}) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  return { found, shots };
}

// Same page with the secondary text hidden. The reviewer says which of it anyone would miss.
export async function nocopy(page, { load, outDir }) {
  await load();
  const hidden = await page.evaluate(() => window.__gate.nocopy());
  if (!hidden) return [];
  const shot = join(outDir, '1440-nocopy.png');
  await page.screenshot({ path: shot, fullPage: true });
  return [shot];
}
```

## gate/test.mjs

<!-- embedded-file: gate/test.mjs sha256=0ec2be2d41181ad23822bf100ffbcfe82c0cbbbbe47ea90bebaa70f54e29d599 -->
````js
#!/usr/bin/env node
// Adapted from sorrycc/skills frontend-rails gate (MIT); pawstack changes: references/gate-checks.md.
// Checks the gate against its own fixtures: the clean pages must pass, bad.html must trip every rule,
// and each fixed silent pass (bad --type, state keys, removed neighbours, twin elements, hidden or imported tokens, loose or
// state-blind ignores, shared output, stale compare reports, page-named files, echoed passwords or typed text, unaudited or
// phone-only states, CRLF DESIGN.md, grouped ignores, imported reduced-motion rules, HTTP error pages, --name=value options,
// ignored overflow examples, toolbar recovery with or without markup, another view's or a disabled retry, values on bare flags,
// a second or overlapping walk, an editor wrapper's label, editor text forced visible by CSS, a stale walk, missing option
// values, a display: contents error block, a toolbar whose label changes with ?state=, a toolbar block shared by
// states, a delayed control and a stranger on a dead walk's port, a chosen option, a start that times out, a footer
// retry, a nested view, no filled view, a silent port, an orphaned walk, a walk already open in the folder, two views in
// error, ?state= without filled, a stalled or refusing live walk, a reused walk pid, a walk pid no tool can identify, a heading kept in an error view, a cut ps line, a start record whose pid was reused or that came from another machine or reading, a heading in a
// block shared with another state, a button whose count changes, an explanation nested in a shared wrapper, a view with
// only a loading block, icon-only buttons told apart by name, ps start times read under another time zone, image-only
// buttons told apart by alt text, a heading in a shared block beside a filled view, a retry labelled by a sibling span,
// a button labelled by an image, a hidden image's alt, a switch's or listbox's label, a hidden label's nested image,
// a fallback role list, a label made visible inside a hidden wrapper, explicitly roled asides and footers, visible text
// below an invisible label wrapper, a splitter's label (tabindex -1 too, or a focusable <hr>), a collapsed referenced label, a responsive view hidden at one width,
// one view's error text, a direct ?state= link, hover-only ignores, lost state widths, a __proto__ state, retitled headings)
// must now be caught.
// Usage: node test.mjs
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const EVERY_RULE = ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'R17', 'R18', 'R19', 'R20', 'BAN',
  'M01', 'M02', 'M03', 'M04', 'M05', 'M06',
  'B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10', 'B11', 'B12', 'B13', 'B14',
  'C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09',
  'S04', 'S05', 'K02'];

const outRoot = join(here, 'out');
mkdirSync(outRoot, { recursive: true });
const EMPTY = { errors: [], warnings: [], mode: null, crashed: true };
// Runs a script; with limitMs the child is killed (status null) if it has not finished by then.
const node = (argv, env = {}, limitMs = 0) => new Promise((done) => {
  const child = spawn(process.execPath, argv, { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ...env } });
  let stdout = '';
  const guard = limitMs ? setTimeout(() => child.kill(), limitMs) : null;
  child.stdout.on('data', (d) => { stdout += d; });
  child.on('close', (status) => { clearTimeout(guard); done({ status, stdout }); });
});
// Async on purpose: the fixture server below must keep answering while run.mjs loads its pages.
async function gate(page, type, ...more) {
  const out = mkdtempSync(join(outRoot, 'selftest-'));
  const target = /^https?:/.test(page) ? page : join(here, 'fixtures', page);
  const run = await node([join(here, 'run.mjs'), target, '--type', type, '--out', out, ...more]);
  const report = join(out, 'report.json');
  if (!existsSync(report)) { console.log(`run.mjs ${page} wrote no report (exit ${run.status})`); return EMPTY; }
  return JSON.parse(readFileSync(report, 'utf8'));
}
const has = (r, id, sev, text = '') => (sev === 'error' ? r.errors : r.warnings).some((f) => f.id === id && f.sel.includes(text));

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

for (const [page, type] of [['clean.html', 'landing'], ['app.html', 'app']]) {
  const r = await gate(page, type);
  check(!r.crashed && r.mode === 'tokens' && r.errors.length === 0 && !has(r, 'R00', 'warn'), `${page} passes in tokens mode${r.errors.length ? `: ${r.errors.map((e) => `${e.id} ${e.sel}`).join('; ')}` : ''}`);
}
const bad = await gate('bad.html', 'landing');
const seen = new Set([...bad.errors, ...bad.warnings].map((f) => f.id));
const missed = EVERY_RULE.filter((id) => !seen.has(id));
check(!bad.crashed && missed.length === 0, `bad.html trips every rule${missed.length ? `, except ${missed.join(', ')}` : ''}`);

// A page with no token file is read on its own terms (audit mode) by default; --tokens refuses it with R00.
const plain = await gate('plain.html', 'app');
const ids = new Set([...plain.errors, ...plain.warnings].map((f) => f.id));
check(!plain.crashed && plain.mode === 'audit' && !ids.has('R00') && ids.has('A01') && !ids.has('R01'), 'plain.html is checked in audit mode by default, without token rules');
check((await gate('plain.html', 'app', '--tokens')).errors.some((e) => e.id === 'R00'), 'plain.html with --tokens stops at R00');

// An unknown --type is refused before any page loads (it used to skip the app-only state checks and pass).
const typo = await node([join(here, 'run.mjs'), join(here, 'fixtures', 'plain.html'), '--type', 'appl', '--out', mkdtempSync(join(outRoot, 'selftest-'))]);
check(typo.status === 2 && typo.stdout.includes('unknown --type'), `--type appl exits 2 with the usage line (exit ${typo.status})`);
// --type=app means --type app (it used to fall back to landing and skip S01); an option the gate doesn't know exits 2.
const eqOut = mkdtempSync(join(outRoot, 'selftest-'));
await node([join(here, 'run.mjs'), join(here, 'fixtures', 'plain.html'), '--type=app', `--out=${eqOut}`, '--no-interact', '--no-break']);
const eqType = existsSync(join(eqOut, 'report.json')) ? JSON.parse(readFileSync(join(eqOut, 'report.json'), 'utf8')).type : null;
const strange = await node([join(here, 'run.mjs'), join(here, 'fixtures', 'plain.html'), '--no-interactive']);
const strangeCmp = await node([join(here, 'compare.mjs'), join(here, 'fixtures', 'plain.html'), join(here, 'fixtures', 'plain.html'), '--typ', 'app']);
const bareVal = await node([join(here, 'run.mjs'), join(here, 'fixtures', 'plain.html'), '--no-interact=false']);
const spaced = await node([join(here, 'run.mjs'), join(here, 'fixtures', 'plain.html'), '--no-interact', 'false']);
const runArgs = (...a) => node([join(here, 'run.mjs'), join(here, 'fixtures', 'plain.html'), ...a]);
const noOut = await runArgs('--no-interact', '--out');
const swallowed = await runArgs('--states', '--no-break');
const twice = await runArgs('--type', 'app', '--type', 'landing');
const cmpNoOut = await node([join(here, 'compare.mjs'), join(here, 'fixtures', 'plain.html'), join(here, 'fixtures', 'plain.html'), '--out']);
check([noOut, swallowed, twice, cmpNoOut].every((r) => r.status === 2), `a missing, swallowed or repeated option value exits 2 (${[noOut, swallowed, twice, cmpNoOut].map((r) => r.status).join(', ')})`);
check(spaced.status === 2 && spaced.stdout.includes('unexpected argument false'), `--no-interact false exits 2: one page per run (exit ${spaced.status})`);
check(bareVal.status === 2 && bareVal.stdout.includes('takes no value'), `--no-interact=false exits 2: a bare flag takes no value (exit ${bareVal.status})`);
check(eqType === 'app' && strange.status === 2 && strangeCmp.status === 2, `--type=app is read as app (${eqType}); unknown options exit 2 in run.mjs (${strange.status}) and compare.mjs (${strangeCmp.status})`);

// A header link hidden in one state shifts the title beside it: the title's move is caught and the link's absence is reported.
const shift = await gate('shift.html', 'app', '--no-interact', '--no-break');
check(has(shift, 'S03', 'error', 'h1') && has(shift, 'S03', 'warn', 'whats-new'), 'shift.html: S03 catches the title moving when a header link hides in one state');
// The same move when the state removes the link from the page instead of hiding it.
const removed = await gate('remove.html', 'app', '--no-interact', '--no-break', '--states', 'filled,error');
check(has(removed, 'S03', 'error', 'h1'), 'remove.html: S03 catches the title moving when a header link is removed in one state');
// Two links with the same text: hiding the first must not let the second stand in for it.
const twins = await gate('twins.html', 'app', '--no-interact', '--no-break');
check(has(twins, 'S03', 'error', 'Docs'), 'twins.html: S03 catches the second of two same-named links moving when the first hides');
// data-stable names the element when its text and its neighbours both change.
const pinned = await gate('pinned.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(has(pinned, 'S03', 'error', 'h1'), 'pinned.html: S03 follows a data-stable title whose text and neighbour change in one state');
// Without data-stable, a title whose text changes and whose neighbour is removed is still found by kind and place.
const retitle = await gate('retitle.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(has(retitle, 'S03', 'error', 'h1'), 'retitle.html: S03 follows a title whose text changes while the link before it is removed');
// A state may be called __proto__: it is compared like any other.
const proto = await gate('proto.html', 'landing', '--no-interact', '--no-break');
check(has(proto, 'S03', 'error', 'h1'), 'proto.html: S03 catches the title moving in a state named __proto__');
// The filled view is audited even when the page opens in another state.
const loadfirst = await gate('loadfirst.html', 'landing', '--no-interact', '--no-break');
check(loadfirst.errors.some((f) => f.id === 'R09'), 'loadfirst.html: the filled state is audited when the page opens in loading (R09)');
const r09at = loadfirst.errors.filter((f) => f.id === 'R09').flatMap((f) => f.at).filter((a) => a.endsWith('/filled'));
check(r09at.length >= 2, `loadfirst.html: report.json keeps R09 at every width's filled state (${r09at.join(', ') || 'none'})`);
// Each width is checked against its own filled view.
const retry = await gate('retry.html', 'landing', '--no-interact', '--no-break');
check(retry.errors.some((f) => f.id === 'S05' && f.at.includes('390')), 'retry.html: an error state whose retry button is hidden on phones fails S05 at 390');
// A toolbar button beside the states is not a way forward out of the error.
const toolbar = await gate('toolbar.html', 'landing', '--no-interact', '--no-break');
check(toolbar.errors.some((f) => f.id === 'S05'), 'toolbar.html: an error state with only a message fails S05 though a Settings button sits beside it');
// The same with ?state= and no markup: a button the filled view also shows is not a way forward.
const urlbar = await gate('urlbar.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
const tworoots = await gate('tworoots.html', 'landing', '--no-interact', '--no-break');
check(tworoots.errors.some((f) => f.id === 'S05'), 'tworoots.html: a button in another view still showing "filled" is not the error\'s way forward (S05)');
const fieldset = await gate('fieldset.html', 'landing', '--no-interact', '--no-break');
check(fieldset.errors.some((f) => f.id === 'S05'), 'fieldset.html: a retry inside a disabled fieldset is no way forward (S05)');
const urlbadge = await gate('urlbadge.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(urlbadge.errors.some((f) => f.id === 'S05'), 'urlbadge.html: with ?state=, a toolbar button whose label changes is not a way forward (S05)');
const shared = await gate('shared.html', 'landing', '--no-interact', '--no-break');
check(shared.errors.some((f) => f.id === 'S05'), 'shared.html: a toolbar in a block shared by filled and error is not the error\'s way forward (S05)');
const footer = await gate('footer.html', 'landing', '--no-interact', '--no-break');
check(!footer.crashed && !footer.errors.some((f) => f.id === 'S05'), 'footer.html: a retry in the error block\'s own footer counts (no S05)');
const nested = await gate('nested.html', 'landing', '--no-interact', '--no-break');
check(nested.errors.some((f) => f.id === 'S05'), 'nested.html: a nested view\'s button inside the error block is not its way forward (S05)');
const nofilled = await gate('nofilled.html', 'landing', '--no-interact', '--no-break');
check(nofilled.errors.some((f) => f.id === 'S05'), 'nofilled.html: with no filled view, a toolbar block shared by loading and error is not a way forward (S05)');
const twoviews = await gate('twoviews.html', 'landing', '--no-interact', '--no-break');
check(twoviews.errors.some((f) => f.id === 'S05' && f.sel.includes('deploys')), 'twoviews.html: the first view\'s retry does not cover the second view in error (S05 on section.deploys)');
const urlplain = await gate('urlplain.html', 'landing', '--no-interact', '--no-break', '--states', 'error');
check(urlplain.errors.some((f) => f.id === 'S05'), 'urlplain.html: ?state=error without filled is compared with the plain page, so its Settings button is no way forward (S05)');
// A view the page hides at a width (display: none) is not checked there; the view on screen has its retry.
const responsive = await gate('responsive.html', 'landing', '--no-interact', '--no-break');
check(!responsive.crashed && !responsive.errors.some((f) => f.id === 'S05'), 'responsive.html: a view hidden at this width is not checked, and the one shown has its retry (no S05 at either width)');
const twotext = await gate('twotext.html', 'landing', '--no-interact', '--no-break');
check(has(twotext, 'S05', 'warn', 'deploys') && !has(twotext, 'S05', 'warn', 'builds'), 'twotext.html: one view explaining its error does not cover the other, nor does a heading kept in every state (S05 warning on section.deploys only)');
const sharedhead = await gate('sharedhead.html', 'landing', '--no-interact', '--no-break');
check(!sharedhead.crashed && has(sharedhead, 'S05', 'warn') && !sharedhead.errors.some((f) => f.id === 'S05'), 'sharedhead.html: with no filled view, a heading in a block shared by loading and error does not explain the error (S05 warning, retry counted)');
const urlcount = await gate('urlcount.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(urlcount.errors.some((f) => f.id === 'S05'), 'urlcount.html: with ?state=, a button outside the chrome whose count changes is the same button, not a way forward (S05)');
const alonetext = await gate('alonetext.html', 'landing', '--no-interact', '--no-break');
check(!alonetext.crashed && !has(alonetext, 'S05', 'warn', 'builds') && !alonetext.errors.some((f) => f.id === 'S05' && f.sel.includes('builds')), 'alonetext.html: an error-only explanation nested in a loading/error wrapper explains the error (no S05 on section.builds)');
check(has(alonetext, 'S05', 'warn', 'deploys'), 'alonetext.html: with only a loading block, a paragraph shown in every state does not explain the error (S05 warning on section.deploys)');
const iconretry = await gate('iconretry.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(!iconretry.crashed && !iconretry.errors.some((f) => f.id === 'S05'), 'iconretry.html: an icon-only Retry is told from an icon-only Settings of the same class by its accessible name (no S05)');
const imgretry = await gate('imgretry.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(!imgretry.crashed && !imgretry.errors.some((f) => f.id === 'S05'), 'imgretry.html: an image-only Retry is told from an image-only Settings of the same class by its alt text (no S05)');
const explain = await gate('explain.html', 'landing', '--no-interact', '--no-break');
check(has(explain, 'S05', 'warn', 'activity'), 'explain.html: with a filled view, a heading in a block shared by loading and error does not explain the error (S05 warning on section.activity)');
check(!explain.crashed && !has(explain, 'S05', 'warn', 'nested'), 'explain.html: an error-only explanation nested in a loading/error wrapper still counts beside a filled view (no S05 warning on section.nested)');
check(has(explain, 'S05', 'warn', 'labelled') && !explain.errors.some((f) => f.id === 'S05' && f.sel.includes('labelled')), 'explain.html: a span labelling the retry through aria-labelledby is its label, not the explanation (S05 warning on section.labelled, retry counted)');
check(has(explain, 'S05', 'warn', 'switched') && !explain.errors.some((f) => f.id === 'S05' && f.sel.includes('switched')), 'explain.html: a span labelling a switch is that switch\'s label, not the explanation (S05 warning on section.switched)');
check(has(explain, 'S05', 'warn', 'listed') && !explain.errors.some((f) => f.id === 'S05' && f.sel.includes('listed')), 'explain.html: a span labelling a listbox is that listbox\'s label, not the explanation (S05 warning on section.listed)');
check(has(explain, 'S05', 'warn', 'fallback') && !explain.errors.some((f) => f.id === 'S05' && f.sel.includes('fallback')), 'explain.html: a span labelling a role="listbox group" is still a listbox\'s label, not the explanation (S05 warning on section.fallback)');
check(has(explain, 'S05', 'warn', 'splitter') && !explain.errors.some((f) => f.id === 'S05' && f.sel.includes('splitter')), 'explain.html: a span labelling a focusable splitter is that control\'s label, not the explanation (S05 warning on section.splitter)');
check(has(explain, 'S05', 'warn', 'scripted') && !explain.errors.some((f) => f.id === 'S05' && f.sel.includes('scripted')), 'explain.html: a span labelling a splitter focusable only by script (tabindex -1) is its label, not the explanation (S05 warning on section.scripted)');
check(has(explain, 'S05', 'warn', 'ruled') && !explain.errors.some((f) => f.id === 'S05' && f.sel.includes('ruled')), 'explain.html: a span labelling a focusable native <hr> (an implicit separator) is its label, not the explanation (S05 warning on section.ruled)');
const collapsed = await gate('collapsed.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(!collapsed.crashed && !collapsed.errors.some((f) => f.id === 'S05'), 'collapsed.html: a referenced label hidden with visibility: collapse still names the button, so Retry is told from Settings (no S05)');
const urlaside = await gate('urlaside.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(urlaside.errors.some((f) => f.id === 'S05'), 'urlaside.html: with ?state=, links in an aside or footer with an explicit landmark role are page chrome, not a way forward (S05)');
const veiled = await gate('veiled.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(!veiled.crashed && !veiled.errors.some((f) => f.id === 'S05'), 'veiled.html: visible text below an invisible wrapper in a referenced label names the button, so Retry is told from Settings (no S05)');
const visref = await gate('visref.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(visref.errors.some((f) => f.id === 'S05'), 'visref.html: a label made visible inside a hidden wrapper keeps skipping its hidden image, so the Settings button is unchanged and the error adds no action (S05)');
const nestedref = await gate('nestedref.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(!nestedref.crashed && !nestedref.errors.some((f) => f.id === 'S05'), 'nestedref.html: a hidden label\'s nested hidden image names the button, so Retry is told from Settings (no S05)');
const labelimg = await gate('labelimg.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(!labelimg.crashed && !labelimg.errors.some((f) => f.id === 'S05'), 'labelimg.html: a button labelled by an image reads that image\'s alt, so Retry is told from Settings (no S05)');
const hiddenalt = await gate('hiddenalt.html', 'landing', '--no-interact', '--no-break', '--states', 'filled,error');
check(hiddenalt.errors.some((f) => f.id === 'S05'), 'hiddenalt.html: a hidden image\'s alt is not part of the Open button\'s name, so the error adds no action (S05)');
const urlheading = await gate('urlheading.html', 'landing', '--no-interact', '--no-break', '--states', 'error');
check(!urlheading.crashed && has(urlheading, 'S05', 'warn') && !urlheading.errors.some((f) => f.id === 'S05'), 'urlheading.html: with ?state=, a heading the plain page also shows and the retry\'s label do not explain the error (S05 warning, retry counted)');
const contents = await gate('contents.html', 'landing', '--no-interact', '--no-break');
check(!contents.crashed && !contents.errors.some((f) => f.id === 'S05'), 'contents.html: a visible retry inside a display: contents error block counts (no S05)');
check(urlbar.errors.some((f) => f.id === 'S05'), 'urlbar.html: with ?state=, an error that adds no action fails S05 though Settings shows in every state');
// Every markup view needs its own required states: one complete view does not cover another.
const twoviewstate = await gate('twoviewstate.html', 'app', '--no-interact', '--no-break');
check(twoviewstate.errors.some((f) => f.id === 'S01' && f.sel.includes('second')) && !twoviewstate.errors.some((f) => f.id === 'S01' && f.sel.includes('first')), 'twoviewstate.html: S01 names only the view missing "error"');
// A link-backed tab that navigates is a response; the run still writes its report.
const navtab = await gate('navtab.html', 'landing', '--no-break');
check(!navtab.crashed && !navtab.errors.some((f) => f.id === 'B05' && f.sel.includes('goto')), 'navtab.html: a navigating tab counts as a response and the report is written');
// An already-selected tab keeps its panel and is exempt from B05; an unresponsive inactive tab still fails.
const tabs = await gate('tabselected.html', 'landing', '--no-break');
check(!tabs.crashed && !tabs.errors.some((f) => f.id === 'B05' && f.sel.includes('tab-on')) && tabs.errors.some((f) => f.id === 'B05' && f.sel.includes('tab-off')), 'tabselected.html: the selected tab is exempt from B05, the unresponsive inactive tab still fails');
// State names come from the page: they must not steer screenshot paths out of the output folder.
const escaped = await gate('escape.html', 'landing', '--no-interact', '--no-break');
const outOf = escaped.extra.length ? dirname(escaped.extra[0]) : '';
check(escaped.extra.length > 0 && escaped.extra.every((f) => dirname(f) === outOf) && !readdirSync(outRoot).some((f) => f.startsWith('escaped')), 'escape.html: a state named x/../../escaped keeps its screenshots in the output folder');

// Tokens set inline on <html> count, and token CSS the page can't read is reported, not silently skipped.
const inline = await gate('inline.html', 'landing', '--no-interact', '--no-break');
check(inline.mode === 'tokens' && has(inline, 'R01', 'error') && !has(inline, 'R00', 'warn'), 'inline.html: tokens declared inline on <html> are checked (R01)');
const imported = await gate('imported.html', 'landing', '--no-interact', '--no-break');
check(imported.mode === 'tokens' && !has(imported, 'R01', 'error') && !has(imported, 'R00', 'warn'), `imported.html: tokens from an @import count${has(imported, 'R01', 'error') ? ' (R01 on a token colour)' : ''}`);
const motion = await gate('motion.html', 'landing', '--no-interact', '--no-break');
check(!motion.crashed && !motion.errors.some((f) => f.id === 'R16' && f.detail.includes('prefers-reduced-motion')), 'motion.html: a reduced-motion rule in an imported stylesheet counts (no R16)');
const server = createServer((req, res) => {
  const name = new URL(req.url, 'http://x').pathname.slice(1);
  if (!['xorigin.html', 'tokens.css', 'plain.html', 'urlretry.html'].includes(name)) { res.writeHead(404).end(); return; }
  const body = readFileSync(join(here, 'fixtures', name), 'utf8').replaceAll('__PORT__', String(server.address().port));
  res.writeHead(200, { 'content-type': name.endsWith('.css') ? 'text/css' : 'text/html' }).end(body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
// A direct link to the error state: the plain baseline drops ?state, so the retry the error adds still counts.
const direct = await gate(`http://127.0.0.1:${server.address().port}/urlretry.html?state=error`, 'landing', '--no-interact', '--no-break', '--states', 'error');
check(!direct.crashed && !direct.errors.some((f) => f.id === 'S05'), 'urlretry.html?state=error: the plain baseline is the page without ?state, so the retry the error adds counts (no S05)');
// An HTTP error answer is not graded: the run fails and says so, unless --allow-http-error asks for it.
const missingUrl = `http://127.0.0.1:${server.address().port}/missing.html`;
const notFound = await node([join(here, 'run.mjs'), missingUrl, '--type', 'landing', '--no-interact', '--no-break', '--out', mkdtempSync(join(outRoot, 'selftest-'))]);
const allowed = await gate(missingUrl, 'landing', '--no-interact', '--no-break', '--allow-http-error');
const notAllowed = await node([join(here, 'run.mjs'), missingUrl, '--type', 'landing', '--no-interact', '--no-break', '--allow-http-error=false']);
check(notAllowed.status === 2, `--allow-http-error=false is refused, not read as the flag (exit ${notAllowed.status})`);
check(notFound.status === 1 && notFound.stdout.includes('HTTP 404') && !allowed.crashed, `a preview answering 404 fails the run (exit ${notFound.status}); --allow-http-error checks it anyway`);
const xorigin = await gate(`http://127.0.0.1:${server.address().port}/xorigin.html`, 'landing', '--no-interact', '--no-break');
check(xorigin.mode === 'tokens' && has(xorigin, 'R00', 'warn'), 'xorigin.html: a token stylesheet from another origin is reported as unreadable (R00 warning)');

// `.tiny` must not hide the R10 finding on button.tiny-btn; `.tiny-btn` must.
const design = (rule) => { const dir = mkdtempSync(join(outRoot, 'design-')); writeFileSync(join(dir, 'DESIGN.md'), '```gate\n' + rule + '\n```\n'); return join(dir, 'DESIGN.md'); };
const r10 = (r) => [...r.errors, ...r.warnings].some((f) => f.id === 'R10' && f.sel.includes('tiny-btn'));
const loose = await gate('bad.html', 'landing', '--no-interact', '--no-break', '--design', design('ignore: R10 .tiny'));
const exact = await gate('bad.html', 'landing', '--no-interact', '--no-break', '--design', design('ignore: R10 .tiny-btn'));
check(r10(loose) && !r10(exact), 'ignore: R10 .tiny keeps the finding on button.tiny-btn; ignore: R10 .tiny-btn drops it');
// The ignore is applied to every overflowing row before the report keeps three examples.
const wide = await gate('wide.html', 'landing', '--no-interact', '--design', design('ignore: K01 .keep'));
check(has(wide, 'K01', 'error', 'other'), 'wide.html: ignore: K01 .keep still reports the wide row outside .keep');
// Membership is read while hovering: .shifty:hover covers the hover shift, .shifty:not(:hover) does not.
const b01 = (r) => has(r, 'B01', 'error', 'shifty');
const hoverIn = await gate('bad.html', 'landing', '--no-break', '--design', design('ignore: B01 .shifty:hover'));
const hoverOut = await gate('bad.html', 'landing', '--no-break', '--design', design('ignore: B01 .shifty:not(:hover)'));
check(!b01(hoverIn) && b01(hoverOut), 'ignore: B01 .shifty:hover drops the hover shift; ignore: B01 .shifty:not(:hover) keeps it');
// The selector is matched on the page: `button` drops the finding on the button, not on a link with class="button".
const scoped = await gate('ignore.html', 'landing', '--no-interact', '--no-break', '--design', design('ignore: R10 button'));
const tapAt = (text) => [...scoped.errors, ...scoped.warnings].some((f) => f.id === 'R10' && f.sel.includes(text));
check(tapAt('a.button') && !tapAt('button.tiny'), 'ignore: R10 button drops the finding on button.tiny and keeps it on a.button');
// The title moves in "loading" outside .exception; only the last state checked wraps it in .exception.
const scope = await gate('scope.html', 'app', '--no-interact', '--no-break', '--states', 'filled,loading,error', '--design', design('ignore: S03 .exception'));
check(has(scope, 'S03', 'error', 'h1'), 'ignore: S03 .exception keeps a move made outside .exception in another state');
// A scoped S05 ignore covers only the error view it matches, not another view in error.
const twoerr = await gate('twoviewerror.html', 'landing', '--no-interact', '--no-break', '--design', design('ignore: S05 .readonly'));
check(twoerr.errors.some((f) => f.id === 'S05' && f.sel.includes('two')) && !twoerr.errors.some((f) => f.id === 'S05' && f.sel.includes('one')), 'twoviewerror.html: ignore: S05 .readonly exempts the matching error view only');
// Two scoped ignores, one per element, cover a finding grouped over both elements.
const splitAll = await gate('split.html', 'landing', '--no-interact', '--no-break');
const splitIgnored = await gate('split.html', 'landing', '--no-interact', '--no-break', '--design', design('ignore: R01 .pricing\nignore: R01 .footer'));
check(has(splitAll, 'R01', 'error') && !has(splitIgnored, 'R01', 'error'), 'split.html: ignore: R01 .pricing plus ignore: R01 .footer cover one colour used in both');
// Scoped ignores drop covered BAN, R11, R17 and R18 matches before selecting representatives, and ban-text spans inline markup.
const igOrder = await gate('ignoreorder.html', 'landing', '--no-interact', '--no-break', '--design', design('ban: text-transform: uppercase\nban-text: Get started\nignore: BAN .skip\nignore: R11 .skip\nignore: R17 .skip\nignore: R18 .skip'));
check(has(igOrder, 'BAN', 'error', 'ban-keep') && has(igOrder, 'BAN', 'error', 'ban-inline') && !has(igOrder, 'BAN', 'error', 'main') && has(igOrder, 'R11', 'error', 'wide-keep') && has(igOrder, 'R17', 'error', 'num-keep') && has(igOrder, 'R18', 'error', 'lorem-keep'), 'ignoreorder.html: ignored-first elements do not hide unignored BAN, R11, R17 or R18 findings and ban-text matches across inline markup');
// Phone-only state views are discovered at phone width even when desktop mounts none.
const phoneApp = await gate('phoneview.html', 'app', '--no-interact', '--no-break');
const phoneLand = await gate('phoneview.html', 'landing', '--no-interact', '--no-break');
check(phoneApp.errors.some((f) => f.id === 'S01' && f.sel.includes('mobile-sheet') && f.at.includes('390')) && phoneLand.extra.some((p) => p.includes('mobile-only') && p.includes('-390')) && phoneLand.errors.some((f) => f.id === 'R09' && f.at.includes('390/mobile-only')), 'phoneview.html: a phone-only view is validated for S01 and its unique states are captured and audited at 390');
// Same-document history.pushState keeps interaction probes active (B12 catches a dialog ignoring Escape).
const pushDlg = await gate('pushstate.html', 'landing', '--no-break');
check(!pushDlg.crashed && has(pushDlg, 'B12', 'error', 'open-dlg'), 'pushstate.html: a history-updating dialog that ignores Escape still fails B12');
// Animated exit dialogs close after transitionend, detached SPA triggers skip B06, and fallback role="tab button" is tested for B05.
const fadeClose = await gate('fadeclose.html', 'landing', '--no-break');
check(!fadeClose.crashed && !has(fadeClose, 'B12', 'error', 'open-fade') && fadeClose.extra.some((p) => p.includes('motion-')) && !has(fadeClose, 'B06', 'error', 'spa-link') && has(fadeClose, 'B05', 'error', 'fallback-tab'), 'fadeclose.html: animated Escape close passes with motion strip, detached SPA trigger skips B06, and role="tab button" is checked for B05');
// Selected-tab exemption applies only to effective role="tab", not a selected expandable treeitem.
const treeItem = await gate('treeitem.html', 'landing', '--no-break');
check(!treeItem.crashed && has(treeItem, 'B05', 'error', 'folder'), 'treeitem.html: a selected expandable treeitem with no click handler fails B05');
// Contrast composites partial opacity onto the backdrop and skips zero-opacity unpainted text and ancestors.
const opa = await gate('opacity.html', 'landing', '--no-interact', '--no-break');
check(has(opa, 'R09', 'error', 'muted-p') && has(opa, 'R09', 'error', 'wrapped-p') && has(opa, 'R09', 'error', 'card-p') && !has(opa, 'R09', 'error', 'solid-p') && !has(opa, 'R09', 'error', 'tip-zero') && !has(opa, 'R09', 'error', 'anc-zero'), 'opacity.html: R09 catches translucent paragraphs, wrappers and cards while skipping zero-opacity text and ancestors');
// Moving an existing filled-view action into the error layout is not new recovery; data-recovery and nested-view exclusion stay intact.
const movedAct = await gate('movedaction.html', 'landing', '--no-interact', '--no-break');
check(has(movedAct, 'S05', 'error', 'view') && !has(movedAct, 'S05', 'error', 'override') && !has(movedAct, 'S05', 'error', 'outer'), 'movedaction.html: moving an existing filled-view action into error fails S05, while data-recovery and nested views stay accurate');
// Adding a presentation class to the same unkeyed button in a URL-driven error state is not a new recovery action.
const urlMuted = await gate('urlmuted.html', 'landing', '--no-interact', '--no-break', '--states', 'error');
check(!urlMuted.crashed && urlMuted.errors.some((f) => f.id === 'S05'), 'urlmuted.html: adding a styling class to the same unkeyed button in ?state=error still fails S05');
// An unreadable explicit --design path exits 2 with a diagnostic before launching the browser.
const missingDesign = join(outRoot, 'no-such-DESIGN.md');
const badDesignRun = await node([join(here, 'run.mjs'), join(here, 'fixtures', 'plain.html'), '--type', 'app', '--design', missingDesign]);
check(badDesignRun.status === 2 && badDesignRun.stdout.includes(missingDesign), `an invalid explicit --design path exits 2 naming the file (exit ${badDesignRun.status})`);
// A DESIGN.md saved with Windows line endings still applies.
const crlf = mkdtempSync(join(outRoot, 'design-'));
writeFileSync(join(crlf, 'DESIGN.md'), '```gate\r\nban-text: Invoices\r\n```\r\n');
check((await gate('plain.html', 'app', '--no-interact', '--no-break', '--design', join(crlf, 'DESIGN.md'))).errors.some((f) => f.id === 'BAN'), 'a CRLF DESIGN.md gate block still bans "Invoices" on plain.html');

// Two local pages with the same file name get separate default output folders.
const pair = ['a', 'b'].map((d) => { const dir = join(mkdtempSync(join(outRoot, 'same-')), d); mkdirSync(dir); copyFileSync(join(here, 'fixtures', 'plain.html'), join(dir, 'index.html')); return join(dir, 'index.html'); });
const before = new Set(readdirSync(outRoot));
for (const page of pair) await node([join(here, 'run.mjs'), page, '--type', 'app', '--no-interact', '--no-break']);
const made = readdirSync(outRoot).filter((d) => !before.has(d) && d.startsWith('index-html'));
check(made.length === 2, `same-named pages in two folders write two output folders (${made.length})`);

// Two URLs that differ only in their query get separate default output folders.
const host = `127-0-0-1-${server.address().port}-plain-html`;
const seenBefore = new Set(readdirSync(outRoot));
for (const q of ['?state=a', '?state=b']) await node([join(here, 'run.mjs'), `http://127.0.0.1:${server.address().port}/plain.html${q}`, '--type', 'app', '--no-interact', '--no-break']);
// Comparison forwards --states and --design to every variant, so two URL-state variants are checked the same way.
const stDesign = design('ban-text: Builds');
const stOut = mkdtempSync(join(outRoot, 'compare-states-'));
const stBase = `http://127.0.0.1:${server.address().port}/urlretry.html`;
const stCmp = await node([join(here, 'compare.mjs'), `${stBase}?state=filled`, `${stBase}?state=error`, '--type', 'landing', '--out', stOut, '--states', 'filled,error', '--design', stDesign]);
const stRun = readdirSync(stOut)[0] || '';
const stReports = ['A', 'B'].map((d) => { const f = join(stOut, stRun, d, 'report.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; });
check(stCmp.status === 0 && stReports.every((r) => r && r.design === stDesign && r.errors.some((f) => f.id === 'BAN') && [...r.screenshots, ...r.extra].some((p) => p.includes('state-'))), `compare forwards --states and --design to URL-state variants (exit ${stCmp.status})`);
server.close();
const urlMade = readdirSync(outRoot).filter((d) => !seenBefore.has(d) && d.startsWith(host));
check(urlMade.length === 2, `one URL with two queries writes two output folders (${urlMade.length})`);

// A comparison never shows an earlier run's report for a variant whose run failed.
const cmpOut = mkdtempSync(join(outRoot, 'compare-'));
const cmp = (...pages) => node([join(here, 'compare.mjs'), ...pages.map((p) => join(here, 'fixtures', p)), '--type', 'app', '--out', cmpOut]);
const first = await cmp('plain.html', 'plain.html');
const second = await cmp('plain.html', 'missing.html');
check(first.status === 0 && second.status !== 0 && second.stdout.includes('FAILED'), `compare: a variant whose run fails fails the comparison (exit ${first.status}, then ${second.status})`);

// The walk tests run a private copy of walk.mjs, so its state file (out/ beside the copy) is theirs alone: a walk someone
// has open in this gate folder is never typed into, clicked, stopped or cleared. While they run, a stand-in for such a walk
// sits in the shared state file (only when that file is free) and must receive nothing.
const userState = join(outRoot, 'walk-state.json');
const userBefore = existsSync(userState) ? readFileSync(userState, 'utf8') : null;
let userHits = 0;
const userWalk = createServer((req, res) => { if (req.method !== 'GET') userHits++; res.setHeader('x-walk-session', 'user-walk'); res.end('user-walk'); });
await new Promise((ok) => userWalk.listen(0, '127.0.0.1', ok));
const userStand = JSON.stringify({ port: userWalk.address().port, session: 'user-walk' });
if (userBefore === null) writeFileSync(userState, userStand);
const walkHome = mkdtempSync(join(outRoot, 'walk-'));
copyFileSync(join(here, 'walk.mjs'), join(walkHome, 'walk.mjs'));
const walkJs = join(walkHome, 'walk.mjs');
const walkState = join(walkHome, 'out', 'walk-state.json');
const walk = (...a) => node([walkJs, ...a]);
// A scenario whose start fails is reported and its other commands are skipped.
const begin = async (what, page) => { const r = await walk('start', page); if (!r.stdout.includes('YOU CAN USE')) check(false, `${what}: the walk did not start (exit ${r.status})`); return r.stdout.includes('YOU CAN USE') ? r : null; };

// The walk never prints what was typed, chosen or held in an editor.
const opened = await begin('walk on login.html', join(here, 'fixtures', 'login.html'));
if (opened) {
  const typed = await walk('type', '1', 'hunter2-secret');
  const looked = await walk('look');
  const keyed = await walk('type', '2', 'sk-dummy-key-42');
  const keyLook = await walk('look');
  const noted = await walk('type', '4', 'note-secret-77');
  const noteLook = await walk('look');
  await walk('type', '8', 'wrap-secret-99');
  const wrapLook = await walk('look');
  const chose = await walk('select', '10', 'other-account-42');
  await walk('type', '5', 'query-secret-88');
  const searched = await walk('click', '6');
  const again = await walk('start', join(here, 'fixtures', 'login.html'));
  const still = await walk('look');
  await walk('stop');
  check(typed.stdout.includes('YOU CAN USE') && ![typed.stdout, looked.stdout].some((o) => o.includes('hunter2')), 'walk: a typed password is never printed, on the step or on a later look');
  check(keyLook.stdout.includes('YOU CAN USE') && ![keyed.stdout, keyLook.stdout].some((o) => o.includes('sk-dummy')), 'walk: text typed into a plain text field is never printed either');
  check(noteLook.stdout.includes('"Note" = (filled') && searched.stdout.includes('q=') && ![noted.stdout, noteLook.stdout, searched.stdout].some((o) => /note-secret|query-secret/.test(o)), 'walk: an editable area and a GET form\'s address never print what was typed');
  check(opened.stdout.includes('"Draft" = (filled') && ![opened.stdout, wrapLook.stdout].some((o) => o.includes('draft-secret')), 'walk: editor text the page\'s CSS forces visible is not printed');
  check(chose.stdout.includes('select 10 (an option)') && chose.stdout.includes('(2 options, one chosen)') && ![opened.stdout, chose.stdout].some((o) => /acct-secret|other-account/.test(o)), 'walk: neither the chosen option nor the select command\'s option is printed');
  check(wrapLook.stdout.includes('YOU CAN USE') && !wrapLook.stdout.includes('wrap-secret'), 'walk: a focusable wrapper around an editor does not show the typed text as its label');
  check(again.status === 2 && still.stdout.includes('YOU CAN USE'), `walk: a second start while a walk runs is refused and the first walk keeps going (exit ${again.status})`);
}
// An old walk ending must not delete the state file of the walk that replaced it.
if (await begin('walk for the state-file check', join(here, 'fixtures', 'login.html'))) {
  const { port: oldPort, session: oldSession } = JSON.parse(readFileSync(walkState, 'utf8'));
  writeFileSync(walkState, JSON.stringify({ port: 1 }));
  await fetch(`http://127.0.0.1:${oldPort}`, { method: 'POST', body: JSON.stringify({ session: oldSession, args: ['stop'] }) }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1000));
  const kept = existsSync(walkState) && JSON.parse(readFileSync(walkState, 'utf8')).port === 1;
  rmSync(walkState, { force: true });
  check(kept, 'walk: a walk that ends leaves the state file of a newer walk alone');
}
// Two starts while the first page is still loading: only the first gets the folder.
const slow = createServer((req, res) => setTimeout(() => res.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync(join(here, 'fixtures', 'login.html'))), 2500));
await new Promise((ok) => slow.listen(0, '127.0.0.1', ok));
const firstStart = walk('start', `http://127.0.0.1:${slow.address().port}/`);
await new Promise((r) => setTimeout(r, 1000));
const overlap = await walk('start', join(here, 'fixtures', 'plain.html'));
const firstDone = await firstStart;
const onFirst = await walk('look');
await walk('stop');
slow.close();
check(overlap.status === 2 && firstDone.stdout.includes('Sign in') && onFirst.stdout.includes('Sign in'), `walk: a start while another is still opening its page is refused (exit ${overlap.status})`);
// A start left behind by a walk that died is never taken over by a new start, however old; stop clears it.
const dead = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
await new Promise((r) => dead.on('close', r));
mkdirSync(dirname(walkState), { recursive: true });
writeFileSync(walkState, JSON.stringify({ starting: 'left-over', pid: dead.pid }));
const old = new Date(Date.now() - 10 * 60 * 1000);
utimesSync(walkState, old, old);
const overStale = await walk('start', join(here, 'fixtures', 'login.html'));
const staleKept = existsSync(walkState) && readFileSync(walkState, 'utf8').includes('left-over');
const cleared = await walk('stop');
const fresh = await walk('start', join(here, 'fixtures', 'login.html'));
await walk('stop');
check(overStale.status === 2 && staleKept && cleared.stdout.includes('cleared') && fresh.stdout.includes('YOU CAN USE'), `walk: a dead walk's state is not taken over by start (exit ${overStale.status}); stop clears it`);
// A control that appears after the screen was shown does not take over the number the walker was given.
if (await begin('walk on delayed.html', join(here, 'fixtures', 'delayed.html'))) {
  await new Promise((r) => setTimeout(r, 1500));
  const clicked = await walk('click', '1');
  await walk('stop');
  check(clicked.stdout.includes('Saved') && !clicked.stdout.includes('Deleted'), 'walk: click 1 still presses the Save shown as [1] after a Delete button appears above it');
}
// Something else answering on a dead walk's port is not the walk: no command reaches it.
const stranger = createServer((req, res) => res.writeHead(404).end('stranger-page'));
await new Promise((ok) => stranger.listen(0, '127.0.0.1', ok));
writeFileSync(walkState, JSON.stringify({ port: stranger.address().port, session: 'gone' }));
const toStranger = await walk('look');
const strangerCleared = await walk('stop');
stranger.close();
check(toStranger.status === 2 && !toStranger.stdout.includes('stranger-page') && strangerCleared.stdout.includes('cleared'), `walk: a stranger on a dead walk's port gets no command (exit ${toStranger.status})`);
// Something holding the port without ever answering: stop gives up within seconds and clears it.
const silent = createServer(() => {});
await new Promise((ok) => silent.listen(0, '127.0.0.1', ok));
writeFileSync(walkState, JSON.stringify({ port: silent.address().port, session: 'gone' }));
const silentStop = await node([walkJs, 'stop'], {}, 15000);
silent.closeAllConnections();
silent.close();
rmSync(walkState, { force: true });
check(silentStop.status === 0 && silentStop.stdout.includes('does not answer') && silentStop.stdout.includes('cleared'), `walk: stop on a port that never answers ends within seconds (exit ${silentStop.status})`);
// The same stall while the walk's own process is alive: stop keeps the folder reserved until that process has exited,
// and so does a port that refuses while it lives. A live process running another session is not the walk.
const stalled = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', 'serve', `page-${'x'.repeat(300)}.html`, '1280', 'stalled'], { stdio: 'ignore' });
const stall = createServer(() => {});
await new Promise((ok) => stall.listen(0, '127.0.0.1', ok));
writeFileSync(walkState, JSON.stringify({ port: stall.address().port, session: 'stalled', pid: stalled.pid }));
const stallStop = await node([walkJs, 'stop'], {}, 15000);
const stallKept = existsSync(walkState) && readFileSync(walkState, 'utf8').includes('stalled');
const shut = createServer(() => {});
await new Promise((ok) => shut.listen(0, '127.0.0.1', ok));
const shutPort = shut.address().port;
await new Promise((ok) => shut.close(ok));
writeFileSync(walkState, JSON.stringify({ port: shutPort, session: 'stalled', pid: stalled.pid }));
const refusedStop = await node([walkJs, 'stop'], {}, 15000);
const refusedKept = existsSync(walkState) && readFileSync(walkState, 'utf8').includes(String(shutPort));
check(refusedStop.status === 2 && refusedKept, `walk: stop keeps the folder of a live walk whose port refuses (exit ${refusedStop.status})`);
// With no procfs, ps tells; with neither, a live process is not called the walk: the folder is kept and nothing is to be ended.
const noProc = join(mkdtempSync(join(outRoot, 'noproc-')), 'proc');
writeFileSync(walkState, JSON.stringify({ port: shutPort, session: 'stalled', pid: stalled.pid }));
const viaPs = await node([walkJs, 'stop'], { UI_GATE_WALK_PROC: noProc, COLUMNS: '20' }, 15000);
check(viaPs.status === 2 && existsSync(walkState) && viaPs.stdout.includes(`process ${stalled.pid}) is still running`), `walk: with no procfs, ps identifies the live walk past a long page name in a narrow terminal, and stop keeps its folder (exit ${viaPs.status})`);
const unsure = await node([walkJs, 'stop'], { UI_GATE_WALK_PROC: noProc, PATH: dirname(noProc) }, 15000);
check(unsure.status === 2 && existsSync(walkState) && unsure.stdout.includes('cannot show') && !unsure.stdout.includes('end that process'), `walk: with neither procfs nor ps, a live process is not called the walk: the folder is kept and nothing is to be ended (exit ${unsure.status})`);
// A start record whose pid now belongs to a process begun at another time is stale; with no start time recorded the
// folder is kept and the message says how to clear it by hand.
// A ps start time is read in UTC, so a stop run under another time zone still knows a start that is opening its page.
const utc = spawnSync('ps', ['-ww', '-o', 'lstart=', '-p', String(stalled.pid)], { encoding: 'utf8', env: { ...process.env, TZ: 'UTC0', LC_ALL: 'C' } }).stdout.trim().replace(/\s+/g, ' ');
writeFileSync(walkState, JSON.stringify({ starting: 'opening', pid: stalled.pid, since: `psutc ${utc}`, host: hostname() }));
const zoned = await node([walkJs, 'stop'], { UI_GATE_WALK_PROC: noProc, TZ: 'EST5', LC_ALL: 'C' }, 15000);
check(zoned.status === 2 && existsSync(walkState) && zoned.stdout.includes('still opening'), `walk: with no procfs, a stop under another time zone still knows a start opening its page (exit ${zoned.status})`);
// Readings are compared only when taken the same way on the same machine: another host or another way of reading keeps
// the folder for a hand to clear.
if (existsSync('/proc/self/stat')) {
  const boot = existsSync('/proc/sys/kernel/random/boot_id') ? readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() : '-';
  writeFileSync(walkState, JSON.stringify({ starting: 'left-over', pid: stalled.pid, since: `proc ${boot} 1`, host: hostname() }));
  const reusedStart = await node([walkJs, 'stop'], {}, 15000);
  check(reusedStart.status === 0 && reusedStart.stdout.includes('cleared') && !existsSync(walkState), `walk: a start record whose pid was given to another process is cleared by stop (exit ${reusedStart.status})`);
  writeFileSync(walkState, JSON.stringify({ starting: 'left-over', pid: stalled.pid, since: `proc ${boot} 1`, host: 'another-machine' }));
  const elsewhere = await node([walkJs, 'stop'], {}, 15000);
  check(elsewhere.status === 2 && existsSync(walkState) && elsewhere.stdout.includes('by hand'), `walk: a start record from another machine keeps the folder for a hand to clear (exit ${elsewhere.status})`);
  writeFileSync(walkState, JSON.stringify({ starting: 'left-over', pid: stalled.pid, since: 'ps Mon Jan 1 00:00:00 2001', host: hostname() }));
  const otherWay = await node([walkJs, 'stop'], {}, 15000);
  check(otherWay.status === 2 && existsSync(walkState) && otherWay.stdout.includes('by hand'), `walk: a start time read another way than now is not compared; the folder is kept (exit ${otherWay.status})`);
}
writeFileSync(walkState, JSON.stringify({ starting: 'left-over', pid: stalled.pid }));
const unsureStart = await node([walkJs, 'stop'], {}, 15000);
check(unsureStart.status === 2 && existsSync(walkState) && unsureStart.stdout.includes('by hand'), `walk: a start record whose process cannot be dated keeps the folder and says how to clear it by hand (exit ${unsureStart.status})`);
if (existsSync('/proc/self/cmdline')) {
  writeFileSync(walkState, JSON.stringify({ port: stall.address().port, session: 'another-walk', pid: stalled.pid }));
  const reusedStop = await node([walkJs, 'stop'], {}, 15000);
  check(reusedStop.status === 0 && !existsSync(walkState), `walk: a live process running another session is not the walk, so stop clears its state (exit ${reusedStop.status})`);
}
writeFileSync(walkState, JSON.stringify({ port: stall.address().port, session: 'stalled', pid: stalled.pid }));
stalled.kill();
await new Promise((r) => stalled.on('close', r));
const stallCleared = await node([walkJs, 'stop'], {}, 15000);
stall.closeAllConnections();
stall.close();
rmSync(walkState, { force: true });
check(stallStop.status === 2 && stallKept && stallCleared.stdout.includes('cleared'), `walk: stop keeps a stalled walk's folder while its process lives (exit ${stallStop.status}), and clears it once it has exited`);
// A start that gives up waiting ends its walk first, so nothing publishes after it reported failure.
const slower = createServer((req, res) => setTimeout(() => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>late</title><p>late</p>'), 4000));
await new Promise((ok) => slower.listen(0, '127.0.0.1', ok));
const late = await node([walkJs, 'start', `http://127.0.0.1:${slower.address().port}/`], { UI_GATE_WALK_OPEN_MS: '1000' });
await new Promise((r) => setTimeout(r, 4500));
slower.close();
const lateState = existsSync(walkState);
if (lateState) await walk('stop');
check(late.status === 1 && !lateState, `walk: a start that times out leaves no walk behind (exit ${late.status}, state file ${lateState ? 'left' : 'gone'})`);
// A walk whose start command never sends a command still shuts down on its idle timer.
const orphan = spawn(process.execPath, [walkJs, 'serve', join(here, 'fixtures', 'plain.html'), '1280', 'orphan-session'], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, UI_GATE_WALK_IDLE_MS: '1500' } });
const orphanGone = new Promise((r) => orphan.on('close', () => r(true)));
await new Promise((r) => orphan.stdout.once('data', r));
const endedAlone = await Promise.race([orphanGone, new Promise((r) => setTimeout(() => r(false), 8000))]);
if (!endedAlone) orphan.kill();
check(endedAlone, 'walk: a walk that never gets a command still shuts down on its idle timer');
// The stand-in for someone's open walk got nothing, and the shared state file is as it was.
userWalk.close();
const userAfter = existsSync(userState) ? readFileSync(userState, 'utf8') : null;
if (userBefore === null && userAfter === userStand) rmSync(userState, { force: true });
check(userHits === 0 && userAfter === (userBefore ?? userStand), `walk tests leave a walk already open in this folder alone (${userHits} commands reached it)`);

process.exit(failed ? 1 : 0);
````
