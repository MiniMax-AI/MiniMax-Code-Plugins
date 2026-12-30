import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createSpecifierResolver,
  escapeRegExp,
  formatImporters,
  stripTrailingSlashes,
  traceImporters,
} from './importers.mjs';
import { parseSourceFile } from './parser.mjs';
import { EXT_TO_LANG } from './scanner.mjs';

const REGISTRY_FILE = path.join(os.homedir(), '.repowiki', 'registry.json');

function readWikiRegistry() {
  try {
    if (!existsSync(REGISTRY_FILE)) return {};
    return JSON.parse(readFileSync(REGISTRY_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
}

export function registerRepoWikiMapping(repoRoot, wikiDir) {
  try {
    const absRepo = path.resolve(repoRoot);
    const absWiki = path.resolve(wikiDir);
    const reg = readWikiRegistry();
    reg[absRepo] = absWiki;
    mkdirSync(path.dirname(REGISTRY_FILE), { recursive: true });
    writeFileSync(REGISTRY_FILE, `${JSON.stringify(reg, null, 2)}\n`, 'utf8');
  } catch {
    // Non-fatal if home dir is read-only
  }
}

export function resolveWikiDir(repoRoot, customWikiDir) {
  const absRoot = path.resolve(repoRoot);
  if (customWikiDir) {
    return path.isAbsolute(customWikiDir)
      ? path.resolve(customWikiDir)
      : path.resolve(absRoot, customWikiDir);
  }
  const inRepo = path.join(absRoot, '.repowiki');
  if (existsSync(path.join(inRepo, 'manifest.json')) || existsSync(inRepo)) {
    return inRepo;
  }
  const reg = readWikiRegistry();
  const mapped = reg[absRoot];
  if (mapped && existsSync(path.join(mapped, 'manifest.json'))) {
    return mapped;
  }
  return inRepo;
}

export function assertContainedPagePath(wikiDir, pagePath) {
  const cleanRel = String(pagePath)
    .replace(/\\/gu, '/')
    .replace(/^\/+/u, '')
    .replace(/^\.\/+/u, '');
  if (!cleanRel || cleanRel.includes('..') || !cleanRel.endsWith('.md')) {
    throw new Error(`Invalid wiki page path "${pagePath}": must be a relative .md path inside wiki directory.`);
  }
  const absTarget = path.resolve(wikiDir, cleanRel);
  const relBack = path.relative(wikiDir, absTarget);
  if (relBack.startsWith('..') || path.isAbsolute(relBack)) {
    throw new Error(`Page path "${pagePath}" escapes wiki directory.`);
  }
  return { cleanRel, absTarget };
}

export function getGitHeadCommit(repoRoot) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'rev-parse', '--short=10', 'HEAD'], {
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString('utf8')
      .trim();
  } catch {
    return null;
  }
}

export function hashFileSha1(absPath) {
  try {
    const buf = readFileSync(absPath);
    return createHash('sha1').update(buf).digest('hex').slice(0, 16);
  } catch {
    return null;
  }
}

/**
 * Extract and verify source code citations against real repository files and line counts.
 * Supports:
 *  - Markdown links: `[label](src/foo.ts#L10-L45)` or `[label](src/foo.ts)`
 *  - Bracket spans: `[src/foo.ts:L10-L45]` or `[src/foo.ts:10-45]`
 *  - Backtick spans: `` `src/foo.ts:L10-L45` `` or `` `src/foo.ts` ``
 */
export function extractAndVerifyCitations(markdown, index) {
  const validCitations = [];
  const warnings = [];
  const seen = new Set();

  const recordCandidate = (rawPath, startStr, endStr) => {
    let cleanPath = rawPath
      .trim()
      .replace(/^\.\//u, '')
      .replace(/^\/+/u, '');
    if (
      !cleanPath ||
      cleanPath.startsWith('http://') ||
      cleanPath.startsWith('https://') ||
      cleanPath.startsWith('mailto:') ||
      cleanPath.endsWith('.md') // intra-wiki doc link
    ) {
      return;
    }

    let fIdx = index.pathToIdx.get(cleanPath);
    if (fIdx === undefined) {
      // Try suffix resolution if unique
      const suffixHits = [];
      for (let i = 0; i < index.files.length; i += 1) {
        if (index.files[i].relPath.endsWith(`/${cleanPath}`)) suffixHits.push(i);
      }
      if (suffixHits.length === 1) {
        fIdx = suffixHits[0];
        cleanPath = index.files[fIdx].relPath;
      }
    }

    if (fIdx === undefined) {
      // Check if non-code repo file exists on disk (like package.json / pyproject.toml)
      const absNonCode = path.join(index.repoRoot, cleanPath);
      if (existsSync(absNonCode)) {
        const key = `${cleanPath}:1:1`;
        if (!seen.has(key)) {
          seen.add(key);
          validCitations.push({ relPath: cleanPath, lineStart: 1, lineEnd: 40, nonCode: true });
        }
        return;
      }
      warnings.push(`Unresolved file reference: "${rawPath}" does not exist in repository.`);
      return;
    }

    const maxLines = index.parsedFiles[fIdx].lineCount || 1;
    const lineStart = startStr ? Math.max(1, Number.parseInt(startStr, 10)) : 1;
    const lineEnd = endStr ? Math.max(lineStart, Number.parseInt(endStr, 10)) : Math.min(maxLines, lineStart + 35);

    if (lineStart > maxLines + 5) {
      warnings.push(
        `Out-of-range citation [${cleanPath}:L${lineStart}]: file only has ${maxLines} lines.`,
      );
    }

    const clampedStart = Math.min(lineStart, maxLines);
    const clampedEnd = Math.min(lineEnd, maxLines);
    const key = `${cleanPath}:${clampedStart}:${clampedEnd}`;
    if (!seen.has(key)) {
      seen.add(key);
      validCitations.push({
        relPath: cleanPath,
        lineStart: clampedStart,
        lineEnd: clampedEnd,
        // A bare `path/file.ts` mention, not a line-range citation: no anchor is recorded for it.
        mention: !startStr,
      });
    }
  };

  // 1. Markdown links: [text](path#L10-L20)
  const mdLinkRe = /\[([^\]]+)\]\(([^)\s#]+)(?:#L?(\d+)(?:-L?(\d+))?)?\)/gu;
  let m;
  while ((m = mdLinkRe.exec(markdown)) !== null) {
    if (m[2].includes('/') || /\.[a-z0-9]{1,5}$/iu.test(m[2])) {
      recordCandidate(m[2], m[3], m[4]);
    }
  }

  // Blank already-parsed [label](href) links so label text like `[engine.ts:L2-L6]` isn't double-parsed
  const withoutMdLinks = markdown.replace(mdLinkRe, ' ');

  // 2. Bracket or backtick `path/to/file.ext:L10-L45`
  const colonCiteRe = /[`[]?([A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,5}):L?(\d+)(?:-L?(\d+))?[\]`]?/gu;
  while ((m = colonCiteRe.exec(withoutMdLinks)) !== null) {
    recordCandidate(m[1], m[2], m[3]);
  }

  // 3. Inline code paths matching known repository files: `src/foo/bar.ts`
  const inlineCodeRe = /`([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.[A-Za-z0-9]{1,5})`/gu;
  while ((m = inlineCodeRe.exec(withoutMdLinks)) !== null) {
    if (index.pathToIdx.has(m[1])) {
      recordCandidate(m[1], null, null);
    }
  }

  // Validate Mermaid fence syntax basics
  const mermaidRe = /```mermaid\s*\n([\s\S]*?)```/gu;
  while ((m = mermaidRe.exec(markdown)) !== null) {
    const body = m[1].trim();
    if (!/^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram)\b/u.test(body)) {
      warnings.push(
        `Mermaid diagram starts with "${body.split('\n')[0]?.slice(0, 30)}"; prefer flowchart TD/LR, sequenceDiagram, classDiagram, or stateDiagram-v2.`,
      );
    }
  }

  return { validCitations, warnings };
}

// ─── Citation anchors ───────────────────────────────────────────────────────
// When a chapter is written, every `[file:Lx-Ly]` citation is recorded with the symbol it
// points into and a hash of the cited lines. Line sync uses the symbol to follow code that
// moved; freshness checks use the hash to tell "the code only moved" from "the code this
// paragraph describes has changed", so the second case can be reported per citation.

function readLinesSafe(absPath) {
  try {
    return readFileSync(absPath, 'utf8').replace(/\r\n/gu, '\n').split('\n');
  } catch {
    return null;
  }
}

export function hashLineRange(lines, start, end) {
  const body = lines
    .slice(start - 1, end)
    .map((l) => l.trimEnd())
    .join('\n');
  return createHash('sha1').update(body).digest('hex').slice(0, 16);
}

/** The symbol whose range best overlaps [start, end] (intersection over union). */
function bestSymbolFor(symbols, start, end) {
  let best = null;
  let bestScore = 0;
  for (const sym of symbols || []) {
    const overlap = Math.min(end, sym.lineEnd) - Math.max(start, sym.lineStart) + 1;
    if (overlap <= 0) continue;
    const union = Math.max(end, sym.lineEnd) - Math.min(start, sym.lineStart) + 1;
    const score = overlap / union;
    if (score > bestScore) {
      best = sym;
      bestScore = score;
    }
  }
  return best;
}

export function indexSymbolLookup(index) {
  return (relPath) => {
    const i = index.pathToIdx.get(relPath);
    return i === undefined ? null : index.parsedFiles[i]?.symbols || null;
  };
}

export function buildCitationAnchors(repoRoot, citations, symbolsForFile) {
  const anchors = [];
  const cache = new Map();
  for (const c of citations) {
    if (c.nonCode || c.mention) continue;
    if (!cache.has(c.relPath)) cache.set(c.relPath, readLinesSafe(path.join(repoRoot, c.relPath)));
    const lines = cache.get(c.relPath);
    if (!lines) continue;
    const sym = bestSymbolFor(symbolsForFile(c.relPath), c.lineStart, c.lineEnd);
    anchors.push({
      file: c.relPath,
      start: c.lineStart,
      end: c.lineEnd,
      symbol: sym?.name ?? null,
      symStart: sym?.lineStart ?? null,
      symEnd: sym?.lineEnd ?? null,
      hash: hashLineRange(lines, c.lineStart, c.lineEnd),
    });
  }
  return anchors;
}

/**
 * Line a chapter's stored anchors up with the citations its text has now. A chapter may have
 * been edited outside `wiki_write_page` (a plain file write, a person's edit): citations that
 * are still there keep their anchor, and with it the hash from when they were written, so a
 * code change is still reported; new citations get an anchor against the current code; anchors
 * of citations that were removed are dropped.
 */
export function reconcileCitationAnchors(repoRoot, citations, previous, symbolsForFile) {
  if (!Array.isArray(previous)) return buildCitationAnchors(repoRoot, citations, symbolsForFile);
  const old = new Map(previous.map((a) => [`${a.file}:${a.start}-${a.end}`, a]));
  const fresh = citations.filter((c) => !c.nonCode && !c.mention && !old.has(`${c.relPath}:${c.lineStart}-${c.lineEnd}`));
  const built = new Map(
    buildCitationAnchors(repoRoot, fresh, symbolsForFile).map((a) => [`${a.file}:${a.start}-${a.end}`, a]),
  );
  const out = [];
  for (const c of citations) {
    if (c.nonCode || c.mention) continue;
    const k = `${c.relPath}:${c.lineStart}-${c.lineEnd}`;
    const a = old.get(k) || built.get(k);
    if (a) out.push(a);
  }
  return out;
}

/**
 * Where an anchored citation should point now, given the file's current symbols.
 * A citation of a whole symbol follows the symbol's new range (it may have grown);
 * a citation of part of a symbol keeps its length and shifts with the symbol.
 */
export function relocateAnchor(anchor, symbols) {
  if (!anchor.symbol || !Array.isArray(symbols)) return null;
  const cands = symbols.filter((s) => s.name === anchor.symbol);
  if (cands.length === 0) return null;
  cands.sort((a, b) => Math.abs(a.lineStart - anchor.symStart) - Math.abs(b.lineStart - anchor.symStart));
  const sym = cands[0];
  if (anchor.start === anchor.symStart && anchor.end === anchor.symEnd) {
    return { start: sym.lineStart, end: sym.lineEnd, sym };
  }
  const shift = sym.lineStart - anchor.symStart;
  return { start: Math.max(1, anchor.start + shift), end: Math.max(1, anchor.end + shift), sym };
}

const langOfPath = (relPath) => EXT_TO_LANG[path.extname(relPath).toLowerCase()];

/**
 * Compare each anchored citation with the code on disk now.
 * - moved:   same code, different lines (run line sync; the prose is still right)
 * - changed: the cited code itself changed (the paragraph around it may be out of date)
 * - broken:  the file is gone or the range is past its end
 */
export function checkPageAnchors(repoRoot, anchors) {
  const moved = [];
  const changed = [];
  const broken = [];
  const linesCache = new Map();
  const symCache = new Map();
  for (const a of anchors || []) {
    if (!linesCache.has(a.file)) linesCache.set(a.file, readLinesSafe(path.join(repoRoot, a.file)));
    const lines = linesCache.get(a.file);
    if (!lines) {
      broken.push({ ...a, reason: 'file-missing' });
      continue;
    }
    if (a.end <= lines.length && hashLineRange(lines, a.start, a.end) === a.hash) continue;
    // Not at the recorded lines: did the symbol only move?
    if (a.symbol && !symCache.has(a.file)) {
      const lang = langOfPath(a.file);
      let syms = null;
      if (lang) {
        try {
          syms = parseSourceFile(lines.join('\n'), lang, a.file).symbols;
        } catch {
          syms = null;
        }
      }
      symCache.set(a.file, syms);
    }
    const loc = a.symbol ? relocateAnchor(a, symCache.get(a.file)) : null;
    if (loc && loc.end <= lines.length && hashLineRange(lines, loc.start, loc.end) === a.hash) {
      moved.push({ ...a, now: `L${loc.start}-L${loc.end}` });
    } else if (a.end > lines.length && !loc) {
      broken.push({ ...a, reason: 'out-of-range' });
    } else {
      changed.push(a);
    }
  }
  return { moved, changed, broken };
}

const describeAnchor = (a) => ({
  file: a.file,
  lines: `L${a.start}-L${a.end}`,
  symbol: a.symbol,
  ...(a.reason ? { reason: a.reason } : {}),
  ...(a.now ? { now: a.now } : {}),
});

/**
 * Mark chapters as reviewed against the current code: re-record their citation anchors.
 * Use after a person or the agent confirmed the prose is still right, or after editing it.
 */
export function acceptWikiPages(repoRoot, wikiDir, index, pages = null) {
  const manifest = loadManifest(wikiDir);
  const lookup = indexSymbolLookup(index);
  const accepted = [];
  const nowIso = new Date().toISOString();
  for (const p of listMarkdownWikiPages(wikiDir)) {
    if (pages && !pages.includes(p)) continue;
    let md;
    try {
      md = readFileSync(path.join(wikiDir, p), 'utf8');
    } catch {
      continue;
    }
    const { validCitations } = extractAndVerifyCitations(md, index);
    const referencedFiles = [...new Set(validCitations.map((c) => c.relPath))];
    for (const rf of referencedFiles) {
      const h = hashFileSha1(path.join(repoRoot, rf));
      if (h) manifest.fileHashes[rf] = h;
    }
    manifest.pages[p] = {
      ...(manifest.pages[p] || { path: p }),
      referencedFiles,
      anchors: buildCitationAnchors(repoRoot, validCitations, lookup),
      reviewedAt: nowIso,
    };
    accepted.push(p);
  }
  saveManifest(wikiDir, manifest, repoRoot);
  return accepted;
}

export function loadManifest(wikiDir) {
  const manifestPath = path.join(wikiDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    return {
      schemaVersion: 1,
      repoName: '',
      gitHead: null,
      updatedAt: null,
      pages: {},
      fileHashes: {},
    };
  }
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return {
      schemaVersion: 1,
      repoName: '',
      gitHead: null,
      updatedAt: null,
      pages: {},
      fileHashes: {},
    };
  }
}

function resolveGitDir(repoRoot) {
  const dotGit = path.join(path.resolve(repoRoot), '.git');
  if (!existsSync(dotGit)) return null;
  try {
    const st = statSync(dotGit);
    if (st.isDirectory()) return dotGit;
    if (st.isFile()) {
      const raw = readFileSync(dotGit, 'utf8').trim();
      const m = raw.match(/^gitdir:\s*(.+)$/mu);
      if (m) return path.resolve(path.resolve(repoRoot), m[1].trim());
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Keep `.repowiki/` out of `git status` and PR diffs using local `.git/info/exclude`
 * without ever modifying the repository's tracked `.gitignore`.
 */
export function ensureGitExclude(repoRoot, wikiDir) {
  try {
    const absRepo = path.resolve(repoRoot);
    const absWiki = path.resolve(wikiDir);
    const rel = path.relative(absRepo, absWiki).replace(/\\/gu, '/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return { excluded: false, reason: 'outside-repo' };
    }
    const gitDir = resolveGitDir(absRepo);
    if (!gitDir) return { excluded: false, reason: 'not-git' };
    const infoDir = path.join(gitDir, 'info');
    const excludeFile = path.join(infoDir, 'exclude');
    mkdirSync(infoDir, { recursive: true });
    const pattern = `${stripTrailingSlashes(rel)}/`;
    const cur = existsSync(excludeFile) ? readFileSync(excludeFile, 'utf8') : '';
    const lines = cur.split(/\r?\n/u).map((l) => l.trim());
    if (lines.includes(pattern) || lines.includes(stripTrailingSlashes(rel))) {
      return { excluded: true, alreadyExcluded: true, excludeFile, pattern };
    }
    const prefix = cur.length > 0 && !cur.endsWith('\n') ? '\n' : '';
    writeFileSync(excludeFile, `${cur}${prefix}${pattern}\n`, 'utf8');
    return { excluded: true, alreadyExcluded: false, excludeFile, pattern };
  } catch {
    return { excluded: false, reason: 'error' };
  }
}

const HOOK_MARKER_START = '# >>> repowiki auto-sync >>>';
const HOOK_MARKER_END = '# <<< repowiki auto-sync <<<';

export function installPostCommitHook(repoRoot, cliScriptPath = null) {
  const absRepo = path.resolve(repoRoot);
  const gitDir = resolveGitDir(absRepo);
  if (!gitDir) return { installed: false, reason: 'not-git' };
  const hooksDir = path.join(gitDir, 'hooks');
  mkdirSync(hooksDir, { recursive: true });
  const hookFile = path.join(hooksDir, 'post-commit');
  const resolvedCli = cliScriptPath || path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'cli.mjs');

  // The Node that installed the hook may live in a versioned folder (MiniMax Code bundles its
  // own runtime) that disappears on upgrade; fall back to `node` on PATH, and skip quietly if
  // the plugin itself was removed. A commit must never fail because of this hook.
  const block = [
    HOOK_MARKER_START,
    `REPOWIKI_NODE="${process.execPath}"`,
    `[ -x "$REPOWIKI_NODE" ] || REPOWIKI_NODE="$(command -v node 2>/dev/null)"`,
    `if [ -n "$REPOWIKI_NODE" ] && [ -f "${resolvedCli}" ]; then`,
    `  "$REPOWIKI_NODE" "${resolvedCli}" sync "${absRepo}" --quiet >/dev/null 2>&1 || true`,
    'fi',
    HOOK_MARKER_END,
  ].join('\n');

  let nextContent = `#!/bin/sh\n${block}\n`;
  let alreadyInstalled = false;
  if (existsSync(hookFile)) {
    const existing = readFileSync(hookFile, 'utf8');
    if (existing.includes(HOOK_MARKER_START)) {
      alreadyInstalled = true;
      nextContent = existing.replace(new RegExp(`${HOOK_MARKER_START}[\\s\\S]*?${HOOK_MARKER_END}`, 'u'), block);
    } else {
      nextContent = `${existing.trimEnd()}\n\n${block}\n`;
    }
  }
  writeFileSync(hookFile, nextContent, { mode: 0o755 });
  chmodSync(hookFile, 0o755);
  return { installed: true, alreadyInstalled, hookFile };
}

export function removePostCommitHook(repoRoot) {
  const absRepo = path.resolve(repoRoot);
  const gitDir = resolveGitDir(absRepo);
  if (!gitDir) return { removed: false, reason: 'not-git' };
  const hookFile = path.join(gitDir, 'hooks', 'post-commit');
  if (existsSync(hookFile)) {
    const cur = readFileSync(hookFile, 'utf8');
    const stripped = cur.replace(new RegExp(`${HOOK_MARKER_START}[\\s\\S]*?${HOOK_MARKER_END}\\n?`, 'u'), '');
    if (!stripped.replace(/^#!.*\n?/u, '').trim()) rmSync(hookFile, { force: true });
    else writeFileSync(hookFile, stripped, 'utf8');
  }
  return { removed: true, hookFile };
}

/**
 * Persist a compact reverse-dependency map (`impact.json`) so `wiki_locate` can report
 * downstream blast radius (direct importers ranked by PageRank) in <2ms without re-scanning.
 */
export function saveImpactIndex(wikiDir, index, ranks = []) {
  try {
    mkdirSync(wikiDir, { recursive: true });
    const impact = {};
    for (let i = 0; i < index.files.length; i += 1) {
      const importersSet = index.reverseImportAdj?.[i];
      if (!importersSet || importersSet.size === 0) continue;
      const prodImporters = [];
      let testImporters = 0;
      for (const u of importersSet) {
        const f = index.files[u];
        if (!f) continue;
        if (f.isTest) {
          testImporters += 1;
        } else {
          prodImporters.push({ relPath: f.relPath, rank: ranks[u] ?? 0 });
        }
      }
      prodImporters.sort((a, b) => b.rank - a.rank || a.relPath.localeCompare(b.relPath));
      impact[index.files[i].relPath] = {
        fanIn: importersSet.size,
        prodCount: prodImporters.length,
        testCount: testImporters,
        importers: prodImporters.slice(0, 20).map((x) => x.relPath),
      };
    }
    writeFileSync(path.join(wikiDir, 'impact.json'), `${JSON.stringify(impact)}\n`, 'utf8');
    return Object.keys(impact).length;
  } catch {
    return 0;
  }
}

export function loadImpactIndex(wikiDir) {
  try {
    const p = path.join(wikiDir, 'impact.json');
    if (!existsSync(p)) return {};
    return JSON.parse(readFileSync(p, 'utf8')) || {};
  } catch {
    return {};
  }
}

const LEGACY_DELTA_MD_PAGE = '03-guides/00-live-delta.md';
const DELTA_INDEX_FILE = 'delta-index.json';

export function loadDeltaIndex(wikiDir) {
  try {
    const p = path.join(wikiDir, DELTA_INDEX_FILE);
    if (!existsSync(p)) return null;
    const parsed = JSON.parse(readFileSync(p, 'utf8'));
    return parsed && Array.isArray(parsed.files) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveManifest(wikiDir, manifest, repoRoot = null) {
  mkdirSync(wikiDir, { recursive: true });
  writeFileSync(path.join(wikiDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  if (repoRoot) {
    registerRepoWikiMapping(repoRoot, wikiDir);
    ensureGitExclude(repoRoot, wikiDir);
  }
}

export function writeVerifiedWikiPage(options, index) {
  const { repoRoot, wikiDir, pagePath, content, title } = options;
  const { cleanRel, absTarget } = assertContainedPagePath(wikiDir, pagePath);

  mkdirSync(path.dirname(absTarget), { recursive: true });
  const normalized = `${String(content).replace(/\r\n/gu, '\n').trim()}\n`;
  writeFileSync(absTarget, normalized, 'utf8');

  const { validCitations, warnings } = extractAndVerifyCitations(normalized, index);

  // Extract first H1 heading if title omitted
  const inferredTitle =
    title ||
    normalized.match(/^#\s+([^\n]+)/mu)?.[1]?.trim() ||
    path.posix.basename(cleanRel, '.md');

  const manifest = loadManifest(wikiDir);
  manifest.repoName = index.repoName;
  manifest.gitHead = getGitHeadCommit(repoRoot);
  manifest.updatedAt = new Date().toISOString();

  const referencedFiles = [...new Set(validCitations.map((c) => c.relPath))];
  for (const rf of referencedFiles) {
    const h = hashFileSha1(path.join(repoRoot, rf));
    if (h) manifest.fileHashes[rf] = h;
  }

  const anchors = buildCitationAnchors(repoRoot, validCitations, indexSymbolLookup(index));
  manifest.pages[cleanRel] = {
    path: cleanRel,
    title: inferredTitle,
    updatedAt: manifest.updatedAt,
    referencedFiles,
    citationCount: validCitations.length,
    wordCount: normalized.split(/\s+/u).filter(Boolean).length,
    anchors,
  };
  saveManifest(wikiDir, manifest, repoRoot);

  return {
    pagePath: cleanRel,
    absPath: absTarget,
    title: inferredTitle,
    citationCount: validCitations.length,
    referencedFiles,
    warnings,
    validCitations,
    anchors,
    markdown: normalized,
  };
}

export function listMarkdownWikiPages(wikiDir) {
  if (!existsSync(wikiDir)) return [];
  const results = [];
  const walk = (relDir) => {
    const absDir = relDir ? path.join(wikiDir, relDir) : wikiDir;
    let entries = [];
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.isSymbolicLink() || e.name.startsWith('.')) continue;
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile() && e.name.endsWith('.md')) results.push(rel);
    }
  };
  walk('');
  // Order: README.md first, then sorted path (`01-architecture/...`, `02-modules/...`, `03-guides/...`)
  results.sort((a, b) => {
    if (a === 'README.md') return -1;
    if (b === 'README.md') return 1;
    return a.localeCompare(b);
  });
  return results;
}

const BILINGUAL_TECH_BRIDGE = {
  transaction: ['事务', 'tx'],
  tx: ['事务', 'harness'],
  persistence: ['持久化', 'durable'],
  durable: ['持久化', '事务'],
  extension: ['扩展', 'extensions'],
  extensions: ['扩展', 'extension'],
  render: ['渲染', 'tui'],
  terminal: ['终端', 'tui'],
  tui: ['终端', '渲染'],
  component: ['组件', 'tui'],
  session: ['会话', 'session-manager'],
  compaction: ['压缩', 'compactionentry'],
  branch: ['分支', 'summary'],
  queue: ['队列', '插话', 'steering'],
  steering: ['插话', '队列', 'pending'],
  guard: ['守卫', '拦截', '熔断'],
  breaker: ['熔断', '死循环', 'doom'],
  loop: ['循环', 'agent-loop'],
  hook: ['钩子', '拦截'],
  schema: ['契约', '构建器', 'builders', 'annotations'],
  builder: ['构建器', 'schema', 'builders'],
  annotation: ['注解', '元信息', 'annotations'],
  telemetry: ['可观测', '追踪', '指标', 'span'],
  span: ['追踪', '链路', 'telemetry', 'storedspan'],
  trace: ['追踪', '链路', 'telemetry', 'span'],
  status: ['状态', '侧边栏', 'workstep', 'statusstore'],
  sidebar: ['侧边栏', '状态', 'status'],
  sharing: ['分享', '访客', 'share', 'guest'],
  share: ['分享', '访客', 'sharing', 'guest'],
  principal: ['权限', '主体', '访客', 'principals', 'owner', 'guest'],
  guest: ['访客', '分享', '权限', 'principals'],
  subagent: ['子智能体', '子agent', 'subagents'],
  facet: ['微内核', '插件', 'chord'],
  policy: ['策略', '拦截', '守卫', 'loop-policy'],
  audit: ['审计', '追踪', 'policy'],
  '事务': ['transaction', 'tx', 'durable'],
  '持久化': ['durable', 'persistence', 'harness'],
  '扩展': ['extension', 'extensions'],
  '渲染': ['render', 'tui', 'component'],
  '终端': ['tui', 'terminal'],
  '会话': ['session', 'session-manager'],
  '压缩': ['compaction', 'compactionentry'],
  '插话': ['steering', 'pending', 'queue'],
  '熔断': ['doom', 'guard', 'breaker'],
  '死循环': ['doom', 'loop', 'guard'],
  '契约': ['schema', 'contract', 'builders', 'annotations'],
  '构建器': ['builders', 'schema'],
  '注解': ['annotations', 'schema', 'builders'],
  '追踪': ['telemetry', 'span', 'trace'],
  '可观测': ['telemetry', 'span', 'metrics'],
  '侧边栏': ['status', 'sidebar', 'workstep'],
  '状态': ['status', 'workstep', 'statusstore'],
  '分享': ['sharing', 'share', 'guest', 'principals'],
  '访客': ['guest', 'sharing', 'principals'],
  '权限': ['principals', 'owner', 'guest', 'sharing'],
  '微内核': ['p2', 'facet', 'chord'],
  '子智能体': ['subagents', 'subagent'],
  '策略': ['policy', 'guard', 'loop-policy'],
  '审计': ['audit', 'telemetry', 'policy'],
};

function tokenizeMixedQuery(rawQuery) {
  const q = String(rawQuery || '').trim();
  const tokens = new Set();
  // 1. ASCII identifiers + camelCase / kebab / snake sub-parts
  const asciiMatches = q.match(/[A-Za-z0-9_.-]{2,}/gu) || [];
  for (const m of asciiMatches) {
    tokens.add(m.toLowerCase());
    const splitCamel = m
      .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
      .split(/[\s_./-]+/u)
      .filter((s) => s.length >= 2);
    for (const part of splitCamel) tokens.add(part.toLowerCase());
  }
  // 2. CJK runs + 2-gram / 3-gram sliding tokens (handles unspaced Chinese sentences!)
  const stopCjk = new Set(['什么', '怎么', '如何', '哪里', '哪个', '哪些', '为什么', '实现', '代码', '文件', '函数', '可以', '一个', '这个', '是在']);
  const cjkRuns = q.match(/[\u4e00-\u9fff]{2,}/gu) || [];
  for (const run of cjkRuns) {
    if (run.length <= 5 && !stopCjk.has(run)) tokens.add(run);
    for (let len = 2; len <= 3; len += 1) {
      for (let i = 0; i + len <= run.length; i += 1) {
        const gram = run.slice(i, i + len);
        if (!stopCjk.has(gram)) tokens.add(gram);
      }
    }
  }
  // 3. Bilingual engineering term expansion (bridges EN queries <-> ZH Wiki chapters!)
  for (const t of [...tokens]) {
    const mapped = BILINGUAL_TECH_BRIDGE[t];
    if (mapped) {
      for (const syn of mapped) tokens.add(syn);
    }
  }
  return [...tokens];
}

/**
 * Inspect incremental Git/hash staleness AND optionally search across Wiki sections.
 */
export function inspectAndQueryWiki(repoRoot, wikiDir, index, query = '') {
  const mdPages = listMarkdownWikiPages(wikiDir);
  if (mdPages.length === 0) {
    return {
      exists: false,
      wikiDir,
      message: `No Repo Wiki found at ${wikiDir}. Call wiki_plan first to generate the multi-level documentation blueprint.`,
    };
  }

  const manifest = loadManifest(wikiDir);
  const currentHead = getGitHeadCommit(repoRoot);

  // Detect changed source files by comparing current SHA-1 against recorded manifest hashes
  const changedFiles = new Set();
  for (const [relPath, oldHash] of Object.entries(manifest.fileHashes ?? {})) {
    const abs = path.join(repoRoot, relPath);
    const curHash = hashFileSha1(abs);
    if (curHash !== oldHash) {
      changedFiles.add(relPath);
    }
  }

  // Propagate 1-hop upstream dependents so callers of modified interfaces are also flagged
  const impactedFiles = new Set(changedFiles);
  if (index) {
    for (const cf of changedFiles) {
      const idx = index.pathToIdx.get(cf);
      if (idx !== undefined) {
        for (const callerIdx of index.reverseImportAdj[idx]) {
          impactedFiles.add(index.files[callerIdx].relPath);
        }
      }
    }
  }

  const freshPages = [];
  const stalePages = [];
  const linesNeedingSync = [];
  const lookup = index ? indexSymbolLookup(index) : null;
  for (const p of mdPages) {
    const meta = manifest.pages?.[p];
    let anchors = meta?.anchors;
    if (lookup && Array.isArray(anchors)) {
      // Check the citations the chapter has now, not ones a later plain edit removed.
      try {
        const { validCitations } = extractAndVerifyCitations(readFileSync(path.join(wikiDir, p), 'utf8'), index);
        anchors = reconcileCitationAnchors(repoRoot, validCitations, anchors, lookup);
      } catch {
        // keep the stored anchors
      }
    }
    if (Array.isArray(anchors)) {
      const { moved, changed, broken } = checkPageAnchors(repoRoot, anchors);
      if (moved.length > 0) linesNeedingSync.push({ page: p, citations: moved.map(describeAnchor) });
      if (changed.length > 0 || broken.length > 0) {
        stalePages.push({
          page: p,
          dirtySourceFiles: [...new Set([...changed, ...broken].map((a) => a.file))],
          changedCitations: changed.map(describeAnchor),
          brokenCitations: broken.map(describeAnchor),
        });
      } else {
        freshPages.push(p);
      }
      continue;
    }
    const refs = meta?.referencedFiles ?? [];
    const dirtyRefs = refs.filter((r) => impactedFiles.has(r));
    if (dirtyRefs.length > 0) {
      stalePages.push({ page: p, dirtySourceFiles: dirtyRefs });
    } else {
      freshPages.push(p);
    }
  }

  // Mixed CJK + Identifier ranked section search
  const searchHits = [];
  const q = query.trim().toLowerCase();
  if (q) {
    const qTerms = tokenizeMixedQuery(query);
    for (const p of mdPages) {
      let text = '';
      try {
        text = readFileSync(path.join(wikiDir, p), 'utf8');
      } catch {
        continue;
      }
      const docTitle = text.match(/^#\s+([^\n]+)/mu)?.[1]?.trim() || p;
      const sections = text.split(/\n(?=##\s+)/u);
      for (const sec of sections) {
        const heading = sec.match(/^#+\s*([^\n]+)/u)?.[1]?.trim() || docTitle;
        const lowerHead = `${docTitle} ${heading}`.toLowerCase();
        const lowerBody = sec.toLowerCase();
        let score = 0;
        if (lowerBody.includes(q)) score += 16;
        for (const t of qTerms) {
          if (lowerHead.includes(t)) score += t.length >= 3 ? 7 : 4;
          else if (lowerBody.includes(t)) score += t.length >= 3 ? 3.5 : 1.8;
        }
        if (score >= 3) {
          searchHits.push({
            page: p,
            heading,
            score: +score.toFixed(1),
            snippet: sec.replace(/```mermaid[\s\S]*?```/gu, '').trim().slice(0, 560),
            rawSection: sec,
          });
        }
      }
    }
    searchHits.sort((a, b) => b.score - a.score);
  }

  return {
    exists: true,
    wikiDir,
    recordedGitHead: manifest.gitHead,
    currentGitHead: currentHead,
    totalPages: mdPages.length,
    freshPages,
    stalePages,
    linesNeedingSync,
    changedSourceFiles: [...changedFiles],
    searchHits: searchHits.slice(0, 8),
  };
}

function collectGitDeltaFilesSince(repoRoot, baseCommit) {
  const deltaSet = new Set();
  try {
    if (baseCommit && /^[0-9a-f]{6,40}$/iu.test(baseCommit)) {
      const diffOut = execFileSync('git', ['-C', repoRoot, 'diff', '--name-only', baseCommit], {
        timeout: 1800,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).toString('utf8');
      for (const ln of diffOut.split('\n')) {
        const clean = ln.trim().replace(/\\/gu, '/');
        if (clean) deltaSet.add(clean);
      }
    }
    const statusOut = execFileSync('git', ['-C', repoRoot, 'status', '--porcelain', '-uall'], {
      timeout: 1800,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString('utf8');
    for (const ln of statusOut.split('\n')) {
      if (ln.length < 4) continue;
      const rawPath = ln.slice(3).split(' -> ').pop()?.trim().replace(/^"|"$/gu, '').replace(/\\/gu, '/');
      if (rawPath) deltaSet.add(rawPath);
    }
  } catch {
    // Non-git directory or git unavailable
  }
  return [...deltaSet].filter(
    (rel) =>
      !rel.startsWith('.repowiki/') &&
      !rel.includes('/node_modules/') &&
      !rel.includes('/dist/') &&
      Boolean(EXT_TO_LANG[path.extname(rel).toLowerCase()]),
  );
}

function extractCandidateSymbols(query, explicitSymbol = '') {
  const syms = [];
  const seen = new Set();
  const add = (raw) => {
    const s = String(raw || '').trim();
    if (!s || s.length < 3 || s.length > 80 || seen.has(s)) return;
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(s)) return;
    seen.add(s);
    syms.push(s);
  };
  if (explicitSymbol) {
    for (const part of String(explicitSymbol).split(/[\s,]+/u)) add(part);
  }
  const matches =
    String(query || '').match(
      /\b(?:[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*|[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][A-Z0-9_]{3,}|[a-z0-9]+_[a-z0-9_]+)\b/gu,
    ) || [];
  for (const m of matches) add(m);
  return syms.slice(0, 3);
}

/**
 * Zero-dependency targeted symbol reference tracer:
 * Scans ONLY the direct importers of matched target files (from `.repowiki/impact.json`)
 * in <8ms so agents see exact downstream usage lines before editing a shared symbol.
 */
function findSymbolReferencesInImporters(repoRoot, importerPaths, symbols, maxHits = 10) {
  if (!symbols.length || !importerPaths.length) return [];
  const hits = [];
  const escaped = symbols.map((s) => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'));
  const re = new RegExp(`\\b(${escaped.join('|')})\\b`, 'u');

  for (const rel of importerPaths.slice(0, 16)) {
    let raw;
    try {
      raw = readFileSync(path.join(repoRoot, rel), 'utf8').replace(/\r\n/gu, '\n');
    } catch {
      continue;
    }
    const lines = raw.split('\n');
    let fileHits = 0;
    let inImportBlock = false;
    const deferredImports = [];
    for (let i = 0; i < lines.length; i += 1) {
      const ln = lines[i];
      const trimmed = ln.trim();
      if (/^import\b/u.test(trimmed)) {
        inImportBlock = !trimmed.includes(';') && !/\bfrom\s+['"`]/u.test(trimmed);
      }
      const isImportLine = /^import\b/u.test(trimmed) || inImportBlock;
      if (inImportBlock && (trimmed.includes(';') || /\bfrom\s+['"`]/u.test(trimmed))) {
        inImportBlock = false;
      }
      if (!re.test(ln)) continue;
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
      const entry = {
        relPath: rel,
        line: i + 1,
        text: trimmed.slice(0, 120),
        isImport: isImportLine,
      };
      if (entry.isImport) {
        deferredImports.push(entry);
      } else {
        hits.push(entry);
        fileHits += 1;
        if (fileHits >= 3 || hits.length >= maxHits) break;
      }
    }
    if (fileHits === 0 && deferredImports.length > 0 && hits.length < maxHits) {
      hits.push(deferredImports[0]);
    }
    if (hits.length >= maxHits) break;
  }
  return hits;
}

const CODE_PATHSPECS = [
  '*.ts', '*.tsx', '*.mts', '*.cts', '*.js', '*.jsx', '*.mjs', '*.cjs', '*.py', '*.go', '*.rs',
  '*.java', '*.kt', '*.swift', '*.c', '*.h', '*.cc', '*.cpp', '*.hpp', '*.cs', '*.rb', '*.php',
];
const IGNORED_DIR_RE = /(^|\/)(node_modules|\.git|\.repowiki|dist|build|out|target|vendor|\.next|coverage)(\/|$)/u;

/**
 * Every file that mentions `symbol` as a whole word, repo-wide — not just the importers of the
 * defining file, so re-exports through barrels/package entries and test files are included.
 * Uses `git grep` (tracked + untracked, honours .gitignore); falls back to a file walk.
 * Returns [{ relPath, line, text, isTest }] with one representative line per file
 * (first non-import, non-comment use; else the import line).
 */
export function findSymbolUsagesRepoWide(repoRoot, symbol) {
  if (!/^[A-Za-z_$][\w$]*$/u.test(symbol)) return [];
  const byFile = new Map();
  const consider = (rel, line, text) => {
    if (IGNORED_DIR_RE.test(rel)) return;
    const trimmed = text.trim();
    if (!trimmed || /^(\/\/|\*|\/\*|#)/u.test(trimmed)) return;
    const isImport = /^(import\b|export\s+(type\s+)?\{[^}]*\}\s+from\b|export\s+\*\s+from\b|from\s+\S+\s+import\b|use\s)/u.test(trimmed);
    const prev = byFile.get(rel);
    if (!prev || (prev.isImport && !isImport)) {
      byFile.set(rel, { relPath: rel, line, text: trimmed.slice(0, 120), isImport });
    }
  };

  let usedGit = false;
  try {
    const out = execFileSync(
      'git',
      ['-C', repoRoot, 'grep', '-n', '-I', '-w', '--untracked', '--exclude-standard', '-e', symbol, '--', ...CODE_PATHSPECS],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000 },
    );
    usedGit = true;
    for (const row of out.split('\n')) {
      const m = row.match(/^(.+?):(\d+):(.*)$/u);
      if (m) consider(m[1].replace(/\\/gu, '/'), Number(m[2]), m[3]);
    }
  } catch (err) {
    // exit code 1 = no matches in a git repo
    if (err && err.status === 1) usedGit = true;
  }

  if (!usedGit) {
    const word = new RegExp(`(^|[^\\w$])${escapeRegExp(symbol)}([^\\w$]|$)`, 'u');
    const exts = new Set(CODE_PATHSPECS.map((p) => p.slice(1)));
    const walk = (dir, depth) => {
      if (depth > 24) return;
      let entries = [];
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const abs = path.join(dir, e.name);
        const rel = path.relative(repoRoot, abs).replace(/\\/gu, '/');
        if (IGNORED_DIR_RE.test(rel)) continue;
        if (e.isDirectory()) walk(abs, depth + 1);
        else if (exts.has(path.extname(e.name))) {
          let raw = '';
          try {
            raw = readFileSync(abs, 'utf8');
          } catch {
            continue;
          }
          if (!raw.includes(symbol)) continue;
          raw.split(/\r?\n/u).forEach((ln, i) => {
            if (word.test(ln)) consider(rel, i + 1, ln);
          });
        }
      }
    };
    walk(repoRoot, 0);
  }

  return [...byFile.values()]
    .map((h) => ({ ...h, isTest: /(^|\/)(test|tests|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$/iu.test(h.relPath) }))
    .sort((a, b) => Number(a.isTest) - Number(b.isTest) || a.relPath.localeCompare(b.relPath));
}

function formatSymbolUsages(symbol, usages, maxFiles) {
  const out = [];
  const src = usages.filter((u) => !u.isTest);
  const tests = usages.filter((u) => u.isTest);
  out.push(
    `## Every File Using \`${symbol}\` (${usages.length} files: ${src.length} source, ${tests.length} tests — repo-wide whole-word search, includes re-exports)`,
  );
  const shown = usages.slice(0, maxFiles);
  for (const h of shown) {
    out.push(`- \`${h.relPath}:L${h.line}\`${h.isTest ? ' [test]' : ''}: \`${h.text.replace(/`/gu, "'")}\``);
  }
  if (usages.length > shown.length) {
    out.push(`- … ${usages.length - shown.length} more: \`git grep -n -w ${symbol}\` lists them all.`);
  }
  out.push('- Same-named but unrelated symbols in other modules also match; check the import line of each file outside the defining package.');
  out.push('');
  return out;
}

/**
 * Ultra-fast (<30ms), token-minimal LSM-Style Semantic Code Router (`wiki_locate`).
 * Combines:
 *  - L1 Base Layer: Pre-computed `.repowiki/` architectural sections, citations, and `impact.json`
 *  - L0.5 Synced Machine Delta Index: `.repowiki/delta-index.json` (`[SYNCED-DELTA]`)
 *  - L0 Live Delta Overlay:
 *      1) Automatic AST symbol line re-anchoring (`[AST-REANCHORED]`)
 *      2) Real-time Git working-tree & post-baseline commit delta scan (`[LIVE-NEW-FILE]`)
 *      3) Targeted downstream importer symbol reference lines (<8ms)
 */
export function locateCodeFromWikiFast(repoRoot, wikiDir, query, maxTargets = 6, options = {}) {
  const t0 = Date.now();
  const mdPages = listMarkdownWikiPages(wikiDir);
  const deltaIndex = loadDeltaIndex(wikiDir);
  if (mdPages.length === 0 && !deltaIndex) {
    return null;
  }

  const manifest = loadManifest(wikiDir);
  const qTerms = tokenizeMixedQuery(query);
  const qLower = String(query || '').trim().toLowerCase();
  const parsedLiveMemo = new Map();

  const parseLiveOnce = (relPath) => {
    if (parsedLiveMemo.has(relPath)) return parsedLiveMemo.get(relPath);
    const lang = EXT_TO_LANG[path.extname(relPath).toLowerCase()];
    if (!lang) {
      parsedLiveMemo.set(relPath, null);
      return null;
    }
    try {
      const src = readFileSync(path.join(repoRoot, relPath), 'utf8');
      const parsed = parseSourceFile(src, lang, relPath);
      parsedLiveMemo.set(relPath, parsed);
      return parsed;
    } catch {
      parsedLiveMemo.set(relPath, null);
      return null;
    }
  };

  const sectionCandidates = [];
  for (const p of mdPages) {
    let text = '';
    try {
      text = readFileSync(path.join(wikiDir, p), 'utf8');
    } catch {
      continue;
    }
    const docTitle = text.match(/^#\s+([^\n]+)/mu)?.[1]?.trim() || p;
    const sections = text.split(/\n(?=###?\s+)/u);
    for (const sec of sections) {
      const cleanSec = sec.replace(/```mermaid[\s\S]*?```/gu, '').trim();
      if (!cleanSec) continue;
      const heading = cleanSec.match(/^#+\s*([^\n]+)/u)?.[1]?.trim() || docTitle;
      const headLower = `${p} ${docTitle} ${heading}`.toLowerCase();
      const bodyLower = cleanSec.toLowerCase();
      let score = 0;
      if (qLower && bodyLower.includes(qLower)) score += 18;
      for (const term of qTerms) {
        if (headLower.includes(term)) score += term.length >= 3 ? 7.5 : 4.5;
        else if (bodyLower.includes(term)) score += term.length >= 3 ? 3.5 : 1.8;
      }
      if (score > 0) {
        const isRawDelta = p === LEGACY_DELTA_MD_PAGE;
        sectionCandidates.push({
          page: p,
          docTitle,
          heading,
          score: isRawDelta ? score * 0.72 : score,
          cleanSec,
        });
      }
    }
  }

  sectionCandidates.sort((a, b) => b.score - a.score);
  const topSections = sectionCandidates.slice(0, 4);

  // Extract & score individual `[label](path#Lstart-Lend)` citations with their surrounding sentence
  const targetMap = new Map();
  const linkRe = /\[([^\]]+)\]\(([^)\s#]+)(?:#L?(\d+)(?:-L?(\d+))?)?\)/gu;

  for (const sec of topSections) {
    for (const line of sec.cleanSec.split('\n')) {
      let m;
      linkRe.lastIndex = 0;
      while ((m = linkRe.exec(line)) !== null) {
        const hrefPath = m[2].replace(/^\.\//u, '');
        if (hrefPath.endsWith('.md') || hrefPath.startsWith('http')) continue;
        const lStart = m[3] ? Number.parseInt(m[3], 10) : 1;
        const lEnd = m[4] ? Number.parseInt(m[4], 10) : lStart + 35;
        const key = `${hrefPath}:${lStart}-${lEnd}`;

        let lineBonus = 0;
        const lineLower = line.toLowerCase();
        for (const term of qTerms) {
          if (hrefPath.toLowerCase().includes(term)) lineBonus += 6;
          if (lineLower.includes(term)) lineBonus += 3;
        }
        const totalScore = sec.score + lineBonus;
        const cleanContext = line
          .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
          .replace(/^[-*\d.\s>#]+/u, '')
          .trim()
          .slice(0, 150);

        const prev = targetMap.get(key);
        if (!prev || totalScore > prev.score) {
          targetMap.set(key, {
            relPath: hrefPath,
            lineStart: lStart,
            lineEnd: lEnd,
            score: totalScore,
            context: cleanContext,
            fromPage: sec.page,
          });
        }
      }
    }
  }

  // Diversify targets: cap each file to at most 2 slices so one verbose file never crowds out other modules!
  const filePickCount = new Map();
  const rankedTargets = [];
  for (const item of [...targetMap.values()].sort((a, b) => b.score - a.score)) {
    const cnt = filePickCount.get(item.relPath) || 0;
    if (cnt >= 2) continue;
    filePickCount.set(item.relPath, cnt + 1);
    rankedTargets.push(item);
    if (rankedTargets.length >= maxTargets) break;
  }

  // Verify live SHA-1 & dynamically re-anchor shifted AST symbol line ranges on modified files!
  for (const t of rankedTargets) {
    const recHash = manifest.fileHashes?.[t.relPath];
    const curHash = hashFileSha1(path.join(repoRoot, t.relPath));
    t.exists = Boolean(curHash);
    t.fresh = Boolean(curHash && (!recHash || curHash === recHash));

    if (t.exists && !t.fresh) {
      const parsed = parseLiveOnce(t.relPath);
      if (parsed && parsed.symbols.length > 0) {
        const hintIdents = new Set(
          (`${t.context} ${query}`.match(/[A-Za-z_$][A-Za-z0-9_$]{2,}/gu) || []).map((s) => s.toLowerCase()),
        );
        let bestSym = null;
        let bestSymScore = 0;
        for (const sym of parsed.symbols) {
          const sLower = sym.name.toLowerCase();
          let sc = 0;
          if (hintIdents.has(sLower)) sc += 20;
          for (const term of qTerms) {
            if (sLower.includes(term)) sc += 8;
          }
          if (sc > bestSymScore) {
            bestSymScore = sc;
            bestSym = sym;
          }
        }
        if (bestSym && (bestSym.lineStart !== t.lineStart || bestSym.lineEnd !== t.lineEnd)) {
          t.oldSpan = `L${t.lineStart}-L${t.lineEnd}`;
          t.lineStart = bestSym.lineStart;
          t.lineEnd = bestSym.lineEnd;
          t.reanchored = true;
        } else if (parsed.lineCount < t.lineEnd) {
          t.lineStart = Math.min(t.lineStart, parsed.lineCount);
          t.lineEnd = parsed.lineCount;
        }
      }
    }
  }

  // L0 Live Git-Delta Overlay + L0.5 Synced Machine Delta Index (`.repowiki/delta-index.json`)
  const scoreDeltaEntry = (relPath, lineCount, symbols, tag) => {
    const dfLower = relPath.toLowerCase();
    let fileScore = 0;
    if (qLower && dfLower.includes(qLower)) fileScore += 12;
    for (const term of qTerms) {
      if (dfLower.includes(term)) fileScore += 10;
    }
    const symMatches = [];
    for (const sym of symbols || []) {
      const sigLower = `${sym.name} ${sym.signature || ''}`.toLowerCase();
      let symOnlyScore = 0;
      if (qLower && sigLower.includes(qLower)) symOnlyScore += 14;
      for (const term of qTerms) {
        if (sigLower.includes(term)) symOnlyScore += 9;
      }
      if (symOnlyScore > 0) {
        symMatches.push({
          relPath,
          lineStart: sym.lineStart,
          lineEnd: sym.lineEnd,
          sig: sym.signature || sym.name,
          score: fileScore + symOnlyScore,
          tag,
        });
      }
    }
    if (symMatches.length > 0) {
      symMatches.sort((a, b) => b.score - a.score);
      return symMatches.slice(0, 2);
    }
    if (fileScore >= 10) {
      return [
        {
          relPath,
          lineStart: 1,
          lineEnd: Math.min(60, lineCount || 60),
          sig: `${relPath} (${lineCount || 0} lines)`,
          score: fileScore,
          tag,
        },
      ];
    }
    return [];
  };

  const syncedDeltaByPath = new Map();
  if (deltaIndex?.files) {
    for (const entry of deltaIndex.files) {
      if (entry?.relPath) syncedDeltaByPath.set(entry.relPath, entry);
    }
  }

  const liveDeltaHits = [];
  const handledDeltaPaths = new Set();
  const deltaFiles = collectGitDeltaFilesSince(repoRoot, manifest.gitHead).slice(0, 24);
  for (const df of deltaFiles) {
    const absDf = path.join(repoRoot, df);
    if (!existsSync(absDf)) continue;
    const syncedEntry = syncedDeltaByPath.get(df);
    const recHash = manifest.fileHashes?.[df];
    const curHash = hashFileSha1(absDf);

    // Reuse pre-parsed machine delta-index.json without re-parsing if unchanged since sync
    if (syncedEntry && recHash && curHash && curHash === recHash) {
      continue;
    }

    handledDeltaPaths.add(df);
    const parsed = parseLiveOnce(df);
    if (!parsed) continue;
    const tag = !recHash ? 'LIVE-NEW-FILE' : 'LIVE-MODIFIED-AST';
    liveDeltaHits.push(...scoreDeltaEntry(df, parsed.lineCount, parsed.symbols, tag));
  }

  for (const [relPath, entry] of syncedDeltaByPath.entries()) {
    if (handledDeltaPaths.has(relPath)) continue;
    const absDf = path.join(repoRoot, relPath);
    if (!existsSync(absDf)) continue;

    const recHash = manifest.fileHashes?.[relPath];
    const curHash = hashFileSha1(absDf);
    let lineCount = entry.lineCount;
    let symbols = entry.symbols || [];
    let tag = 'SYNCED-DELTA';

    if (recHash && curHash && curHash !== recHash) {
      const parsed = parseLiveOnce(relPath);
      if (parsed) {
        lineCount = parsed.lineCount;
        symbols = parsed.symbols;
        tag = 'LIVE-MODIFIED-AST';
      }
    }

    const hits = scoreDeltaEntry(relPath, lineCount, symbols, tag);
    for (const h of hits) {
      const alreadyInWikiTargets = rankedTargets.some(
        (t) => t.exists && t.relPath === h.relPath && t.lineStart <= h.lineStart && t.lineEnd >= h.lineEnd,
      );
      if (!alreadyInWikiTargets) {
        liveDeltaHits.push(h);
      }
    }
  }
  liveDeltaHits.sort((a, b) => b.score - a.score);

  const elapsedMs = Date.now() - t0;
  const out = [];
  out.push(`# RepoWiki Fast Code Router (${elapsedMs}ms)`);

  if (liveDeltaHits.length > 0) {
    out.push('## Live Working-Tree & Synced Delta Hits (Recent / Unindexed Changes)');
    for (const d of liveDeltaHits.slice(0, 4)) {
      out.push(`- \`${d.relPath}\` **L${d.lineStart}-L${d.lineEnd}** [${d.tag}] — \`${d.sig}\``);
    }
    out.push('');
  }

  if (rankedTargets.length > 0) {
    out.push('## Verified Source Jump Targets (Read ONLY these line ranges directly)');
    for (const t of rankedTargets) {
      const statusTag = !t.exists
        ? 'MISSING'
        : t.fresh
          ? 'SHA1-FRESH'
          : t.reanchored
            ? `AST-REANCHORED from ${t.oldSpan}`
            : 'MODIFIED';
      out.push(
        `- \`${t.relPath}\` **L${t.lineStart}-L${t.lineEnd}** [${statusTag}] — ${t.context}`,
      );
    }
    out.push('');
  }

  // Downstream Blast Radius (Direct Importers) — answers "who breaks if I edit this file?" in <2ms
  const impactIndex = loadImpactIndex(wikiDir);
  const impactLines = [];
  const seenImpactFiles = new Set();
  const collectedImporters = [];
  for (const rel of [
    ...liveDeltaHits.slice(0, 2).map((d) => d.relPath),
    ...rankedTargets.filter((t) => t.exists).map((t) => t.relPath),
  ]) {
    if (seenImpactFiles.has(rel)) continue;
    seenImpactFiles.add(rel);
    const info = impactIndex[rel];
    if (!info || info.fanIn <= 0) continue;
    for (const imp of info.importers || []) {
      if (!collectedImporters.includes(imp)) collectedImporters.push(imp);
    }
    const topImporters = (info.importers || []).slice(0, 5).map((p) => `\`${p}\``).join(', ');
    const more = info.prodCount > 5 ? ` (+${info.prodCount - 5} more)` : '';
    const noun = info.fanIn === 1 ? 'importer' : 'importers';
    const testsNote = info.testCount > 0 ? `, ${info.testCount} ${info.testCount === 1 ? 'test' : 'tests'}` : '';
    impactLines.push(
      `- \`${rel}\` (**${info.fanIn}** ${noun}${testsNote}) ← ${topImporters || '(tests only)'}${more}`,
    );
    if (impactLines.length >= 4) break;
  }
  if (impactLines.length > 0) {
    out.push('## Downstream Impact Radius (Direct Importers — check before changing exported types)');
    for (const ln of impactLines) out.push(ln);
    out.push('');
  }

  // Targeted Downstream Symbol Reference Lines (scans ONLY direct importers in <8ms!)
  const candidateSymbols = extractCandidateSymbols(query, options.symbol || '');
  if (options.symbol && /^[A-Za-z_$][\w$]*$/u.test(options.symbol)) {
    // An explicit symbol asks "who uses this?": answer completely, repo-wide.
    const usages = findSymbolUsagesRepoWide(repoRoot, options.symbol);
    if (usages.length > 0) out.push(...formatSymbolUsages(options.symbol, usages, 150));
  } else if (candidateSymbols.length > 0 && collectedImporters.length > 0) {
    const refHits = findSymbolReferencesInImporters(repoRoot, collectedImporters, candidateSymbols, 10);
    if (refHits.length > 0) {
      out.push(`## Exact Downstream Symbol References (${candidateSymbols.map((s) => `\`${s}\``).join(', ')})`);
      for (const h of refHits) {
        out.push(`- \`${h.relPath}:L${h.line}\`: \`${h.text.replace(/`/gu, "'")}\``);
      }
      out.push('');
    }
  }

  if (topSections.length > 0) {
    out.push('## Key Architectural Context');
    for (const s of topSections.slice(0, 2)) {
      const condensed = s.cleanSec
        .split('\n')
        .filter((ln) => ln.trim() && !ln.trim().startsWith('#'))
        .slice(0, 4)
        .map((ln) => ln.replace(/\[([^\]]+)\]\([^)]+\)/gu, '`$1`').trim())
        .join(' ');
      out.push(`- **[${s.page} · ${s.heading}]**: ${condensed.slice(0, 280)}`);
    }
    out.push('');
  } else if (liveDeltaHits.length === 0) {
    out.push('- No direct Wiki section matched query; fall back to targeted symbol grep.');
  }

  // Inline Live Disk Code Slices for Top 3 Targets (eliminates extra read round-trips before edit!)
  const combinedSliceCandidates = [
    ...liveDeltaHits.slice(0, 2).map((d) => ({ relPath: d.relPath, lineStart: d.lineStart, lineEnd: d.lineEnd })),
    ...rankedTargets.filter((t) => t.exists).slice(0, 3),
  ];
  const seenSliceFiles = new Set();
  const inlineSlices = [];
  for (const cand of combinedSliceCandidates) {
    const winKey = `${cand.relPath}:${cand.lineStart}`;
    if (seenSliceFiles.has(winKey)) continue;
    seenSliceFiles.add(winKey);
    try {
      const raw = readFileSync(path.join(repoRoot, cand.relPath), 'utf8').replace(/\r\n/gu, '\n');
      const allLines = raw.split('\n');
      const s = Math.max(1, cand.lineStart - 2);
      const e = Math.min(allLines.length, Math.min(cand.lineEnd + 3, cand.lineStart + 36));
      const body = [];
      for (let ln = s; ln <= e; ln += 1) {
        body.push(`${String(ln).padStart(4, ' ')} | ${allLines[ln - 1] ?? ''}`);
      }
      inlineSlices.push(`### Live Disk Slice: \`${cand.relPath}\` (L${s}-L${e} of ${allLines.length})\n\`\`\`\n${body.join('\n')}\n\`\`\``);
    } catch {
      // Skip unreadable file
    }
    if (inlineSlices.length >= 3) break;
  }

  if (inlineSlices.length > 0) {
    out.push('## Live Disk Code Windows (Exact current lines — edit directly without re-reading if sufficient)');
    out.push(...inlineSlices);
  }

  return out.join('\n');
}

/**
 * Zero-dependency File Symbol Outline & Exact Symbol Body Inspector (`wiki_locate` with `file`):
 * - Without `symbol`: returns compact AST symbol outline (`Lstart-Lend`) + downstream importers
 *   (saves ~95% tokens vs reading a 2,000-line file in full).
 * - With `symbol`: extracts exact complete symbol body + downstream reference lines (<8ms).
 */
export function inspectFileSymbolsFast(repoRoot, wikiDir, relFile, symbolName = '') {
  const t0 = Date.now();
  const absRepo = path.resolve(repoRoot);
  const cleanRel = String(relFile || '')
    .trim()
    .replace(/\\/gu, '/')
    .replace(/^\.\//u, '')
    .replace(/^\/+/u, '');
  if (!cleanRel) throw new Error('`file` must be a non-empty relative path.');
  const absFile = path.resolve(absRepo, cleanRel);
  const relBack = path.relative(absRepo, absFile);
  if (relBack.startsWith('..') || path.isAbsolute(relBack)) {
    throw new Error(`File path "${relFile}" escapes repository root.`);
  }
  if (!existsSync(absFile)) {
    throw new Error(`File not found: ${cleanRel}`);
  }
  if (statSync(absFile).isDirectory()) {
    const dir = stripTrailingSlashes(cleanRel);
    const def = symbolName ? findDefinitionIn(absRepo, dir, String(symbolName).trim()) : null;
    if (def) return inspectFileSymbolsFast(repoRoot, wikiDir, def, symbolName);
    return describeDirectory(absRepo, dir);
  }

  const raw = readFileSync(absFile, 'utf8').replace(/\r\n/gu, '\n');
  const allLines = raw.split('\n');
  const lang = EXT_TO_LANG[path.extname(cleanRel).toLowerCase()] || 'text';
  const parsed = lang !== 'text' ? parseSourceFile(raw, lang, cleanRel) : { lineCount: allLines.length, symbols: [] };
  const symQuery = String(symbolName || '').trim();
  const isJs = lang === 'typescript' || lang === 'javascript';

  const out = [];
  out.push(
    `# File Symbol Inspector: \`${cleanRel}\` (${allLines.length} lines, ${parsed.symbols.length} symbols)`,
  );
  const pkgLine = isJs ? describePackageLine(absRepo, cleanRel) : '';
  if (pkgLine) out.push(pkgLine);
  if (!isJs) {
    const impactInfo = loadImpactIndex(wikiDir)[cleanRel];
    if (impactInfo && impactInfo.fanIn > 0) {
      const topImporters = (impactInfo.importers || []).slice(0, 5).map((p) => `\`${p}\``).join(', ');
      const more = impactInfo.prodCount > 5 ? ` (+${impactInfo.prodCount - 5} more)` : '';
      out.push(`- **Imported by**: ${impactInfo.fanIn} files ← ${topImporters || '(tests only)'}${more}`);
    }
  }
  out.push('');

  if (symQuery) {
    const qLower = symQuery.toLowerCase();
    const exact = parsed.symbols.filter((s) => s.name.toLowerCase() === qLower);
    const matched =
      exact.length > 0
        ? exact
        : parsed.symbols.filter((s) => s.name.toLowerCase().includes(qLower) || s.signature.toLowerCase().includes(qLower));

    if (matched.length === 0) {
      out.push(`- Symbol \`${symQuery}\` not found in \`${cleanRel}\`. Available top symbols:`);
      for (const s of parsed.symbols.slice(0, 20)) {
        out.push(`  - \`${s.signature}\` (L${s.lineStart}-L${s.lineEnd})`);
      }
      return `${out.join('\n')}\n`;
    }

    for (const sym of matched.slice(0, 3)) {
      const start = Math.max(1, sym.lineStart);
      const end = Math.min(allLines.length, Math.min(sym.lineEnd, sym.lineStart + 119));
      const truncated = sym.lineEnd > end ? ` (truncated at +120 lines; full ends at L${sym.lineEnd})` : '';
      out.push(`## Symbol Body: \`${sym.name}\` (\`${cleanRel}:L${sym.lineStart}-L${sym.lineEnd}\`)${truncated}`);
      out.push('```');
      for (let ln = start; ln <= end; ln += 1) {
        out.push(`${String(ln).padStart(4, ' ')} | ${allLines[ln - 1] ?? ''}`);
      }
      out.push('```');
      out.push('');
    }

    const usages = findSymbolUsagesRepoWide(absRepo, matched[0].name);
    const trace = isJs && matched[0].exported !== false ? traceImporters(absRepo, cleanRel, [matched[0].name]) : null;
    if (trace && trace.importers.length > 0) {
      out.push(
        ...formatImporters(`Who imports \`${matched[0].name}\``, trace, {
          maxTotal: 50,
          wordMatches: usages.map((u) => u.relPath),
          word: matched[0].name,
        }),
      );
    } else if (usages.length > 0) {
      out.push(...formatSymbolUsages(matched[0].name, usages, 150));
    }
    out.push(`(${Date.now() - t0}ms)`);
    return `${out.join('\n')}\n`;
  }

  if (isJs) {
    const exported = parsed.symbols.filter((s) => s.exported && !s.parent).map((s) => s.name);
    if (exported.length > 0) {
      out.push(...formatImporters('Who imports this file', traceImporters(absRepo, cleanRel, exported), { maxTotal: 40 }));
    }
  }

  out.push('## Symbol Outline (Call `wiki_locate` with `file` + `symbol` to inspect a full body)');
  if (parsed.symbols.length === 0) {
    out.push('- No structured top-level symbols detected.');
  } else {
    for (const s of parsed.symbols.slice(0, 60)) {
      const span = s.lineEnd > s.lineStart ? `L${s.lineStart}-L${s.lineEnd}` : `L${s.lineStart}`;
      out.push(`- **${span}** \`${s.signature.replace(/`/gu, "'").slice(0, 120)}\``);
    }
    if (parsed.symbols.length > 60) {
      out.push(`- *(+${parsed.symbols.length - 60} more symbols)*`);
    }
  }
  out.push(`(${Date.now() - t0}ms)`);
  return `${out.join('\n')}\n`;
}

/** One line on the package a file belongs to: its import name, entry and how to test/check it. */
function describePackageLine(absRepo, relFile) {
  const info = createSpecifierResolver(absRepo).packageOf(relFile);
  if (!info || !info.dir) return '';
  const scripts = ['test', 'check', 'typecheck', 'lint', 'build']
    .filter((k) => info.scripts[k])
    .map((k) => `\`${k}\`: \`${String(info.scripts[k]).slice(0, 60)}\``);
  return `- **Package**: \`${info.name}\` (\`${info.dir}/\`)${scripts.length ? ` — scripts run from \`${info.dir}/\`: ${scripts.join(', ')}` : ''}`;
}

/** The file under `relDir` that declares `symbol` (source before tests), or null. */
function findDefinitionIn(absRepo, relDir, symbol) {
  if (!/^[A-Za-z_$][\w$]*$/u.test(symbol)) return null;
  // POSIX ERE (git grep -E): no \\s or \\b.
  const sp = '[[:space:]]';
  const re = `^${sp}*(export${sp}+)?(declare${sp}+)?(default${sp}+)?(abstract${sp}+)?(type|interface|class|function|const|let|var|enum|def|struct|fn|func)${sp}+${symbol.replace(/\$/gu, '[$]')}([^A-Za-z0-9_$,}]|$)`;
  let hits = [];
  try {
    hits = execFileSync('git', ['-C', absRepo, 'grep', '-l', '-E', '--untracked', '--exclude-standard', '-e', re, '--', relDir || '.'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 4000,
    })
      .split('\n')
      .filter((f) => f && EXT_TO_LANG[path.extname(f).toLowerCase()] && !/(^|\/)(node_modules|dist|examples?)\//u.test(f));
  } catch {
    return null;
  }
  const isTest = (f) => /(^|\/)(test|tests|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$/iu.test(f);
  hits.sort((a, b) => Number(isTest(a)) - Number(isTest(b)) || a.length - b.length);
  // A line like `type X,` inside an export list also matches; keep files whose parse declares it.
  for (const f of hits.slice(0, 20)) {
    try {
      const parsed = parseSourceFile(readFileSync(path.join(absRepo, f), 'utf8'), EXT_TO_LANG[path.extname(f).toLowerCase()], f);
      if (parsed.symbols.some((s) => s.name === symbol)) return f;
    } catch {
      // unreadable: skip
    }
  }
  return null;
}

/** `file` pointing at a folder: its package, entry files and the code files in it with their symbols. */
function describeDirectory(absRepo, relDir) {
  const out = [`# Folder: \`${relDir}/\``];
  const resolver = createSpecifierResolver(absRepo);
  const info = resolver.packageOf(`${relDir}/x`);
  if (info && info.dir === relDir) {
    const entries = [];
    for (const spec of [info.name]) {
      const hit = resolver.resolve(`${relDir}/x.ts`, spec);
      if (hit) entries.push(`\`${spec}\` → \`${hit}\``);
    }
    out.push(describePackageLine(absRepo, `${relDir}/x`));
    if (entries.length) out.push(`- **Entry**: ${entries.join(', ')}`);
  }
  let files = [];
  try {
    files = execFileSync('git', ['-C', absRepo, 'ls-files', '--cached', '--others', '--exclude-standard', '--', relDir], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 4000,
    })
      .split('\n')
      .filter((f) => f && EXT_TO_LANG[path.extname(f).toLowerCase()]);
  } catch {
    files = [];
  }
  out.push(`- ${files.length} code files. Call \`wiki_locate\` with one of them as \`file\` (and a \`symbol\`) for bodies and importers.`);
  for (const f of files.slice(0, 40)) {
    let names = '';
    try {
      const parsed = parseSourceFile(readFileSync(path.join(absRepo, f), 'utf8'), EXT_TO_LANG[path.extname(f).toLowerCase()], f);
      const top = parsed.symbols.filter((s) => !s.parent && s.exported !== false).map((s) => s.name);
      names = top.length ? `: ${top.slice(0, 12).join(', ')}${top.length > 12 ? ` +${top.length - 12}` : ''}` : '';
    } catch {
      names = '';
    }
    out.push(`- \`${f}\`${names}`);
  }
  if (files.length > 40) out.push(`- … ${files.length - 40} more`);
  return `${out.join('\n')}\n`;
}

function collectGitRenamesSince(repoRoot, baseHead) {
  const renames = new Map();
  const applyRename = (oldP, newP) => {
    if (!oldP || !newP || oldP === newP) return;
    // Compose rename chains (A -> B then B -> C becomes A -> C)
    let chained = false;
    for (const [k, v] of renames.entries()) {
      if (v === oldP) {
        renames.set(k, newP);
        chained = true;
      }
    }
    if (!chained) renames.set(oldP, newP);
  };
  const parseLines = (raw) => {
    for (const ln of raw.split('\n')) {
      if (!ln) continue;
      const parts = ln.split('\t');
      if (parts.length >= 3 && parts[0].startsWith('R')) {
        applyRename(parts[1].replace(/\\/gu, '/').trim(), parts[2].replace(/\\/gu, '/').trim());
      }
    }
  };
  const runGit = (args) => {
    try {
      const raw = execFileSync('git', ['-C', repoRoot, ...args], {
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString('utf8')
        .trim();
      if (raw) parseLines(raw);
    } catch {
      // Ignore non-git or invalid baseHead
    }
  };
  if (baseHead) {
    // Replay per-commit renames in chronological order so heavy edits prior to `git mv` still resolve cleanly
    runGit(['log', '-M', '--diff-filter=R', '--name-status', '--format=', '--reverse', `${baseHead}..HEAD`]);
  }
  runGit(['diff', '-M', '--name-status', '--cached']);
  return renames;
}

/**
 * Zero-Token Deterministic AST Wiki Sync (`repowiki sync` — <80ms, 0 LLM tokens!).
 * Replaces expensive LLM prose rewrites during active coding sprints by:
 *  1) Following `git mv` file renames/moves and rewriting old citation paths automatically;
 *  2) Re-anchoring shifted `[label](path#Lstart-Lend)` citations in existing `.md` pages via live AST;
 *  3) Indexing newly created/modified files & symbols into hidden machine index `.repowiki/delta-index.json`
 *     (and removing legacy `03-guides/00-live-delta.md` so human Wiki navigation stays clean);
 *  4) Updating `manifest.json` SHA-1 fingerprints and Git HEAD baseline.
 */
/** Replace the line span inside a citation label: `x.ts:L10-L20` / `x.ts:10-20` / `Foo (L3)`. */
function relabelSpan(label, newSpan) {
  if (/L\d+(?:-L?\d+)?/u.test(label)) return label.replace(/L\d+(?:-L?\d+)?/u, newSpan);
  if (/:\d+(?:-\d+)?/u.test(label)) return label.replace(/:\d+(?:-\d+)?/u, `:${newSpan}`);
  return label;
}

export function syncWikiAstDeterministic(repoRoot, wikiDir) {
  const t0 = Date.now();
  const manifest = loadManifest(wikiDir);

  // Remove legacy human-facing 03-guides/00-live-delta.md so the human Wiki sidebar stays 100% clean
  const legacyDeltaAbs = path.join(wikiDir, LEGACY_DELTA_MD_PAGE);
  if (existsSync(legacyDeltaAbs)) {
    try {
      rmSync(legacyDeltaAbs, { force: true });
    } catch {
      // Non-fatal cleanup
    }
  }
  if (manifest.pages && Object.prototype.hasOwnProperty.call(manifest.pages, LEGACY_DELTA_MD_PAGE)) {
    delete manifest.pages[LEGACY_DELTA_MD_PAGE];
  }

  if (!manifest.baselineGitHead && manifest.gitHead) {
    manifest.baselineGitHead = manifest.gitHead;
  }
  const diffBase = manifest.baselineGitHead || manifest.gitHead;
  const renameMap = collectGitRenamesSince(repoRoot, diffBase);
  if (manifest.gitHead && manifest.gitHead !== diffBase) {
    for (const [k, v] of collectGitRenamesSince(repoRoot, manifest.gitHead)) {
      renameMap.set(k, v);
    }
  }
  const deltaSet = new Set([
    ...(manifest.deltaTrackedFiles || []).map((f) => renameMap.get(f) || f),
    ...collectGitDeltaFilesSince(repoRoot, diffBase),
    ...collectGitDeltaFilesSince(repoRoot, manifest.gitHead),
    ...renameMap.values(),
  ]);

  // Also include any file in manifest.fileHashes whose SHA-1 changed
  for (const [relPath, oldHash] of Object.entries(manifest.fileHashes ?? {})) {
    const curHash = hashFileSha1(path.join(repoRoot, relPath));
    if (curHash && curHash !== oldHash) {
      deltaSet.add(relPath);
    }
  }
  const deltaFiles = [...deltaSet];
  manifest.deltaTrackedFiles = deltaFiles;

  const parsedMap = new Map();
  for (const rel of deltaFiles) {
    const lang = EXT_TO_LANG[path.extname(rel).toLowerCase()];
    if (!lang) continue;
    try {
      const raw = readFileSync(path.join(repoRoot, rel), 'utf8');
      parsedMap.set(rel, parseSourceFile(raw, lang, rel));
    } catch {
      // Ignore deleted or unreadable file
    }
  }

  let reanchoredCount = 0;
  const reanchoredDetails = [];
  const mdPages = listMarkdownWikiPages(wikiDir).filter((p) => p !== LEGACY_DELTA_MD_PAGE);

  for (const relDoc of mdPages) {
    const absDoc = path.join(wikiDir, relDoc);
    let md;
    try {
      md = readFileSync(absDoc, 'utf8').replace(/\r\n/gu, '\n');
    } catch {
      continue;
    }
    let changedDoc = false;
    const anchorBySpan = new Map();
    for (const a of manifest.pages?.[relDoc]?.anchors || []) {
      const k = `${a.file}:${a.start}-${a.end}`;
      if (!anchorBySpan.has(k)) anchorBySpan.set(k, a);
    }
    const updatedLines = md.split('\n').map((line) => {
      return line.replace(
        /\[([^\]]+)\]\(([^)\s#]+)#L?(\d+)(?:-L?(\d+))?\)/gu,
        (fullMatch, label, hrefPath, sStr, eStr, matchOffset) => {
          const origRel = hrefPath.replace(/^\.\//u, '');
          const renamedTo = renameMap.get(origRel);
          const cleanRel = renamedTo || origRel;
          let nextHref = renamedTo ? (hrefPath.startsWith('./') ? `./${renamedTo}` : renamedTo) : hrefPath;
          let nextLabel = label;
          let didRename = false;
          if (renamedTo) {
            const oldBase = path.posix.basename(origRel);
            const newBase = path.posix.basename(renamedTo);
            if (nextLabel.includes(origRel)) nextLabel = nextLabel.replace(origRel, renamedTo);
            else if (nextLabel.includes(oldBase)) nextLabel = nextLabel.replace(oldBase, newBase);
            didRename = true;
            changedDoc = true;
            reanchoredCount += 1;
            reanchoredDetails.push({
              doc: relDoc,
              file: renamedTo,
              symbol: '(renamed)',
              from: origRel,
              to: renamedTo,
            });
          }

          const oldS = Number.parseInt(sStr, 10);
          const oldE = eStr ? Number.parseInt(eStr, 10) : oldS;
          const oldSpan = eStr ? `L${oldS}-L${oldE}` : `L${oldS}`;
          // Look anchors up by where they were before this sync: updating one anchor must
          // not make it match another citation that sits at its new lines.
          const anchor =
            anchorBySpan.get(`${origRel}:${oldS}-${oldE}`) || anchorBySpan.get(`${cleanRel}:${oldS}-${oldE}`);
          if (anchor) anchor.file = cleanRel;
          const parsed = parsedMap.get(cleanRel);
          if (!parsed || parsed.symbols.length === 0) {
            return didRename ? `[${nextLabel}](${nextHref}#${oldSpan})` : fullMatch;
          }
          // Prefer the symbol recorded when the chapter was written: it works even when the
          // citation label does not name the symbol, and keeps part-of-symbol ranges precise.
          const loc = anchor ? relocateAnchor(anchor, parsed.symbols) : null;
          if (loc) {
            anchor.start = loc.start;
            anchor.end = loc.end;
            anchor.symStart = loc.sym.lineStart;
            anchor.symEnd = loc.sym.lineEnd;
            if (loc.start === oldS && loc.end === oldE) {
              return didRename ? `[${nextLabel}](${nextHref}#${oldSpan})` : fullMatch;
            }
            changedDoc = true;
            if (!didRename) reanchoredCount += 1;
            const newSpan = `L${loc.start}-L${loc.end}`;
            reanchoredDetails.push({ doc: relDoc, file: cleanRel, symbol: anchor.symbol, from: `L${oldS}-L${oldE}`, to: newSpan });
            nextLabel = relabelSpan(nextLabel, newSpan);
            return `[${nextLabel}](${nextHref}#${newSpan})`;
          }
          // Match identifiers in the immediate local window (~48 chars before citation + label itself)
          // and pick the symbol closest to oldS within a sane drift window (<= 250 lines)!
          const localPrefix = line.slice(Math.max(0, matchOffset - 48), matchOffset) + ' ' + nextLabel;
          const localIdents = new Set(
            (localPrefix.match(/[A-Za-z_$][A-Za-z0-9_$]{2,}/gu) || []).map((x) => x.toLowerCase()),
          );
          const candidates = parsed.symbols.filter(
            (sym) => localIdents.has(sym.name.toLowerCase()) && Math.abs(sym.lineStart - oldS) <= 250,
          );
          if (candidates.length === 0) {
            return didRename ? `[${nextLabel}](${nextHref}#${oldSpan})` : fullMatch;
          }
          candidates.sort((a, b) => Math.abs(a.lineStart - oldS) - Math.abs(b.lineStart - oldS));
          const matchedSym = candidates[0];
          if (matchedSym.lineStart === oldS && matchedSym.lineEnd === oldE) {
            return didRename ? `[${nextLabel}](${nextHref}#${oldSpan})` : fullMatch;
          }
          changedDoc = true;
          if (!didRename) reanchoredCount += 1;
          const newSpan = `L${matchedSym.lineStart}-L${matchedSym.lineEnd}`;
          if (anchor) {
            anchor.start = matchedSym.lineStart;
            anchor.end = matchedSym.lineEnd;
            anchor.symbol = matchedSym.name;
            anchor.symStart = matchedSym.lineStart;
            anchor.symEnd = matchedSym.lineEnd;
          }
          reanchoredDetails.push({
            doc: relDoc,
            file: cleanRel,
            symbol: matchedSym.name,
            from: `L${oldS}-L${oldE}`,
            to: newSpan,
          });
          nextLabel = relabelSpan(nextLabel, newSpan);
          return `[${nextLabel}](${nextHref}#${newSpan})`;
        },
      );
    });
    if (changedDoc) {
      writeFileSync(absDoc, updatedLines.join('\n'), 'utf8');
    }
  }

  const newHead = getGitHeadCommit(repoRoot);
  const nowIso = new Date().toISOString();

  // Write/update hidden machine delta index for newly created / modified symbols
  let deltaPagePath = null;
  if (parsedMap.size > 0) {
    const files = [...parsedMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([relPath, parsed]) => ({
        relPath,
        lineCount: parsed.lineCount,
        symbols: [...parsed.symbols]
          .sort((a, b) => a.lineStart - b.lineStart || a.name.localeCompare(b.name))
          .slice(0, 32)
          .map((s) => ({
            name: s.name,
            kind: s.kind,
            signature: s.signature,
            lineStart: s.lineStart,
            lineEnd: s.lineEnd,
          })),
      }));

    deltaPagePath = DELTA_INDEX_FILE;
    mkdirSync(wikiDir, { recursive: true });
    writeFileSync(
      path.join(wikiDir, DELTA_INDEX_FILE),
      `${JSON.stringify({ updatedAt: nowIso, gitHead: newHead, files }, null, 2)}\n`,
      'utf8',
    );
  }

  let headSubject = '';
  try {
    headSubject = execFileSync('git', ['-C', repoRoot, 'log', '-1', '--format=%s'], {
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString('utf8')
      .trim();
  } catch {
    // Ignore non-git
  }

  if (!Array.isArray(manifest.syncHistory)) manifest.syncHistory = [];
  if (parsedMap.size > 0 || reanchoredCount > 0) {
    const entry = {
      at: nowIso,
      gitHead: newHead || 'working-tree',
      commitSubject: headSubject,
      elapsedMs: Date.now() - t0,
      syncedFiles: [...parsedMap.keys()],
      reanchoredCount,
      reanchoredDetails: reanchoredDetails.slice(0, 16),
    };
    // Re-syncing the same HEAD (e.g. a manual rescan) must not add a second row for one commit.
    const prev = manifest.syncHistory[0];
    if (prev && prev.gitHead === entry.gitHead) {
      const seen = new Set();
      entry.reanchoredDetails = [...entry.reanchoredDetails, ...(prev.reanchoredDetails || [])]
        .filter((d) => {
          const k = `${d.file}:${d.symbol}:${d.to}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, 16);
      entry.reanchoredCount = Math.max(reanchoredCount, prev.reanchoredCount || 0);
      manifest.syncHistory[0] = entry;
    } else {
      manifest.syncHistory.unshift(entry);
    }
    if (manifest.syncHistory.length > 25) manifest.syncHistory.length = 25;
  }

  manifest.gitHead = newHead;
  manifest.updatedAt = nowIso;
  for (const oldRel of renameMap.keys()) {
    delete manifest.fileHashes[oldRel];
  }
  for (const rel of new Set([...Object.keys(manifest.fileHashes ?? {}), ...parsedMap.keys()])) {
    const h = hashFileSha1(path.join(repoRoot, rel));
    if (h) manifest.fileHashes[rel] = h;
  }
  saveManifest(wikiDir, manifest, repoRoot);

  return {
    elapsedMs: Date.now() - t0,
    syncedFiles: [...parsedMap.keys()],
    reanchoredCitations: reanchoredCount,
    reanchoredDetails,
    deltaPagePath,
  };
}
