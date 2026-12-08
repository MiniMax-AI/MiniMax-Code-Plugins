// Who really imports a symbol (or a file): follows import statements, re-exports and package
// entries (`@scope/pkg` → `packages/pkg/src/index.ts`), so the answer to "what does changing this
// break" is a list of import lines, not every file that happens to contain the same word.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const JS_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '.jsx', '.mjs', '.cjs'];
const JS_FILE_RE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;
const IGNORED_DIR_RE = /(^|\/)(node_modules|\.git|\.repowiki|dist|build|out|coverage)(\/|$)/u;
const TEST_RE = /(^|\/)(test|tests|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$/iu;
const ESM_RE = /\b(import|export)\s+(type\s+)?(?:([\w$]+\s*,?\s*)?(\*\s*(?:as\s+[\w$]+)?|\{[^}]*\})?\s*from\s+)?['"]([^'"\n]+)['"]/gu;

/** Escape every RegExp metacharacter so a name can be embedded in `new RegExp(...)` literally. */
export function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&');
}

/** Drop trailing `/` characters without a regex (avoids polynomial backtracking on long runs). */
export function stripTrailingSlashes(s) {
  let out = String(s);
  while (out.endsWith('/')) out = out.slice(0, -1);
  return out;
}

function gitLines(repoRoot, args) {
  try {
    return execFileSync('git', ['-C', repoRoot, ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 8000,
    })
      .split('\n')
      .map((s) => s.trim().replace(/\\/gu, '/'))
      .filter(Boolean);
  } catch {
    return [];
  }
}

const isFile = (abs) => {
  try {
    return statSync(abs).isFile();
  } catch {
    return false;
  }
};

/** Workspace packages: name → { dir, exports, fields }. */
function loadPackages(repoRoot) {
  const pkgs = [];
  const files = gitLines(repoRoot, ['ls-files', '--', 'package.json', '*/package.json']);
  for (const rel of files) {
    if (IGNORED_DIR_RE.test(rel)) continue;
    try {
      const json = JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8'));
      if (!json.name) continue;
      const dir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
      pkgs.push({ name: json.name, dir, json });
    } catch {
      // not a usable manifest
    }
  }
  pkgs.sort((a, b) => b.name.length - a.name.length);
  return pkgs;
}

function exportTargets(value) {
  if (!value) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(exportTargets);
  if (typeof value === 'object') {
    const order = ['source', 'types', 'import', 'module', 'default', 'require', 'node'];
    const keys = [...order.filter((k) => k in value), ...Object.keys(value).filter((k) => !order.includes(k))];
    return keys.flatMap((k) => exportTargets(value[k]));
  }
  return [];
}

