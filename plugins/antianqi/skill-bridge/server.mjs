#!/usr/bin/env node
// server.mjs — stdio MCP server for skill-bridge.
//
// Exposes four tools that mirror the original CLI subcommands but
// communicate over JSON-RPC on stdin/stdout:
//
//   detect   (source)              -> { encoding, originalEncoding,
//                                       replaced, confidence, reason }
//   analyze  (source)              -> full AnalyzedSkill report
//   classify (source)              -> { tier, subTier, reason, ... }
//   convert  (source, target_dir,
//             force?, run_lint?)   -> { ok, tier?, subTier?, written?,
//                                       warnings?, lint?, reason? }
//
// `source` may be a path to a SKILL.md file OR a directory containing one.
// `target_dir` must be an absolute path under an allowed Skill root;
// existing targets are rejected unless `force === true` AND the directory
// conforms to the skill-bridge output contract.

import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { readFileSafe } from './lib/detect.js';
import { analyzeSkillFile } from './lib/analyze.js';
import { classify } from './lib/classify.js';
import {
  SKILL_BRIDGE_VERSION,
  TargetValidationError,
  transformSkill,
} from './lib/transform-skill.js';
import { lintSkill } from './lib/lint.js';

const SERVER_INFO = { name: 'skill-bridge', version: SKILL_BRIDGE_VERSION };
const PROTOCOL_VERSION = '2025-06-18';

// ---------- MCP plumbing ----------

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });

let nextServerRequestId = 1;
const pendingClientRequests = new Map();
let clientSupportsRoots = false;
let rootsFetched = false;
const configuredWorkspaceRoots = new Set();

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function ok(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function fail(id, code, message, data) {
  send({ jsonrpc: '2.0', id, error: { code, message, data } });
}

function parseRootEntry(entry) {
  if (!entry) return null;
  const raw = typeof entry === 'string' ? entry : entry.uri || entry.path;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  if (raw.startsWith('file://')) {
    try {
      return fileURLToPath(raw);
    } catch {
      return null;
    }
  }
  return raw;
}

function recordRootsFromInitialize(params) {
  if (!params || typeof params !== 'object') return;
  if (params.capabilities && typeof params.capabilities === 'object' && params.capabilities.roots) {
    clientSupportsRoots = true;
  }
  const candidates = [];
  if (Array.isArray(params.roots)) candidates.push(...params.roots);
  if (Array.isArray(params.workspaceFolders)) candidates.push(...params.workspaceFolders);
  if (params.rootUri) candidates.push(params.rootUri);
  if (params.rootPath) candidates.push(params.rootPath);
  for (const c of candidates) {
    const parsed = parseRootEntry(c);
    if (parsed) configuredWorkspaceRoots.add(parsed);
  }
}

function requestClientRoots(timeoutMs = 400) {
  if (!clientSupportsRoots) return Promise.resolve();
  return new Promise((resolve) => {
    const id = `sb-roots-${nextServerRequestId++}`;
    const timer = setTimeout(() => {
      pendingClientRequests.delete(id);
      resolve();
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    pendingClientRequests.set(id, (msg) => {
      clearTimeout(timer);
      const list = msg?.result?.roots;
      if (Array.isArray(list)) {
        for (const item of list) {
          const parsed = parseRootEntry(item);
          if (parsed) configuredWorkspaceRoots.add(parsed);
        }
      }
      resolve();
    });
    send({ jsonrpc: '2.0', id, method: 'roots/list', params: {} });
  });
}

async function getWorkspaceRoots() {
  if (clientSupportsRoots && !rootsFetched) {
    rootsFetched = true;
    await requestClientRoots();
  }
  return [...configuredWorkspaceRoots];
}

const TOOLS = [
  {
    name: 'detect',
    description:
      'Detect the encoding of a SKILL.md file. Returns one of: utf-8, gbk, unknown. ' +
      'If gbk, the text field is the UTF-8-restored content.',
    inputSchema: {
      type: 'object',
      properties: {
        source: {
          type: 'string',
          description: 'Absolute path to a SKILL.md file or a directory containing one.',
        },
      },
      required: ['source'],
      additionalProperties: false,
    },
  },
  {
    name: 'analyze',
    description:
      'Full analysis of a SKILL.md: frontmatter, body, hardcoded paths, ' +
      'external commands, and warnings. Use this when the caller wants to ' +
      'inspect the skill before deciding what to do.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Path to SKILL.md or skill folder.' },
      },
      required: ['source'],
      additionalProperties: false,
    },
  },
  {
    name: 'classify',
    description:
      'Classify a skill into one of: pure / pure-translate / pure-wrapped-fix, ' +
      'or wrapped-* (not yet supported in v0.2), or abandon.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string' },
      },
      required: ['source'],
      additionalProperties: false,
    },
  },
  {
    name: 'convert',
    description:
      'Run the full conversion pipeline and write the result to target_dir. ' +
      'target_dir must be an absolute path inside an allowed Skill directory. ' +
      'Fails closed when target_dir already exists unless force=true (and even ' +
      'with force=true, refuses non-skill directories). Lint runs by default; ' +
      'pass run_lint=false to skip.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string' },
        target_dir: {
          type: 'string',
          description:
            'Absolute destination skill directory under ~/.minimax/skills/<slug>, ' +
            '~/.minimax/agents/<agent>/skills/<slug>, <workspace>/.minimax/skills/<slug>, ' +
            'or <workspace>/skills/<slug>.',
        },
        force: {
          type: 'boolean',
          default: false,
          description:
            'Overwrite an existing converted skill directory. Defaults to false (fail-closed). ' +
            'Never overwrites non-skill directories.',
        },
        run_lint: { type: 'boolean', default: true },
      },
      required: ['source', 'target_dir'],
      additionalProperties: false,
    },
  },
];

