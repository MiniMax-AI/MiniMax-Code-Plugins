#!/usr/bin/env node
// Build the portable (Agent Plugins 1.0 + mcode 0.4.0+) twin of this package.
//
// Why there are two shapes:
//
//   .minimax-plugin/plugin.json   the MiniMax Desktop plugin format. This is
//                                 the format the plugin-creator skill authors,
//                                 the format the MiniMax Marketplace takes,
//                                 and the format the local install uses.
//
//   plugin.json + mcp.json +      the portable Agent Plugins 1.0 format. The
//   .claude-plugin/plugin.json    community registry hosts this shape, and
//                                 mcode 0.4.0+ reads its hooks from the
//                                 inline `hooks` object on the
//                                 .claude-plugin manifest.
//
// The two shapes cannot live in one package: a root plugin.json takes
// precedence over .minimax-plugin/plugin.json in the Desktop runtime, so
// shipping both would silently shadow the MiniMax manifest.
//
// The code is identical in both. Only the manifests differ, and they are
// generated from this package's own manifest so the two can never drift.
//
// Run it: node tools/build-portable.mjs [output-dir]

import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(process.argv[2] ?? path.join(packageRoot, '.portable-build'));

const sourceManifest = path.join(packageRoot, '.minimax-plugin', 'plugin.json');
if (!existsSync(sourceManifest)) {
  // This is already the portable build - there is no MiniMax manifest to
  // rewrite, so there is nothing to rebuild.
  console.log('skipped: this package has no .minimax-plugin/plugin.json');
  process.exit(0);
}

const manifest = JSON.parse(await readFile(sourceManifest, 'utf8'));
const { name, version, description, author, displayName } = manifest;

const REPOSITORY = 'https://github.com/hamishnash1-tech/blitzlauncher';
const HOMEPAGE = 'https://github.com/hamishnash1-tech/blitzlauncher#readme';

// Files copied verbatim from the MiniMax package into the portable twin.
const SHARED_FILES = ['server.mjs', 'icon.png', 'icon-dark.png', 'README.md', 'LICENSE'];
const SHARED_DIRS = ['lib', 'bin', 'skills', 'tools'];

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

for (const file of SHARED_FILES) {
  await cp(path.join(packageRoot, file), path.join(outDir, file));
}
for (const dir of SHARED_DIRS) {
  await cp(path.join(packageRoot, dir), path.join(outDir, dir), { recursive: true });
}

// The README is shared, but this build has a different package layout. Say so
// at the top so nobody reads the MiniMax table below and gets confused.
const readmePath = path.join(outDir, 'README.md');
const readme = await readFile(readmePath, 'utf8');
const titleEnd = readme.indexOf('\n');
await writeFile(readmePath, `${readme.slice(0, titleEnd)}

> **This is the portable build of Blitzlauncher.** The canonical source is
> ${REPOSITORY} - see it for the history, the issues and the MiniMax-format
> package that the MiniMax Marketplace and local installs use.
>
> This copy uses the portable Agent Plugins 1.0 layout: a root
> \`plugin.json\`, an \`mcp.json\`, and mcode 0.4.0+ inline hooks in
> \`.claude-plugin/plugin.json\`. The code is identical to the canonical
> package; only the manifests differ.
${readme.slice(titleEnd)}`, 'utf8');

// The hook script moves to the path the mcode 0.4.0+ spec expects.
await mkdir(path.join(outDir, 'io.minimax.mcode', 'hooks', 'scripts'), { recursive: true });
await cp(
  path.join(packageRoot, 'hooks', 'session-start.mjs'),
  path.join(outDir, 'io.minimax.mcode', 'hooks', 'scripts', 'session-start.mjs'),
);

// The root Agent Plugins 1.0 manifest. The community registry validates this
// one; the .claude-plugin manifest below is what mcode 0.4.0+ actually reads.
await writeFile(path.join(outDir, 'plugin.json'), `${JSON.stringify({
  $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
  name,
  version,
  description,
  author: { name: author },
  homepage: HOMEPAGE,
  repository: REPOSITORY,
  license: 'MIT',
  keywords: ['shipping', 'release', 'app-store', 'play-store', 'ci', 'deployment', 'stripe', 'launch'],
}, null, 2)}\n`, 'utf8');

// The portable MCP declaration, same server as the MiniMax one. The portable
// schema allows only type/command/args/env/cwd, so the description and
// timeout metadata stay on the .claude-plugin manifest below.
await writeFile(path.join(outDir, 'mcp.json'), `${JSON.stringify({
  $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
  mcpServers: {
    [name]: {
      type: 'stdio',
      command: 'node',
      args: ['./server.mjs'],
    },
  },
}, null, 2)}\n`, 'utf8');

// The mcode 0.4.0+ manifest: inline hooks plus the Skill list.
const { readdir } = await import('node:fs/promises');
const skills = (await readdir(path.join(outDir, 'skills'), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

await mkdir(path.join(outDir, '.claude-plugin'), { recursive: true });
await writeFile(path.join(outDir, '.claude-plugin', 'plugin.json'), `${JSON.stringify({
  name,
  version,
  description,
  displayName,
  author: { name: author, url: HOMEPAGE },
  license: 'MIT',
  homepage: HOMEPAGE,
  repository: REPOSITORY,
  keywords: ['shipping', 'release', 'app-store', 'play-store', 'ci', 'deployment', 'stripe', 'launch'],
  skills: skills.map((skill) => `./skills/${skill}/SKILL.md`),
  mcpServers: {
    [name]: {
      type: 'stdio',
      command: 'node',
      args: ['./server.mjs'],
      description: 'Ship an app: detect its surfaces, score the production checklist, run the steps, and track what needs a human.',
      timeout: 120000,
    },
  },
  hooks: {
    SessionStart: [
      {
        matcher: '*',
        hooks: [
          {
            type: 'command',
            command: 'node',
            args: ['${PLUGIN_ROOT}/io.minimax.mcode/hooks/scripts/session-start.mjs'],
            timeout: 5,
          },
        ],
      },
    ],
  },
}, null, 2)}\n`, 'utf8');

console.log(`Portable twin written to ${outDir}`);
console.log(`  skills: ${skills.join(', ')}`);
console.log('  manifests: plugin.json, mcp.json, .claude-plugin/plugin.json');
