import {
  expect,
  find,
  listCommands,
  mount,
  pointer,
  runCommand,
  test,
} from '@minimax/mcode-plugin-extension/testing';

import { SeasonEngine } from './engine';
import { register } from './register';
import { autumnBank } from './seasons/autumn';
import { springBank } from './seasons/spring';
import { summerBank } from './seasons/summer';
import { monthSeason, nextSeason } from './season';

const usage = (percent: number, tokens = percent * 2000) => ({
  startedAt: 0,
  context: { window: 200000, tokens, percent },
  rateLimits: [] as never[],
});

const DEFAULT_BINDINGS = 'single=play,double=clear,right=season';

function artSource(site: Awaited<ReturnType<typeof mount>>): string {
  return String(find(site, { key: 'snowpack' })!.node.props.source);
}

test('draws nothing until the context has been measured', async () => {
  const site = await mount({ register, site: 'above-prompt' });
  expect(site.tree()).toEqual([]);
  expect(site.diagnostics).toEqual([]);
});

test('each season paints its own pile at the context percentage', async () => {
  const cases = [
    ['winter', 'snow-bank'],
    ['spring', 'spring-bank'],
    ['summer', 'summer-bank'],
    ['autumn', 'autumn-bank'],
  ] as const;
  for (const [season, marker] of cases) {
    const site = await mount({
      register,
      site: 'above-prompt',
      usage: usage(40),
      state: { season, bindings: DEFAULT_BINDINGS },
    });
    await site.advance(40);
    const source = artSource(site);
    expect(source).toContain(`data-season="${season}"`);
    expect(source).toContain('data-level="40"');
    expect(source).toContain(marker);
    expect(site.diagnostics).toEqual([]);
  }
});

test('single click cleans the pile, holds a beat, then lets it settle back with the winter entrance', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(64),
    state: { season: 'winter', bindings: DEFAULT_BINDINGS },
  });
  await site.advance(40);
  expect(artSource(site)).not.toContain('class="trip"');

  await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'left' });
  await site.advance(300);
  const running = artSource(site);
  expect(running).toContain('class="trip"');
  expect(running).toContain('wx-cleaner');
  expect(running).toContain('wx-wipe');
  expect(running).toContain('data-mode="clearing"');

  // Trip finished: the pile does not snap back; it waits out the hold and falls back in.
  await site.advance(3600);
  const regrowing = artSource(site);
  expect(regrowing).not.toContain('class="trip"');
  expect(regrowing).toContain('data-mode="regrowing"');
  expect(regrowing).toContain('wx-grow');
  expect(regrowing).toContain('wx-in-winter');
  expect(regrowing).toContain('animation-delay:calc(300ms + 1000ms * var(--in))');
  expect(regrowing).toContain('snow-bank');

  await site.advance(1500);
  const idle = artSource(site);
  expect(idle).not.toContain('class="trip"');
  expect(idle).not.toContain('wx-grow');
  expect(idle).not.toContain('wx-in-winter');
  expect(idle).toContain('data-mode="idle"');
  expect(idle).toContain('snow-bank');

  // A second click after the trip starts another one.
  await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'left' });
  await site.advance(300);
  expect(artSource(site)).toContain('class="trip"');
  expect(site.diagnostics).toEqual([]);
});

test('every season re-enters with its own motion after any clean trip, behind the hold beat', () => {
  const seasons = [
    ['spring', 'wx-in-spring'],
    ['summer', 'wx-in-summer'],
    ['autumn', 'wx-in-autumn'],
    ['winter', 'wx-in-winter'],
  ] as const;
  for (const [season, anim] of seasons) {
    const hold = 'animation-delay:calc(300ms + 1000ms * var(--in))';
    const engine = new SeasonEngine();
    engine.setSeason(season);
    engine.setLevel(70);
    const before = engine.image(0, 900);
    expect(before).toContain(anim);
    expect(before).not.toContain(hold);

    engine.begin('play');
    expect(engine.endClear()).toBe('regrowing');
    const reentering = engine.image(0, 900);
    expect(reentering).toContain('data-mode="regrowing"');
    expect(reentering).toContain('wx-grow');
    expect(reentering).toContain(anim);
    expect(reentering).toContain(hold);
    if (season !== 'winter') {
      expect(reentering).toContain('wx-new');
      expect(reentering).toContain('--in:');
    }
    expect(engine.image(0, 900)).toBe(reentering);

    expect(engine.endRegrow()).toBe(true);
    const settled = engine.image(0, 900);
    expect(settled).toContain('data-mode="idle"');
    expect(settled).not.toContain('wx-grow');
    expect(settled).not.toContain(anim);
  }
});

