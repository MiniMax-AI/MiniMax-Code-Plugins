import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { validateRepoWikiPlugin } from '../scripts/validate-plugin.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const SERVER_ENTRY = path.join(PLUGIN_ROOT, 'server', 'main.mjs');

function createFixtureRepo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'repowiki-fixture-'));
  mkdirSync(path.join(dir, 'packages', 'core', 'src'), { recursive: true });
  mkdirSync(path.join(dir, 'packages', 'cli', 'src'), { recursive: true });

  writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'mini-agent-suite', version: '1.0.0', description: 'Modular agent runtime' }),
  );

  writeFileSync(
    path.join(dir, 'packages', 'core', 'src', 'engine.ts'),
    [
      'export interface StepResult { ok: boolean; output: string; }',
      'export class AgentEngine {',
      '  async runStep(prompt: string): Promise<StepResult> {',
      '    return { ok: true, output: prompt };',
      '  }',
      '}',
    ].join('\n'),
  );

  writeFileSync(
    path.join(dir, 'packages', 'cli', 'src', 'index.ts'),
    [
      "import { AgentEngine } from '../../core/src/engine.js';",
      'export async function runCliMain(argv: string[]) {',
      '  const engine = new AgentEngine();',
      '  return engine.runStep(argv.join(" "));',
      '}',
    ].join('\n'),
  );

  return dir;
}

test('Official MiniMax-Code-Plugins contract validation passes cleanly', async () => {
  const res = await validateRepoWikiPlugin(PLUGIN_ROOT);
  assert.equal(res.name, 'mcode-repowiki');
  assert.deepEqual(res.mcpServers, ['mcode-repowiki']);
});

test('Full 4-step Repo Wiki MCP pipeline: plan -> context -> write (citation check) -> build site -> incremental diff sync', async () => {
  const fixtureDir = createFixtureRepo();
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: PLUGIN_ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stdoutBuf = '';
  const pending = new Map();
  let nextId = 1;

  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8');
    let nl;
    while ((nl = stdoutBuf.indexOf('\n')) !== -1) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const entry = pending.get(msg.id);
      if (entry) {
        pending.delete(msg.id);
        entry.resolve(msg);
      }
    }
  });

  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  child.on('exit', (code) => {
    for (const [, p] of pending.entries()) {
      p.reject(new Error(`MCP server exited early with code ${code}`));
    }
    pending.clear();
  });

  try {
    const initRes = await rpc('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(initRes.result.serverInfo.name, 'mcode-repowiki');

    const toolsRes = await rpc('tools/list');
    assert.deepEqual(
      toolsRes.result.tools.map((t) => t.name),
      ['wiki_locate', 'wiki_plan', 'wiki_write_page', 'wiki_serve'],
    );

    // Step 1: wiki_plan (blueprint)
    const planRes = await rpc('tools/call', {
      name: 'wiki_plan',
      arguments: { repo_path: fixtureDir },
    });
    const planText = planRes.result.content[0].text;
    assert.ok(planText.includes('Repo Wiki Blueprint:'));
    assert.ok(planText.includes('01-architecture/01-system-overview.md'));
    assert.ok(planText.includes('flowchart TD'));

    // Step 2: wiki_plan with module_id (evidence pack)
    const ctxRes = await rpc('tools/call', {
      name: 'wiki_plan',
      arguments: { repo_path: fixtureDir, module_id: 'packages-core' },
    });
    const ctxText = ctxRes.result.content[0].text;
    assert.ok(ctxText.includes('AgentEngine'));
    assert.ok(ctxText.includes('packages/core/src/engine.ts'));

    // Step 3: wiki_write_page (valid citation + intentional bogus citation warning check)
    const writeOverview = await rpc('tools/call', {
      name: 'wiki_write_page',
      arguments: {
        repo_path: fixtureDir,
        page_path: 'README.md',
        title: 'Mini Agent Suite — 全景导览',
        content: [
          '# Mini Agent Suite — 全景导览',
          '',
          '核心执行引擎位于 [engine.ts:L2-L6](packages/core/src/engine.ts#L2-L6)，命令行入口位于 [index.ts:L2-L5](packages/cli/src/index.ts#L2-L5)。',
          '',
          '```mermaid',
          'flowchart LR',
          '  CLI["CLI Entry"] --> Core["AgentEngine Core"]',
          '```',
        ].join('\n'),
      },
    });
    assert.ok(writeOverview.result.content[0].text.includes('**Verified Source Citations**: 2'));

    const writeWarn = await rpc('tools/call', {
      name: 'wiki_write_page',
      arguments: {
        repo_path: fixtureDir,
        page_path: '01-architecture/01-system-overview.md',
        title: '系统总体架构',
        content: '# 系统总体架构\n\n引用不存在的文件 [ghost.ts:L1-L5](packages/ghost.ts#L1-L5)。',
      },
    });
    assert.ok(writeWarn.result.content[0].text.includes('Unresolved file reference'));

    // Step 4: wiki_serve (build_only: true)
    const buildRes = await rpc('tools/call', {
      name: 'wiki_serve',
      arguments: { repo_path: fixtureDir, build_only: true },
    });
    const buildText = buildRes.result.content[0].text;
    assert.ok(buildText.includes('Interactive Repo Wiki Compiled Successfully'));
    const portalHtmlPath = path.join(fixtureDir, '.repowiki', 'index.html');
    assert.ok(existsSync(portalHtmlPath));
    const htmlContent = readFileSync(portalHtmlPath, 'utf8');
    assert.ok(htmlContent.includes('Mini Agent Suite — 全景导览'));
    assert.ok(htmlContent.includes('AgentEngine'));

    // Step 5a: wiki_plan detects fresh existing Wiki
    const planFresh = await rpc('tools/call', {
      name: 'wiki_plan',
      arguments: { repo_path: fixtureDir },
    });
    assert.ok(planFresh.result.content[0].text.includes('Existing RepoWiki Detected'));
    assert.ok(planFresh.result.content[0].text.includes('all 2 chapters fresh'));

    // Step 5b: Modify `engine.ts` -> verify incremental staleness propagates to `README.md`!
    writeFileSync(
      path.join(fixtureDir, 'packages', 'core', 'src', 'engine.ts'),
      'export class AgentEngine { async runStep() { return { ok: false, output: "changed" }; } }\n',
    );
    const statusStale = await rpc('tools/call', {
      name: 'wiki_status',
      arguments: { repo_path: fixtureDir },
    });
    const staleText = statusStale.result.content[0].text;
    assert.ok(staleText.includes('cite code that has changed'));
    assert.ok(staleText.includes('README.md'));
  } finally {
    child.stdin.end();
    rmSync(fixtureDir, { recursive: true, force: true });
  }
});
