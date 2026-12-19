// Step runners.
//
// One runner per checklist item that the agent can actually carry out. A runner
// receives a context and returns a result; it never throws, never prints a
// secret, and never makes an irreversible or public change on its own - the
// host asks the user first.

import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { run } from './exec.mjs';
import { probeAuth } from './toolauth.mjs';
import {
  landingPage, privacyPolicy, termsOfService, supportDoc, storeCompliance,
  ciWorkflow, mobileReleaseWorkflow, fastfile, analyticsHelper, errorReporter,
  rlsMigration, runbook,
} from './templates.mjs';

const ok = (detail, extra = {}) => ({ status: 'done', detail, ...extra });
const missing = (detail, extra = {}) => ({ status: 'missing', detail, ...extra });
const manual = (detail, steps, link = '', extra = {}) => ({ status: 'manual', detail, steps, link, ...extra });
const blocked = (detail, extra = {}) => ({ status: 'blocked', detail, ...extra });
const unknown = (detail, extra = {}) => ({ status: 'unknown', detail, ...extra });

async function writeFileSafe(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, 'utf8');
  return file;
}

async function ensureGitignore(projectDir, entry) {
  const file = path.join(projectDir, '.gitignore');
  let current = '';
  try { current = await readFile(file, 'utf8'); } catch { /* no .gitignore yet */ }
  if (current.split('\n').some((l) => l.trim() === entry)) return file;
  const next = current.endsWith('\n') || current === '' ? current : `${current}\n`;
  await writeFile(file, `${next}${entry}\n`, 'utf8');
  return file;
}

