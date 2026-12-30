#!/usr/bin/env node
import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ParseCache } from './cache.mjs';
import {
  analyzeArchitectureMetrics,
  buildRepositoryIndex,
  computePersonalizedPageRank,
} from './graph.mjs';
import { startLiveWikiServer } from './live-server.mjs';
import { createWikiBlueprint, DEFAULT_MAX_MODULES, extractModuleEvidencePack } from './planner.mjs';
import { compileInteractiveWikiSite } from './site-builder.mjs';
import { lintWikiPage } from './lint.mjs';
import {
  acceptWikiPages,
  ensureGitExclude,
  inspectAndQueryWiki,
  installPostCommitHook,
  inspectFileSymbolsFast,
  locateCodeFromWikiFast,
  resolveWikiDir,
  syncWikiAstDeterministic,
  writeVerifiedWikiPage,
} from './sync.mjs';

const SERVER_NAME = 'mcode-repowiki';
const SERVER_VERSION = '0.6.0';

const sharedCache = new ParseCache();
const contextMemo = new Map();
const activeLiveServers = new Map();
const MEMO_TTL_MS = 12000;

async function getAnalyzedRepo(repoRoot, options = {}) {
  const absRoot = path.resolve(repoRoot);
  if (!existsSync(absRoot) || !statSync(absRoot).isDirectory()) {
    throw new Error(`Repository path does not exist or is not a directory: ${absRoot}`);
  }
  const key = `${absRoot}::${options.maxModules ?? DEFAULT_MAX_MODULES}`;
  const now = Date.now();
  const hit = contextMemo.get(key);
  if (hit && now - hit.ts < MEMO_TTL_MS && !options.forceRefresh) {
    return hit.value;
  }

  const index = await buildRepositoryIndex(absRoot, { includeTests: true }, sharedCache);
  const ppr = computePersonalizedPageRank(index);
  const arch = analyzeArchitectureMetrics(index, ppr.ranks);
  const blueprint = createWikiBlueprint(index, arch, ppr, {
    maxModules: options.maxModules ?? DEFAULT_MAX_MODULES,
  });

  const value = { index, ppr, arch, blueprint };
  contextMemo.set(key, { ts: now, value });
  if (contextMemo.size > 6) {
    contextMemo.delete(contextMemo.keys().next().value);
  }
  return value;
}

function resolveTargetRepoPath(args = {}) {
  for (const cand of [args.repo_path, process.env.MINIMAX_PROJECT_DIR, process.cwd()]) {
    if (typeof cand === 'string' && cand.trim()) return path.resolve(cand.trim());
  }
  return process.cwd();
}

// ─── MCP Tool Schema Definitions ────────────────────────────────────────────

