// The engine.
//
// One API, used by both the MCP server and the CLI. Everything the plugin can
// do goes through here, so the two surfaces can never disagree.

import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { detect } from './detect.mjs';
import { applicableChecks, CHECKS } from './checklist.mjs';
import { RUNNERS } from './steps.mjs';
import { loadState, saveState, setCheck, addManual, markManualDone, recordDeployment, writeStatus } from './state.mjs';
import { run, hasBin } from './exec.mjs';
import { probeAuth } from './toolauth.mjs';
import { scoreItems } from './dashboard.mjs';

const TOOL_NAMES = ['vercel', 'wrangler', 'fastlane', 'xcodebuild', 'stripe', 'firebase', 'netlify', 'gh', 'supabase'];

async function readPackage(projectDir) {
  try {
    return JSON.parse(await readFile(path.join(projectDir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Build the shared context for one operation.
 * @param {string} projectDir
 */
export async function makeContext(projectDir) {
  const dir = path.resolve(projectDir || process.cwd());
  const d = await detect(dir);
  const state = await loadState(dir);

  const tools = {};
  for (const name of TOOL_NAMES) {
    tools[name] = { installed: await hasBin(name) };
  }

  let depsCache = null;
  const deps = async () => {
    if (!depsCache) {
      const pkg = await readPackage(dir);
      depsCache = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
    }
    return depsCache;
  };

  const ctx = { projectDir: dir, d, state, tools, deps, plan: [] };
  return ctx;
}

const PROBE_TIMEOUT_MS = 15000;

function withTimeout(promise, ms, label) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ status: 'unknown', detail: `${label} timed out after ${ms}ms` }), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); resolve({ status: 'unknown', detail: `probe failed: ${e?.message ?? String(e)}` }); });
  });
}

/**
 * Run every applicable probe and return the checklist with statuses.
 * @param {object} ctx
 */
export async function buildPlan(ctx) {
  const checks = applicableChecks(ctx.d);
  const items = [];
  for (const check of checks) {
    const result = await withTimeout(
      Promise.resolve().then(() => check.probe(ctx)),
      PROBE_TIMEOUT_MS,
      check.id,
    );

    const recorded = ctx.state.checks?.[check.id];
    let status = result.status ?? 'unknown';
    let detail = result.detail ?? '';

    if (check.probeIsAuthoritative === false) {
      // Only an actual run can answer this one, so the recorded result wins.
      if (recorded?.status) {
        status = recorded.status;
        detail = recorded.detail || detail;
      } else {
        status = 'unknown';
      }
    } else if (status === 'manual' && recorded?.status === 'done') {
      // A human completed it; nothing else overrides that.
      status = 'done';
    }

    items.push({
      id: check.id,
      area: check.area,
      title: check.title,
      surfaces: check.surfaces,
      status,
      detail,
      how: result.how ?? '',
      canRun: Boolean(RUNNERS[check.id]),
    });
  }
  ctx.plan = items;
  return items;
}

/**
 * Full status of the project.
 * @param {string} projectDir
 */
export async function status(projectDir) {
  const ctx = await makeContext(projectDir);
  const items = await buildPlan(ctx);
  const s = scoreItems(items);
  const live = ctx.state.deployments.filter((d) => d.url);
  return {
    project: ctx.d.name,
    directory: ctx.projectDir,
    surfaces: ctx.d.surfaces.map((x) => ({ id: x.id, label: x.label, framework: x.framework })),
    score: s.score,
    done: s.done,
    total: s.total,
    byStatus: s.byStatus,
    live: live.slice(0, 10),
    waitingOnHuman: ctx.state.manual.filter((m) => !m.done).length,
    statePath: path.join(ctx.projectDir, '.blitzlauncher/state.json'),
    hasState: Object.keys(ctx.state.checks ?? {}).length > 0,
  };
}

/**
 * The outstanding work: everything not done, plus what needs a human.
 * @param {string} projectDir
 */
export async function needs(projectDir) {
  const ctx = await makeContext(projectDir);
  const items = await buildPlan(ctx);
  const outstanding = items.filter((i) => i.status !== 'done');
  return {
    project: ctx.d.name,
    outstanding: outstanding.map((i) => ({ id: i.id, area: i.area, title: i.title, status: i.status, detail: i.detail, how: i.how, canRun: i.canRun })),
    humanSteps: ctx.state.manual.filter((m) => !m.done),
  };
}

/**
 * Execute one checklist step.
 * @param {string} projectDir
 * @param {string} checkId
 * @param {{dryRun?:boolean}} [opts]
 */
