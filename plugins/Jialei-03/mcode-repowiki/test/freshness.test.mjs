// Citation anchors: line numbers follow moved code, and a chapter is flagged (citation by
// citation) only when the code it cites actually changed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { lintWikiPage } from '../server/lint.mjs';
import { executeTool } from '../server/main.mjs';

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString();

const SRC = [
  'export function parseInput(raw: string): string[] {',
  '  return raw.split(",");',
  '}',
  '',
  'export function renderOutput(items: string[]): string {',
  '  return items.join("\\n");',
  '}',
  '',
].join('\n');

test('citations follow moved code; changed and deleted code is reported per citation', async () => {
  const repo = mkdtempSync(path.join(os.tmpdir(), 'repowiki-fresh-'));
  try {
    mkdirSync(path.join(repo, 'src'));
    writeFileSync(path.join(repo, 'src', 'io.ts'), SRC);
    writeFileSync(path.join(repo, 'src', 'main.ts'), 'import { parseInput } from "./io.js";\nexport const run = () => parseInput("a,b");\n');
    git(repo, 'init', '-q');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qam', 'init', '--allow-empty');
    git(repo, 'add', '-A');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'code');

    // Labels deliberately do not name the symbols: the anchor recorded at write time must do it.
    const page = [
      '# io',
      '',
      '## 读取',
      '',
      '输入先被切开：[第一步](src/io.ts#L1-L3)。',
      '',
      '## 输出',
      '',
      '然后拼回去：[第二步](src/io.ts#L5-L7)。',
    ].join('\n');
    await executeTool('wiki_write_page', { repo_path: repo, page_path: '02-modules/io.md', content: page });
    const manifest = JSON.parse(readFileSync(path.join(repo, '.repowiki', 'manifest.json'), 'utf8'));
    assert.deepEqual(
      manifest.pages['02-modules/io.md'].anchors.map((a) => a.symbol),
      ['parseInput', 'renderOutput'],
    );

    // 1. Move: four new lines on top. Sync must re-anchor both citations; nothing is stale.
    writeFileSync(path.join(repo, 'src', 'io.ts'), `// a\n// b\n// c\n// d\n${SRC}`);
    const synced = await executeTool('wiki_plan', { repo_path: repo, sync: true });
    assert.match(synced, /Citations moved to their code's new lines\*\*: 2/u);
    assert.match(synced, /1\/1 chapters match the code they cite/u);
    const md1 = readFileSync(path.join(repo, '.repowiki', '02-modules', 'io.md'), 'utf8');
    assert.match(md1, /\(src\/io\.ts#L5-L7\)/u);
    assert.match(md1, /\(src\/io\.ts#L9-L11\)/u);

    // 2. Change the body of renderOutput only: exactly that citation is reported.
    writeFileSync(
      path.join(repo, 'src', 'io.ts'),
      `// a\n// b\n// c\n// d\n${SRC.replace('items.join("\\n")', 'items.join(", ")')}`,
    );
    const status = await executeTool('wiki_plan', { repo_path: repo });
    assert.match(status, /1 chapter\(s\) cite code that has changed/u);
    assert.match(status, /changed: `renderOutput` `src\/io\.ts:L9-L11`/u);
    assert.doesNotMatch(status, /changed: `parseInput`/u);
    assert.match(status, /mark_reviewed/u);

    // 3. A person confirms the prose still holds: the flag clears without rewriting the page.
    const reviewed = await executeTool('wiki_plan', { repo_path: repo, mark_reviewed: ['02-modules/io.md'] });
    assert.match(reviewed, /Marked 1 chapter/u);
    assert.match(reviewed, /1\/1 chapters match the code they cite/u);

    // 4. Delete the file: every citation into it is reported as gone.
    rmSync(path.join(repo, 'src', 'io.ts'));
    const gone = await executeTool('wiki_plan', { repo_path: repo });
    assert.match(gone, /file gone: `src\/io\.ts:L5-L7`/u);
    assert.match(gone, /file gone: `src\/io\.ts:L9-L11`/u);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('a chapter rewritten without wiki_write_page gets anchors for the citations it has now', async () => {
  const repo = mkdtempSync(path.join(os.tmpdir(), 'repowiki-plainwrite-'));
  try {
    mkdirSync(path.join(repo, 'src'));
    writeFileSync(path.join(repo, 'src', 'io.ts'), SRC);
    git(repo, 'init', '-q');
    git(repo, 'add', '-A');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'code');
    const page = '02-modules/io.md';
    await executeTool('wiki_write_page', { repo_path: repo, page_path: page, content: '# io\n\n## a\n\n[parseInput](src/io.ts#L1-L3)\n' });

    // The agent (or a person) overwrites the chapter with a plain file write: the old
    // citation is gone, a new one appears.
    writeFileSync(path.join(repo, '.repowiki', page), '# io\n\n## b\n\n[renderOutput](src/io.ts#L5-L7)\n');
    const status = await executeTool('wiki_plan', { repo_path: repo });
    assert.match(status, /1\/1 chapters match the code they cite/u);

    await executeTool('wiki_serve', { repo_path: repo, build_only: true });
    const manifest = JSON.parse(readFileSync(path.join(repo, '.repowiki', 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest.pages[page].anchors.map((a) => a.symbol), ['renderOutput']);

    // Changing the code the chapter cites now is reported; the removed citation is not.
    writeFileSync(path.join(repo, 'src', 'io.ts'), SRC.replace('items.join("\\n")', 'items.join(", ")').replace('raw.split(",")', 'raw.split(";")'));
    const after = await executeTool('wiki_plan', { repo_path: repo });
    assert.match(after, /changed: `renderOutput`/u);
    assert.doesNotMatch(after, /parseInput/u);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('writing checks flag the problems seen in generated chapters', () => {
  const md = [
    '# pi-x',
    '## 它做什么',
    '它有 269 个文件、81,556 行。',
    '## 它处在哪',
    'x',
    '## 核心概念',
    '[AgentSession · a.ts:L1-L4000](src/a.ts#L1-L4000)',
    '## 一次调用，逐步来',
    '1. **输入进入。** 交给 `AgentSession`。',
    '2. **发请求。** [run · a.ts:L5-L9](src/a.ts#L5-L9)',
    '## 怎么改它',
    'x',
    '## 关键文件',
    'x',
  ].join('\n');
  const w = lintWikiPage('02-modules/x.md', md, [{ file: 'src/a.ts', start: 1, end: 4000, symbol: 'AgentSession' }]);
  assert.ok(w.some((x) => /1 of 2 steps .* cite no code/u.test(x)));
  assert.ok(w.some((x) => /span more than 200 lines/u.test(x)));
  assert.ok(w.some((x) => /269 个文件/u.test(x)));

  const ok = lintWikiPage('README.md', '# 项目概览\n\n## 模块\n\n见 [pi-ai](02-modules/01-ai.md)，入口 [main · cli.ts:L1-L9](src/cli.ts#L1-L9)。\n');
  assert.deepEqual(ok, []);
});

test('post-commit hook still syncs when the Node that installed it is gone', async () => {
  const { installPostCommitHook } = await import('../server/sync.mjs');
  const repo = mkdtempSync(path.join(os.tmpdir(), 'repowiki-hook-'));
  try {
    mkdirSync(path.join(repo, 'src'));
    writeFileSync(path.join(repo, 'src', 'io.ts'), SRC);
    git(repo, 'init', '-q');
    git(repo, 'add', '-A');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'code');
    await executeTool('wiki_write_page', { repo_path: repo, page_path: 'README.md', content: '# x\n\n## a\n\n[parseInput · io.ts:L1-L3](src/io.ts#L1-L3)\n' });
    const { hookFile } = installPostCommitHook(repo);
    // Simulate a MiniMax Code upgrade removing its bundled Node.
    writeFileSync(hookFile, readFileSync(hookFile, 'utf8').replace(/^REPOWIKI_NODE=".*"$/mu, 'REPOWIKI_NODE="/no/such/node"'));
    writeFileSync(path.join(repo, 'src', 'io.ts'), `// moved\n${SRC}`);
    git(repo, 'add', '-A');
    git(repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'move');
    assert.match(readFileSync(path.join(repo, '.repowiki', 'README.md'), 'utf8'), /\(src\/io\.ts#L2-L4\)/u);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
