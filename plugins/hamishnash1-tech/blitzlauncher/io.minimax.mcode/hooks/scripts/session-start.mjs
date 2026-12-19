#!/usr/bin/env node
// SessionStart hook.
//
// If the project already has Blitzlauncher state, tell the agent where it stands
// before the first prompt is even processed. If it does not, say nothing.
//
// Emits the MiniMax SessionStart shape:
//   { "hookSpecificOutput": { "hookEventName": "SessionStart", "additionalContext": "..." } }
// Exit 0 on every path. A hook must never break the session.

import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const MAX_CONTEXT = 4000;

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { if (data.length < 1024 * 1024) data += d; });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', () => resolve(''));
    setTimeout(() => resolve(data), 3000).unref?.();
  });
}

async function main() {
  const raw = await readStdin();
  let input = {};
  try { input = JSON.parse(raw || '{}'); } catch { input = {}; }

  const cwd = input.cwd && typeof input.cwd === 'string' ? input.cwd : process.cwd();
  const stateFile = path.join(cwd, '.blitzlauncher', 'state.json');

  try {
    const info = await stat(stateFile);
    if (!info.isFile()) return;
  } catch {
    return; // no state for this project - stay silent
  }

  let state = null;
  try {
    state = JSON.parse(await readFile(stateFile, 'utf8'));
  } catch {
    return; // unreadable state - stay silent rather than emit nonsense
  }

  const checks = Object.values(state.checks ?? {});
  const done = checks.filter((c) => c.status === 'done').length;
  const manual = checks.filter((c) => c.status === 'manual').length;
  const surfaces = (state.surfaces ?? []).map((s) => s.label).join(', ');
  const live = (state.deployments ?? []).filter((d) => d.url).slice(0, 5);

  const lines = [];
  lines.push(`Blitzlauncher has state for this project (${state.project?.name ?? 'unknown'}).`);
  if (surfaces) lines.push(`Surfaces: ${surfaces}.`);
  if (checks.length) {
    lines.push(`Checks run so far: ${done} done, ${manual} waiting on a human.`);
    lines.push('This counts only the steps that have been run - call blitzlauncher_plan for the full checklist.');
  }
  for (const d of live) lines.push(`Live: ${d.url}${d.target ? ` (${d.target})` : ''}`);
  lines.push('Call blitzlauncher_status or blitzlauncher_plan before promising anything about shipping it.');

  const context = lines.join('\n').slice(0, MAX_CONTEXT);
  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: context,
    },
  })}\n`);
}

main().catch(() => {
  // A hook that fails must fail open and quietly.
  process.exit(0);
});
