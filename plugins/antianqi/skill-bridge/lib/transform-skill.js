// lib/transform-skill.js — Generate a mavis-compatible SKILL.md from
// an analyzed openclaw SKILL.md.
//
// Output contract:
//   <outDir>/
//     SKILL.md                  # mavis schema, with enriched frontmatter
//     conversion-report.md      # what we changed and why
//     references/<topic>.md     # (optional) split from body if too long
//
// Safety & Atomicity:
//   1. `target_dir` (`outDir`) is validated before any staging directory is
//      created: must be an absolute path inside an allowed Skill root, must
//      not overlap `source`, and must not be a sensitive root or `.git` path.
//   2. Fail-closed overwrite (`force: false` by default): if `outDir` exists
//      (directory, file, or symlink including dangling symlink), we reject
//      immediately without touching `outDir`.
//   3. Non-skill directory protection under `force: true`: `outDir` must be
//      a real directory (not a symlink or file), and if non-empty it must
//      already contain `SKILL.md` and ONLY entries from the skill-bridge
//      output contract (`SKILL.md`, `conversion-report.md`, `references/*.md`).
//   4. Writes happen in a sibling staging directory first
//      (`<outDir>.staging-<rand>`), then swap via a backup-rename dance. If
//      both swap and rollback fail, the `.bak-<rand>` directory is preserved
//      on disk for manual recovery.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parameterizePaths } from './paths.js';
import { dumpYamlBlock } from './analyze.js';

export const SKILL_BRIDGE_VERSION = '0.2.1';

const MAX_BODY_LINES = 500;
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_SKILL_OUTPUT_ENTRIES = new Set([
  'SKILL.md',
  'conversion-report.md',
  'references',
]);

export class TargetValidationError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'TargetValidationError';
    this.code = code;
  }
}

async function lstatOrNull(targetPath) {
  try {
    return await fs.lstat(targetPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Normalize an absolute path by resolving `fs.realpath` on its nearest
 * existing ancestor and re-attaching any not-yet-created trailing segments.
 *
 * @param {string} absPath
 * @returns {Promise<string>}
 */
export async function resolveNormalizedPath(absPath) {
  let current = path.resolve(absPath);
  const tail = [];
  while (true) {
    try {
      const realCurrent = await fs.realpath(current);
      return tail.length > 0 ? path.join(realCurrent, ...tail.reverse()) : realCurrent;
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        const parent = path.dirname(current);
        if (parent === current) throw err;
        tail.push(path.basename(current));
        current = parent;
        continue;
      }
      throw err;
    }
  }
}

function isFilesystemRoot(p) {
  const resolved = path.resolve(p);
  return path.parse(resolved).root === resolved;
}

function relativeSegments(baseDir, candidateDir) {
  const rel = path.relative(baseDir, candidateDir);
  if (rel === '') return [];
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const segs = rel.split(path.sep).filter(Boolean);
  if (segs.some((s) => s === '..' || s === '.')) return null;
  return segs;
}

function isSameOrDescendant(ancestorDir, candidateDir) {
  const segs = relativeSegments(ancestorDir, candidateDir);
  return segs !== null;
}

function isStrictDescendant(ancestorDir, candidateDir) {
  const segs = relativeSegments(ancestorDir, candidateDir);
  return segs !== null && segs.length > 0;
}

function isValidSlugSegment(seg) {
  return (
    typeof seg === 'string' &&
    seg.length > 0 &&
    seg !== '.' &&
    seg !== '..' &&
    !seg.startsWith('.') &&
    !/[\\/\0]/.test(seg)
  );
}

function hasForbiddenDotGitSegment(p) {
  return p
    .split(/[\\/]+/)
    .filter(Boolean)
    .some((seg) => seg.toLowerCase() === '.git');
}

async function assertExistingSkillOutputContract(dirPath, displayOutDir) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  if (entries.length === 0) return;

  const unexpected = entries
    .map((e) => e.name)
    .filter((name) => !ALLOWED_SKILL_OUTPUT_ENTRIES.has(name));
  if (unexpected.length > 0) {
    throw new TargetValidationError(
      'TARGET_NOT_SKILL_DIR',
      `Refusing to overwrite non-skill directory ${displayOutDir}: unexpected entries [${unexpected.join(', ')}]`,
    );
  }

  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      throw new TargetValidationError(
        'TARGET_NOT_SKILL_DIR',
        `Refusing to overwrite directory ${displayOutDir}: entry "${entry.name}" is a symbolic link`,
      );
    }
  }

  const skillEntry = entries.find((e) => e.name === 'SKILL.md');
  if (!skillEntry || !skillEntry.isFile()) {
    throw new TargetValidationError(
      'TARGET_NOT_SKILL_DIR',
      `Refusing to overwrite directory ${displayOutDir}: non-empty target_dir must already contain a regular SKILL.md file`,
    );
  }

  const reportEntry = entries.find((e) => e.name === 'conversion-report.md');
  if (reportEntry && !reportEntry.isFile()) {
    throw new TargetValidationError(
      'TARGET_NOT_SKILL_DIR',
      `Refusing to overwrite directory ${displayOutDir}: conversion-report.md is not a regular file`,
    );
  }

  const refsEntry = entries.find((e) => e.name === 'references');
  if (refsEntry) {
    if (!refsEntry.isDirectory()) {
      throw new TargetValidationError(
        'TARGET_NOT_SKILL_DIR',
        `Refusing to overwrite directory ${displayOutDir}: references is not a directory`,
      );
    }
    const refChildren = await fs.readdir(path.join(dirPath, 'references'), {
      withFileTypes: true,
    });
    for (const child of refChildren) {
      if (child.isSymbolicLink() || !child.isFile() || !child.name.endsWith('.md')) {
        throw new TargetValidationError(
          'TARGET_NOT_SKILL_DIR',
          `Refusing to overwrite directory ${displayOutDir}: unexpected entry "references/${child.name}"`,
        );
      }
    }
  }
}