export const TOOL_DEFINITIONS = [
  {
    name: 'wiki_locate',
    description:
      'Call FIRST for any code question and before any code change (adding a feature, fixing, refactoring, impact analysis), even if the package or folder is known; replaces rounds of grep/glob/read. `query`: verified [file:L-L] targets with live code. `file` (a file or folder): symbol outline, its package and test scripts, and every file that imports it, grouped by package. `file` + `symbol`: the exact current body, where it is re-exported, and every file that imports it (resolved through package entries and re-exports, with line numbers; same-named words that are not imports are left out) — use it to copy an existing sibling or to list what a change breaks.',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: { type: 'string', description: 'Absolute repo root path.' },
        query: { type: 'string', description: 'Search query (keywords, question, or symbol).' },
        queries: {
          type: 'array',
          items: { type: 'string' },
          description: 'Batch multiple subsystem queries in one call.',
        },
        file: {
          type: 'string',
          description: 'Relative file or folder path: omit symbol for the outline and importers; pass symbol for its body and importers.',
        },
        symbol: {
          type: 'string',
          description: 'Optional exact symbol name (e.g. "SessionEntry") to inspect body or trace downstream reference lines.',
        },
        wiki_dir: { type: 'string', description: 'Optional Wiki directory.' },
      },
      required: ['repo_path'],
      additionalProperties: false,
    },
  },
  {
    name: 'wiki_plan',
    description:
      'Inspect architecture & Wiki freshness: omit module_id for repo blueprint + freshness report (which chapter cites code that changed, and how to update it); pass module_id ("architecture" or a module ID) for its grounded code evidence pack; pass sync:true for 0-token line-number healing; pass mark_reviewed to confirm chapters are still correct.',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: { type: 'string', description: 'Absolute repo root path.' },
        module_id: { type: 'string', description: 'Optional module ID (or "architecture") to fetch code evidence.' },
        sync: { type: 'boolean', description: 'Run 0-token AST line-drift sync and update delta symbol index, then report chapters whose cited code changed.' },
        mark_reviewed: {
          type: 'array',
          items: { type: 'string' },
          description: 'Chapter paths (or ["all"]) you checked against the current code and found still correct; clears their "cited code changed" flag without rewriting them.',
        },
        max_modules: { type: 'integer', minimum: 2, maximum: 10, description: 'Max L3 modules (default 10; packages with >= 10% of the code always get their own chapter).' },
        max_excerpt_chars: { type: 'integer', minimum: 3000, maximum: 36000, description: 'Excerpt char budget.' },
        wiki_dir: { type: 'string', description: 'Optional Wiki directory.' },
      },
      required: ['repo_path'],
      additionalProperties: false,
    },
  },
  {
    name: 'wiki_write_page',
    description: 'Write a `.repowiki/*.md` chapter. Checks every `[file:L-L]` citation against the code, records which symbol each one points at (so line numbers follow later code moves), and returns writing-quality warnings to fix in a follow-up call.',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: { type: 'string', description: 'Absolute repo root path.' },
        page_path: { type: 'string', description: 'Relative .md path inside Wiki.' },
        title: { type: 'string', description: 'Chapter title.' },
        content: { type: 'string', description: 'Markdown content.' },
        wiki_dir: { type: 'string', description: 'Optional Wiki directory.' },
      },
      required: ['repo_path', 'page_path', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: 'wiki_serve',
    description:
      'Compile `.repowiki/index.html` + blast-radius index and start/stop the local real-time Wiki server (`http://127.0.0.1:<port>`). Set build_only:true to compile without starting a server.',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: { type: 'string', description: 'Absolute repo root path.' },
        port: { type: 'integer', minimum: 1024, maximum: 65535, description: 'Port (default 4321).' },
        build_only: { type: 'boolean', description: 'Compile HTML + impact index only without starting a server.' },
        stop: { type: 'boolean', description: 'Stop running server.' },
        wiki_dir: { type: 'string', description: 'Optional Wiki directory.' },
      },
      required: ['repo_path'],
      additionalProperties: false,
    },
  },
];

export function getAdvertisedTools() {
  if (String(process.env.REPOWIKI_MCP_MODE || '').toLowerCase() === 'router') {
    return TOOL_DEFINITIONS.filter((t) => t.name === 'wiki_locate' || t.name === 'wiki_plan');
  }
  return TOOL_DEFINITIONS;
}

// ─── Tool Execution Dispatcher ──────────────────────────────────────────────