export function createSpecifierResolver(repoRoot) {
  const pkgs = loadPackages(repoRoot);
  const cache = new Map();

  const probe = (relBase) => {
    const clean = path.posix.normalize(relBase).replace(/^\.\//u, '');
    if (clean.startsWith('..')) return null;
    const abs = (r) => path.join(repoRoot, r);
    if (JS_FILE_RE.test(clean) && isFile(abs(clean))) return clean;
    const ext = path.posix.extname(clean);
    if (['.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
      const stem = clean.slice(0, -ext.length);
      for (const e of ['.ts', '.tsx', '.mts', '.cts', '.d.ts']) if (isFile(abs(stem + e))) return stem + e;
    }
    for (const e of JS_EXTS) if (isFile(abs(clean + e))) return clean + e;
    for (const e of JS_EXTS) if (isFile(abs(`${clean}/index${e}`))) return `${clean}/index${e}`;
    return null;
  };

  // dist/x.js or dist/x.d.ts in a manifest usually stands for src/x.ts in a source checkout.
  const probeTarget = (pkgDir, target) => {
    const t = target.replace(/^\.\//u, '');
    const join = (p) => (pkgDir ? `${pkgDir}/${p}` : p);
    const direct = probe(join(t));
    if (direct) return direct;
    const asSrc = t.replace(/^(dist|lib|build|out)\//u, 'src/').replace(/\.d\.ts$/u, '.ts');
    return probe(join(asSrc));
  };

  const resolvePackage = (pkg, sub) => {
    const join = (p) => (pkg.dir ? `${pkg.dir}/${p}` : p);
    const exp = pkg.json.exports;
    const key = sub ? `./${sub}` : '.';
    let targets = [];
    if (exp && typeof exp === 'object' && !Array.isArray(exp) && Object.keys(exp).some((k) => k.startsWith('.'))) {
      targets = exportTargets(exp[key]);
    } else if (!sub && exp) {
      targets = exportTargets(exp);
    }
    if (!sub) targets.push(...[pkg.json.source, pkg.json.types, pkg.json.typings, pkg.json.module, pkg.json.main].filter(Boolean));
    for (const t of targets) {
      const hit = probeTarget(pkg.dir, t);
      if (hit) return hit;
    }
    return sub ? probe(join(`src/${sub}`)) ?? probe(join(sub)) : probe(join('src/index')) ?? probe(join('index'));
  };

  /** Resolve `spec` imported from `fromRel` to a repo-relative file, or null. */
  function resolve(fromRel, spec) {
    const dir = path.posix.dirname(fromRel);
    const key = spec.startsWith('.') ? `${dir}\0${spec}` : spec;
    if (cache.has(key)) return cache.get(key);
    let hit = null;
    if (spec.startsWith('.')) {
      hit = probe(dir === '.' ? spec : `${dir}/${spec}`);
    } else {
      const pkg = pkgs.find((p) => spec === p.name || spec.startsWith(`${p.name}/`));
      if (pkg) hit = resolvePackage(pkg, spec === pkg.name ? '' : spec.slice(pkg.name.length + 1));
    }
    cache.set(key, hit);
    return hit;
  }

  /** The package a file belongs to, and the import specifier that names `rel` (if it is an entry). */
  function packageOf(rel) {
    const owner = pkgs
      .filter((p) => !p.dir || rel.startsWith(`${p.dir}/`))
      .sort((a, b) => b.dir.length - a.dir.length)[0];
    if (!owner) return null;
    const specs = [];
    const exp = owner.json.exports;
    const subKeys = exp && typeof exp === 'object' && !Array.isArray(exp)
      ? Object.keys(exp).filter((k) => k.startsWith('.') && !k.includes('*'))
      : [];
    for (const k of subKeys.length ? subKeys : ['.']) {
      const sub = k === '.' ? '' : k.slice(2);
      if (resolvePackage(owner, sub) === rel) specs.push(sub ? `${owner.name}/${sub}` : owner.name);
    }
    return { name: owner.name, dir: owner.dir, specs, scripts: owner.json.scripts ?? {} };
  }

  /** Outermost workspace package holding `rel` (nested example/plugin packages fold into it). */
  function groupOf(rel) {
    const outer = pkgs
      .filter((p) => p.dir && rel.startsWith(`${p.dir}/`))
      .sort((a, b) => a.dir.length - b.dir.length)[0];
    return outer?.dir ?? (rel.includes('/') ? rel.split('/')[0] : '.');
  }

  return { resolve, packageOf, groupOf };
}

/** ESM import / re-export statements with line numbers. */
function readImports(text) {
  const out = [];
  ESM_RE.lastIndex = 0;
  let m;
  while ((m = ESM_RE.exec(text)) !== null) {
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const prefix = text.slice(lineStart, m.index).trim();
    if (prefix.startsWith('//') || prefix.startsWith('*') || prefix.startsWith('/*')) continue;
    const [, kw, , def, clause = '', spec] = m;
    const names = []; // { imported, local }
    let namespace = null;
    let star = false;
    const c = clause.trim();
    if (c.startsWith('{')) {
      for (const tok of c.slice(1, -1).split(',')) {
        const t = tok.replace(/^\s*type\s+/u, '').trim();
        if (!t) continue;
        const [imported, local] = t.split(/\s+as\s+/u).map((s) => s.trim());
        names.push({ imported, local: local || imported });
      }
    } else if (c.startsWith('*')) {
      const asName = c.match(/as\s+([\w$]+)/u)?.[1];
      if (kw === 'export' && !asName) star = true;
      else namespace = asName ?? null;
    }
    if (def && kw === 'import') names.push({ imported: 'default', local: def.replace(/[\s,]/gu, '') });
    const line = text.slice(0, m.index).split('\n').length;
    out.push({ kind: kw === 'export' ? 'reexport' : 'import', spec, names, namespace, star, line, raw: m[0] });
  }
  return out;
}

/**
 * Trace who imports `symbols` defined in `defRel`, through any chain of re-exports.
 * Returns { importers: [{ relPath, line, spec, symbols, via, isTest, reexport }], reexporters, pkg }.
 */
export function traceImporters(repoRoot, defRel, symbols) {
  const resolver = createSpecifierResolver(repoRoot);
  // provider file → Map(exported name → original symbol)
  const providers = new Map([[defRel, new Map(symbols.map((s) => [s, s]))]]);
  const viaOf = new Map([[defRel, null]]);
  const texts = new Map();
  const importsOf = (rel) => {
    if (!texts.has(rel)) {
      let t = '';
      try {
        t = readFileSync(path.join(repoRoot, rel), 'utf8');
      } catch {
        // unreadable
      }
      texts.set(rel, { text: t, imports: t ? readImports(t) : [] });
    }
    return texts.get(rel);
  };

  const candidates = new Set();
  const grepped = new Set();
  const addCandidates = (names) => {
    const fresh = names.filter((n) => /^[A-Za-z_$][\w$]*$/u.test(n) && !grepped.has(n));
    if (fresh.length === 0) return;
    fresh.forEach((n) => grepped.add(n));
    for (let i = 0; i < fresh.length; i += 40) {
      const args = ['grep', '-l', '-I', '-w', '--untracked', '--exclude-standard'];
      for (const n of fresh.slice(i, i + 40)) args.push('-e', n);
      for (const rel of gitLines(repoRoot, args)) if (JS_FILE_RE.test(rel) && !IGNORED_DIR_RE.test(rel)) candidates.add(rel);
    }
  };
  addCandidates(symbols);
  for (const rel of gitLines(repoRoot, ['grep', '-l', '-I', '-E', '--untracked', '--exclude-standard', '-e', 'export \\* from', '-e', 'import \\* as'])) {
    if (JS_FILE_RE.test(rel) && !IGNORED_DIR_RE.test(rel)) candidates.add(rel);
  }

  const records = new Map(); // rel → record
  let changed = true;
  let rounds = 0;
  while (changed && rounds < 8) {
    changed = false;
    rounds += 1;
    for (const rel of candidates) {
      if (rel === defRel) continue;
      const { text, imports } = importsOf(rel);
      for (const imp of imports) {
        const target = resolver.resolve(rel, imp.spec);
        const provided = target ? providers.get(target) : null;
        if (!provided) continue;
        const used = new Map(); // local name → original
        if (imp.star) for (const [n, o] of provided) used.set(n, o);
        for (const { imported, local } of imp.names) if (provided.has(imported)) used.set(local, provided.get(imported));
        if (imp.namespace) {
          for (const [n, o] of provided) if (new RegExp(`\\b${escapeRegExp(imp.namespace)}\\.${escapeRegExp(n)}\\b`, 'u').test(text)) used.set(n, o);
        }
        if (used.size === 0) continue;
        // Point at the line naming the symbol inside a multi-line import, not the `import` keyword.
        const firstName = [...used.keys()][0];
        const at = imp.raw.search(new RegExp(`\\b${escapeRegExp(firstName)}\\b`, 'u'));
        const line = at > 0 ? imp.line + (imp.raw.slice(0, at).match(/\n/gu)?.length ?? 0) : imp.line;
        const rec = records.get(rel) ?? {
          relPath: rel,
          line,
          spec: imp.spec,
          symbols: new Set(),
          via: target === defRel ? null : target,
          isTest: TEST_RE.test(rel),
          reexport: false,
        };
        for (const o of used.values()) rec.symbols.add(o);
        if (imp.kind === 'reexport') rec.reexport = true;
        // Prefer the most direct route as the representative line.
        if (target === defRel && rec.via) Object.assign(rec, { line, spec: imp.spec, via: null });
        records.set(rel, rec);
        if (imp.kind === 'reexport') {
          const mine = providers.get(rel) ?? new Map();
          const before = mine.size;
          for (const [n, o] of used) mine.set(n, o);
          if (mine.size > before) {
            providers.set(rel, mine);
            viaOf.set(rel, target);
            addCandidates([...mine.keys()]);
            changed = true;
          }
        }
      }
    }
  }

  const importers = [...records.values()]
    .map((r) => ({ ...r, symbols: [...r.symbols] }))
    .sort((a, b) => Number(a.isTest) - Number(b.isTest) || a.relPath.localeCompare(b.relPath));
  const reexporters = importers
    .filter((r) => r.reexport)
    .map((r) => ({ relPath: r.relPath, line: r.line, pkg: resolver.packageOf(r.relPath) }));
  // "through": reached only via a re-export that lives in a different package than the definition.
  const home = resolver.groupOf(defRel);
  for (const r of importers) {
    let hop = r.via;
    let through = null;
    while (hop && hop !== defRel) {
      if (resolver.groupOf(hop) !== home) through = resolver.groupOf(hop);
      hop = viaOf.get(hop);
    }
    r.through = through;
  }
  return { defRel, importers, reexporters, pkg: resolver.packageOf(defRel), groupOf: resolver.groupOf };
}

/** Agent-facing section: resolved importers grouped by top-level package, with the line to look at. */
export function formatImporters(title, trace, { maxTotal = 60, wordMatches = null, word = '' } = {}) {
  const { importers, reexporters, pkg, groupOf } = trace;
  const out = [];
  const home = pkg ? groupOf(pkg.dir ? `${pkg.dir}/x` : 'x') : '';
  const groups = new Map();
  for (const r of importers) {
    const k = groupOf(r.relPath);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const tests = importers.filter((r) => r.isTest).length;
  const indirect = importers.filter((r) => r.through).length;
  out.push(
    `## ${title}: ${importers.length} files in ${groups.size} packages (${tests} tests) — from resolved import statements, not a text search`,
  );
  if (importers.length === 0) out.push('- Nothing in the repo imports it.');
  if (reexporters.length > 0) {
    const shown = reexporters.slice(0, 6).map((r) => {
      const entry = r.pkg?.specs?.length ? ` (= \`${r.pkg.specs.join('`, `')}\`)` : '';
      return `\`${r.relPath}:L${r.line}\`${entry}`;
    });
    out.push(`- Re-exported by ${shown.join(', ')}${reexporters.length > 6 ? ` and ${reexporters.length - 6} more` : ''}; files importing through them are included.`);
  }
  if (indirect > 0) {
    out.push(`- ${importers.length - indirect} files import it directly (the defining file or its own package entry); ${indirect} only through another package's re-export (marked "through …").`);
  }
  out.push(`- By package: ${[...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, rows]) => `\`${k}\` ${rows.length}`).join(', ')}`);
  // Its own package first (where it is exported and tested), then other packages' source, then their tests.
  const rank = (r) => (groupOf(r.relPath) === home ? 0 : r.isTest ? 2 : 1);
  const ordered = [...importers].sort(
    (a, b) => rank(a) - rank(b) || Number(a.isTest) - Number(b.isTest) || a.relPath.localeCompare(b.relPath),
  );
  for (const r of ordered.slice(0, maxTotal)) {
    const syms = r.symbols.length <= 5 ? r.symbols.join(', ') : `${r.symbols.slice(0, 5).join(', ')} +${r.symbols.length - 5}`;
    const tags = `${r.isTest ? ' [test]' : ''}${r.reexport ? ' [re-export]' : ''}${r.through ? ` through \`${r.through}\`` : ''}`;
    out.push(`- \`${r.relPath}:L${r.line}\`${tags} ← \`${r.spec}\`: ${syms}`);
  }
  if (ordered.length > maxTotal) {
    out.push(`- … ${ordered.length - maxTotal} more (${ordered.slice(maxTotal).filter((r) => r.isTest).length} of them tests); call again with \`symbol\` to narrow to one export.`);
  }
  if (wordMatches !== null && word) {
    const listed = new Set(importers.map((r) => r.relPath));
    const others = wordMatches.filter((rel) => !listed.has(rel) && rel !== trace.defRel);
    if (others.length > 0) {
      out.push(
        `- Not listed: ${others.length} other files contain the word \`${word}\` but do not import this one (own same-named types, parameters, comments, strings), e.g. ${others.slice(0, 3).map((x) => `\`${x}\``).join(', ')}.`,
      );
    }
  }
  out.push('');
  return out;
}
