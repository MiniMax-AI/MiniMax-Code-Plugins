import { readFileSync } from 'node:fs';
import path from 'node:path';

import { discoverWorkspace, normalizeRelPath } from './scanner.mjs';
import { isNoisySymbolName, parseSourceFile } from './parser.mjs';
import { createImportResolver } from './resolver.mjs';

function splitIdentifierTokens(text) {
  if (!text) return [];
  return text
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .split(/[^A-Za-z0-9_]+/u)
    .flatMap((part) => [part.toLowerCase(), ...part.split('_').map((p) => p.toLowerCase())])
    .filter((t) => t.length >= 2);
}

/**
 * Build full AST symbol index + weighted cross-file dependency graph for a repository.
 */
export async function buildRepositoryIndex(repoRoot, options = {}, cache = null) {
  const t0 = performance.now();
  if (cache) await cache.init();

  const workspace = discoverWorkspace(repoRoot, options);
  const files = workspace.codeFiles;
  const N = files.length;

  const pathToIdx = new Map();
  for (let i = 0; i < N; i += 1) {
    pathToIdx.set(files[i].relPath, i);
  }

  // 1. Parse all files (hitting SQLite / memory cache for unchanged files)
  let cacheHits = 0;
  let totalLines = 0;
  let totalSymbols = 0;
  const parsedFiles = new Array(N);

  for (let i = 0; i < N; i += 1) {
    const f = files[i];
    let parsed = cache ? cache.get(workspace.repoRoot, f) : null;
    if (parsed) {
      cacheHits += 1;
    } else {
      let raw = '';
      try {
        raw = readFileSync(f.absPath, 'utf8');
      } catch {
        raw = '';
      }
      parsed = parseSourceFile(raw, f.lang, f.relPath);
      if (cache) cache.set(workspace.repoRoot, f, parsed);
    }
    parsedFiles[i] = parsed;
    totalLines += parsed.lineCount ?? 0;
    totalSymbols += parsed.symbols?.length ?? 0;
  }

  // 2. Build global symbol definition table & document frequencies
  const symbolDefs = new Map(); // symbolName -> [{ fileIdx, symIdx, symbol }]
  const docFreq = new Map(); // ident -> number of files referencing ident

  for (let i = 0; i < N; i += 1) {
    const pf = parsedFiles[i];
    for (let sIdx = 0; sIdx < pf.symbols.length; sIdx += 1) {
      const sym = pf.symbols[sIdx];
      let arr = symbolDefs.get(sym.name);
      if (!arr) {
        arr = [];
        symbolDefs.set(sym.name, arr);
      }
      arr.push({ fileIdx: i, symIdx: sIdx, symbol: sym });
    }
    for (const ident of Object.keys(pf.refs)) {
      docFreq.set(ident, (docFreq.get(ident) ?? 0) + 1);
    }
  }

  // 3. Resolve explicit imports & build weighted directed graph
  const resolver = createImportResolver(files, workspace.workspaceMeta);
  const importAdj = Array.from({ length: N }, () => new Set());
  const reverseImportAdj = Array.from({ length: N }, () => new Set());
  const weightedOut = Array.from({ length: N }, () => new Map()); // u -> Map<v, { weight, direct, symbols: Set }>

  const addEdgeWeight = (u, v, delta, isDirect = false, symName = null) => {
    if (u === v || delta <= 0) return;
    const row = weightedOut[u];
    let cell = row.get(v);
    if (!cell) {
      cell = { weight: 0, direct: false, symbols: new Set() };
      row.set(v, cell);
    }
    cell.weight += delta;
    if (isDirect) cell.direct = true;
    if (symName && cell.symbols.size < 8) cell.symbols.add(symName);
  };

  for (let u = 0; u < N; u += 1) {
    const f = files[u];
    const pf = parsedFiles[u];
    const explicitTargets = new Set();

    // 3a. Explicit import / include / use edges
    for (const imp of pf.imports) {
      const resolvedPaths = resolver.resolveImport(f, imp);
      for (const targetPath of resolvedPaths) {
        const v = pathToIdx.get(targetPath);
        if (v === undefined || v === u) continue;
        importAdj[u].add(v);
        reverseImportAdj[v].add(u);
        explicitTargets.add(v);

        let usedImportedSyms = 0;
        for (const symName of imp.symbols ?? []) {
          if (pf.refs[symName]) {
            usedImportedSyms += 1;
            addEdgeWeight(u, v, 1.8, true, symName);
          }
        }
        addEdgeWeight(u, v, 3.0 + Math.min(4.5, usedImportedSyms * 0.8), true);
      }
    }

    // 3b. Aider-style IDF-weighted cross-file symbol reference edges
    for (const [ident, count] of Object.entries(pf.refs)) {
      if (isNoisySymbolName(ident)) continue;
      const defs = symbolDefs.get(ident);
      if (!defs || defs.length === 0) continue;

      // Avoid quadratic blowup on ultra-common method names unless explicitly imported
      const nonTestDefs = defs.filter((d) => !files[d.fileIdx].isTest);
      const activeDefs = nonTestDefs.length > 0 ? nonTestDefs : defs;
      if (activeDefs.length > 10) {
        // Keep only explicitly imported targets for ambiguous names
        for (const d of activeDefs) {
          if (explicitTargets.has(d.fileIdx)) {
            addEdgeWeight(u, d.fileIdx, 1.5 * Math.sqrt(count), true, ident);
          }
        }
        continue;
      }

      const df = docFreq.get(ident) ?? 1;
      const idf = Math.log((N + 1) / (df + 1)) + 0.5;
      const isSpecific =
        ident.length >= 6 &&
        (/[A-Z]/u.test(ident) || ident.includes('_'));
      const specificity = isSpecific ? 1.6 : 0.85;
      const baseWeight = (specificity * Math.sqrt(count) * idf) / activeDefs.length;

      for (const d of activeDefs) {
        const v = d.fileIdx;
        if (v === u) continue;
        const targetDiscount = files[v].isTest ? 0.2 : 1.0;
        const importBoost = explicitTargets.has(v) ? 2.2 : 1.0;
        const exportedBoost = d.symbol.exported ? 1.25 : 0.65;
        addEdgeWeight(u, v, baseWeight * targetDiscount * importBoost * exportedBoost, false, ident);
      }
    }
  }

  const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;

  return {
    repoRoot: workspace.repoRoot,
    repoName: workspace.repoName,
    workspaceMeta: workspace.workspaceMeta,
    languageCounts: workspace.languageCounts,
    files,
    parsedFiles,
    pathToIdx,
    symbolDefs,
    docFreq,
    importAdj,
    reverseImportAdj,
    weightedOut,
    stats: {
      fileCount: N,
      totalLines,
      totalSymbols,
      cacheHits,
      elapsedMs,
    },
  };
}

