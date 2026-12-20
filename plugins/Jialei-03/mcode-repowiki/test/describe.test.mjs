import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildDescriptions, clampSentence, extractLeadingComment } from '../server/describe.mjs';

function makeRepo(files) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'repowiki-describe-'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), body);
  }
  return root;
}

test('leading doc comments become a one-sentence description; licenses and code do not', () => {
  const root = makeRepo({
    'a.ts': '/**\n * Parses session files. Second sentence is dropped.\n * @param x\n */\nexport const a = 1;\n',
    'b.ts': '// Copyright 2024 Someone\n// SPDX-License-Identifier: MIT\n\nexport const b = 1;\n',
    'c.ts': '// Copyright 2024 Someone\n\n/** Renders the status banner */\nexport const c = 1;\n',
    'd.py': '#!/usr/bin/env python\n"""Command line entry for the indexer."""\nimport os\n',
    'e.ts': 'export const noComment = 1;\n',
    'f.c': '#include <stdio.h>\nint main() {}\n',
  });
  try {
    assert.equal(extractLeadingComment(path.join(root, 'a.ts')), 'Parses session files');
    assert.equal(extractLeadingComment(path.join(root, 'b.ts')), '');
    assert.equal(extractLeadingComment(path.join(root, 'c.ts')), 'Renders the status banner');
    assert.equal(extractLeadingComment(path.join(root, 'd.py')), 'Command line entry for the indexer');
    assert.equal(extractLeadingComment(path.join(root, 'e.ts')), '');
    assert.equal(extractLeadingComment(path.join(root, 'f.c')), '');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('descriptions.json overrides beat comments, chapter subtitles beat package.json', () => {
  const root = makeRepo({
    'packages/core/package.json': JSON.stringify({ name: 'core', description: 'Core package.' }),
    'packages/core/src/a.ts': '/** From the comment */\nexport const a = 1;\n',
    'packages/core/src/b.ts': 'export const b = 1;\n',
    'packages/ui/package.json': JSON.stringify({ name: 'ui', description: 'UI widgets for the app.' }),
    'packages/ui/src/c.ts': 'export const c = 1;\n',
    '.repowiki/descriptions.json': JSON.stringify({ files: { 'packages/core/src/b.ts': '手写的描述' } }),
  });
  try {
    const pages = [
      { title: 'core — 核心运行时（3 个文件）', referencedFiles: ['packages/core/src/a.ts', 'packages/core/src/b.ts'] },
      // an overview page citing several modules must not claim any of them
      { title: 'repo — 全景导览', referencedFiles: ['packages/core/src/a.ts', 'packages/ui/src/c.ts'] },
    ];
    const d = buildDescriptions(
      root,
      path.join(root, '.repowiki'),
      ['packages/core/src/a.ts', 'packages/core/src/b.ts', 'packages/ui/src/c.ts'],
      pages,
    );
    assert.equal(d.files['packages/core/src/a.ts'], 'From the comment');
    assert.equal(d.files['packages/core/src/b.ts'], '手写的描述');
    assert.equal(d.files['packages/ui/src/c.ts'], undefined);
    assert.equal(d.modules['packages/core'], '核心运行时');
    assert.equal(d.modules['packages/ui'], 'UI widgets for the app');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a broken descriptions.json is ignored instead of failing the build', () => {
  const root = makeRepo({ 'a.ts': '/** Hello world */\n', '.repowiki/descriptions.json': '{ not json' });
  try {
    const d = buildDescriptions(root, path.join(root, '.repowiki'), ['a.ts']);
    assert.equal(d.files['a.ts'], 'Hello world');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('clampSentence caps long text by visual width', () => {
  assert.ok(clampSentence('很'.repeat(100)).endsWith('…'));
  assert.ok(clampSentence('很'.repeat(100)).length <= 56);
  assert.equal(clampSentence('ab'), '');
});
