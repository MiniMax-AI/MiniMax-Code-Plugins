import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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
    workspace = await mkdtemp(path.join(tmpdir(), 'mxv-'));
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
  return { root, workspace, validate: () => validateHostedPluginDirectory(root, { owner, pluginName: name }) };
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
    'hooks/nested/dist/helper.mjs': 'export {};',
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
    'todo-panel.mcp.json': mcp({ 'todo-panel': {
      ...stdio,
      env: {},
      description: "The agent's tools for the todo panel. todo_list reads the list the extension stored; todo_add, todo_done and todo_update are carried out by the extension, and the server answers with the receipt the extension leaves.",
      timeout: 30000,
    } }),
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
    icon: 'icon.jpeg', darkIcon: 'assets/icon-dark.webp',
  }, files: {
    'skills/sprint-review/SKILL.md': '---\nname: sprint-review\ndescription: Sprint review\n---\nReview the sprint.\n',
    'linear.app.json': json({ schemaVersion: 1, provider: 'linear' }),
    'remote.mcp.json': mcp({ remote_server: { type: 'streamable-http', url: 'https://example.com/mcp' } }),
    'icon.jpeg': Buffer.from('ffd8ff', 'hex'),
    'assets/icon-dark.webp': 'RIFF0000WEBP',
  } });
  const result = await validate();
  assert.deepEqual(result.skills, ['sprint-review']);
  assert.deepEqual(result.mcpServers, ['remote_server']);
});

test('accepts MCP v1 wrapper schema and metadata for each transport', async (t) => {
  const metadata = { description: 'Server', timeout: 1000, tools: [
    { name: 'List_items.v1', description: 'List items', inputSchema: { type: 'object' } },
  ] };
  const { validate } = await fixture(t, {
    manifest: { mcpServers: ['server.mcp.json'] },
    files: { 'server.mcp.json': json({
      $schema: 'https://example.com/mcp-v1.schema.json',
      schemaVersion: 1,
      mcpServers: {
        local: { type: 'stdio', command: 'node', ...metadata },
        remote: { type: 'streamable-http', url: 'https://example.com/mcp', ...metadata },
        events: { type: 'sse', url: 'https://example.com/events', ...metadata },
      },
    }) },
  });
  assert.deepEqual((await validate()).mcpServers, ['events', 'local', 'remote']);
});

const local = { type: 'stdio', command: 'node' };
for (const [label, document, pattern] of [
  ['empty servers', mcp({}), /at least one MCP server/],
  ['unknown wrapper field', json({ schemaVersion: 1, mcpServers: { local }, unknown: true }), /unsupported field/],
  ['non-string schema', json({ $schema: 1, schemaVersion: 1, mcpServers: { local } }), /\$schema must be a string/],
  ...['0server', 'server..one', 'server_', 'a'.repeat(81)].map((name) =>
    [`server name ${name}`, mcp({ [name]: local }), /invalid MCP server/]),
  ...[
    ['zero timeout', { timeout: 0 }, /timeout must be a positive integer/],
    ['fractional timeout', { timeout: 1.5 }, /timeout must be a positive integer/],
    ['blank description', { description: ' ' }, /description must be a non-blank string/],
    ['duplicate tool names', { tools: [{ name: 'list' }, { name: 'list' }] }, /duplicate tool name/],
    ['invalid tool name', { tools: [{ name: 'list items' }] }, /invalid tool name/],
    ['invalid tool schema', { tools: [{ name: 'list', inputSchema: [] }] }, /inputSchema must be an object/],
    ['unknown tool field', { tools: [{ name: 'list', unknown: true }] }, /unsupported field/],
    ['unknown server field', { unknown: true }, /unsupported field/],
  ].map(([label, fields, pattern]) => [label, mcp({ local: { ...local, ...fields } }), pattern]),
]) {
  test(`rejects MCP v1 ${label}`, async (t) => {
    const { validate } = await fixture(t, {
      manifest: { mcpServers: ['server.mcp.json'] },
      files: { 'server.mcp.json': document },
    });
    await assert.rejects(validate, pattern);
  });
}

for (const [field, file] of [
  ['icon', 'my icon.png'],
  ['icon', './icon.png'],
  ['hooks', 'hooks/my hooks.json'],
  ['hooks', 'hooks/con.json'],
]) {
  test(`rejects non-portable manifest ${field} path ${file}`, async (t) => {
    const { validate } = await fixture(t, field === 'icon' ? {
      manifest: { icon: file },
      files: { [file]: Buffer.from('89504e470d0a1a0a', 'hex') },
    } : {
      manifest: { hooks: [file] },
      files: file === 'hooks/con.json' && process.platform === 'win32' ? {} : { [file]: json({ modules: ['./register.tsx'] }) },
    });
    await assert.rejects(validate, /expected a portable path/);
  });
}