/** Agent-facing freshness report: which chapters cite code that changed, and what to do. */
function formatFreshness(status) {
  if (!status?.exists || !status.totalPages) return [];
  const stale = status.stalePages || [];
  const moved = status.linesNeedingSync || [];
  const lines = [
    '## Wiki Freshness',
    `- ${status.freshPages.length}/${status.totalPages} chapters match the code they cite.`,
  ];
  if (moved.length > 0) {
    const n = moved.reduce((a, m) => a + m.citations.length, 0);
    lines.push(`- ${n} citation(s) in ${moved.length} chapter(s) only moved lines: \`wiki_plan\` with \`sync: true\` fixes them (0 tokens).`);
  }
  if (stale.length === 0) {
    if (moved.length === 0) lines.push('- No cited code has changed since the chapters were written.');
    return lines;
  }
  lines.push(`- ${stale.length} chapter(s) cite code that has changed since they were written; their prose may be out of date:`);
  for (const sp of stale.slice(0, 12)) {
    lines.push(`  - \`${sp.page}\``);
    const items = [
      ...(sp.changedCitations || []).map((c) => `changed: ${c.symbol ? `\`${c.symbol}\` ` : ''}\`${c.file}:${c.lines}\``),
      ...(sp.brokenCitations || []).map((c) => `${c.reason === 'file-missing' ? 'file gone' : 'range gone'}: \`${c.file}:${c.lines}\``),
    ];
    if (items.length === 0) items.push(`source changed: ${sp.dirtySourceFiles.map((f) => `\`${f}\``).join(', ')}`);
    for (const it of items.slice(0, 6)) lines.push(`    - ${it}`);
    if (items.length > 6) lines.push(`    - … ${items.length - 6} more`);
  }
  lines.push(
    '',
    '### How to update these chapters',
    '1. `wiki_plan` with `sync: true` first, so every line number is current.',
    '2. For each changed citation: `wiki_locate` with `file` + `symbol` to read the code as it is now, and compare it with the paragraph that cites it.',
    '3. Edit only what is now wrong, keep everything else, and save the whole chapter with `wiki_write_page` (this re-records its citations).',
    '4. If a chapter is still correct as written, call `wiki_plan` with `mark_reviewed: ["<chapter path>"]` instead of rewriting it.',
  );
  return lines;
}

function enableAutoSync(repoRoot, wikiDir) {
  try {
    ensureGitExclude(repoRoot, wikiDir);
    return installPostCommitHook(repoRoot);
  } catch {
    return { installed: false };
  }
}

function formatBlueprintOutput(bp, wikiDir) {
  const lines = [];
  lines.push(`# Repo Wiki Blueprint: ${bp.repoName}`);
  lines.push(`- **Repository Root**: \`${bp.repoRoot}\``);
  lines.push(`- **Wiki Output Directory**: \`${wikiDir}\``);
  lines.push(`- **Scale**: ${bp.stats.fileCount} files · ${bp.stats.totalLines.toLocaleString()} LOC · ${bp.stats.totalSymbols.toLocaleString()} AST symbols (analyzed in ${bp.stats.elapsedMs}ms)`);
  const langs = Object.entries(bp.languageCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([l, c]) => `${l} (${c})`)
    .join(', ');
  lines.push(`- **Languages**: ${langs}`);
  if (bp.workspaceMeta.primaryTechStack.length > 0) {
    lines.push(`- **Tech Stack**: ${bp.workspaceMeta.primaryTechStack.join(', ')}`);
  }
  if (bp.workspaceMeta.packages.length > 1) {
    lines.push(
      `- **Monorepo Packages (${bp.workspaceMeta.packages.length})**: ${bp.workspaceMeta.packages.slice(0, 12).map((p) => `\`${p.name}\` (${p.dir || '.'})`).join(', ')}`,
    );
  }
  lines.push('');

  if (bp.rootReadmePreview) {
    lines.push('## Existing Project README Excerpt');
    lines.push('```text');
    lines.push(bp.rootReadmePreview.slice(0, 1100));
    lines.push('```');
    lines.push('');
  }

  lines.push('## Grounded System Architecture Diagram (Embed & Refine in `01-architecture/01-system-overview.md`)');
  lines.push('```mermaid');
  lines.push(bp.architectureMermaid);
  lines.push('```');
  lines.push('');

  lines.push('## Partitioned Core Modules (Call `wiki_plan` with `module_id` for Each)');
  for (const m of bp.modules) {
    lines.push(
      `- **\`${m.id}\` (${m.title})** — ${m.layerKind} · ${m.fileCount} files, ${m.lineCount.toLocaleString()} LOC, PageRank ${m.pageRankPct}%, in:${m.fanIn}/out:${m.fanOut}, $I=${m.instability}$ · key files: ${m.topFiles.slice(0, 4).map((f) => `\`${f}\``).join(', ')}`,
    );
  }
  lines.push('');

  if (bp.cycles.length > 0) {
    lines.push(`## Circular Dependency Findings (${bp.cycles.length} cycle(s) — Document in \`01-architecture/03-dependencies-and-boundaries.md\`)`);
    for (const c of bp.cycles.slice(0, 5)) {
      lines.push(`- Cycle (${c.size} files): ${c.witnessCycle.map((p) => `\`${p}\``).join(' → ')}`);
    }
    lines.push('');
  } else {
    lines.push('## Circular Dependency Findings\n- **0 circular import cycles detected** (Clean DAG).\n');
  }

  lines.push(`## Planned 4-Level Hierarchical Wiki Pages (${bp.pages.length} Chapters)`);
  for (const p of bp.pages) {
    const modTag = p.moduleId ? ` [module_id: \`${p.moduleId}\`]` : '';
    lines.push(`- **[L${p.level} · ${p.section}]** \`${p.docPath}\` — **${p.title}**${modTag}\n  _${p.purpose}_`);
  }
  lines.push('');
  lines.push(
    '> **Next Step**: Call `wiki_plan` with `module_id: "architecture"` and then with each `module_id` above to get its code evidence pack (delegate modules in parallel to subagents on large repos). Read the key files it lists, write every planned page via `wiki_write_page` in the user\'s language — follow the overview and module chapter structures in the skill, and fix the **Writing Checks** each `wiki_write_page` call returns — then compile and open the reader via `wiki_serve`.',
  );

  return `${lines.join('\n')}\n`;
}

