import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { validateHostedPluginDirectory } from '../scripts/lib/validation.mjs';

const execFileAsync = promisify(execFile);
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const desktopVerification = /MiniMax Code Desktop[^.]*`extension`[^.]*`test`[^.]*`preview`/u;
const scaffoldHook = /scaffold[^.]*`hooks\/hooks\.json`/iu;
const extensionLayout = [/\.minimax-plugin\/plugin\.json/u, scaffoldHook, /"modules":\s*\["\.\/register\.tsx"\]/u, /omit[^.]*root `plugin\.json`/iu];
const hostedManifest = /hosted Skills and MCP packages require (?:a )?root `plugin\.json`/iu;
const declaredHook = /contained `\*\.json` paths?[^.]*`hooks`/u;
const singleModule = /exactly one[^.]*`modules`[^.]*single relative module path/iu;
const documentationContracts = {
  'README.md': [/npm run create -- <github-owner>\/<plugin-name> --extension/u, /\.minimax-plugin\/plugin\.json/u, /omit[^.]*root `plugin\.json`/iu, /examples\/hello-mcode-extension/u, /runs only in MiniMax Code Desktop/u],
  'README.zh-CN.md': [/--extension/u, /\.minimax-plugin\/plugin\.json/u, /不要[^。]*根目录[^。]*`plugin\.json`/u, /examples\/hello-mcode-extension/u, /只在 MiniMax Code Desktop 中运行/u],
  'CONTRIBUTING.md': [/--extension/u, ...extensionLayout, new RegExp(`For Plugin Extensions, [^.]*${desktopVerification.source}`, 'u'), hostedManifest, /optional companion[^.]*`\.claude-plugin\/plugin\.json`/u],
  'plugins/README.md': [/--extension/u, ...extensionLayout, desktopVerification],
  'docs/plugin-compatibility.md': [hostedManifest, /\.minimax-plugin\/plugin\.json/u, scaffoldHook, declaredHook, singleModule, /omit[^.]*root `plugin\.json`[^.]*shadow/iu, /executes only in MiniMax Code Desktop/u, /## Desktop Plugin Extension package[\s\S]*?MiniMax Code Desktop[^.]*`extension`[^.]*`test`[^.]*`\*\.test\.\{tsx,ts,jsx,js\}`[^.]*`node:test`[^.]*`\.test\.mjs`[^.]*`\.test\.cjs`/u],
  'docs/security-model.md': [/MiniMax Code Desktop[^.]*VM/u, /disclose[^.]*capabilities[^.]*outbound[^.]*`ctx\.http\.fetch`/iu, /`npm run validate`[^.]*static/u, /`npm test`[^.]*`scripts\/run-tests\.mjs`[^.]*Node tests/u, /`\.mjs`[^.]*`\.cjs`[^.]*Desktop VM tests/u, /`extension test`[^.]*`extension preview`[^.]*compilation[^.]*sandbox/u],
  'docs/architecture.md': [/scripts\/lib\/validation\.mjs/u, /scripts\/lib\/minimax-extension\.mjs/u, /Node\.js >= 22\.18\.0/u, /scripts\/run-tests\.mjs/u, /Desktop VM[^.]*\*\.test\.\{tsx,ts,jsx,js\}/u, /runs[^.]*`\.mjs`[^.]*`\.cjs`[^.]*other[^.]*Node tests/u],
  '.github/PULL_REQUEST_TEMPLATE.md': [/^- \[ \].*MiniMax Code Desktop.*`extension`.*`test`.*`preview`/mu, /^- \[ \].*capabilities.*`ctx\.http\.fetch`.*disclosed/mu, scaffoldHook, declaredHook, singleModule],
};

for (const [file, requirements] of Object.entries(documentationContracts)) {
  test(`${file} documents its Plugin Extension contract`, async () => {
    const contents = await readFile(path.join(repositoryRoot, file), 'utf8');
    const missing = requirements.filter((requirement) => !requirement.test(contents));
    assert.equal(missing.length, 0, `Missing Extension coverage: ${missing.join(', ')}`);
  });
}

async function fixture(context) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'minimax-extension-test-'));
  context.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}

function cli(script, cwd, ...args) {
  return execFileAsync(process.execPath, [path.join(repositoryRoot, 'scripts', script), ...args], { cwd, timeout: 15000 });
}

