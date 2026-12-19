// Mission Control.
//
// A single self-contained HTML file - no CDN, no build step, no network. It
// opens from disk, works offline, and is regenerated from state on every run.

import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const AREA_TITLES = {
  web: 'Live on the web',
  stores: 'App stores and downloads',
  security: 'Security and data',
  analytics: 'See how it is used',
  legal: 'Legal and trust',
  payments: 'Payments and costs',
  builds: 'Builds and releases',
  mission: 'Mission control and safety',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STATUS_META = {
  done: { label: 'Done', glyph: '✓' },
  missing: { label: 'Missing', glyph: '•' },
  manual: { label: 'Needs a human', glyph: '!' },
  blocked: { label: 'Blocked', glyph: '⊘' },
  unknown: { label: 'Unknown', glyph: '?' },
};

/**
 * @param {Array<object>} items
 * @returns {{score:number, done:number, total:number, byStatus:Record<string,number>}}
 */
export function scoreItems(items) {
  const byStatus = { done: 0, missing: 0, manual: 0, blocked: 0, unknown: 0 };
  for (const i of items) byStatus[i.status] = (byStatus[i.status] ?? 0) + 1;
  const total = items.length;
  const done = byStatus.done;
  return { score: total ? Math.round((done / total) * 100) : 0, done, total, byStatus };
}

function ring(score) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - score / 100);
  return `<svg class="ring" viewBox="0 0 128 128" role="img" aria-label="Readiness ${score} percent">
  <circle cx="64" cy="64" r="${r}" fill="none" stroke="var(--track)" stroke-width="10" />
  <circle cx="64" cy="64" r="${r}" fill="none" stroke="var(--accent)" stroke-width="10" stroke-linecap="round"
          stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 64 64)" />
  <text x="64" y="72" text-anchor="middle" class="ring-label">${score}%</text>
</svg>`;
}

/**
 * Render the dashboard HTML.
 * @param {object} state
 * @param {Array<object>} items
 * @returns {string}
 */
