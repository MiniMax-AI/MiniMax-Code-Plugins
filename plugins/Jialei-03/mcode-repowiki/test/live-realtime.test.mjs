import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { startLiveWikiServer } from '../server/live-server.mjs';
import { executeTool } from '../server/main.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'server', 'cli.mjs');

function collectNextSseEvent(url, expectedEvent, onConnected, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      req.destroy();
      reject(new Error(`Timed out waiting for SSE event "${expectedEvent}"`));
    }, timeoutMs);

    const req = http.get(`${url}/api/events`, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buf += chunk;
        const frames = buf.split('\n\n');
        buf = frames.pop() || '';
        for (const frame of frames) {
          const evLine = frame.split('\n').find((l) => l.startsWith('event: '));
          const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
          if (!evLine || !dataLine) continue;
          const evName = evLine.slice(7).trim();
          const payload = JSON.parse(dataLine.slice(6));
          if (evName === 'connected' && onConnected) {
            onConnected(payload);
          }
          if (evName === expectedEvent) {
            clearTimeout(timer);
            req.destroy();
            resolve(payload);
            return;
          }
        }
      });
    });
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') {
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

test('Universal CLI (repowiki init & status --json) + Real-Time SSE Live Server end-to-end', async () => {
  const tmpRepo = mkdtempSync(path.join(os.tmpdir(), 'repowiki-live-test-'));
  try {
    mkdirSync(path.join(tmpRepo, 'src'), { recursive: true });
    writeFileSync(
      path.join(tmpRepo, 'src', 'core.ts'),
      'export interface TurnContext {\n  id: string;\n}\nexport function runTurn(ctx: TurnContext): string {\n  return ctx.id;\n}\n',
      'utf8',
    );
    writeFileSync(
      path.join(tmpRepo, 'src', 'cli.ts'),
      "import { runTurn } from './core.js';\nexport function boot() {\n  return runTurn({ id: 'live' });\n}\n",
      'utf8',
    );

    // 1. Test standalone CLI `repowiki init` (zero LLM required)
    const initOut = execFileSync(process.execPath, [CLI_PATH, 'init', tmpRepo], { encoding: 'utf8' });
    assert.match(initOut, /Initialized RepoWiki/u);

    const statusJson = JSON.parse(
      execFileSync(process.execPath, [CLI_PATH, 'status', tmpRepo, '--json'], { encoding: 'utf8' }),
    );
    assert.equal(statusJson.exists, true);
    assert.equal(statusJson.stalePages.length, 0);

    // 2. Start Real-Time SSE Server on OS-assigned port
    const srv = await startLiveWikiServer({ repoRoot: tmpRepo, port: 0 });
    try {
      // Verify HTML portal design constraints: zero gradients, zero emoji chrome
      const htmlRes = await fetch(`${srv.url}/index.html`);
      assert.equal(htmlRes.status, 200);
      const htmlText = await htmlRes.text();
      assert.equal(htmlText.includes('linear-gradient'), false, 'Portal CSS must contain zero gradients');
      assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(htmlText), false, 'Portal chrome must contain zero emojis');

      // Verify live disk `/api/file` endpoint & path traversal guard
      const fileRes = await fetch(`${srv.url}/api/file?path=src/core.ts&start=1&end=6`);
      assert.equal(fileRes.status, 200);
      const fileJson = await fileRes.json();
      assert.equal(fileJson.totalLines, 7);

      const travRes = await fetch(`${srv.url}/api/file?path=../../etc/passwd`);
      assert.equal(travRes.status, 403);

      // 3. Verify Real-Time `repo_changed` SSE push when a source file is edited on disk
      const repoChangedPromise = collectNextSseEvent(srv.url, 'repo_changed', () => {
        setTimeout(() => {
          writeFileSync(
            path.join(tmpRepo, 'src', 'core.ts'),
            'export interface TurnContext {\n  id: string;\n  streaming: boolean;\n}\nexport function runTurn(ctx: TurnContext): string {\n  return ctx.id;\n}\n',
            'utf8',
          );
        }, 60);
      });

      const changedEvent = await repoChangedPromise;
      assert.ok(changedEvent.sync.stalePages.length >= 1, 'Modifying cited source file must flag stale chapters in real time');
      assert.ok(changedEvent.sync.changedSourceFiles.includes('src/core.ts'));

      // 4. Verify `POST /api/ack-sync` clears staleness & broadcasts `wiki_updated` over SSE
      const wikiUpdatedPromise = collectNextSseEvent(srv.url, 'wiki_updated', () => {
        setTimeout(() => {
          fetch(`${srv.url}/api/ack-sync`, { method: 'POST' }).catch(() => {});
        }, 50);
      });

      const ackEvent = await wikiUpdatedPromise;
      assert.equal(ackEvent.sync.stalePages.length, 0, 'Acknowledging sync must reset stalePages to 0');

      // 5. Verify MCP `wiki_write_page` triggers live `wiki_updated` hot-reload over SSE
      const hotReloadPromise = collectNextSseEvent(srv.url, 'wiki_updated', () => {
        setTimeout(() => {
          executeTool('wiki_write_page', {
            repo_path: tmpRepo,
            page_path: 'README.md',
            title: 'Live Hot Reloaded Overview',
            content: '# Live Hot Reloaded Overview\n\nVerified live cite [core.ts:L1-L6](src/core.ts#L1-L6).\n',
          }).catch(() => {});
        }, 50);
      });

      const hotReloadEvent = await hotReloadPromise;
      assert.ok(hotReloadEvent.pages.some((p) => p.title === 'Live Hot Reloaded Overview'));
    } finally {
      await srv.close();
    }
  } finally {
    rmSync(tmpRepo, { recursive: true, force: true });
  }
});
