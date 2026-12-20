import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function slugify(input) {
  return (
    String(input)
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 48) || 'module'
  );
}

function humanizeModuleTitle(key, workspaceMeta) {
  if (key === '(root)' || key === 'root') return '根目录';
  // Check if a monorepo package lives at exact `dir === key`
  const matchedPkg = (workspaceMeta?.packages ?? []).find((p) => p.dir === key);
  if (matchedPkg?.name) {
    // Strip npm scope like `@earendil-works/pi-agent-core` -> `pi-agent-core` (keep readable!)
    const shortPkg = matchedPkg.name.replace(/^@[^/]+\//u, '');
    return shortPkg; // the path is shown under the title; keep the title itself a plain name
  }
  return key;
}

/**
 * Partition repository files into 3..9 cohesive, human-meaningful architectural modules.
 * Scores modules by Top-K Hub Centrality + Cross-Module Fan-In (preventing 200-file leaf folders
 * from drowning out concise 15-file core packages like `packages/agent`!).
 */
export const DEFAULT_MAX_MODULES = 10;

export function partitionIntoModules(index, ranks, maxModules = DEFAULT_MAX_MODULES) {
  const prodFiles = [];
  for (let i = 0; i < index.files.length; i += 1) {
    const rel = index.files[i].relPath;
    if (index.files[i].isTest) continue;
    // Exclude example/demo sandboxes from dominating core module clustering
    if (rel.includes('/examples/') || rel.startsWith('examples/')) continue;
    prodFiles.push(i);
  }
  const activeIndices = prodFiles.length > 0 ? prodFiles : index.files.map((_, i) => i);

  const coarseKey = (relPath) => {
    const parts = relPath.split('/');
    if (['packages', 'apps', 'crates', 'services', 'libs', 'modules', 'plugins'].includes(parts[0])) {
      return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0];
    }
    if (['src', 'lib', 'internal', 'pkg'].includes(parts[0])) {
      return parts.length >= 3 ? `${parts[0]}/${parts[1]}` : parts[0];
    }
    return parts.length >= 2 ? parts[0] : 'root';
  };

  const groups = new Map();
  for (const idx of activeIndices) {
    const k = coarseKey(index.files[idx].relPath);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(idx);
  }

  // Sub-cluster if a single folder holds >72% of all production files
  const largestEntry = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  if (largestEntry && largestEntry[1].length >= Math.max(5, Math.ceil(activeIndices.length * 0.72))) {
    const [dominantKey, domFiles] = largestEntry;
    const subGroups = new Map();
    for (const idx of domFiles) {
      const f = index.files[idx];
      const rel = f.relPath;
      const afterPrefix = dominantKey === 'root' ? rel : rel.slice(dominantKey.length + 1);
      const segs = afterPrefix.split('/');
      const subKey =
        segs.length >= 2
          ? dominantKey === 'root'
            ? segs[0]
            : `${dominantKey}/${segs[0]}`
          : domFiles.length <= 10
            ? rel
            : `${dominantKey} (${f.role})`;
      if (!subGroups.has(subKey)) subGroups.set(subKey, []);
      subGroups.get(subKey).push(idx);
    }
    if (subGroups.size >= 2) {
      groups.delete(dominantKey);
      for (const [sk, sFiles] of subGroups.entries()) groups.set(sk, sFiles);
    }
  }

  // First pass: map file -> initial group to measure cross-group afferent coupling (who is depended on!)
  const groupKeys = [...groups.keys()];
  const fileToRawGroup = new Int32Array(index.files.length).fill(-1);
  groupKeys.forEach((gk, gIdx) => {
    for (const fIdx of groups.get(gk)) fileToRawGroup[fIdx] = gIdx;
  });

  const rawCrossIn = new Int32Array(groupKeys.length);
  const rawDistinctCallers = Array.from({ length: groupKeys.length }, () => new Set());
  for (let u = 0; u < index.files.length; u += 1) {
    const gu = fileToRawGroup[u];
    if (gu === -1) continue;
    for (const v of index.importAdj[u]) {
      const gv = fileToRawGroup[v];
      if (gv !== -1 && gv !== gu) {
        rawCrossIn[gv] += 1;
        rawDistinctCallers[gv].add(gu);
      }
    }
  }

  let rawList = groupKeys.map((key, gIdx) => {
    const fileIdxs = groups.get(key);
    const fileRanks = fileIdxs.map((i) => ranks[i] ?? 0).sort((a, b) => b - a);
    const rankSum = fileRanks.reduce((a, b) => a + b, 0);
    // Max-hub + Top-3 hub score prevents 200-file folders from drowning out a razor-sharp 6-file core package!
    const peakRank = fileRanks[0] ?? 0;
    const top3Rank = fileRanks.slice(0, 3).reduce((a, b) => a + b, 0);
    const callerPkgCount = rawDistinctCallers[gIdx].size;
    const architecturalScore =
      (peakRank * 2.2 + top3Rank) * (1 + 0.55 * callerPkgCount + 0.2 * Math.log1p(rawCrossIn[gIdx])) +
      rankSum * 0.15;

    let lineSum = 0;
    let symSum = 0;
    for (const i of fileIdxs) {
      lineSum += index.parsedFiles[i].lineCount;
      symSum += index.parsedFiles[i].symbols.length;
    }
    return { key, fileIdxs, rankSum, architecturalScore, lineSum, symSum };
  });

  rawList.sort((a, b) => b.architecturalScore - a.architecturalScore || b.lineSum - a.lineSum);

  if (rawList.length > maxModules) {
    // The dependency score favours low-level packages everything imports; big product packages
    // (CLIs, apps) are imported by nothing and would sink. Any package holding >= 10% of the
    // code always gets its own chapter, and the "other" bucket does not use up a module slot.
    const totalLines = rawList.reduce((s, m) => s + m.lineSum, 0) || 1;
    const isBig = (m) => m.lineSum / totalLines >= 0.1;
    const head = rawList.slice(0, maxModules);
    for (const m of rawList.slice(maxModules)) if (isBig(m)) head.push(m);
    const headSet = new Set(head);
    const tail = rawList.filter((m) => !headSet.has(m));
    rawList = [
      ...head,
      {
        key: 'supporting-modules',
        titleOverride: '其他包',
        fileIdxs: tail.flatMap((t) => t.fileIdxs),
        rankSum: tail.reduce((s, t) => s + t.rankSum, 0),
        architecturalScore: 0,
        lineSum: tail.reduce((s, t) => s + t.lineSum, 0),
        symSum: tail.reduce((s, t) => s + t.symSum, 0),
      },
    ];
  }

  const fileToMod = new Int32Array(index.files.length).fill(-1);
  rawList.forEach((m, mIdx) => {
    for (const fIdx of m.fileIdxs) fileToMod[fIdx] = mIdx;
  });

  const modules = rawList.map((m, mIdx) => {
    const padNum = String(mIdx + 1).padStart(2, '0');
    const cleanSlug = slugify(m.key.replace(/^(packages|apps|crates|services|src)\//u, '').replace(/\.[^/.]+$/u, ''));
    const moduleId = `${padNum}-${cleanSlug}`;
    const sortedFiles = [...m.fileIdxs].sort((a, b) => (ranks[b] ?? 0) - (ranks[a] ?? 0));

    const upstreamMods = new Map();
    const downstreamMods = new Map();

    for (const u of m.fileIdxs) {
      for (const v of index.importAdj[u]) {
        const mv = fileToMod[v];
        if (mv !== -1 && mv !== mIdx) downstreamMods.set(mv, (downstreamMods.get(mv) ?? 0) + 1);
      }
      for (const caller of index.reverseImportAdj[u]) {
        const mc = fileToMod[caller];
        if (mc !== -1 && mc !== mIdx) upstreamMods.set(mc, (upstreamMods.get(mc) ?? 0) + 1);
      }
    }

    const fanIn = [...upstreamMods.values()].reduce((a, b) => a + b, 0);
    const fanOut = [...downstreamMods.values()].reduce((a, b) => a + b, 0);
    const instability = fanIn + fanOut === 0 ? 0 : +(fanOut / (fanIn + fanOut)).toFixed(2);

    let layerKind = 'Domain Core';
    if (fanIn === 0 && fanOut > 0) layerKind = 'Entrypoint / Application Layer';
    else if (instability <= 0.3 && fanIn >= 2) layerKind = 'Foundation / Contract Layer';
    else if (fanIn >= 1 && fanOut >= 1) layerKind = 'Orchestration / Runtime Layer';

    return {
      index: mIdx,
      id: moduleId,
      key: m.key,
      title: m.titleOverride || humanizeModuleTitle(m.key, index.workspaceMeta),
      docPath: `02-modules/${moduleId}.md`,
      layerKind,
      fileCount: m.fileIdxs.length,
      lineCount: m.lineSum,
      symbolCount: m.symSum,
      pageRankPct: +(m.rankSum * 100).toFixed(1),
      fanIn,
      fanOut,
      instability,
      topFiles: sortedFiles.slice(0, 12).map((idx) => index.files[idx].relPath),
      allFiles: sortedFiles.map((idx) => index.files[idx].relPath),
      _upstreamMods: upstreamMods,
      _downstreamMods: downstreamMods,
    };
  });

  for (const mod of modules) {
    mod.dependsOnModules = [...mod._downstreamMods.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([idx, count]) => ({ id: modules[idx].id, title: modules[idx].title, edges: count }));
    mod.dependedByModules = [...mod._upstreamMods.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([idx, count]) => ({ id: modules[idx].id, title: modules[idx].title, edges: count }));
    delete mod._upstreamMods;
    delete mod._downstreamMods;
  }

  return modules;
}

export function buildArchitectureMermaid(modules) {
  const lines = ['flowchart TD'];
  const nodeIds = modules.map((_, idx) => `M${idx}`);

  const surface = [];
  const middle = [];
  const foundation = [];

  modules.forEach((m, idx) => {
    const shortTitle = m.title.replace(/\s*\([^)]*\)\s*$/u, '').replace(/"/gu, "'");
    const decl = `${nodeIds[idx]}["${shortTitle}"]`;
    if (m.layerKind.startsWith('Entrypoint')) surface.push(decl);
    else if (m.layerKind.startsWith('Foundation')) foundation.push(decl);
    else middle.push(decl);
  });

  if (surface.length > 0) {
    lines.push('  subgraph Entry["Application & Entry Surfaces"]');
    for (const d of surface) lines.push(`    ${d}`);
    lines.push('  end');
  }
  if (middle.length > 0) {
    lines.push('  subgraph Core["Runtime & Agent Orchestration"]');
    for (const d of middle) lines.push(`    ${d}`);
    lines.push('  end');
  }
  if (foundation.length > 0) {
    lines.push('  subgraph Base["Foundation SDKs & Primitives"]');
    for (const d of foundation) lines.push(`    ${d}`);
    lines.push('  end');
  }

  const idToIdx = new Map(modules.map((m, idx) => [m.id, idx]));
  let edgeCount = 0;
  for (let i = 0; i < modules.length; i += 1) {
    for (const dep of modules[i].dependsOnModules.slice(0, 4)) {
      const j = idToIdx.get(dep.id);
      if (j !== undefined) {
        lines.push(`  ${nodeIds[i]} -->|"${dep.edges} 处引用"| ${nodeIds[j]}`);
        edgeCount += 1;
      }
    }
  }

  if (edgeCount === 0 && modules.length >= 2) {
    for (let i = 0; i + 1 < Math.min(4, modules.length); i += 1) {
      lines.push(`  ${nodeIds[i]} -.-> ${nodeIds[i + 1]}`);
    }
  }

  return lines.join('\n');
}

export function createWikiBlueprint(index, arch, pprResult, options = {}) {
  const maxModules = Math.max(2, Math.min(10, options.maxModules ?? DEFAULT_MAX_MODULES));
  const modules = partitionIntoModules(index, pprResult.ranks, maxModules);
  const archMermaid = buildArchitectureMermaid(modules);

  let rootReadmePreview = '';
  for (const candidate of ['README.zh-CN.md', 'README.md', 'AGENTS.md']) {
    const abs = path.join(index.repoRoot, candidate);
    if (existsSync(abs)) {
      try {
        rootReadmePreview = readFileSync(abs, 'utf8').slice(0, 2400).trim();
        break;
      } catch {
        // Ignore unreadable file
      }
    }
  }

  const pages = [
    {
      level: 1,
      section: 'Overview',
      docPath: 'README.md',
      title: '项目概览',
      purpose:
        'Overview: what the repository is, mental model (layers), module map table linking every module chapter, "where to change what" task table with entry-file citations, glossary of project terms, reading route.',
      sourceFiles: arch.entrypoints.slice(0, 4).map((e) => e.relPath),
    },
    {
      level: 2,
      section: 'Architecture',
      docPath: '01-architecture/01-system-overview.md',
      title: '整体架构',
      purpose:
        'Layers and subsystem boundaries, the main design decisions and why, one flowchart TD of the system; cite the files that define each boundary.',
      sourceFiles: arch.topHubs.slice(0, 6).map((h) => h.relPath),
    },
    {
      level: 2,
      section: 'Architecture',
      docPath: '01-architecture/02-core-workflows.md',
      title: '核心流程',
      purpose:
        'The 2-3 main runtime flows end to end, each as a sequenceDiagram plus a numbered list where every step names and cites the function that runs.',
      sourceFiles: [
        ...arch.entrypoints.slice(0, 3).map((e) => e.relPath),
        ...arch.topHubs.slice(0, 4).map((h) => h.relPath),
      ],
    },
    {
      level: 2,
      section: 'Architecture',
      docPath: '01-architecture/03-dependencies-and-boundaries.md',
      title: '模块依赖',
      purpose:
        'Inter-module coupling metrics (Fan-In, Fan-Out, Instability I), package dependency rules, and circular dependency audit.',
      sourceFiles: arch.cycles.flatMap((c) => c.witnessCycle.slice(0, 3)).slice(0, 6),
    },
    ...modules.map((m) => ({
      level: 3,
      section: 'Core Modules',
      moduleId: m.id,
      docPath: m.docPath,
      title: m.title,
      purpose: `Module chapter for ${m.key} (${m.layerKind}). Six sections: what it does · where it sits · core concepts · one call step by step (cite every step) · how to change it (recipes, invariants, tests) · key files.`,
      sourceFiles: m.topFiles.slice(0, 6),
    })),
    {
      level: 4,
      section: 'Developer Guides',
      docPath: '03-guides/01-getting-started.md',
      title: '快速上手',
      purpose:
        'Getting started: prerequisites, install/build/test/run commands copied from the repo scripts, configuration, where logs and common errors show up.',
      sourceFiles: index.workspaceMeta.packages.slice(0, 4).map((p) => p.manifest),
    },
    {
      level: 4,
      section: 'Developer Guides',
      docPath: '03-guides/02-extension-playbook.md',
      title: '扩展开发',
      purpose:
        'Recipes for the most common changes (which files, in which order, with citations) and the checks/tests to run afterwards.',
      sourceFiles: arch.topHubs.slice(0, 5).map((h) => h.relPath),
    },
  ];

  return {
    repoName: index.repoName,
    repoRoot: index.repoRoot,
    stats: index.stats,
    languageCounts: index.languageCounts,
    workspaceMeta: index.workspaceMeta,
    entrypoints: arch.entrypoints,
    topHubs: arch.topHubs,
    cycles: arch.cycles,
    modules,
    architectureMermaid: archMermaid,
    pages,
    rootReadmePreview,
  };
}

export function extractModuleEvidencePack(index, pprResult, blueprint, targetId, options = {}) {
  const maxExcerptChars = Math.max(3000, Math.min(36000, options.maxExcerptChars ?? 15000));
  const ranks = pprResult.ranks;

  const q = String(targetId).trim().toLowerCase();
  let mod = blueprint.modules.find(
    (m) =>
      m.id.toLowerCase() === q ||
      m.key.toLowerCase() === q ||
      slugify(m.key) === q ||
      m.docPath.toLowerCase() === q ||
      m.id.toLowerCase().includes(q) ||
      m.key.toLowerCase().includes(q) ||
      slugify(m.key).includes(q),
  );

  if (!mod && (q.includes('arch') || q.includes('overview') || q.includes('workflow') || q.includes('guide'))) {
    const keyFiles = [
      ...blueprint.entrypoints.slice(0, 3).map((e) => e.relPath),
      ...blueprint.topHubs.slice(0, 6).map((h) => h.relPath),
    ];
    const uniqueFiles = [...new Set(keyFiles)];
    mod = {
      id: 'architecture-core',
      key: 'architecture-core',
      title: 'System Architecture & Core Lifecycle',
      docPath: '01-architecture/01-system-overview.md',
      layerKind: 'Cross-Cutting System View',
      fileCount: uniqueFiles.length,
      lineCount: 0,
      symbolCount: 0,
      pageRankPct: 100,
      dependsOnModules: [],
      dependedByModules: [],
      topFiles: uniqueFiles,
      allFiles: uniqueFiles,
    };
  }

  if (!mod) {
    throw new Error(
      `Unknown module "${targetId}". Available module IDs: ${blueprint.modules.map((m) => m.id).join(', ')}`,
    );
  }

  const lines = [];
  lines.push(`# Grounded Evidence Pack: ${mod.title} (\`${mod.id}\`)`);
  lines.push(`- **Target Wiki Page**: \`${mod.docPath}\``);
  lines.push(`- **Architectural Layer**: ${mod.layerKind} (PageRank Share: ${mod.pageRankPct}%)`);
  lines.push(`- **Scope**: ${mod.fileCount} files`);

  if (mod.dependedByModules.length > 0) {
    lines.push(
      `- **Upstream Callers (Who depends on this module)**: ${mod.dependedByModules.map((u) => `\`${u.title}\` (${u.edges} imports)`).join(', ')}`,
    );
  }
  if (mod.dependsOnModules.length > 0) {
    lines.push(
      `- **Downstream Dependencies (What this module imports)**: ${mod.dependsOnModules.map((d) => `\`${d.title}\` (${d.edges} imports)`).join(', ')}`,
    );
  }
  lines.push('');

  lines.push('## Verified Module Relationship Diagram (Mermaid)');
  lines.push('```mermaid');
  lines.push('flowchart LR');
  const topFileSet = new Set(mod.topFiles.slice(0, 7));
  const fIdMap = new Map();
  mod.topFiles.slice(0, 7).forEach((fp, idx) => {
    fIdMap.set(fp, `F${idx}`);
    lines.push(`  F${idx}["${path.posix.basename(fp)}"]`);
  });
  let intraEdges = 0;
  for (const fp of mod.topFiles.slice(0, 7)) {
    const u = index.pathToIdx.get(fp);
    if (u === undefined) continue;
    for (const v of index.importAdj[u]) {
      const targetFp = index.files[v].relPath;
      if (topFileSet.has(targetFp)) {
        lines.push(`  ${fIdMap.get(fp)} --> ${fIdMap.get(targetFp)}`);
        intraEdges += 1;
      }
    }
  }
  if (intraEdges === 0 && mod.dependsOnModules.length > 0) {
    mod.dependsOnModules.slice(0, 3).forEach((d, idx) => {
      const shortDep = d.title.replace(/\s*\([^)]*\)\s*$/u, '').replace(/"/gu, "'");
      lines.push(`  F0 --> EXT${idx}["${shortDep}"]`);
    });
  }
  lines.push('```');
  lines.push('');

  lines.push('## Complete AST Symbol Inventory (Use These Exact `[path:Lstart-Lend]` Citations!)');
  for (const fp of mod.topFiles.slice(0, 10)) {
    const fIdx = index.pathToIdx.get(fp);
    if (fIdx === undefined) continue;
    const pf = index.parsedFiles[fIdx];
    const rPct = ((ranks[fIdx] ?? 0) * 100).toFixed(2);
    lines.push(`### \`${fp}\` (${pf.lineCount} lines, PageRank ${rPct}%)`);
    if (pf.symbols.length === 0) {
      lines.push('- _(Module without top-level class/function declarations)_');
    } else {
      for (const s of pf.symbols.slice(0, 26)) {
        const span = `L${s.lineStart}-L${s.lineEnd}`;
        const prefix = s.parent ? '  - ' : '- ';
        const callHint = s.calls?.length > 0 ? ` → calls: \`${s.calls.slice(0, 5).join('`, `')}\`` : '';
        lines.push(`${prefix}\`${s.signature}\` — cite as \`[${path.posix.basename(fp)}:${span}](${fp}#${span})\`${callHint}`);
      }
    }
    lines.push('');
  }

  lines.push('## Grounded Source Code Excerpts (Line-Numbered)');
  let remainingChars = maxExcerptChars;
  for (const fp of mod.topFiles.slice(0, 6)) {
    if (remainingChars < 600) break;
    const fIdx = index.pathToIdx.get(fp);
    if (fIdx === undefined) continue;
    const fMeta = index.files[fIdx];
    const pf = index.parsedFiles[fIdx];
    let raw;
    try {
      raw = readFileSync(fMeta.absPath, 'utf8').replace(/\r\n/gu, '\n');
    } catch {
      continue;
    }
    const rawLines = raw.split('\n');
    const perFileCap = Math.min(
      remainingChars,
      Math.max(1800, Math.floor(maxExcerptChars / Math.min(4, mod.topFiles.length || 1))),
    );

    const selectedWindows = [[1, Math.min(rawLines.length, 40)]];
    for (const sym of pf.symbols.slice(0, 5)) {
      selectedWindows.push([sym.lineStart, Math.min(sym.lineEnd, sym.lineStart + 45)]);
    }
    const mergedWindows = mergeLineWindows(selectedWindows);

    let snippet = `### Excerpt: \`${fp}\`\n\`\`\`${fMeta.lang}\n`;
    for (const [wStart, wEnd] of mergedWindows) {
      for (let ln = wStart; ln <= wEnd; ln += 1) {
        const lineStr = `${String(ln).padStart(4, ' ')} | ${rawLines[ln - 1] ?? ''}\n`;
        if (snippet.length + lineStr.length > perFileCap) break;
        snippet += lineStr;
      }
      if (snippet.length >= perFileCap) break;
      if (wEnd < rawLines.length) snippet += '   ... |\n';
    }
    snippet += '```\n\n';
    lines.push(snippet);
    remainingChars -= snippet.length;
  }

  // Said here as well as in the blueprint: agents often ask for an evidence pack directly.
  lines.push('## How to save this chapter');
  lines.push(
    `Save \`${mod.docPath}\` with \`wiki_write_page\`, not a plain file write: it checks every citation against the code, records the anchors that keep line numbers and freshness checks working after the code changes, and returns writing checks to fix. Use the chapter structure from the \`mcode-repowiki\` skill.`,
  );
  return lines.join('\n');
}

function mergeLineWindows(windows) {
  if (windows.length === 0) return [];
  const sorted = [...windows].sort((a, b) => a[0] - b[0]);
  const out = [sorted[0].slice()];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = out[out.length - 1];
    const cur = sorted[i];
    if (cur[0] <= prev[1] + 5) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      out.push(cur.slice());
    }
  }
  return out;
}
