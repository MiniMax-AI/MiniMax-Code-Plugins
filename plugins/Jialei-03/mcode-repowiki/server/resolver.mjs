import path from 'node:path';

const JS_TS_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.d.ts'];

export function createImportResolver(codeFiles, workspaceMeta) {
  const exactSet = new Set();
  const byDir = new Map(); // dir -> [relPath]
  const byBasename = new Map(); // filename -> [relPath]
  const bySuffix = []; // for Java/C++ suffix matching

  for (const f of codeFiles) {
    exactSet.add(f.relPath);
    const dir = path.posix.dirname(f.relPath);
    const normDir = dir === '.' ? '' : dir;
    if (!byDir.has(normDir)) byDir.set(normDir, []);
    byDir.get(normDir).push(f.relPath);

    const base = path.posix.basename(f.relPath);
    if (!byBasename.has(base)) byBasename.set(base, []);
    byBasename.get(base).push(f.relPath);
    bySuffix.push(f.relPath);
  }

  // Index monorepo packages by name
  const npmPkgMap = new Map();
  const goModules = [];
  const pythonSubRoots = [];
  for (const pkg of workspaceMeta?.packages ?? []) {
    if (pkg.kind === 'npm' && pkg.name) {
      npmPkgMap.set(pkg.name, pkg);
    } else if (pkg.kind === 'go' && pkg.name) {
      goModules.push(pkg);
    } else if (pkg.kind === 'python' && pkg.dir) {
      pythonSubRoots.push(pkg.dir);
    }
  }
  // Sort deeper Python subroots first so nearest enclosing subproject wins!
  pythonSubRoots.sort((a, b) => b.length - a.length);
  const tsAliases = workspaceMeta?.tsAliases ?? [];

  function tryProbeJsTs(candidateBase) {
    const clean = path.posix.normalize(candidateBase).replace(/^\.\//u, '');
    if (exactSet.has(clean)) return clean;

    // Handle TypeScript ESM `.js` / `.mjs` -> `.ts` / `.tsx`
    const ext = path.posix.extname(clean);
    if (ext === '.js' || ext === '.jsx' || ext === '.mjs' || ext === '.cjs') {
      const stem = clean.slice(0, -ext.length);
      const tsCandidates = ext === '.jsx'
        ? ['.tsx', '.ts', '.jsx']
        : ['.ts', '.tsx', '.mts', '.cts', '.d.ts'];
      for (const te of tsCandidates) {
        if (exactSet.has(`${stem}${te}`)) return `${stem}${te}`;
      }
    }

    if (!ext) {
      for (const e of JS_TS_EXTS) {
        if (exactSet.has(`${clean}${e}`)) return `${clean}${e}`;
      }
      for (const e of JS_TS_EXTS) {
        if (exactSet.has(`${clean}/index${e}`)) return `${clean}/index${e}`;
      }
    }
    return null;
  }

  function tryProbePython(dottedParts, baseDir = '', fromRelPath = '') {
    const joined = dottedParts.filter(Boolean).join('/');
    if (!joined) {
      const initCandidate = baseDir ? `${baseDir}/__init__.py` : '__init__.py';
      return exactSet.has(initCandidate) ? initCandidate : null;
    }
    const prefixes = [];
    if (baseDir !== '') {
      prefixes.push(baseDir);
    } else {
      // Check nearest enclosing Python subproject root first (for monorepos / nested projects)
      if (fromRelPath) {
        const enclosing = pythonSubRoots.find((sr) => fromRelPath.startsWith(`${sr}/`));
        if (enclosing) {
          prefixes.push(`${enclosing}/src`, enclosing);
        }
      }
      prefixes.push('', 'src', 'lib', 'app');
    }
    for (const pre of prefixes) {
      const target = pre ? `${pre}/${joined}` : joined;
      if (exactSet.has(`${target}.py`)) return `${target}.py`;
      if (exactSet.has(`${target}.pyi`)) return `${target}.pyi`;
      if (exactSet.has(`${target}/__init__.py`)) return `${target}/__init__.py`;
    }
    return null;
  }

  /**
   * Resolve an import entry from `fromFile` into 0..N repository `relPath` targets.
   */
  function resolveImport(fromFile, imp) {
    const spec = imp.specifier;
    if (!spec) return [];
    const fromDir = path.posix.dirname(fromFile.relPath);
    const normFromDir = fromDir === '.' ? '' : fromDir;
    const lang = fromFile.lang;

    // ── TypeScript / JavaScript ──
    if (lang === 'typescript' || lang === 'javascript') {
      if (spec.startsWith('node:') || spec.startsWith('http://') || spec.startsWith('https://')) {
        return [];
      }
      if (spec.startsWith('.')) {
        const joined = normFromDir ? `${normFromDir}/${spec}` : spec;
        const hit = tryProbeJsTs(joined);
        return hit ? [hit] : [];
      }
      // tsconfig `paths` aliases (e.g., `@/*` -> `src/*`)
      for (const alias of tsAliases) {
        if (alias.aliasPattern.endsWith('/*')) {
          const prefix = alias.aliasPattern.slice(0, -1); // `@/`
          if (spec.startsWith(prefix)) {
            const rest = spec.slice(prefix.length);
            const targetBase = alias.targetPattern.replace(/\*$/u, rest);
            const hit = tryProbeJsTs(targetBase);
            if (hit) return [hit];
          }
        } else if (alias.aliasPattern === spec) {
          const hit = tryProbeJsTs(alias.targetPattern);
          if (hit) return [hit];
        }
      }
      // Common `@/` convention even if tsconfig omitted
      if (spec.startsWith('@/')) {
        const hit = tryProbeJsTs(`src/${spec.slice(2)}`) ?? tryProbeJsTs(spec.slice(2));
        if (hit) return [hit];
      }
      // Monorepo workspace package resolution (`@scope/pkg` or `@scope/pkg/subpath`)
      for (const [pkgName, pkg] of npmPkgMap.entries()) {
        if (spec === pkgName) {
          for (const ep of pkg.entrypoints) {
            const hit = tryProbeJsTs(ep);
            if (hit) return [hit];
          }
          const fallback =
            tryProbeJsTs(pkg.dir ? `${pkg.dir}/src/index` : 'src/index') ??
            tryProbeJsTs(pkg.dir ? `${pkg.dir}/index` : 'index');
          if (fallback) return [fallback];
        } else if (spec.startsWith(`${pkgName}/`)) {
          const sub = spec.slice(pkgName.length + 1);
          const hit =
            tryProbeJsTs(pkg.dir ? `${pkg.dir}/src/${sub}` : `src/${sub}`) ??
            tryProbeJsTs(pkg.dir ? `${pkg.dir}/${sub}` : sub);
          if (hit) return [hit];
        }
      }
      return [];
    }

    // ── Python ──
    if (lang === 'python') {
      const leadDots = spec.match(/^(\.+)(.*)$/u);
      if (leadDots) {
        const upCount = leadDots[1].length - 1;
        const rest = leadDots[2];
        let anchor = normFromDir;
        for (let k = 0; k < upCount; k += 1) {
          anchor = path.posix.dirname(anchor);
          if (anchor === '.') anchor = '';
        }
        const parts = rest ? rest.split('.') : [];
        const direct = tryProbePython(parts, anchor);
        if (direct) return [direct];
        // Maybe imported symbol is a submodule: `from . import utils`
        const subHits = [];
        for (const sym of imp.symbols ?? []) {
          const sub = tryProbePython([...parts, sym], anchor);
          if (sub) subHits.push(sub);
        }
        return subHits;
      }
      const parts = spec.split('.');
      const direct =
        tryProbePython(parts, '', fromFile.relPath) ??
        (normFromDir ? tryProbePython(parts, normFromDir, fromFile.relPath) : null);
      if (direct) return [direct];

      // `from pkg.sub import module_name`
      const subHits = [];
      for (const sym of imp.symbols ?? []) {
        const sub = tryProbePython([...parts, sym], '', fromFile.relPath);
        if (sub) subHits.push(sub);
      }
      if (subHits.length > 0) return subHits;

      // Progressive prefix fallback: `from pkg.mod import ClassName`
      if (parts.length > 1) {
        const parentHit = tryProbePython(parts.slice(0, -1), '', fromFile.relPath);
        if (parentHit) return [parentHit];
      }
      return [];
    }

    // ── Go ──
    if (lang === 'go') {
      for (const gm of goModules) {
        if (spec === gm.name || spec.startsWith(`${gm.name}/`)) {
          const sub = spec === gm.name ? '' : spec.slice(gm.name.length + 1);
          const targetDir = gm.dir ? (sub ? `${gm.dir}/${sub}` : gm.dir) : sub;
          const files = (byDir.get(targetDir) ?? []).filter((p) => !p.endsWith('_test.go'));
          return files.slice(0, 6);
        }
      }
      return [];
    }

    // ── Rust ──
    if (lang === 'rust') {
      if (spec.startsWith('mod::')) {
        const modName = spec.slice(5);
        const crateSrc = normFromDir || 'src';
        for (const cand of [
          `${crateSrc}/${modName}.rs`,
          `${crateSrc}/${modName}/mod.rs`,
          `src/${modName}.rs`,
          `src/${modName}/mod.rs`,
        ]) {
          if (exactSet.has(cand)) return [cand];
        }
        return [];
      }
      const cleaned = spec.replace(/^::/u, '');
      let anchor = null;
      let rest = '';
      if (cleaned.startsWith('crate::')) {
        // Find nearest `src` ancestor of `fromFile`
        const srcIdx = fromFile.relPath.lastIndexOf('/src/');
        anchor = srcIdx >= 0 ? `${fromFile.relPath.slice(0, srcIdx)}/src` : 'src';
        rest = cleaned.slice(7);
      } else if (cleaned.startsWith('self::')) {
        anchor = normFromDir;
        rest = cleaned.slice(6);
      } else if (cleaned.startsWith('super::')) {
        const parent = path.posix.dirname(normFromDir);
        anchor = parent === '.' ? '' : parent;
        rest = cleaned.slice(7);
      }
      if (anchor !== null) {
        const segs = rest.split(/::|\{/u)[0].split('::').filter(Boolean);
        for (let len = segs.length; len >= 1; len -= 1) {
          const sub = segs.slice(0, len).join('/');
          const base = anchor ? `${anchor}/${sub}` : sub;
          if (exactSet.has(`${base}.rs`)) return [`${base}.rs`];
          if (exactSet.has(`${base}/mod.rs`)) return [`${base}/mod.rs`];
        }
      }
      return [];
    }

    // ── C / C++ ──
    if (lang === 'c' || lang === 'cpp') {
      const relCand = path.posix.normalize(normFromDir ? `${normFromDir}/${spec}` : spec).replace(/^\.\//u, '');
      if (exactSet.has(relCand)) return [relCand];
      for (const pre of ['include', 'src', '']) {
        const c = pre ? `${pre}/${spec}` : spec;
        if (exactSet.has(c)) return [c];
      }
      const base = path.posix.basename(spec);
      const matches = byBasename.get(base);
      return matches && matches.length <= 3 ? [matches[0]] : [];
    }

    // ── Java / Kotlin / C# ──
    if (lang === 'java' || lang === 'kotlin' || lang === 'csharp') {
      const cleanSpec = spec.replace(/\.\*$/u, '');
      const suffixPath = cleanSpec.replace(/\./gu, '/');
      const exts = lang === 'java' ? ['.java'] : lang === 'kotlin' ? ['.kt', '.kts'] : ['.cs'];
      for (const e of exts) {
        const want = `${suffixPath}${e}`;
        for (const candidate of bySuffix) {
          if (candidate === want || candidate.endsWith(`/${want}`)) return [candidate];
        }
      }
      return [];
    }

    return [];
  }

  return { resolveImport };
}
