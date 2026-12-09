import { spawnSync } from 'node:child_process';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { isExtensionRelativePath, isWithin } from './lib/minimax-extension.mjs';

const nodeTest = /^(?:test|test-.*|.*[._-]test)\.[cm]?[jt]s$/u;
const nodeSource = /\.[cm]?[jt]s$/u;
const extensionNodeSource = /\.[cm]js$/u;
const desktopTest = /\.test\.(?:tsx|ts|jsx|js)$/u;
const KNOWN_NODE_TEST_OPTIONS = {
  ...Object.fromEntries([
    'test-name-pattern', 'test-skip-pattern', 'test-reporter', 'test-reporter-destination',
    'test-concurrency', 'test-timeout', 'test-shard', 'test-global-setup', 'test-isolation',
    'test-rerun-failures', 'test-coverage-include', 'test-coverage-exclude',
    'test-coverage-branches', 'test-coverage-functions', 'test-coverage-lines',
    'import', 'loader', 'experimental-loader', 'env-file', 'env-file-if-exists',
    'input-type', 'watch-path', 'redirect-warnings',
  ].map((name) => [name, { type: 'string', multiple: true }])),
  ...Object.fromEntries([
    'test-only', 'test-force-exit', 'test-update-snapshots', 'experimental-test-coverage',
    'experimental-test-module-mocks', 'experimental-test-snapshots', 'watch',
    'watch-preserve-output', 'no-warnings', 'trace-warnings', 'expose-gc',
    'preserve-symlinks', 'preserve-symlinks-main',
  ].map((name) => [name, { type: 'boolean', multiple: true }])),
  conditions: { type: 'string', multiple: true, short: 'C' },
  require: { type: 'string', multiple: true, short: 'r' },
};

async function hasManifest(file) {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

async function readDiscoveryDocument(root, file) {
  try {
    const actual = await realpath(file);
    if (isWithin(root, actual)) return JSON.parse(await readFile(actual, 'utf8'));
  } catch (error) {
    if (!(error instanceof SyntaxError) && !['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) throw error;
  }
}

async function discoverExtensionModule(directory, manifestPath) {
  const root = await realpath(directory);
  const manifest = await readDiscoveryDocument(root, manifestPath);
  if (!Array.isArray(manifest?.hooks)) return;
  for (const hook of manifest.hooks) {
    if (!isExtensionRelativePath(hook)) continue;
    const file = path.resolve(directory, hook);
    if (!isWithin(directory, file)) continue;
    const doc = await readDiscoveryDocument(root, file);
    if (!Array.isArray(doc?.modules) || doc.modules.length !== 1 || !isExtensionRelativePath(doc.modules[0])) continue;
    const target = path.resolve(path.dirname(file), doc.modules[0]);
    if (target !== directory && isWithin(directory, target)) return target;
  }
}

export async function discoverNodeTestFiles(rootDir) {
  const files = [];

  async function walk(directory, inTestDirectory, extension) {
    const entries = await readdir(directory, { withFileTypes: true });
    let extensionRoot = false;
    if (!extension && entries.some((entry) => entry.name === '.minimax-plugin')) {
      const manifest = path.join(directory, '.minimax-plugin', 'plugin.json');
      extensionRoot = await hasManifest(manifest)
        && !(await hasManifest(path.join(directory, 'plugin.json')));
      if (extensionRoot) {
        const moduleFile = await discoverExtensionModule(directory, manifest);
        extension = { moduleFile, sourceDirs: [path.join(directory, 'hooks')] };
        if (moduleFile && path.dirname(moduleFile) !== directory) extension.sourceDirs.push(path.dirname(moduleFile));
      }
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || (extensionRoot && entry.name === 'dist')) continue;
        await walk(
          file,
          inTestDirectory || entry.name === 'test',
          extension,
        );
      } else if (entry.isFile()
        && (nodeTest.test(entry.name) || (inTestDirectory && nodeSource.test(entry.name)))) {
        if (extension && (file === extension.moduleFile || desktopTest.test(entry.name))) continue;
        if (extension && !extensionNodeSource.test(entry.name)
          && extension.sourceDirs.some((sourceDir) => isWithin(sourceDir, file))) continue;
        files.push(file);
      }
    }
  }

  await walk(path.resolve(rootDir), false);
  return files.sort();
}

const script = fileURLToPath(import.meta.url);
if (process.argv[1] && await realpath(process.argv[1]) === script) {
  const args = process.argv.slice(2);
  let root = path.resolve(path.dirname(script), '..');
  const separator = args.indexOf('--');
  const options = separator === -1 ? args : args.slice(0, separator);
  const rootIndex = options.indexOf('--root');
  if (rootIndex !== -1) {
    root = args[rootIndex + 1];
    if (!root || root.startsWith('-')) {
      console.error('--root requires a directory.');
      process.exit(2);
    }
    const extra = args.find((_, index) => index !== rootIndex && index !== rootIndex + 1);
    if (extra !== undefined) {
      console.error(extra.startsWith('-') ? `Unknown flag: ${extra}` : '--root cannot be combined with positional files.');
      process.exit(2);
    }
  } else if (args.length) {
    let positionals;
    if (separator !== -1) {
      positionals = args.slice(separator + 1);
    } else {
      try {
        ({ positionals } = parseArgs({ args, strict: true, allowPositionals: true, options: KNOWN_NODE_TEST_OPTIONS }));
      } catch {
        const flag = args.find((arg) => arg.startsWith('-')) ?? args[0];
        console.error(`Unknown flag: ${flag}`);
        process.exit(2);
      }
    }
    if (!positionals.length || positionals.some((file) => !file.trim())) {
      console.error(separator !== -1 ? 'Expected at least one non-empty test file after --.' : `Unknown flag: ${args[0]}`);
      process.exit(2);
    }
  }

  // A runner launched by another test still needs to discover and start its own tests.
  delete process.env.NODE_TEST_CONTEXT;
  if (rootIndex === -1 && args.length) {
    const result = spawnSync(process.execPath, ['--test', ...args], { stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } else {
    const files = await discoverNodeTestFiles(root);
    if (files.length) {
      const tests = run({ files });
      tests.on('test:summary', (data) => {
        if (!data.file && !data.success) process.exitCode = 1;
      });
      const onError = (error) => {
        console.error(error);
        process.exitCode = 1;
      };
      tests.on('error', onError);
      tests.compose(spec).on('error', onError).pipe(process.stdout);
    }
  }
}