export async function executeTool(name, rawArgs = {}) {
  const repoRoot = resolveTargetRepoPath(rawArgs);
  const wikiDir = resolveWikiDir(repoRoot, rawArgs.wiki_dir);

  if (name === 'wiki_locate') {
    const explicitSymbol = rawArgs.symbol ? String(rawArgs.symbol).trim() : '';
    if (rawArgs.file) {
      return inspectFileSymbolsFast(repoRoot, wikiDir, String(rawArgs.file), explicitSymbol);
    }
    const batch = Array.isArray(rawArgs.queries) && rawArgs.queries.length > 0
      ? rawArgs.queries.map((x) => String(x).trim()).filter(Boolean)
      : rawArgs.query
        ? [String(rawArgs.query).trim()]
        : explicitSymbol
          ? [explicitSymbol]
          : [];
    if (batch.length === 0) throw new Error('`query`, `queries`, or `symbol` is required for wiki_locate.');

    if (batch.length > 1) {
      const parts = batch.slice(0, 6).map((qItem, idx) => {
        const hit = locateCodeFromWikiFast(repoRoot, wikiDir, qItem, 3, { symbol: explicitSymbol });
        return `## Batch Query ${idx + 1}: "${qItem}"\n${hit || 'No Wiki index found.'}`;
      });
      return `${parts.join('\n\n---\n\n')}\n`;
    }

    const q = batch[0];
    const fastHit = locateCodeFromWikiFast(repoRoot, wikiDir, q, 6, { symbol: explicitSymbol });
    if (fastHit) return `${fastHit}\n`;

    // Fallback when no .repowiki exists yet: rank AST symbols & PageRank hubs directly!
    const { index, ppr } = await getAnalyzedRepo(repoRoot);
    const qLower = q.toLowerCase();
    const hits = [];
    for (let i = 0; i < index.files.length; i += 1) {
      const f = index.files[i];
      if (f.isTest) continue;
      const pf = index.parsedFiles[i];
      const baseBoost = f.relPath.toLowerCase().includes(qLower) ? 10 : 0;
      for (const s of pf.symbols) {
        if (baseBoost > 0 || s.signature.toLowerCase().includes(qLower)) {
          hits.push({
            relPath: f.relPath,
            lineStart: s.lineStart,
            lineEnd: s.lineEnd,
            sig: s.signature,
            score: baseBoost + (ppr.ranks[i] ?? 0) * 100,
          });
        }
      }
    }
    hits.sort((a, b) => b.score - a.score);
    const lines = [`# RepoWiki AST Fallback Router (No .repowiki built yet)`];
    for (const h of hits.slice(0, 6)) {
      lines.push(`- \`${h.relPath}\` **L${h.lineStart}-L${h.lineEnd}** — \`${h.sig}\``);
    }
    return `${lines.join('\n')}\n`;
  }

  if (name === 'wiki_plan') {
    if (Array.isArray(rawArgs.mark_reviewed) && rawArgs.mark_reviewed.length > 0) {
      const { index } = await getAnalyzedRepo(repoRoot, { forceRefresh: true });
      const all = rawArgs.mark_reviewed.includes('all');
      const accepted = acceptWikiPages(repoRoot, wikiDir, index, all ? null : rawArgs.mark_reviewed);
      const status = inspectAndQueryWiki(repoRoot, wikiDir, index, '');
      return [
        `Marked ${accepted.length} chapter(s) as checked against the current code: ${accepted.map((p) => `\`${p}\``).join(', ') || 'none (check the paths)'}.`,
        '',
        ...formatFreshness(status),
        '',
      ].join('\n');
    }
    if (rawArgs.sync) {
      const syncRes = syncWikiAstDeterministic(repoRoot, wikiDir);
      const { index } = await getAnalyzedRepo(repoRoot, { forceRefresh: true });
      const status = inspectAndQueryWiki(repoRoot, wikiDir, index, '');
      return [
        `# Line Sync Completed (${syncRes.elapsedMs}ms, 0 tokens)`,
        `- **Changed files re-parsed**: ${syncRes.syncedFiles.length} (${syncRes.syncedFiles.slice(0, 6).join(', ') || 'none'})`,
        `- **Citations moved to their code's new lines**: ${syncRes.reanchoredCitations}`,
        '',
        ...formatFreshness(status),
        '',
      ].join('\n');
    }
    if (rawArgs.module_id) {
      const { index, ppr, blueprint } = await getAnalyzedRepo(repoRoot, { maxModules: rawArgs.max_modules });
      return extractModuleEvidencePack(index, ppr, blueprint, rawArgs.module_id, {
        maxExcerptChars: rawArgs.max_excerpt_chars,
      });
    }
    mkdirSync(wikiDir, { recursive: true });
    const { index, blueprint } = await getAnalyzedRepo(repoRoot, { maxModules: rawArgs.max_modules });
    const status = inspectAndQueryWiki(repoRoot, wikiDir, index, '');
    let prefix = '';
    if (status.exists && status.totalPages > 0) {
      const staleNote =
        status.stalePages.length > 0
          ? `${status.stalePages.length} stale (${status.stalePages.map((s) => `\`${s.page}\``).slice(0, 5).join(', ')})`
          : `all ${status.totalPages} chapters fresh`;
      prefix = [
        `> **Existing RepoWiki Detected**: ${status.freshPages.length}/${status.totalPages} fresh — ${staleNote}. Update only the chapters listed below instead of regenerating the Wiki.`,
        '',
        ...formatFreshness(status),
        '',
        '---',
        '',
      ].join('\n');
    }
    return `${prefix}${formatBlueprintOutput(blueprint, wikiDir)}`;
  }

  if (name === 'wiki_module_context') {
    if (!rawArgs.module_id) throw new Error('`module_id` is required.');
    const { index, ppr, blueprint } = await getAnalyzedRepo(repoRoot);
    return extractModuleEvidencePack(index, ppr, blueprint, rawArgs.module_id, {
      maxExcerptChars: rawArgs.max_excerpt_chars,
    });
  }

  if (name === 'wiki_write_page') {
    if (!rawArgs.page_path || !rawArgs.content) {
      throw new Error('Both `page_path` and `content` are required.');
    }
    const { index } = await getAnalyzedRepo(repoRoot);
    const res = writeVerifiedWikiPage(
      {
        repoRoot,
        wikiDir,
        pagePath: rawArgs.page_path,
        title: rawArgs.title,
        content: rawArgs.content,
      },
      index,
    );
    const lines = [
      `Saved Wiki chapter: \`${res.pagePath}\` ("${res.title}")`,
      `- **Location**: \`${res.absPath}\``,
      `- **Verified Source Citations**: ${res.citationCount} (${res.referencedFiles.length} distinct repo files linked in manifest.json)`,
    ];
    if (res.warnings.length > 0) {
      lines.push(`- **Citation / Diagram Warnings (${res.warnings.length})**:`);
      for (const w of res.warnings.slice(0, 8)) lines.push(`  - ${w}`);
    }
    const quality = lintWikiPage(res.pagePath, res.markdown, res.anchors);
    if (quality.length > 0) {
      lines.push(`- **Writing Checks (${quality.length})** — fix these and call \`wiki_write_page\` again with the whole chapter:`);
      for (const w of quality.slice(0, 8)) lines.push(`  - ${w}`);
    } else {
      lines.push('- **Writing Checks**: passed.');
    }
    return `${lines.join('\n')}\n`;
  }

  if (name === 'wiki_build_site') {
    const { index, arch, ppr } = await getAnalyzedRepo(repoRoot);
    const built = compileInteractiveWikiSite(index, arch, ppr, wikiDir);
    const fileUrl = pathToFileURL(built.htmlPath).href;
    const lines = [
      `# Interactive Repo Wiki Compiled Successfully`,
      `- **Portal HTML**: \`${built.htmlPath}\``,
      `- **Browser URL**: ${fileUrl}`,
      `- **Chapters Bundled**: ${built.pageCount} multi-level Markdown documents`,
      `- **Embedded Source Citation Windows**: ${built.snippetCount} clickable code previews`,
    ];
    if (built.warnings.length > 0) {
      lines.push(`- **Citation Audit Notes (${built.warnings.length})**:`);
      for (const w of built.warnings.slice(0, 6)) lines.push(`  - ${w}`);
    }
    lines.push('');
    lines.push(
      `Open \`${fileUrl}\` in the MiniMax Code Built-in Browser (or any browser) to read the multi-level Repo Wiki, inspect clickable \`[file:Lstart-Lend]\` source drawers, view SVG architecture/sequence diagrams, and explore the interactive dependency graph.`,
    );
    return `${lines.join('\n')}\n`;
  }

  if (name === 'wiki_status') {
    if (rawArgs.auto_sync) {
      const syncRes = syncWikiAstDeterministic(repoRoot, wikiDir);
      return [
        `# Deterministic Zero-Token AST Sync Completed (${syncRes.elapsedMs}ms)`,
        `- **Synced Changed/New Files**: ${syncRes.syncedFiles.length} (${syncRes.syncedFiles.slice(0, 6).join(', ') || 'none'})`,
        `- **Re-anchored Shifted Markdown Citations**: ${syncRes.reanchoredCitations}`,
        `- **Delta Symbol Index Page**: ${syncRes.deltaPagePath || 'unchanged'}`,
        '',
      ].join('\n');
    }
    const { index } = await getAnalyzedRepo(repoRoot);
    const status = inspectAndQueryWiki(repoRoot, wikiDir, index, rawArgs.query ?? '');
    if (!status.exists) return `${status.message}\n`;

    const lines = [
      `# Repo Wiki Status: ${index.repoName}`,
      `- **Wiki Directory**: \`${status.wikiDir}\``,
      `- **Git Sync**: recorded \`${status.recordedGitHead ?? 'n/a'}\` vs current \`${status.currentGitHead ?? 'n/a'}\``,
      `- **Fresh Chapters**: ${status.freshPages.length} / ${status.totalPages}`,
    ];
    lines.push('', ...formatFreshness(status));
    if (status.searchHits.length > 0) {
      lines.push('', `## Wiki Search Matches (${status.searchHits.length})`);
      for (const h of status.searchHits) {
        lines.push(`### \`${h.page}\` — ${h.heading}`);
        lines.push(h.snippet);
        lines.push('');
      }
    }
    return `${lines.join('\n')}\n`;
  }

  if (name === 'wiki_serve') {
    // Line numbers are re-synced after every commit by a post-commit hook (0 tokens).
    const hook = rawArgs.stop ? null : enableAutoSync(repoRoot, wikiDir);
    const hookLine = hook
      ? hook.installed
        ? '- **Auto-Sync After Commit**: on (`.git/hooks/post-commit`; remove with `node server/cli.mjs hook remove <repo>`).'
        : '- **Auto-Sync After Commit**: off (not a Git repository) — run `wiki_plan` with `sync: true` after code changes.'
      : '';
    if (rawArgs.build_only) {
      const built = await executeTool('wiki_build_site', { repo_path: repoRoot, wiki_dir: wikiDir });
      return `${built}${hookLine}\n`;
    }
    const srvKey = `${repoRoot}::${wikiDir}`;
    if (rawArgs.stop) {
      const existing = activeLiveServers.get(srvKey);
      if (!existing) return `No active RepoWiki Live Server was running for \`${repoRoot}\`.\n`;
      await existing.close();
      activeLiveServers.delete(srvKey);
      return `Stopped RepoWiki Live Server for \`${repoRoot}\`.\n`;
    }

    let inst = activeLiveServers.get(srvKey);
    if (!inst) {
      inst = await startLiveWikiServer({
        repoRoot,
        wikiDir,
        port: rawArgs.port ?? 4321,
        cache: sharedCache,
        autoInit: true,
        writeDiskHtml: true,
      });
      activeLiveServers.set(srvKey, inst);
    }

    const snap = inst.getSnapshot();
    return [
      `# RepoWiki Real-Time Server Active`,
      `- **Live URL**: ${inst.url}`,
      `- **Repository Watched**: \`${inst.repoRoot}\` (${snap.stats.fileCount} files)`,
      `- **Wiki Directory**: \`${inst.wikiDir}\` (${snap.pages.length} chapters)`,
      `- **Real-Time Capabilities**:`,
      `  1. Editing any repository source file triggers incremental AST + PageRank + SHA-1 drift tracking over SSE in <50ms.`,
      `  2. Writing or editing any \`.md\` chapter via \`wiki_write_page\` hot-reloads open browsers in place without page refresh.`,
      `  3. Clicking any source citation pill streams live lines directly from disk (\`/api/file\`).`,
      hookLine,
      '',
    ].join('\n');
  }

  throw new Error(`Unknown tool: ${name}`);
}

