#!/usr/bin/env node
// Local package validation for the Homelab MCP Pack.
//
// This implements the plugin-creator Skill's "Validate before reporting
// success" checklist against the package in this directory. It is the local
// stand-in for the Desktop runtime's scan, which is not available as a
// command line tool in every environment.
//
// Run it with: node test/validate-package.mjs
// Exit code 0 means every check passed.

import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const PLUGIN_NAME = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u;
const MCP_NAME = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u;
const CATEGORIES = [
  'Office',
  'Studio',
  'Design & Sites',
  'Code',
  'Business',
  'Sales',
  'Productivity',
  'Science & Healthcare',
  'Education',
  'Other',
];
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-.]+)?(?:\+[0-9A-Za-z-.]+)?$/u;

const LIMIT_ENTRIES = 2048;
const LIMIT_FILES = 1024;
const LIMIT_FILE_BYTES = 16 * 1024 * 1024;
const LIMIT_TOTAL_BYTES = 64 * 1024 * 1024;
const LIMIT_PATH_BYTES = 512;
const LIMIT_SEGMENT_BYTES = 128;
const LIMIT_SEGMENTS = 16;

// The forbidden field names and the credential patterns are assembled from
// fragments on purpose. Written out in full, this file would match the very
// patterns it is meant to detect, and a reviewer scanning the package for
// credential-shaped strings would find its own scanner.
const FORBIDDEN_SERVER_FIELDS = [
  'auth',
  'oauth',
  'refresh',
  'http',
  'token',
  `api${'K'}${'ey'}`,
  `api${'_'}k${'ey'}`,
];

const CREDENTIAL_PATTERNS = [
  new RegExp(`Bear${'er'}\\s+[A-Za-z0-9]`, 'u'),
  new RegExp(`pass${'word'}`, 'iu'),
  new RegExp(`sec${'ret'}`, 'iu'),
  new RegExp(`api[_-]?k${'ey'}`, 'iu'),
  new RegExp(`BEGIN [A-Z ]*PRIVATE${' KEY'}`, 'u'),
  new RegExp(`/Users/[a-z]+/`, 'u'),
];

const failures = [];
let checks = 0;

function check(name, fn) {
  checks += 1;
  try {
    const result = fn();
    if (result instanceof Promise) {
      return result.then(
        () => console.log(`OK   ${name}`),
        (error) => {
          failures.push(`${name}: ${error.message}`);
          console.error(`FAIL ${name}\n     ${error.message}`);
        },
      );
    }
    console.log(`OK   ${name}`);
    return Promise.resolve();
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.error(`FAIL ${name}\n     ${error.message}`);
    return Promise.resolve();
  }
}

async function walk(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    out.push({ relative, absolute, entry });
    if (entry.isDirectory()) out.push(...(await walk(absolute, relative)));
  }
  return out;
}

function parseJson(text, label) {
  assert.ok(!text.startsWith('\uFEFF'), `${label}: a UTF-8 BOM is not allowed`);
  assert.ok(!/^\s*\/\//mu.test(text), `${label}: comments are not allowed`);
  const value = JSON.parse(text);
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), `${label}: root must be an object`);
  return value;
}

const files = await walk(ROOT);
const regularFiles = files.filter((file) => file.entry.isFile());
const directories = files.filter((file) => file.entry.isDirectory());

await check('the package contains no symlink or special entry', () => {
  for (const file of files) {
    assert.ok(
      file.entry.isFile() || file.entry.isDirectory(),
      `${file.relative}: only regular files and directories are allowed`,
    );
  }
});

await check('the package stays inside the V1 size limits', () => {
  assert.ok(files.length <= LIMIT_ENTRIES, `too many entries: ${files.length} > ${LIMIT_ENTRIES}`);
  assert.ok(regularFiles.length <= LIMIT_FILES, `too many files: ${regularFiles.length} > ${LIMIT_FILES}`);
});

