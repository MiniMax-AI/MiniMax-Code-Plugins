import { spawnSync } from 'node:child_process';
import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { fileURLToPath } from 'node:url';

const skippedDirectories = new Set(['.git', 'node_modules', '.superpowers']);
const nodeTest = /^(?:test|test-.*|.*[._-]test)\.[cm]?[jt]s$/u;
const nodeSource = /\.[cm]?[jt]s$/u;
const extensionNodeSource = /\.[cm]js$/u;
const desktopTest = /\.test\.(?:tsx|ts|jsx|js)$/u;

async function hasManifest(file) {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

export async function discoverNodeTestFiles(rootDir) {
  const files = [];

  async function walk(directory, inTestDirectory, inExtension, inExtensionMetadata, inExtensionHooks) {
    const entries = await readdir(directory, { withFileTypes: true });
    let extensionRoot = false;
    if (!inExtension && entries.some((entry) => entry.name === '.minimax-plugin')) {
      extensionRoot = await hasManifest(path.join(directory, '.minimax-plugin', 'plugin.json'))
        && !(await hasManifest(path.join(directory, 'plugin.json')));
      inExtension = extensionRoot;
    }

    for (const entry of entries) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (skippedDirectories.has(entry.name)) continue;
        if (inExtension && (entry.name === 'dist' || (inExtensionMetadata && entry.name === 'types'))) continue;
        await walk(
          file,
          inTestDirectory || entry.name === 'test',
          inExtension,
          extensionRoot && entry.name === '.minimax-plugin',
          inExtensionHooks || (extensionRoot && entry.name === 'hooks'),
        );
      } else if (entry.isFile()
        && (nodeTest.test(entry.name) || (inTestDirectory && nodeSource.test(entry.name)))) {
        if (inExtension && desktopTest.test(entry.name)) continue;
        if (inExtensionHooks && !extensionNodeSource.test(entry.name)) continue;
        files.push(file);
      }
    }
  }

  await walk(path.resolve(rootDir), false, false, false, false);
  return files.sort();
}

const script = fileURLToPath(import.meta.url);
if (process.argv[1] && await realpath(process.argv[1]) === script) {
  const args = process.argv.slice(2);
  const positional = [];
  let root = path.resolve(path.dirname(script), '..');
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--root') {
      root = args[++index];
      if (!root || root.startsWith('-')) {
        console.error('--root requires a directory.');
        process.exit(2);
      }
    } else if (arg.startsWith('-')) {
      console.error(`Unknown flag: ${arg}`);
      process.exit(2);
    } else {
      positional.push(arg);
    }
  }

  // A runner launched by another test still needs to discover and start its own tests.
  delete process.env.NODE_TEST_CONTEXT;
  if (positional.length) {
    const result = spawnSync(process.execPath, ['--test', ...positional], { stdio: 'inherit' });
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
