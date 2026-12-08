import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const EXT_TO_LANG = Object.freeze({
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.pyi': 'python',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.c': 'c',
  '.h': 'c',
  '.cc': 'cpp',
  '.cpp': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.hh': 'cpp',
  '.cs': 'csharp',
  '.rb': 'ruby',
  '.swift': 'swift',
  '.php': 'php',
});

const IGNORED_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'bower_components',
  'vendor',
  'third_party',
  '3rdparty',
  'external',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.cache',
  '.parcel-cache',
  'coverage',
  '.nyc_output',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.tox',
  '.venv',
  'venv',
  'env',
  '.eggs',
  '.gradle',
  '.idea',
  '.vscode',
  '.minimax',
  '.claude',
  '.codex',
  'pods',
  'deriveddata',
]);

const IGNORED_SUFFIXES = [
  '.min.js',
  '.min.mjs',
  '.bundle.js',
  '.chunk.js',
  '.generated.ts',
  '.generated.js',
  '.gen.ts',
  '.gen.go',
  '.pb.go',
  '_pb2.py',
  '.lock',
];

const MAX_FILE_BYTES = 768 * 1024; // 768 KiB cap to skip generated mega-bundles

export function normalizeRelPath(p) {
  return p.split(path.sep).join('/').replace(/^\.\//, '');
}

export function isTestFile(relPath) {
  const lower = relPath.toLowerCase();
  const base = path.posix.basename(lower);
  if (
    lower.startsWith('test/') ||
    lower.startsWith('tests/') ||
    lower.startsWith('__tests__/') ||
    lower.includes('/test/') ||
    lower.includes('/tests/') ||
    lower.includes('/__tests__/') ||
    lower.includes('/fixtures/') ||
    lower.includes('/test-fixtures/') ||
    lower.includes('/testdata/') ||
    lower.includes('/e2e/')
  ) {
    return true;
  }
  return (
    /\.(test|spec|e2e)\.[a-z0-9]+$/u.test(base) ||
    /^test_.*\.(py|rb|rs|c|cpp)$/u.test(base) ||
    /.*_test\.(py|go|rs|cpp|cc)$/u.test(base) ||
    base === 'conftest.py'
  );
}

export function classifyRole(relPath) {
  if (isTestFile(relPath)) return 'test';
  const lower = relPath.toLowerCase();
  const base = path.posix.basename(lower);
  const stem = base.replace(/\.[^.]+$/u, '');

  if (
    /^(main|cli|index|app|server|wsgi|asgi|manage|program|bootstrap|launcher)$/u.test(stem) &&
    relPath.split('/').length <= 3
  ) {
    return 'entrypoint';
  }
  if (lower.includes('/cli/') || lower.startsWith('cli/') || lower.startsWith('bin/') || lower.includes('/cmd/')) {
    return 'cli';
  }
  if (
    lower.includes('/api/') ||
    lower.includes('/routes/') ||
    lower.includes('/router') ||
    lower.includes('/controllers/') ||
    lower.includes('/handlers/') ||
    lower.includes('/http/') ||
    lower.includes('/rpc/') ||
    lower.includes('/graphql/')
  ) {
    return 'api';
  }
  if (
    lower.includes('/components/') ||
    lower.includes('/views/') ||
    lower.includes('/pages/') ||
    lower.includes('/ui/') ||
    lower.includes('/tui/') ||
    lower.includes('/widgets/') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.jsx')
  ) {
    return 'ui';
  }
  if (lower.startsWith('scripts/') || lower.includes('/scripts/') || lower.startsWith('tools/')) {
    return 'script';
  }
  if (lower.includes('config') || lower.includes('settings') || lower.includes('env')) {
    return 'config';
  }
  return 'core';
}

function shouldSkipRelPath(relPath, includeTests = true) {
  if (!relPath) return true;
  const lower = relPath.toLowerCase();
  for (const suffix of IGNORED_SUFFIXES) {
    if (lower.endsWith(suffix)) return true;
  }
  const parts = lower.split('/');
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (IGNORED_DIRS.has(parts[i])) return true;
  }
  // Skip declaration-only outputs if compiled alongside source, except ambient types
  if (lower.endsWith('.d.ts') && (lower.includes('dist/') || lower.includes('build/'))) {
    return true;
  }
  if (!includeTests && isTestFile(relPath)) return true;
  return false;
}

