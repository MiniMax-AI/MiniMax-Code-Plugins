import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export const MINIMAX_CATEGORIES = Object.freeze(['Office', 'Studio', 'Design & Sites', 'Code', 'Business', 'Sales', 'Productivity', 'Tools', 'Science & Healthcare', 'Education', 'Other']);
export const EXTENSION_PLUGIN_NAME = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u;

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;
const REQUIRED = ['schemaVersion', 'name', 'version', 'description', 'author', 'icon', 'category', 'exampleQueries', 'apps', 'mcpServers', 'skills', 'hooks'];
const OPTIONAL = ['$schema', 'displayName', 'darkIcon', 'hostBindings'];
const PROHIBITED_AT_ROOT = new Set(['.minimax-plugin/types', 'dist', 'miniapp', 'liveboard', '.claude-plugin', '.codex-plugin']);
const PROHIBITED_ANYWHERE = new Set(['node_modules', 'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb']);
const MODULE_SUFFIX = /\.(?:js|mjs|cjs|jsx|ts|mts|cts|tsx)$/u;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu;
const MCP_METADATA = ['description', 'timeout', 'tools'];
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG = Buffer.from('ffd8ff', 'hex');
const nonblank = (value) => typeof value === 'string' && value.trim().length > 0;
const stringMap = (value, isRecord) => isRecord(value) && Object.values(value).every((item) => typeof item === 'string');

export function isExtensionRelativePath(value) {
  return nonblank(value) && !/[\\\0]/u.test(value) && !value.startsWith('/') && !/^[a-z][a-z\d+.-]*:/iu.test(value);
}

export function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function assertNoPackageSymlinks(root, assert, checkEntry) {
  assert(!(await lstat(root)).isSymbolicLink(), `${root}: symlinks are not allowed in Plugins`);
  async function walk(directory) {
    for (const child of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, child.name);
      assert(!child.isSymbolicLink(), `${file}: symlinks are not allowed in Plugins`);
      checkEntry?.(file, child.name);
      if (child.isDirectory()) await walk(file);
    }
  }
  await walk(root);
}

export function decodeUtf8(bytes, label) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    throw new Error(`${label}: must be valid UTF-8`, { cause: error });
  }
}

