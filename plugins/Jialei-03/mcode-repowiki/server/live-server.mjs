import { existsSync, mkdirSync, readFileSync, statSync, watch, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { generateStarterWiki } from './auto-init.mjs';
import { ParseCache } from './cache.mjs';
import {
  analyzeArchitectureMetrics,
  buildRepositoryIndex,
  computePersonalizedPageRank,
} from './graph.mjs';
import { createWikiBlueprint } from './planner.mjs';
import { buildPortalPayload, renderPortalHtmlFromPayload } from './site-builder.mjs';
import {
  getGitHeadCommit,
  hashFileSha1,
  listMarkdownWikiPages,
  loadManifest,
  resolveWikiDir,
  saveManifest,
  syncWikiAstDeterministic,
  acceptWikiPages,
} from './sync.mjs';

const IGNORED_SEGMENTS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  'coverage',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.cache',
  '.idea',
]);

function formatClockTime(date = new Date()) {
  return date.toTimeString().slice(0, 8);
}

function shouldIgnoreRepoWatchPath(relPath, relWikiInsideRepo) {
  if (!relPath) return true;
  const norm = relPath.replace(/\\/gu, '/');
  if (relWikiInsideRepo && (norm === relWikiInsideRepo || norm.startsWith(`${relWikiInsideRepo}/`))) {
    return true;
  }
  const parts = norm.split('/');
  for (const seg of parts) {
    if (!seg) continue;
    if (IGNORED_SEGMENTS.has(seg)) return true;
    if (seg === '.DS_Store' || seg.endsWith('.swp') || seg.endsWith('.tmp') || seg.endsWith('~')) {
      return true;
    }
  }
  return false;
}

/**
 * Start a Real-Time RepoWiki HTTP + Server-Sent Events (SSE) Live Server.
 * Watches both the repository source tree and the Wiki Markdown directory for sub-second updates.
 */