export function renderDashboardHtml(state, items) {
  const s = scoreItems(items);
  const surfaces = (state.surfaces ?? []).map((x) => x.label).join(', ') || 'none detected';
  const live = (state.deployments ?? []).filter((d) => d.url).slice(0, 8);

  // Human steps come from two places: the checklist items that are blocked on a
  // person, and the manual steps the owner has already been given. Merge them
  // so the panel never looks empty while the plan says otherwise.
  const manualFromPlan = items
    .filter((i) => i.status === 'manual')
    .map((i) => ({ id: i.id, title: i.title, why: i.detail, link: '', steps: i.how }));
  const manualRecorded = (state.manual ?? [])
    .filter((m) => !m.done && !manualFromPlan.some((p) => p.id === m.item))
    .map((m) => ({ id: m.id, title: m.title, why: m.why, link: m.link, steps: m.steps }));
  const manual = [...manualFromPlan, ...manualRecorded];

  const areas = new Map();
  for (const item of items) {
    if (!areas.has(item.area)) areas.set(item.area, []);
    areas.get(item.area).push(item);
  }

  const areaHtml = [...areas.entries()].map(([area, list]) => {
    const areaScore = scoreItems(list);
    const rows = list.map((item) => {
      const meta = STATUS_META[item.status] ?? STATUS_META.unknown;
      return `<li class="row s-${esc(item.status)}">
  <span class="glyph" title="${esc(meta.label)}">${esc(meta.glyph)}</span>
  <span class="title">${esc(item.title)}</span>
  <span class="detail">${esc(item.detail ?? '')}</span>
  <span class="pill">${esc(meta.label)}</span>
</li>`;
    }).join('\n');
    return `<section class="area" data-status="${esc(list.map((i) => i.status).join(','))}">
  <header><h2>${esc(AREA_TITLES[area] ?? area)}</h2><span class="pill">${areaScore.done}/${areaScore.total}</span></header>
  <ul>${rows}</ul>
</section>`;
  }).join('\n');

  const liveHtml = live.length
    ? `<ul class="live">${live.map((d) => `<li><a href="${esc(d.url)}">${esc(d.url)}</a><span class="pill">${esc(d.surface ?? '')} ${esc(d.target ?? '')}</span></li>`).join('')}</ul>`
    : '<p class="muted">Nothing is deployed yet.</p>';

  const manualHtml = manual.length
    ? `<ul class="manual">${manual.map((m) => `<li><strong>${esc(m.title)}</strong>${m.why ? `<br><span class="muted">${esc(m.why)}</span>` : ''}${m.steps ? `<br><span class="muted">${esc(m.steps)}</span>` : ''}${m.link ? `<br><a href="${esc(m.link)}">${esc(m.link)}</a>` : ''}</li>`).join('')}</ul>`
    : '<p class="muted">Nothing is waiting on a human.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Mission Control - ${esc(state.project?.name ?? 'app')}</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f6f7f9; --panel: #ffffff; --fg: #10131a; --muted: #5b6472;
    --line: #e3e6ec; --accent: #3b6ef5; --track: #e8ebf1;
    --done: #16a34a; --missing: #d97706; --manual: #7c3aed; --blocked: #94a3b8; --unknown: #64748b;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#0d1017; --panel:#151a23; --fg:#eef1f6; --muted:#98a2b3; --line:#232a35;
            --accent:#7aa2ff; --track:#232a35; --done:#4ade80; --missing:#fbbf24; --manual:#c4b5fd; --blocked:#64748b; --unknown:#94a3b8; }
  }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg);
         font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
  header.top { display:flex; gap:24px; align-items:center; padding:28px 32px; border-bottom:1px solid var(--line); background:var(--panel); }
  header.top h1 { margin:0 0 4px; font-size:22px; letter-spacing:-0.01em; }
  header.top .sub { color:var(--muted); font-size:14px; }
  .ring { width:104px; height:104px; flex:none; }
  .ring-label { fill:var(--fg); font:600 26px -apple-system,system-ui,sans-serif; }
  .counts { display:flex; gap:8px; flex-wrap:wrap; margin-left:auto; }
  .pill { display:inline-block; padding:2px 9px; border-radius:999px; border:1px solid var(--line);
          font-size:12px; color:var(--muted); white-space:nowrap; }
  main { padding:24px 32px 64px; max-width:1180px; margin:0 auto; }
  h2 { font-size:15px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); margin:0; }
  .cols { display:grid; grid-template-columns:repeat(auto-fit,minmax(340px,1fr)); gap:18px; }
  section.area { background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:16px 18px; }
  section.area header { display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; }
  ul { list-style:none; margin:0; padding:0; }
  li.row { display:grid; grid-template-columns:22px 1fr auto; gap:4px 10px; align-items:baseline;
           padding:8px 0; border-top:1px solid var(--line); }
  li.row:first-child { border-top:0; }
  li.row .glyph { font-weight:700; }
  li.row .detail { grid-column:2 / -1; color:var(--muted); font-size:13px; }
  li.row .pill { grid-row:1; grid-column:3; }
  .s-done .glyph { color:var(--done); } .s-missing .glyph { color:var(--missing); }
  .s-manual .glyph { color:var(--manual); } .s-blocked .glyph { color:var(--blocked); }
  .s-unknown .glyph { color:var(--unknown); }
  .panel { background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:16px 18px; margin-bottom:18px; }
  .panel h2 { margin-bottom:10px; }
  li.live, li.manual { padding:9px 0; border-top:1px solid var(--line); }
  li.live:first-child, li.manual:first-child { border-top:0; }
  a { color:var(--accent); }
  .muted { color:var(--muted); }
  .bar { display:flex; gap:8px; margin-bottom:16px; }
  .bar button { font:inherit; font-size:13px; padding:5px 12px; border-radius:999px; border:1px solid var(--line);
                background:var(--panel); color:var(--muted); cursor:pointer; }
  .bar button.on { background:var(--accent); border-color:var(--accent); color:#fff; }
</style>
</head>
<body>
<header class="top">
  ${ring(s.score)}
  <div>
    <h1>${esc(state.project?.name ?? 'app')}</h1>
    <div class="sub">${esc(surfaces)} &middot; ${s.total ? `${s.done} of ${s.total} checks done` : 'no shippable surface detected'} &middot; updated ${esc((state.updatedAt ?? '').slice(0, 19).replace('T', ' '))}</div>
  </div>
  <div class="counts">
    ${Object.entries(s.byStatus).map(([k, v]) => `<span class="pill">${esc(STATUS_META[k]?.label ?? k)} ${v}</span>`).join('')}
  </div>
</header>
<main>
  <div class="panel">
    <h2>Live</h2>
    ${liveHtml}
  </div>
  <div class="panel">
    <h2>Waiting on a human</h2>
    ${manualHtml}
  </div>
  <div class="bar">
    <button class="on" data-filter="all">All</button>
    <button data-filter="missing">Missing</button>
    <button data-filter="manual">Needs a human</button>
    <button data-filter="blocked">Blocked</button>
  </div>
  <div class="cols">
${areaHtml}
  </div>
</main>
<script>
  const buttons = [...document.querySelectorAll('.bar button')];
  buttons.forEach((b) => b.addEventListener('click', () => {
    buttons.forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    const f = b.dataset.filter;
    document.querySelectorAll('section.area').forEach((sec) => {
      const statuses = sec.dataset.status.split(',');
      sec.style.display = (f === 'all' || statuses.includes(f)) ? '' : 'none';
    });
  }));
</script>
</body>
</html>
`;
}

/**
 * Write the dashboard to .blitzlauncher/dashboard.html.
 * @param {string} projectDir
 * @param {object} state
 * @param {Array<object>} items
 * @returns {Promise<string>} the file path
 */
export async function renderDashboard(projectDir, state, items) {
  const dir = path.join(projectDir, '.blitzlauncher');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'dashboard.html');
  await writeFile(file, renderDashboardHtml(state, items), 'utf8');
  return file;
}