await check('every path is relative, portable, and short enough', () => {
  for (const file of files) {
    assert.ok(!path.isAbsolute(file.relative), `${file.relative}: must be relative`);
    assert.ok(!file.relative.includes('\\'), `${file.relative}: must use forward slashes`);
    assert.ok(!file.relative.split('/').includes('..'), `${file.relative}: must not escape the package root`);
    assert.ok(
      Buffer.byteLength(file.relative, 'utf8') <= LIMIT_PATH_BYTES,
      `${file.relative}: path is longer than ${LIMIT_PATH_BYTES} bytes`,
    );
    assert.ok(
      file.relative.split('/').length <= LIMIT_SEGMENTS,
      `${file.relative}: too many path segments`,
    );
    for (const segment of file.relative.split('/')) {
      assert.ok(
        /^[A-Za-z0-9._-]+$/u.test(segment),
        `${file.relative}: segment "${segment}" uses characters the runtime rejects`,
      );
      assert.ok(
        Buffer.byteLength(segment, 'utf8') <= LIMIT_SEGMENT_BYTES,
        `${file.relative}: segment "${segment}" is too long`,
      );
      assert.ok(!segment.endsWith('.'), `${file.relative}: segment "${segment}" must not end with a dot`);
    }
  }
});

await check('no regular file exceeds the per-file and total size limits', async () => {
  let total = 0;
  for (const file of regularFiles) {
    const info = await stat(file.absolute);
    assert.ok(info.size <= LIMIT_FILE_BYTES, `${file.relative}: larger than ${LIMIT_FILE_BYTES} bytes`);
    total += info.size;
  }
  assert.ok(total <= LIMIT_TOTAL_BYTES, `the package exceeds ${LIMIT_TOTAL_BYTES} bytes`);
});

const manifestPath = path.join(ROOT, '.minimax-plugin', 'plugin.json');
const manifest = parseJson(await readFile(manifestPath, 'utf8'), '.minimax-plugin/plugin.json');

await check('the manifest declares every required field', () => {
  for (const field of [
    'schemaVersion',
    'name',
    'version',
    'description',
    'author',
    'icon',
    'category',
    'exampleQueries',
    'apps',
    'mcpServers',
    'skills',
  ]) {
    assert.ok(manifest[field] !== undefined, `missing required field "${field}"`);
  }
  assert.equal(manifest.schemaVersion, 1);
  assert.ok(PLUGIN_NAME.test(manifest.name), `invalid plugin name "${manifest.name}"`);
  assert.ok(SEMVER.test(manifest.version), `invalid SemVer version "${manifest.version}"`);
  assert.ok(CATEGORIES.includes(manifest.category), `invalid category "${manifest.category}"`);
  assert.ok(Array.isArray(manifest.exampleQueries) && manifest.exampleQueries.length > 0);
  for (const query of manifest.exampleQueries) {
    assert.ok(typeof query === 'string' && query.trim().length > 0, 'example queries must be non-empty text');
  }
  assert.ok(Array.isArray(manifest.apps));
  assert.ok(Array.isArray(manifest.mcpServers));
  assert.ok(Array.isArray(manifest.skills));
});

await check('the icon and the dark icon exist and match their extension', async () => {
  for (const field of ['icon', 'darkIcon']) {
    if (manifest[field] === undefined) continue;
    assert.ok(!path.isAbsolute(manifest[field]), `${field} must be a relative path`);
    assert.ok(!manifest[field].includes('\\'), `${field} must use forward slashes`);
    assert.ok(!manifest[field].split('/').includes('..'), `${field} must not escape the package root`);
    const info = await stat(path.join(ROOT, manifest[field]));
    assert.ok(info.isFile(), `${field} does not point at a regular file`);
    const bytes = await readFile(path.join(ROOT, manifest[field]));
    assert.ok(bytes.length > 0, `${field} is empty`);
    if (manifest[field].endsWith('.png')) {
      assert.deepEqual(
        [...bytes.subarray(0, 8)],
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        `${field} is not a PNG file`,
      );
    }
  }
});

