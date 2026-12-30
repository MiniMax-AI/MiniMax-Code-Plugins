import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
const MCP_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json';
const PLUGIN_NAME = /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/u;
const SKILL_NAME = /^(?!.*--)[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const PLUGIN_FIELDS = new Set([
  '$schema',
  'name',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
  'extensions',
]);

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isRecord(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

async function assertNoSymlinks(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === '.repowiki') continue;
    const full = path.join(dir, entry.name);
    assert(!entry.isSymbolicLink(), `${full}: symlinks are forbidden`);
    if (entry.isDirectory()) await assertNoSymlinks(full);
  }
}

async function listContractTextFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === '.repowiki') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listContractTextFiles(full)));
    else if (entry.isFile() && (entry.name.endsWith('.md') || ['plugin.json', 'mcp.json'].includes(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

export async function validateRepoWikiPlugin(rootDir) {
  await assertNoSymlinks(rootDir);

  const manifestPath = path.join(rootDir, 'plugin.json');
  const rawManifest = await readFile(manifestPath, 'utf8');
  assert(!rawManifest.startsWith('\uFEFF'), 'plugin.json: BOM not allowed');
  const manifest = JSON.parse(rawManifest);
  assert(isRecord(manifest), 'plugin.json: must be object');
  assert(manifest.$schema === PLUGIN_SCHEMA, 'plugin.json: invalid $schema');
  assert(PLUGIN_NAME.test(manifest.name), 'plugin.json: invalid name');
  assert(manifest.name === path.basename(rootDir), `plugin.json: name "${manifest.name}" must match directory "${path.basename(rootDir)}"`);
  for (const k of Object.keys(manifest)) {
    assert(PLUGIN_FIELDS.has(k), `plugin.json: unknown field ${k}`);
  }
  assert(typeof manifest.license === 'string' && manifest.license.length > 0, 'plugin.json: license required');

  const mcpPath = path.join(rootDir, 'mcp.json');
  const mcp = JSON.parse(await readFile(mcpPath, 'utf8'));
  assert(mcp.$schema === MCP_SCHEMA, 'mcp.json: invalid $schema');
  assert(isRecord(mcp.mcpServers) && Object.keys(mcp.mcpServers).length > 0, 'mcp.json: missing mcpServers');
  for (const [srvName, srv] of Object.entries(mcp.mcpServers)) {
    assert(PLUGIN_NAME.test(srvName), `mcp.json: invalid server name ${srvName}`);
    assert(srv.type === 'stdio', 'mcp.json: expected stdio');
    assert(srv.command === 'node', 'mcp.json: expected bare command "node"');
    assert(Array.isArray(srv.args) && srv.args[0] === './server/main.mjs', 'mcp.json: invalid args');
    assert(srv.cwd === '${PLUGIN_ROOT}', 'mcp.json: cwd must be ${PLUGIN_ROOT}');
  }

  const v04Path = path.join(rootDir, '.claude-plugin', 'plugin.json');
  const v04 = JSON.parse(await readFile(v04Path, 'utf8'));
  assert(v04.name === manifest.name, '.claude-plugin/plugin.json: name mismatch');
  assert(v04.version === manifest.version, '.claude-plugin/plugin.json: version mismatch');
  assert(Array.isArray(v04.skills) && v04.skills.includes('./skills/mcode-repowiki/SKILL.md'), '.claude-plugin/plugin.json: skills missing');

  const skillPath = path.join(rootDir, 'skills', 'mcode-repowiki', 'SKILL.md');
  const skillText = (await readFile(skillPath, 'utf8')).replace(/\r\n/gu, '\n');
  assert(skillText.startsWith('---\n'), 'SKILL.md: missing frontmatter');
  const fmEnd = skillText.indexOf('\n---\n', 4);
  assert(fmEnd > 4, 'SKILL.md: unclosed frontmatter');
  const fm = skillText.slice(4, fmEnd);
  const sName = fm.match(/^name:\s*([^\n]+)$/mu)?.[1]?.trim();
  const sDesc = fm.match(/^description:\s*([^\n]+)$/mu)?.[1]?.trim();
  assert(sName === 'mcode-repowiki' && SKILL_NAME.test(sName), 'SKILL.md: invalid name');
  assert(Boolean(sDesc) && sDesc.length <= 1024, 'SKILL.md: invalid description');

  for (const req of ['README.md', 'LICENSE']) {
    const c = await readFile(path.join(rootDir, req), 'utf8');
    assert(c.trim().length > 0, `${req}: must not be empty`);
  }
  const forbiddenMarker = new RegExp(`\\b${'TO' + 'DO'}\\b`, 'u');
  for (const f of await listContractTextFiles(rootDir)) {
    const c = await readFile(f, 'utf8');
    assert(!forbiddenMarker.test(c), `${f}: contains unfinished placeholder marker`);
  }

  return { name: manifest.name, version: manifest.version, mcpServers: Object.keys(mcp.mcpServers), skill: sName };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const res = await validateRepoWikiPlugin(root);
  console.log('PASS Official MiniMax-Code-Plugins validation:', JSON.stringify(res));
}