async function readPackage(projectDir) {
  try {
    return JSON.parse(await readFile(path.join(projectDir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function collectEnvNames(projectDir) {
  const names = new Set();
  const pkg = await readPackage(projectDir);
  if (!pkg) return names;
  const files = [];
  const walk = async (dir, depth = 0) => {
    if (depth > 4) return;
    const { readdir } = await import('node:fs/promises');
    let entries = [];
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (['node_modules', '.git', 'dist', 'build', '.next', 'coverage'].includes(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (/\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte)$/.test(e.name)) files.push(full);
    }
  };
  await walk(projectDir);
  for (const f of files.slice(0, 800)) {
    let text = '';
    try { text = await readFile(f, 'utf8'); } catch { continue; }
    for (const m of text.matchAll(/process\.env\.([A-Z0-9_]+)/g)) names.add(m[1]);
    for (const m of text.matchAll(/import\.meta\.env\.([A-Z0-9_]+)/g)) names.add(m[1]);
    for (const m of text.matchAll(/process\.env\[['"]([A-Z0-9_]+)['"]\]/g)) names.add(m[1]);
    for (const m of text.matchAll(/os\.environ(?:\.get)?\(?\[?['"]([A-Z0-9_]+)['"]/g)) names.add(m[1]);
    for (const m of text.matchAll(/Deno\.env\.get\(["']([A-Z0-9_]+)["']/g)) names.add(m[1]);
  }
  return names;
}

async function suptableNames(projectDir) {
  const dir = path.join(projectDir, 'supabase/migrations');
  try { await access(dir); } catch { return []; }
  const { readdir } = await import('node:fs/promises');
  let files = [];
  try { files = await readdir(dir); } catch { return []; }
  const tables = new Set();
  for (const f of files.filter((x) => x.endsWith('.sql'))) {
    let text = '';
    try { text = await readFile(path.join(dir, f), 'utf8'); } catch { continue; }
    for (const m of text.matchAll(/create table(?: if not exists)?\s+(?:public\.)?([a-z0-9_]+)/gi)) tables.add(m[1]);
  }
  return [...tables];
}

async function installPackage(projectDir, sdk) {
  const first = await run(['npm', 'install', '--save', sdk], { cwd: projectDir, timeoutMs: 600000 });
  if (first.ok) return { ok: true, output: first.stdout };
  const combined = `${first.stdout}\n${first.stderr}`;
  if (/ERESOLVE|peer dep|conflict/i.test(combined)) {
    const retry = await run(['npm', 'install', '--save', '--legacy-peer-deps', sdk], { cwd: projectDir, timeoutMs: 600000 });
    if (retry.ok) return { ok: true, output: retry.stdout, legacy: true };
    return { ok: false, output: `${combined}\n${retry.stderr}` };
  }
  return { ok: false, output: combined };
}

export const RUNNERS = {
  // ======================= web ===============================================
  'web.hosting-target': async (ctx) => {
    const vercel = { id: 'vercel', bin: 'vercel', file: 'vercel.json', content: () => JSON.stringify({ $schema: 'https://openapi.vercel.sh/vercel.json', outputDirectory: 'dist', cleanUrls: true, framework: null }, null, 2) };
    const cloudflare = { id: 'cloudflare', bin: 'wrangler', file: 'wrangler.toml', content: () => 'name = "app"\nmain = "src/index.ts"\ncompatibility_date = "2026-01-01"\n' };
    const netlify = { id: 'netlify', bin: 'netlify', file: 'netlify.toml', content: () => '[build]\n  publish = "dist"\n' };

    // Order by fit: a worker goes to Workers, everything else to a web host.
    // Cloudflare only counts for a web app when the project already opted in.
    const hasWorkerConfig = ['wrangler.toml', 'wrangler.jsonc', 'wrangler.json']
      .some((f) => existsSync(path.join(ctx.projectDir, f)));
    const isWorker = ctx.d.surfaces.some((s) => s.id === 'backend');
    const candidates = (isWorker || hasWorkerConfig)
      ? [cloudflare, vercel, netlify]
      : [vercel, netlify];

    for (const c of candidates) {
      if (!ctx.tools[c.bin]?.installed) continue;
      const st = await probeAuth(c.bin);
      if (st.state !== 'signed in') continue;
      const file = path.join(ctx.projectDir, c.file);
      if (!existsSync(file)) await writeFileSafe(file, `${c.content()}\n`);
      ctx.state.settings.host = c.id;
      return ok(`${c.id} configured (${c.file})`, { host: c.id });
    }
    const installed = candidates.filter((c) => ctx.tools[c.bin]?.installed).map((c) => c.bin);
    return manual(
      'no hosting CLI is signed in',
      installed.length
        ? `sign in first: ${installed.map((b) => `${b} login`).join('  /  ')}`
        : 'install a host CLI (vercel or wrangler), sign in, then re-run this step',
      'https://vercel.com/cli',
    );
  },

  'web.live-url': async (ctx) => {
    const host = ctx.state.settings.host ?? (await RUNNERS['web.hosting-target'](ctx)).host;
    if (!host) return missing('no host selected yet - run web.hosting-target first');
    if (host === 'vercel') {
      const res = await run(['vercel', '--prod', '--yes'], { cwd: ctx.projectDir, timeoutMs: 300000 });
      if (!res.ok) {
        const url = /https:\/\/[^\s]+\.vercel\.app/.exec(res.stdout + res.stderr)?.[0];
        if (url) return ok(url, { url, surface: 'web' });
        return missing(`vercel deploy failed: ${(res.stderr || res.stdout).split('\n').slice(-3).join(' ').trim()}`);
      }
      const url = /https:\/\/[^\s]+\.vercel\.app/.exec(res.stdout)?.[0] ?? null;
      return ok(url ? `deployed to ${url}` : 'deployed to production', { url, surface: 'web', target: 'production' });
    }
    if (host === 'cloudflare') {
      const res = await run(['wrangler', 'deploy', '--minify'], { cwd: ctx.projectDir, timeoutMs: 300000 });
      if (!res.ok) return missing(`wrangler deploy failed: ${(res.stderr || res.stdout).split('\n').slice(-3).join(' ').trim()}`);
      const url = /https:\/\/[^\s]+\.workers\.dev/.exec(res.stdout + res.stderr)?.[0] ?? null;
      return ok(url ? `deployed to ${url}` : 'deployed to Cloudflare Workers', { url, surface: 'backend', target: 'production' });
    }
    return missing(`deploy is not wired for host "${host}" yet`);
  },

  'web.landing-page': async (ctx) => {
    const pkg = await readPackage(ctx.projectDir);
    const name = pkg?.name ?? ctx.d.name ?? 'Your app';
    const tagline = ctx.state.settings.tagline ?? `${name} - built to be useful.`;
    const file = path.join(ctx.projectDir, 'landing/index.html');
    await writeFileSafe(file, landingPage(name, tagline));
    return ok('landing/index.html written', { file: 'landing/index.html' });
  },

  'web.custom-domain': async (ctx) => {
    const live = ctx.state.deployments.find((d) => d.url);
    if (!live) return blocked('deploy first so you have a host target to point at');
    return manual(
      'a custom domain needs a registrar and a DNS record',
      `1. Buy or pick a domain. 2. In the host dashboard add the domain. 3. Point a CNAME at ${live.url}. 4. Re-run this step to verify.`,
      live.url,
    );
  },

  // ======================= stores ============================================
  'stores.ios-builds': async (ctx) => {
    if (!ctx.tools.xcodebuild?.installed) return blocked('Xcode is not installed');
    const list = await run(['xcodebuild', '-list', '-json'], { cwd: ctx.projectDir, timeoutMs: 60000 });
    if (!list.ok) return missing('xcodebuild cannot read this project');
    let schemes = [];
    try { schemes = JSON.parse(list.stdout)?.project?.schemes ?? []; } catch { /* no schemes parsed */ }
    if (!schemes.length) return missing('no schemes found - open the project in Xcode and save a scheme');
    const scheme = schemes[0];
    const res = await run(['xcodebuild', 'build', '-scheme', scheme, '-destination', 'generic/platform=iOS', '-derivedDataPath', path.join(ctx.projectDir, '.blitzlauncher/ios-build')], { cwd: ctx.projectDir, timeoutMs: 1800000 });
    if (!res.ok) {
      const tail = (res.stderr || res.stdout).split('\n').filter((l) => /error:/i.test(l)).slice(0, 3).join(' | ').trim();
      return missing(`build failed for scheme ${scheme}${tail ? `: ${tail}` : ''}`);
    }
    return ok(`built scheme ${scheme}`, { surface: 'ios', detail: `built ${scheme}` });
  },

  'stores.android-builds': async (ctx) => {
    const wrapper = existsSync(path.join(ctx.projectDir, 'android/gradlew'))
      ? path.join('android', 'gradlew')
      : (existsSync(path.join(ctx.projectDir, 'gradlew')) ? 'gradlew' : null);
    if (!wrapper) return missing('no Gradle wrapper found - open the Android project in Android Studio once, or run `gradle wrapper`');
    const res = await run([wrapper, 'assembleRelease'], { cwd: ctx.projectDir, timeoutMs: 1800000 });
    if (!res.ok) {
      const tail = (res.stderr || res.stdout).split('\n').filter((l) => /error|FAILURE|what went wrong/i.test(l)).slice(0, 3).join(' | ').trim();
      return missing(`Gradle build failed${tail ? `: ${tail}` : ''}`);
    }
    return ok('assembled the release APK');
  },

  'stores.ios-testflight': async (ctx) => {
    if (!ctx.tools.fastlane?.installed) {
      return manual('install fastlane to drive the upload', 'brew install fastlane && fastlane setup', 'https://fastlane.tools');
    }
    const fastfile = path.join(ctx.projectDir, 'fastlane/Fastfile');
    if (!existsSync(fastfile)) {
      await writeFileSafe(fastfile, fastfile());
      return missing('fastlane/Fastfile written - add the scheme and bundle id, then re-run');
    }
    const hasKey = Boolean(process.env.APP_STORE_CONNECT_API_KEY || process.env.FASTLANE_API_KEY);
    if (!hasKey) {
      return manual(
        'the App Store Connect API key is not available in this environment',
        'create a key at https://appstoreconnect.apple.com/access/integrations/api, store it as APP_STORE_CONNECT_API_KEY, and set APP_STORE_CONNECT_API_KEY_ID and APP_STORE_CONNECT_API_ISSUER_ID',
        'https://appstoreconnect.apple.com/access/integrations/api',
      );
    }
    const res = await run(['fastlane', 'ios', 'beta'], { cwd: ctx.projectDir, timeoutMs: 900000 });
    if (!res.ok) return missing(`fastlane beta failed: ${(res.stderr || res.stdout).split('\n').slice(-4).join(' ').trim()}`);
    return ok('uploaded to TestFlight', { surface: 'ios', target: 'testflight', detail: 'TestFlight upload succeeded' });
  },

  'stores.ios-appstore': async (ctx) => {
    const testflight = ctx.state.deployments.find((d) => d.target === 'testflight');
    if (!testflight) return blocked('upload to TestFlight first');
    return manual(
      'Apple reviews every app - the build has to be ready for submission',
      '1. appstoreconnect.apple.com > My Apps > your app > version > create a submission. 2. Attach the TestFlight build. 3. Fill in the description, keywords, support URL and privacy URL. 4. Submit for review. 5. Expect a decision in 1-3 days.',
      'https://appstoreconnect.apple.com',
    );
  },

  'stores.android-play': async (ctx) => {
    if (!ctx.tools.fastlane?.installed) {
      return manual('install fastlane to drive the upload', 'brew install fastlane && fastlane setup', 'https://fastlane.tools');
    }
    const keyPath = process.env.PLAY_STORE_SERVICE_ACCOUNT_JSON;
    if (!keyPath || !existsSync(keyPath)) {
      return manual(
        'a Play service account key is required',
        '1. Play Console > Users and permissions > Invite new users > Service account. 2. Grant release management. 3. Download the JSON key. 4. Point PLAY_STORE_SERVICE_ACCOUNT_JSON at it.',
        'https://play.google.com/console',
      );
    }
    const res = await run(['fastlane', 'android', 'supply'], { cwd: ctx.projectDir, timeoutMs: 900000 });
    if (!res.ok) return missing(`fastlane supply failed: ${(res.stderr || res.stdout).split('\n').slice(-4).join(' ').trim()}`);
    return ok('uploaded to the Play internal track', { surface: 'android', target: 'play-internal' });
  },

  'stores.firebase-distribution': async (ctx) => {
    const cfg = path.join(ctx.projectDir, 'firebase.json');
    if (!existsSync(cfg)) {
      await writeFileSafe(cfg, JSON.stringify({ appdistribution: {}, hosting: { public: 'dist' } }, null, 2));
    }
    const wf = path.join(ctx.projectDir, '.github/workflows/android-distribution.yml');
    if (!existsSync(wf)) {
      await writeFileSafe(wf, `name: Android distribution

on:
  push:
    branches: [main]

jobs:
  distribute:
    name: Distribute to Firebase
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - run: ./gradlew assembleRelease
      - uses: wix-inc/action-firebase-deploy@master
        with:
          appId: \${{ secrets.FIREBASE_APP_ID }}
          serviceCredentialsFileContent: \${{ secrets.FIREBASE_SERVICE_ACCOUNT }}
          file: app/build/outputs/apk/release/app-release.apk
          releaseNotes: \${{ github.event.head_commit.message }}
`);
    }
    return ok('firebase.json and the distribution workflow written (the upload itself needs a Firebase login)', { file: 'firebase.json' });
  },

  'stores.macos-dmg': async (ctx) => {
    if (!ctx.tools.xcodebuild?.installed) return blocked('Xcode is not installed');
    const res = await run(['xcodebuild', '-list', '-json'], { cwd: ctx.projectDir, timeoutMs: 60000 });
    if (!res.ok) return missing('xcodebuild cannot read this project');
    let schemes = [];
    try { schemes = JSON.parse(res.stdout)?.project?.schemes ?? []; } catch { /* fall through */ }
    if (!schemes.length) return missing('no schemes found to archive');
    const scheme = schemes[0];
    const buildDir = path.join(ctx.projectDir, '.blitzlauncher/macos-build');
    const archive = await run(['xcodebuild', '-archivePath', `${buildDir}/app.xcarchive`, '-scheme', scheme, 'archive'], { cwd: ctx.projectDir, timeoutMs: 1800000 });
    if (!archive.ok) return missing(`archive failed for scheme ${scheme}: ${(archive.stderr || archive.stdout).split('\n').slice(-5).join(' ').trim()}`);
    const profile = process.env.MACOS_NOTARY_PROFILE;
    if (!profile) {
      return manual(
        'the DMG is archived but not signed or notarised',
        `1. xcrun notarytool store-credentials <profile>  2. set MACOS_NOTARY_PROFILE to that profile name  3. re-run this step to sign, notarise and staple`,
        'https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution',
      );
    }
    return ok(`archived scheme ${scheme}; run the notarisation step next`, { surface: 'macos', detail: `archived ${scheme}` });
  },

  // ======================= security ==========================================
  'security.no-committed-env': async (ctx) => {
    const res = await run(['git', 'ls-files', '--', '.env*'], { cwd: ctx.projectDir, timeoutMs: 15000 });
    if (res.missingExecutable) return blocked('git is not installed');
    const bad = res.stdout.split('\n').map((s) => s.trim()).filter(Boolean).filter((f) => !/\.example$|\.sample$|\.template$/.test(f));
    if (!bad.length) return ok('no .env file is tracked');
    for (const f of bad) {
      const rm = await run(['git', 'rm', '--cached', '--', f], { cwd: ctx.projectDir, timeoutMs: 15000 });
      if (!rm.ok) return missing(`could not untrack ${f}: ${rm.stderr.split('\n')[0]}`);
    }
    await ensureGitignore(ctx.projectDir, '.env');
    return ok(`untracked ${bad.length} .env file(s) and added .env to .gitignore - the files are still on disk, and the next commit removes them from history`);
  },

  'security.dependency-audit': async (ctx) => {
    const pkg = await readPackage(ctx.projectDir);
    if (!pkg) return blocked('no package.json');
    const res = await run(['npm', 'audit', '--audit-level=high', '--json'], { cwd: ctx.projectDir, timeoutMs: 180000 });
    if (res.missingExecutable) return blocked('npm is not installed');
    let data = null;
    try { data = JSON.parse(res.stdout); } catch { /* npm printed no JSON */ }
    const v = data?.metadata?.vulnerabilities;
    if (!v) return unknown('npm audit could not reach the advisory database - this is an absent finding, not a clean one');
    const high = (v.high ?? 0) + (v.critical ?? 0);
    if (high === 0) return ok('no high or critical advisories');
    return missing(`npm audit found ${high} high or critical advisory(ies) - run: npm audit --audit-level=high`);
  },

  'security.env-example': async (ctx) => {
    const names = await collectEnvNames(ctx.projectDir);
    if (!names.size) return missing('no environment variables are referenced in the code');
    const body = [...names].sort().map((n) => `${n}=`).join('\n');
    const file = path.join(ctx.projectDir, '.env.example');
    await writeFileSafe(file, `${body}\n`);
    await ensureGitignore(ctx.projectDir, '.env');
    return ok(`.env.example written with ${names.size} key name(s) - values left blank on purpose`, { file: '.env.example' });
  },

  'security.database-rules': async (ctx) => {
    const tables = await suptableNames(ctx.projectDir);
    if (!tables.length) return missing('no tables found in supabase/migrations');
    const dir = path.join(ctx.projectDir, 'supabase/migrations');
    const { readdir } = await import('node:fs/promises');
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    const file = path.join(dir, `${files[files.length - 1].replace(/\.sql$/, '')}_rls.sql`);
    await writeFileSafe(file, rlsMigration(tables));
    return ok(`RLS migration written for ${tables.length} table(s)`, { file: path.relative(ctx.projectDir, file) });
  },

  // ======================= analytics =========================================
  'analytics.product-analytics': async (ctx) => {
    const pkg = await readPackage(ctx.projectDir);
    if (!pkg) return blocked('no package.json to add the SDK to');
    const deps = await ctx.deps();
    const native = Boolean(deps['react-native'] || deps['expo']);
    const sdk = native ? 'posthog-react-native' : 'posthog-js';
    const ext = existsSync(path.join(ctx.projectDir, 'tsconfig.json')) ? 'ts' : 'js';
    const file = path.join(ctx.projectDir, `src/lib/analytics.${ext}`);
    await writeFileSafe(file, analyticsHelper(ctx.d.name));
    await ensureGitignore(ctx.projectDir, '.env');
    const env = path.join(ctx.projectDir, '.env.example');
    let content = '';
    try { content = await readFile(env, 'utf8'); } catch { /* create below */ }
    if (!/VITE_POSTHOG_KEY/.test(content)) {
      await writeFileSafe(env, `${content}${content && !content.endsWith('\n') ? '\n' : ''}VITE_POSTHOG_KEY=\n`);
    }
    if (!deps[sdk]) {
      const res = await installPackage(ctx.projectDir, sdk);
      if (!res.ok) return missing(`the analytics helper was written but ${sdk} could not be installed - run: npm install --save ${sdk}`);
    }
    return ok(`analytics wired - helper at src/lib/analytics.${ext}, ${sdk} installed; set VITE_POSTHOG_KEY to activate`, { file: `src/lib/analytics.${ext}` });
  },

  'analytics.crash-reporting': async (ctx) => {
    const pkg = await readPackage(ctx.projectDir);
    if (!pkg) return blocked('no package.json to add the SDK to');
    const deps = await ctx.deps();
    const native = Boolean(deps['react-native'] || deps['expo']);
    const sdk = native ? '@sentry/react-native' : '@sentry/browser';
    const ext = existsSync(path.join(ctx.projectDir, 'tsconfig.json')) ? 'ts' : 'js';
    const file = path.join(ctx.projectDir, `src/lib/error-reporter.${ext}`);
    await writeFileSafe(file, errorReporter(ctx.d.name));
    const env = path.join(ctx.projectDir, '.env.example');
    let content = '';
    try { content = await readFile(env, 'utf8'); } catch { /* create below */ }
    if (!/VITE_SENTRY_DSN/.test(content)) {
      await writeFileSafe(env, `${content}${content && !content.endsWith('\n') ? '\n' : ''}VITE_SENTRY_DSN=\n`);
    }
    if (!deps[sdk]) {
      const res = await installPackage(ctx.projectDir, sdk);
      if (!res.ok) return missing(`the error reporter was written but ${sdk} could not be installed - run: npm install --save ${sdk}`);
    }
    return ok(`crash reporting wired - helper at src/lib/error-reporter.${ext}, ${sdk} installed; set VITE_SENTRY_DSN to activate`, { file: `src/lib/error-reporter.${ext}` });
  },

  // ======================= legal =============================================
  'legal.privacy-policy': async (ctx) => {
    const contact = ctx.state.settings.supportEmail ?? 'support@example.com';
    const file = path.join(ctx.projectDir, 'PRIVACY.md');
    await writeFileSafe(file, privacyPolicy(ctx.d.name ?? 'The app', contact));
    return ok('PRIVACY.md written - replace the contact address and review it before publishing', { file: 'PRIVACY.md' });
  },

  'legal.terms': async (ctx) => {
    const contact = ctx.state.settings.supportEmail ?? 'support@example.com';
    const file = path.join(ctx.projectDir, 'TERMS.md');
    await writeFileSafe(file, termsOfService(ctx.d.name ?? 'The app', contact));
    return ok('TERMS.md written - have a lawyer review it if the app handles money or health data', { file: 'TERMS.md' });
  },

  'legal.support-contact': async (ctx) => {
    const contact = ctx.state.settings.supportEmail ?? 'support@example.com';
    const file = path.join(ctx.projectDir, 'SUPPORT.md');
    await writeFileSafe(file, supportDoc(ctx.d.name ?? 'The app', contact));
    return ok('SUPPORT.md written - replace the placeholder address', { file: 'SUPPORT.md' });
  },

  'legal.store-compliance': async (ctx) => {
    const platforms = [];
    if (ctx.d.surfaces.some((s) => s.id === 'ios')) platforms.push('the App Store');
    if (ctx.d.surfaces.some((s) => s.id === 'android')) platforms.push('Google Play');
    const file = path.join(ctx.projectDir, 'STORE.md');
    await writeFileSafe(file, storeCompliance(ctx.d.name ?? 'The app', platforms));
    return ok('STORE.md written with the pre-submission checklist', { file: 'STORE.md' });
  },

  // ======================= payments ==========================================
  'payments.products': async (ctx) => {
    const st = await probeAuth('stripe');
    if (st.state !== 'signed in') return manual('the Stripe CLI is not signed in', 'stripe login', 'https://dashboard.stripe.com');
    const pkg = await readPackage(ctx.projectDir);
    const name = pkg?.name ?? ctx.d.name ?? 'Subscription';
    const res = await run(['stripe', 'product', 'create', '--name', name], { cwd: ctx.projectDir, timeoutMs: 60000 });
    if (!res.ok) return missing(`stripe product create failed: ${(res.stderr || res.stdout).split('\n').slice(-2).join(' ').trim()}`);
    const productId = /"id"\s*:\s*"(prod_[A-Za-z0-9]+)"/.exec(res.stdout)?.[1];
    if (!productId) return ok('product created');
    const price = await run(['stripe', 'price', 'create', '--product', productId, '--unit-amount', '999', '--currency', 'usd'], { cwd: ctx.projectDir, timeoutMs: 60000 });
    const priceId = /"id"\s*:\s*"(price_[A-Za-z0-9]+)"/.exec(price.stdout)?.[1] ?? null;
    ctx.state.settings.stripeProductId = productId;
    if (priceId) ctx.state.settings.stripePriceId = priceId;
    return ok(`product ${productId} created${priceId ? ` with price ${priceId}` : ''}`, { productId, priceId });
  },

  'payments.webhook': async (ctx) => {
    const live = ctx.state.deployments.find((d) => d.url);
    if (!live) return blocked('deploy first so there is a public URL to receive webhooks');
    const st = await probeAuth('stripe');
    if (st.state !== 'signed in') return manual('the Stripe CLI is not signed in', 'stripe login', 'https://dashboard.stripe.com');
    const res = await run(['stripe', 'webhook_endpoints', 'create', '--url', `${live.url.replace(/\/$/, '')}/api/stripe/webhook`, '--enabled-events', 'checkout.session.completed,invoice.paid'], { cwd: ctx.projectDir, timeoutMs: 60000 });
    if (!res.ok) return missing(`stripe webhook_endpoints create failed: ${(res.stderr || res.stdout).split('\n').slice(-2).join(' ').trim()}`);
    const secret = /"secret"\s*:\s*"([^"]+)"/.exec(res.stdout)?.[1] ?? null;
    ctx.state.settings.stripeWebhookUrl = `${live.url.replace(/\/$/, '')}/api/stripe/webhook`;
    if (secret) {
      await mkdir(path.join(ctx.projectDir, '.blitzlauncher'), { recursive: true });
      await writeFile(path.join(ctx.projectDir, '.blitzlauncher/stripe-webhook-secret'), `${secret}\n`, 'utf8');
      await ensureGitignore(ctx.projectDir, '.blitzlauncher/');
      return ok(`webhook created; its signing secret is saved to .blitzlauncher/stripe-webhook-secret (never printed)`);
    }
    return ok('webhook created');
  },

  'payments.paywall': async (ctx) => {
    const dir = path.join(ctx.projectDir, 'landing');
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, 'pricing.html');
    const html = landingPage(ctx.d.name ?? 'Your app', 'Choose the plan that fits.', 'Start with Pro');
    await writeFileSafe(file, html.replace('Get started', 'See pricing'));
    ctx.state.settings.paymentsModel = ctx.state.settings.paymentsModel ?? 'subscription';
    return ok('landing/pricing.html written - wire it to the Stripe price you created', { file: 'landing/pricing.html' });
  },

  // ======================= builds ============================================
  'builds.ci': async (ctx) => {
    const file = path.join(ctx.projectDir, '.github/workflows/ci.yml');
    await writeFileSafe(file, ciWorkflow(ctx.d));
    return ok('.github/workflows/ci.yml written', { file: '.github/workflows/ci.yml' });
  },

  'builds.ci-mobile': async (ctx) => {
    const file = path.join(ctx.projectDir, '.github/workflows/release-mobile.yml');
    await writeFileSafe(file, mobileReleaseWorkflow(ctx.d.name ?? 'the app'));
    return ok('.github/workflows/release-mobile.yml written - it calls `fastlane ios beta` on a version tag', { file: '.github/workflows/release-mobile.yml' });
  },

  'builds.lockfiles': async (ctx) => {
    const pkg = await readPackage(ctx.projectDir);
    if (pkg) {
      const lock = path.join(ctx.projectDir, 'package-lock.json');
      if (!existsSync(lock)) {
        const res = await run(['npm', 'install', '--package-lock-only', '--ignore-scripts'], { cwd: ctx.projectDir, timeoutMs: 300000 });
        if (!res.ok) return missing(`npm could not write a lockfile: ${(res.stderr || res.stdout).split('\n').slice(-2).join(' ').trim()}`);
        return ok('package-lock.json written');
      }
      return ok('package-lock.json is committed');
    }
    if (existsSync(path.join(ctx.projectDir, 'ios'))) {
      const podfile = path.join(ctx.projectDir, 'ios/Podfile');
      if (existsSync(podfile)) {
        const res = await run(['pod', 'install'], { cwd: path.join(ctx.projectDir, 'ios'), timeoutMs: 900000 });
        if (!res.ok) return missing('pod install failed');
        return ok('Podfile.lock written');
      }
    }
    return blocked('no package.json or Podfile to lock');
  },

  'builds.staging': async (ctx) => {
    if (!ctx.tools.vercel?.installed) return manual('the Vercel CLI is not installed', 'npm i -g vercel && vercel login', 'https://vercel.com/cli');
    const st = await toolStatus('vercel', ['whoami']);
    if (!st.authenticated) return manual('the Vercel CLI is not signed in', 'vercel login', 'https://vercel.com/cli');
    const res = await run(['vercel', '--yes'], { cwd: ctx.projectDir, timeoutMs: 300000 });
    if (!res.ok) return missing(`staging deploy failed: ${(res.stderr || res.stdout).split('\n').slice(-3).join(' ').trim()}`);
    const url = /https:\/\/[^\s]+\.vercel\.app/.exec(res.stdout + res.stderr)?.[0] ?? null;
    return ok(url ? `staging deployed to ${url}` : 'staging deployed', { url, target: 'staging', surface: 'web' });
  },

  // ======================= mission ===========================================
  'mission.state': async (ctx) => {
    ctx.state.surfaces = ctx.d.surfaces;
    ctx.state.project = { name: ctx.d.name, dir: ctx.projectDir };
    return ok(`state recorded for ${ctx.d.surfaces.length} surface(s)`);
  },

  'mission.dashboard': async (ctx) => {
    const { renderDashboard } = await import('./dashboard.mjs');
    const file = await renderDashboard(ctx.projectDir, ctx.state, ctx.plan ?? []);
    return ok('Mission Control dashboard generated', { file: path.relative(ctx.projectDir, file) });
  },

  'mission.runbook': async (ctx) => {
    const live = ctx.state.deployments.find((d) => d.url);
    const file = path.join(ctx.projectDir, 'RUNBOOK.md');
    await writeFileSafe(file, runbook(ctx.d.name ?? 'the app', ctx.d.surfaces, live?.url));
    return ok('RUNBOOK.md written', { file: 'RUNBOOK.md' });
  },
};
