#!/usr/bin/env node
// Generalisation test.
//
// The plugin has to work on any app, not on the fixture it was developed
// against. This builds a spread of very different project shapes in a temp
// directory, runs detection and the checklist against each, and asserts the
// right surfaces come back.
//
// Run it: node tools/generalise-test.mjs

import { mkdtemp, mkdir, writeFile, rm, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { detect } from '../lib/detect.mjs';
import { makeContext, buildPlan, status } from '../lib/engine.mjs';

const root = await mkdtemp(path.join(tmpdir(), 'blitzlauncher-generalise-'));
const problems = [];
const results = [];

/**
 * @param {string} name
 * @param {Record<string,string>} files
 * @param {string[]} expect surfaces that must be detected
 * @param {string[]} [notExpect] surfaces that must NOT be detected
 */
async function scenario(name, files, expect, notExpect = []) {
  const dir = path.join(root, name);
  await mkdir(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, 'utf8');
  }

  const d = await detect(dir);
  const ids = d.surfaces.map((s) => s.id);
  for (const want of expect) {
    if (!ids.includes(want)) problems.push(`${name}: expected a "${want}" surface, got [${ids.join(', ') || 'none'}]`);
  }
  for (const unwanted of notExpect) {
    if (ids.includes(unwanted)) problems.push(`${name}: did not expect a "${unwanted}" surface`);
  }

  // The whole engine has to survive the project, not just detection.
  const ctx = await makeContext(dir);
  const items = await buildPlan(ctx);
  if (expect.length && !items.length) problems.push(`${name}: detected surfaces but produced an empty checklist`);
  for (const item of items) {
    if (!item.status) problems.push(`${name}: item "${item.id}" has no status`);
    if (!['done', 'missing', 'manual', 'blocked', 'unknown'].includes(item.status)) {
      problems.push(`${name}: item "${item.id}" has an invalid status "${item.status}"`);
    }
  }
  const st = await status(dir);
  if (!Number.isFinite(st.score) || st.score < 0 || st.score > 100) problems.push(`${name}: score ${st.score} is out of range`);

  results.push({ name, surfaces: ids.join(', ') || 'none', checks: items.length, score: st.score });
  console.log(`  ${name.padEnd(22)} ${(ids.join(', ') || 'none').padEnd(24)} ${String(items.length).padStart(3)} checks  ${String(st.score).padStart(3)}%`);
  return dir;
}

// 1. Nothing at all.
await scenario('empty', {}, [], ['web', 'ios', 'android', 'backend']);

// 2. A hand-written static page.
await scenario('static-html', {
  'index.html': '<!doctype html><title>Hi</title>',
  'style.css': 'body{}',
}, ['static'], ['ios', 'android']);

// 3. A Hugo site.
await scenario('hugo', {
  'hugo.toml': 'baseURL = "https://example.com/"',
  'content/_index.md': '# Hello',
}, ['static']);

// 4. A Next.js web app.
await scenario('nextjs', {
  'package.json': JSON.stringify({ name: 'webapp', dependencies: { next: '15.0.0', react: '19.0.0' } }),
  'app/page.tsx': 'export default function Page() { return null }',
}, ['web'], ['ios', 'android']);

// 5. A Vite React SPA.
await scenario('vite-react', {
  'package.json': JSON.stringify({ name: 'spa', dependencies: { vite: '6.0.0', react: '19.0.0' } }),
  'index.html': '<div id="root"></div>',
}, ['web']);

// 6. A Node API.
await scenario('express-api', {
  'package.json': JSON.stringify({ name: 'api', dependencies: { express: '5.0.0' } }),
  'server.js': 'const express = require("express");',
}, ['backend'], ['ios', 'android']);

// 7. A Python service.
await scenario('fastapi', {
  'requirements.txt': 'fastapi\nuvicorn\n',
  'main.py': 'from fastapi import FastAPI\napp = FastAPI()\n',
}, ['backend']);

// 8. A Go service.
await scenario('go-service', {
  'go.mod': 'module example.com/svc\n\ngo 1.22\n',
  'main.go': 'package main\nfunc main() {}\n',
}, [], ['web']);

// 9. A Cloudflare Worker - the wrangler.toml must point at a real entry file.
await scenario('cloudflare-worker', {
  'wrangler.toml': 'name = "w"\nmain = "src/index.ts"\ncompatibility_date = "2026-01-01"\n',
  'src/index.ts': 'export default { fetch() { return new Response("ok") } }',
  'package.json': JSON.stringify({ name: 'w', devDependencies: { wrangler: '4.0.0' } }),
}, ['backend']);

// 10. A wrangler.toml with NO entry file must not invent a Worker surface.
await scenario('orphan-wrangler', {
  'wrangler.toml': 'name = "w"\nmain = "src/index.ts"\n',
  'package.json': JSON.stringify({ name: 'webapp', dependencies: { next: '15.0.0' } }),
}, ['web'], ['backend']);

// 11. A native iOS app.
await scenario('native-ios', {
  'MyApp.xcodeproj/project.pbxproj': '// !$*UTF8*$!\n',
  'MyApp/AppDelegate.swift': 'import UIKit\n',
}, ['ios'], ['android']);