// ─── Personalized PageRank (Power Iteration + Dangling Redistribution) ──────

export function computePersonalizedPageRank(index, options = {}) {
  const N = index.files.length;
  if (N === 0) return { ranks: new Float64Array(0), seedScores: new Float64Array(0), isFocused: false };

  const alpha = options.alpha ?? 0.85;
  const query = (options.query ?? '').trim();
  const focusFiles = (options.focusFiles ?? []).map(normalizeRelPath).filter(Boolean);
  const queryLower = query.toLowerCase();
  const queryTokens = splitIdentifierTokens(query);

  const personalization = new Float64Array(N);
  const seedScores = new Float64Array(N);
  const focusIdxSet = new Set();

  for (const fp of focusFiles) {
    const exact = index.pathToIdx.get(fp);
    if (exact !== undefined) {
      focusIdxSet.add(exact);
    } else {
      // Suffix or partial path match
      for (let i = 0; i < N; i += 1) {
        if (index.files[i].relPath.endsWith(fp) || index.files[i].relPath.includes(fp)) {
          focusIdxSet.add(i);
        }
      }
    }
  }

  const hasFocus = focusIdxSet.size > 0 || queryTokens.length > 0;
  const manifestEntries = new Set(index.workspaceMeta?.entrypoints ?? []);

  // Precompute SCC membership on direct imports to prevent Spider-Trap rank hoarding in isolated cycles
  const sccOfNode = new Int32Array(N).fill(-1);
  const cycles = detectCircularDependencies(index);
  cycles.forEach((cyc, sccIdx) => {
    for (const rel of cyc.members) {
      const idx = index.pathToIdx.get(rel);
      if (idx !== undefined) sccOfNode[idx] = sccIdx;
    }
  });

  for (let i = 0; i < N; i += 1) {
    const f = index.files[i];
    const pf = index.parsedFiles[i];

    if (!hasFocus) {
      // Cold-start global architecture prior (dampening unreferenced isolated islands)
      const sccId = sccOfNode[i];
      let extFanIn = 0;
      for (const caller of index.reverseImportAdj[i]) {
        if (sccId === -1 || sccOfNode[caller] !== sccId) extFanIn += 1;
      }
      let prior = f.isTest ? 0.12 : 1.0 + Math.log1p(extFanIn) * 0.65;
      if (f.role === 'entrypoint' || manifestEntries.has(f.relPath)) prior = Math.max(prior, 2.4);
      else if (f.role === 'core' || f.role === 'api') prior *= 1.15;
      if (sccId !== -1 && extFanIn === 0) prior *= 0.35; // Isolated cycle island penalty
      personalization[i] = prior;
    } else {
      let score = f.isTest ? 0.02 : 0.08; // tiny background floor
      if (focusIdxSet.has(i)) {
        score += 60.0;
        seedScores[i] += 60.0;
      }
      if (queryLower) {
        const pathLower = f.relPath.toLowerCase();
        if (pathLower.includes(queryLower)) {
          score += 22.0;
          seedScores[i] += 22.0;
        }
        for (const qt of queryTokens) {
          if (qt.length >= 3 && pathLower.includes(qt)) {
            score += 5.5;
            seedScores[i] += 5.5;
          }
        }
        for (const sym of pf.symbols) {
          const symLower = sym.name.toLowerCase();
          if (symLower === queryLower) {
            score += 32.0;
            seedScores[i] += 32.0;
          } else if (queryLower.length >= 3 && symLower.includes(queryLower)) {
            score += 12.0;
            seedScores[i] += 12.0;
          } else {
            for (const qt of queryTokens) {
              if (qt.length >= 3 && symLower.includes(qt)) {
                score += 4.0;
                seedScores[i] += 4.0;
              }
            }
          }
        }
      }
      personalization[i] = score;
    }
  }

  // Normalize personalization vector p to sum to 1
  let pSum = 0;
  for (let i = 0; i < N; i += 1) pSum += personalization[i];
  if (pSum <= 0) {
    for (let i = 0; i < N; i += 1) personalization[i] = 1 / N;
  } else {
    for (let i = 0; i < N; i += 1) personalization[i] /= pSum;
  }

  // Build transition edges:
  // In Global Mode: `u imports/calls v` means `u` votes for `v`'s architectural importance (`u -> v`!).
  // Intra-SCC cycle edges are dampened (0.25x) + leaked to teleportation to eliminate Spider-Trap rank sinks!
  // In Focused Mode: we want BOTH dependencies (`u -> v`) AND callers (`v -> u`, at 0.5x) around seeds!
  const adj = Array.from({ length: N }, () => new Map());
  const rawOutTotals = new Float64Array(N);
  for (let u = 0; u < N; u += 1) {
    for (const [v, cell] of index.weightedOut[u].entries()) {
      const sameCycle = sccOfNode[u] !== -1 && sccOfNode[u] === sccOfNode[v];
      const effectiveWeight = !hasFocus && sameCycle ? cell.weight * 0.25 : cell.weight;
      rawOutTotals[u] += cell.weight;
      adj[u].set(v, (adj[u].get(v) ?? 0) + effectiveWeight);
      if (hasFocus) {
        rawOutTotals[v] += cell.weight * 0.5;
        adj[v].set(u, (adj[v].get(u) ?? 0) + cell.weight * 0.5);
      }
    }
  }

  const outTotals = new Float64Array(N);
  for (let u = 0; u < N; u += 1) {
    let s = 0;
    for (const w of adj[u].values()) s += w;
    // Using max(s, rawOutTotals[u]) leaks dampened cycle energy cleanly back to personalization!
    outTotals[u] = Math.max(s, rawOutTotals[u]);
  }

  let ranks = new Float64Array(personalization);
  let next = new Float64Array(N);

  for (let iter = 0; iter < 65; iter += 1) {
    next.fill(0);
    let leakedMass = 0;
    for (let u = 0; u < N; u += 1) {
      if (outTotals[u] === 0) {
        leakedMass += ranks[u];
      } else {
        let actualSum = 0;
        for (const w of adj[u].values()) actualSum += w;
        if (actualSum < outTotals[u]) {
          leakedMass += ranks[u] * ((outTotals[u] - actualSum) / outTotals[u]);
        }
      }
    }

    const baseFactor = 1 - alpha;
    for (let i = 0; i < N; i += 1) {
      next[i] = (baseFactor + alpha * leakedMass) * personalization[i];
    }

    for (let u = 0; u < N; u += 1) {
      const total = outTotals[u];
      if (total === 0) continue;
      const share = (alpha * ranks[u]) / total;
      for (const [v, w] of adj[u].entries()) {
        next[v] += share * w;
      }
    }

    let diff = 0;
    for (let i = 0; i < N; i += 1) {
      diff += Math.abs(next[i] - ranks[i]);
    }
    const tmp = ranks;
    ranks = next;
    next = tmp;
    if (diff < 1e-7) break;
  }

  return { ranks, seedScores, isFocused: hasFocus };
}

