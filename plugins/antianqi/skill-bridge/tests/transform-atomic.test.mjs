// tests/transform-atomic.test.mjs
//
// Regression tests for the "atomic replace" and fail-closed overwrite
// guarantees in lib/transform-skill.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  TargetValidationError,
  atomicReplace,
  transformSkill,
} from '../lib/transform-skill.js';

const SAMPLE = {
  inputPath: 'fake.md',
  report: {
    inputPath: 'fake.md',
    encoding: 'utf-8',
    convertedFromGbk: false,
    frontmatter: { name: 'atomic-test', description: 'Atomic rename test.' },
    body: '# Top\n\n## Procedure\n\nDo it.\n',
    warnings: [],
  },
  classify: { tier: 'pure', subTier: 'pure-translate', reason: 'r', recommendations: [] },
};

async function tmpdir() {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'sb-atomic-'));
}

test('1st run creates outDir with the new content', async () => {
  const out = await tmpdir();
  const outDir = path.join(out, 'atomic-1');
  await transformSkill({ ...SAMPLE, outDir });
  const entries = await fs.readdir(outDir);
  assert.ok(entries.includes('SKILL.md'));
  assert.ok(entries.includes('conversion-report.md'));
  await fs.rm(out, { recursive: true, force: true });
});

test('2nd run without force=true rejects and preserves existing outDir', async () => {
  const out = await tmpdir();
  const outDir = path.join(out, 'atomic-no-force');
  await transformSkill({ ...SAMPLE, outDir });

  await assert.rejects(
    transformSkill({
      ...SAMPLE,
      report: { ...SAMPLE.report, body: '# Top\n\nOverwritten?\n' },
      outDir,
    }),
    (err) => err instanceof TargetValidationError && err.code === 'TARGET_EXISTS',
  );

  const skill = await fs.readFile(path.join(outDir, 'SKILL.md'), 'utf-8');
  assert.ok(skill.includes('Do it.'), 'existing SKILL.md must be untouched when force is false');
  await fs.rm(out, { recursive: true, force: true });
});

test('2nd run with force=true replaces outDir cleanly (no stale references/)', async () => {
  const out = await tmpdir();
  const outDir = path.join(out, 'atomic-2');

  // 1st pass: long body that triggers the references/ split.
  const sectionBody = (label) => {
    const lines = [`## ${label}`];
    for (let i = 0; i < 200; i++) lines.push(`${label} line ${i}.`);
    return lines.join('\n');
  };
  const longBody = [
    '# Top', '',
    'Intro.',
    '',
    sectionBody('A'),
    sectionBody('B'),
    sectionBody('C'),
    sectionBody('D'),
  ].join('\n');
  await transformSkill({
    ...SAMPLE,
    report: { ...SAMPLE.report, body: longBody },
    outDir,
  });
  const refsAfterFirst = await fs.readdir(path.join(outDir, 'references'));
  assert.ok(refsAfterFirst.length > 0, '1st pass should produce references/');

  // 2nd pass with force: true: short body that does NOT trigger the split.
  await transformSkill({
    ...SAMPLE,
    report: { ...SAMPLE.report, body: '# Top\n\nShort body, no split.\n' },
    outDir,
    force: true,
  });
  const refsAfterSecond = await fs.readdir(path.join(outDir, 'references')).catch(() => null);
  assert.equal(refsAfterSecond, null, 'stale references/ must be removed by atomic replace');

  const skill = await fs.readFile(path.join(outDir, 'SKILL.md'), 'utf-8');
  assert.ok(skill.includes('Short body, no split.'));
  assert.ok(!/A line 0/.test(skill), 'old long-body content must not leak into the new SKILL.md');

  await fs.rm(out, { recursive: true, force: true });
});

