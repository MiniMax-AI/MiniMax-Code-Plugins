// Surface detection.
//
// Answers one question: what kind of app is in this repository, and what is the
// evidence for that answer? Everything downstream keys off this.

import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', '.nuxt', '.svelte-kit', '.output', '.vercel',
  '.turbo', '.cache', 'dist', 'build', 'out', '.dart_tool', '.gradle', '.idea',
  'Pods', 'DerivedData', 'build', 'coverage', '__pycache__', 'venv', '.venv',
  'vendor', 'target', '.terraform', 'tmp', '.blitzlauncher', '.expo', '.yarn',
]);

const MAX_DEPTH = 5;
const MAX_ENTRIES = 20000;

async function walk(dir, depth = 0, counter = { n: 0 }, out = []) {
  if (depth > MAX_DEPTH || counter.n > MAX_ENTRIES) return out;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (counter.n > MAX_ENTRIES) return out;
    counter.n += 1;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(full, depth + 1, counter, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

const WEB_FRAMEWORKS = [
  ['next', 'Next.js'], ['nuxt', 'Nuxt'], ['@sveltejs/kit', 'SvelteKit'],
  ['astro', 'Astro'], ['@angular/core', 'Angular'], ['react-router', 'React Router'],
  ['@tanstack/react-start', 'TanStack Start'], ['@remix-run/react', 'Remix'],
  ['gatsby', 'Gatsby'], ['@builder.io/qwik', 'Qwik'], ['@solidjs/start', 'SolidStart'],
];

const BACKEND_FRAMEWORKS = [
  ['express', 'Express'], ['fastify', 'Fastify'], ['@nestjs/core', 'NestJS'],
  ['koa', 'Koa'], ['@hapi/hapi', 'hapi'], ['elysia', 'Elysia'], ['hono', 'Hono'],
  ['fastapi', 'FastAPI'], ['flask', 'Flask'], ['django', 'Django'],
  ['gin-gonic/gin', 'Go (gin)'], ['gofiber/fiber', 'Go (Fiber)'],
];

/**
 * Find the package manifests inside a workspace's packages.
 * Supports npm/yarn "workspaces" (array or { packages: [] }) and the common
 * "packages/*" and "apps/*" layouts.
 * @param {string} projectDir
 * @param {object|null} rootPkg
 * @returns {Promise<object[]>}
 */
async function findWorkspacePackages(projectDir, rootPkg) {
  const patterns = [];
  const ws = rootPkg?.workspaces;
  if (Array.isArray(ws)) patterns.push(...ws);
  else if (Array.isArray(ws?.packages)) patterns.push(...ws.packages);

  const dirs = new Set();
  for (const pattern of patterns) {
    if (typeof pattern !== 'string') continue;
    if (!pattern.includes('*')) {
      dirs.add(pattern.replace(/\/$/, ''));
      continue;
    }
    const [prefix, star] = pattern.split('*');
    const base = path.join(projectDir, prefix.replace(/\/$/, ''));
    let entries = [];
    try { entries = await readdir(base, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (star.includes('/')) {
        const nested = path.join(base, entry.name, star.replace('*', '').replace(/^\//, ''));
        dirs.add(path.relative(projectDir, nested));
      } else {
        dirs.add(path.join(prefix.replace(/\/$/, ''), entry.name));
      }
    }
  }

  const out = [];
  for (const dir of dirs) {
    const manifest = await readJson(path.join(projectDir, dir, 'package.json'));
    if (manifest) out.push(manifest);
  }
  return out;
}

/**
 * Detect a backend service that is not a Node project.
 * @param {string} projectDir
 * @returns {Promise<{framework:string, evidence:string[]}|null>}
 */
async function detectOtherBackend(projectDir, { has, rel }) {
  // Python
  const pyManifests = ['requirements.txt', 'pyproject.toml', 'Pipfile'];
  const pyFile = pyManifests.find((f) => has(f));
  if (pyFile) {
    const text = await readFile(path.join(projectDir, pyFile), 'utf8').catch(() => '');
    const found = [['fastapi', 'FastAPI'], ['flask', 'Flask'], ['django', 'Django'], ['starlette', 'Starlette'], ['uvicorn', 'Uvicorn'], ['aiohttp', 'aiohttp']]
      .find(([k]) => new RegExp(`\\b${k}\\b`, 'i').test(text));
    if (found) return { framework: found[1], evidence: [`${pyFile}: ${found[0]}`] };
    const mainPy = [...rel].some((p) => /^(main|app|server|wsgi|asgi)\.py$/.test(p));
    if (mainPy) return { framework: 'Python service', evidence: ['main.py at the project root'] };
  }

  // Go
  if (has('go.mod')) {
    const text = await readFile(path.join(projectDir, 'go.mod'), 'utf8').catch(() => '');
    const found = [['gin-gonic/gin', 'Go (gin)'], ['gofiber/fiber', 'Go (Fiber)'], ['labstack/echo', 'Go (Echo)'], ['go-chi/chi', 'Go (chi)']]
      .find(([k]) => text.includes(k));
    if (found) return { framework: found[1], evidence: [`go.mod: ${found[0]}`] };
    const goFiles = [...rel].filter((p) => p.endsWith('.go'));
    for (const f of goFiles.slice(0, 40)) {
      const src = await readFile(path.join(projectDir, f), 'utf8').catch(() => '');
      if (/"net\/http"/.test(src)) return { framework: 'Go (net/http)', evidence: [`${f} imports net/http`] };
    }
  }

  // Rust
  if (has('Cargo.toml')) {
    const text = await readFile(path.join(projectDir, 'Cargo.toml'), 'utf8').catch(() => '');
    const found = [['axum', 'Rust (axum)'], ['actix-web', 'Rust (Actix)'], ['rocket', 'Rust (Rocket)'], ['warp', 'Rust (warp)'], ['poem', 'Rust (Poem)']]
      .find(([k]) => text.includes(k));
    if (found) return { framework: found[1], evidence: [`Cargo.toml: ${found[0]}`] };
  }

  // JVM
  const jvm = ['build.gradle', 'build.gradle.kts', 'pom.xml'].find((f) => has(f));
  if (jvm) {
    const text = await readFile(path.join(projectDir, jvm), 'utf8').catch(() => '');
    if (/spring-boot/i.test(text)) return { framework: 'Java (Spring Boot)', evidence: [`${jvm}: spring-boot`] };
  }

  // Ruby
  if (has('Gemfile')) {
    const text = await readFile(path.join(projectDir, 'Gemfile'), 'utf8').catch(() => '');
    if (/\brails\b|\bsinatra\b|\brack\b/i.test(text)) return { framework: 'Ruby', evidence: ['Gemfile'] };
  }

  return null;
}

/**
 * Detect every shippable surface in the project.
 * @param {string} projectDir
 * @returns {Promise<object>}
 */
export async function detect(projectDir) {
  const files = await walk(projectDir);
  const rel = new Set(files.map((f) => path.relative(projectDir, f).split(path.sep).join('/')));
  const has = (p) => rel.has(p);
  const hasGlob = (re) => [...rel].some((p) => re.test(p));

  const pkg = has('package.json') ? await readJson(path.join(projectDir, 'package.json')) : null;
  const scripts = pkg?.scripts ?? {};

  // A monorepo's real dependencies live in its workspace packages, so read
  // every package manifest in the workspace and merge them.
  const workspacePkgs = await findWorkspacePackages(projectDir, pkg);
  const allPkgFiles = [pkg, ...workspacePkgs].filter(Boolean);
  const deps = {};
  for (const p of allPkgFiles) {
    Object.assign(deps, p.dependencies ?? {}, p.devDependencies ?? {});
  }

  const surfaces = [];
  const add = (id, label, framework, evidence, archetype) => {
    surfaces.push({ id, label, framework, archetype, evidence: [...new Set(evidence)].slice(0, 12) });
  };

  const isFlutter = has('pubspec.yaml');
  const isExpo = Boolean(deps.expo) || (has('app.json') && /"expo"/.test(await readFile(path.join(projectDir, 'app.json'), 'utf8').catch(() => '')));
  const isCapacitor = has('capacitor.config.ts') || has('capacitor.config.json');
  const isReactNative = Boolean(deps['react-native']);
  const isMobile = isFlutter || isExpo || isReactNative || isCapacitor;

  // ---- Web / SPA -----------------------------------------------------------
  const webFramework = WEB_FRAMEWORKS.find(([k]) => deps[k]);
  const jsAppDeps = ['react', 'vue', 'svelte', 'solid-js', 'preact'];
  const hasJsApp = jsAppDeps.some((k) => deps[k]);
  const buildTools = ['vite', 'webpack', 'parcel', 'rollup', 'astro', '@sveltejs/adapter-node'];
  const hasBuildTool = buildTools.some((k) => deps[k]);

  // A mobile project's index.html is the app shell, not a static site.
  const isStaticOnly = !webFramework && !hasJsApp && !hasBuildTool && !isMobile
    && has('index.html') && !allPkgFiles.length;

  const isBackendOnly = !webFramework && BACKEND_FRAMEWORKS.some(([k]) => deps[k]);

  if (allPkgFiles.length && !isBackendOnly && !isStaticOnly) {
    const evidence = ['package.json'];
    if (webFramework) evidence.push(`dependency: ${webFramework[0]}`);
    else if (hasJsApp) evidence.push(`dependency: ${jsAppDeps.find((k) => deps[k])}`);
    else if (hasBuildTool) evidence.push(`dependency: ${buildTools.find((k) => deps[k])}`);
    if (has('vercel.json')) evidence.push('vercel.json');
    if (workspacePkgs.length) evidence.push(`${workspacePkgs.length} workspace package(s)`);
    if (!isMobile) {
      add('web', 'Web app', webFramework ? webFramework[1] : (deps.react ? 'React' : 'JS app'),
        evidence, webFramework ? 'framework' : 'generic');
    }
  }

  // ---- Backend service -----------------------------------------------------
  const backendFramework = BACKEND_FRAMEWORKS.find(([k]) => deps[k]);
  if (backendFramework) {
    add('backend', 'Backend service', backendFramework[1], [`dependency: ${backendFramework[0]}`], 'service');
  }

  // Non-Node backends carry their dependencies in their own manifests.
  const otherBackend = await detectOtherBackend(projectDir, { has, rel });
  if (otherBackend) {
    add('backend', 'Backend service', otherBackend.framework, otherBackend.evidence, 'service');
  }
  // A wrangler.toml only counts as a Worker surface when the entry point it
  // points at actually exists - otherwise a generated config would make the
  // project look like a Worker it is not.
  let workerConfig = null;
  for (const candidate of ['wrangler.toml', 'wrangler.jsonc', 'wrangler.json']) {
    if (!has(candidate)) continue;
    const full = path.join(projectDir, candidate);
    let main = null;
    if (candidate.endsWith('.toml')) {
      const text = await readFile(full, 'utf8').catch(() => '');
      main = /^\s*main\s*=\s*["']([^"']+)["']/m.exec(text)?.[1] ?? null;
    } else {
      const data = await readJson(full);
      main = data?.main ?? null;
    }
    if (main && has(main)) workerConfig = { candidate, main };
    break;
  }
  if (workerConfig) {
    add('backend', 'Backend service', 'Cloudflare Worker', [`${workerConfig.candidate} -> ${workerConfig.main}`], 'worker');
  }
  if (hasGlob(/^(api|server)\/(index|main)\.(ts|js|mjs)$/)) {
    if (!surfaces.some((s) => s.id === 'backend')) add('backend', 'Backend service', 'Node service', ['api/ or server/ entry'], 'service');
  }

  // ---- Static site ---------------------------------------------------------
  const staticMarkers = [
    ['hugo.toml', 'Hugo'], ['_config.yml', 'Jekyll'], ['mkdocs.yml', 'MkDocs'],
    ['docusaurus.config.js', 'Docusaurus'], ['docusaurus.config.ts', 'Docusaurus'],
  ];
  const staticHit = staticMarkers.find(([f]) => has(f));
  if (staticHit) add('static', 'Static site', staticHit[1], [staticHit[0]], 'static');
  else if (has('index.html') && !pkg && !surfaces.some((s) => s.id === 'web')) {
    add('static', 'Static site', 'Hand-written HTML', ['index.html'], 'static');
  }

  // ---- Mobile --------------------------------------------------------------
  // An Xcode project under macos/ is a macOS app, not an iOS one. A project
  // at the root is whichever platform its SDKROOT says it is.
  const xcodeProjects = [...rel].filter((p) => /\.xcodeproj\/project\.pbxproj$/.test(p));
  const workspaceProjects = [...rel].filter((p) => /\.xcworkspace\/contents\.xcworkspacedata$/.test(p));
  const iosEvidence = [];
  const macEvidence = [];
  for (const p of xcodeProjects) {
    const text = await readFile(path.join(projectDir, p), 'utf8').catch(() => '');
    const isMac = /MACOSX_DEPLOYMENT_TARGET/.test(text) || /SDKROOT\s*=\s*macosx/.test(text);
    const isPhone = /IPHONEOS_DEPLOYMENT_TARGET/.test(text) || /SDKROOT\s*=\s*iphoneos/.test(text);
    const underMacDir = p.startsWith('macos/');
    const underIosDir = p.startsWith('ios/');
    if (underMacDir || (isMac && !isPhone)) macEvidence.push(p);
    else if (underIosDir || isPhone || !isMac) iosEvidence.push(p);
  }
  for (const p of workspaceProjects) {
    (p.startsWith('macos/') ? macEvidence : iosEvidence).push(p);
  }

  const iosProject = iosEvidence.length > 0 || has('ios/');
  const androidProject = has('android/build.gradle') || has('android/build.gradle.kts') || has('android/app/build.gradle');

  if (iosProject) {
    const evidence = ['iOS project'];
    if (isFlutter) evidence.push('pubspec.yaml');
    if (isExpo) evidence.push('expo');
    if (isCapacitor) evidence.push('capacitor');
    if (iosEvidence.length) evidence.push(iosEvidence[0]);
    const flavor = isFlutter ? 'Flutter' : isExpo ? 'Expo' : isCapacitor ? 'Capacitor' : 'Native (Xcode)';
    add('ios', 'iOS app', flavor, evidence, 'native');
  }
  if (androidProject) {
    const evidence = ['android/ project'];
    if (isFlutter) evidence.push('pubspec.yaml');
    if (isExpo) evidence.push('expo');
    if (isCapacitor) evidence.push('capacitor');
    const flavor = isFlutter ? 'Flutter' : isExpo ? 'Expo' : isCapacitor ? 'Capacitor' : 'Native (Gradle)';
    add('android', 'Android app', flavor, evidence, 'native');
  }
  if (!iosProject && !androidProject && (isExpo || isFlutter)) {
    add('ios', 'iOS app', isExpo ? 'Expo' : 'Flutter', ['expo/flutter project'], 'cross');
    add('android', 'Android app', isExpo ? 'Expo' : 'Flutter', ['expo/flutter project'], 'cross');
  }

  // ---- macOS ----------------------------------------------------------------
  if (macEvidence.length) {
    add('macos', 'macOS app', isFlutter ? 'Flutter' : 'Native (Xcode)', [macEvidence[0]], 'native');
  }

  // ---- Supporting signals ---------------------------------------------------
  const signals = {
    git: existsSync(path.join(projectDir, '.git')),
    ci: [...rel].filter((p) => p.startsWith('.github/workflows/') && (p.endsWith('.yml') || p.endsWith('.yaml'))).slice(0, 20),
    docker: rel.has('Dockerfile') || rel.has('docker-compose.yml') || rel.has('compose.yaml'),
    vercel: rel.has('vercel.json'),
    netlify: rel.has('netlify.toml'),
    cloudflare: rel.has('wrangler.toml') || rel.has('wrangler.jsonc') || rel.has('wrangler.json'),
    firebase: rel.has('firebase.json'),
    fly: rel.has('fly.toml'),
    railway: rel.has('railway.json') || rel.has('railway.toml'),
    render: rel.has('render.yaml'),
    apple: rel.has('fastlane/Fastfile') || hasGlob(/^fastlane\/.*\.rb$/) || rel.has('ios/fastlane'),
    eas: rel.has('eas.json') || rel.has('app.json'),
    supabase: rel.has('supabase') || deps['@supabase/supabase-js'],
    envExample: rel.has('.env.example') || rel.has('.env.sample'),
    envFiles: [...rel].filter((p) => /^\.env(\..+)?$/.test(p)),
    lockfiles: [...rel].filter((p) => ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'Podfile.lock', 'Package.resolved', 'pubspec.lock', 'gradle.lockfile'].includes(path.basename(p))),
    hasPackageJson: !!pkg,
    packageName: pkg?.name ?? null,
    scripts: Object.keys(scripts),
    framework: webFramework?.[1] ?? backendFramework?.[1] ?? null,
  };

  const needsBuild = surfaces.length === 0;

  return {
    projectDir,
    name: pkg?.name ?? path.basename(projectDir),
    surfaces,
    signals,
    needsBuild,
    summary: surfaces.length
      ? surfaces.map((s) => s.label).join(', ')
      : 'No shippable surface detected',
  };
}