test('Extension scaffold generates a Desktop starter ready for contributor edits', async (context) => {
  const workspace = await fixture(context);
  await cli('create-plugin.mjs', workspace, 'alice/status-counter', '--extension');
  const root = path.join(workspace, 'plugins/alice/status-counter');
  const contract = { owner: 'alice', pluginName: 'status-counter' };
  const manifest = '.minimax-plugin/plugin.json';
  for (const file of [manifest, 'hooks/hooks.json', 'hooks/state.ts', 'hooks/register.tsx',
    'hooks/register.test.tsx', 'README.md', 'LICENSE']) {
    assert.ok((await readFile(path.join(root, file))).length, file);
  }
  const png = await readFile(path.join(root, 'icon.png'));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  for (const chunk of ['IHDR', 'IDAT', 'IEND']) assert.ok(png.includes(chunk));
  await assert.rejects(readFile(path.join(root, 'plugin.json')), { code: 'ENOENT' });
  for (const file of [manifest, 'README.md']) {
    await assert.rejects(validateHostedPluginDirectory(root, contract), (error) =>
      error.message.includes(file.split('/').join(path.sep)) && /replace every TODO/u.test(error.message));
    const target = path.join(root, file);
    await writeFile(target, (await readFile(target, 'utf8')).replaceAll('TODO:', 'Starter:'));
  }
  assert.equal((await validateHostedPluginDirectory(root, contract)).id, 'alice/status-counter');
  assert.match((await cli('validate.mjs', workspace, '--root', workspace)).stdout, /OK   plugin alice\/status-counter/u);
  await cli('create-plugin.mjs', workspace, '--extension', 'alice/other-ext');
  assert.equal(JSON.parse(await readFile(path.join(workspace, 'plugins/alice/other-ext', manifest))).name, 'other-ext');
  await assert.rejects(cli('create-plugin.mjs', workspace, '--extension', 'alice/status-counter'), /already exists/u);
});

test('Extension scaffold rejects invalid names and unknown flags', async (context) => {
  const workspace = await fixture(context);
  for (const name of ['alice/0-digit', 'alice/bad_underscore']) {
    await assert.rejects(cli('create-plugin.mjs', workspace, '--extension', name), /Plugin path must be/u);
  }
  await assert.rejects(cli('create-plugin.mjs', workspace, 'alice/valid-name', '--extension', '--bogus'), /unknown.*--bogus/iu);
});