async function assertDoesNotOverlapSource(normalizedTarget, inputPath, displayOutDir) {
  if (typeof inputPath !== 'string' || !inputPath.trim() || inputPath.includes('\0')) {
    return;
  }
  let sourceReal = null;
  try {
    sourceReal = await fs.realpath(inputPath);
  } catch {
    // Non-existent synthetic inputPath (e.g. unit test fixture 'fake.md').
    return;
  }
  const sourceStat = await fs.stat(sourceReal);
  const sourceSkillDir = sourceStat.isDirectory() ? sourceReal : path.dirname(sourceReal);

  if (
    (!sourceStat.isDirectory() && isSameOrDescendant(sourceReal, normalizedTarget)) ||
    isSameOrDescendant(sourceSkillDir, normalizedTarget) ||
    isSameOrDescendant(normalizedTarget, sourceSkillDir)
  ) {
    throw new TargetValidationError(
      'TARGET_OVERLAPS_SOURCE',
      `target_dir (${displayOutDir}) must not equal or overlap input source (${inputPath})`,
    );
  }
}

/**
 * Validate `outDir` containment, `source` non-overlap, `force` overwrite
 * policy, and existing directory safety before any staging or rename occurs.
 *
 * @param {string} outDir
 * @param {object} [opts]
 * @param {boolean} [opts.force=false]
 * @param {string} [opts.inputPath]
 * @param {string[]} [opts.workspaceRoots]
 * @param {string} [opts.homedir]
 * @param {string} [opts.tmpdir]
 * @param {string} [opts.cwd]
 */
