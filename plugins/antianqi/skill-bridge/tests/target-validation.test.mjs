// tests/target-validation.test.mjs
//
// Contract tests for `target_dir` validation and overwrite semantics:
//   1. `convert` / `transformSkill` / `atomicReplace` default to `force: false`
//      and reject existing targets without modifying existing files.
//   2. With `force: true`, only empty directories or directories matching the
//      `skill-bridge` output contract (`SKILL.md`, `conversion-report.md`,
//      `references/*.md`) may be replaced; regular files, symlinks, non-skill
//      project directories, and paths overlapping `source` are rejected.
//   3. `target_dir` must resolve within an allowed Skill root (or an
//      `os.tmpdir()` subdirectory / `examples/output/<slug>`); root paths and
//      `.git` paths are rejected.
//   4. `atomicReplace` preserves the `.bak-*` directory on disk when both the
//      swap rename and the rollback rename fail.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  TargetValidationError,
  atomicReplace,
  validateTargetDir,
} from '../lib/transform-skill.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(__dirname, '..', 'server.mjs');
const PLUGIN_ROOT = path.resolve(__dirname, '..');

function startServer(opts = {}) {
  const child = spawn(process.execPath, [SERVER], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    cwd: opts.cwd,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
  });
  let nextId = 1;
  const pending = new Map();
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf-8');
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.method === 'roots/list' && msg.id !== undefined) {
        child.stdin.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { roots: opts.roots || [] },
          })}\n`,
        );
        continue;
      }
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    }
  });

  function send(method, params) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }
  async function stop() {
    child.stdin.end();
    await new Promise((r) => child.on('close', r));
  }
  return { send, stop };
}

test('convert with force=false rejects an existing directory and leaves all existing files intact', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-force-default-'));
  const srcDir = path.join(root, 'input-skill');
  await fs.mkdir(srcDir, { recursive: true });
  const srcFile = path.join(srcDir, 'SKILL.md');
  await fs.writeFile(
    srcFile,
    '---\nname: sample-skill\ndescription: "A pure instruction skill."\n---\n\n# Sample\n\nFollow steps.\n',
    'utf-8',
  );

  const existingProjectDir = path.join(root, 'existing-project');
  await fs.mkdir(path.join(existingProjectDir, 'src'), { recursive: true });
  await fs.mkdir(path.join(existingProjectDir, '.git'), { recursive: true });
  const projectFiles = [
    ['package.json', '{"name":"sample-app"}'],
    ['README.md', '# Sample App'],
    ['src/index.js', 'export const ok = true;\n'],
    ['.git/HEAD', 'ref: refs/heads/main\n'],
  ];
  for (const [rel, content] of projectFiles) {
    await fs.writeFile(path.join(existingProjectDir, rel), content, 'utf-8');
  }

  const s = startServer();
  try {
    const r = await s.send('tools/call', {
      name: 'convert',
      arguments: {
        source: srcFile,
        target_dir: existingProjectDir,
        force: false,
        run_lint: false,
      },
    });
    const payload = JSON.parse(r.content[0].text);
    assert.equal(payload.ok, false, `expected ok=false, got: ${JSON.stringify(payload)}`);
    assert.equal(payload.code, 'TARGET_EXISTS');
    assert.match(payload.reason, /already exists/i);

    for (const [rel, expected] of projectFiles) {
      const actual = await fs.readFile(path.join(existingProjectDir, rel), 'utf-8');
      assert.equal(actual, expected, `existing file ${rel} must remain intact`);
    }
    const siblings = await fs.readdir(root);
    assert.ok(!siblings.some((e) => e.includes('.staging-') || e.includes('.bak-')));
  } finally {
    await s.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('atomicReplace preserves .bak-* backup on disk when both swap and rollback fail', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-backup-keep-'));
  const outDir = path.join(root, 'existing-skill');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    path.join(outDir, 'SKILL.md'),
    '---\nname: old\ndescription: old\n---\n\n# Old\n',
    'utf-8',
  );

  const staging = path.join(root, 'staging');
  await fs.mkdir(staging, { recursive: true });
  await fs.writeFile(
    path.join(staging, 'SKILL.md'),
    '---\nname: new\ndescription: new\n---\n\n# New\n',
    'utf-8',
  );

  let calls = 0;
  let capturedErr = null;
  try {
    await atomicReplace(staging, outDir, {
      force: true,
      rename: async (src, dst) => {
        calls += 1;
        if (calls === 1) return fs.rename(src, dst); // outDir -> backup
        if (calls === 2) throw new Error('boom: swap failed'); // staging -> outDir
        throw new Error('boom: rollback failed'); // backup -> outDir
      },
    });
  } catch (err) {
    capturedErr = err;
  }

  try {
    assert.ok(capturedErr, 'expected atomicReplace to throw');
    assert.ok(capturedErr.recovery, 'expected .recovery metadata on thrown error');
    const match = capturedErr.recovery.message.match(/backup is at (.+)$/);
    assert.ok(match, `expected backup path in recovery message, got: ${capturedErr.recovery.message}`);
    const backupPath = match[1];
    const backupSkill = await fs.readFile(path.join(backupPath, 'SKILL.md'), 'utf-8');
    assert.match(backupSkill, /# Old/, 'backup SKILL.md must still exist on disk for manual recovery');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('force=false rejects existing regular file and dangling symlink via fs.lstat', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-lstat-'));
  const srcDir = path.join(root, 'src-skill');
  await fs.mkdir(srcDir, { recursive: true });
  const srcFile = path.join(srcDir, 'SKILL.md');
  await fs.writeFile(srcFile, '---\nname: s\ndescription: "Skill."\n---\n\n# S\n', 'utf-8');

  const regularFileTarget = path.join(root, 'existing-file');
  await fs.writeFile(regularFileTarget, 'do not touch', 'utf-8');

  const danglingLinkTarget = path.join(root, 'dangling-link');
  await fs.symlink(path.join(root, 'missing-target'), danglingLinkTarget);

  const s = startServer();
  try {
    for (const target of [regularFileTarget, danglingLinkTarget]) {
      const r = await s.send('tools/call', {
        name: 'convert',
        arguments: { source: srcFile, target_dir: target, force: false, run_lint: false },
      });
      const payload = JSON.parse(r.content[0].text);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'TARGET_EXISTS');
    }
    assert.equal(await fs.readFile(regularFileTarget, 'utf-8'), 'do not touch');
    assert.ok((await fs.lstat(danglingLinkTarget)).isSymbolicLink());
  } finally {
    await s.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('force=true rejects non-skill directories even when SKILL.md coexists with project files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-nonskill-'));
  const srcDir = path.join(root, 'src-skill');
  await fs.mkdir(srcDir, { recursive: true });
  const srcFile = path.join(srcDir, 'SKILL.md');
  await fs.writeFile(srcFile, '---\nname: s\ndescription: "Skill."\n---\n\n# S\n', 'utf-8');

  // Case A: project directory without SKILL.md
  const projectA = path.join(root, 'project-a');
  await fs.mkdir(path.join(projectA, 'src'), { recursive: true });
  await fs.writeFile(path.join(projectA, 'package.json'), '{"name":"a"}', 'utf-8');
  await fs.writeFile(path.join(projectA, 'src', 'app.js'), 'console.log(1);', 'utf-8');

  // Case B: project directory that ALSO contains SKILL.md alongside .git and package.json
  const projectB = path.join(root, 'project-b');
  await fs.mkdir(path.join(projectB, '.git'), { recursive: true });
  await fs.writeFile(path.join(projectB, 'SKILL.md'), '# local note', 'utf-8');
  await fs.writeFile(path.join(projectB, 'package.json'), '{"name":"b"}', 'utf-8');
  await fs.writeFile(path.join(projectB, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf-8');

  const s = startServer();
  try {
    for (const target of [projectA, projectB]) {
      const r = await s.send('tools/call', {
        name: 'convert',
        arguments: { source: srcFile, target_dir: target, force: true, run_lint: false },
      });
      const payload = JSON.parse(r.content[0].text);
      assert.equal(payload.ok, false, `expected rejection for ${target}`);
      assert.equal(payload.code, 'TARGET_NOT_SKILL_DIR');
    }
    assert.equal(await fs.readFile(path.join(projectA, 'package.json'), 'utf-8'), '{"name":"a"}');
    assert.equal(await fs.readFile(path.join(projectA, 'src', 'app.js'), 'utf-8'), 'console.log(1);');
    assert.equal(await fs.readFile(path.join(projectB, 'package.json'), 'utf-8'), '{"name":"b"}');
    assert.equal(await fs.readFile(path.join(projectB, '.git', 'HEAD'), 'utf-8'), 'ref: refs/heads/main\n');
  } finally {
    await s.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('force=true rejects symlinks, regular files, and source-overlapping target_dir', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-overlap-'));
  const srcDir = path.join(root, 'src-skill');
  await fs.mkdir(srcDir, { recursive: true });
  const srcFile = path.join(srcDir, 'SKILL.md');
  await fs.writeFile(srcFile, '---\nname: s\ndescription: "Skill."\n---\n\n# S\n', 'utf-8');

  const realDir = path.join(root, 'real-dir');
  await fs.mkdir(realDir, { recursive: true });
  await fs.writeFile(path.join(realDir, 'SKILL.md'), '# existing', 'utf-8');

  const symlinkTarget = path.join(root, 'link-dir');
  await fs.symlink(realDir, symlinkTarget);

  const fileTarget = path.join(root, 'plain-file');
  await fs.writeFile(fileTarget, 'plain', 'utf-8');

  const s = startServer();
  try {
    const rLink = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: { source: srcFile, target_dir: symlinkTarget, force: true, run_lint: false },
        })
      ).content[0].text,
    );
    assert.equal(rLink.ok, false);
    assert.equal(rLink.code, 'TARGET_SYMLINK');

    const rFile = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: { source: srcFile, target_dir: fileTarget, force: true, run_lint: false },
        })
      ).content[0].text,
    );
    assert.equal(rFile.ok, false);
    assert.equal(rFile.code, 'TARGET_NOT_DIRECTORY');

    const rSame = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: { source: srcFile, target_dir: srcDir, force: true, run_lint: false },
        })
      ).content[0].text,
    );
    assert.equal(rSame.ok, false);
    assert.equal(rSame.code, 'TARGET_OVERLAPS_SOURCE');

    const rChild = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: {
            source: srcFile,
            target_dir: path.join(srcDir, 'nested-out'),
            force: true,
            run_lint: false,
          },
        })
      ).content[0].text,
    );
    assert.equal(rChild.ok, false);
    assert.equal(rChild.code, 'TARGET_OVERLAPS_SOURCE');

    const rParent = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: { source: srcDir, target_dir: root, force: true, run_lint: false },
        })
      ).content[0].text,
    );
    assert.equal(rParent.ok, false);
    assert.equal(rParent.code, 'TARGET_OVERLAPS_SOURCE');

    assert.match(await fs.readFile(srcFile, 'utf-8'), /name: s/);
  } finally {
    await s.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('force=true succeeds when re-converting onto a valid converted skill directory', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-valid-force-'));
  const srcDir = path.join(root, 'src-skill');
  await fs.mkdir(srcDir, { recursive: true });
  const srcFile = path.join(srcDir, 'SKILL.md');
  await fs.writeFile(srcFile, '---\nname: demo\ndescription: "First."\n---\n\n# Demo v1\n', 'utf-8');

  const targetDir = path.join(root, 'converted-demo');
  const s = startServer();
  try {
    const r1 = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: { source: srcFile, target_dir: targetDir, force: false, run_lint: false },
        })
      ).content[0].text,
    );
    assert.equal(r1.ok, true);

    await fs.writeFile(srcFile, '---\nname: demo\ndescription: "Second."\n---\n\n# Demo v2\n', 'utf-8');
    const r2 = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: { source: srcFile, target_dir: targetDir, force: false, run_lint: false },
        })
      ).content[0].text,
    );
    assert.equal(r2.ok, false);
    assert.equal(r2.code, 'TARGET_EXISTS');
    assert.match(await fs.readFile(path.join(targetDir, 'SKILL.md'), 'utf-8'), /# Demo v1/);

    const r3 = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: { source: srcFile, target_dir: targetDir, force: true, run_lint: false },
        })
      ).content[0].text,
    );
    assert.equal(r3.ok, true);
    assert.match(await fs.readFile(path.join(targetDir, 'SKILL.md'), 'utf-8'), /# Demo v2/);
  } finally {
    await s.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('target_dir containment enforces allowed Skill roots and rejects out-of-scope locations', async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-bounds-'));
  const fakeHome = path.join(sandbox, 'home');
  const fakeWs = path.join(sandbox, 'workspace');
  const mcpWs = path.join(sandbox, 'mcp-workspace');
  const externalDir = path.join(sandbox, 'external-folder');
  await fs.mkdir(fakeHome, { recursive: true });
  await fs.mkdir(fakeWs, { recursive: true });
  await fs.mkdir(mcpWs, { recursive: true });
  await fs.mkdir(externalDir, { recursive: true });

  const opts = {
    homedir: fakeHome,
    cwd: fakeWs,
    workspaceRoots: [mcpWs],
    tmpdir: path.join(sandbox, 'isolated-tmp'),
  };
  await fs.mkdir(opts.tmpdir, { recursive: true });

  try {
    const allowedTargets = [
      path.join(fakeHome, '.minimax', 'skills', 'alpha'),
      path.join(fakeHome, '.minimax', 'agents', 'mavis', 'skills', 'beta'),
      path.join(fakeWs, '.minimax', 'skills', 'gamma'),
      path.join(fakeWs, 'skills', 'delta'),
      path.join(mcpWs, '.minimax', 'skills', 'epsilon'),
      path.join(mcpWs, 'skills', 'zeta'),
      path.join(PLUGIN_ROOT, 'examples', 'output', 'new-demo-skill'),
      path.join(opts.tmpdir, 'scratch-run', 'theta'),
    ];
    for (const target of allowedTargets) {
      await validateTargetDir(target, opts);
    }

    // Symlinked parent inside ~/.minimax/skills pointing outside allowed roots
    await fs.mkdir(path.join(fakeHome, '.minimax', 'skills'), { recursive: true });
    const linkedParent = path.join(fakeHome, '.minimax', 'skills', 'linked-parent');
    await fs.symlink(externalDir, linkedParent);

    const rejectedTargets = [
      'relative/skill-dir',
      path.parse(sandbox).root,
      fakeHome,
      path.join(fakeHome, '.minimax'),
      path.join(fakeHome, '.minimax', 'skills'),
      path.join(fakeHome, '.minimax', '.builtin-skills', 'skill-creator'),
      path.join(fakeHome, 'Documents', 'my-project'),
      fakeWs,
      path.join(fakeWs, 'src', 'components'),
      path.join(fakeWs, '.git'),
      path.join(fakeWs, 'skills', '.git'),
      path.join(opts.tmpdir),
      path.join(opts.tmpdir, 'sub', '.git'),
      PLUGIN_ROOT,
      path.join(PLUGIN_ROOT, 'examples', 'input', 'task-tracker'),
      externalDir,
      path.join(linkedParent, 'nested'),
    ];
    for (const bad of rejectedTargets) {
      await assert.rejects(
        validateTargetDir(bad, opts),
        (err) => err instanceof TargetValidationError,
        `expected validateTargetDir to reject: ${bad}`,
      );
    }
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test('server: MCP roots/list allows <mcp_root>/.minimax/skills/<slug> and rejects <mcp_root>/src', async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'sb-mcproots-'));
  const mcpRepo = path.join(sandbox, 'client-repo');
  const srcDir = path.join(sandbox, 'input-skill');
  await fs.mkdir(mcpRepo, { recursive: true });
  await fs.mkdir(srcDir, { recursive: true });
  const srcFile = path.join(srcDir, 'SKILL.md');
  await fs.writeFile(srcFile, '---\nname: r\ndescription: "MCP root test."\n---\n\n# R\n', 'utf-8');

  const s = startServer({
    roots: [{ uri: pathToFileURL(mcpRepo).href, name: 'client-repo' }],
  });
  try {
    await s.send('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: { roots: { listChanged: true } },
    });

    const badRes = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: {
            source: srcFile,
            target_dir: path.join(mcpRepo, 'src'),
            run_lint: false,
          },
        })
      ).content[0].text,
    );
    assert.equal(badRes.ok, false);
    assert.equal(badRes.code, 'TARGET_OUT_OF_BOUNDS');

    const okTarget = path.join(mcpRepo, '.minimax', 'skills', 'my-skill');
    const okRes = JSON.parse(
      (
        await s.send('tools/call', {
          name: 'convert',
          arguments: {
            source: srcFile,
            target_dir: okTarget,
            run_lint: false,
          },
        })
      ).content[0].text,
    );
    assert.equal(okRes.ok, true, `expected ok=true, got ${JSON.stringify(okRes)}`);
    const entries = await fs.readdir(okTarget);
    assert.ok(entries.includes('SKILL.md'));
  } finally {
    await s.stop();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