// ─── Tarjan's Strongly Connected Components (Circular Dependency Detection) ─

export function detectCircularDependencies(index) {
  const N = index.files.length;
  const disc = new Int32Array(N).fill(-1);
  const low = new Int32Array(N).fill(-1);
  const onStack = new Uint8Array(N);
  const tarjanStack = [];
  let timer = 0;
  const sccs = [];

  // Iterative Tarjan DFS to guarantee zero call-stack overflow on deep repos
  const callStack = [];
  for (let start = 0; start < N; start += 1) {
    if (disc[start] !== -1) continue;
    disc[start] = low[start] = timer++;
    onStack[start] = 1;
    tarjanStack.push(start);
    callStack.push({ u: start, neighbors: [...index.importAdj[start]], idx: 0 });

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1];
      const { u, neighbors } = frame;
      if (frame.idx < neighbors.length) {
        const v = neighbors[frame.idx++];
        if (disc[v] === -1) {
          disc[v] = low[v] = timer++;
          onStack[v] = 1;
          tarjanStack.push(v);
          callStack.push({ u: v, neighbors: [...index.importAdj[v]], idx: 0 });
        } else if (onStack[v]) {
          low[u] = Math.min(low[u], disc[v]);
        }
      } else {
        callStack.pop();
        if (callStack.length > 0) {
          const parent = callStack[callStack.length - 1].u;
          low[parent] = Math.min(low[parent], low[u]);
        }
        if (low[u] === disc[u]) {
          const component = [];
          while (true) {
            const w = tarjanStack.pop();
            onStack[w] = 0;
            component.push(w);
            if (w === u) break;
          }
          if (component.length >= 2) {
            sccs.push(component);
          }
        }
      }
    }
  }

  // Extract a concrete shortest cycle witness path inside each SCC
  const cycles = sccs.map((comp) => {
    const memberSet = new Set(comp);
    comp.sort((a, b) => index.files[a].relPath.localeCompare(index.files[b].relPath));
    const root = comp[0];
    const parent = new Map();
    const queue = [root];
    let backSource = -1;

    outer: while (queue.length > 0) {
      const curr = queue.shift();
      for (const nxt of index.importAdj[curr]) {
        if (!memberSet.has(nxt)) continue;
        if (nxt === root) {
          backSource = curr;
          break outer;
        }
        if (!parent.has(nxt)) {
          parent.set(nxt, curr);
          queue.push(nxt);
        }
      }
    }

    const cycleNodes = [];
    if (backSource !== -1) {
      let cur = backSource;
      while (cur !== undefined && cur !== root) {
        cycleNodes.push(cur);
        cur = parent.get(cur);
      }
      cycleNodes.push(root);
      cycleNodes.reverse();
      cycleNodes.push(root);
    }

    return {
      size: comp.length,
      members: comp.map((idx) => index.files[idx].relPath),
      witnessCycle: cycleNodes.map((idx) => index.files[idx].relPath),
    };
  });

  cycles.sort((a, b) => b.size - a.size);
  return cycles;
}