export async function validateTargetDir(outDir, opts = {}) {
  const force = opts.force === true;
  if (typeof outDir !== 'string' || outDir.trim() === '' || outDir.includes('\0')) {
    throw new TargetValidationError(
      'TARGET_INVALID',
      'target_dir must be a non-empty string without NUL bytes',
    );
  }
  if (!path.isAbsolute(outDir)) {
    throw new TargetValidationError(
      'TARGET_NOT_ABSOLUTE',
      `target_dir must be an absolute path: ${outDir}`,
    );
  }

  const lexicalTarget = path.resolve(outDir);
  if (isFilesystemRoot(lexicalTarget)) {
    throw new TargetValidationError(
      'TARGET_OUT_OF_BOUNDS',
      `target_dir cannot be the filesystem root: ${outDir}`,
    );
  }
  if (hasForbiddenDotGitSegment(outDir) || hasForbiddenDotGitSegment(lexicalTarget)) {
    throw new TargetValidationError(
      'TARGET_OUT_OF_BOUNDS',
      `target_dir cannot target a .git directory: ${outDir}`,
    );
  }

  // Resolve parent directory's realpath WITHOUT following a symlink at the
  // final `outDir` segment itself so dangling or valid symlinks at `outDir`
  // are caught by `fs.lstat` and never dereferenced into another location.
  const parentDir = path.dirname(lexicalTarget);
  const normalizedParent = await resolveNormalizedPath(parentDir);
  const normalizedTarget = path.join(normalizedParent, path.basename(lexicalTarget));

  if (isFilesystemRoot(normalizedTarget) || hasForbiddenDotGitSegment(normalizedTarget)) {
    throw new TargetValidationError(
      'TARGET_OUT_OF_BOUNDS',
      `target_dir resolves to a forbidden sensitive location: ${outDir}`,
    );
  }

  const homeBase = await resolveNormalizedPath(opts.homedir || os.homedir());
  const minimaxHomeBase = path.join(homeBase, '.minimax');
  const tmpBase = await resolveNormalizedPath(opts.tmpdir || os.tmpdir());
  const pluginRootBase = await resolveNormalizedPath(PLUGIN_ROOT);

  const rawWorkspaceCandidates = [
    opts.cwd || process.cwd(),
    ...(Array.isArray(opts.workspaceRoots) ? opts.workspaceRoots : []),
  ];
  const workspaceBases = [];
  const seenWs = new Set();
  for (const candidate of rawWorkspaceCandidates) {
    if (typeof candidate !== 'string' || !candidate.trim() || candidate.includes('\0')) continue;
    if (!path.isAbsolute(candidate)) continue;
    let normWs;
    try {
      normWs = await resolveNormalizedPath(candidate);
    } catch {
      continue;
    }
    if (
      isFilesystemRoot(normWs) ||
      normWs === homeBase ||
      normWs === minimaxHomeBase ||
      normWs === tmpBase
    ) {
      continue;
    }
    if (!seenWs.has(normWs)) {
      seenWs.add(normWs);
      workspaceBases.push(normWs);
    }
  }

  // Hard-reject sensitive top-level roots before checking any allowlist rule.
  const forbiddenExactRoots = new Set([
    homeBase,
    minimaxHomeBase,
    tmpBase,
    pluginRootBase,
    ...workspaceBases,
    ...workspaceBases.map((ws) => path.join(ws, '.minimax')),
  ]);
  if (forbiddenExactRoots.has(normalizedTarget)) {
    throw new TargetValidationError(
      'TARGET_OUT_OF_BOUNDS',
      `target_dir cannot be a protected root directory ($HOME, ~/.minimax, workspace root, or tmpdir root): ${outDir}`,
    );
  }

  // Check allowlist prefixes:
  //   1. <homedir>/.minimax/skills/<slug>
  //   2. <homedir>/.minimax/agents/<agent>/skills/<slug>
  //   3. <workspace>/.minimax/skills/<slug> or <workspace>/skills/<slug>
  //   4. <pluginRoot>/examples/output/<slug>
  //   5. <tmpdir>/<subpath...> (unless nested under a more-specific home/workspace inside tmpdir)
  let allowed = false;

  const userSkillSegs = relativeSegments(path.join(minimaxHomeBase, 'skills'), normalizedTarget);
  if (userSkillSegs && userSkillSegs.length === 1 && isValidSlugSegment(userSkillSegs[0])) {
    allowed = true;
  }

  if (!allowed) {
    const agentSkillSegs = relativeSegments(path.join(minimaxHomeBase, 'agents'), normalizedTarget);
    if (
      agentSkillSegs &&
      agentSkillSegs.length === 3 &&
      isValidSlugSegment(agentSkillSegs[0]) &&
      agentSkillSegs[1] === 'skills' &&
      isValidSlugSegment(agentSkillSegs[2])
    ) {
      allowed = true;
    }
  }

  if (!allowed) {
    for (const ws of workspaceBases) {
      const wsMinimaxSegs = relativeSegments(path.join(ws, '.minimax', 'skills'), normalizedTarget);
      if (wsMinimaxSegs && wsMinimaxSegs.length === 1 && isValidSlugSegment(wsMinimaxSegs[0])) {
        allowed = true;
        break;
      }
      const wsDirectSegs = relativeSegments(path.join(ws, 'skills'), normalizedTarget);
      if (wsDirectSegs && wsDirectSegs.length === 1 && isValidSlugSegment(wsDirectSegs[0])) {
        allowed = true;
        break;
      }
    }
  }

  if (!allowed) {
    const exampleSegs = relativeSegments(
      path.join(pluginRootBase, 'examples', 'output'),
      normalizedTarget,
    );
    if (exampleSegs && exampleSegs.length === 1 && isValidSlugSegment(exampleSegs[0])) {
      allowed = true;
    }
  }

  if (!allowed) {
    const tmpSegs = relativeSegments(tmpBase, normalizedTarget);
    if (tmpSegs && tmpSegs.length >= 1) {
      const insideHomeUnderTmp =
        isStrictDescendant(tmpBase, homeBase) && isSameOrDescendant(homeBase, normalizedTarget);
      const insideWorkspaceUnderTmp = workspaceBases.some(
        (ws) => isStrictDescendant(tmpBase, ws) && isSameOrDescendant(ws, normalizedTarget),
      );
      if (!insideHomeUnderTmp && !insideWorkspaceUnderTmp) {
        allowed = true;
      }
    }
  }

  if (!allowed) {
    throw new TargetValidationError(
      'TARGET_OUT_OF_BOUNDS',
      `target_dir is outside allowed Skill directories (~/.minimax/skills/<slug>, ~/.minimax/agents/<agent>/skills/<slug>, <workspace>/.minimax/skills/<slug>, <workspace>/skills/<slug>, or os.tmpdir() child): ${outDir}`,
    );
  }

  // Check existence / symlink / file / existing directory contract via lstat
  // (covers directories, regular files, AND dangling symlinks).
  const targetStat = await lstatOrNull(normalizedTarget);
  if (targetStat !== null) {
    if (!force) {
      throw new TargetValidationError(
        'TARGET_EXISTS',
        `target_dir already exists and force is false (refusing to overwrite): ${outDir}`,
      );
    }
    if (targetStat.isSymbolicLink()) {
      throw new TargetValidationError(
        'TARGET_SYMLINK',
        `target_dir must not be a symbolic link: ${outDir}`,
      );
    }
    if (!targetStat.isDirectory()) {
      throw new TargetValidationError(
        'TARGET_NOT_DIRECTORY',
        `target_dir exists and is not a directory: ${outDir}`,
      );
    }
  }

  await assertDoesNotOverlapSource(normalizedTarget, opts.inputPath, outDir);

  if (targetStat !== null) {
    await assertExistingSkillOutputContract(normalizedTarget, outDir);
  }
}

