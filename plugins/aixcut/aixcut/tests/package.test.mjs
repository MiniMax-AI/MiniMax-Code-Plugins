import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = file => readFileSync(resolve(root, file), 'utf8');

test('all editing workflows are portable and their local references resolve', () => {
  const skills = readdirSync(resolve(root, 'skills'));
  assert.equal(skills.length, 15);
  for (const name of skills) {
    assert.ok(read('skills/' + name + '/SKILL.md').includes('name: ' + name + '\n'));
  }
  for (const file of readdirSync(root, { recursive: true }).filter(f => f.endsWith('.md'))) {
    const text = read(file);
    assert.doesNotMatch(text, /\bcodex\b|plugin-maintenance/i);
    for (const [, link] of text.matchAll(/\]\(([^)# ]+\.md)\)/g)) {
      if (!link.startsWith('https:')) assert.ok(existsSync(resolve(root, dirname(file), link)), file + ' -> ' + link);
    }
  }
});

test('manifest connects only to the public China MCP with host-managed login', () => {
  const config = JSON.parse(read('mcp.json'));
  assert.deepEqual(config, { $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json", mcpServers: { aixcut: { type: 'streamable-http', url: 'https://web.aixcut.cn/mcp' } } });
});

test('invalid plans cannot start editing', () => {
  const result = spawnSync(process.execPath, ['scripts/workflow-host.mjs', 'validate-plan'],
    {cwd: root, input: '{"plan":{}}', encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).ok, false);
});
