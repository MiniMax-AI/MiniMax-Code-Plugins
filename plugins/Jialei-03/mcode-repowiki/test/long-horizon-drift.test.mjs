import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { executeTool, getAdvertisedTools } from '../server/main.mjs';

test('Long-horizon LSM overlay: wiki_locate dynamically heals +60 line shifts and discovers unindexed new git files', async () => {
  const tmpRepo = mkdtempSync(path.join(os.tmpdir(), 'repowiki-longhorizon-'));
  try {
    mkdirSync(path.join(tmpRepo, 'src'), { recursive: true });
    writeFileSync(
      path.join(tmpRepo, 'src', 'loop.ts'),
      [
        'export interface LoopOptions {',
        '  maxTurns: number;',
        '}',
        'export function runAgentLoop(opts: LoopOptions): number {',
        '  let step = 0;',
        '  while (step < opts.maxTurns) step += 1;',
        '  return step;',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['add', '-A'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpRepo, stdio: 'ignore' });

    await executeTool('wiki_write_page', {
      repo_path: tmpRepo,
      page_path: 'README.md',
      title: 'Agent Loop Overview',
      content:
        '# Agent Loop Overview\n\n## Core Execution\nThe primary turn loop is implemented in `runAgentLoop` ([loop.ts:L4-L8](src/loop.ts#L4-L8)).\n',
    });

    // Fresh state check
    const freshOut = await executeTool('wiki_locate', {
      repo_path: tmpRepo,
      query: 'runAgentLoop',
    });
    assert.match(freshOut, /L4-L8.*\[SHA1-FRESH\]/u);

    // Simulate long-horizon coding WITHOUT updating .repowiki:
    // 1. Insert 60 lines at top of src/loop.ts -> shifts runAgentLoop from L4-L8 down to L64-L68!
    const sixtyHeaderLines = Array.from({ length: 60 }, (_, idx) => `// Header instrumentation line ${idx + 1}`).join('\n');
    writeFileSync(
      path.join(tmpRepo, 'src', 'loop.ts'),
      `${sixtyHeaderLines}\n` +
        [
          'export interface LoopOptions {',
          '  maxTurns: number;',
          '}',
          'export function runAgentLoop(opts: LoopOptions): number {',
          '  let step = 0;',
          '  while (step < opts.maxTurns) step += 1;',
          '  return step;',
          '}',
          '',
        ].join('\n'),
      'utf8',
    );

    // 2. Create a brand-new file src/turn-budget.ts not mentioned anywhere in .repowiki!
    writeFileSync(
      path.join(tmpRepo, 'src', 'turn-budget.ts'),
      [
        'export class TurnBudgetGuard {',
        '  constructor(public readonly maxToolCalls: number) {}',
        '  canProceed(used: number): boolean {',
        '    return used < this.maxToolCalls;',
        '  }',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    const driftedOut = await executeTool('wiki_locate', {
      repo_path: tmpRepo,
      query: 'runAgentLoop TurnBudgetGuard',
    });

    // Verify self-healing AST line relocation, unindexed git-delta file discovery, AND inline live disk code slices!
    assert.match(driftedOut, /src\/loop\.ts.*L64-L68.*\[AST-REANCHORED from L4-L8\]/u);
    assert.match(driftedOut, /src\/turn-budget\.ts.*\[LIVE-NEW-FILE\].*TurnBudgetGuard/u);
    assert.match(driftedOut, /Live Disk Slice: `src\/turn-budget\.ts`/u);

    // Verify 0-token deterministic AST sync (`wiki_plan` with `sync: true`) rewrites shifted markdown citations!
    const syncOut = await executeTool('wiki_plan', {
      repo_path: tmpRepo,
      sync: true,
    });
    assert.match(syncOut, /Citations moved to their code's new lines\*\*: 1/u);

    // Verify clean separation: hidden machine `.repowiki/delta-index.json` exists AND human `03-guides/00-live-delta.md` does NOT exist
    const deltaIndexPath = path.join(tmpRepo, '.repowiki', 'delta-index.json');
    const legacyDeltaPath = path.join(tmpRepo, '.repowiki', '03-guides', '00-live-delta.md');
    assert.equal(existsSync(deltaIndexPath), true, '.repowiki/delta-index.json should exist after sync');
    assert.equal(existsSync(legacyDeltaPath), false, '.repowiki/03-guides/00-live-delta.md should not exist after sync');
    const deltaIndex = JSON.parse(readFileSync(deltaIndexPath, 'utf8'));
    assert.ok(
      Array.isArray(deltaIndex.files) &&
        deltaIndex.files.some(
          (f) => f.relPath === 'src/turn-budget.ts' && f.symbols.some((s) => s.name === 'TurnBudgetGuard'),
        ),
      'delta-index.json should index TurnBudgetGuard in src/turn-budget.ts',
    );

    // Verify git mv (file rename) is also automatically followed and rewritten in Wiki chapters with 0 LLM tokens!
    execFileSync('git', ['add', '-A'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'shift loop'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['mv', 'src/loop.ts', 'src/agent-runner.ts'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'rename loop.ts to agent-runner.ts'], { cwd: tmpRepo, stdio: 'ignore' });

    // Seed a legacy 03-guides/00-live-delta.md file & manifest entry to verify sync auto-cleans it
    mkdirSync(path.dirname(legacyDeltaPath), { recursive: true });
    writeFileSync(legacyDeltaPath, '# Legacy Live Delta\n', 'utf8');
    const manifestPath = path.join(tmpRepo, '.repowiki', 'manifest.json');
    const seededManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    seededManifest.pages['03-guides/00-live-delta.md'] = {
      path: '03-guides/00-live-delta.md',
      title: 'Legacy Live Delta',
    };
    writeFileSync(manifestPath, `${JSON.stringify(seededManifest, null, 2)}\n`, 'utf8');

    await executeTool('wiki_plan', { repo_path: tmpRepo, sync: true });
    assert.equal(existsSync(deltaIndexPath), true, '.repowiki/delta-index.json should exist after rename sync');
    assert.equal(existsSync(legacyDeltaPath), false, 'legacy 03-guides/00-live-delta.md should be removed on sync');
    const cleanedManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    assert.equal(
      Object.prototype.hasOwnProperty.call(cleanedManifest.pages || {}, '03-guides/00-live-delta.md'),
      false,
      'manifest.pages should not retain 03-guides/00-live-delta.md after sync',
    );
    const updatedReadme = readFileSync(path.join(tmpRepo, '.repowiki', 'README.md'), 'utf8');
    assert.match(updatedReadme, /\[agent-runner\.ts:L64-L68\]\(src\/agent-runner\.ts#L64-L68\)/u);

    // After git commit + sync (clean working tree), wiki_locate still finds TurnBudgetGuard from delta-index.json!
    const syncedLocateOut = await executeTool('wiki_locate', {
      repo_path: tmpRepo,
      query: 'TurnBudgetGuard',
    });
    assert.match(syncedLocateOut, /src\/turn-budget\.ts.*\[SYNCED-DELTA\].*TurnBudgetGuard/u);
    assert.match(syncedLocateOut, /Live Disk Slice: `src\/turn-budget\.ts`/u);
  } finally {
    rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('Developer essentials: wiki_locate surfaces blast-radius importers, .repowiki stays out of git status, and router MCP mode is lean', async () => {
  const tmpRepo = mkdtempSync(path.join(os.tmpdir(), 'repowiki-essentials-'));
  try {
    mkdirSync(path.join(tmpRepo, 'src'), { recursive: true });
    writeFileSync(
      path.join(tmpRepo, 'src', 'types.ts'),
      'export interface SessionEntry {\n  type: string;\n  id: string;\n}\n',
      'utf8',
    );
    writeFileSync(
      path.join(tmpRepo, 'src', 'consumer-a.ts'),
      'import type { SessionEntry } from "./types.ts";\nexport function readEntry(e: SessionEntry) { return e.id; }\n',
      'utf8',
    );
    writeFileSync(
      path.join(tmpRepo, 'src', 'consumer-b.ts'),
      'import type { SessionEntry } from "./types.ts";\nexport function formatEntry(e: SessionEntry) { return e.type; }\n',
      'utf8',
    );

    execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['add', '-A'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpRepo, stdio: 'ignore' });

    await executeTool('wiki_write_page', {
      repo_path: tmpRepo,
      page_path: 'README.md',
      title: 'Session Types',
      content: '# Session Types\n\n`SessionEntry` is defined in [types.ts:L1-L4](src/types.ts#L1-L4).\n',
    });
    await executeTool('wiki_build_site', { repo_path: tmpRepo });

    // 1. Git hygiene: .repowiki/ is automatically excluded via .git/info/exclude without touching .gitignore
    const gitStatus = execFileSync('git', ['status', '--porcelain'], { cwd: tmpRepo, encoding: 'utf8' }).trim();
    assert.equal(gitStatus, '', 'git status should stay clean after building .repowiki');

    // 2. Blast radius + Exact Downstream Symbol Reference Lines: wiki_locate surfaces direct importers AND usage lines!
    const locOut = await executeTool('wiki_locate', { repo_path: tmpRepo, query: 'SessionEntry' });
    assert.match(locOut, /Downstream Impact Radius/u);
    assert.match(locOut, /src\/types\.ts.*2.*importers/u);
    assert.match(locOut, /src\/consumer-a\.ts/u);
    assert.match(locOut, /src\/consumer-b\.ts/u);
    assert.match(locOut, /Exact Downstream Symbol References.*SessionEntry/u);
    assert.match(locOut, /src\/consumer-a\.ts:L2.*readEntry\(e: SessionEntry\)/u);
    assert.match(locOut, /src\/consumer-b\.ts:L2.*formatEntry\(e: SessionEntry\)/u);

    // 2b. File Symbol Outline & Exact Full Symbol Body Inspector (zero-dep Serena-style file read!)
    const outlineOut = await executeTool('wiki_locate', { repo_path: tmpRepo, file: 'src/types.ts' });
    assert.match(outlineOut, /Symbol Outline/u);
    assert.match(outlineOut, /L1-L4.*SessionEntry/u);
    assert.match(outlineOut, /Who imports this file: 2 files/u);

    const bodyOut = await executeTool('wiki_locate', {
      repo_path: tmpRepo,
      file: 'src/types.ts',
      symbol: 'SessionEntry',
    });
    assert.match(bodyOut, /Symbol Body: `SessionEntry`/u);
    assert.match(bodyOut, /export interface SessionEntry/u);
    // file + symbol lists every file that imports the symbol, with the import line
    assert.match(bodyOut, /Who imports `SessionEntry`: 2 files/u);
    assert.match(bodyOut, /src\/consumer-a\.ts:L1/u);
    assert.match(bodyOut, /src\/consumer-b\.ts:L1/u);

    // 3. Lean MCP router profile: REPOWIKI_MCP_MODE=router exposes only 2 daily tools
    const prevMode = process.env.REPOWIKI_MCP_MODE;
    try {
      process.env.REPOWIKI_MCP_MODE = 'router';
      const leanTools = getAdvertisedTools().map((t) => t.name);
      assert.deepEqual(leanTools, ['wiki_locate', 'wiki_plan']);
    } finally {
      if (prevMode === undefined) delete process.env.REPOWIKI_MCP_MODE;
      else process.env.REPOWIKI_MCP_MODE = prevMode;
    }
  } finally {
    rmSync(tmpRepo, { recursive: true, force: true });
  }
});