function kebab(name) {
  return (
    String(name)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'unnamed-skill'
  );
}

const TRIGGER_RE = /(".*?")|(\bwhen\b)|(\btrigger\b)|(\buse this\b)|(\bload this\b)|(\buse when\b)/i;
const TRIGGER_PHRASES = [
  'Use when the user asks to',
  'Use when: ',
  'Use this skill when',
];

function extractChineseSummary(body) {
  const blocks = body.split(/\r?\n\r?\n/);
  for (const p of blocks) {
    const t = p.trim();
    if (!t) continue;
    if (/^#+\s/.test(t)) continue;
    if (/^```/.test(t)) continue;
    if (/^[-*+]\s/.test(t)) continue;
    if (!/[\u3400-\u9FFF]/.test(t)) continue;
    return t.replace(/\s+/g, ' ').slice(0, 200);
  }
  return null;
}

function extractDisplayNameZh(frontmatter, body) {
  if (frontmatter.name && /[\u3400-\u9FFF]/.test(frontmatter.name)) {
    return String(frontmatter.name).trim();
  }
  const h1 = body.match(/^#\s+(.+)$/m);
  if (h1) return h1[1].trim().slice(0, 32);
  return null;
}

function enrichFrontmatter(original, body, classifyResult, targetName) {
  const fm = { ...original };
  const name = targetName || kebab(fm.name || 'unnamed-skill');
  fm.name = name;

  let desc = typeof fm.description === 'string' ? fm.description : fm.description || '';
  desc = desc.replace(/\s+/g, ' ').trim();
  if (!desc) {
    const para = body.split(/\r?\n\r?\n/)[0] || '';
    desc = para.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  }
  if (!TRIGGER_RE.test(desc)) {
    desc = `${TRIGGER_PHRASES[1]}${desc}`;
  }
  if (!desc.endsWith('.')) desc += '.';
  fm.description = desc;

  const zhSummary = extractChineseSummary(body);
  const displayZh = extractDisplayNameZh(original, body);
  if (zhSummary) {
    fm.descriptions = fm.descriptions || {};
    fm.descriptions['zh-Hans'] = zhSummary;
  }
  if (displayZh) {
    fm.displayNames = fm.displayNames || {};
    fm.displayNames['zh-Hans'] = displayZh;
  }

  fm.metadata = fm.metadata || {};
  fm.metadata['openclaw_compat'] = true;
  fm.metadata['skill-bridge'] = {
    classify_tier: classifyResult.tier,
    classify_subtier: classifyResult.subTier,
    classify_reason: classifyResult.reason,
  };

  return fm;
}

function addOutputContractSection(body) {
  if (/^##\s+Output contract/m.test(body)) return body;
  return (
    body.trimEnd() +
    '\n\n## Output contract\n\nThis skill does not produce files by itself; the converted openclaw skill should declare its outputs in a new section here. (Filled in by the user after first run.)\n'
  );
}

function addFailureHandlingSection(body) {
  if (/^##\s+Failure handling/m.test(body)) return body;
  return (
    body.trimEnd() +
    '\n\n## Failure handling\n\nIf a required external tool or path is missing, surface the exact missing identifier to the user instead of guessing. Do not auto-install system packages. (Add skill-specific failure modes here.)\n'
  );
}

function addWindowsNotesSection(body, hasShell) {
  if (!hasShell) return body;
  if (/^##\s+Windows \(win32\) platform notes/m.test(body)) return body;
  return (
    body.trimEnd() +
    '\n\n## Windows (win32) platform notes\n\nThe original openclaw skill assumed macOS/Linux shell. The PowerShell equivalents for any `bash`/`pip`/`python3` calls should be documented here. (Generated by skill-bridge; user to verify.)\n'
  );
}

function addReferencesIndex(body, references) {
  if (!references || references.length === 0) return body;
  if (/^##\s+References\b/m.test(body)) return body;
  const items = references.map((r) => `- [\`${r.file}\`](references/${r.file})`).join('\n');
  return (
    body.trimEnd() +
    '\n\n## References\n\nDetailed content moved out of this SKILL.md for size. Read these when the main flow above references them:\n\n' +
    items +
    '\n'
  );
}

function maybeSplitReferences(name, body) {
  const lines = body.split(/\r?\n/);
  if (lines.length <= MAX_BODY_LINES) return { body, references: [] };

  const sections = [];
  let intro = [];
  let current = null;
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      if (current) sections.push(current);
      else if (intro.length) sections.push({ heading: '__intro__', lines: intro });
      current = { heading: line, lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else {
      intro.push(line);
    }
  }
  if (current) sections.push(current);
  else if (intro.length) sections.push({ heading: '__intro__', lines: intro });

  if (sections.length < 3) return { body, references: [] };

  const keep = sections
    .slice(0, 2)
    .map((s) => s.lines.join('\n'))
    .join('\n\n');
  const moved = sections.slice(2);
  const references = moved.map((s) => {
    const slug =
      s.heading
        .replace(/^##\s+/, '')
        .replace(/[^\w\u3400-\u9FFF-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 64) || 'section';
    return {
      file: `${slug}.md`,
      content: s.lines.join('\n'),
    };
  });
  return { body: keep.trimEnd() + '\n', references };
}

/**
 * Atomic directory replace using a backup-and-rename dance.
 *
 * Validates `outDir` containment, `force` policy (`force === true` required
 * when `outDir` exists), and existing directory output-contract safety first.
 * If both the swap rename and the rollback rename fail, the `.bak-*` backup
 * directory is preserved on disk at the path surfaced in `err.recovery`.
 *
 * @param {string} staging   The directory holding the new content.
 * @param {string} outDir    The destination to replace.
 * @param {object} [opts]
 * @param {boolean} [opts.force=false]
 * @param {string} [opts.inputPath]
 * @param {string[]} [opts.workspaceRoots]
 * @param {string} [opts.homedir]
 * @param {string} [opts.tmpdir]
 * @param {string} [opts.cwd]
 * @param {(staging: string, outDir: string) => Promise<void>} [opts.renameStaging]
 * @param {(src: string, dst: string) => Promise<void>} [opts.rename]
 */
export async function atomicReplace(staging, outDir, opts = {}) {
  await validateTargetDir(outDir, {
    force: opts.force === true,
    inputPath: opts.inputPath,
    workspaceRoots: opts.workspaceRoots,
    homedir: opts.homedir,
    tmpdir: opts.tmpdir,
    cwd: opts.cwd,
  });

  const rename = opts.rename || ((src, dst) => fs.rename(src, dst));
  const renameStaging = opts.renameStaging || (() => rename(staging, outDir));
  const backup = `${outDir}.bak-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  let backupCreated = false;
  let preserveBackup = false;
  try {
    const exists = await lstatOrNull(outDir);
    if (exists) {
      await rename(outDir, backup);
      backupCreated = true;
    }
    await renameStaging();
    if (backupCreated) {
      await fs.rm(backup, { recursive: true, force: true }).catch(() => {});
      backupCreated = false;
    }
  } catch (err) {
    if (backupCreated) {
      const backupExists = await lstatOrNull(backup);
      if (backupExists) {
        try {
          await rename(backup, outDir);
          backupCreated = false;
        } catch (recoveryErr) {
          preserveBackup = true;
          err.recovery = {
            message: `atomic-replace recovery failed: outDir is missing; backup is at ${backup}`,
            backupPath: backup,
            cause: recoveryErr,
          };
        }
      } else {
        backupCreated = false;
      }
    }
    throw err;
  } finally {
    if (backupCreated && !preserveBackup) {
      await fs.rm(backup, { recursive: true, force: true }).catch(() => {});
    }
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * @param {object} args
 * @param {string} args.inputPath
 * @param {import('./analyze.js').AnalyzedSkill} args.report
 * @param {import('./classify.js').ClassifyResult} args.classify
 * @param {string} args.outDir
 * @param {boolean} [args.force=false]
 * @param {string[]} [args.workspaceRoots]
 * @param {string} [args.homedir]
 * @param {string} [args.tmpdir]
 * @param {string} [args.cwd]
 * @returns {Promise<{ written: string[], warnings: string[] }>}
 */
export async function transformSkill({
  inputPath,
  report,
  classify,
  outDir,
  force = false,
  workspaceRoots,
  homedir,
  tmpdir,
  cwd,
}) {
  // Validate target containment, source non-overlap, `force` policy, and
  // non-skill directory protection BEFORE creating any staging directory.
  await validateTargetDir(outDir, {
    force,
    inputPath,
    workspaceRoots,
    homedir,
    tmpdir,
    cwd,
  });

  const warnings = [];
  const written = [];

  // 1. Parameterize paths in body
  const { text: bodyAfterPaths, changes: pathChanges } = parameterizePaths(report.body);
  if (pathChanges.length > 0) {
    warnings.push(`paths parameterized: ${pathChanges.map((c) => c.id).join(', ')}`);
  }

  // 2. Detect shell-style commands to decide if Windows notes are needed
  const hasShell = /\b(pip|python3?|curl|wget|bash|cli-anything-)/.test(bodyAfterPaths);

  // 3. Maybe split into references/
  const { body: bodySplit, references } = maybeSplitReferences(
    report.frontmatter.name || '',
    bodyAfterPaths,
  );

  // 4. Add the missing sections.
  let finalBody = bodySplit;
  finalBody = addReferencesIndex(finalBody, references);
  finalBody = addOutputContractSection(finalBody);
  finalBody = addFailureHandlingSection(finalBody);
  finalBody = addWindowsNotesSection(finalBody, hasShell);

  // 5. Enrich frontmatter (target name = basename of outDir so name matches dir)
  const targetName = path.basename(path.resolve(outDir));
  const enrichedFm = enrichFrontmatter(report.frontmatter, finalBody, classify, targetName);

  // 6. Serialize
  const fmYaml = dumpYamlBlock(enrichedFm);
  const skillText = `---\n${fmYaml}---\n\n${finalBody.trimStart()}`;

  // 7. Atomic write: stage everything under a sibling temp dir, then
  //    swap into outDir via the backup-rename dance.
  const resolvedOutDir = path.resolve(outDir);
  const stageDir = `${resolvedOutDir}.staging-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    await fs.mkdir(stageDir, { recursive: true });
    const skillOut = path.join(stageDir, 'SKILL.md');
    await fs.writeFile(skillOut, skillText, 'utf-8');

    for (const ref of references) {
      const refPath = path.join(stageDir, 'references', ref.file);
      await fs.mkdir(path.dirname(refPath), { recursive: true });
      await fs.writeFile(refPath, ref.content.trim() + '\n', 'utf-8');
    }

    const reportMd = renderConversionReport({
      inputPath,
      classify,
      pathChanges,
      written: [],
      warnings,
    });
    const reportPath = path.join(stageDir, 'conversion-report.md');
    await fs.writeFile(reportPath, reportMd, 'utf-8');

    await atomicReplace(stageDir, resolvedOutDir, {
      force,
      inputPath,
      workspaceRoots,
      homedir,
      tmpdir,
      cwd,
    });
  } catch (err) {
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  // 8. Record the final paths (post-rename) for the caller.
  written.push(path.join(outDir, 'SKILL.md'));
  for (const ref of references) {
    written.push(path.join(outDir, 'references', ref.file));
  }
  written.push(path.join(outDir, 'conversion-report.md'));

  return { written, warnings };
}

function renderConversionReport({ inputPath, classify, pathChanges, written, warnings }) {
  return [
    `# Conversion report`,
    ``,
    `- **input**: \`${inputPath}\``,
    `- **tier**: ${classify.tier} / ${classify.subTier}`,
    `- **reason**: ${classify.reason}`,
    ``,
    `## Path changes`,
    pathChanges.length === 0
      ? `_none_`
      : pathChanges.map((c) => `- \`${c.id}\` → \${${c.placeholder}} (${c.count}x)`).join('\n'),
    ``,
    `## Written files`,
    written.map((f) => `- \`${f}\``).join('\n'),
    ``,
    `## Recommendations`,
    classify.recommendations.map((r) => `- ${r}`).join('\n'),
    ``,
    `## Warnings`,
    warnings.length === 0 ? `_none_` : warnings.map((w) => `- ${w}`).join('\n'),
    ``,
    `_generated by skill-bridge v${SKILL_BRIDGE_VERSION} on ${new Date().toISOString()}_`,
    ``,
  ].join('\n');
}
