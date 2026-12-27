#!/usr/bin/env node
// Blitzlauncher CLI.
//
// The MCP server is the primary interface; this CLI is the fallback for
// environments where the MCP server is not loaded, and the one the SessionStart
// hook calls. Same engine, same results.

import path from 'node:path';
import { status, plan, needs, runStep, report, dashboard, manual } from '../lib/engine.mjs';
import { redact } from '../lib/redact.mjs';

const args = process.argv.slice(2);
const command = args[0] ?? 'status';
const asJson = args.includes('--json');
const dryRun = args.includes('--dry-run');
const wantsHelp = args.includes('--help') || args.includes('-h') || command === 'help';

const projectFlag = args.indexOf('--project');
const projectDir = path.resolve(
  projectFlag !== -1 && args[projectFlag + 1] ? args[projectFlag + 1] : process.cwd(),
);

const AREA_NAMES = {
  web: 'Live on the web',
  stores: 'App stores and downloads',
  security: 'Security and data',
  analytics: 'See how it is used',
  legal: 'Legal and trust',
  payments: 'Payments and costs',
  builds: 'Builds and releases',
  mission: 'Mission control and safety',
};

const GLYPH = { done: 'x', missing: '.', manual: '!', blocked: '-', unknown: '?' };

function out(text) {
  process.stdout.write(`${redact(text)}\n`);
}