function listFilesViaGit(repoRoot) {
  try {
    if (!existsSync(path.join(repoRoot, '.git'))) return null;
    const out = execFileSync(
      'git',
      ['-C', repoRoot, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { maxBuffer: 32 * 1024 * 1024, timeout: 6000, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return out
      .toString('utf8')
      .split('\0')
      .filter(Boolean)
      .map((p) => p.replace(/\\/gu, '/'));
  } catch {
    return null;
  }
}

function listFilesViaWalk(repoRoot, maxFiles = 10000) {
  const results = [];
  const stack = [''];
  while (stack.length > 0 && results.length < maxFiles) {
    const relDir = stack.pop();
    const absDir = relDir ? path.join(repoRoot, relDir) : repoRoot;
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name.toLowerCase()) || entry.name.startsWith('.')) continue;
        stack.push(relDir ? `${relDir}/${entry.name}` : entry.name);
      } else if (entry.isFile()) {
        results.push(relDir ? `${relDir}/${entry.name}` : entry.name);
        if (results.length >= maxFiles) break;
      }
    }
  }
  return results;
}

function trimTrailingSlashes(s) {
  let out = s;
  while (out.endsWith('/')) out = out.slice(0, -1);
  return out;
}

export function discoverWorkspace(repoRoot, options = {}) {
  const absRoot = path.resolve(repoRoot);
  const includeTests = options.includeTests !== false;
  const maxFiles = options.maxFiles ?? 6000;
  const scopePrefix = options.scope
    ? trimTrailingSlashes(normalizeRelPath(options.scope))
    : '';

  const rawFiles = listFilesViaGit(absRoot) ?? listFilesViaWalk(absRoot, maxFiles * 2);
  const codeFiles = [];
  const manifestFiles = [];
  const languageCounts = {};

  for (const rel of rawFiles) {
    if (scopePrefix && rel !== scopePrefix && !rel.startsWith(`${scopePrefix}/`)) {
      // Still collect root manifests for alias resolution
      const base = path.posix.basename(rel);
      if (['package.json', 'tsconfig.json', 'jsconfig.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'].includes(base)) {
        manifestFiles.push(rel);
      }
      continue;
    }

    const base = path.posix.basename(rel);
    if (
      [
        'package.json',
        'pnpm-workspace.yaml',
        'tsconfig.json',
        'tsconfig.base.json',
        'jsconfig.json',
        'pyproject.toml',
        'setup.py',
        'Cargo.toml',
        'go.mod',
        'CMakeLists.txt',
        'pom.xml',
      ].includes(base)
    ) {
      const parts = rel.toLowerCase().split('/');
      if (!parts.some((seg) => IGNORED_DIRS.has(seg))) {
        manifestFiles.push(rel);
      }
    }

    if (shouldSkipRelPath(rel, includeTests)) continue;
    const ext = path.posix.extname(rel).toLowerCase();
    const lang = EXT_TO_LANG[ext];
    if (!lang) continue;

    const absPath = path.join(absRoot, rel);
    let st;
    try {
      st = statSync(absPath);
    } catch {
      continue;
    }
    if (!st.isFile() || st.size === 0 || st.size > MAX_FILE_BYTES) continue;

    const role = classifyRole(rel);
    codeFiles.push({
      relPath: rel,
      absPath,
      lang,
      ext,
      role,
      isTest: role === 'test',
      size: st.size,
      mtimeMs: Math.trunc(st.mtimeMs),
    });
    languageCounts[lang] = (languageCounts[lang] ?? 0) + 1;

    if (codeFiles.length >= maxFiles) break;
  }

  codeFiles.sort((a, b) => a.relPath.localeCompare(b.relPath));
  const workspaceMeta = parseWorkspaceManifests(absRoot, manifestFiles);

  return {
    repoRoot: absRoot,
    repoName: detectRepoName(absRoot),
    codeFiles,
    languageCounts,
    workspaceMeta,
  };
}

