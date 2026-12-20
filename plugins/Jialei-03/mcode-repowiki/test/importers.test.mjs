// wiki_locate lists who really imports a symbol: through package entries and re-exports, with the
// import line, and without the files that merely contain the same word.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { executeTool } from '../server/main.mjs';

function write(root, rel, text) {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

test('importers are resolved through package entries and re-exports; same-named words are left out', async () => {
  const repo = mkdtempSync(path.join(os.tmpdir(), 'repowiki-importers-'));
  try {
    write(repo, 'package.json', JSON.stringify({ name: 'mono', private: true, workspaces: ['packages/*'] }));
    write(repo, 'packages/schema/package.json', JSON.stringify({
      name: '@acme/schema',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
      scripts: { test: 'vitest --run' },
    }));
    write(repo, 'packages/schema/src/builders.ts', 'export type Schema = { type: string };\nexport function str(): Schema {\n  return { type: "string" };\n}\n');
    write(repo, 'packages/schema/src/index.ts', 'export {\n  str,\n  type Schema,\n} from "./builders.ts";\n');
    write(repo, 'packages/schema/test/builders.test.ts', 'import { str } from "../src/index.ts";\nstr();\n');
    // Another package uses it through the package name, and re-exports it under its own entry.
    write(repo, 'packages/chord/package.json', JSON.stringify({ name: '@acme/chord', main: './src/index.ts' }));
    write(repo, 'packages/chord/src/contracts.ts', 'import type { Schema } from "@acme/schema";\nexport type { Schema } from "@acme/schema";\nexport const c = (s: Schema) => s;\n');
    write(repo, 'packages/chord/src/index.ts', 'export * from "./contracts.ts";\n');
    write(repo, 'packages/chord/src/store.ts', 'import { type Schema } from "./index.ts";\nexport const keep: Schema[] = [];\n');
    write(repo, 'apps/web/main.ts', 'import type { Schema } from "@acme/chord";\nexport const s: Schema = { type: "x" };\n');
    // Same word, unrelated: a local type and a string.
    write(repo, 'packages/telemetry/src/metrics.ts', 'type MetricsOf<Schema> = Schema;\nexport const note = "JSON Schema";\n');
    execFileSync('git', ['-C', repo, 'init', '-q']);
    execFileSync('git', ['-C', repo, 'add', '-A']);

    const out = await executeTool('wiki_locate', { repo_path: repo, file: 'packages/schema/src/builders.ts', symbol: 'Schema' });
    assert.match(out, /Who imports `Schema`: 5 files/u);
    assert.match(out, /`packages\/schema\/src\/index\.ts:L3` \[re-export\]/u);
    assert.match(out, /Re-exported by .*`packages\/schema\/src\/index\.ts:L3` \(= `@acme\/schema`\)/u);
    assert.match(out, /`packages\/chord\/src\/contracts\.ts:L1` \[re-export\] ← `@acme\/schema`/u);
    assert.match(out, /`apps\/web\/main\.ts:L1` through `packages\/chord` ← `@acme\/chord`/u);
    assert.match(out, /`packages\/chord\/src\/store\.ts:L1`/u);
    assert.doesNotMatch(out, /- `packages\/telemetry/u);
    assert.match(out, /Not listed: 1 other files contain the word `Schema`/u);
    assert.match(out, /\*\*Package\*\*: `@acme\/schema` \(`packages\/schema\/`\).*`test`: `vitest --run`/u);

    // The test file imports `str` through the package entry by a relative path.
    const strOut = await executeTool('wiki_locate', { repo_path: repo, file: 'packages/schema/src/builders.ts', symbol: 'str' });
    assert.match(strOut, /`packages\/schema\/test\/builders\.test\.ts:L1` \[test\] ← `\.\.\/src\/index\.ts`: str/u);

    // Without a symbol: everything importing anything the file exports.
    const fileOut = await executeTool('wiki_locate', { repo_path: repo, file: 'packages/schema/src/builders.ts' });
    assert.match(fileOut, /Who imports this file: 6 files in 3 packages/u);

    // A folder plus a symbol: the declaring file is found first (not the barrel that lists it).
    const folderSym = await executeTool('wiki_locate', { repo_path: repo, file: 'packages/schema', symbol: 'Schema' });
    assert.match(folderSym, /Symbol Body: `Schema` \(`packages\/schema\/src\/builders\.ts:L1-L1`\)/u);

    // A folder: package, entry and files with their symbols.
    const dirOut = await executeTool('wiki_locate', { repo_path: repo, file: 'packages/schema' });
    assert.match(dirOut, /\*\*Entry\*\*: `@acme\/schema` → `packages\/schema\/src\/index\.ts`/u);
    assert.match(dirOut, /`packages\/schema\/src\/builders\.ts`: Schema, str/u);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
