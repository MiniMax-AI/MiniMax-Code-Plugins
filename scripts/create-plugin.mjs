import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EXTENSION_PLUGIN_NAME } from './lib/validation.mjs';

const OWNER_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/u;
const PORTABLE_NAME = /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/u;
const args = process.argv.slice(2);
let contribution;
let extension = false;
let root = process.cwd();
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--extension') {
    extension = true;
  } else if (arg === '--root') {
    root = args[++index];
    if (!root || root.startsWith('-')) throw new Error('--root requires a directory.');
  } else if (arg.startsWith('--')) {
    throw new Error(`Unknown flag: ${arg}`);
  } else if (contribution) {
    throw new Error(`Unexpected argument: ${arg}`);
  } else {
    contribution = arg;
  }
}
if (!contribution) {
  console.error('Usage: npm run create -- <github-owner>/<plugin-name> [--extension] [--root <dir>]');
  process.exit(2);
}

const [owner, pluginName, ...extra] = contribution.split('/');
const namePattern = extension ? EXTENSION_PLUGIN_NAME : PORTABLE_NAME;
if (!pluginName || extra.length || !OWNER_NAME.test(owner) || !namePattern.test(pluginName) || pluginName.length > 64) {
  throw new Error('Plugin path must be <github-owner>/<lowercase-plugin-name>.');
}

const title = pluginName.split(/[.-]/u).map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(' ');
const destination = path.resolve(root, 'plugins', owner, pluginName);
const skillRoot = path.join(destination, 'skills', pluginName);
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await mkdir(path.dirname(destination), { recursive: true });
try {
  await mkdir(destination);
} catch (error) {
  if (error.code === 'EEXIST') throw new Error(`${path.relative(process.cwd(), destination)} already exists.`);
  throw error;
}
if (extension) {
  const example = path.join(repositoryRoot, 'examples', 'hello-mcode-extension');
  const manifestPath = '.minimax-plugin/plugin.json';
  const manifest = JSON.parse(await readFile(path.join(example, manifestPath), 'utf8'));
  await Promise.all(['.minimax-plugin', 'hooks'].map((dir) => mkdir(path.join(destination, dir))));
  await Promise.all([
    write(manifestPath, `${JSON.stringify({
      ...manifest,
      name: pluginName,
      displayName: title,
      description: 'TODO: Describe what this MiniMax Code Desktop Extension adds.',
      author: owner,
    }, null, 2)}\n`),
    write('README.md', `# ${title}\n\nTODO: Describe this Extension and how to try it.\n\n## Requirements\n\n- MiniMax Code Desktop with Plugin Extension support.\n`),
    ...['hooks/hooks.json', 'hooks/state.ts', 'hooks/register.tsx', 'hooks/register.test.tsx', 'icon.png', 'LICENSE']
      .map(async (file) => {
        const contents = await readFile(path.join(example, file));
        await write(file, file === 'LICENSE' ? contents.toString('utf8').replace('MiniMax Code contributors', owner) : contents);
      }),
  ]);
} else {
  await mkdir(skillRoot, { recursive: true });
  await Promise.all([
    write('plugin.json', `${JSON.stringify({
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: pluginName,
      version: '0.1.0',
      description: `TODO: Describe what ${title} helps MiniMax Code users accomplish.`,
      author: { name: owner, url: `https://github.com/${owner}` },
      license: 'Apache-2.0',
      keywords: ['minimax-code', 'plugin'],
    }, null, 2)}\n`),
    write('README.md', `# ${title}\n\n> TODO: Explain the user problem this Plugin solves.\n\n## Try it\n\n\`\`\`text\nTODO: Add an example prompt.\n\`\`\`\n\n## Requirements\n\n- None.\n\n## Data and network\n\n- No network access.\n- No credentials required.\n`),
    write('LICENSE', await readFile(path.join(repositoryRoot, 'LICENSE'), 'utf8')),
    write(path.join('skills', pluginName, 'SKILL.md'), `---\nname: ${pluginName}\ndescription: TODO Describe what this Skill does and when MiniMax Code should use it.\n---\n\n# ${title}\n\nTODO: Add clear, executable instructions for the agent.\n`),
  ]);
}

console.log(`Created ${path.relative(process.cwd(), destination)}`);
console.log('Next: replace TODOs, run npm run check, then open a pull request.');

function write(relativePath, contents) {
  return writeFile(path.join(destination, relativePath), contents, { flag: 'wx' });
}
