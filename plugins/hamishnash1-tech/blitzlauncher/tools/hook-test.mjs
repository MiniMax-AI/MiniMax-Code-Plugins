#!/usr/bin/env node
// SessionStart hook test.
//
// Runs hooks/session-start.mjs the way the Desktop runtime does - one JSON
// object on stdin - and checks what comes back.
//
// Run it: node tools/hook-test.mjs [path/to/package]

import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));

// The hook lives at hooks/session-start.mjs in the MiniMax package and at
// io.minimax.mcode/hooks/scripts/session-start.mjs in the portable twin.
const HOOK_CANDIDATES = [
  path.join(packageRoot, 'hooks', 'session-start.mjs'),
  path.join(packageRoot, 'io.minimax.mcode', 'hooks', 'scripts', 'session-start.mjs'),
];
let hookPath = null;
for (const candidate of HOOK_CANDIDATES) {
  try { await access(candidate); hookPath = candidate; break; } catch { /* try the next one */ }
}
if (!hookPath) {
  // The Marketplace package ships without a SessionStart hook - the intake
  // does not accept one. That is not a failure.
  console.log('skipped: this package has no SessionStart hook');
  process.exit(0);
}

const failures = [];
const check = (label, condition, detail = '') => {
  if (condition) console.log(`  ok    ${label}`);
  else { console.log(`  FAIL  ${label} ${detail}`); failures.push(label); }
};

function runHook(input) {
  return new Promise((resolve) => {
    const child = spawn('node', [hookPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (c) => { out += c.toString(); });
    child.stderr.on('data', (c) => { err += c.toString(); });
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

const root = await mkdtemp(path.join(tmpdir(), 'blitzlauncher-hook-'));

// 1. A project with no state at all: the hook must say nothing and exit 0.
const bare = path.join(root, 'bare');
await mkdir(bare, { recursive: true });
const bareRun = await runHook({ cwd: bare, source: 'startup' });
check('no state: exit 0', bareRun.code === 0, `code ${bareRun.code}`);
check('no state: silent', bareRun.out.trim() === '', JSON.stringify(bareRun.out.slice(0, 120)));

// 2. A project with state: the hook must inject the summary.
const withState = path.join(root, 'with-state');
await mkdir(path.join(withState, '.blitzlauncher'), { recursive: true });
await writeFile(path.join(withState, '.blitzlauncher', 'state.json'), JSON.stringify({
  project: { name: 'sampleapp' },
  surfaces: [{ id: 'ios', label: 'iOS app' }, { id: 'android', label: 'Android app' }],
  checks: { 'builds.ci': { status: 'done' }, 'payments.stripe': { status: 'manual' } },
  deployments: [{ url: 'https://sampleapp.example', target: 'production' }],
}), 'utf8');
const stateRun = await runHook({ cwd: withState, source: 'startup' });
check('with state: exit 0', stateRun.code === 0, `code ${stateRun.code}`);
let payload = null;
try { payload = JSON.parse(stateRun.out.trim()); } catch { /* handled below */ }
check('with state: emits JSON', payload !== null, stateRun.out.slice(0, 160));
check('with state: hookEventName is SessionStart', payload?.hookSpecificOutput?.hookEventName === 'SessionStart');
const context = payload?.hookSpecificOutput?.additionalContext ?? '';
check('with state: names the project', context.includes('sampleapp'), context.slice(0, 160));
check('with state: lists the surfaces', context.includes('iOS app') && context.includes('Android app'));
check('with state: lists what is live', context.includes('https://sampleapp.example'));
check('with state: does not leak a secret value', !/sk_live_|AKIA[0-9A-Z]{16}/.test(context));

// 3. Malformed input must fail open.
const brokenRun = await runHook('{ not json');
check('malformed input: exit 0', brokenRun.code === 0, `code ${brokenRun.code}`);
check('malformed input: silent', brokenRun.out.trim() === '', JSON.stringify(brokenRun.out.slice(0, 120)));

// 4. Unreadable state must not emit nonsense.
const badState = path.join(root, 'bad-state');
await mkdir(path.join(badState, '.blitzlauncher'), { recursive: true });
await writeFile(path.join(badState, '.blitzlauncher', 'state.json'), '{ broken', 'utf8');
const badRun = await runHook({ cwd: badState, source: 'startup' });
check('broken state: exit 0', badRun.code === 0, `code ${badRun.code}`);
check('broken state: silent', badRun.out.trim() === '', JSON.stringify(badRun.out.slice(0, 120)));

await rm(root, { recursive: true, force: true });

if (failures.length) {
  console.log(`\n${failures.length} hook check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nAll SessionStart hook checks passed.');