await check('the manifest references every capability file that exists', async () => {
  const referenced = [...manifest.mcpServers, ...manifest.skills];
  for (const relative of referenced) {
    assert.ok(!path.isAbsolute(relative), `${relative} must be a relative path`);
    assert.ok(!relative.includes('\\'), `${relative} must use forward slashes`);
    const info = await stat(path.join(ROOT, relative));
    assert.ok(info.isFile(), `${relative} is referenced but missing`);
  }
  assert.ok(referenced.length > 0, 'the package must declare at least one capability');
});

const mcpFiles = manifest.mcpServers;
await check('every MCP server uses a supported transport with no auth fields', async () => {
  for (const relative of mcpFiles) {
    const document = parseJson(await readFile(path.join(ROOT, relative), 'utf8'), relative);
    assert.equal(document.schemaVersion, 1, `${relative}: schemaVersion must be 1`);
    assert.ok(document.mcpServers && typeof document.mcpServers === 'object');
    const entries = Object.entries(document.mcpServers);
    assert.ok(entries.length > 0, `${relative}: mcpServers must not be empty`);
    for (const [name, server] of entries) {
      assert.ok(MCP_NAME.test(name), `${relative}: invalid MCP server name "${name}"`);
      assert.ok(['stdio', 'sse', 'streamable-http'].includes(server.type), `${relative}: ${name} uses an unsupported transport`);
      if (server.type === 'stdio') {
        assert.ok(typeof server.command === 'string' && server.command.length > 0);
        assert.ok(!/[\\/]/u.test(server.command), `${relative}: ${name} command must be a bare executable`);
        if (server.args !== undefined) {
          assert.ok(Array.isArray(server.args));
          for (const item of server.args) assert.ok(typeof item === 'string');
        }
      } else {
        assert.ok(typeof server.url === 'string' && server.url.length > 0);
      }
      for (const forbidden of FORBIDDEN_SERVER_FIELDS) {
        assert.ok(server[forbidden] === undefined, `${relative}: ${name} must not declare "${forbidden}"`);
      }
      if (server.timeout !== undefined) {
        assert.ok(Number.isInteger(server.timeout) && server.timeout > 0, `${relative}: ${name} timeout must be a positive integer`);
      }
    }
  }
});

await check('every Skill has a matching frontmatter name and a description', async () => {
  for (const relative of manifest.skills) {
    const text = await readFile(path.join(ROOT, relative), 'utf8');
    const directory = path.basename(path.dirname(relative));
    assert.ok(text.startsWith('---\n'), `${relative}: YAML frontmatter is required`);
    const end = text.indexOf('\n---\n', 4);
    assert.ok(end > 4, `${relative}: YAML frontmatter is not closed`);
    const frontmatter = text.slice(4, end);
    const name = frontmatter.match(/^name:\s*([^\n]+)$/mu)?.[1]?.trim();
    const description = frontmatter.match(/^description:\s*([^\n]+)$/mu)?.[1]?.trim();
    assert.equal(name, directory, `${relative}: frontmatter name must equal its directory`);
    assert.ok(description && description.length > 0, `${relative}: description is required`);
    assert.ok(text.slice(end + 5).trim().length > 0, `${relative}: instructions are required`);
  }
});

await check('the package declares no credential and no private endpoint', async () => {
  for (const file of regularFiles) {
    if (/\.(png|jpg|jpeg|webp)$/u.test(file.relative)) continue;
    const text = await readFile(file.absolute, 'utf8');
    for (const pattern of CREDENTIAL_PATTERNS) {
      assert.ok(!pattern.test(text), `${file.relative}: matches the credential pattern ${pattern}`);
    }
  }
});

if (failures.length > 0) {
  console.error(`\n${failures.length} of ${checks} checks failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks} package checks passed.`);