// ─── JSON-RPC 2.0 Dual-Framing Stdio Server ─────────────────────────────────

async function handleJsonRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  if (msg.id === undefined || msg.id === null) return null;

  const { id, method, params } = msg;

  try {
    if (method === 'initialize') {
      const clientProto = params?.protocolVersion;
      const supported = ['2025-06-18', '2025-03-26', '2024-11-05'];
      const protocolVersion = supported.includes(clientProto) ? clientProto : '2024-11-05';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        },
      };
    }

    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: getAdvertisedTools() } };

    if (method === 'tools/call') {
      try {
        const text = await executeTool(params?.name, params?.arguments ?? {});
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text }], isError: false },
        };
      } catch (toolErr) {
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: `RepoWiki error: ${toolErr.message}` }], isError: true },
        };
      }
    }

    if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: [] } };
    if (method === 'prompts/list') return { jsonrpc: '2.0', id, result: { prompts: [] } };

    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
  } catch (err) {
    return { jsonrpc: '2.0', id, error: { code: -32603, message: err?.message ?? 'Internal server error' } };
  }
}

export function startStdioServer() {
  let buffer = Buffer.alloc(0);
  let framingMode = null;
  let chain = Promise.resolve();

  const sendResponse = (payload) => {
    if (!payload) return;
    const json = JSON.stringify(payload);
    if (framingMode === 'content-length') {
      process.stdout.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  const dispatchParsed = (rawJson) => {
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return;
    }
    chain = chain.then(async () => {
      if (Array.isArray(parsed)) {
        const replies = (await Promise.all(parsed.map(handleJsonRpcMessage))).filter(Boolean);
        if (replies.length > 0) sendResponse(replies);
      } else {
        const reply = await handleJsonRpcMessage(parsed);
        if (reply) sendResponse(reply);
      }
    });
  };

  const drain = () => {
    while (buffer.length > 0) {
      if (!framingMode) {
        const preview = buffer.subarray(0, Math.min(buffer.length, 32)).toString('utf8').trimStart();
        if (!preview) return;
        framingMode = /^Content-Length:/iu.test(preview) ? 'content-length' : 'line';
      }
      if (framingMode === 'content-length') {
        const idxCR = buffer.indexOf('\r\n\r\n');
        const idxLF = buffer.indexOf('\n\n');
        let sepIdx = -1;
        let sepLen = 4;
        if (idxCR !== -1 && (idxLF === -1 || idxCR < idxLF)) {
          sepIdx = idxCR;
          sepLen = 4;
        } else if (idxLF !== -1) {
          sepIdx = idxLF;
          sepLen = 2;
        }
        if (sepIdx === -1) return;
        const m = buffer.subarray(0, sepIdx).toString('utf8').match(/Content-Length:\s*(\d+)/iu);
        if (!m) {
          buffer = buffer.subarray(sepIdx + sepLen);
          continue;
        }
        const len = Number.parseInt(m[1], 10);
        const start = sepIdx + sepLen;
        if (buffer.length < start + len) return;
        const body = buffer.subarray(start, start + len).toString('utf8');
        buffer = buffer.subarray(start + len);
        dispatchParsed(body);
      } else {
        const nl = buffer.indexOf('\n');
        if (nl === -1) return;
        const line = buffer.subarray(0, nl).toString('utf8').trim();
        buffer = buffer.subarray(nl + 1);
        if (line) dispatchParsed(line);
      }
    }
  };

  process.stdin.on('data', (c) => {
    buffer = Buffer.concat([buffer, c]);
    drain();
  });
  process.stdin.on('end', () => {
    chain.finally(async () => {
      for (const srv of activeLiveServers.values()) {
        await srv.close();
      }
      activeLiveServers.clear();
      sharedCache.close();
      process.exit(0);
    });
  });
}

// ─── CLI Mode (`node ./server/main.mjs --cli <plan|context|status|build> <repo>`) ───

async function runCli(argv) {
  const [cmd = 'plan', target = process.cwd(), arg3] = argv;
  const repoPath = path.resolve(target);
  if (cmd === 'plan') {
    process.stdout.write(await executeTool('wiki_plan', { repo_path: repoPath }));
  } else if (cmd === 'context') {
    process.stdout.write(await executeTool('wiki_module_context', { repo_path: repoPath, module_id: arg3 || 'architecture' }));
  } else if (cmd === 'status') {
    process.stdout.write(await executeTool('wiki_status', { repo_path: repoPath, query: arg3 }));
  } else if (cmd === 'build') {
    process.stdout.write(`${await executeTool('wiki_build_site', { repo_path: repoPath })}\n`);
  } else {
    process.stderr.write('Usage: node ./server/main.mjs --cli <plan|context|status|build> <repo_path> [module_id|query]\n');
    process.exitCode = 1;
  }
  sharedCache.close();
}

// Compare real file paths: URL.pathname would give `/C:/...` on Windows and `%20` for spaces,
// so the server would never start there.
const realOrSelf = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
const isMain = Boolean(process.argv[1]) && realOrSelf(process.argv[1]) === realOrSelf(fileURLToPath(import.meta.url));
if (isMain) {
  if (process.argv[2] === '--cli') {
    runCli(process.argv.slice(3)).catch((err) => {
      process.stderr.write(`Error: ${err.message}\n`);
      process.exit(1);
    });
  } else {
    startStdioServer();
  }
}