export async function startLiveWikiServer(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || process.cwd());
  if (!existsSync(repoRoot) || !statSync(repoRoot).isDirectory()) {
    throw new Error(`Repository directory does not exist: ${repoRoot}`);
  }
  const wikiDir = resolveWikiDir(repoRoot, options.wikiDir);
  mkdirSync(wikiDir, { recursive: true });

  const host = options.host || '127.0.0.1';
  const requestedPort = options.port ?? 4321;
  const allowPortFallback = options.allowPortFallback !== false;

  const cache = options.cache || new ParseCache();
  const sseClients = new Set();
  const activityLog = [];
  let suppressWikiWatchUntil = 0;

  const pushActivity = (kind, message) => {
    const entry = { kind, message, time: formatClockTime() };
    activityLog.unshift(entry);
    if (activityLog.length > 40) activityLog.length = 40;
    return entry;
  };

  async function analyzeCurrentRepo() {
    const t0 = Date.now();
    const index = await buildRepositoryIndex(repoRoot, { includeTests: true }, cache);
    const ppr = computePersonalizedPageRank(index);
    const arch = analyzeArchitectureMetrics(index, ppr.ranks);
    const blueprint = createWikiBlueprint(index, arch, ppr, { maxModules: 7 });
    const elapsedMs = Date.now() - t0;
    index.stats.elapsedMs = elapsedMs;
    return { index, ppr, arch, blueprint, elapsedMs };
  }

  let currentAnalyzed = await analyzeCurrentRepo();

  // Auto-scaffold grounded starter Wiki if directory has zero Markdown pages
  if (listMarkdownWikiPages(wikiDir).length === 0 && options.autoInit !== false) {
    suppressWikiWatchUntil = Date.now() + 500;
    const initRes = generateStarterWiki(repoRoot, wikiDir, currentAnalyzed);
    pushActivity('wiki', `自动初始化 ${initRes.pageCount} 篇静态拓扑基线文档`);
  }

  let currentPortal = null;

  function rebuildSnapshot({ preserveBaselineHashes = true, writeDiskHtml = false } = {}) {
    suppressWikiWatchUntil = Date.now() + 350;
    const { payload } = buildPortalPayload(
      currentAnalyzed.index,
      currentAnalyzed.arch,
      currentAnalyzed.ppr,
      wikiDir,
      {
        liveMode: true,
        preserveBaselineHashes,
        skipEmbeddedSnippets: false,
        activityLog,
      },
    );
    payload.sync.lastScanMs = currentAnalyzed.elapsedMs;
    currentPortal = payload;
    if (writeDiskHtml) {
      const staticPayload = { ...payload, liveMode: false };
      writeFileSync(path.join(wikiDir, 'index.html'), renderPortalHtmlFromPayload(staticPayload), 'utf8');
    }
    return payload;
  }

  pushActivity(
    'repo',
    `实时监听已就绪 · 索引 ${currentAnalyzed.index.stats.fileCount} 个文件 (${currentAnalyzed.elapsedMs}ms)`,
  );
  rebuildSnapshot({ preserveBaselineHashes: true, writeDiskHtml: Boolean(options.writeDiskHtml) });

  function broadcastSse(eventName, dataObj) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(dataObj)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(frame);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  // ─── HTTP + SSE Request Router ───
  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;

      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const html = renderPortalHtmlFromPayload(currentPortal);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(
          `event: connected\ndata: ${JSON.stringify({
            mode: 'live',
            repoName: currentPortal.repoName,
            gitHead: currentPortal.gitHead,
            sync: currentPortal.sync,
            activityLog,
          })}\n\n`,
        );
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      if (req.method === 'GET' && pathname === '/api/state') {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(currentPortal));
        return;
      }

      if (req.method === 'GET' && pathname === '/api/file') {
        const rawRel = (urlObj.searchParams.get('path') || '').replace(/\\/gu, '/').replace(/^\/+/u, '');
        const absFile = path.resolve(repoRoot, rawRel);
        const relBack = path.relative(repoRoot, absFile);
        if (!rawRel || relBack.startsWith('..') || path.isAbsolute(relBack) || relBack.startsWith('.git')) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Forbidden path outside repository root.' }));
          return;
        }
        if (!existsSync(absFile) || !statSync(absFile).isFile()) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'File not found on disk.' }));
          return;
        }

        const rawText = readFileSync(absFile, 'utf8').replace(/\r\n/gu, '\n');
        const allLines = rawText.split('\n');
        const full = urlObj.searchParams.get('full') === '1';
        const reqStart = Math.max(1, Number.parseInt(urlObj.searchParams.get('start') || '1', 10));
        const reqEnd = Math.max(reqStart, Number.parseInt(urlObj.searchParams.get('end') || String(reqStart + 35), 10));

        const padStart = full ? 1 : Math.max(1, reqStart - 16);
        const padEnd = full ? Math.min(allLines.length, 2500) : Math.min(allLines.length, Math.max(reqEnd + 24, reqStart + 45));
        const lines = [];
        for (let ln = padStart; ln <= padEnd; ln += 1) {
          lines.push([ln, (allLines[ln - 1] ?? '').slice(0, 320)]);
        }

        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(
          JSON.stringify({
            relPath: rawRel,
            totalLines: allLines.length,
            start: reqStart,
            end: reqEnd,
            full,
            lines,
          }),
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/rescan') {
        currentAnalyzed = await analyzeCurrentRepo();
        const snap = rebuildSnapshot({ preserveBaselineHashes: true });
        const activityEntry = pushActivity(
          'repo',
          `手动触发增量重扫完成 (${currentAnalyzed.elapsedMs}ms · 待同步 ${snap.sync.stalePages.length} 篇)`,
        );
        broadcastSse('repo_changed', {
          stats: snap.stats,
          gitHead: snap.gitHead,
          sync: snap.sync,
          graph: snap.graph,
          descriptions: snap.descriptions,
          activityEntry,
          elapsedMs: currentAnalyzed.elapsedMs,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, elapsedMs: currentAnalyzed.elapsedMs, sync: snap.sync }));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ack-sync') {
        suppressWikiWatchUntil = Date.now() + 400;
        const syncRes = syncWikiAstDeterministic(repoRoot, wikiDir);
        currentAnalyzed = await analyzeCurrentRepo();
        // "核验" = a person checked the prose against the new code: fix line numbers first,
        // then re-record the anchors of the chapter(s) they confirmed (?page=… or every stale one).
        const onlyPage = new URL(req.url, 'http://x').searchParams.get('page');
        const accepted = acceptWikiPages(repoRoot, wikiDir, currentAnalyzed.index, onlyPage ? [onlyPage] : null);
        const snap = rebuildSnapshot({ preserveBaselineHashes: true });
        const activityEntry = pushActivity(
          'wiki',
          `行号同步 ${syncRes.reanchoredCitations} 处，已核对 ${onlyPage ? onlyPage : `${accepted.length} 篇`}（${syncRes.elapsedMs}ms，0 Token）`,
        );
        broadcastSse('wiki_updated', {
          pages: snap.pages,
          sync: snap.sync,
          activityEntry,
          toast: `AST 自愈同步完成 · 修复 ${syncRes.reanchoredCitations} 处偏移行号`,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, syncRes, sync: snap.sync }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      // Keep details in the server log; the browser only gets a fixed message.
      process.stderr.write(`repowiki live-server error: ${err instanceof Error ? err.message : String(err)}\n`);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
  });

  // ─── File Watchers (Repo Source Tree + Wiki Markdown Tree) ───
  const relWiki = path.relative(repoRoot, wikiDir).replace(/\\/gu, '/');
  const relWikiInsideRepo = !relWiki.startsWith('..') && !path.isAbsolute(relWiki) ? relWiki : null;

  let repoDebounceTimer = null;
  const pendingRepoFiles = new Set();
  let wikiDebounceTimer = null;
  const pendingWikiDocs = new Set();

  const watchers = [];

  try {
    const repoWatcher = watch(repoRoot, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const norm = String(filename).replace(/\\/gu, '/');
      if (shouldIgnoreRepoWatchPath(norm, relWikiInsideRepo)) return;
      pendingRepoFiles.add(norm);
      if (repoDebounceTimer) clearTimeout(repoDebounceTimer);
      repoDebounceTimer = setTimeout(async () => {
        const batch = [...pendingRepoFiles];
        pendingRepoFiles.clear();
        try {
          currentAnalyzed = await analyzeCurrentRepo();
          const snap = rebuildSnapshot({ preserveBaselineHashes: true });
          const shortList = batch.slice(0, 2).map((f) => path.posix.basename(f)).join(', ');
          const staleLen = snap.sync.stalePages.length;
          const activityEntry = pushActivity(
            'repo',
            `源码变更 ${shortList}${batch.length > 2 ? ` 等 ${batch.length} 项` : ''} · 增量重算 ${currentAnalyzed.elapsedMs}ms${staleLen > 0 ? ` · ${staleLen} 篇章节受影响` : ''}`,
          );
          broadcastSse('repo_changed', {
            changedBatch: batch,
            stats: snap.stats,
            gitHead: snap.gitHead,
            sync: snap.sync,
            graph: snap.graph,
          descriptions: snap.descriptions,
            descriptions: snap.descriptions,
            activityEntry,
            elapsedMs: currentAnalyzed.elapsedMs,
            toast: `源码已重索引 (${currentAnalyzed.elapsedMs}ms) · ${shortList}`,
          });
        } catch {
          // Ignore transient partial file writes
        }
      }, 170);
    });
    watchers.push(repoWatcher);
  } catch {
    // Platform fallback if recursive fs.watch unsupported
  }

  try {
    const wikiWatcher = watch(wikiDir, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const norm = String(filename).replace(/\\/gu, '/');
      // Markdown chapters and the optional one-line descriptions file both hot-reload.
      if (!norm.endsWith('.md') && norm !== 'descriptions.json') return;
      pendingWikiDocs.add(norm);
      if (wikiDebounceTimer) clearTimeout(wikiDebounceTimer);
      wikiDebounceTimer = setTimeout(() => {
        const docs = [...pendingWikiDocs];
        pendingWikiDocs.clear();
        try {
          if (listMarkdownWikiPages(wikiDir).length === 0) return;
          const snap = rebuildSnapshot({ preserveBaselineHashes: true });
          const label = docs[0];
          const activityEntry = pushActivity('wiki', `文档热重载 · ${label}`);
          broadcastSse('wiki_updated', {
            updatedDocs: docs,
            pages: snap.pages,
            sync: snap.sync,
            descriptions: snap.descriptions,
            activityEntry,
            toast: `文档已实时热更新 · ${label}`,
          });
        } catch {
          // Ignore transient write
        }
      }, 95);
    });
    watchers.push(wikiWatcher);
  } catch {
    // Non-fatal
  }

  const heartbeatInterval = setInterval(() => {
    broadcastSse('ping', { ts: Date.now() });
  }, 15000);
  heartbeatInterval.unref?.();

  // Bind port (with optional automatic fallback if requested port is busy)
  const actualPort = await new Promise((resolve, reject) => {
    let attemptPort = requestedPort;
    let tries = 0;
    const tryListen = () => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        if (err && err.code === 'EADDRINUSE' && allowPortFallback && requestedPort !== 0 && tries < 10) {
          tries += 1;
          attemptPort += 1;
          tryListen();
        } else {
          reject(err);
        }
      };
      const onListening = () => {
        server.removeListener('error', onError);
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : attemptPort);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(attemptPort, host);
    };
    tryListen();
  });

  const url = `http://${host}:${actualPort}`;

  return {
    url,
    host,
    port: actualPort,
    repoRoot,
    wikiDir,
    getSnapshot: () => currentPortal,
    close: () =>
      new Promise((resolve) => {
        clearInterval(heartbeatInterval);
        if (repoDebounceTimer) clearTimeout(repoDebounceTimer);
        if (wikiDebounceTimer) clearTimeout(wikiDebounceTimer);
        for (const w of watchers) {
          try {
            w.close();
          } catch {
            // Ignore
          }
        }
        for (const client of sseClients) {
          try {
            client.end();
          } catch {
            // Ignore
          }
        }
        sseClients.clear();
        server.close(() => resolve());
      }),
  };
}