for (const [name, options] of Object.entries({
  'manifest-declared hook': {
    manifest: { hooks: ['other.json'] },
    files: { 'other.json': json({ modules: ['./register.tsx'] }), 'hooks/hooks.json': null },
  },
  'stray hook': { files: { [manifestPath]: null } },
  'top-level modules': { files: { [manifestPath]: json({ modules: [] }), 'hooks/hooks.json': null } },
  'inline hooks': { files: { [manifestPath]: json({ hooks: { modules: [] } }), 'hooks/hooks.json': null } },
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
  ['empty declaration', [], undefined, /modules must contain exactly one path/],
  ['multiple entries', ['./register.tsx', './other.tsx'], undefined, /modules must contain exactly one path/],
  ['test file', ['./register.test.tsx'], 'export {};', /module cannot be a test or spec file/],
  ['spec file', ['./register.spec.js'], 'export {};', /module cannot be a test or spec file/],
  ['escape', ['../../escape.tsx'], undefined, /relative path must stay inside the package/],
  ['backslash', ['.\\register.tsx'], undefined, /expected a relative path/],
  ['absolute', ['/register.tsx'], undefined, /expected a relative path/],
  ['URI', ['file:register.tsx'], undefined, /expected a relative path/],
  ['spaces', ['./my register.tsx'], 'export {};', /expected a portable path/],
  ['reserved name', ['./nul.tsx'], 'export {};', /expected a portable path/],
  ['unsupported suffix', ['./register.txt'], 'data', /unsupported module suffix/],
  ['missing', ['./missing.tsx'], undefined, /missing file hooks[\\/]missing\.tsx/],
  ['empty file', ['./register.tsx'], '', /module is empty/],
  ['BOM', ['./register.tsx'], '\uFEFFexport {};', /UTF-8 BOM is not allowed/],
  ['invalid UTF-8', ['./register.tsx'], Buffer.from([0xff]), /hooks[\\/]register\.tsx: must be valid UTF-8/],
]) {
  test(`rejects module with ${name}`, async (t) => {
    const files = { 'hooks/hooks.json': json({ modules }) };
    if (contents !== undefined && !(name === 'reserved name' && process.platform === 'win32')) {
      files[path.join('hooks', modules[0])] = contents;
    }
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
  ...['/etc/server.mjs', '\\server.mjs', 'C:\\server.mjs', '../outside.mjs'].map((arg) =>
    [arg, { ...stdio, args: [arg] }, /\.args: absolute paths and parent traversal are not allowed/]),
  ['missing arg', { ...stdio, args: ['./missing.mjs'] }, /\.args: missing file missing\.mjs/],
  ...['PLUGIN_ROOT', 'PLUGIN_DATA'].map((key) => [key, { ...stdio, env: { [key]: 'x' } }, /\.env is invalid/]),
  ['public HTTP', { type: 'sse', url: 'http://example.com/mcp' }, /\.url must be HTTPS or loopback HTTP/],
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
  await assert.rejects(validate, /supports at most 8 MCP servers per plugin/);
});

test('rejects duplicate MCP server names across files', async (t) => {
  const { validate } = await fixture(t, {
    manifest: { mcpServers: ['a.mcp.json', 'b.mcp.json'] },
    files: { 'a.mcp.json': mcp({ local }), 'b.mcp.json': mcp({ local }) },
  });
  await assert.rejects(validate, /duplicate MCP server/u);
});

for (const file of ['.minimax-plugin/types/index.d.ts', 'node_modules/index.js', 'dist/index.js', 'package.json',
  'hooks/node_modules/pkg/index.js', 'mcp/package.json', 'npm-shrinkwrap.json',
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'miniapp/index.js', 'liveboard/index.js',
  '.claude-plugin/plugin.json', '.codex-plugin/plugin.json']) {
  test(`rejects residue ${file}`, async (t) => {
    const { validate } = await fixture(t, { files: { [file]: '{}' } });
    await assert.rejects(validate, /prohibited Extension package entry/);
  });
}

test('rejects text disguised as PNG', async (t) => {
  const { validate } = await fixture(t, { files: { 'icon.png': 'Not an image' } });
  await assert.rejects(validate, /image signature must match \.png/);
});

const helpers = {
  assert: validation.assert, isRecord: validation.isRecord, parseJson: validation.parseJson,
  validateSkillText: validation.validateSkillText, isSafeRemoteUrl: () => false,
};

for (const [entry, validate] of [
  ['dispatch', validation.validatePluginDirectory],
  ['direct', (root) => validation.validateExtensionPluginDirectory(root, helpers)],
]) {
  for (const referenced of [true, false]) {
    test(`${entry} rejects ${referenced ? 'referenced' : 'unreferenced'} internal symlinks`, async (t) => {
      const { root } = await fixture(t, { files: {
        'hooks/register.tsx': referenced ? null : 'export {};',
        'hooks/target.tsx': 'export {};',
      } });
      await symlink('target.tsx', path.join(root, 'hooks', referenced ? 'register.tsx' : 'unused.tsx'));
      await assert.rejects(() => validate(root), /symlinks are not allowed/);
    });
  }
}

const malformed = (text) => Buffer.from(text.replace('INVALID', '\xff'), 'latin1');
for (const [file, manifest, content] of [
  [manifestPath, {}, null],
  ['hooks/hooks.json', {}, json({ modules: ['./register.tsx'], note: 'INVALID' })],
  ['linear.app.json', { apps: ['linear.app.json'] }, json({ schemaVersion: 1, provider: 'linear', $schema: 'INVALID' })],
  ['remote.mcp.json', { mcpServers: ['remote.mcp.json'] }, mcp({ remote: { type: 'sse', url: 'https://example.com/', headers: { note: 'INVALID' } } })],
  ['skills/sprint-review/SKILL.md', { skills: ['skills/sprint-review/SKILL.md'] }, '---\nname: sprint-review\ndescription: INVALID\n---\nReview the sprint.\n'],
]) {
  test(`rejects malformed UTF-8 in ${file}`, async (t) => {
    const { root, validate } = await fixture(t, { manifest, files: content === null ? {} : { [file]: malformed(content) } });
    if (content === null) {
      await writeFile(path.join(root, file), malformed(json({
        schemaVersion: 1, name: 'backdropkit', version: '1.0.0', description: 'INVALID', author: 'Weekbin',
        icon: 'icon.png', category: 'Design & Sites', exampleQueries: [], apps: [], mcpServers: [], skills: [], hooks: ['hooks/hooks.json'],
      })));
    }
    await assert.rejects(validate, { message: `${file}: must be valid UTF-8` });
  });
}

test('preserves the JSON BOM for rejection', async (t) => {
  const { validate } = await fixture(t, { files: { 'hooks/hooks.json': '\uFEFF{"modules":["./register.tsx"]}' } });
  await assert.rejects(validate, { message: 'hooks/hooks.json: UTF-8 BOM is not allowed' });
});

function portableFixture(t, files = {}) {
  return fixture(t, { files: {
    'plugin.json': json(portable),
    [manifestPath]: null,
    'skills/sprint-review/SKILL.md': '---\nname: sprint-review\ndescription: Sprint review\n---\nReview the sprint.\n',
    ...files,
  } });
}

test('rejects a symlinked portable manifest before attempting to read its target', async (t) => {
  const { root, workspace } = await portableFixture(t, { 'plugin.json': null });
  const outside = path.join(workspace, 'outside');
  await mkdir(outside);
  await symlink(outside, path.join(root, 'plugin.json'), 'dir');
  await assert.rejects(() => validation.validatePluginDirectory(root), /symlinks are not allowed/u);
});

for (const [label, content] of [
  ['malformed UTF-8', malformed(json({ note: 'INVALID' }))],
  ['invalid JSON', '{"note":'],
]) {
  test(`accepts a portable plugin with ${label} in an unreferenced sidecar`, async (t) => {
    const { root } = await portableFixture(t, { 'hooks/hooks.json': content });
    assert.equal((await validation.validatePluginDirectory(root)).kind, 'agent-plugin');
  });
}

test('accepts a portable plugin when a declared sidecar hook path is a directory', async (t) => {
  const { root } = await portableFixture(t, {
    [manifestPath]: json({ hooks: ['hooks/bad.json'] }),
    'hooks/hooks.json': null,
  });
  await mkdir(path.join(root, 'hooks', 'bad.json'), { recursive: true });
  assert.equal((await validation.validatePluginDirectory(root)).kind, 'agent-plugin');
});

for (const [entry, mode] of [['hooks/hooks.json', 0o644], ['hooks', 0o755]]) {
  test(`propagates EACCES for ${entry}`, {
    skip: !(process.platform !== 'win32' && process.getuid?.() !== 0),
  }, async (t) => {
    const { root } = await portableFixture(t);
    const target = path.join(root, entry);
    await chmod(target, 0);
    try {
      await assert.rejects(() => validation.validatePluginDirectory(root), { code: 'EACCES' });
    } finally {
      await chmod(target, mode);
    }
  });
}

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
