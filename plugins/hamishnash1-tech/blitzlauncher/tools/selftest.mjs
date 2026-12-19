#!/usr/bin/env node
// Self-test.
//
// Checks the package holds together: every runner maps to a real checklist
// item, every checklist item is either runnable or tells the agent what to do,
// the skills parse, and the JSON files are well formed.
//
// Run it: node tools/selftest.mjs

import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKS } from '../lib/checklist.mjs';
import { RUNNERS } from '../lib/steps.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
const notes = [];

// 1. Runner keys must be real check ids.
const checkIds = new Set(CHECKS.map((c) => c.id));
for (const key of Object.keys(RUNNERS)) {
  if (!checkIds.has(key)) problems.push(`runner "${key}" has no matching checklist item`);
}

// 2. Every check must be actionable: a runner, or a `how` the agent can follow.
for (const check of CHECKS) {
  const hasRunner = Boolean(RUNNERS[check.id]);
  const probe = check.probe;
  if (!hasRunner && typeof probe !== 'function') {
    problems.push(`check "${check.id}" has neither a runner nor a probe`);
  }
}

// 3. Every check needs an id shape, an area, a title and surfaces.
const AREAS = new Set(['web', 'stores', 'security', 'analytics', 'legal', 'payments', 'builds', 'mission']);
for (const check of CHECKS) {
  if (!/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(check.id)) problems.push(`check id "${check.id}" is not kebab/snake safe`);
  if (!AREAS.has(check.area)) problems.push(`check "${check.id}" has unknown area "${check.area}"`);
  if (!check.title) problems.push(`check "${check.id}" has no title`);
  if (!Array.isArray(check.surfaces) || !check.surfaces.length) problems.push(`check "${check.id}" has no surfaces`);
}