async function main() {
  if (wantsHelp) {
    out(`blitzlauncher - take an app from "it runs on my machine" to shipped.

Usage:
  blitzlauncher detect                 list the shippable surfaces in this project
  blitzlauncher status                 readiness score and what is live
  blitzlauncher plan                   the full production checklist
  blitzlauncher needs                  only the outstanding work
  blitzlauncher run <step-id>          run one checklist step
  blitzlauncher report                 redacted diagnostics, safe to paste
  blitzlauncher dashboard              generate Mission Control
  blitzlauncher manual add|done ...    track a step only a human can do

Flags: --json, --dry-run, --help

Every command works on the current directory, or pass --project <dir>.
`);    return undefined;
  }

  switch (command) {
    case 'detect': {
      const { detect } = await import('../lib/detect.mjs');
      const d = await detect(projectDir);
      if (asJson) return out(JSON.stringify(d, null, 2));
      out(`Project: ${d.name}`);
      out(`Surfaces: ${d.surfaces.length ? d.surfaces.map((s) => `${s.label} (${s.framework})`).join(', ') : 'none detected'}`);
      for (const s of d.surfaces) out(`  - ${s.id}: ${s.framework} [${s.evidence.join(', ')}]`);
      return undefined;
    }

    case 'status': {
      const s = await status(projectDir);
      if (asJson) return out(JSON.stringify(s, null, 2));
      out(`${s.project} - ${s.score}% ready (${s.done}/${s.total} checks)`);
      out(`Surfaces: ${s.surfaces.map((x) => x.label).join(', ') || 'none detected'}`);
      if (!s.total) out('There is nothing to ship here yet - run `blitzlauncher detect` to see what was looked for.');
      for (const [k, v] of Object.entries(s.byStatus)) out(`  ${k}: ${v}`);
      if (s.live.length) for (const l of s.live) out(`Live: ${l.url}`);
      if (s.waitingOnHuman) out(`Waiting on a human: ${s.waitingOnHuman} step(s)`);
      return undefined;
    }

    case 'plan': {
      const p = await plan(projectDir);
      if (asJson) return out(JSON.stringify(p, null, 2));
      out(`${p.project} - ${p.score}% ready`);
      let area = null;
      for (const i of p.items) {
        if (i.area !== area) {
          area = i.area;
          out(`\n${AREA_NAMES[area] ?? area}`);
        }
        out(`  [${GLYPH[i.status] ?? '?'}] ${i.title}${i.detail ? ` - ${i.detail}` : ''}`);
        if (i.status !== 'done' && i.how) out(`        ${i.how}`);
      }
      return undefined;
    }

    case 'needs': {
      const n = await needs(projectDir);
      if (asJson) return out(JSON.stringify(n, null, 2));
      if (!n.outstanding.length) out('Nothing outstanding.');
      for (const i of n.outstanding) {
        out(`[${GLYPH[i.status] ?? '?'}] ${i.title} - ${i.detail}`);
        if (i.how) out(`      ${i.how}`);
      }
      if (n.humanSteps.length) {
        out('\nWaiting on a human:');
        for (const m of n.humanSteps) {
          out(`  ${m.id}: ${m.title}${m.why ? ` - ${m.why}` : ''}`);
          if (m.steps) out(`      ${m.steps}`);
          if (m.link) out(`      ${m.link}`);
        }
      }
      return undefined;
    }

    case 'run': {
      const step = args[1];
      if (!step) {
        out('Usage: blitzlauncher run <step-id> [--dry-run] [--json]');
        out('Run `blitzlauncher plan` to list the valid step ids.');
        process.exitCode = 1;
        return undefined;
      }
      const res = await runStep(projectDir, step, { dryRun });
      if (asJson) return out(JSON.stringify(res, null, 2));
      if (!res.ok) {
        out(`FAILED ${res.title ?? step}: ${res.detail ?? res.error}`);
        if (res.steps) out(`Next: ${res.steps}`);
        if (res.link) out(`Where: ${res.link}`);
        if (res.knownSteps) out(`Known steps: ${res.knownSteps.join(', ')}`);
        process.exitCode = 1;
        return undefined;
      }
      if (res.status === 'manual') {
        out(`NEEDS A HUMAN - ${res.title ?? step}: ${res.detail}`);
        if (res.steps) out(`Next: ${res.steps}`);
        if (res.link) out(`Where: ${res.link}`);
        return undefined;
      }
      if (res.status === 'blocked') {
        out(`BLOCKED ${res.title ?? step}: ${res.detail}`);
        return undefined;
      }
      out(`OK ${res.title ?? step}: ${res.detail}`);
      if (res.steps) out(`Next: ${res.steps}`);
      if (res.link) out(`Where: ${res.link}`);
      if (res.file) out(`Wrote: ${res.file}`);
      if (res.url) out(`Live: ${res.url}`);
      return undefined;
    }

    case 'report': {
      const r = await report(projectDir);
      if (asJson) return out(JSON.stringify(r, null, 2));
      out(`Report for ${r.project}`);
      out(`Directory: ${r.directory}`);
      out(`Node: ${r.node} on ${r.platform}`);
      out(`Git: ${r.git.repository ? `yes (${r.git.branch})` : 'no'}${r.git.remote ? ` remote ${r.git.remote}` : ''}`);
      out(`Score: ${r.score}%`);
      out('\nTools:');
      for (const t of r.tools) out(`  ${t.tool}: ${t.installed ? t.auth : 'not installed'}`);
      out('\nOutstanding:');
      for (const o of r.outstanding) out(`  [${o.status}] ${o.title} - ${o.detail}`);
      return undefined;
    }

    case 'dashboard': {
      const d = await dashboard(projectDir);
      if (asJson) return out(JSON.stringify(d, null, 2));
      out(`Dashboard: ${d.file}`);
      out(`Score: ${d.score}% (${d.done}/${d.total})`);
      return undefined;
    }

    case 'manual': {
      const action = args[1];
      const payload = {};
      for (let i = 2; i < args.length; i += 1) {
        const a = args[i];
        if (a.startsWith('--')) {
          const key = a.slice(2);
          const next = args[i + 1];
          if (next && !next.startsWith('--')) { payload[key] = next; i += 1; } else { payload[key] = true; }
        }
      }
      const res = await manual(projectDir, action, payload);
      if (asJson) return out(JSON.stringify(res, null, 2));
      out(res.ok ? `OK ${action} ${res.id ?? ''}` : `FAILED: ${res.error ?? 'unknown step id'}`);
      return undefined;
    }

    default:
      out(`blitzlauncher - take an app from "it runs on my machine" to shipped.

Usage:
  blitzlauncher detect                 list the shippable surfaces in this project
  blitzlauncher status                 readiness score and what is live
  blitzlauncher plan                   the full production checklist
  blitzlauncher needs                  only the outstanding work
  blitzlauncher run <step-id>          run one checklist step
  blitzlauncher report                 redacted diagnostics, safe to paste
  blitzlauncher dashboard              generate Mission Control
  blitzlauncher manual add|done ...    track a step only a human can do

Flags: --json, --dry-run
`);
      return undefined;
  }
}

main().catch((err) => {
  process.stderr.write(`${redact(err?.message ?? String(err))}\n`);
  process.exit(1);
});