// ─── Coupling & Module Architecture Summary ─────────────────────────────────

export function analyzeArchitectureMetrics(index, ranks) {
  const N = index.files.length;
  const cycles = detectCircularDependencies(index);

  // Directory / Package module clustering
  const modules = new Map();
  for (let i = 0; i < N; i += 1) {
    const f = index.files[i];
    const parts = f.relPath.split('/');
    let modKey;
    if (parts[0] === 'packages' || parts[0] === 'apps' || parts[0] === 'crates' || parts[0] === 'services') {
      modKey = parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0];
    } else if (parts[0] === 'src' && parts.length >= 3) {
      modKey = `src/${parts[1]}`;
    } else {
      modKey = parts.length >= 2 ? parts[0] : '(root)';
    }

    let m = modules.get(modKey);
    if (!m) {
      m = {
        name: modKey,
        fileCount: 0,
        testCount: 0,
        lineCount: 0,
        symbolCount: 0,
        pageRankSum: 0,
        externalIn: 0,
        externalOut: 0,
        topFile: null,
        topFileRank: -1,
      };
      modules.set(modKey, m);
    }
    m.fileCount += 1;
    if (f.isTest) m.testCount += 1;
    m.lineCount += index.parsedFiles[i].lineCount;
    m.symbolCount += index.parsedFiles[i].symbols.length;
    m.pageRankSum += ranks[i] ?? 0;
    if ((ranks[i] ?? 0) > m.topFileRank && !f.isTest) {
      m.topFileRank = ranks[i] ?? 0;
      m.topFile = f.relPath;
    }
  }

  const getModKey = (relPath) => {
    const parts = relPath.split('/');
    if (parts[0] === 'packages' || parts[0] === 'apps' || parts[0] === 'crates' || parts[0] === 'services') {
      return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0];
    }
    if (parts[0] === 'src' && parts.length >= 3) return `src/${parts[1]}`;
    return parts.length >= 2 ? parts[0] : '(root)';
  };

  const crossModuleEdges = new Map();
  for (let u = 0; u < N; u += 1) {
    const mu = getModKey(index.files[u].relPath);
    for (const v of index.importAdj[u]) {
      const mv = getModKey(index.files[v].relPath);
      if (mu !== mv) {
        modules.get(mu).externalOut += 1;
        modules.get(mv).externalIn += 1;
        const ek = `${mu} -> ${mv}`;
        crossModuleEdges.set(ek, (crossModuleEdges.get(ek) ?? 0) + 1);
      }
    }
  }

  const moduleList = [...modules.values()]
    .map((m) => {
      const totalCoupling = m.externalIn + m.externalOut;
      const instability = totalCoupling === 0 ? 0 : +(m.externalOut / totalCoupling).toFixed(2);
      return { ...m, instability };
    })
    .sort((a, b) => b.pageRankSum - a.pageRankSum);

  // Classify hub files, entrypoints, and foundation modules
  const fileMetrics = [];
  const declaredEntries = new Set(index.workspaceMeta?.entrypoints ?? []);
  for (let i = 0; i < N; i += 1) {
    const f = index.files[i];
    if (f.isTest) continue;
    const fanIn = index.reverseImportAdj[i].size;
    const fanOut = index.importAdj[i].size;
    const instability = fanIn + fanOut === 0 ? 0 : +(fanOut / (fanIn + fanOut)).toFixed(2);
    fileMetrics.push({
      fileIdx: i,
      relPath: f.relPath,
      role: f.role,
      lang: f.lang,
      lines: index.parsedFiles[i].lineCount,
      symbolCount: index.parsedFiles[i].symbols.length,
      fanIn,
      fanOut,
      instability,
      rank: ranks[i] ?? 0,
      isEntrypoint: f.role === 'entrypoint' || declaredEntries.has(f.relPath) || (fanIn === 0 && fanOut >= 2 && f.role === 'cli'),
    });
  }

  const sortedMetrics = [...fileMetrics].sort((a, b) => b.rank - a.rank);
  const seenCloneSig = new Set();
  const topHubs = [];
  for (const m of sortedMetrics) {
    const cloneSig = `${path.posix.basename(m.relPath)}:${m.lines}:${m.symbolCount}`;
    if (seenCloneSig.has(cloneSig) && m.lines > 30) continue;
    seenCloneSig.add(cloneSig);
    topHubs.push(m);
    if (topHubs.length >= 12) break;
  }
  const entrypoints = fileMetrics
    .filter((m) => m.isEntrypoint)
    .sort((a, b) => b.fanOut - a.fanOut || b.rank - a.rank)
    .slice(0, 10);

  const topCrossModuleFlows = [...crossModuleEdges.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([flow, count]) => ({ flow, count }));

  return {
    modules: moduleList,
    topHubs,
    entrypoints,
    cycles,
    topCrossModuleFlows,
  };
}