// 4. Skills: frontmatter name matches the directory, description is present.
const skillsDir = path.join(root, 'skills');
if (existsSync(skillsDir)) {
  for (const dir of await readdir(skillsDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const file = path.join(skillsDir, dir.name, 'SKILL.md');
    if (!existsSync(file)) { problems.push(`skill "${dir.name}" has no SKILL.md`); continue; }
    const text = await readFile(file, 'utf8');
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    if (!fm) { problems.push(`skill "${dir.name}" has no frontmatter`); continue; }
    const name = /^name:\s*(.+)$/m.exec(fm[1])?.[1]?.trim();
    const desc = /^description:\s*(.+)$/m.exec(fm[1])?.[1]?.trim();
    if (name !== dir.name) problems.push(`skill "${dir.name}" frontmatter name is "${name}"`);
    if (!desc) problems.push(`skill "${dir.name}" has no description`);
    else notes.push(`skill ${dir.name}: description ${desc.length} chars`);
  }
}

// 5. JSON files parse.
//
// The package ships in two shapes. The MiniMax shape uses
// .minimax-plugin/plugin.json; the portable shape uses a root plugin.json.
// The code is identical in both - only the manifests differ.
const minimaxShape = existsSync(path.join(root, '.minimax-plugin', 'plugin.json'));
const portableShape = !minimaxShape && existsSync(path.join(root, 'plugin.json'));
const hostedLayout = path.basename(path.dirname(root)) === 'plugins';
if (!minimaxShape && !portableShape) {
  problems.push('package has neither .minimax-plugin/plugin.json nor a root plugin.json');
}
const jsonFiles = minimaxShape
  ? ['.minimax-plugin/plugin.json', 'blitzlauncher.mcp.json', 'hooks/hooks.json']
  : ['plugin.json', 'mcp.json', '.claude-plugin/plugin.json'];
if (minimaxShape) {
  // The Marketplace intake does not accept the hooks field or a Hook JSON
  // file, so the submission package ships without one.
  const manifest = JSON.parse(await readFile(jsonFiles[0], 'utf8'));
  if (!manifest.hooks) jsonFiles.pop();
}
for (const rel of jsonFiles) {
  const file = path.join(root, rel);
  if (!existsSync(file)) { problems.push(`missing ${rel}`); continue; }
  try { JSON.parse(await readFile(file, 'utf8')); } catch (err) { problems.push(`${rel} is not valid JSON: ${err.message}`); }
}

// 6. The manifest must point at files that exist.
const manifestPath = path.join(root, '.minimax-plugin', 'plugin.json');
if (minimaxShape) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  for (const key of ['apps', 'mcpServers', 'skills', 'agents', 'hooks']) {
    for (const rel of manifest[key] ?? []) {
      if (!existsSync(path.join(root, rel))) problems.push(`manifest ${key} references missing file ${rel}`);
    }
  }
  if (manifest.icon && !existsSync(path.join(root, manifest.icon))) problems.push('manifest icon is missing');
  if (manifest.darkIcon && !existsSync(path.join(root, manifest.darkIcon))) problems.push('manifest darkIcon is missing');
} else if (portableShape) {
  const claude = JSON.parse(await readFile(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  for (const rel of claude.skills ?? []) {
    // The v0.4.0+ spec is ambiguous about the base directory, so accept the
    // path resolved from the package root or from .claude-plugin/.
    const clean = rel.replace(/^\.\//, '');
    if (!existsSync(path.join(root, clean)) && !existsSync(path.join(root, '.claude-plugin', clean))) {
      problems.push(`.claude-plugin manifest skills references missing file ${rel}`);
    }
  }
  for (const [event, groups] of Object.entries(claude.hooks ?? {})) {
    for (const group of groups ?? []) {
      for (const handler of group.hooks ?? []) {
        for (const arg of handler.args ?? []) {
          const script = arg.match(/\$\{PLUGIN_ROOT\}\\?\/([^"']+)/)?.[1]?.replace(/\\\\/g, '/');
          if (script && !existsSync(path.join(root, script))) {
            problems.push(`hook "${event}" references a missing script "${script}"`);
          }
        }
      }
    }
  }
}

// 7. The MCP server must expose the expected tools.
const serverText = await readFile(path.join(root, 'server.mjs'), 'utf8');
for (const tool of ['blitzlauncher_status', 'blitzlauncher_plan', 'blitzlauncher_needs', 'blitzlauncher_run', 'blitzlauncher_report', 'blitzlauncher_dashboard', 'blitzlauncher_manual']) {
  if (!serverText.includes(`'${tool}'`)) problems.push(`MCP server does not expose ${tool}`);
}

// 8. V1 manifest contract.
const CATEGORIES = new Set(['Office', 'Studio', 'Design & Sites', 'Code', 'Business', 'Sales', 'Productivity', 'Science & Healthcare', 'Education', 'Other']);
const NAME_RE = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

if (minimaxShape) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

  for (const field of ['schemaVersion', 'name', 'version', 'description', 'author', 'icon', 'category', 'exampleQueries', 'apps', 'mcpServers', 'skills']) {
    if (manifest[field] === undefined) problems.push(`manifest is missing required field "${field}"`);
  }
  if (manifest.schemaVersion !== 1) problems.push('manifest schemaVersion must be 1');
  if (!NAME_RE.test(manifest.name ?? '')) problems.push(`manifest name "${manifest.name}" does not match the required pattern`);
// The name must match the directory name for a hosted or installed plugin,
// where the directory is the plugin's identity. A source checkout can live in
// any folder, so only enforce it when the package sits in a plugins/ parent.
if (hostedLayout && manifest.name !== path.basename(root)) problems.push(`manifest name "${manifest.name}" does not match the directory name "${path.basename(root)}"`);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(manifest.version ?? '')) problems.push(`manifest version "${manifest.version}" is not SemVer`);
  if (!CATEGORIES.has(manifest.category)) problems.push(`manifest category "${manifest.category}" is not an allowed category`);
  if (!Array.isArray(manifest.exampleQueries) || !manifest.exampleQueries.length) problems.push('manifest exampleQueries must be a non-empty array');
  for (const q of manifest.exampleQueries ?? []) {
    if (typeof q !== 'string' || !q.trim()) problems.push('an example query is empty');
  }
  for (const field of ['apps', 'mcpServers', 'skills']) {
    if (!Array.isArray(manifest[field])) problems.push(`manifest ${field} must be an array`);
  }

  // Path rules: relative, / separators, legal segments, no escape, no reserved name.
  for (const field of ['apps', 'mcpServers', 'skills', 'agents', 'hooks']) {
    for (const rel of manifest[field] ?? []) {
      if (rel.startsWith('/') || rel.includes('\\')) problems.push(`manifest ${field} path "${rel}" is not a portable relative path`);
      if (rel.split('/').includes('..')) problems.push(`manifest ${field} path "${rel}" escapes the package root`);
      for (const segment of rel.split('/')) {
        if (!SEGMENT_RE.test(segment)) problems.push(`manifest ${field} path "${rel}" has an illegal segment "${segment}"`);
        if (RESERVED.test(segment)) problems.push(`manifest ${field} path "${rel}" uses a reserved name "${segment}"`);
      }
      if (Buffer.byteLength(rel, 'utf8') > 512) problems.push(`manifest ${field} path "${rel}" is longer than 512 bytes`);
    }
  }

  // At least one effective capability.
  const effective = (manifest.apps?.length ?? 0) + (manifest.mcpServers?.length ?? 0) + (manifest.skills?.length ?? 0) + (manifest.agents?.length ?? 0) + (manifest.hooks?.length ?? 0);
  if (effective === 0) problems.push('the plugin declares no effective capability');

  // Icons must exist and match their extension.
  for (const [field, exts] of [['icon', ['.png', '.jpg', '.jpeg', '.webp']], ['darkIcon', ['.png', '.jpg', '.jpeg', '.webp']]]) {
    const rel = manifest[field];
    if (!rel) continue;
    if (!exts.some((e) => rel.toLowerCase().endsWith(e))) problems.push(`manifest ${field} "${rel}" is not a PNG, JPEG or WebP`);
    const full = path.join(root, rel);
    if (existsSync(full)) {
      const head = (await readFile(full)).subarray(0, 12);
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      const isJpeg = head[0] === 0xff && head[1] === 0xd8;
      const isWebp = head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP';
      if (!isPng && !isJpeg && !isWebp) problems.push(`manifest ${field} "${rel}" bytes do not match the claimed format`);
    }
  }

  // MCP file contract.
  const mcpPath = path.join(root, 'blitzlauncher.mcp.json');
  if (existsSync(mcpPath)) {
    const mcp = JSON.parse(await readFile(mcpPath, 'utf8'));
    if (mcp.schemaVersion !== 1) problems.push('MCP file schemaVersion must be 1');
    if (!mcp.mcpServers || typeof mcp.mcpServers !== 'object') problems.push('MCP file has no mcpServers object');
    for (const [name, server] of Object.entries(mcp.mcpServers ?? {})) {
      if (!NAME_RE.test(name)) problems.push(`MCP server name "${name}" does not match the required pattern`);
      if (!['stdio', 'streamable-http', 'sse'].includes(server.type)) problems.push(`MCP server "${name}" has an unsupported transport "${server.type}"`);
      if (server.type === 'stdio') {
        if (!server.command || server.command.includes('/') || server.command.includes('\\')) problems.push(`MCP server "${name}" command must be a PATH-resolved executable without a slash`);
      } else {
        if (!/^https?:\/\//.test(server.url ?? '')) problems.push(`MCP server "${name}" must have an http(s) URL`);
      }
      for (const banned of ['auth', 'oauth', 'refresh', 'http']) {
        if (server[banned] !== undefined) problems.push(`MCP server "${name}" has an unsupported field "${banned}"`);
      }
    }
  }

  // Hook document contract.
  const hookPath = path.join(root, 'hooks/hooks.json');
  if (existsSync(hookPath)) {
    const hookDoc = JSON.parse(await readFile(hookPath, 'utf8'));
    const EVENTS = new Set(['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop', 'PreCompact', 'PostCompact']);
    for (const [event, groups] of Object.entries(hookDoc.hooks ?? {})) {
      if (!EVENTS.has(event)) problems.push(`hook document uses an unsupported event "${event}"`);
      for (const group of groups ?? []) {
        for (const handler of group.hooks ?? []) {
          if (handler.type !== 'command') problems.push(`hook "${event}" must use type "command"`);
          if (!handler.command) problems.push(`hook "${event}" has no command`);
          if (handler.timeout !== undefined && (!Number.isInteger(handler.timeout) || handler.timeout < 1 || handler.timeout > 10)) problems.push(`hook "${event}" timeout must be an integer 1-10`);
          for (const banned of ['args', 'shell', 'if', 'async', 'asyncRewake']) {
            if (handler[banned] !== undefined) problems.push(`hook "${event}" has an unsupported field "${banned}"`);
          }
          if (handler.command?.includes('${PLUGIN_ROOT}')) {
            const script = handler.command.match(/\$\{PLUGIN_ROOT\}\\?\/([^"']+)/)?.[1]?.replace(/\\\\/g, '/');
            if (script) {
              const scriptPath = path.join(root, script);
              if (!existsSync(scriptPath)) problems.push(`hook "${event}" references a missing script "${script}"`);
            }
          }
        }
      }
    }
  }
} else if (portableShape) {
  // The portable (Agent Plugins 1.0 + mcode 0.4.0+) contract.
  const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
  const MCP_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json';

  const portableManifest = JSON.parse(await readFile(path.join(root, 'plugin.json'), 'utf8'));
  if (portableManifest.$schema !== PLUGIN_SCHEMA) problems.push('portable plugin.json has the wrong $schema');
  if (!NAME_RE.test(portableManifest.name ?? '')) problems.push(`portable manifest name "${portableManifest.name}" does not match the required pattern`);
  if (portableManifest.name !== path.basename(root) && hostedLayout) problems.push(`portable manifest name "${portableManifest.name}" does not match the directory name "${path.basename(root)}"`);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(portableManifest.version ?? '')) problems.push('portable manifest version must be SemVer');
  if (typeof portableManifest.license !== 'string' || !portableManifest.license.trim()) problems.push('portable manifest must declare a license');
  if (typeof portableManifest.description !== 'string' || !portableManifest.description.trim()) problems.push('portable manifest must have a description');
  for (const key of Object.keys(portableManifest)) {
    if (!['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions'].includes(key)) {
      problems.push(`portable manifest has an unknown field "${key}"`);
    }
  }

  const mcpDoc = JSON.parse(await readFile(path.join(root, 'mcp.json'), 'utf8'));
  if (mcpDoc.$schema !== MCP_SCHEMA) problems.push('portable mcp.json has the wrong $schema');
  if (!mcpDoc.mcpServers || typeof mcpDoc.mcpServers !== 'object') problems.push('portable mcp.json has no mcpServers object');
  if (!Object.keys(mcpDoc.mcpServers ?? {}).length) problems.push('portable mcp.json declares no server');
  for (const [name, server] of Object.entries(mcpDoc.mcpServers ?? {})) {
    if (!NAME_RE.test(name)) problems.push(`MCP server name "${name}" does not match the required pattern`);
    if (server.type !== 'stdio') problems.push(`MCP server "${name}" has an unsupported transport "${server.type}"`);
    if (!server.command || server.command.includes('/') || server.command.includes('\\')) problems.push(`MCP server "${name}" command must be a PATH-resolved executable without a slash`);
    for (const arg of server.args ?? []) {
      if (typeof arg !== 'string') problems.push(`MCP server "${name}" args must be strings`);
      else if (arg.startsWith('/') || arg.split(/[\\/]/).includes('..')) problems.push(`MCP server "${name}" arg "${arg}" must not be absolute or traverse`);
    }
    for (const key of Object.keys(server)) {
      if (!['type', 'command', 'args', 'env', 'cwd'].includes(key)) problems.push(`MCP server "${name}" has an unsupported field "${key}"`);
    }
  }

  const claude = JSON.parse(await readFile(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  for (const field of ['name', 'version', 'description']) {
    if (typeof claude[field] !== 'string' || !claude[field].trim()) problems.push(`.claude-plugin manifest is missing "${field}"`);
  }
  if (!claude.author || typeof claude.author !== 'object') problems.push('.claude-plugin manifest must declare an author');
  if (!Array.isArray(claude.skills) || !claude.skills.length) problems.push('.claude-plugin manifest must list at least one skill');
  for (const [event, groups] of Object.entries(claude.hooks ?? {})) {
    for (const group of groups ?? []) {
      for (const handler of group.hooks ?? []) {
        if (handler.type !== 'command') problems.push(`inline hook "${event}" must use type "command"`);
        if (!handler.command) problems.push(`inline hook "${event}" has no command`);
        if (handler.timeout !== undefined && (!Number.isInteger(handler.timeout) || handler.timeout < 1 || handler.timeout > 10)) problems.push(`inline hook "${event}" timeout must be an integer 1-10`);
      }
    }
  }
}

// 9. Package size limits.
async function countFiles(dir) {
  let files = 0;
  let entries = 0;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    entries += 1;
    if (e.isDirectory()) {
      const sub = await countFiles(path.join(dir, e.name));
      files += sub.files;
      entries += sub.entries;
    } else if (e.isFile()) {
      files += 1;
    }
  }
  return { files, entries };
}
const counts = await countFiles(root);
if (counts.entries > 2048) problems.push(`package has ${counts.entries} entries, over the 2048 limit`);
if (counts.files > 1024) problems.push(`package has ${counts.files} files, over the 1024 limit`);

// 10. No symlinks.
const { readdirSync, lstatSync } = await import('node:fs');
function walkSymlinks(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isSymbolicLink()) problems.push(`package contains a symlink: ${path.relative(root, full)}`);
    else if (e.isDirectory()) walkSymlinks(full);
  }
}
walkSymlinks(root);

// 11. Every template function must return a non-empty string.
const templates = await import('../lib/templates.mjs');
const TEMPLATE_CALLS = {
  landingPage: ['app', 'tagline', 'CTA'],
  privacyPolicy: ['app', 'support@example.com'],
  termsOfService: ['app', 'support@example.com'],
  supportDoc: ['app', 'support@example.com'],
  storeCompliance: ['app', ['App Store', 'Google Play']],
  ciWorkflow: [{ surfaces: [], signals: {} }],
  mobileReleaseWorkflow: ['app'],
  fastfile: ['App', 'com.example.app'],
  analyticsHelper: ['app'],
  errorReporter: ['app'],
  rlsMigration: [['profiles']],
  runbook: ['app', [{ label: 'Web app' }], 'https://example.test'],
};
for (const [name, args] of Object.entries(TEMPLATE_CALLS)) {
  const fn = templates[name];
  if (typeof fn !== 'function') { problems.push(`template ${name} does not exist`); continue; }
  let out = null;
  try { out = fn(...args); } catch (err) { problems.push(`template ${name} threw: ${err.message}`); continue; }
  if (typeof out !== 'string' || !out.trim()) problems.push(`template ${name} did not return a non-empty string`);
}

console.log(`checks: ${CHECKS.length}, runners: ${Object.keys(RUNNERS).length}, files: ${counts.files}`);
for (const n of notes) console.log(`  - ${n}`);
if (problems.length) {
  console.error(`\nFAILED with ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('\nAll self-tests passed.');