/**
 * Human-facing project name. The checkout folder is often a throwaway name
 * (`tmp-clone`, `foo-long-test`), so prefer the hosted remote, then the root
 * package name, and only then the folder name.
 */
export function detectRepoName(absRoot) {
  try {
    const url = execFileSync('git', ['-C', absRoot, 'remote', 'get-url', 'origin'], {
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString('utf8')
      .trim();
    // Only hosted remotes (https://… or git@host:…); a local-path remote says nothing about the project.
    if (/^[a-z]+:\/\//iu.test(url) || /^[^/\\]+@[^:]+:/u.test(url)) {
      const name = url.replace(/\.git$/u, '').split(/[/:]/u).pop();
      if (name) return name;
    }
  } catch {
    // not a git repo or no origin
  }
  try {
    const pkg = JSON.parse(readFileSync(path.join(absRoot, 'package.json'), 'utf8'));
    const name = String(pkg.name || '')
      .replace(/^@[^/]+\//u, '')
      .replace(/[-_](monorepo|workspace|workspaces|root)$/iu, '');
    if (name && !/^(root|workspace|workspaces|monorepo|app)$/iu.test(name)) return name;
  } catch {
    // no package.json
  }
  return path.basename(absRoot);
}

function stripJsonComments(raw) {
  // Safely strip // and /* */ comments outside JSON strings (for tsconfig.json)
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inStr) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i += 1;
      out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) {
        if (raw[i] === '\n') out += '\n';
        i += 1;
      }
      i += 1;
    } else {
      out += ch;
    }
  }
  return out.replace(/,\s*([}\]])/gu, '$1');
}