test('targeted runner discovers Node tests and isolates Desktop tests', async (context) => {
  const workspace = await fixture(context);
  const extension = 'plugins/bob/ext';
  const passing = (name) => `import test from 'node:test'; test('${name}', () => {});\n`;
  const files = {
    'test/repo-helper-check.mjs': passing('repo helper'),
    'plugins/alice/portable/test/portable-check.mjs': passing('portable helper'),
    [`${extension}/.minimax-plugin/plugin.json`]: '{}',
    [`${extension}/hooks/themes.ts`]: 'export const theme: string = "light";',
    [`${extension}/tests/sync.test.mjs`]: `import { theme } from '../hooks/themes.ts'; if (theme !== 'light') throw new Error(theme);\n${passing('extension sync')}`,
    [`${extension}/tests/server.test.mjs`]: passing('extension server'),
  };
  for (const relativePath of ['hooks/register.test.tsx', 'hooks/helper.test.ts', 'hooks/view.test.jsx',
    'hooks/nested/test-register.mts', 'hooks/register_test.cts', 'tests/register.test.js']) {
    files[`${extension}/${relativePath}`] = "import '@minimax/mcode-plugin-extension/testing';";
  }
  for (const relativePath of ['dist/test.mjs', '.minimax-plugin/types/test.mjs', 'node_modules/test.mjs']) {
    files[`${extension}/${relativePath}`] = "throw new Error('must be skipped');";
  }
  for (const [relativePath, contents] of Object.entries(files)) {
    const file = path.join(workspace, relativePath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
  const { stdout } = await cli('run-tests.mjs', workspace, '--root', workspace);
  for (const name of ['repo helper', 'portable helper', 'extension sync', 'extension server']) {
    assert.ok(stdout.includes(name), stdout);
  }
  const empty = await fixture(context);
  await writeFile(path.join(workspace, 'test.mjs'), "throw new Error('wrong root');");
  assert.equal((await cli('run-tests.mjs', workspace, '--root', empty)).stdout, '');
});

test('Extension discovery matches native Node for hidden entries and nested dist', async (context) => {
  const workspace = await fixture(context);
  const files = {
    '.minimax-plugin/plugin.json': '{}',
    'hooks/nested/dist/legacy.test.cjs': "console.log('nested dist ran');",
    '.hidden/helper.test.mjs': "console.log('hidden directory ran');",
    'test/.helper.test.mjs': "console.log('hidden file ran');",
  };
  for (const [relativePath, contents] of Object.entries(files)) {
    const file = path.join(workspace, relativePath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
  const options = { cwd: workspace, env: { ...process.env } };
  delete options.env.NODE_TEST_CONTEXT;
  const native = await execFileAsync(process.execPath, ['--test'], options);
  const targeted = await cli('run-tests.mjs', workspace, '--root', workspace);
  for (const { stdout } of [native, targeted]) {
    assert.match(stdout, /nested dist ran/u);
    assert.doesNotMatch(stdout, /hidden (?:directory|file) ran/u);
  }
});

test('Extension scaffold keeps the example license verbatim', async (context) => {
  const workspace = await fixture(context);
  await cli('create-plugin.mjs', workspace, '--extension', 'alice/license-check');
  const license = await readFile(path.join(workspace, 'plugins/alice/license-check/LICENSE'), 'utf8');
  assert.match(license, /Apache License\s+Version 2\.0/u);
  assert.equal(license, await readFile(path.join(repositoryRoot, 'examples/hello-mcode-extension/LICENSE'), 'utf8'));
  assert.equal(license, await readFile(path.join(repositoryRoot, 'LICENSE'), 'utf8'));
});

test('Extension scaffold rejects unknown short flags', async (context) => {
  const workspace = await fixture(context);
  await assert.rejects(cli('create-plugin.mjs', workspace, 'alice/flag-check', '--extension', '-q'), /Unknown flag: -q/u);
});

test('targeted runner rejects unknown short flags', async (context) => {
  const workspace = await fixture(context);
  await assert.rejects(cli('run-tests.mjs', workspace, '-q'), { code: 2, stderr: 'Unknown flag: -q\n' });
});

test('targeted runner skips a custom Desktop module and its TypeScript helpers', async (context) => {
  const workspace = await fixture(context);
  const files = {
    '.minimax-plugin/plugin.json': '{"hooks":["test/hooks.json"]}',
    'test/hooks.json': '{"modules":["./register.ts"]}',
    'test/register.ts': "import '@minimax/mcode-plugin-extension';",
    'test/helper.ts': "throw new Error('Desktop helper ran');",
    'test/unit.test.mjs': "console.log('custom Node test ran');",
    'other/test-outside.js': "console.log('outside Node test ran');",
  };
  for (const [relativePath, contents] of Object.entries(files)) {
    const file = path.join(workspace, relativePath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
  const { stdout } = await cli('run-tests.mjs', workspace, '--root', workspace);
  assert.match(stdout, /custom Node test ran/u);
  assert.match(stdout, /outside Node test ran/u);
});

test('targeted runner preserves eligible Node tests beside a root-level Desktop module', async (context) => {
  const workspace = await fixture(context);
  await mkdir(path.join(workspace, '.minimax-plugin'));
  await mkdir(path.join(workspace, 'tests'));
  await writeFile(path.join(workspace, '.minimax-plugin/plugin.json'), '{"hooks":["hooks.json"]}');
  await writeFile(path.join(workspace, 'hooks.json'), '{"modules":["./register.tsx"]}');
  await writeFile(path.join(workspace, 'register.tsx'), "throw new Error('Desktop entry ran');");
  await writeFile(path.join(workspace, 'tests/test-parser.js'), "console.log('parser test ran');");
  const { stdout } = await cli('run-tests.mjs', workspace, '--root', workspace);
  assert.match(stdout, /parser test ran/u);
});

test('targeted runner rejects reporter options without explicit files', async (context) => {
  const workspace = await fixture(context);
  await writeFile(path.join(workspace, 'test.mjs'), "throw new Error('unexpected native discovery');");
  for (const args of [['--test-reporter=spec'], ['--test-reporter', 'spec']]) {
    await assert.rejects(cli('run-tests.mjs', workspace, ...args), {
      code: 2, stdout: '', stderr: `Unknown flag: ${args[0]}\n`,
    });
  }
});

test('targeted runner forwards a native test filter with an explicit file', async (context) => {
  const workspace = await fixture(context);
  await writeFile(path.join(workspace, 'one.test.mjs'), `import test from 'node:test';
test('target', () => console.log('target ran'));
test('other', () => { throw new Error('filter did not apply'); });`);
  for (const args of [['--test-name-pattern=target'], ['--test-name-pattern', 'target']]) {
    const { stdout } = await cli('run-tests.mjs', workspace, ...args, 'one.test.mjs');
    assert.match(stdout, /target ran/u);
  }
});

for (const args of [
  ['--test-coverage-include', '*.js'], ['--test-coverage-include=*.js'],
  ['--test-coverage-lines', '90'], ['--test-coverage-lines=90'],
  ['--unlisted-flag', 'value'], ['--'], [''], ['--', ''],
]) {
  test(`targeted runner rejects ${JSON.stringify(args)} without explicit files`, async (context) => {
    const workspace = await fixture(context);
    await writeFile(path.join(workspace, 'test.mjs'), "throw new Error('unexpected native discovery');");
    await assert.rejects(cli('run-tests.mjs', workspace, ...args), { code: 2, stdout: '' });
  });
}

test('targeted runner forwards an unlisted Node option before --', async (context) => {
  const workspace = await fixture(context);
  await writeFile(path.join(workspace, 'test.mjs'), "throw new Error('unexpected native discovery');");
  await writeFile(path.join(workspace, 'one.test.mjs'), "console.log('explicit test ran');");
  const { stdout } = await cli('run-tests.mjs', workspace, '--experimental-vm-modules', '--', 'one.test.mjs');
  assert.match(stdout, /explicit test ran/u);
});

test('targeted runner forwards relative positional files from a bracketed cwd', async (context) => {
  const workspace = path.join(await fixture(context), '[bracketed]');
  await mkdir(workspace);
  await writeFile(path.join(workspace, 'one.test.mjs'), "throw new Error('explicit bracketed test ran');");
  await assert.rejects(cli('run-tests.mjs', workspace, 'one.test.mjs'), { code: 1, stdout: /explicit bracketed test ran/u });
});

test('targeted discovery runs eligible JavaScript and TypeScript inside Extension tests', async (context) => {
  const workspace = await fixture(context);
  const extension = path.join(workspace, 'plugins/bob/ext');
  await mkdir(path.join(extension, '.minimax-plugin'), { recursive: true });
  await mkdir(path.join(extension, 'tests'));
  await writeFile(path.join(extension, '.minimax-plugin/plugin.json'), '{}');
  await writeFile(path.join(extension, 'tests/test-parser.js'), "throw new Error('ordinary discovery failure');");
  await writeFile(path.join(extension, 'tests/helper.test.mts'), "console.log('typed Extension test ran');");
  await assert.rejects(cli('run-tests.mjs', workspace, '--root', workspace), {
    code: 1,
    stdout: /(?=[\s\S]*ordinary discovery failure)(?=[\s\S]*typed Extension test ran)/u,
  });
});

test('targeted discovery exits successfully for a failing TODO test', async (context) => {
  const workspace = await fixture(context);
  await writeFile(path.join(workspace, 'todo.test.mjs'), `import test from 'node:test';
test('expected TODO failure', { todo: true }, () => { throw new Error('expected'); });`);
  const { stdout } = await cli('run-tests.mjs', workspace, '--root', workspace);
  assert.match(stdout, /expected TODO failure/u);
});

test('targeted runner validates flags and forwards exact positional files and status', async (context) => {
  const workspace = await fixture(context);
  for (const args of [['--bogus-flag'], ['--root'], ['--root', '--bogus-flag']]) {
    await assert.rejects(cli('run-tests.mjs', workspace, ...args), { code: 2 });
  }
  await writeFile(path.join(workspace, 'one.mjs'), "console.log('first explicit file');");
  await writeFile(path.join(workspace, 'two.mjs'), "throw new Error('second explicit file');");
  await writeFile(path.join(workspace, 'test.mjs'), "throw new Error('unexpected discovery');");
  await assert.rejects(cli('run-tests.mjs', workspace, 'one.mjs', 'two.mjs'), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stdout, /first explicit file/u);
    assert.match(error.stdout, /second explicit file/u);
    assert.doesNotMatch(error.stdout, /unexpected discovery/u);
    return true;
  });
});

test('repository test discovery covers existing Node tests and skips private and Desktop tests', async () => {
  const { discoverNodeTestFiles } = await import('../scripts/run-tests.mjs');
  const files = await discoverNodeTestFiles(repositoryRoot);
  assert.ok(files.filter((file) => file.endsWith('.mjs')).length >= 90);
  assert.deepEqual(files, [...files].sort());
  for (const file of files) {
    const relativePath = path.relative(repositoryRoot, file);
    assert.ok(!relativePath.split(path.sep).includes('.superpowers'), relativePath);
    assert.ok(!relativePath.startsWith(path.join('examples', 'hello-mcode-extension', 'hooks') + path.sep), relativePath);
  }
});

test('contributor can scaffold a hosted Skill plugin with one command', async (context) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'minimax-code-plugins-'));
  context.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(workspace, { recursive: true, force: true });
  });

  const { stdout } = await execFileAsync(
    process.execPath,
    [path.join(repositoryRoot, 'scripts', 'create-plugin.mjs'), 'alice/hello-world'],
    { cwd: workspace },
  );

  const pluginRoot = path.join(workspace, 'plugins', 'alice', 'hello-world');
  const manifest = JSON.parse(await readFile(path.join(pluginRoot, 'plugin.json'), 'utf8'));
  const readme = await readFile(path.join(pluginRoot, 'README.md'), 'utf8');
  const license = await readFile(path.join(pluginRoot, 'LICENSE'), 'utf8');
  const skill = await readFile(path.join(pluginRoot, 'skills', 'hello-world', 'SKILL.md'), 'utf8');

  assert.equal(manifest.name, 'hello-world');
  assert.equal(manifest.license, 'Apache-2.0');
  assert.match(readme, /# Hello World/u);
  assert.match(license, /Apache License/u);
  assert.match(skill, /^---\nname: hello-world\n/mu);
  // Cross-platform: `create-plugin.mjs:45` prints `path.relative(cwd, dest)`,
  // which is platform-native (`\` on Windows, `/` on POSIX). A POSIX-only
  // regex would fail on Windows CI. Round-8 fix (amszuidas on PR #5):
  // accept either separator by testing the path with `path.join` and
  // string `.includes`. The plugin itself is at the same workspace-relative
  // location on every platform; only the printed separator changes.
  const expectedScaffoldPath = path.join('plugins', 'alice', 'hello-world');
  assert.ok(
    stdout.includes(expectedScaffoldPath),
    `stdout should mention ${JSON.stringify(expectedScaffoldPath)} (got: ${JSON.stringify(stdout)})`,
  );
});