// ─── Symbol Lookup & Call-Site Resolution ───────────────────────────────────

export function lookupSymbols(index, ranks, query, limit = 15) {
  const q = query.trim();
  const qLower = q.toLowerCase();
  const [ownerFilter, memberFilter] = qLower.includes('.')
    ? qLower.split('.', 2)
    : qLower.includes('::')
      ? qLower.split('::', 2)
      : [null, qLower];

  const candidates = [];
  for (let i = 0; i < index.files.length; i += 1) {
    const f = index.files[i];
    const pf = index.parsedFiles[i];
    for (const sym of pf.symbols) {
      const nameLower = sym.name.toLowerCase();
      const parentLower = (sym.parent ?? '').toLowerCase();

      let matchScore = 0;
      if (ownerFilter) {
        if (parentLower.includes(ownerFilter) && nameLower === memberFilter) matchScore = 100;
        else if (parentLower.includes(ownerFilter) && nameLower.includes(memberFilter)) matchScore = 70;
      } else {
        if (nameLower === qLower) matchScore = 100;
        else if (nameLower.startsWith(qLower)) matchScore = 75;
        else if (nameLower.includes(qLower)) matchScore = 50;
      }
      if (matchScore === 0) continue;
      if (!f.isTest) matchScore += 15;
      if (sym.exported) matchScore += 8;

      candidates.push({
        relPath: f.relPath,
        fileIdx: i,
        symbol: sym,
        rank: ranks[i] ?? 0,
        score: matchScore + (ranks[i] ?? 0) * 100,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.slice(0, limit);

  // Enrich each matched symbol with concrete callers & callees
  return top.map((item) => {
    const symName = item.symbol.name;
    const callers = [];

    for (let u = 0; u < index.files.length; u += 1) {
      const pf = index.parsedFiles[u];
      if (!pf.refs[symName]) continue;
      // Check symbol-level callers inside file u
      let matchedCallerFn = false;
      for (const callerSym of pf.symbols) {
        if (u === item.fileIdx && callerSym.name === symName && callerSym.lineStart === item.symbol.lineStart) {
          continue;
        }
        if (callerSym.calls?.includes(symName)) {
          matchedCallerFn = true;
          callers.push({
            relPath: index.files[u].relPath,
            callerSymbol: callerSym.parent ? `${callerSym.parent}.${callerSym.name}` : callerSym.name,
            lineStart: callerSym.lineStart,
            isDirectImport: index.importAdj[u].has(item.fileIdx),
            isTest: index.files[u].isTest,
          });
        }
      }
      if (!matchedCallerFn && u !== item.fileIdx && index.importAdj[u].has(item.fileIdx)) {
        callers.push({
          relPath: index.files[u].relPath,
          callerSymbol: '(module scope)',
          lineStart: 1,
          isDirectImport: true,
          isTest: index.files[u].isTest,
        });
      }
    }

    callers.sort((a, b) => Number(b.isDirectImport) - Number(a.isDirectImport) || Number(a.isTest) - Number(b.isTest));

    const callees = [];
    for (const calleeIdent of item.symbol.calls ?? []) {
      const defs = index.symbolDefs.get(calleeIdent);
      if (!defs) continue;
      const bestDef =
        defs.find((d) => index.importAdj[item.fileIdx].has(d.fileIdx)) ??
        defs.find((d) => d.fileIdx === item.fileIdx) ??
        defs.find((d) => !index.files[d.fileIdx].isTest) ??
        defs[0];
      if (bestDef) {
        callees.push({
          symbol: bestDef.symbol.parent ? `${bestDef.symbol.parent}.${bestDef.symbol.name}` : bestDef.symbol.name,
          kind: bestDef.symbol.kind,
          relPath: index.files[bestDef.fileIdx].relPath,
          lineStart: bestDef.symbol.lineStart,
        });
      }
      if (callees.length >= 12) break;
    }

    return {
      ...item,
      callers: callers.slice(0, 15),
      totalCallerCount: callers.length,
      callees,
    };
  });
}

// ─── Blast Radius / Change Impact Analysis ──────────────────────────────────

export function computeImpactRadius(index, ranks, rawTargets, maxDepth = 3) {
  const seedFileIdxs = new Set();
  const matchedSymbols = [];

  for (const raw of rawTargets) {
    const cleaned = normalizeRelPath(raw.trim());
    if (!cleaned) continue;

    // 1. Try exact or suffix file match
    const exactIdx = index.pathToIdx.get(cleaned);
    if (exactIdx !== undefined) {
      seedFileIdxs.add(exactIdx);
      continue;
    }
    let foundPath = false;
    for (let i = 0; i < index.files.length; i += 1) {
      if (index.files[i].relPath.endsWith(`/${cleaned}`) || index.files[i].relPath === cleaned) {
        seedFileIdxs.add(i);
        foundPath = true;
      }
    }
    if (foundPath) continue;

    // 2. Otherwise resolve as symbol name
    const defs = index.symbolDefs.get(cleaned) ?? [];
    if (defs.length > 0) {
      for (const d of defs) {
        if (!index.files[d.fileIdx].isTest || defs.length === 1) {
          seedFileIdxs.add(d.fileIdx);
          matchedSymbols.push({
            name: d.symbol.name,
            relPath: index.files[d.fileIdx].relPath,
            lineStart: d.symbol.lineStart,
          });
        }
      }
    } else {
      // Partial path or symbol fallback
      const lower = cleaned.toLowerCase();
      for (let i = 0; i < index.files.length; i += 1) {
        if (index.files[i].relPath.toLowerCase().includes(lower)) {
          seedFileIdxs.add(i);
        }
      }
    }
  }

  // Reverse BFS over BOTH explicit import graph AND high-confidence symbol reference edges
  const reverseAll = Array.from({ length: index.files.length }, () => new Set());
  for (let u = 0; u < index.files.length; u += 1) {
    for (const v of index.importAdj[u]) reverseAll[v].add(u);
    for (const [v, cell] of index.weightedOut[u].entries()) {
      if (cell.weight >= 2.2) reverseAll[v].add(u);
    }
  }

  const depthMap = new Map(); // fileIdx -> hop distance (1..maxDepth)
  const viaMap = new Map(); // fileIdx -> upstream step
  const queue = [];

  for (const seed of seedFileIdxs) {
    depthMap.set(seed, 0);
    queue.push(seed);
  }

  while (queue.length > 0) {
    const curr = queue.shift();
    const d = depthMap.get(curr);
    if (d >= maxDepth) continue;
    for (const dependent of reverseAll[curr]) {
      if (!depthMap.has(dependent)) {
        depthMap.set(dependent, d + 1);
        viaMap.set(dependent, index.files[curr].relPath);
        queue.push(dependent);
      }
    }
  }

  const directDependents = [];
  const transitiveDependents = [];
  const affectedTests = new Set();

  for (const [idx, hop] of depthMap.entries()) {
    if (hop === 0) continue;
    const f = index.files[idx];
    if (f.isTest) {
      affectedTests.add(f.relPath);
      continue;
    }
    const entry = {
      relPath: f.relPath,
      hop,
      via: viaMap.get(idx),
      rank: ranks[idx] ?? 0,
    };
    if (hop === 1) directDependents.push(entry);
    else transitiveDependents.push(entry);
  }

  // Heuristic test-file discovery by stem matching (e.g. `parser.mjs` -> `test/parser.test.mjs`)
  const seedStems = [...seedFileIdxs].map((idx) =>
    path.posix.basename(index.files[idx].relPath).replace(/\.[^.]+$/u, '').toLowerCase(),
  );
  for (const f of index.files) {
    if (!f.isTest) continue;
    const baseLower = path.posix.basename(f.relPath).toLowerCase();
    if (seedStems.some((stem) => stem.length >= 3 && baseLower.includes(stem))) {
      affectedTests.add(f.relPath);
    }
  }

  // Direct downstream dependencies of target files
  const downstreamDeps = new Set();
  for (const seed of seedFileIdxs) {
    for (const depIdx of index.importAdj[seed]) {
      if (!seedFileIdxs.has(depIdx)) {
        downstreamDeps.add(index.files[depIdx].relPath);
      }
    }
  }

  directDependents.sort((a, b) => b.rank - a.rank);
  transitiveDependents.sort((a, b) => a.hop - b.hop || b.rank - a.rank);

  const totalProdAffected = directDependents.length + transitiveDependents.length;
  let riskLevel = 'LOW';
  if (totalProdAffected >= 20 || directDependents.length >= 10) riskLevel = 'CRITICAL';
  else if (totalProdAffected >= 8 || directDependents.length >= 4) riskLevel = 'HIGH';
  else if (totalProdAffected >= 2) riskLevel = 'MEDIUM';

  return {
    seeds: [...seedFileIdxs].map((idx) => index.files[idx].relPath),
    matchedSymbols,
    riskLevel,
    directDependents,
    transitiveDependents,
    downstreamDeps: [...downstreamDeps].slice(0, 20),
    affectedTests: [...affectedTests].sort(),
  };
}