test('outDir is preserved when transformSkill fails before any write', async () => {
  const out = await tmpdir();
  const outDir = path.join(out, 'atomic-3');
  await fs.mkdir(outDir, { recursive: true });
  const sentinel = path.join(outDir, 'SENTINEL.md');
  await fs.writeFile(sentinel, 'keep me', 'utf-8');

  // NUL byte in the path makes validation throw immediately.
  const badOut = path.join(out, 'bad\0segment', 'skill');

  await assert.rejects(
    transformSkill({ ...SAMPLE, outDir: badOut }),
    (err) => err instanceof Error,
    'transformSkill must reject when outDir is unusable',
  );

  const stillThere = await fs.stat(outDir);
  assert.ok(stillThere.isDirectory(), 'outDir must still exist');
  const content = await fs.readFile(sentinel, 'utf-8');
  assert.equal(content, 'keep me', 'sentinel must be unchanged');

  await fs.rm(out, { recursive: true, force: true });
});

test('atomicReplace: outDir is restored when the staging -> outDir rename fails', async () => {
  const out = await tmpdir();
  const outDir = path.join(out, 'atomic-4');
  await fs.mkdir(outDir, { recursive: true });
  const sentinel = path.join(outDir, 'SKILL.md');
  await fs.writeFile(sentinel, 'old content', 'utf-8');

  const staging = path.join(out, 'staging-4');
  await fs.mkdir(staging, { recursive: true });
  await fs.writeFile(path.join(staging, 'SKILL.md'), 'new content', 'utf-8');

  let renameCalls = 0;
  await assert.rejects(
    atomicReplace(staging, outDir, {
      force: true,
      renameStaging: async () => {
        renameCalls += 1;
        const err = new Error('simulated staging rename failure');
        err.code = 'EACCES';
        throw err;
      },
    }),
    (err) => err instanceof Error && err.message === 'simulated staging rename failure',
  );
  assert.equal(renameCalls, 1, 'staging rename should be attempted exactly once');

  const dirAfter = await fs.stat(outDir);
  assert.ok(dirAfter.isDirectory(), 'outDir must still exist after a failed atomicReplace');
  const sentinelAfter = await fs.readFile(sentinel, 'utf-8');
  assert.equal(sentinelAfter, 'old content', 'sentinel must be the original content');

  const siblings = await fs.readdir(out);
  const strayBak = siblings.filter((e) => e.includes(`${path.basename(outDir)}.bak-`));
  assert.equal(strayBak.length, 0, `stray backup dirs left behind: ${strayBak.join(', ')}`);

  await fs.rm(out, { recursive: true, force: true });
});

test('atomicReplace: surfaces a recovery error AND preserves .bak-* on disk when both swap and rollback fail', async () => {
  const out = await tmpdir();
  const outDir = path.join(out, 'atomic-5');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'SKILL.md'), 'old', 'utf-8');

  const staging = path.join(out, 'staging-5');
  await fs.mkdir(staging, { recursive: true });
  await fs.writeFile(path.join(staging, 'SKILL.md'), 'new', 'utf-8');

  let calls = 0;
  let thrown = null;
  await assert.rejects(
    atomicReplace(staging, outDir, {
      force: true,
      rename: async (src, dst) => {
        calls += 1;
        if (calls === 1) {
          // First call: outDir -> backup. Let it succeed.
          return fs.rename(src, dst);
        }
        if (calls === 2) {
          // Second call: staging -> outDir. Throw.
          throw new Error('boom: swap failed');
        }
        // Third call: backup -> outDir (rollback). Throw.
        throw new Error('boom: rollback failed');
      },
    }),
    (err) => {
      thrown = err;
      if (!(err instanceof Error)) return false;
      return (
        err.message === 'boom: swap failed' &&
        err.recovery &&
        /atomic-replace recovery failed/.test(err.recovery.message)
      );
    },
    'atomicReplace must attach .recovery when both swap and rollback fail',
  );

  // Critical guarantee: the .bak-* directory named in err.recovery MUST NOT
  // have been deleted by `finally`!
  const match = thrown.recovery.message.match(/backup is at (.+)$/);
  assert.ok(match, 'recovery message must include the backup path');
  const backupDir = match[1];
  const preservedContent = await fs.readFile(path.join(backupDir, 'SKILL.md'), 'utf-8');
  assert.equal(preservedContent, 'old', 'preserved .bak-* directory must still contain original SKILL.md');

  await fs.rm(out, { recursive: true, force: true });
});