test('double click clears the pile to nothing, then regrows it and stops at the real level', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(64),
    state: { season: 'spring', bindings: DEFAULT_BINDINGS },
  });
  await site.advance(40);
  await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'left' });
  await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'left' });
  await site.advance(40);
  const clearing = artSource(site);
  expect(clearing).toContain('class="trip"');
  expect(clearing).toContain('data-mode="clearing"');
  expect(clearing).toContain('spring-bank');

  await site.advance(2900);
  await site.advance(80);
  const regrowing = artSource(site);
  expect(regrowing).toContain('wx-grow');
  expect(regrowing).toContain('wx-in-spring');
  expect(regrowing).toContain('wx-new');
  expect(regrowing).not.toContain('wx-regrow');
  expect(regrowing).toContain('data-mode="regrowing"');
  expect(regrowing).not.toContain('class="trip"');
  expect(regrowing).toContain('data-level="64"');

  await site.advance(2300);
  const idle = artSource(site);
  expect(idle).toContain('data-mode="idle"');
  expect(idle).not.toContain('wx-grow');
  expect(idle).not.toContain('wx-new');
  expect(idle).not.toContain('wx-in-spring');
  expect(idle).toContain('spring-bank');
  expect(idle).toContain('data-level="64"');
  expect(site.diagnostics).toEqual([]);
});

test('right click cycles seasons, toasts the new one and redraws its pile', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(50),
    state: { season: 'winter', bindings: DEFAULT_BINDINGS },
  });
  await site.advance(40);
  expect(artSource(site)).toContain('data-season="winter"');

  await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'right' });
  await site.advance(40);
  expect(site.state().season).toBe('spring');
  expect(site.effects.some((effect) => effect.type === 'ui.toast' && effect.text.includes('春天'))).toBe(true);
  const spring = artSource(site);
  expect(spring).toContain('data-season="spring"');
  expect(spring).toContain('spring-bank');

  await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'right' });
  await site.advance(40);
  expect(site.state().season).toBe('summer');
  expect(artSource(site)).toContain('summer-bank');
  expect(site.diagnostics).toEqual([]);
});

test('/season switches seasons and edits gesture bindings', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(50),
    state: { season: 'winter', bindings: DEFAULT_BINDINGS },
  });
  await site.advance(40);
  const commands = await listCommands(site);
  expect(commands.some((command) => command.name === 'season')).toBe(true);

  const switched = await runCommand(site, 'season', 'summer');
  expect(String(switched.text)).toContain('夏天');
  expect(site.state().season).toBe('summer');
  await site.advance(40);
  expect(artSource(site)).toContain('data-season="summer"');
  expect(artSource(site)).toContain('summer-bank');

  const bound = await runCommand(site, 'season', 'bind double=play single=clear right=none');
  expect(String(bound.text)).toContain('双击=清理演示');
  expect(String(bound.text)).toContain('单击=清除回填');
  expect(site.state().bindings).toBe('single=clear,double=play,right=none');

  const status = await runCommand(site, 'season', '');
  expect(String(status.text)).toContain('当前：夏天');
  expect(String(status.text)).toContain('单击=清除回填');

  const reset = await runCommand(site, 'season', 'reset');
  expect(String(reset.text)).toContain('恢复默认');
  expect(site.state().bindings).toBe(DEFAULT_BINDINGS);
  expect(site.diagnostics).toEqual([]);
});

test('a token drop seen by the session poll starts the clear trip without a new message', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(20),
    state: { season: 'winter', bindings: DEFAULT_BINDINGS, lastTokens: 160000 },
  });
  await site.advance(40);
  expect(artSource(site)).not.toContain('class="trip"');

  await site.advance(3000);
  await site.advance(80);
  const running = artSource(site);
  expect(running).toContain('class="trip"');
  expect(running).toContain('data-mode="clearing"');
  expect(site.state().lastTokens).toBe(40000);
  expect(Number(site.state().request) > 0).toBe(true);
  expect(site.diagnostics).toEqual([]);
});

test('a fresh dispatch request launches the clear trip on mount', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(80),
    state: { request: 0, season: 'winter', bindings: DEFAULT_BINDINGS },
  });
  await site.advance(40);
  expect(artSource(site)).toContain('class="trip"');
});

test('a stale dispatch request is not replayed when the band mounts', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(80),
    state: { request: 1, season: 'winter', bindings: DEFAULT_BINDINGS },
  });
  await site.advance(40);
  expect(artSource(site)).not.toContain('class="trip"');
  expect(site.diagnostics).toEqual([]);
});

test('default season follows the calendar month and cycles spring -> summer -> autumn -> winter', () => {
  expect(monthSeason(new Date(2026, 3, 1).getTime())).toBe('spring');
  expect(monthSeason(new Date(2026, 6, 1).getTime())).toBe('summer');
  expect(monthSeason(new Date(2026, 9, 1).getTime())).toBe('autumn');
  expect(monthSeason(new Date(2026, 11, 25).getTime())).toBe('winter');
  expect(nextSeason('winter')).toBe('spring');
  expect(nextSeason('spring')).toBe('summer');
});

