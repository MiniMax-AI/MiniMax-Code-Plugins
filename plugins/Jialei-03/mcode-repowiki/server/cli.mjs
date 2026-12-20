#!/usr/bin/env node
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { generateStarterWiki } from './auto-init.mjs';
import { ParseCache } from './cache.mjs';
import {
  analyzeArchitectureMetrics,
  buildRepositoryIndex,
  computePersonalizedPageRank,
} from './graph.mjs';
import { startLiveWikiServer } from './live-server.mjs';
import { executeTool, startStdioServer } from './main.mjs';
import { createWikiBlueprint, DEFAULT_MAX_MODULES } from './planner.mjs';
import { compileInteractiveWikiSite } from './site-builder.mjs';
import {
  acceptWikiPages,
  ensureGitExclude,
  inspectAndQueryWiki,
  installPostCommitHook,
  removePostCommitHook,
  resolveWikiDir,
  syncWikiAstDeterministic,
} from './sync.mjs';

const CLI_VERSION = '0.6.0';

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === '-h' || tok === '--help') {
      flags.help = true;
    } else if (tok === '-v' || tok === '--version') {
      flags.version = true;
    } else if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq > 0) {
        flags[tok.slice(2, eq)] = tok.slice(eq + 1);
      } else {
        const key = tok.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('-')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (tok === '-p' && argv[i + 1]) {
      flags.port = argv[++i];
    } else if (tok === '-w' && argv[i + 1]) {
      flags.wiki = argv[++i];
    } else {
      positionals.push(tok);
    }
  }
  return { positionals, flags };
}

function printHelp() {
  process.stdout.write(`repowiki v${CLI_VERSION} — Real-Time Repository Wiki & Fast Code Router

Everyday Commands:
  repowiki [repo_path] [--port 4321] [--open]
      Start the live Wiki server (auto-initializes docs, keeps git status clean, enables 0-token post-commit sync).

  repowiki init [repo_path] [--force] [--no-hook]
      Generate grounded architecture Wiki + blast-radius index (<1s), hide .repowiki/ from git status, and install post-commit sync.

  repowiki locate [repo_path] "<query>"
      Jump directly to verified [file:L-L] code slices + downstream importers (blast radius).

Advanced:
  repowiki sync [repo_path]               Fix line numbers after code moved (0 tokens), then list chapters whose cited code changed.
  repowiki build [repo_path]              Recompile .repowiki/index.html + impact.json.
  repowiki status [repo_path] [--json]    Which chapters cite code that changed, and a prompt to update them.
  repowiki status [repo_path] --reviewed <page|all>
                                          Mark chapters as checked against the current code.
  repowiki hook <install|remove> [repo]   Manage the 0-token post-commit auto-sync hook.
  repowiki mcp                            Run MCP stdio server (set REPOWIKI_MCP_MODE=router for minimal 2-tool mode).
`);
}

/** Freshness report for a person at the terminal, ending with a prompt to paste into MiniMax Code. */
function formatFreshnessForPeople(status, repoRoot) {
  if (!status.exists) return `${status.message}\n`;
  const out = [];
  const stale = status.stalePages || [];
  const moved = status.linesNeedingSync || [];
  out.push(`Wiki 状态：${status.freshPages.length}/${status.totalPages} 篇与它引用的代码一致。`);
  if (moved.length > 0) {
    const n = moved.reduce((a, m) => a + m.citations.length, 0);
    out.push(`- ${n} 处引用只是行号变了：运行 \`repowiki sync ${repoRoot}\` 即可修正（不花 Token）。`);
  }
  if (stale.length === 0) {
    out.push(moved.length ? '' : '- 自章节写成以来，被引用的代码都没有变。', '');
    return out.join('\n');
  }
  out.push(`- ${stale.length} 篇引用的代码已经改了，文字说明可能过时：`);
  for (const sp of stale) {
    out.push(`  · ${sp.page}`);
    for (const c of (sp.changedCitations || []).slice(0, 5)) out.push(`      代码已改  ${c.symbol ? `${c.symbol}  ` : ''}${c.file}:${c.lines}`);
    for (const c of (sp.brokenCitations || []).slice(0, 5)) out.push(`      ${c.reason === 'file-missing' ? '文件已删' : '行号失效'}  ${c.file}:${c.lines}`);
  }
  out.push(
    '',
    '更新方法（二选一）：',
    '1. 让 MiniMax Code 更新，把下面这句话发给它：',
    `   用 mcode-repowiki 更新 ${repoRoot} 里过期的 Wiki 章节：先 wiki_plan sync，再按 wiki_plan 列出的变更逐条核对、只改过时的段落，用 wiki_write_page 保存。`,
    `2. 自己看过、确认文字仍然正确：repowiki status ${repoRoot} --reviewed <章节路径|all>`,
    '',
  );
  return out.join('\n');
}