function parseWorkspaceManifests(repoRoot, manifestFiles) {
  const packages = [];
  const tsAliases = [];
  const entrypoints = new Set();
  let projectDescription = '';
  let primaryTechStack = [];

  for (const rel of manifestFiles) {
    const abs = path.join(repoRoot, rel);
    const dir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
    let content;
    try {
      content = readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const base = path.posix.basename(rel);

    if (base === 'package.json') {
      try {
        const pkg = JSON.parse(content);
        if (!dir && pkg.description && !projectDescription) {
          projectDescription = String(pkg.description).trim();
        }
        if (pkg.name) {
          const entryCandidates = [];
          if (typeof pkg.main === 'string') entryCandidates.push(pkg.main);
          if (typeof pkg.module === 'string') entryCandidates.push(pkg.module);
          if (typeof pkg.types === 'string') entryCandidates.push(pkg.types);
          if (typeof pkg.exports === 'string') entryCandidates.push(pkg.exports);
          else if (pkg.exports && typeof pkg.exports === 'object') {
            const dot = pkg.exports['.'];
            if (typeof dot === 'string') entryCandidates.push(dot);
            else if (dot && typeof dot === 'object') {
              for (const k of ['import', 'default', 'require', 'types']) {
                if (typeof dot[k] === 'string') entryCandidates.push(dot[k]);
              }
            }
          }
          if (typeof pkg.bin === 'string') entryCandidates.push(pkg.bin);
          else if (pkg.bin && typeof pkg.bin === 'object') {
            for (const v of Object.values(pkg.bin)) {
              if (typeof v === 'string') entryCandidates.push(v);
            }
          }
          const resolvedEntries = entryCandidates
            .map((e) => path.posix.normalize(dir ? `${dir}/${e}` : e).replace(/^\.\//u, ''))
            .filter((e) => !e.startsWith('..'));
          for (const e of resolvedEntries) entrypoints.add(e);

          packages.push({
            kind: 'npm',
            name: String(pkg.name),
            dir,
            manifest: rel,
            scripts: pkg.scripts ? Object.keys(pkg.scripts).slice(0, 12) : [],
            entrypoints: resolvedEntries,
          });
        }
        if (!dir) {
          const deps = { ...pkg.dependencies, ...pkg.devDependencies };
          for (const fw of ['react', 'next', 'vue', 'svelte', 'express', 'fastify', 'hono', 'electron', 'typescript', 'vitest', 'jest', '@modelcontextprotocol/sdk']) {
            if (deps[fw]) primaryTechStack.push(fw);
          }
        }
      } catch {
        // Ignore malformed package.json
      }
    } else if (base === 'tsconfig.json' || base === 'tsconfig.base.json' || base === 'jsconfig.json') {
      try {
        const cfg = JSON.parse(stripJsonComments(content));
        const co = cfg?.compilerOptions;
        if (co?.paths && typeof co.paths === 'object') {
          const baseUrl = co.baseUrl ? path.posix.normalize(dir ? `${dir}/${co.baseUrl}` : co.baseUrl) : dir;
          for (const [aliasPattern, targets] of Object.entries(co.paths)) {
            if (!Array.isArray(targets) || targets.length === 0) continue;
            const cleanBase = baseUrl === '.' ? '' : baseUrl;
            for (const target of targets) {
              if (typeof target !== 'string') continue;
              const targetPattern = path.posix.normalize(cleanBase ? `${cleanBase}/${target}` : target).replace(/^\.\//u, '');
              tsAliases.push({ aliasPattern, targetPattern, scopeDir: dir });
            }
          }
        }
      } catch {
        // Ignore non-standard tsconfig
      }
    } else if (base === 'pyproject.toml') {
      const nameMatch = content.match(/^\s*name\s*=\s*["']([^"']+)["']/mu);
      const descMatch = content.match(/^\s*description\s*=\s*["']([^"']+)["']/mu);
      if (!dir && descMatch && !projectDescription) projectDescription = descMatch[1].trim();
      if (nameMatch) {
        packages.push({
          kind: 'python',
          name: nameMatch[1],
          dir,
          manifest: rel,
          scripts: [],
          entrypoints: [],
        });
      }
      for (const fw of ['fastapi', 'django', 'flask', 'torch', 'pytorch', 'transformers', 'vllm', 'langchain', 'pydantic', 'pytest']) {
        if (new RegExp(`\\b${fw}\\b`, 'iu').test(content)) primaryTechStack.push(fw);
      }
    } else if (base === 'Cargo.toml') {
      const nameMatch = content.match(/^\s*name\s*=\s*["']([^"']+)["']/mu);
      const descMatch = content.match(/^\s*description\s*=\s*["']([^"']+)["']/mu);
      if (!dir && descMatch && !projectDescription) projectDescription = descMatch[1].trim();
      if (nameMatch) {
        packages.push({
          kind: 'cargo',
          name: nameMatch[1],
          dir,
          manifest: rel,
          scripts: [],
          entrypoints: [dir ? `${dir}/src/main.rs` : 'src/main.rs', dir ? `${dir}/src/lib.rs` : 'src/lib.rs'],
        });
      }
    } else if (base === 'go.mod') {
      const modMatch = content.match(/^\s*module\s+(\S+)/mu);
      if (modMatch) {
        packages.push({
          kind: 'go',
          name: modMatch[1],
          dir,
          manifest: rel,
          scripts: [],
          entrypoints: [],
        });
      }
    }
  }

  primaryTechStack = [...new Set(primaryTechStack)];
  return {
    packages,
    tsAliases,
    entrypoints: [...entrypoints],
    projectDescription,
    primaryTechStack,
  };
}