test('spring, summer and autumn clear piece by piece: no mask, no clipping, distinct per-item timing', async () => {
  for (const season of ['spring', 'summer', 'autumn']) {
    const site = await mount({
      register,
      site: 'above-prompt',
      usage: usage(70),
      state: { season, bindings: DEFAULT_BINDINGS },
    });
    await site.advance(40);
    await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'left' });
    await site.advance(340);
    const trip = artSource(site);
    expect(trip).toContain('class="trip"');
    expect(trip).toContain('data-mode="clearing"');
    expect(trip).toContain('class="wx-item"');
    // Components leave on their own animation; nothing wipes or clips the pile as an image.
    expect(trip).not.toContain('wx-wipe');
    expect(trip).not.toContain('mask=');
    expect(trip).not.toContain('clip-path');
    expect(trip).not.toContain('clipPath');
    expect(trip).toContain('.trip .wx-item{transform-origin:0 0;animation:');
    const ats = new Set((trip.match(/--at:[0-9.]+/g) ?? []).map(String));
    expect(ats.size > 3).toBe(true);
    expect(site.diagnostics).toEqual([]);
  }
});

test('each season grows with its own accumulation motion and components keep transforms off .wx-item', () => {
  const seasons = [
    ['spring', 'wx-in-spring'],
    ['summer', 'wx-in-summer'],
    ['autumn', 'wx-in-autumn'],
    ['winter', 'wx-in-winter'],
  ] as const;
  for (const [season, anim] of seasons) {
    const engine = new SeasonEngine();
    engine.setSeason(season);
    engine.setLevel(60);
    const entering = engine.image(0, 900);
    expect(entering).toContain('wx-grow');
    expect(entering).toContain(anim);
    if (season !== 'winter') {
      expect(entering).toContain('wx-new');
      expect(entering).toContain('--in:');
    }
    // Repeated renders of the same state must produce the same source, otherwise the host
    // would reload the Svg and cut the running animation.
    expect(engine.image(0, 900)).toBe(entering);
  }

  const banks = [
    ['spring', springBank],
    ['summer', summerBank],
    ['autumn', autumnBank],
  ] as const;
  for (const [, bank] of banks) {
    const build = bank as (p: number, w: number, now: number, from: number | null) => string;
    const all = build(80, 900, 0, 0);
    const total = (all.match(/class="wx-item wx-new"/g) ?? []).length;
    expect(total > 5).toBe(true);
    // The animated group carries no transform attribute; rotation/scale live in an inner group.
    expect(/<g class="wx-item[^"]*"[^>]*transform=/.test(all)).toBe(false);
    const ins = (all.match(/--in:[0-9.]+/g) ?? []).map((v) => Number(v.slice(5)));
    expect(ins.length).toBe(total);
    expect(ins.every((v) => v >= 0 && v <= 1)).toBe(true);

    // Growing from an earlier level only animates the new band; the old pile stays static.
    const grown = build(80, 900, 0, 60);
    const fresh = (grown.match(/class="wx-item wx-new"/g) ?? []).length;
    const items = (grown.match(/class="wx-item(?: wx-new)?"/g) ?? []).length;
    expect(items).toBe(total);
    expect(fresh > 0).toBe(true);
    expect(fresh < items).toBe(true);

    const still = build(80, 900, 0, null);
    expect(still).not.toContain('wx-new');
    expect(still).not.toContain('--in:');
  }
});

test('winter builds layered snowdrifts from random curves and keeps its plow mask for the wipe', async () => {
  const site = await mount({
    register,
    site: 'above-prompt',
    usage: usage(70),
    state: { season: 'winter', bindings: DEFAULT_BINDINGS },
  });
  await site.advance(40);
  const initial = artSource(site);
  expect(initial).toContain('wx-in-winter');
  expect(initial).toContain('class="snow-bank"');
  const curves = [...initial.matchAll(/<path id="wx-snow-l\d+" d="([^"]+)"/g)].map((m) => m[1]);
  expect(curves.length).toBe(5);
  expect(new Set(curves).size).toBe(5);
  expect(curves.every((d) => d.includes('C'))).toBe(true);
  expect((initial.match(/class="snow-layer wx-new"/g) ?? []).length).toBe(5);
  const ins = (initial.match(/--in:[0-9.]+/g) ?? []).map((v) => Number(v.slice(5)));
  expect(ins.length).toBe(5);
  expect(ins.every((v) => v >= 0 && v <= 1)).toBe(true);
  expect(new Set(ins).size > 3).toBe(true);

  await pointer(site, 'drift', { type: 'up', x: 20, y: 0, button: 'left' });
  await site.advance(340);
  const trip = artSource(site);
  expect(trip).toContain('wx-wipe');
  expect(trip).toContain('mask="url(#wx-wipe)"');
  expect(site.diagnostics).toEqual([]);
});
