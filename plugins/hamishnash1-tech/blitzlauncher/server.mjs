#!/usr/bin/env node
// Blitzlauncher MCP server.
//
// A small, dependency-free JSON-RPC 2.0 server speaking MCP over stdio.
// Messages are newline-delimited JSON, one object per line.

import { createInterface } from 'node:readline';
import path from 'node:path';
import { status, plan, needs, runStep, report, dashboard, manual } from './lib/engine.mjs';
import { redact } from './lib/redact.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'blitzlauncher', version: '1.0.0' };

const dirSchema = {
  type: 'string',
  description: 'Absolute path to the project. Defaults to the current working directory.',
};

const TOOLS = [
  {
    name: 'blitzlauncher_status',
    description: 'Get the shipping readiness of a project: detected surfaces, checklist score, what is live, and what is still outstanding. Use this first when the user asks where a project stands.',
    inputSchema: { type: 'object', properties: { projectDir: dirSchema } },
  },
  {
    name: 'blitzlauncher_plan',
    description: 'Get the full production checklist for a project with every item, its area, status and the exact command that fixes it. Use when the user asks what it would take to ship.',
    inputSchema: { type: 'object', properties: { projectDir: dirSchema } },
  },
  {
    name: 'blitzlauncher_needs',
    description: 'List only the outstanding work for a project, plus the steps that are waiting on a human (store enrolment, KYC, domain purchase).',
    inputSchema: { type: 'object', properties: { projectDir: dirSchema } },
  },
  {
    name: 'blitzlauncher_run',
    description: 'Run one checklist step: detect a hosting target, deploy, create Stripe products, write CI workflows, generate legal documents, build and upload to TestFlight or Play, and so on. Always call blitzlauncher_plan first so you use a real step id.',
    inputSchema: {
      type: 'object',
      properties: {
        step: { type: 'string', description: 'The checklist step id, for example web.deploy or builds.ci.' },
        projectDir: dirSchema,
        dryRun: { type: 'boolean', description: 'Validate the step without changing anything.' },
      },
      required: ['step'],
    },
  },
  {
    name: 'blitzlauncher_report',
    description: 'Produce redacted diagnostics for a project: detected surfaces, tool availability and sign-in state, score, and what is outstanding. Safe to paste into a chat or a bug report.',
    inputSchema: { type: 'object', properties: { projectDir: dirSchema } },
  },
  {
    name: 'blitzlauncher_dashboard',
    description: 'Generate the Mission Control dashboard for a project - a single self-contained HTML file with the score ring, every checklist item by area, live URLs and the human steps.',
    inputSchema: { type: 'object', properties: { projectDir: dirSchema } },
  },
  {
    name: 'blitzlauncher_manual',
    description: 'Track a step that only a human can do. action "done" marks a waiting-on-human step complete and promotes the linked checklist item.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'done'], description: 'add tracks a new human step; done marks one complete.' },
        id: { type: 'string', description: 'The id of the human step to mark done.' },
        item: { type: 'string', description: 'The checklist step id a completed human step unblocks.' },
        title: { type: 'string', description: 'Title of the human step, when adding.' },
        why: { type: 'string', description: 'Why this needs a human, when adding.' },
        steps: { type: 'string', description: 'The exact steps the human should follow, when adding.' },
        link: { type: 'string', description: 'Where the human goes to do it, when adding.' },
        projectDir: dirSchema,
      },
      required: ['action'],
    },
  },
];

function resultFor(payload) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  return { content: [{ type: 'text', text: redact(text) }] };
}

async function callTool(name, args = {}) {
  const projectDir = path.resolve(args.projectDir || process.cwd());
  switch (name) {
    case 'blitzlauncher_status': return resultFor(await status(projectDir));
    case 'blitzlauncher_plan': return resultFor(await plan(projectDir));
    case 'blitzlauncher_needs': return resultFor(await needs(projectDir));
    case 'blitzlauncher_report': return resultFor(await report(projectDir));
    case 'blitzlauncher_dashboard': return resultFor(await dashboard(projectDir));
    case 'blitzlauncher_run': {
      const res = await runStep(projectDir, args.step, { dryRun: Boolean(args.dryRun) });
      return { ...resultFor(res), isError: !res.ok };
    }
    case 'blitzlauncher_manual': {
      const res = await manual(projectDir, args.action, {
        id: args.id,
        item: args.item,
        title: args.title ?? 'Manual step',
        why: args.why ?? '',
        steps: args.steps ?? '',
        link: args.link ?? '',
      });
      return { ...resultFor(res), isError: !res.ok };
    }
    default:
      return { content: [{ type: 'text', text: `Unknown tool ${name}` }], isError: true };
  }
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

async function handle(message) {
  const { id, method, params } = message;

  if (method === 'initialize') {
    send({
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      },
    });
    return;
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;

  if (method === 'ping') {
    send({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }

  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments ?? {};
    try {
      const res = await callTool(name, args);
      send({ jsonrpc: '2.0', id, result: res });
    } catch (err) {
      send({
        jsonrpc: '2.0', id,
        result: { content: [{ type: 'text', text: redact(`Tool failed: ${err?.message ?? String(err)}`) }], isError: true },
      });
    }
    return;
  }

  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    return;
  }
  try {
    await handle(message);
  } catch (err) {
    if (message?.id !== undefined) {
      send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: redact(err?.message ?? String(err)) } });
    }
  }
});
rl.on('close', () => process.exit(0));