export async function validateExtensionPluginDirectory(root, { assert, isRecord, parseJson, validateSkillText, isSafeRemoteUrl }) {
  await assertNoPackageSymlinks(root, assert, (file, name) => {
    const relative = path.relative(root, file).split(path.sep).join('/');
    assert(!PROHIBITED_ANYWHERE.has(name) && !PROHIBITED_AT_ROOT.has(relative), `${relative}: prohibited Extension package entry`);
  });
  root = await realpath(root);
  const manifestPath = '.minimax-plugin/plugin.json';

  function assertPortablePath(relativePath, label) {
    const message = `${label}: expected a portable path`;
    assert(isExtensionRelativePath(relativePath) && relativePath.length <= 512 && /^[\x20-\x7e]+$/u.test(relativePath), message);
    const segments = relativePath.split('/');
    assert(segments.length <= 16 && segments.every((segment) =>
      segment.length <= 128 && /^[A-Za-z0-9._-]+$/u.test(segment)
      && !segment.endsWith('.') && !WINDOWS_RESERVED.test(segment.split('.', 1)[0])), message);
  }

  function resolve(value, label, base = root) {
    assert(isExtensionRelativePath(value), `${label}: expected a relative path`);
    const target = path.resolve(base, value);
    assert(isWithin(root, target), `${label}: relative path must stay inside the package`);
    return target;
  }

  async function regularFile(target, label) {
    const actual = await realpath(target).catch((error) => {
      if (error.code === 'ENOENT') throw new Error(`${label}: missing file ${path.relative(root, target)}`);
      throw error;
    });
    assert(isWithin(root, actual), `${label}: path must stay inside the package`);
    assert((await stat(actual)).isFile(), `${label}: expected a regular file`);
    return actual;
  }

  async function readJson(file) {
    const target = await regularFile(resolve(file, file), file);
    return parseJson(decodeUtf8(await readFile(target), file), file);
  }

  function paths(field, pattern) {
    const values = manifest[field];
    assert(Array.isArray(values), `${manifestPath}: ${field} must be an array`);
    for (const value of values) {
      const label = `${manifestPath}: ${field} entry ${String(value)}`;
      assertPortablePath(value, label);
      assert(pattern.test(value), `${label}: invalid file pattern`);
    }
    assert(new Set(values).size === values.length, `${manifestPath}: ${field} paths must be unique`);
    return values;
  }

  const manifest = await readJson(manifestPath);
  assert(isRecord(manifest), `${manifestPath}: root must be an object`);
  for (const key of REQUIRED) assert(Object.hasOwn(manifest, key), `${manifestPath}: missing ${key}`);
  for (const key of Object.keys(manifest)) {
    assert(REQUIRED.includes(key) || OPTIONAL.includes(key), `${manifestPath}: unknown field ${key}`);
  }
  assert(manifest.schemaVersion === 1, `${manifestPath}: schemaVersion must be 1`);
  assert(typeof manifest.name === 'string' && manifest.name.length <= 64 && EXTENSION_PLUGIN_NAME.test(manifest.name), `${manifestPath}: invalid name`);
  assert(typeof manifest.version === 'string' && manifest.version.trim() === manifest.version && manifest.version.length <= 128 && SEMVER.test(manifest.version), `${manifestPath}: version must be SemVer`);
  for (const key of ['description', 'author', 'displayName']) {
    if (Object.hasOwn(manifest, key)) assert(nonblank(manifest[key]), `${manifestPath}: ${key} must be a non-blank string`);
  }
  assert(manifest.$schema === undefined || typeof manifest.$schema === 'string', `${manifestPath}: $schema must be a string`);
  assert(MINIMAX_CATEGORIES.includes(manifest.category), `${manifestPath}: invalid category`);
  assert(Array.isArray(manifest.exampleQueries) && manifest.exampleQueries.every(nonblank), `${manifestPath}: exampleQueries must contain non-blank strings`);
  assert(manifest.hostBindings === undefined || (Array.isArray(manifest.hostBindings) && manifest.hostBindings.length === 0), `${manifestPath}: hostBindings must be empty`);

  for (const key of ['icon', 'darkIcon']) {
    if (!Object.hasOwn(manifest, key)) continue;
    const label = `${manifestPath}: ${key}`;
    assertPortablePath(manifest[key], label);
    const target = resolve(manifest[key], label);
    const suffix = path.extname(target).toLowerCase();
    assert(['.png', '.jpg', '.jpeg', '.webp'].includes(suffix), `${label}: unsupported image extension`);
    const bytes = await readFile(await regularFile(target, label));
    const valid = suffix === '.png' ? bytes.subarray(0, PNG.length).equals(PNG)
      : suffix === '.webp' ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        : bytes.subarray(0, JPEG.length).equals(JPEG);
    assert(valid, `${label}: image signature must match ${suffix}`);
  }

  const apps = paths('apps', /\.app\.json$/u);
  const providers = new Set();
  for (const file of apps) {
    const app = await readJson(file);
    assert(isRecord(app) && app.schemaVersion === 1, `${file}: expected an object with schemaVersion 1`);
    assert(Object.keys(app).every((key) => ['$schema', 'schemaVersion', 'provider'].includes(key)), `${file}: unsupported field`);
    assert(app.$schema === undefined || typeof app.$schema === 'string', `${file}: $schema must be a string`);
    assert(typeof app.provider === 'string' && /^[a-z][a-z0-9_-]*$/u.test(app.provider), `${file}: invalid provider`);
    assert(!providers.has(app.provider), `${file}: duplicate provider ${app.provider}`);
    providers.add(app.provider);
  }

  const mcpServerNames = new Set();
  for (const file of paths('mcpServers', /\.mcp\.json$/u)) {
    const doc = await readJson(file);
    assert(isRecord(doc) && doc.schemaVersion === 1 && isRecord(doc.mcpServers), `${file}: expected schemaVersion 1 and an mcpServers object`);
    assert(Object.keys(doc).every((key) => ['$schema', 'schemaVersion', 'mcpServers'].includes(key)), `${file}: unsupported field`);
    assert(doc.$schema === undefined || typeof doc.$schema === 'string', `${file}: $schema must be a string`);
    const entries = Object.entries(doc.mcpServers);
    assert(entries.length >= 1, `${file}: expected at least one MCP server`);
    assert(mcpServerNames.size + entries.length <= 8, `${file}: MiniMax Code supports at most 8 MCP servers per plugin`);
    for (const [name, server] of entries) {
      const label = `${file}: ${name}`;
      assert(name.length <= 80 && /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u.test(name) && isRecord(server), `${label}: invalid MCP server`);
      assert(!mcpServerNames.has(name), `${label}: duplicate MCP server ${name}`);
      mcpServerNames.add(name);
      if (server.type === 'stdio') {
        assert(nonblank(server.command) && !/[\\/\s:\0]/u.test(server.command) && !['.', '..'].includes(server.command), `${label}: command must be a bare executable`);
        assert(server.args === undefined || (Array.isArray(server.args) && server.args.every((arg) => typeof arg === 'string')), `${label}.args must be strings`);
        for (const arg of server.args ?? []) {
          assert(!path.posix.isAbsolute(arg) && !path.win32.isAbsolute(arg) && !arg.split(/[\\/]/u).includes('..'), `${label}.args: absolute paths and parent traversal are not allowed`);
          if (arg.startsWith('./')) await regularFile(resolve(arg, `${label}.args`), `${label}.args`);
        }
        assert(server.env === undefined || (stringMap(server.env, isRecord) && !['PLUGIN_ROOT', 'PLUGIN_DATA'].some((key) => Object.hasOwn(server.env, key))), `${label}.env is invalid`);
        assert(Object.keys(server).every((key) => ['type', 'command', 'args', 'env', ...MCP_METADATA].includes(key)), `${label}: unsupported fields`);
      } else if (server.type === 'streamable-http' || server.type === 'sse') {
        assert(typeof server.url === 'string' && isSafeRemoteUrl(server.url), `${label}.url must be HTTPS or loopback HTTP without credentials or fragment`);
        assert(server.headers === undefined || stringMap(server.headers, isRecord), `${label}.headers must contain strings`);
        assert(Object.keys(server).every((key) => ['type', 'url', 'headers', ...MCP_METADATA].includes(key)), `${label}: unsupported fields`);
      } else {
        throw new Error(`${label}: unsupported MCP transport ${String(server.type)}`);
      }
      assert(server.description === undefined || nonblank(server.description), `${label}: description must be a non-blank string`);
      assert(server.timeout === undefined || (Number.isInteger(server.timeout) && server.timeout >= 1), `${label}: timeout must be a positive integer`);
      assert(server.tools === undefined || Array.isArray(server.tools), `${label}: tools must be an array`);
      const toolNames = new Set();
      for (const tool of server.tools ?? []) {
        assert(isRecord(tool), `${label}: tool must be an object`);
        assert(Object.keys(tool).every((key) => ['name', 'description', 'inputSchema'].includes(key)), `${label}: unsupported field in tool`);
        assert(typeof tool.name === 'string' && tool.name.length <= 80 && /^[A-Za-z0-9_.-]+$/u.test(tool.name), `${label}: invalid tool name`);
        assert(!toolNames.has(tool.name), `${label}: duplicate tool name ${tool.name}`);
        toolNames.add(tool.name);
        assert(tool.description === undefined || nonblank(tool.description), `${label}: tool description must be a non-blank string`);
        assert(tool.inputSchema === undefined || isRecord(tool.inputSchema), `${label}: tool inputSchema must be an object`);
      }
    }
  }

  const skillPattern = /^skills\/([^/]+)\/SKILL\.md$/u;
  const skillPaths = paths('skills', skillPattern);
  assert(skillPaths.length <= 64, `${manifestPath}: MiniMax Code supports at most 64 Skills per plugin`);
  const skills = [];
  for (const file of skillPaths) {
    const name = skillPattern.exec(file)[1];
    const target = await regularFile(resolve(file, file), file);
    validateSkillText(decodeUtf8(await readFile(target), file), name, file);
    skills.push(name);
  }

  const hooks = paths('hooks', /\.json$/u);
  const declarations = [];
  for (const file of hooks) {
    const doc = await readJson(file);
    assert(isRecord(doc), `${file}: root must be an object`);
    if (Object.hasOwn(doc, 'modules')) declarations.push([file, doc.modules]);
  }
  assert(declarations.length > 0, `${manifestPath}: an Extension must declare a module in hooks; Skill/MCP-only plugins must use root plugin.json`);
  assert(declarations.length === 1, `${manifestPath}: a Plugin may declare only one extension module`);
  const [[hooksPath, modules]] = declarations;
  assert(Array.isArray(modules) && modules.length === 1, `${hooksPath}: modules must contain exactly one path`);
  const target = resolve(modules[0], `${hooksPath}: modules`, path.dirname(path.join(root, hooksPath)));
  const modulePath = path.relative(root, target).split(path.sep).join('/');
  assertPortablePath(modulePath, `${hooksPath}: modules`);
  assert(MODULE_SUFFIX.test(modulePath), `${hooksPath}: unsupported module suffix`);
  assert(!/\.(?:test|spec)\./u.test(path.basename(modulePath)), `${hooksPath}: module cannot be a test or spec file`);
  const moduleText = decodeUtf8(await readFile(await regularFile(target, modulePath)), modulePath);
  assert(moduleText.length > 0, `${modulePath}: module is empty`);
  assert(!moduleText.startsWith('\uFEFF'), `${modulePath}: UTF-8 BOM is not allowed`);

  return { kind: 'minimax-extension', manifest, skills: skills.sort(), mcpServers: [...mcpServerNames].sort(), apps, hooks, extension: { hooksPath, modulePath }, clientExtensions: [] };
}
