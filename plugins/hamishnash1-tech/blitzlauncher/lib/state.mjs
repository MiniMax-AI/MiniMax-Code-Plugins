// Persistent project state.
//
// Lives in the USER'S project at .blitzlauncher/ - never inside the plugin package.
// state.json is machine-owned and only ever written by this module.
// STATUS.md is derived, human-readable, and regenerated on every write.

import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';

const DIR = '.blitzlauncher';
const STATE_FILE = 'state.json';
const STATUS_FILE = 'STATUS.md';

export function stateDir(projectDir) {
  return path.join(projectDir, DIR);
}

export function statePath(projectDir) {
  return path.join(projectDir, DIR, STATE_FILE);
}

export function statusPath(projectDir) {
  return path.join(projectDir, DIR, STATUS_FILE);
}

/**
 * @typedef {object} BlitzlauncherState
 * @property {number} version
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {object} project
 * @property {Array<object>} surfaces
 * @property {Record<string, object>} checks
 * @property {Array<object>} manual
 * @property {Array<object>} deployments
 * @property {object} settings
 */

/**
 * @param {string} projectDir
 * @returns {Promise<BlitzlauncherState>}
 */
export async function loadState(projectDir) {
  const empty = {
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    project: { name: path.basename(projectDir), dir: projectDir },
    surfaces: [],
    checks: {},
    manual: [],
    deployments: [],
    settings: {},
  };
  try {
    await access(statePath(projectDir));
  } catch {
    return empty;
  }
  try {
    const parsed = JSON.parse(await readFile(statePath(projectDir), 'utf8'));
    return { ...empty, ...parsed };
  } catch {
    return empty;
  }
}

/**
 * @param {string} projectDir
 * @param {BlitzlauncherState} state
 */
export async function saveState(projectDir, state) {
  await mkdir(stateDir(projectDir), { recursive: true });
  const next = { ...state, updatedAt: new Date().toISOString() };
  await writeFile(statePath(projectDir), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

/**
 * Record the outcome of a check.
 * @param {BlitzlauncherState} state
 * @param {string} checkId
 * @param {'done'|'missing'|'manual'|'blocked'|'unknown'} status
 * @param {string} detail
 */
export function setCheck(state, checkId, status, detail = '') {
  state.checks[checkId] = { status, detail, at: new Date().toISOString() };
  return state;
}

/**
 * Add a human-owned step that the plugin cannot complete itself.
 * @param {BlitzlauncherState} state
 * @param {{title:string, why?:string, steps?:string, link?:string, item?:string}} item
 */
export function addManual(state, item) {
  const id = `manual-${state.manual.length + 1}`;
  state.manual.push({ id, done: false, title: item.title, why: item.why ?? '', steps: item.steps ?? '', link: item.link ?? '', item: item.item ?? null });
  return id;
}

/**
 * @param {BlitzlauncherState} state
 * @param {string} id
 */
export function markManualDone(state, id) {
  const found = state.manual.find((m) => m.id === id);
  if (found) {
    found.done = true;
    found.doneAt = new Date().toISOString();
  }
  return !!found;
}

/**
 * @param {BlitzlauncherState} state
 * @param {{surface:string, url?:string, target?:string, detail?:string}} deployment
 */
export function recordDeployment(state, deployment) {
  state.deployments.unshift({ at: new Date().toISOString(), ...deployment });
  state.deployments = state.deployments.slice(0, 50);
  return state;
}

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

const MARK = { done: '[x]', missing: '[ ]', manual: '[!]', blocked: '[x]', unknown: '[?]' };

/**
 * Regenerate STATUS.md from state + the current plan.
 * @param {string} projectDir
 * @param {BlitzlauncherState} state
 * @param {Array<object>} plan
 */
export async function writeStatus(projectDir, state, plan = []) {
  const lines = [];
  lines.push('# Blitzlauncher status');
  lines.push('');
  lines.push(`Project: **${state.project.name}**`);
  lines.push(`Updated: ${state.updatedAt}`);
  lines.push(`Surfaces: ${state.surfaces.length ? state.surfaces.map((s) => s.label).join(', ') : 'none detected'}`);
  lines.push('');

  const byArea = new Map();
  for (const item of plan) {
    if (!byArea.has(item.area)) byArea.set(item.area, []);
    byArea.get(item.area).push(item);
  }
  for (const [area, items] of byArea) {
    lines.push(`## ${AREA_TITLES[area] ?? area}`);
    lines.push('');
    for (const item of items) {
      const mark = MARK[item.status] ?? '[ ]';
      const detail = item.detail ? ` - ${item.detail}` : '';
      lines.push(`${mark} **${item.title}**${detail}`);
      if (item.how) lines.push(`      \`${item.how}\``);
    }
    lines.push('');
  }

  const open = state.manual.filter((m) => !m.done);
  if (open.length) {
    lines.push('## Needs a human');
    lines.push('');
    for (const m of open) {
      lines.push(`- **${m.title}**${m.why ? ` - ${m.why}` : ''}`);
      if (m.steps) lines.push(`  - Steps: ${m.steps}`);
      if (m.link) lines.push(`  - Where: ${m.link}`);
    }
    lines.push('');
  }

  const live = state.deployments.filter((d) => d.url);
  if (live.length) {
    lines.push('## Live');
    lines.push('');
    for (const d of live.slice(0, 10)) lines.push(`- ${d.surface}: ${d.url}${d.target ? ` (${d.target})` : ''}`);
    lines.push('');
  }

  await mkdir(stateDir(projectDir), { recursive: true });
  await writeFile(statusPath(projectDir), `${lines.join('\n')}\n`, 'utf8');
  return statusPath(projectDir);
}
