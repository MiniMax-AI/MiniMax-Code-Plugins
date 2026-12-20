/**
 * Writing checks run by `wiki_write_page`. They never block a write: they return short,
 * actionable warnings that the agent reads in the tool result and fixes in the next call.
 * Each rule targets a problem seen in real generated chapters, for either reader:
 * people (walls of text, vague steps) or tools (citations that cannot follow code moves,
 * numbers that silently go stale, sections `wiki_locate` cannot match).
 */

const CITE_RE = /\[([^\]]+)\]\(([^)\s#]+)#L?(\d+)(?:-L?(\d+))?\)/gu;
const MAX_CITE_SPAN = 200;
const MAX_PARAGRAPH_WIDTH = 520; // CJK chars count 2, roughly 260 Chinese characters or ~90 English words

function stripCode(md) {
  return md.replace(/```[\s\S]*?```/gu, '');
}

function splitSections(md) {
  const parts = [];
  let current = null;
  for (const line of md.split('\n')) {
    const h = line.match(/^##\s+(.+)$/u);
    if (h) {
      current = { heading: h[1].trim(), body: [] };
      parts.push(current);
    } else if (current) {
      current.body.push(line);
    }
  }
  return parts.map((p) => ({ heading: p.heading, body: p.body.join('\n') }));
}

const displayWidth = (s) => [...s].reduce((w, ch) => w + (/[⺀-鿿＀-￯]/u.test(ch) ? 2 : 1), 0);

export function lintWikiPage(pagePath, markdown, anchors = []) {
  const warnings = [];
  const prose = stripCode(markdown);
  const isModule = pagePath.startsWith('02-modules/');
  const isOverview = pagePath === 'README.md';
  const sections = splitSections(prose);

  if (!/^#\s+\S/mu.test(markdown)) warnings.push('No `# Title` line: start the chapter with an H1 title.');
  if (sections.length === 0) {
    warnings.push('No `##` sections: split the chapter into `##` sections; `wiki_locate` searches and returns one section at a time.');
  }

  if (isModule) {
    if (sections.length < 6) {
      warnings.push(
        `Module chapter has ${sections.length} \`##\` sections; use the six from the skill: what it does · where it sits · core concepts · one call step by step · how to change it · key files.`,
      );
    }
    const walk = sections[3];
    if (walk) {
      // A step runs from its "N." line up to the next step (continuation lines included).
      const steps = [];
      for (const line of walk.body.split('\n')) {
        if (/^\s*\d+\.\s/u.test(line)) steps.push(line);
        else if (steps.length > 0 && !/^#{1,6}\s/u.test(line)) steps[steps.length - 1] += `\n${line}`;
      }
      const bare = steps.filter((l) => !/\]\([^)]+#L\d+/u.test(l));
      if (steps.length > 0 && bare.length > 0) {
        warnings.push(
          `${bare.length} of ${steps.length} steps in "${walk.heading}" cite no code (e.g. "${bare[0].trim().split('\n')[0].slice(0, 60)}"). Cite the function each step runs (\`[name · file.ts:Lx-Ly](…)\`); if you could not confirm a step in the code, say so in the step.`,
        );
      }
    }
  }

  if (isOverview) {
    if (!/\]\((?:\.\/)?0[1-3]-[^)]+\.md\)/u.test(markdown)) {
      warnings.push('The overview links to no chapter: link each module in the map table to its `02-modules/…` chapter.');
    }
    if (!/\]\([^)]+#L\d+/u.test(markdown)) {
      warnings.push('The overview cites no code: cite the entry point(s) a reader should open first.');
    }
  }

  // Citations
  const wide = [];
  let m;
  CITE_RE.lastIndex = 0;
  while ((m = CITE_RE.exec(markdown)) !== null) {
    const s = Number(m[3]);
    const e = m[4] ? Number(m[4]) : s;
    if (e - s + 1 > MAX_CITE_SPAN) wide.push(`${m[2].split('/').pop()}:L${s}-L${e}`);
  }
  if (wide.length > 0) {
    warnings.push(
      `${wide.length} citation(s) span more than ${MAX_CITE_SPAN} lines (${wide.slice(0, 3).join(', ')}): cite the specific method or type you are describing, not the whole class or file.`,
    );
  }
  const loose = anchors.filter((a) => !a.symbol);
  if (loose.length > 0) {
    warnings.push(
      `${loose.length} citation(s) point at no function, class or type (${loose
        .slice(0, 3)
        .map((a) => `${a.file.split('/').pop()}:L${a.start}`)
        .join(', ')}); they cannot follow the code when it moves. Prefer ranges that cover a declaration.`,
    );
  }

  // Numbers that go stale without anyone noticing
  const volatile = [
    ...prose.matchAll(/\d[\d,.]*\s*(?:万|k|K)?\s*(?:行代码|行|个文件|个符号|lines?\b|files?\b|symbols?\b)/gu),
  ]
    .map((x) => x[0].trim())
    .filter((x) => !/^L?\d+$/u.test(x));
  if (volatile.length > 0) {
    warnings.push(
      `Exact sizes in prose go stale silently (${[...new Set(volatile)].slice(0, 3).join(', ')}). Describe size in words ("the largest package", "a few hundred lines") — the reader shows live counts.`,
    );
  }

  // Readability
  const longParas = prose
    .split(/\n{2,}/u)
    .map((p) => p.trim())
    .filter((p) => p && !/^(?:[|#>-]|\d+\.|\*)/u.test(p) && displayWidth(p) > MAX_PARAGRAPH_WIDTH);
  if (longParas.length > 0) {
    warnings.push(
      `${longParas.length} paragraph(s) are very long (starts "${longParas[0].slice(0, 30)}…"): split them, or turn a sequence into a numbered list or a table.`,
    );
  }

  const mermaid = [...markdown.matchAll(/```mermaid\s*\n([\s\S]*?)```/gu)].map((x) => x[1]);
  const unquoted = mermaid.some((body) => /\[[^"\]\n]*[()][^\]\n]*\]/u.test(body));
  if (unquoted) warnings.push('A Mermaid label contains parentheses without quotes; write `A["name (detail)"]`.');

  return warnings;
}