test('hosted Plugin is valid when its package and contribution docs are complete', async (context) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'minimax-code-plugin-validation-'));
  context.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(workspace, { recursive: true, force: true });
  });
  const pluginRoot = path.join(workspace, 'plugins', 'alice', 'hello-world');
  await mkdir(path.join(pluginRoot, 'skills', 'hello-world'), { recursive: true });
  await Promise.all([
    writeFile(path.join(pluginRoot, 'plugin.json'), `${JSON.stringify({
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'hello-world',
      version: '1.0.0',
      description: 'Greets MiniMax Code users with a reusable Skill.',
      license: 'Apache-2.0',
    })}\n`),
    writeFile(path.join(pluginRoot, 'README.md'), '# Hello World\n\nUse the Skill to greet a user.\n'),
    writeFile(path.join(pluginRoot, 'LICENSE'), 'Apache License\nVersion 2.0\n'),
    writeFile(path.join(pluginRoot, 'skills', 'hello-world', 'SKILL.md'), '---\nname: hello-world\ndescription: Greet the user when they ask MiniMax Code to say hello.\n---\n\n# Instructions\n\nRespond with a friendly greeting.\n'),
  ]);

  const result = await validateHostedPluginDirectory(pluginRoot, {
    owner: 'alice',
    pluginName: 'hello-world',
  });

  assert.equal(result.id, 'alice/hello-world');
  assert.deepEqual(result.skills, ['hello-world']);
});