function maybeOpenBrowser(url) {
  const cmd =
    process.platform === 'darwin'
      ? 'open'
      : process.platform === 'win32'
        ? 'cmd'
        : 'xdg-open';
  // `start` takes its first quoted argument as a window title, so pass an empty one.
  const args = process.platform === 'win32' ? ['/c', 'start', '""', url.replace(/&/gu, '^&')] : [url];
  execFile(cmd, args, () => {});
}

async function main() {
  const { positionals, flags } = parseCliArgs(process.argv.slice(2));
  if (flags.version) {
    process.stdout.write(`${CLI_VERSION}\n`);
    return;
  }
  const KNOWN_CMDS = new Set(['serve', 'init', 'build', 'plan', 'sync', 'locate', 'status', 'hook', 'mcp', 'help']);
  const firstPos = positionals[0];
  const isBareRepoArg = Boolean(firstPos && !KNOWN_CMDS.has(firstPos));
  const cmd = flags.help ? 'help' : isBareRepoArg ? 'serve' : firstPos || 'serve';
  const targetPos = isBareRepoArg ? firstPos : positionals[1];
  if (flags.help || cmd === 'help') {
    printHelp();
    return;
  }

  if (cmd === 'mcp') {
    startStdioServer();
    return;
  }

  if (cmd === 'hook') {
    const sub = positionals[1] === 'remove' ? 'remove' : 'install';
    const targetArg = positionals[1] === 'install' || positionals[1] === 'remove' ? positionals[2] : positionals[1];
    const targetRepo = path.resolve(targetArg || process.cwd());
    const selfCli = path.resolve(fileURLToPath(import.meta.url));
    if (sub === 'remove') {
      const r = removePostCommitHook(targetRepo);
      if (!r.removed) throw new Error(`Not a Git repository: ${targetRepo}`);
      process.stdout.write(`Removed repowiki post-commit hook from ${r.hookFile}\n`);
      return;
    }
    const r = installPostCommitHook(targetRepo, selfCli);
    if (!r.installed) throw new Error(`Not a Git repository: ${targetRepo}`);
    ensureGitExclude(targetRepo, resolveWikiDir(targetRepo, flags.wiki));
    process.stdout.write(`Installed automatic 0-token post-commit AST sync hook -> ${r.hookFile}\n`);
    return;
  }

  const repoRoot = path.resolve(targetPos || process.cwd());
  const wikiDir = resolveWikiDir(repoRoot, flags.wiki);
  const selfCli = path.resolve(fileURLToPath(import.meta.url));

  if (cmd === 'serve') {
    const port = flags.port ? Number.parseInt(String(flags.port), 10) : 4321;
    const srv = await startLiveWikiServer({
      repoRoot,
      wikiDir,
      port,
      host: String(flags.host || '127.0.0.1'),
      autoInit: true,
      writeDiskHtml: true,
    });
    const ex = ensureGitExclude(repoRoot, wikiDir);
    const hk = flags['no-hook'] ? { installed: false } : installPostCommitHook(repoRoot, selfCli);
    const snap = srv.getSnapshot();
    process.stdout.write(
      [
        `RepoWiki v${CLI_VERSION} — Real-Time Engine Running`,
        `  Live URL   : ${srv.url}`,
        `  Repository : ${srv.repoRoot} (${snap.stats.fileCount} files, ${snap.stats.totalSymbols} AST symbols)`,
        `  Wiki Dir   : ${srv.wikiDir} (${snap.pages.length} chapters)`,
        `  Git Hygiene: ${ex.excluded ? 'Clean (.git/info/exclude)' : 'Non-git / external dir'} · Auto-Sync: ${hk.installed ? 'ON (post-commit, 0 tokens)' : 'OFF'}`,
        `  Watching   : Source files + Markdown chapters via fs.watch & SSE`,
        `Press Ctrl+C to stop.\n`,
      ].join('\n'),
    );
    if (flags.open) maybeOpenBrowser(srv.url);

    const shutdown = async () => {
      await srv.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  const cache = new ParseCache();
  try {
    if (cmd === 'init') {
      const t0 = Date.now();
      const index = await buildRepositoryIndex(repoRoot, { includeTests: true }, cache);
      const ppr = computePersonalizedPageRank(index);
      const arch = analyzeArchitectureMetrics(index, ppr.ranks);
      const blueprint = createWikiBlueprint(index, arch, ppr, { maxModules: DEFAULT_MAX_MODULES });
      index.stats.elapsedMs = Date.now() - t0;

      const initRes = generateStarterWiki(
        repoRoot,
        wikiDir,
        { index, ppr, arch, blueprint },
        { force: Boolean(flags.force) },
      );
      const built = compileInteractiveWikiSite(index, arch, ppr, wikiDir);
      const ex = ensureGitExclude(repoRoot, wikiDir);
      const hk = flags['no-hook'] ? { installed: false } : installPostCommitHook(repoRoot, selfCli);
      process.stdout.write(
        [
          `Initialized RepoWiki (${built.pageCount} chapters, ${initRes.skipped ? 'reused existing' : 'generated fresh'}) -> ${built.htmlPath}`,
          `  Git Hygiene: ${ex.excluded ? 'Clean (.git/info/exclude)' : 'N/A'} · Auto-Sync: ${hk.installed ? 'ON (post-commit, 0 tokens)' : 'OFF'}`,
        ].join('\n') + '\n',
      );
      return;
    }

    if (cmd === 'build') {
      const out = await executeTool('wiki_build_site', { repo_path: repoRoot, wiki_dir: wikiDir });
      process.stdout.write(out);
      return;
    }

    if (cmd === 'plan') {
      const maxMods = flags['max-modules'] ? Number.parseInt(String(flags['max-modules']), 10) : DEFAULT_MAX_MODULES;
      const out = await executeTool('wiki_plan', {
        repo_path: repoRoot,
        wiki_dir: wikiDir,
        max_modules: maxMods,
      });
      process.stdout.write(out);
      return;
    }

    if (cmd === 'sync') {
      const res = syncWikiAstDeterministic(repoRoot, wikiDir);
      process.stdout.write(
        `Synced RepoWiki AST delta in ${res.elapsedMs}ms (${res.syncedFiles.length} files, ${res.reanchoredCitations} shifted citations healed, 0 LLM tokens).\n`,
      );
      if (!flags.quiet) {
        const index = await buildRepositoryIndex(repoRoot, { includeTests: true }, cache);
        process.stdout.write(formatFreshnessForPeople(inspectAndQueryWiki(repoRoot, wikiDir, index, ''), repoRoot));
      }
      return;
    }

    if (cmd === 'locate') {
      const q = positionals.slice(2).join(' ') || String(flags.query || '');
      const out = await executeTool('wiki_locate', {
        repo_path: repoRoot,
        wiki_dir: flags.wiki ? wikiDir : undefined,
        query: q,
      });
      process.stdout.write(out);
      return;
    }

    if (cmd === 'status') {
      if (flags.reviewed) {
        const index = await buildRepositoryIndex(repoRoot, { includeTests: true }, cache);
        const which = String(flags.reviewed);
        const accepted = acceptWikiPages(repoRoot, wikiDir, index, which === 'all' || which === 'true' ? null : which.split(','));
        process.stdout.write(`已标记为“已核对” ${accepted.length} 篇：${accepted.join('、') || '无（检查章节路径）'}\n`);
        process.stdout.write(formatFreshnessForPeople(inspectAndQueryWiki(repoRoot, wikiDir, index, ''), repoRoot));
        return;
      }
      if (!flags.json && !flags.query) {
        const index = await buildRepositoryIndex(repoRoot, { includeTests: true }, cache);
        process.stdout.write(formatFreshnessForPeople(inspectAndQueryWiki(repoRoot, wikiDir, index, ''), repoRoot));
        return;
      }
      if (flags.json) {
        const index = await buildRepositoryIndex(repoRoot, { includeTests: true }, cache);
        const st = inspectAndQueryWiki(repoRoot, wikiDir, index, String(flags.query || ''));
        process.stdout.write(`${JSON.stringify(st, null, 2)}\n`);
      } else {
        const out = await executeTool('wiki_status', {
          repo_path: repoRoot,
          wiki_dir: wikiDir,
          query: flags.query ? String(flags.query) : undefined,
        });
        process.stdout.write(out);
      }
      return;
    }

    process.stderr.write(`Unknown command "${cmd}". Run "repowiki --help" for usage.\n`);
    process.exitCode = 1;
  } finally {
    cache.close();
  }
}

main().catch((err) => {
  process.stderr.write(`repowiki error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
