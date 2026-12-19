#!/usr/bin/env node
// MCP protocol smoke test for the Blitzlauncher server.
//
// Speaks the MCP stdio protocol to server.mjs the way the Desktop runtime
// does: newline-delimited JSON-RPC on stdin, responses on stdout.
//
// Run it: node tools/mcp-test.mjs [path/to/package]

import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const serverPath = path.join(packageRoot, 'server.mjs');

const child = spawn('node', [serverPath], { stdio: ['pipe', 'pipe', 'pipe'] });
let buffer = '';
const pending = new Map();

child.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  let index;
  while ((index = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    const message = JSON.parse(line);
    const resolver = pending.get(message.id);
    if (resolver) { pending.delete(message.id); resolver(message); }
  }
});
child.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));

let nextId = 1;
function send(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 20000);
    pending.set(id, (message) => { clearTimeout(timer); resolve(message); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
}

const failures = [];
const check = (label, condition, detail = '') => {
  if (condition) console.log(`  ok    ${label}`);
  else { console.log(`  FAIL  ${label} ${detail}`); failures.push(label); }
};

const init = await send('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'blitzlauncher-selftest', version: '1.0.0' },
});
check('initialize returns protocolVersion 2025-06-18', init.result?.protocolVersion === '2025-06-18', JSON.stringify(init.result?.protocolVersion));
check('initialize returns serverInfo', typeof init.result?.serverInfo?.name === 'string');

const tools = await send('tools/list', {});
const names = (tools.result?.tools ?? []).map((t) => t.name).sort();
const expected = ['blitzlauncher_dashboard', 'blitzlauncher_manual', 'blitzlauncher_needs', 'blitzlauncher_plan', 'blitzlauncher_report', 'blitzlauncher_run', 'blitzlauncher_status'];
check('tools/list returns the 7 tools', names.length === expected.length && expected.every((n) => names.includes(n)), names.join(', '));
check('every tool has a description', (tools.result?.tools ?? []).every((t) => typeof t.description === 'string' && t.description.length > 0));

// A fixture project, so the test never depends on the directory it runs in
// and never writes state into somebody's repository.
const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'blitzlauncher-mcp-'));
const fixture = path.join(fixtureRoot, 'sampleapp');
await mkdir(path.join(fixture, 'app'), { recursive: true });
await writeFile(path.join(fixture, 'package.json'), JSON.stringify({
  name: 'sampleapp',
  dependencies: { next: '15.0.0', react: '19.0.0' },
}), 'utf8');
await writeFile(path.join(fixture, 'app', 'page.tsx'), 'export default function Page() { return null }\n', 'utf8');
const call = async (name, args = {}) => {
  const response = await send('tools/call', { name, arguments: args });
  if (response.error) return { error: response.error };
  const text = (response.result?.content ?? []).map((c) => c.text ?? '').join('\n');
  try { return { json: JSON.parse(text), text }; } catch { return { text }; }
};

const status = await call('blitzlauncher_status', { projectDir: fixture });
check('status returns a score', typeof status.json?.score === 'number');
check('status returns surfaces', Array.isArray(status.json?.surfaces));

const plan = await call('blitzlauncher_plan', { projectDir: fixture });
check('plan returns items', Array.isArray(plan.json?.items) && plan.json.items.length > 0);

const needs = await call('blitzlauncher_needs', { projectDir: fixture });
check('needs returns outstanding items', Array.isArray(needs.json?.outstanding));
check('needs returns the human steps', Array.isArray(needs.json?.humanSteps));

const report = await call('blitzlauncher_report', { projectDir: fixture });
const reportText = JSON.stringify(report.json ?? report.text);
check('report is redacted', !/sk_live_|sk_test_|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(reportText));
check('report mentions no secret value', !/"(value|password|secret)"\s*:\s*"[^"]{8,}"/i.test(reportText));

child.stdin.end();
await new Promise((resolve) => child.on('close', resolve));
await rm(fixtureRoot, { recursive: true, force: true });

if (failures.length) {
  console.log(`\n${failures.length} MCP check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nAll MCP protocol checks passed.');