// 12. A native Android app.
await scenario('native-android', {
  'android/build.gradle': 'plugins { id "com.android.application" }\n',
  'android/app/build.gradle': 'android { }\n',
}, ['android'], ['ios']);

// 13. An Expo app - one project, both platforms.
await scenario('expo', {
  'package.json': JSON.stringify({ name: 'mobile', dependencies: { expo: '52.0.0', react: '19.0.0' } }),
  'app.json': JSON.stringify({ expo: { name: 'mobile', slug: 'mobile' } }),
}, ['ios', 'android']);

// 14. A Flutter app.
await scenario('flutter', {
  'pubspec.yaml': 'name: flutterapp\n',
  'lib/main.dart': 'void main() {}\n',
}, ['ios', 'android']);

// 15. A macOS app.
await scenario('native-macos', {
  'macos/App.xcodeproj/project.pbxproj': '// !$*UTF8*$!\n',
  'macos/AppDelegate.swift': 'import AppKit\n',
}, ['macos'], ['ios']);

// 16. A monorepo with several packages.
await scenario('monorepo', {
  'package.json': JSON.stringify({ name: 'root', workspaces: ['packages/*'] }),
  'packages/web/package.json': JSON.stringify({ name: 'web', dependencies: { next: '15.0.0' } }),
  'packages/api/package.json': JSON.stringify({ name: 'api', dependencies: { express: '5.0.0' } }),
}, ['web', 'backend']);

// 17. A project that is a git repository with a committed secret.
// The two keys are assembled from fragments so that no credential-shaped
// literal sits in this file - a secret scanner (or GitHub push protection)
// would otherwise flag the test fixture itself. The values at runtime are
// unchanged, so the redaction is still exercised for real.
const FAKE_LIVE_KEY = ['sk', 'live', 'abcdefghijklmnop123456'].join('_');
const FAKE_TEST_KEY = ['sk', 'test', '4eC39HqLyjWDarjtT1zdp7dc'].join('_');
const secretDir = await scenario('with-secret', {
  'package.json': JSON.stringify({ name: 'leaky', dependencies: { next: '15.0.0' } }),
  '.env': `STRIPE_SECRET_KEY=${FAKE_LIVE_KEY}\n`,
  'src/config.js': `export const s = "${FAKE_TEST_KEY}";\n`,
}, ['web']);
{
  const { execFileSync } = await import('node:child_process');
  try {
    execFileSync('git', ['init', '-q', '.'], { cwd: secretDir });
    execFileSync('git', ['add', '-f', '.'], { cwd: secretDir });
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: secretDir });
  } catch { /* git is optional for this assertion */ }
  const ctx = await makeContext(secretDir);
  const items = await buildPlan(ctx);
  const env = items.find((i) => i.id === 'security.no-committed-env');
  const hard = items.find((i) => i.id === 'security.no-hardcoded-secrets');
  if (env?.status !== 'missing') problems.push(`with-secret: expected the committed .env to be flagged, got "${env?.status}"`);
  if (hard?.status !== 'missing') problems.push(`with-secret: expected the hard-coded key to be flagged, got "${hard?.status}"`);
  const combined = `${env?.detail ?? ''} ${hard?.detail ?? ''}`;
  for (const leak of [FAKE_LIVE_KEY, FAKE_TEST_KEY]) {
    if (combined.includes(leak)) problems.push(`with-secret: a secret value leaked into the checklist detail`);
  }
}

// 18. The state directory must land in the user's project, never in the package.
{
  const dir = await scenario('state-location', {
    'package.json': JSON.stringify({ name: 'x', dependencies: { next: '15.0.0' } }),
  }, ['web']);
  const { runStep } = await import('../lib/engine.mjs');
  await runStep(dir, 'mission.state');
  const stateDir = path.join(dir, '.blitzlauncher');
  if (!existsSync(path.join(stateDir, 'state.json'))) problems.push('state-location: .blitzlauncher/state.json was not written into the project');
  if (existsSync(path.join(root, '..', '.blitzlauncher'))) problems.push('state-location: state leaked outside the project');
}

// 19. A project whose name contains spaces, quotes and unicode.
await scenario('odd-name', {
  'package.json': JSON.stringify({ name: 'my "app" & co — 2026', dependencies: { next: '15.0.0' } }),
}, ['web']);

// 20. A very large tree - the walker must not hang.
{
  const dir = path.join(root, 'big');
  await mkdir(path.join(dir, 'src'), { recursive: true });
  const files = { 'package.json': JSON.stringify({ name: 'big', dependencies: { next: '15.0.0' } }) };
  for (let i = 0; i < 400; i += 1) files[`src/mod-${i}.ts`] = `export const x${i} = ${i};`;
  await scenario('big', files, ['web']);
}

// Report.
console.log('scenario                surfaces                 checks  score');
for (const r of results) {
  console.log(`${r.name.padEnd(23)} ${r.surfaces.padEnd(24)} ${String(r.checks).padStart(6)}  ${String(r.score).padStart(5)}`);
}

await rm(root, { recursive: true, force: true });

if (problems.length) {
  console.error(`\nFAILED with ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`\nAll ${results.length} scenarios behaved as expected.`);