test('scaffold stays review-incomplete until contributor replaces every TODO', async (context) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'minimax-code-plugin-todo-'));
  context.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(workspace, { recursive: true, force: true });
  });
  await execFileAsync(
    process.execPath,
    [path.join(repositoryRoot, 'scripts', 'create-plugin.mjs'), 'alice/hello-world'],
    { cwd: workspace },
  );

  await assert.rejects(
    validateHostedPluginDirectory(path.join(workspace, 'plugins', 'alice', 'hello-world'), {
      owner: 'alice',
      pluginName: 'hello-world',
    }),
    /replace every TODO/u,
  );
});

test('repository check discovers hosted Plugins by owner and directory name', async (context) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'minimax-code-plugin-repository-'));
  context.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(workspace, { recursive: true, force: true });
  });
  await execFileAsync(
    process.execPath,
    [path.join(repositoryRoot, 'scripts', 'create-plugin.mjs'), 'alice/hello-world'],
    { cwd: workspace },
  );
  const pluginRoot = path.join(workspace, 'plugins', 'alice', 'hello-world');
  const manifest = JSON.parse(await readFile(path.join(pluginRoot, 'plugin.json'), 'utf8'));
  manifest.description = 'Greets MiniMax Code users with a reusable Skill.';
  await Promise.all([
    writeFile(path.join(pluginRoot, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`),
    writeFile(path.join(pluginRoot, 'README.md'), '# Hello World\n\nAsk MiniMax Code for a friendly greeting.\n'),
    writeFile(path.join(pluginRoot, 'skills', 'hello-world', 'SKILL.md'), '---\nname: hello-world\ndescription: Greet the user when they ask MiniMax Code to say hello.\n---\n\n# Instructions\n\nRespond with a friendly greeting.\n'),
  ]);

  const { stdout } = await execFileAsync(
    process.execPath,
    [path.join(repositoryRoot, 'scripts', 'validate.mjs'), '--root', workspace],
    { cwd: workspace },
  );

  assert.match(stdout, /OK   plugin alice\/hello-world/u);
  assert.match(stdout, /Validated 1 hosted Plugin/u);
});

test('hosted Plugin rejects symlinks that can escape its package root', async (context) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'minimax-code-plugin-symlink-'));
  context.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(workspace, { recursive: true, force: true });
  });
  const pluginRoot = path.join(workspace, 'plugins', 'alice', 'hello-world');
  await mkdir(path.join(pluginRoot, 'skills', 'hello-world'), { recursive: true });
  await Promise.all([
    writeFile(path.join(workspace, 'outside.md'), '# Outside\n'),
    writeFile(path.join(pluginRoot, 'plugin.json'), `${JSON.stringify({
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'hello-world',
      description: 'Greets MiniMax Code users with a reusable Skill.',
      license: 'Apache-2.0',
    })}\n`),
    writeFile(path.join(pluginRoot, 'LICENSE'), 'Apache License\nVersion 2.0\n'),
    writeFile(path.join(pluginRoot, 'skills', 'hello-world', 'SKILL.md'), '---\nname: hello-world\ndescription: Greet the user when they ask MiniMax Code to say hello.\n---\n\n# Instructions\n\nRespond with a friendly greeting.\n'),
    symlink(path.join(workspace, 'outside.md'), path.join(pluginRoot, 'README.md')),
  ]);

  await assert.rejects(
    validateHostedPluginDirectory(pluginRoot, { owner: 'alice', pluginName: 'hello-world' }),
    /symlinks are not allowed/u,
  );
});

test('scaffold refuses to populate an existing Plugin directory', async (context) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'minimax-code-plugin-existing-'));
  context.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(workspace, { recursive: true, force: true });
  });
  const destination = path.join(workspace, 'plugins', 'alice', 'hello-world');
  await mkdir(destination, { recursive: true });

  await assert.rejects(
    execFileAsync(
      process.execPath,
      [path.join(repositoryRoot, 'scripts', 'create-plugin.mjs'), 'alice/hello-world'],
      { cwd: workspace },
    ),
    /already exists/u,
  );
  await assert.rejects(readFile(path.join(destination, 'plugin.json'), 'utf8'), /ENOENT/u);
});

test('scaffold rejects paths that cannot identify a GitHub owner and portable Plugin', async (context) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'minimax-code-plugin-path-'));
  context.after(async () => {
    const { rm } = await import('node:fs/promises');
    await rm(workspace, { recursive: true, force: true });
  });

  for (const contribution of ['alice-/hello', 'alice--dev/hello', 'alice/Hello', 'alice/hello--world']) {
    await assert.rejects(
      execFileAsync(
        process.execPath,
        [path.join(repositoryRoot, 'scripts', 'create-plugin.mjs'), contribution],
        { cwd: workspace },
      ),
      /must be <github-owner>\/<lowercase-plugin-name>/u,
    );
  }
});