export async function runStep(projectDir, checkId, opts = {}) {
  const ctx = await makeContext(projectDir);
  const check = CHECKS.find((c) => c.id === checkId);
  if (!check) {
    const known = CHECKS.map((c) => c.id);
    return { ok: false, error: `unknown step "${checkId}"`, knownSteps: known };
  }
  const runner = RUNNERS[checkId];
  if (!runner) {
    const probe = await check.probe(ctx);
    return { ok: false, error: `no automated runner for "${checkId}"`, status: probe.status, detail: probe.detail, how: probe.how };
  }
  if (opts.dryRun) {
    return { ok: true, dryRun: true, step: checkId, title: check.title, detail: 'dry run - nothing was changed' };
  }

  // Build the plan first so a runner that renders the whole checklist
  // (the dashboard) has something to render.
  await buildPlan(ctx);

  let result;
  try {
    result = await runner(ctx);
  } catch (err) {
    result = { status: 'missing', detail: `step failed: ${err?.message ?? String(err)}` };
  }

  const status = result.status ?? 'missing';
  setCheck(ctx.state, checkId, status, result.detail ?? '');

  // The state file always reflects the current shape of the project.
  ctx.state.surfaces = ctx.d.surfaces;
  ctx.state.project = { name: ctx.d.name, dir: ctx.projectDir };

  if (status === 'manual') {
    const already = ctx.state.manual.find((m) => m.item === checkId && !m.done);
    if (!already) {
      addManual(ctx.state, {
        title: check.title,
        why: result.detail ?? 'needs a human',
        steps: result.steps ?? '',
        link: result.link ?? '',
        item: checkId,
      });
    }
  }

  if (result.url) {
    recordDeployment(ctx.state, {
      surface: result.surface ?? 'web',
      url: result.url,
      target: result.target ?? 'production',
      detail: result.detail ?? '',
    });
  }

  await saveState(ctx.projectDir, ctx.state);
  const items = await buildPlan(ctx);
  await writeStatus(ctx.projectDir, ctx.state, items);

  return {
    ok: status !== 'missing',
    step: checkId,
    title: check.title,
    status,
    detail: result.detail ?? '',
    steps: result.steps ?? '',
    link: result.link ?? '',
    file: result.file ?? null,
    url: result.url ?? null,
    statePath: path.join(ctx.projectDir, '.blitzlauncher/state.json'),
  };
}

/**
 * Redacted diagnostics. Safe to paste into a chat or a bug report.
 * @param {string} projectDir
 */
export async function report(projectDir) {
  const ctx = await makeContext(projectDir);
  const items = await buildPlan(ctx);
  const s = scoreItems(items);

  const git = await run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ctx.projectDir, timeoutMs: 10000 });
  const gitRemote = await run(['git', 'remote', 'get-url', 'origin'], { cwd: ctx.projectDir, timeoutMs: 10000 });

  const toolRows = [];
  for (const name of Object.keys(ctx.tools)) {
    const auth = await probeAuth(name);
    toolRows.push({ tool: name, installed: auth.installed, auth: auth.installed ? auth.state : 'not installed', detail: auth.detail });
  }

  const failures = items.filter((i) => i.status === 'missing' || i.status === 'manual').map((i) => ({ id: i.id, area: i.area, status: i.status, detail: i.detail }));

  return {
    project: ctx.d.name,
    directory: ctx.projectDir,
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    git: {
      repository: git.ok,
      branch: git.ok ? git.stdout.trim() : null,
      remote: gitRemote.ok ? gitRemote.stdout.trim() : null,
    },
    surfaces: ctx.d.surfaces,
    tools: toolRows,
    score: s.score,
    byStatus: s.byStatus,
    outstanding: failures,
    humanSteps: ctx.state.manual.filter((m) => !m.done),
    live: ctx.state.deployments.filter((d) => d.url).slice(0, 10),
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Generate the Mission Control dashboard.
 * @param {string} projectDir
 */
export async function dashboard(projectDir) {
  const ctx = await makeContext(projectDir);
  const items = await buildPlan(ctx);
  const { renderDashboard } = await import('./dashboard.mjs');
  const file = await renderDashboard(ctx.projectDir, ctx.state, items);
  await writeStatus(ctx.projectDir, ctx.state, items);
  const s = scoreItems(items);
  return { ok: true, file, score: s.score, done: s.done, total: s.total };
}

/**
 * Track a human-owned step.
 * @param {string} projectDir
 * @param {string} action add|done
 * @param {object} payload
 */
export async function manual(projectDir, action, payload = {}) {
  const ctx = await makeContext(projectDir);
  if (action === 'add') {
    const id = addManual(ctx.state, payload);
    await saveState(ctx.projectDir, ctx.state);
    return { ok: true, id };
  }
  if (action === 'done') {
    const found = markManualDone(ctx.state, payload.id);
    if (found && payload.item) setCheck(ctx.state, payload.item, 'done', 'completed by the owner');
    await saveState(ctx.projectDir, ctx.state);
    const items = await buildPlan(ctx);
    await writeStatus(ctx.projectDir, ctx.state, items);
    return { ok: found, id: payload.id };
  }
  return { ok: false, error: `unknown manual action "${action}"` };
}

/**
 * The full checklist, grouped, with statuses. Used by the skills.
 * @param {string} projectDir
 */
export async function plan(projectDir) {
  const ctx = await makeContext(projectDir);
  const items = await buildPlan(ctx);
  const s = scoreItems(items);
  return { project: ctx.d.name, score: s.score, byStatus: s.byStatus, items };
}
