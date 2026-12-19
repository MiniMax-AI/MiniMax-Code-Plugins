#!/usr/bin/env node
// Build the MiniMax Marketplace submission package.
//
// The Marketplace intake is stricter than the local Desktop package:
//
//   - it does not accept the `hooks` manifest field, or any Hook JSON file;
//   - it accepts `icon` only - `darkIcon` must be absent entirely;
//   - it does not accept files that depend on the executable bit.
//
// So the submission package is a subset of this repository with a rewritten
// manifest. Everything the plugin needs to run is here; the SessionStart
// hook, the dark icon, the CI workflow and the git history are not, because
// the platform will not take them.
//
// Run it: node tools/build-marketplace.mjs [output.zip]

import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile, chmod } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outZip = path.resolve(process.argv[2] ?? path.join(packageRoot, '..', 'blitzlauncher-marketplace.zip'));

const sourceManifest = path.join(packageRoot, '.minimax-plugin', 'plugin.json');
if (!existsSync(sourceManifest)) {
  // This is the portable build, which has no MiniMax manifest to rewrite.
  console.log('skipped: this package has no .minimax-plugin/plugin.json');
  process.exit(0);
}

// Everything the package needs at run time. The hook, the dark icon and the
// CI workflow are deliberately absent.
const INCLUDED_FILES = ['icon.png', 'blitzlauncher.mcp.json', 'server.mjs', 'README.md', 'LICENSE'];
const INCLUDED_DIRS = ['lib', 'bin', 'skills', 'tools'];

const stage = await mkdtemp(path.join(os.tmpdir(), 'blitzlauncher-marketplace-'));

await mkdir(path.join(stage, '.minimax-plugin'), { recursive: true });
const source = JSON.parse(await readFile(path.join(packageRoot, '.minimax-plugin', 'plugin.json'), 'utf8'));

// The intake rejects the hooks field and the dark icon.
const manifest = { ...source };
delete manifest.hooks;
delete manifest.darkIcon;
await writeFile(path.join(stage, '.minimax-plugin', 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

for (const file of INCLUDED_FILES) {
  await cp(path.join(packageRoot, file), path.join(stage, file));
}
for (const dir of INCLUDED_DIRS) {
  await cp(path.join(packageRoot, dir), path.join(stage, dir), { recursive: true });
}

// No file may depend on the executable bit.
async function stripExecBit(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { await stripExecBit(full); continue; }
    if (!entry.isFile()) continue;
    const info = await stat(full);
    if (info.mode & 0o111) await chmod(full, 0o644);
  }
}
await stripExecBit(stage);

// Zip it with no wrapper directory.
await rm(outZip, { force: true });
execFileSync('zip', ['-r', '-X', '-q', outZip, '.'], { cwd: stage });

// Check the archive against the intake's own rules.
const listing = execFileSync('unzip', ['-l', outZip], { encoding: 'utf8' });
const entries = listing.split('\n').filter((line) => /^\s*\d/.test(line));
const problems = [];
if (!entries.some((line) => line.endsWith('.minimax-plugin/plugin.json'))) {
  problems.push('the archive root does not contain .minimax-plugin/plugin.json');
}
if (entries.some((line) => /hooks\/.*\.json/.test(line))) problems.push('the archive contains a Hook JSON file');
if (entries.some((line) => /icon-dark/.test(line))) problems.push('the archive contains a dark icon');

const packaged = JSON.parse(execFileSync('unzip', ['-p', outZip, '.minimax-plugin/plugin.json'], { encoding: 'utf8' }));
if (packaged.hooks !== undefined) problems.push('the packaged manifest still declares hooks');
if (packaged.darkIcon !== undefined) problems.push('the packaged manifest still declares darkIcon');
if (!Array.isArray(packaged.exampleQueries) || packaged.exampleQueries.length > 3) {
  problems.push(`the packaged manifest has ${packaged.exampleQueries?.length ?? 0} example queries, the limit is 3`);
}

await rm(stage, { recursive: true, force: true });

if (problems.length) {
  console.error(`Marketplace package has ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const zipInfo = await stat(outZip);
console.log(`Marketplace package: ${outZip}`);
console.log(`  ${entries.length} entries, ${(zipInfo.size / 1024).toFixed(0)} KiB`);
console.log(`  name ${packaged.name} ${packaged.version}, category ${packaged.category}`);
console.log(`  ${packaged.mcpServers.length} MCP server file, ${packaged.skills.length} skills, ${packaged.exampleQueries.length} example queries`);
console.log('  no hooks field, no dark icon, no executable bit');
