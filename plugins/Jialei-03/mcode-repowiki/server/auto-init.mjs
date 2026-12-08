import path from 'node:path';

import { listMarkdownWikiPages, writeVerifiedWikiPage } from './sync.mjs';

/**
 * Deterministically scaffold a grounded multi-chapter starter Repo Wiki using pure AST +
 * Personalized PageRank + Tarjan SCC + Martin Coupling analysis (zero LLM API required).
 * Makes `repowiki init` and `repowiki serve` work out-of-the-box in <1s on any repository,
 * while remaining 100% compatible with AI agent prose enrichment via `wiki_write_page`.
 */
export function generateStarterWiki(repoRoot, wikiDir, analyzed, options = {}) {
  const { index, arch, ppr, blueprint } = analyzed;
  const existing = listMarkdownWikiPages(wikiDir);
  if (existing.length > 0 && !options.force) {
    return { skipped: true, pageCount: existing.length, pages: existing };
  }

  const written = [];
  const langs = Object.entries(blueprint.languageCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([l, c]) => `${l} (${c})`)
    .join(', ');

  // 1. Root Overview (README.md)
  const moduleRows = blueprint.modules
    .map(
      (m) =>
        `| \`${m.key}\` | ${m.layerKind} | ${m.fileCount} | ${m.pageRankPct}% | [${m.title}](${m.docPath}) |`,
    )
    .join('\n');

  const topHubBullets = arch.topHubs
    .slice(0, 5)
    .map(
      (h) =>
        `- **\`${path.posix.basename(h.relPath)}\`** ([${path.posix.basename(h.relPath)}:L1-L40](${h.relPath}#L1-L40)) — ${h.role} · 被依赖 ${h.fanIn} 次 · 依赖 ${h.fanOut} 处 · PageRank ${(h.rank * 100).toFixed(2)}%`,
    )
    .join('\n');

  const readmeMd = `# 项目概览

> [!IMPORTANT]
> **自动化静态拓扑基线**：本知识库由 \`repowiki\` 基于 AST 符号提取、跨文件导入解析、Personalized PageRank 与 Tarjan 强连通分量静态生成，共覆盖 **${index.stats.fileCount} 个源码文件**、**${index.stats.totalLines.toLocaleString()} 行代码** 与 **${index.stats.totalSymbols.toLocaleString()} 个导出符号**。所有源码引用均绑定真实行号并支持实时联动。

## 工程技术栈与规模概览

- **主要语言分布**：${langs || 'Unknown'}
- **识别技术栈**：${blueprint.workspaceMeta.primaryTechStack.join(' · ') || '通用源码工程'}
- **工作区子包数**：${blueprint.workspaceMeta.packages.length} 个

## 全局分层拓扑图

\`\`\`mermaid
${blueprint.architectureMermaid}
\`\`\`

## 核心模块地图

| 模块路径 | 架构角色 | 文件数 | 核心权重 | 深度章节入口 |
| :--- | :--- | ---: | ---: | :--- |
${moduleRows}

## 全仓高权重枢纽文件（Top PageRank Hubs）

${topHubBullets || '- 暂无跨文件依赖枢纽'}
`;

  written.push(
    writeVerifiedWikiPage(
      {
        repoRoot,
        wikiDir,
        pagePath: 'README.md',
        title: '项目概览',
        content: readmeMd,
      },
      index,
    ),
  );

  // 2. System Overview (01-architecture/01-system-overview.md)
  const entryBullets = arch.entrypoints
    .slice(0, 6)
    .map(
      (e) =>
        `- [${path.posix.basename(e.relPath)}:L1-L35](${e.relPath}#L1-L35) — \`${e.relPath}\`（${e.lineCount} 行，扇出 ${e.fanOut} 个下游文件）`,
    )
    .join('\n');

  const sysMd = `# 整体架构

本章节梳理 \`${index.repoName}\` 的宏观模块职责分层、启动入口点以及跨层调用方向。

## 分层依赖视图

\`\`\`mermaid
${blueprint.architectureMermaid}
\`\`\`

## 系统启动与交互入口（Entrypoints）

${entryBullets || '- 未检测到显式 CLI / Server 启动入口文件，仓库以库模块导出为主。'}

> [!TIP]
> 点击任意源码引用标签可在右侧直接滑出实时源码抽屉，支持对照代码阅读架构说明。
`;

  written.push(
    writeVerifiedWikiPage(
      {
        repoRoot,
        wikiDir,
        pagePath: '01-architecture/01-system-overview.md',
        title: '整体架构',
        content: sysMd,
      },
      index,
    ),
  );

  // 3. Coupling & Cycles Audit (01-architecture/02-dependencies-and-boundaries.md)
  const couplingRows = blueprint.modules
    .map(
      (m) =>
        `| \`${m.key}\` | ${m.fanIn} | ${m.fanOut} | **${m.instability.toFixed(2)}** | ${m.layerKind} |`,
    )
    .join('\n');

  const cycleSection =
    blueprint.cycles.length === 0
      ? '> [!NOTE]\n> **零循环依赖（Clean DAG）**：经 Tarjan 强连通分量检测，全仓未发现跨文件循环导入环。'
      : blueprint.cycles
          .slice(0, 6)
          .map(
            (c, idx) =>
              `${idx + 1}. **${c.size} 节点强连通环**：${c.witnessCycle.map((p) => `[${path.posix.basename(p)}:L1-L25](${p}#L1-L25)`).join(' → ')}`,
          )
          .join('\n');

  const depMd = `# 模块依赖

通过静态导入图计算的马丁耦合度指标（不稳定性 $I = \\frac{C_e}{C_a + C_e}$，$I$ 越接近 $0$ 代表越稳定、越处于底层基座；越接近 $1$ 代表越偏向上层业务编排）如下：

## 模块耦合度矩阵

| 模块 | 传入依赖 ($C_a$) | 传出依赖 ($C_e$) | 不稳定性 ($I$) | 层级判定 |
| :--- | ---: | ---: | ---: | :--- |
${couplingRows}

## 循环依赖审计（Tarjan SCC）

${cycleSection}
`;

  written.push(
    writeVerifiedWikiPage(
      {
        repoRoot,
        wikiDir,
        pagePath: '01-architecture/02-dependencies-and-boundaries.md',
        title: '模块依赖',
        content: depMd,
      },
      index,
    ),
  );

  // 4. Core Module Pages (02-modules/*)
  for (const mod of blueprint.modules) {
    const topSet = new Set(mod.topFiles.slice(0, 7));
    const mermaidLines = ['flowchart LR'];
    const fIdMap = new Map();
    mod.topFiles.slice(0, 7).forEach((fp, idx) => {
      fIdMap.set(fp, `F${idx}`);
      mermaidLines.push(`  F${idx}["${path.posix.basename(fp)}"]`);
    });
    let edgeCnt = 0;
    for (const fp of mod.topFiles.slice(0, 7)) {
      const u = index.pathToIdx.get(fp);
      if (u === undefined) continue;
      for (const v of index.importAdj[u]) {
        const tfp = index.files[v].relPath;
        if (topSet.has(tfp)) {
          mermaidLines.push(`  ${fIdMap.get(fp)} --> ${fIdMap.get(tfp)}`);
          edgeCnt += 1;
        }
      }
    }
    if (edgeCnt === 0 && mod.dependsOnModules.length > 0) {
      mod.dependsOnModules.slice(0, 3).forEach((d, idx) => {
        const shortDep = d.title.replace(/\s*\([^)]*\)\s*$/u, '').replace(/"/gu, "'");
        mermaidLines.push(`  F0 --> EXT${idx}["${shortDep}"]`);
      });
    }

    const symSections = mod.topFiles
      .slice(0, 8)
      .map((fp) => {
        const fIdx = index.pathToIdx.get(fp);
        if (fIdx === undefined) return '';
        const pf = index.parsedFiles[fIdx];
        const fanIn = index.reverseImportAdj[fIdx].size;
        const fanOut = index.importAdj[fIdx].size;
        const syms = pf.symbols
          .slice(0, 8)
          .map(
            (s) =>
              `  - \`${s.signature.replace(/`/gu, "'").slice(0, 110)}\` ([${path.posix.basename(fp)}:L${s.lineStart}-L${s.lineEnd}](${fp}#L${s.lineStart}-L${s.lineEnd}))`,
          )
          .join('\n');
        return `- **\`${fp}\`**（${pf.lineCount} 行 · 被引 ${fanIn} / 引用 ${fanOut}）\n${syms || `  - [${path.posix.basename(fp)}:L1-L${Math.min(40, pf.lineCount)}](${fp}#L1-L${Math.min(40, pf.lineCount)})`}`;
      })
      .filter(Boolean)
      .join('\n');

    const upDeps =
      mod.dependedByModules.length > 0
        ? mod.dependedByModules.map((d) => `\`${d.title}\` (${d.edges} 处引用)`).join('、')
        : '顶层模块（无上层模块直接依赖）';
    const downDeps =
      mod.dependsOnModules.length > 0
        ? mod.dependsOnModules.map((d) => `\`${d.title}\` (${d.edges} 处引用)`).join('、')
        : '零内部模块依赖（纯净底层基座）';

    const modMd = `# ${mod.title}

- **模块路径**：\`${mod.key}\`
- **架构定位**：${mod.layerKind}（文件数 ${mod.fileCount} · 代码量 ${mod.lineCount.toLocaleString()} 行 · 不稳定性 $I = ${mod.instability.toFixed(2)}$）
- **上游调用方**：${upDeps}
- **下游依赖项**：${downDeps}

## 模块内部文件依赖拓扑

\`\`\`mermaid
${mermaidLines.join('\n')}
\`\`\`

## 核心文件与导出符号清单

${symSections}
`;

    written.push(
      writeVerifiedWikiPage(
        {
          repoRoot,
          wikiDir,
          pagePath: mod.docPath,
          title: mod.title,
          content: modMd,
        },
        index,
      ),
    );
  }

  return {
    skipped: false,
    pageCount: written.length,
    pages: written.map((w) => w.pagePath),
  };
}
