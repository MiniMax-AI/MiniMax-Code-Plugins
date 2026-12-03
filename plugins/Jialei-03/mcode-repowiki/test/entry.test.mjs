// The MCP server must start no matter where the plugin is installed: a Windows drive path
// or a folder with spaces used to fail the "am I the entry script" check, so it exited silently.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('MCP server starts from a folder whose path contains spaces', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'repowiki entry '));
  try {
    const copy = path.join(dir, 'my plugins', 'mcode-repowiki');
    cpSync(path.join(pluginRoot, 'server'), path.join(copy, 'server'), { recursive: true });
    cpSync(path.join(pluginRoot, 'package.json'), path.join(copy, 'package.json'));
    const child = spawn(process.execPath, [path.join(copy, 'server', 'main.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] });
    const reply = await new Promise((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (d) => {
        out += d;
        if (out.includes('\n')) resolve(out.split('\n')[0]);
      });
      child.on('exit', (code) => reject(new Error(`server exited with code ${code} before answering`)));
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })}\n`);
    });
    child.kill();
    assert.equal(JSON.parse(reply).result.serverInfo.name, 'mcode-repowiki');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
