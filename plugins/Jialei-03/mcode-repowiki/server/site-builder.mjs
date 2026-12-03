import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  extractAndVerifyCitations,
  getGitHeadCommit,
  hashFileSha1,
  inspectAndQueryWiki,
  listMarkdownWikiPages,
  loadManifest,
  saveImpactIndex,
  saveManifest,
  indexSymbolLookup,
  reconcileCitationAnchors,
} from './sync.mjs';
import { buildDescriptions, moduleGroupOf } from './describe.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function inferGroupLabel(relDocPath) {
  if (relDocPath === 'README.md') return { order: 0, group: '概览' };
  if (relDocPath.startsWith('01-architecture/')) return { order: 1, group: '系统架构' };
  if (relDocPath.startsWith('02-modules/')) return { order: 2, group: '核心模块' };
  if (relDocPath.startsWith('03-guides/')) return { order: 3, group: '开发指南' };
  const dir = path.posix.dirname(relDocPath);
  return { order: 4, group: dir === '.' ? '附录章节' : dir };
}

/**
 * Build the complete structured JSON payload for both static `index.html` bundles
 * and live real-time SSE server snapshots (`server/live-server.mjs`).
 */
export function buildPortalPayload(index, arch, pprResult, wikiDir, options = {}) {
  const mdPaths = listMarkdownWikiPages(wikiDir);
  if (mdPaths.length === 0) {
    throw new Error(
      `No Markdown pages found in ${wikiDir}. Write Wiki pages or run repowiki init first.`,
    );
  }

  const manifest = loadManifest(wikiDir);
  const currentHead = getGitHeadCommit(index.repoRoot);
  if (!options.preserveBaselineHashes) {
    manifest.repoName = index.repoName;
    manifest.gitHead = currentHead;
    manifest.updatedAt = new Date().toISOString();
  }

  const pages = [];
  const allWarnings = [];
  const codeSnippets = {};
  const snippetBudgetBytes = 560 * 1024;
  let usedSnippetBytes = 0;

  const captureSourceWindow = (relPath, lineStart, lineEnd) => {
    const abs = path.join(index.repoRoot, relPath);
    let raw;
    try {
      raw = readFileSync(abs, 'utf8').replace(/\r\n/gu, '\n');
    } catch {
      return;
    }
    const allLines = raw.split('\n');
    const padStart = Math.max(1, lineStart - 4);
    const padEnd = Math.min(allLines.length, Math.max(lineEnd + 4, lineStart + 30));
    const sliceKey = `${relPath}:${lineStart}-${lineEnd}`;
    if (codeSnippets[sliceKey] || usedSnippetBytes >= snippetBudgetBytes) return;

    const sliceLines = [];
    for (let ln = padStart; ln <= padEnd; ln += 1) {
      sliceLines.push([ln, (allLines[ln - 1] ?? '').slice(0, 220)]);
    }
    const entry = {
      relPath,
      totalLines: allLines.length,
      highlightStart: lineStart,
      highlightEnd: lineEnd,
      lines: sliceLines,
    };
    const est = JSON.stringify(entry).length;
    if (usedSnippetBytes + est <= snippetBudgetBytes) {
      codeSnippets[sliceKey] = entry;
      if (!codeSnippets[relPath]) codeSnippets[relPath] = entry;
      usedSnippetBytes += est;
    }
  };

  for (const relDoc of mdPaths) {
    const absDoc = path.join(wikiDir, relDoc);
    const markdown = readFileSync(absDoc, 'utf8').replace(/\r\n/gu, '\n');
    const { validCitations, warnings } = extractAndVerifyCitations(markdown, index);
    for (const w of warnings) allWarnings.push(`${relDoc}: ${w}`);

    const referencedFiles = [...new Set(validCitations.map((c) => c.relPath))];
    if (!options.skipEmbeddedSnippets) {
      for (const c of validCitations.slice(0, 45)) {
        captureSourceWindow(c.relPath, c.lineStart, c.lineEnd);
      }
    }

    if (!options.preserveBaselineHashes) {
      for (const rf of referencedFiles) {
        const h = hashFileSha1(path.join(index.repoRoot, rf));
        if (h) manifest.fileHashes[rf] = h;
      }
    } else {
      // Even when preserving baseline hashes for live drift detection, seed missing newly added files
      for (const rf of referencedFiles) {
        if (!manifest.fileHashes[rf]) {
          const h = hashFileSha1(path.join(index.repoRoot, rf));
          if (h) manifest.fileHashes[rf] = h;
        }
      }
    }

    const title =
      markdown.match(/^#\s+([^\n]+)/mu)?.[1]?.trim() ||
      manifest.pages?.[relDoc]?.title ||
      path.posix.basename(relDoc, '.md');

    const { order, group } = inferGroupLabel(relDoc);

    if (!options.preserveBaselineHashes) {
      manifest.pages[relDoc] = {
        ...(manifest.pages[relDoc] || {}),
        path: relDoc,
        title,
        updatedAt: manifest.updatedAt,
        referencedFiles,
        citationCount: validCitations.length,
        wordCount: markdown.split(/\s+/u).filter(Boolean).length,
      };
    } else if (!manifest.pages[relDoc]) {
      manifest.pages[relDoc] = {
        path: relDoc,
        title,
        updatedAt: new Date().toISOString(),
        referencedFiles,
        citationCount: validCitations.length,
        wordCount: markdown.split(/\s+/u).filter(Boolean).length,
      };
    }

    // Keep anchors in step with the chapter's text: pages written before anchors existed, or
    // edited without wiki_write_page, get anchors for their current citations (see
    // reconcileCitationAnchors in sync.mjs); unchanged citations keep their original hash.
    manifest.pages[relDoc].anchors = reconcileCitationAnchors(
      index.repoRoot,
      validCitations,
      manifest.pages[relDoc]?.anchors,
      indexSymbolLookup(index),
    );

    pages.push({
      id: relDoc,
      title,
      group,
      groupOrder: order,
      markdown,
      referencedFiles,
      citationCount: validCitations.length,
      updatedAt: manifest.pages?.[relDoc]?.updatedAt || manifest.updatedAt,
    });
  }

  pages.sort((a, b) => a.groupOrder - b.groupOrder || a.id.localeCompare(b.id));
  saveManifest(wikiDir, manifest, index.repoRoot);
  saveImpactIndex(wikiDir, index, pprResult.ranks);

  const ranks = pprResult.ranks;
  const citedRelSet = new Set(pages.flatMap((p) => p.referencedFiles));
  const citedItems = [];
  const otherProdItems = [];
  for (let i = 0; i < index.files.length; i += 1) {
    const f = index.files[i];
    if (f.isTest) continue;
    const entry = { f, i, r: ranks[i] ?? 0 };
    if (citedRelSet.has(f.relPath)) citedItems.push(entry);
    else otherProdItems.push(entry);
  }
  citedItems.sort((a, b) => b.r - a.r);
  otherProdItems.sort((a, b) => b.r - a.r);
  const prodCandidates = [...citedItems, ...otherProdItems].slice(0, Math.max(105, citedItems.length));

  const selectedMap = new Map();
  const graphNodes = prodCandidates.map((item, gIdx) => {
    selectedMap.set(item.i, gIdx);
    const modGroup = moduleGroupOf(item.f.relPath);
    return {
      id: gIdx,
      path: item.f.relPath,
      label: path.posix.basename(item.f.relPath),
      group: modGroup,
      lines: index.parsedFiles[item.i].lineCount,
      rank: +(item.r * 100).toFixed(2),
      fanIn: index.reverseImportAdj[item.i].size,
      fanOut: index.importAdj[item.i].size,
      // Full neighbour lists (capped) for the inspector; graph links only cover the shown nodes.
      imports: [...index.importAdj[item.i]].slice(0, NEIGHBOUR_CAP).map((j) => index.files[j].relPath),
      importedBy: [...index.reverseImportAdj[item.i]]
        .sort((a, b) => (ranks[b] ?? 0) - (ranks[a] ?? 0))
        .slice(0, NEIGHBOUR_CAP)
        .map((j) => index.files[j].relPath),
      symbols: index.parsedFiles[item.i].symbols.slice(0, 20).map((s) => ({
        sig: s.signature,
        span: s.lineEnd > s.lineStart ? `L${s.lineStart}-L${s.lineEnd}` : `L${s.lineStart}`,
      })),
    };
  });

  const graphLinks = [];
  for (const item of prodCandidates) {
    const u = item.i;
    const su = selectedMap.get(u);
    for (const v of index.importAdj[u]) {
      const sv = selectedMap.get(v);
      if (sv !== undefined) graphLinks.push({ source: su, target: sv });
    }
  }

  const syncCheck = inspectAndQueryWiki(index.repoRoot, wikiDir, index, '');
  const describedPaths = graphNodes.flatMap((n) => [n.path, ...n.imports, ...n.importedBy]);
  const descriptions = buildDescriptions(index.repoRoot, wikiDir, describedPaths, pages);

  const payload = {
    repoName: index.repoName,
    repoRoot: index.repoRoot,
    wikiDir,
    gitHead: currentHead || manifest.gitHead || 'working-tree',
    recordedGitHead: manifest.gitHead || currentHead || 'working-tree',
    generatedAt: manifest.updatedAt || new Date().toISOString(),
    liveMode: Boolean(options.liveMode),
    stats: index.stats,
    packageCount: index.workspaceMeta?.packages?.length || 0,
    pages,
    codeSnippets,
    graph: { nodes: graphNodes, links: graphLinks, cycleCount: arch.cycles.length },
    descriptions,
    sync: {
      stalePages: syncCheck.stalePages || [],
      changedSourceFiles: syncCheck.changedSourceFiles || [],
      freshCount: (syncCheck.freshPages || []).length,
      lastScanMs: index.stats.elapsedMs ?? 0,
      syncHistory: manifest.syncHistory || [],
    },
    activityLog: options.activityLog || [],
  };

  return { payload, warnings: allWarnings };
}

const NEIGHBOUR_CAP = 24;

export function renderPortalHtmlFromPayload(portalPayload) {
  // The graph is its own front-end module; the reader shell only talks to it via window.RepoWikiGraph.
  const portalClientJs = ['portal-graph.js', 'portal-client.js']
    .map((f) => readFileSync(path.join(__dirname, f), 'utf8'))
    .join('\n');
  const safeJson = JSON.stringify(portalPayload).replace(/</gu, '\\u003c');
  const safeClientJs = portalClientJs.replace(/<\/script/giu, '<\\/script');
  return renderPortalHtmlShell(portalPayload.repoName, safeJson, safeClientJs);
}

/**
 * Compile all Markdown pages under `.repowiki/` + verified source excerpts + dependency graph
 * into a self-contained interactive `.repowiki/index.html` portal.
 */
export function compileInteractiveWikiSite(index, arch, pprResult, wikiDir, options = {}) {
  const { payload, warnings } = buildPortalPayload(index, arch, pprResult, wikiDir, {
    liveMode: false,
    preserveBaselineHashes: Boolean(options.preserveBaselineHashes),
  });
  const html = renderPortalHtmlFromPayload(payload);
  const outHtmlPath = path.join(wikiDir, 'index.html');
  writeFileSync(outHtmlPath, html, 'utf8');

  return {
    htmlPath: outHtmlPath,
    pageCount: payload.pages.length,
    snippetCount: Object.keys(payload.codeSnippets).length,
    warnings,
  };
}

function escapeTitle(s) {
  return String(s).replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
}

function renderPortalHtmlShell(repoName, safeJson, clientJs) {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238a8a8a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 2L3 7l9 5 9-5-9-5z'/%3E%3Cpath d='M3 12l9 5 9-5'/%3E%3Cpath d='M3 17l9 5 9-5'/%3E%3C/svg%3E" />
<title>${escapeTitle(repoName)} — RepoWiki</title>
<script>
try {
  var savedTheme = localStorage.getItem('repowiki-theme');
  if (savedTheme === 'light' || savedTheme === 'dark') {
    document.documentElement.setAttribute('data-theme', savedTheme);
  }
} catch (e) {}
</script>
<style>
  :root,
  [data-theme="dark"] {
    --bg: #1c1c1c;
    --sidebar-bg: #141414;
    --surface: #262626;
    --surface-active: #2a2a2a;
    --surface-hover: #303030;
    --diagram-bg: #181818;
    --code-bg: #161616;
    --border: rgba(255, 255, 255, 0.08);
    --border-strong: rgba(255, 255, 255, 0.16);
    --heading: #f2f2f2;
    --text: #cfcfcf;
    --text-muted: #9a9a9a;
    --text-faint: #666666;
    --muted: #9a9a9a;
    --subtle: #666666;
    --accent: #f2f2f2;
    --accent-soft: rgba(255, 255, 255, 0.07);
    --accent-hover: rgba(255, 255, 255, 0.14);
    --btn-primary-bg: #ffffff;
    --btn-primary-fg: #141414;
    --btn-primary-hover: #e5e5e5;
    --cite-bg: rgba(255, 255, 255, 0.07);
    --cite-bg-hover: rgba(255, 255, 255, 0.14);
    --cite-fg: #e5e5e5;
    --ink: #f2f2f2;
    --ink-fg: #141414;
    --live-ok: #34d399;
    --live-warn: #f59e0b;
    --kw: #f2f2f2;
    --str: #b0b0b0;
    --cmt: #666666;
    --num: #d4d4d4;
    --shadow-md: 0 20px 48px rgba(0, 0, 0, 0.56);
    --overlay-bg: rgba(0, 0, 0, 0.55);
    --cmdk-overlay: rgba(0, 0, 0, 0.65);
    --font-sans: -apple-system, BlinkMacSystemFont, "Inter", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    --font-mono: "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, Monaco, Consolas, monospace;
  }
  [data-theme="light"] {
    --bg: #ffffff;
    --sidebar-bg: #f5f5f5;
    --surface: #f0f0f0;
    --surface-active: #eaeaea;
    --surface-hover: #e4e4e4;
    --diagram-bg: #fafafa;
    --code-bg: #f7f7f7;
    --border: rgba(0, 0, 0, 0.08);
    --border-strong: rgba(0, 0, 0, 0.16);
    --heading: #141414;
    --text: #3a3a3a;
    --text-muted: #737373;
    --text-faint: #a3a3a3;
    --muted: #737373;
    --subtle: #a3a3a3;
    --accent: #141414;
    --accent-soft: rgba(0, 0, 0, 0.05);
    --accent-hover: rgba(0, 0, 0, 0.10);
    --btn-primary-bg: #141414;
    --btn-primary-fg: #ffffff;
    --btn-primary-hover: #2a2a2a;
    --cite-bg: #f0f0f0;
    --cite-bg-hover: #e4e4e4;
    --cite-fg: #1a1a1a;
    --ink: #141414;
    --ink-fg: #ffffff;
    --live-ok: #10b981;
    --live-warn: #d97706;
    --kw: #141414;
    --str: #525252;
    --cmt: #9a9a9a;
    --num: #404040;
    --shadow-md: 0 18px 44px rgba(0, 0, 0, 0.12);
    --overlay-bg: rgba(0, 0, 0, 0.24);
    --cmdk-overlay: rgba(0, 0, 0, 0.36);
  }
  * { box-sizing: border-box; }
  .left-nav, .doc-scroll, .right-toc, .drawer-body, #syncView, .cmdk-list, #graphInspector {
    scrollbar-width: thin;
    scrollbar-color: var(--border-strong) transparent;
  }
  .left-nav::-webkit-scrollbar,
  .doc-scroll::-webkit-scrollbar,
  .right-toc::-webkit-scrollbar,
  .drawer-body::-webkit-scrollbar,
  #syncView::-webkit-scrollbar,
  .cmdk-list::-webkit-scrollbar,
  #graphInspector::-webkit-scrollbar { width: 5px; height: 5px; }
  .left-nav::-webkit-scrollbar-track,
  .doc-scroll::-webkit-scrollbar-track,
  .right-toc::-webkit-scrollbar-track,
  .drawer-body::-webkit-scrollbar-track,
  #syncView::-webkit-scrollbar-track,
  .cmdk-list::-webkit-scrollbar-track,
  #graphInspector::-webkit-scrollbar-track { background: transparent; }
  .left-nav::-webkit-scrollbar-thumb,
  .doc-scroll::-webkit-scrollbar-thumb,
  .right-toc::-webkit-scrollbar-thumb,
  .drawer-body::-webkit-scrollbar-thumb,
  #syncView::-webkit-scrollbar-thumb,
  .cmdk-list::-webkit-scrollbar-thumb,
  #graphInspector::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 3px; }

  body {
    margin: 0;
    height: 100vh;
    overflow: hidden;
    font-family: var(--font-sans);
    background: var(--bg);
    color: var(--text);
    -webkit-font-smoothing: antialiased;
  }
  svg.ico { display: inline-block; vertical-align: -0.16em; flex-shrink: 0; }

  /* Full-Height Monochrome Matte App Shell */
  .app-shell {
    display: grid;
    grid-template-columns: 256px minmax(0, 1fr);
    height: 100vh;
    overflow: hidden;
  }
  .sidebar-shell {
    background: var(--sidebar-bg);
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .sidebar-head {
    height: 48px;
    padding: 0 18px;
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .brand-name {
    font-weight: 500;
    font-size: 13.5px;
    letter-spacing: -0.01em;
    color: var(--heading);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  nav.left-nav {
    flex: 1;
    overflow-y: auto;
    padding: 6px 10px 36px;
  }
  .nav-group { margin-bottom: 20px; }
  .nav-group-label {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-faint);
    padding: 0 10px 6px;
  }
  .nav-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    text-align: left;
    background: transparent;
    border: none;
    color: var(--text-muted);
    padding: 7px 10px;
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
    line-height: 1.42;
    margin-bottom: 2px;
    font-family: inherit;
    transition: color 0.12s, background 0.12s;
  }
  .nav-item:hover { background: var(--surface); color: var(--heading); }
  .nav-item.active {
    background: var(--surface-active);
    color: var(--heading);
    font-weight: 500;
  }
  .nav-title-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav-stale-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--live-warn);
    margin-top: 6px;
    flex-shrink: 0;
  }

  /* Main Canvas Column + Minimal Canvas-Only Topbar */
  .main-pane {
    min-width: 0;
    height: 100vh;
    background: var(--bg);
    display: grid;
    grid-template-rows: 48px 1fr;
    overflow: hidden;
  }
  header.topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 24px;
    height: 48px;
    background: var(--bg);
    z-index: 20;
  }
  .topbar-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .mobile-menu-btn {
    display: none;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    background: transparent;
    border: none;
    color: var(--text-muted);
    border-radius: 8px;
    cursor: pointer;
    padding: 0;
    font-family: inherit;
  }
  .mobile-menu-btn:hover { background: var(--surface); color: var(--heading); }

  .seg-tabs {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }
  .seg-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: transparent;
    border: none;
    color: var(--text-muted);
    padding: 5px 11px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 400;
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.12s, background 0.12s;
    font-family: inherit;
  }
  .seg-btn:hover { color: var(--heading); background: var(--accent-soft); }
  .seg-btn.active {
    color: var(--heading);
    background: var(--surface-active);
    font-weight: 500;
  }
  .seg-count {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--live-warn);
    font-weight: 500;
    display: none;
    font-variant-numeric: tabular-nums;
  }
  .seg-count.visible { display: inline; }

  .header-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .live-dot-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: none;
    background: transparent;
    cursor: pointer;
    padding: 0;
    transition: background 0.12s;
  }
  .live-dot-btn:hover { background: var(--surface); }
  .status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-faint); flex-shrink: 0; }
  .live-dot-btn.is-live .status-dot { background: var(--live-ok); }
  .live-dot-btn.is-stale .status-dot { background: var(--live-warn); }

  .cmdk-trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 9px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 12px;
    cursor: pointer;
    font-family: inherit;
    transition: background 0.12s, color 0.12s;
  }
  .cmdk-trigger:hover { background: var(--surface); color: var(--heading); }
  .cmdk-kbd {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text-faint);
    line-height: 1;
  }

  .sq-btn, .ghost-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 28px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    font-size: 12px;
    font-weight: 500;
    font-family: inherit;
    transition: background 0.12s, color 0.12s;
  }
  .sq-btn { width: 28px; padding: 0; }
  .ghost-btn { padding: 0 10px; white-space: nowrap; }
  .sq-btn:hover, .ghost-btn:hover { background: var(--surface); color: var(--heading); }
  .primary-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 28px;
    padding: 0 12px;
    border-radius: 8px;
    border: none;
    background: var(--btn-primary-bg);
    color: var(--btn-primary-fg);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    font-family: inherit;
    white-space: nowrap;
    transition: background 0.12s;
  }
  .primary-btn:hover { background: var(--btn-primary-hover); }

  /* Reading Workspace (Center Document + Whisper Right Rail) */
  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 188px;
    height: calc(100vh - 48px);
    overflow: hidden;
  }
  .workspace.hidden { display: none; }

  .doc-scroll { overflow-y: auto; padding: 28px 48px 104px; }
  article.markdown-body { max-width: 740px; margin: 0 auto; line-height: 1.78; font-size: 15px; letter-spacing: -0.003em; }
  .article-title {
    font-size: 26px;
    line-height: 1.32;
    letter-spacing: -0.02em;
    color: var(--heading);
    margin: 0 0 24px;
    font-weight: 500;
  }
  .article-title code {
    font-size: 0.76em;
    font-weight: 400;
    vertical-align: middle;
    color: var(--text-muted);
    background: var(--surface);
    border: none;
    padding: 2px 7px;
    border-radius: 6px;
  }

  /* Minimal Inline Drift Notice */
  .drift-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin: 0 0 22px;
    padding: 6px 0 6px 12px;
    border-left: 2px solid var(--live-warn);
    font-size: 12.5px;
    color: var(--text-muted);
  }
  .drift-banner-left { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .drift-banner strong { color: var(--heading); font-weight: 500; }

  article h2 {
    font-size: 18.5px;
    font-weight: 500;
    letter-spacing: -0.015em;
    color: var(--heading);
    margin: 36px 0 14px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border);
  }
  article h3 { font-size: 15.5px; font-weight: 500; letter-spacing: -0.01em; color: var(--heading); margin: 26px 0 10px; }
  article h4 { font-size: 14px; font-weight: 500; color: var(--heading); margin: 18px 0 6px; }
  article p { margin: 12px 0 16px; }
  article ul, article ol { padding-left: 22px; margin: 10px 0 16px; }
  article li { margin: 6px 0; }
  article li > ul, article li > ol { margin: 5px 0 7px; }
  article strong { color: var(--heading); font-weight: 600; }
  article code {
    font-family: var(--font-mono);
    font-size: 0.85em;
    background: var(--surface);
    color: var(--heading);
    padding: 1.5px 6px;
    border-radius: 5px;
    border: none;
  }
  .math-inline {
    font-family: "Cambria Math", "STIX Two Math", "Times New Roman", Georgia, serif;
    font-style: italic;
    font-size: 1.03em;
    color: var(--heading);
    padding: 0 2px;
    white-space: nowrap;
  }
  .math-frac {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    margin: 0 3px;
    font-size: 0.85em;
    line-height: 1.1;
    font-style: italic;
  }
  .mf-num { border-bottom: 1px solid currentColor; padding: 0 3px 1px; }
  .mf-den { padding: 1px 3px 0; }
  .ext-link {
    color: var(--heading);
    text-decoration: none;
    border-bottom: 1px solid var(--border-strong);
    transition: border-color 0.12s;
  }
  .ext-link:hover { border-bottom-color: var(--heading); }

  /* Matte Code Blocks with Hover-Revealed Copy */
  .code-card {
    position: relative;
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
    margin: 18px 0;
    background: var(--code-bg);
  }
  .code-card-meta {
    position: absolute;
    top: 10px;
    right: 12px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    z-index: 2;
    background: var(--code-bg);
    padding-left: 6px;
    border-radius: 6px;
  }
  .code-lang {
    font-size: 11px;
    font-weight: 400;
    color: var(--text-faint);
    font-family: var(--font-mono);
    user-select: none;
  }
  .copy-code-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-muted);
    border-radius: 6px;
    padding: 2px 8px;
    font-size: 11px;
    cursor: pointer;
    font-family: inherit;
    opacity: 0;
    transition: opacity 0.12s, color 0.12s, background 0.12s;
  }
  .code-card:hover .copy-code-btn,
  .copy-code-btn:focus-visible { opacity: 1; }
  .copy-code-btn:hover { color: var(--heading); background: var(--surface-hover); }
  .code-pre { margin: 0; padding: 16px 18px; overflow-x: auto; background: transparent; tab-size: 2; }
  .code-pre code { background: transparent; border: none; padding: 0; font-size: 12.75px; line-height: 1.65; color: var(--text); }
  .hl-kw { color: var(--kw); font-weight: 500; }
  .hl-str { color: var(--str); }
  .hl-cmt { color: var(--cmt); font-style: italic; }
  .hl-num { color: var(--num); }

  /* Hairline Monochrome Tables */
  .table-wrap { overflow-x: auto; margin: 20px 0; }
  article table { width: 100%; min-width: 520px; border-collapse: collapse; font-size: 13.5px; line-height: 1.58; font-variant-numeric: tabular-nums; }
  article th, article td { padding: 10px 14px 10px 0; text-align: left; border-bottom: 1px solid var(--border); vertical-align: top; }
  article th:last-child, article td:last-child { padding-right: 0; }
  article th {
    background: transparent;
    color: var(--text-muted);
    font-weight: 500;
    font-size: 12px;
    white-space: nowrap;
    border-bottom: 1px solid var(--border-strong);
  }
  article td.td-nowrap, article td code { white-space: nowrap; }

  /* Monochrome Hairline Callouts */
  .callout {
    margin: 20px 0;
    padding: 2px 0 2px 14px;
    border-left: 2px solid var(--border-strong);
    background: transparent;
  }
  .callout-title {
    font-size: 12px;
    font-weight: 500;
    color: var(--heading);
    margin-bottom: 4px;
  }
  .callout-body { font-size: 14px; line-height: 1.72; color: var(--text-muted); }
  article blockquote {
    margin: 16px 0;
    padding: 4px 0 4px 14px;
    border-left: 2px solid var(--border-strong);
    color: var(--text-muted);
    font-size: 14.5px;
  }
  .divider { border: none; border-top: 1px solid var(--border); margin: 30px 0; }

  /* Strictly Achromatic Inline Citations & Doc Links */
  .cite-pill {
    display: inline;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: 12.25px;
    font-weight: 400;
    background: var(--cite-bg);
    border: none;
    color: var(--cite-fg);
    padding: 1px 6px;
    border-radius: 6px;
    cursor: pointer;
    margin: 0 1px;
    line-height: 1.5;
    transition: background 0.12s;
    vertical-align: baseline;
  }
  .cite-pill:hover { background: var(--cite-bg-hover); }
  .doc-link-pill {
    display: inline;
    font-family: inherit;
    font-size: inherit;
    font-weight: 500;
    background: transparent;
    border: none;
    border-bottom: 1px solid var(--border-strong);
    color: var(--heading);
    padding: 0 0 1px;
    cursor: pointer;
    margin: 0 1px;
    transition: border-color 0.12s;
    vertical-align: baseline;
  }
  .doc-link-pill:hover { border-bottom-color: var(--heading); }
  .cite-ln { opacity: 0.65; font-weight: 400; }

  /* Monochrome Matte Vector Diagrams */
  .diagram-card {
    position: relative;
    margin: 22px 0;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--diagram-bg);
    overflow: hidden;
  }
  .diag-expand-btn {
    position: absolute;
    top: 10px;
    right: 12px;
    z-index: 2;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
    padding: 3px 9px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    font-family: inherit;
    opacity: 0;
    transition: opacity 0.14s, color 0.12s, background 0.12s;
  }
  .diagram-card:hover .diag-expand-btn,
  .diagram-card.expanded .diag-expand-btn,
  .diag-expand-btn:focus-visible { opacity: 1; }
  .diag-expand-btn:hover { color: var(--heading); background: var(--surface-hover); }
  .diagram-canvas {
    padding: 24px 18px;
    overflow-x: auto;
    text-align: center;
    background: var(--diagram-bg);
  }
  .diagram-card.expanded {
    position: fixed;
    inset: 20px;
    z-index: 65;
    margin: 0;
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    box-shadow: var(--shadow-md);
  }
  .diagram-card.expanded .diagram-canvas { flex: 1; overflow: auto; display: flex; align-items: center; justify-content: center; }

  /* Quiet Borderless Pager */
  .pager {
    max-width: 740px;
    margin: 48px auto 0;
    padding-top: 22px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    gap: 24px;
  }
  .pager-card {
    flex: 1;
    background: transparent;
    border: none;
    padding: 4px 0;
    cursor: pointer;
    min-width: 0;
  }
  .pager-card:hover .pager-title { opacity: 1; text-decoration: underline; text-underline-offset: 4px; }
  .pager-lbl { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--text-faint); margin-bottom: 4px; }
  .pager-title { font-size: 13.5px; font-weight: 500; color: var(--heading); overflow-wrap: anywhere; }

  /* Whisper-Quiet Right Rail */
  aside.right-toc { background: var(--bg); overflow-y: auto; padding: 28px 18px 40px 6px; }
  .toc-header {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-faint);
    margin-bottom: 10px;
  }
  .toc-link {
    display: block;
    color: var(--text-muted);
    text-decoration: none;
    font-size: 12px;
    padding: 4px 10px;
    border-left: 1px solid var(--border);
    line-height: 1.42;
    transition: color 0.12s, border-color 0.12s;
  }
  .toc-link:hover { color: var(--heading); }
  .toc-link.active { color: var(--heading); border-left-color: var(--heading); font-weight: 500; }
  .toc-link.h3 { padding-left: 18px; font-size: 11.5px; }
  .ref-file-chip {
    display: block;
    width: 100%;
    text-align: left;
    background: transparent;
    border: none;
    color: var(--text-muted);
    border-radius: 6px;
    padding: 4px 7px;
    margin-bottom: 1px;
    cursor: pointer;
    font-family: var(--font-mono);
    font-size: 11.5px;
    line-height: 1.45;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: background 0.12s, color 0.12s;
  }
  .ref-file-chip:hover { background: var(--surface); color: var(--heading); }

  /* Overlay Backdrop & Floating Matte Source Drawer */
  .overlay-backdrop {
    position: fixed;
    inset: 0;
    background: var(--overlay-bg);
    z-index: 40;
    display: none;
  }
  .overlay-backdrop.visible { display: block; }
  .code-drawer {
    position: fixed;
    top: 12px;
    right: 12px;
    bottom: 12px;
    width: min(680px, calc(100vw - 24px));
    height: calc(100vh - 24px);
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: 16px;
    box-shadow: var(--shadow-md);
    z-index: 50;
    display: none;
    flex-direction: column;
    overflow: hidden;
  }
  .code-drawer.open { display: flex; }
  .drawer-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    background: var(--bg);
  }
  .drawer-path {
    font-family: var(--font-mono);
    font-size: 12.5px;
    font-weight: 500;
    color: var(--heading);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .drawer-body {
    flex: 1;
    overflow: auto;
    padding: 12px 0;
    font-family: var(--font-mono);
    font-size: 12.25px;
    background: var(--code-bg);
    tab-size: 2;
  }
  .src-row { display: flex; width: max-content; min-width: 100%; padding: 1px 16px 1px 14px; line-height: 1.62; white-space: pre; }
  .src-row.hl { background: var(--accent-soft); border-left: 2px solid var(--heading); padding-left: 12px; }
  .src-ln { width: 44px; color: var(--text-faint); user-select: none; text-align: right; padding-right: 14px; flex-shrink: 0; font-variant-numeric: tabular-nums; }

  /* Minimal Dependency Graph View */
  #graphView { display: none; height: calc(100vh - 48px); grid-template-columns: 1fr 320px; }
  #graphView.active { display: grid; }
  #graphInspector { border-left: 1px solid var(--border); padding: 20px 18px; min-height: 0; overflow-y: auto; background: var(--bg); }
  .inspector-actions { display: flex; gap: 8px; margin-bottom: 18px; }
  .inspector-actions .ghost-btn { background: var(--surface); color: var(--heading); }
  .inspector-actions .ghost-btn:hover { background: var(--surface-hover); }
  .graph-stage {
    position: relative;
    overflow: hidden;
    background: var(--diagram-bg);
    border-top: 1px solid var(--border);
  }
  .graph-toolbar {
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    gap: 2px;
    z-index: 10;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 3px;
  }
  .graph-legend {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
    padding: 8px 16px;
    background: var(--bg);
    border-top: 1px solid var(--border);
  }
  .g-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: transparent;
    border: none;
    color: var(--text-muted);
    border-radius: 6px;
    padding: 3px 7px;
    font-size: 11.5px;
    cursor: pointer;
    font-family: var(--font-mono);
    transition: background 0.12s, color 0.12s;
  }
  .g-pill:hover { background: var(--surface); color: var(--heading); }
  .g-pill.active { color: var(--heading); background: var(--surface-active); font-weight: 500; }
  .g-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
  .inspector-hint { font-size: 12px; color: var(--text-faint); margin-top: 6px; }
  /* Graph inspector: neighbour / module lists */
  .gi-back {
    display: inline-flex; align-items: center; gap: 4px; background: none; border: none; padding: 0;
    margin: 0 0 12px; color: var(--text-faint); font-size: 12px; cursor: pointer; font-family: var(--font-mono);
  }
  .gi-back:hover { color: var(--heading); }
  .gi-title { font-size: 15px; font-weight: 500; color: var(--heading); overflow-wrap: anywhere; }
  .gi-path { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-faint); margin: 4px 0 0; overflow-wrap: anywhere; }
  .gi-lead { font-size: 13px; line-height: 1.6; color: var(--text); margin: 10px 0 14px; }
  .gi-muted { color: var(--text-muted); font-family: var(--font-mono); font-size: 12px; }
  .gi-section {
    display: flex; align-items: center; justify-content: space-between; margin: 20px 0 4px;
    font-size: 12px; font-weight: 500; color: var(--text-faint); cursor: default; list-style: none;
  }
  .gi-section::-webkit-details-marker { display: none; }
  details.gi-symbols > summary { cursor: pointer; }
  details.gi-symbols > summary:hover { color: var(--heading); }
  .gi-count { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  .gi-row {
    display: block; width: 100%; text-align: left; background: none; border: none; cursor: pointer;
    padding: 7px 8px; margin: 0 -8px; width: calc(100% + 16px); border-radius: 8px; font-family: inherit;
    transition: background 0.12s;
  }
  .gi-row:hover { background: var(--surface); }
  .gi-row-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .gi-name { font-family: var(--font-mono); font-size: 12.5px; color: var(--heading); white-space: nowrap; }
  .gi-dir { font-family: var(--font-mono); font-size: 11px; color: var(--text-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .gi-badge { margin-left: auto; font-family: var(--font-mono); font-size: 11px; color: var(--text-faint); flex-shrink: 0; }
  .gi-desc {
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    font-size: 12px; line-height: 1.5; color: var(--text-muted); margin-top: 2px;
  }
  .gi-empty, .gi-more { font-size: 12px; color: var(--text-faint); padding: 6px 0; }
  .gi-symbols .ast-sym-card { display: block; width: 100%; text-align: left; border: none; background: none; font-family: inherit; cursor: pointer; }
  .graph-search {
    display: inline-flex; align-items: center; gap: 6px; margin-left: 4px; padding: 0 8px;
    color: var(--text-faint); border-left: 1px solid var(--border);
  }
  .graph-search input {
    width: 120px; background: none; border: none; outline: none; color: var(--heading);
    font-size: 12px; font-family: inherit; padding: 5px 0;
  }
  .graph-search input::placeholder { color: var(--text-faint); }
  .inspector-stat-line {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text-muted);
    margin: 0 0 14px;
    font-variant-numeric: tabular-nums;
  }
  .ast-sym-card {
    background: transparent;
    border: none;
    border-bottom: 1px solid var(--border);
    padding: 8px 4px;
    cursor: pointer;
    transition: background 0.1s;
    border-radius: 4px;
  }
  .ast-sym-card:hover { background: var(--surface); }
  .ast-sym-ln { font-family: var(--font-mono); font-size: 10.5px; color: var(--text-faint); margin-bottom: 2px; }
  .ast-sym-sig { font-family: var(--font-mono); font-size: 11.5px; color: var(--heading); overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere; }

  /* Ultra-Minimal Sync View */
  #syncView { display: none; height: calc(100vh - 48px); overflow-y: auto; padding: 28px 48px 80px; background: var(--bg); }
  #syncView.active { display: block; }
  .sync-shell { max-width: 720px; margin: 0 auto; }
  .sync-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 14px 0 18px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 28px;
  }
  .sync-metrics {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 18px;
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--heading);
    font-variant-numeric: tabular-nums;
  }
  .sync-metric-item {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .sync-metric-sep { color: var(--border-strong); user-select: none; }
  .sync-metric-muted { color: var(--text-muted); }
  .sync-actions { display: flex; align-items: center; gap: 6px; }
  .sync-section { margin-bottom: 28px; }
  .sync-section-head {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-faint);
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border);
  }
  .event-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 11px 0;
    border-bottom: 1px solid var(--border);
    font-size: 13px;
  }
  .event-time { font-family: var(--font-mono); font-size: 11.5px; color: var(--text-faint); flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .sync-quiet-line {
    padding: 14px 0;
    font-size: 12.5px;
    color: var(--text-faint);
  }
  .reanchor-link {
    display: inline-flex;
    align-items: center;
    background: var(--cite-bg);
    border: none;
    color: var(--cite-fg);
    font-family: var(--font-mono);
    font-size: 11.5px;
    padding: 2px 7px;
    border-radius: 6px;
    cursor: pointer;
    margin: 4px 6px 0 0;
    transition: background 0.12s;
  }
  .reanchor-link:hover { background: var(--cite-bg-hover); }
  .reanchor-move { color: var(--text-faint); margin-left: 8px; font-variant-numeric: tabular-nums; }
  .reanchor-arrow { margin: 0 4px; color: var(--text-faint); }

  /* Command-K Floating Modal (Generous Radius, No Footer Bloat) */
  .cmdk-backdrop {
    position: fixed;
    inset: 0;
    background: var(--cmdk-overlay);
    z-index: 70;
    display: none;
    align-items: flex-start;
    justify-content: center;
    padding-top: 13vh;
  }
  .cmdk-backdrop.open { display: flex; }
  .cmdk-dialog {
    width: min(560px, 92vw);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 20px;
    box-shadow: var(--shadow-md);
    overflow: hidden;
  }
  .cmdk-input-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--border);
  }
  .cmdk-input {
    flex: 1;
    border: none;
    outline: none;
    background: transparent;
    color: var(--heading);
    font-size: 14px;
    font-family: inherit;
  }
  .cmdk-input::placeholder { color: var(--text-faint); }
  .cmdk-list { max-height: 360px; overflow-y: auto; padding: 8px; }
  .cmdk-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 12px;
    border-radius: 10px;
    cursor: pointer;
  }
  .cmdk-item:hover, .cmdk-item.selected { background: var(--surface-hover); }
  .cmdk-item-main { min-width: 0; }
  .cmdk-item-title { font-size: 13px; font-weight: 500; color: var(--heading); display: flex; align-items: center; gap: 6px; }
  .cmdk-item-sub { font-size: 11.5px; color: var(--text-muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cmdk-type { font-family: var(--font-mono); font-size: 11px; color: var(--text-faint); flex-shrink: 0; }

  /* Minimal Toast */
  .live-toast {
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 80;
    display: none;
    align-items: center;
    gap: 8px;
    background: var(--ink);
    color: var(--ink-fg);
    padding: 8px 14px;
    border-radius: 10px;
    font-size: 12px;
    font-weight: 500;
    box-shadow: var(--shadow-md);
  }
  .live-toast.show { display: inline-flex; }

  /* Responsive Breakpoints */
  @media (max-width: 1160px) {
    .workspace { grid-template-columns: minmax(0, 1fr); }
    aside.right-toc#rightToc { display: none; }
    .doc-scroll { padding: 24px 32px 84px; }
  }
  @media (max-width: 900px) {
    .app-shell { grid-template-columns: minmax(0, 1fr); }
    .mobile-menu-btn { display: inline-flex; }
    .cmdk-kbd { display: none; }
    .sidebar-shell {
      position: fixed;
      top: 0;
      left: 0;
      width: 268px;
      height: 100vh;
      z-index: 45;
      transform: translateX(-105%);
      transition: transform 0.18s ease;
      box-shadow: var(--shadow-md);
    }
    .sidebar-shell.mobile-open { transform: translateX(0); }
    header.topbar { padding: 0 16px; }
    .doc-scroll { padding: 20px 20px 72px; }
    #graphView.active { grid-template-columns: 1fr; grid-template-rows: 1fr 250px; }
    #graphInspector { border-left: none; border-top: 1px solid var(--border); }
    #syncView { padding: 20px 20px 64px; }
  }
  /* ─── Notion-style layer: warm neutrals + Notion's colour tokens ─── */
  :root,
  [data-theme="dark"] {
    --bg: #191919;
    --sidebar-bg: #202020;
    --surface: #2c2c2c;
    --surface-active: #2f2f2f;
    --surface-hover: #373737;
    --diagram-bg: #1d1d1d;
    --code-bg: #202020;
    --border: rgba(255, 255, 255, 0.094);
    --border-strong: rgba(255, 255, 255, 0.16);
    --heading: rgba(255, 255, 255, 0.92);
    --text: rgba(255, 255, 255, 0.81);
    --text-muted: rgba(255, 255, 255, 0.5);
    --text-faint: rgba(255, 255, 255, 0.32);
    --accent-soft: rgba(255, 255, 255, 0.055);
    --accent-hover: rgba(255, 255, 255, 0.1);
    --btn-primary-bg: #2383e2;
    --btn-primary-fg: #ffffff;
    --btn-primary-hover: #0077d4;
    --kw: #c792ea;
    --str: #a5d6a7;
    --cmt: #6b6b6b;
    --num: #f78c6c;
    --inline-code-fg: #ff7369;
    --inline-code-bg: rgba(135, 131, 120, 0.15);
    --n-gray: #9b9b9b;      --n-gray-bg: #2f2f2f;
    --n-brown: #ba856f;     --n-brown-bg: #4a3228;
    --n-orange: #c77d48;    --n-orange-bg: #5c3b23;
    --n-yellow: #ca9849;    --n-yellow-bg: #564328;
    --n-green: #529e72;     --n-green-bg: #243d30;
    --n-blue: #379ad3;      --n-blue-bg: #143a4e;
    --n-purple: #9d68d3;    --n-purple-bg: #3c2d49;
    --n-pink: #d15796;      --n-pink-bg: #4e2c3c;
    --n-red: #df5452;       --n-red-bg: #522e2a;
    --font-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Helvetica, Arial, sans-serif;
  }
  [data-theme="light"] {
    --bg: #ffffff;
    --sidebar-bg: #f7f7f5;
    --surface: #f1f1ef;
    --surface-active: rgba(55, 53, 47, 0.08);
    --surface-hover: rgba(55, 53, 47, 0.12);
    --diagram-bg: #fbfbfa;
    --code-bg: #f7f6f3;
    --border: rgba(55, 53, 47, 0.09);
    --border-strong: rgba(55, 53, 47, 0.16);
    --heading: #37352f;
    --text: #37352f;
    --text-muted: rgba(55, 53, 47, 0.65);
    --text-faint: rgba(55, 53, 47, 0.45);
    --accent-soft: rgba(55, 53, 47, 0.06);
    --accent-hover: rgba(55, 53, 47, 0.1);
    --btn-primary-bg: #2383e2;
    --btn-primary-fg: #ffffff;
    --btn-primary-hover: #0077d4;
    --kw: #7c3aed;
    --str: #448361;
    --cmt: #9b9a97;
    --num: #d9730d;
    --inline-code-fg: #eb5757;
    --inline-code-bg: rgba(135, 131, 120, 0.15);
    --n-gray: #787774;      --n-gray-bg: #f1f1ef;
    --n-brown: #9f6b53;     --n-brown-bg: #f4eeee;
    --n-orange: #d9730d;    --n-orange-bg: #fbecdd;
    --n-yellow: #cb912f;    --n-yellow-bg: #fbf3db;
    --n-green: #448361;     --n-green-bg: #edf3ec;
    --n-blue: #337ea9;      --n-blue-bg: #e7f3f8;
    --n-purple: #9065b0;    --n-purple-bg: #f6f3f9;
    --n-pink: #c14c8a;      --n-pink-bg: #faf1f5;
    --n-red: #d44c47;       --n-red-bg: #fdebec;
  }

  /* sidebar */
  .brand-name { font-weight: 600; font-size: 14px; }
  .brand-mark {
    width: 22px; height: 22px; border-radius: 5px; margin-right: 8px; flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center;
    background: var(--n-blue-bg); color: var(--n-blue);
  }
  .nav-group-label { font-size: 12px; font-weight: 500; color: var(--text-faint); padding: 0 10px 4px; }
  .nav-item { align-items: center; padding: 4px 10px; font-size: 14px; color: var(--text-muted); border-radius: 6px; }
  .nav-item.active { background: var(--surface-active); color: var(--heading); font-weight: 500; }
  .nav-ico {
    width: 20px; height: 20px; border-radius: 4px; flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center;
  }

  /* top tabs */
  .seg-btn .seg-ico { display: inline-flex; }
  .seg-btn.active { background: var(--surface-active); }

  /* page header: Notion page icon + title + one tag */
  .page-icon {
    width: 56px; height: 56px; border-radius: 12px; margin: 18px 0 14px;
    display: flex; align-items: center; justify-content: center;
  }
  .article-title { font-size: 34px; font-weight: 700; line-height: 1.2; letter-spacing: -0.01em; margin: 0 0 12px; }
  .page-props { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 26px; }
  .page-subtitle { font-size: 17px; line-height: 1.55; color: var(--text-muted); margin: -4px 0 14px; }
  .n-tag {
    display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 7px; border-radius: 4px;
    font-size: 12px; line-height: 20px; white-space: nowrap; font-weight: 400;
  }

  /* body */
  article.markdown-body { font-size: 16px; line-height: 1.7; color: var(--text); }
  article h2 { font-size: 24px; font-weight: 600; border-bottom: none; padding-bottom: 0; margin: 34px 0 6px; }
  article h3 { font-size: 19px; font-weight: 600; margin: 24px 0 4px; }
  article h4 { font-size: 16px; font-weight: 600; }
  article strong { font-weight: 600; }
  article code { color: var(--inline-code-fg); background: var(--inline-code-bg); border-radius: 4px; padding: 0.2em 0.4em; font-size: 85%; }
  article blockquote { border-left: 3px solid currentColor; color: var(--text); font-size: 16px; padding: 0 0 0 14px; }
  article table { font-size: 14px; }
  article th { background: var(--surface); color: var(--text-muted); padding: 8px 10px; border: 1px solid var(--border); }
  article td { padding: 8px 10px; border: 1px solid var(--border); }
  article th:last-child, article td:last-child { padding-right: 10px; }

  .callout {
    display: flex; gap: 10px; padding: 14px 16px 14px 12px; margin: 18px 0;
    border: none; border-radius: 6px; background: var(--n-gray-bg);
  }
  .callout-ico { flex-shrink: 0; width: 22px; display: flex; justify-content: center; padding-top: 2px; }
  .callout-main { min-width: 0; }
  .callout-title { font-size: 14px; font-weight: 600; margin-bottom: 2px; }
  .callout-body { font-size: 15px; color: var(--text); }
  .callout-body code { color: inherit; background: rgba(135, 131, 120, 0.15); }
  .callout-important { background: var(--n-yellow-bg); }
  .callout-important .callout-ico, .callout-important .callout-title { color: var(--n-yellow); }
  .callout-note { background: var(--n-blue-bg); }
  .callout-note .callout-ico, .callout-note .callout-title { color: var(--n-blue); }
  .callout-tip { background: var(--n-green-bg); }
  .callout-tip .callout-ico, .callout-tip .callout-title { color: var(--n-green); }
  .callout-warning { background: var(--n-orange-bg); }
  .callout-warning .callout-ico, .callout-warning .callout-title { color: var(--n-orange); }
  .callout-caution { background: var(--n-red-bg); }
  .callout-caution .callout-ico, .callout-caution .callout-title { color: var(--n-red); }

  /* source citations read like Notion link mentions */
  .cite-pill { background: var(--n-blue-bg); color: var(--n-blue); border-radius: 4px; }
  .cite-pill:hover { background: var(--n-blue-bg); filter: brightness(0.96); text-decoration: underline; }
  [data-theme="dark"] .cite-pill:hover { filter: brightness(1.15); }
  .doc-link-pill { border-bottom-color: var(--n-blue); color: var(--n-blue); }
  .toc-link:hover { color: var(--n-blue); }

  .primary-btn { background: var(--btn-primary-bg); color: var(--btn-primary-fg); }
  .primary-btn:hover { background: var(--btn-primary-hover); }

  /* sync page */
  .reanchor-link { background: var(--n-blue-bg); color: var(--n-blue); border-radius: 4px; }
  .reanchor-link .reanchor-move, .reanchor-link .reanchor-arrow { color: inherit; opacity: 0.7; }
  .sync-section-head { font-size: 14px; font-weight: 600; color: var(--heading); }

  /* graph legend + inspector */
  .g-pill { font-family: var(--font-sans); border-radius: 4px; }
  .g-dot { width: 8px; height: 8px; border-radius: 2px; }
  .gi-title { font-size: 18px; font-weight: 600; }
</style>
</head>
<body>
<div class="app-shell">
  <aside class="sidebar-shell" id="sidebarShell">
    <div class="sidebar-head">
      <span class="brand-mark" id="brandMark"></span><span class="brand-name" id="repoNameLabel"></span>
    </div>
    <nav class="left-nav" id="leftNav"></nav>
  </aside>
  <div class="main-pane">
    <header class="topbar">
      <div class="topbar-left">
        <button type="button" class="mobile-menu-btn" id="mobileMenuBtn" title="目录"></button>
        <div class="seg-tabs" role="tablist">
          <button type="button" class="seg-btn active" id="tabWikiBtn"></button>
          <button type="button" class="seg-btn" id="tabGraphBtn"></button>
          <button type="button" class="seg-btn" id="tabSyncBtn"></button>
        </div>
      </div>
      <div class="header-actions">
        <button type="button" class="live-dot-btn" id="liveStatusPill" title="同步状态"></button>
        <button type="button" class="cmdk-trigger" id="cmdkTriggerBtn" title="搜索 (⌘K)"></button>
        <button type="button" class="sq-btn" id="themeToggleBtn" title="切换主题"></button>
      </div>
    </header>
    <div class="workspace" id="wikiView">
      <div class="doc-scroll" id="docScroll">
        <article class="markdown-body" id="docArticle"></article>
        <div class="pager" id="docPager"></div>
      </div>
      <aside class="right-toc" id="rightToc"></aside>
    </div>
    <div id="graphView">
      <div class="graph-stage">
        <div class="graph-toolbar" id="graphToolbar"></div>
        <canvas id="depCanvas" style="width:100%;height:100%;display:block;cursor:grab"></canvas>
        <div class="graph-legend" id="graphLegend"></div>
      </div>
      <aside class="right-toc" id="graphInspector"></aside>
    </div>
    <div id="syncView">
      <div class="sync-shell" id="syncShell"></div>
    </div>
  </div>
</div>
<div class="overlay-backdrop" id="overlayBackdrop"></div>
<div class="cmdk-backdrop" id="cmdkBackdrop">
  <div class="cmdk-dialog" role="dialog" aria-modal="true">
    <div class="cmdk-input-row">
      <span id="cmdkSearchIcon" style="color:var(--text-faint);display:inline-flex"></span>
      <input type="text" class="cmdk-input" id="cmdkInput" placeholder="搜索..." autocomplete="off" />
    </div>
    <div class="cmdk-list" id="cmdkList"></div>
  </div>
</div>
<div class="code-drawer" id="codeDrawer">
  <div class="drawer-head">
    <div class="drawer-path" id="drawerTitle"></div>
    <div style="display:flex;gap:4px;flex-shrink:0">
      <button type="button" class="ghost-btn" id="expandFullFileBtn"></button>
      <button type="button" class="ghost-btn" id="copyPromptBtn"></button>
      <button type="button" class="sq-btn" id="closeDrawerBtn" title="关闭"></button>
    </div>
  </div>
  <div class="drawer-body" id="drawerBody"></div>
</div>
<div class="live-toast" id="liveToast"></div>
<script>
const PORTAL = ${safeJson};
${clientJs}
</script>
</body>
</html>`;
}