function toolResultText(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
}

async function handle(message) {
  const { method, params } = message;
  try {
    if (method === 'initialize') {
      recordRootsFromInitialize(params);
      return {
        result: {
          protocolVersion: params?.protocolVersion ?? PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      };
    }
    if (method === 'notifications/initialized') {
      return null; // no-op
    }
    if (method === 'notifications/roots/list_changed') {
      rootsFetched = false;
      configuredWorkspaceRoots.clear();
      return null;
    }
    if (method === 'tools/list') {
      return { result: { tools: TOOLS } };
    }
    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments ?? {};
      return {
        result: await invokeTool(name, args),
      };
    }
    return { error: { code: -32601, message: `Method not found: ${String(method)}` } };
  } catch (e) {
    return { error: { code: -32000, message: e?.message ?? String(e) } };
  }
}

async function invokeTool(name, args) {
  switch (name) {
    case 'detect': {
      const r = await readFileSafe(String(args.source));
      return toolResultText(r);
    }
    case 'analyze': {
      const r = await analyzeSkillFile(String(args.source));
      return toolResultText(r);
    }
    case 'classify': {
      const report = await analyzeSkillFile(String(args.source));
      return toolResultText(classify(report));
    }
    case 'convert': {
      const source = String(args.source);
      const targetDir = String(args.target_dir);
      const force = args.force === true;
      const runLint = args.run_lint !== false;
      const report = await analyzeSkillFile(source);
      // Fail closed: if the frontmatter parser rejected the input, do
      // NOT proceed to transformSkill.
      if (report.ok === false) {
        return toolResultText({
          ok: false,
          reason: 'frontmatter parse failed',
          err: report.err,
          warnings: report.warnings,
        });
      }
      const result = classify(report);
      if (result.tier === 'abandon') {
        return toolResultText({ ok: false, tier: 'abandon', reason: result.reason });
      }
      if (result.tier !== 'pure') {
        return toolResultText({
          ok: false,
          tier: result.tier,
          subTier: result.subTier,
          reason: result.reason,
          note: 'v0.2 only emits pure skills. wrapped-* support is planned for v0.3.',
        });
      }
      const workspaceRoots = await getWorkspaceRoots();
      let r;
      try {
        r = await transformSkill({
          inputPath: source,
          report,
          classify: result,
          outDir: targetDir,
          force,
          workspaceRoots,
        });
      } catch (err) {
        if (err instanceof TargetValidationError) {
          return toolResultText({
            ok: false,
            code: err.code,
            reason: err.message,
          });
        }
        throw err;
      }
      let lint = null;
      if (runLint) {
        const lr = await lintSkill(targetDir);
        lint = { ok: lr.ok, code: lr.code, stdout: lr.stdout, stderr: lr.stderr };
      }
      return toolResultText({
        ok: true,
        tier: result.tier,
        subTier: result.subTier,
        written: r.written,
        warnings: r.warnings,
        lint,
      });
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

input.on('line', (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return; // ignore malformed lines
  }
  // Client reply to a server-initiated request (e.g. roots/list).
  if (message.method === undefined && message.id !== undefined && pendingClientRequests.has(message.id)) {
    const resolver = pendingClientRequests.get(message.id);
    pendingClientRequests.delete(message.id);
    resolver(message);
    return;
  }
  if (message.method && message.id === undefined) {
    // Handle notifications (such as notifications/roots/list_changed).
    Promise.resolve(handle(message)).catch(() => {});
    return;
  }
  if (message.id === undefined) return;
  Promise.resolve(handle(message)).then((response) => {
    if (response === null || response === undefined) return;
    if (response.error) return fail(message.id, response.error.code, response.error.message, response.error.data);
    return ok(message.id, response.result);
  });
});
