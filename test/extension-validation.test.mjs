import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as validation from '../scripts/lib/validation.mjs';

const { validateHostedPluginDirectory, PLUGIN_SCHEMA } = validation;
const manifestPath = '.minimax-plugin/plugin.json';
const portable = { $schema: PLUGIN_SCHEMA, name: 'backdropkit', license: 'MIT' };
const json = JSON.stringify;

async function fixture(t, { name = 'backdropkit', owner = 'weekbin', manifest = {}, files = {}, workspace } = {}) {
  if (!workspace) {
    workspace = await mkdtemp(path.join(tmpdir(), 'extension-validation-'));
    t.after(() => rm(workspace, { recursive: true, force: true }));
  }
  const root = path.join(workspace, 'plugins', owner, name);
  for (const [file, content] of Object.entries({
    [manifestPath]: json({
      schemaVersion: 1, name, version: '1.0.0', description: 'Extension', author: 'Weekbin',
      icon: 'icon.png', category: 'Design & Sites', exampleQueries: [],
      apps: [], mcpServers: [], skills: [], hooks: ['hooks/hooks.json'], ...manifest,
    }),
    'hooks/hooks.json': json({ modules: ['./register.tsx'] }),
    'hooks/register.tsx': 'export {};',
    'icon.png': Buffer.from('89504e470d0a1a0a', 'hex'),
    'README.md': '# Extension',
    LICENSE: 'MIT',
    ...files,
  })) {
    if (content === null) continue;
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return { workspace, validate: () => validateHostedPluginDirectory(root, { owner, pluginName: name }) };
}

test('exports the Extension contract', () => {
  assert.equal(validation.EXTENSION_PLUGIN_NAME?.toString(), /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u.toString());
  assert.deepEqual(validation.MINIMAX_CATEGORIES, ['Office', 'Studio', 'Design & Sites', 'Code', 'Business', 'Sales', 'Productivity', 'Tools', 'Science & Healthcare', 'Education', 'Other']);
  assert.ok(Object.isFrozen(validation.MINIMAX_CATEGORIES));
  assert.equal(typeof validation.validateExtensionPluginDirectory, 'function');
});

test('accepts backdropkit', async (t) => {
  const { validate } = await fixture(t, { files: {
    'hooks/scenes/harbor.js': 'export {};',
    'hooks/scenes/harbor.d.ts': 'export {};',
    'tests/themes.test.mjs': 'export {};',
  } });
  const result = await validate();
  assert.equal(result.kind, 'minimax-extension');
  assert.deepEqual(result.extension, { hooksPath: 'hooks/hooks.json', modulePath: 'hooks/register.tsx' });
});

const stdio = { type: 'stdio', command: 'node', args: ['./todo-server.mjs'] };
const mcp = (servers) => json({ schemaVersion: 1, mcpServers: servers });

test('accepts todo-panel, including source with literal TODO and tsconfig', async (t) => {
  const { validate } = await fixture(t, { name: 'todo-panel', manifest: { category: 'Tools', mcpServers: ['todo-panel.mcp.json'] }, files: {
    'todo-panel.mcp.json': mcp({ 'todo-panel': stdio }),
    'todo-server.mjs': 'export {};',
    'tsconfig.json': '{}',
    'hooks/register.tsx': 'export const empty = "No TODO items";',
    'hooks/register.test.tsx': 'export {};',
    'tests/server.test.mjs': 'export {};',
  } });
  assert.deepEqual((await validate()).mcpServers, ['todo-panel']);
});

test('accepts hybrid Extensions', async (t) => {
  const { validate } = await fixture(t, { manifest: {
    skills: ['skills/sprint-review/SKILL.md'], apps: ['linear.app.json'], mcpServers: ['remote.mcp.json'],
    icon: 'icon.jpeg', darkIcon: 'dark.webp',
  }, files: {
    'skills/sprint-review/SKILL.md': '---\nname: sprint-review\ndescription: Sprint review\n---\nReview the sprint.\n',
    'linear.app.json': json({ schemaVersion: 1, provider: 'linear' }),
    'remote.mcp.json': mcp({ remote_server: { type: 'streamable-http', url: 'https://example.com/mcp' } }),
    'icon.jpeg': Buffer.from('ffd8ff', 'hex'),
    'dark.webp': 'RIFF0000WEBP',
  } });
  const result = await validate();
  assert.deepEqual(result.skills, ['sprint-review']);
  assert.deepEqual(result.mcpServers, ['remote_server']);
});

for (const [name, options] of Object.entries({
  'manifest-declared hook': {
    manifest: { hooks: ['other.json'] },
    files: { 'other.json': json({ modules: ['./register.tsx'] }), 'hooks/hooks.json': null },
  },
  'stray hook': { files: { [manifestPath]: null } },
})) {
  test(`rejects shadowing from ${name}`, async (t) => {
    const { validate } = await fixture(t, { ...options, files: { ...options.files, 'plugin.json': json(portable) } });
    await assert.rejects(validate, /remove root plugin\.json/i);
  });
}

test('accepts octopus-meme-maker with its non-Extension second manifest', async () => {
  const root = fileURLToPath(new URL('../plugins/weekbin/octopus-meme-maker', import.meta.url));
  assert.equal((await validateHostedPluginDirectory(root, { owner: 'weekbin', pluginName: 'octopus-meme-maker' })).kind, 'agent-plugin');
});

for (const [name, modules, contents, pattern] of [
  ['absent declaration', undefined, undefined, /use root plugin\.json/],
  ['empty declaration', [], undefined, /modules/],
  ['multiple entries', ['./register.tsx', './other.tsx'], undefined, /modules/],
  ['test file', ['./register.test.tsx'], 'export {};', /test|spec/],
  ['spec file', ['./register.spec.js'], 'export {};', /test|spec/],
  ['escape', ['../../escape.tsx'], undefined, /relative|contain|escape/],
  ['backslash', ['.\\register.tsx'], undefined, /relative/],
  ['absolute', ['/register.tsx'], undefined, /relative/],
  ['URI', ['file:register.tsx'], undefined, /relative/],
  ['unsupported suffix', ['./register.txt'], 'data', /suffix|extension/],
  ['missing', ['./missing.tsx'], undefined, /missing\.tsx/],
  ['empty file', ['./register.tsx'], '', /empty/],
  ['BOM', ['./register.tsx'], '\uFEFFexport {};', /BOM/],
  ['invalid UTF-8', ['./register.tsx'], Buffer.from([0xff]), /UTF-8/],
]) {
  test(`rejects module with ${name}`, async (t) => {
    const files = { 'hooks/hooks.json': json({ modules }) };
    if (contents !== undefined) files[path.join('hooks', modules[0])] = contents;
    const { validate } = await fixture(t, { files });
    await assert.rejects(validate, pattern);
  });
}

test('rejects declarations in two hook files', async (t) => {
  const { validate } = await fixture(t, {
    manifest: { hooks: ['hooks/hooks.json', 'hooks/other.json'] },
    files: { 'hooks/other.json': json({ modules: ['./register.tsx'] }) },
  });
  await assert.rejects(validate, /only one extension module/);
});

for (const [name, server, pattern] of [
  ['relative command', { ...stdio, command: './server.mjs' }, /bare executable/],
  ...['/etc/server.mjs', '\\server.mjs', 'C:\\server.mjs', '../outside.mjs', './missing.mjs'].map((arg) =>
    [arg, { ...stdio, args: [arg] }, /args/]),
  ...['PLUGIN_ROOT', 'PLUGIN_DATA'].map((key) => [key, { ...stdio, env: { [key]: 'x' } }, /env/]),
  ['public HTTP', { type: 'sse', url: 'http://example.com/mcp' }, /HTTPS/],
]) {
  test(`rejects MCP ${name}`, async (t) => {
    const { validate } = await fixture(t, {
      manifest: { mcpServers: ['server.mcp.json'] },
      files: { 'server.mcp.json': mcp({ server }), 'todo-server.mjs': 'export {};' },
    });
    await assert.rejects(validate, pattern);
  });
}

test('rejects more than eight MCP servers across files', async (t) => {
  const servers = (count, start) => mcp(Object.fromEntries(Array.from({ length: count }, (_, i) =>
    [`server${i + start}`, { type: 'stdio', command: 'node' }])));
  const { validate } = await fixture(t, {
    manifest: { mcpServers: ['one.mcp.json', 'two.mcp.json'] },
    files: { 'one.mcp.json': servers(5, 0), 'two.mcp.json': servers(4, 5) },
  });
  await assert.rejects(validate, /at most 8/);
});

for (const file of ['.minimax-plugin/types/index.d.ts', 'node_modules/index.js', 'dist/index.js', 'package.json',
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'miniapp/index.js', 'liveboard/index.js',
  '.claude-plugin/plugin.json', '.codex-plugin/plugin.json']) {
  test(`rejects residue ${file}`, async (t) => {
    const { validate } = await fixture(t, { files: { [file]: '{}' } });
    await assert.rejects(validate, /prohibited/);
  });
}

test('rejects text disguised as PNG', async (t) => {
  const { validate } = await fixture(t, { files: { 'icon.png': 'Not an image' } });
  await assert.rejects(validate, /image/);
});

for (const options of [{ manifest: { description: 'TODO' } }, { files: { 'README.md': 'TODO' } }]) {
  test(`rejects TODO in ${options.manifest ? manifestPath : 'README.md'}`, async (t) => {
    const { validate } = await fixture(t, options);
    await assert.rejects(validate, /replace every TODO/);
  });
}

test('CLI rejects duplicate Plugin names across owners', async (t) => {
  const { workspace } = await fixture(t);
  await fixture(t, { workspace, owner: 'another' });
  await fixture(t, { workspace, owner: 'third', name: 'BACKDROPKIT' });
  const { status, stderr } = spawnSync(process.execPath, [
    fileURLToPath(new URL('../scripts/validate.mjs', import.meta.url)), '--root', workspace,
  ], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /duplicate Plugin name.*another\/backdropkit.*weekbin\/backdropkit/i);
  assert.match(stderr, /duplicate Plugin name.*another\/backdropkit.*third\/BACKDROPKIT/);
});
