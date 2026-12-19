// The checklist.
//
// Eight areas, ~45 items. Every item knows how to answer one question about
// the project, and every item that CAN be fixed by the agent also knows how.
//
// Status vocabulary:
//   done    - satisfied
//   missing - not satisfied, and the agent can fix it
//   manual  - needs a human: money, a legal agreement, KYC, or a store review
//   blocked - a precondition is missing (wrong surface, no account yet)
//   unknown - could not be determined from here
//
// `how` is the exact command or instruction. The agent follows it verbatim.

import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { run } from './exec.mjs';
import { probeAuth } from './toolauth.mjs';
import { secretKeyNames, findSecrets } from './redact.mjs';

const ALL = ['web', 'static', 'ios', 'android', 'macos', 'backend'];
const has = (d, id) => d.surfaces.some((s) => s.id === id);
const any = (d, ids) => ids.some((id) => has(d, id));

async function gitTracked(projectDir, pattern) {
  const res = await run(['git', 'ls-files', '--', pattern], { cwd: projectDir, timeoutMs: 10000 });
  if (!res.ok && res.missingExecutable) return { ok: false, files: [] };
  const files = res.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  return { ok: true, files };
}

async function firstExisting(projectDir, names) {
  for (const n of names) {
    if (existsSync(path.join(projectDir, n))) return n;
  }
  return null;
}

/** @type {Array<object>} */
export const CHECKS = [
  // ======================= AREA: web =========================================
  {
    id: 'web.hosting-target',
    area: 'web',
    title: 'A hosting target is configured',
    surfaces: ['web', 'static', 'backend'],
    async probe(ctx) {
      const t = ctx.d.signals;
      const found = t.vercel ? 'vercel.json' : t.netlify ? 'netlify.toml' : t.cloudflare ? 'wrangler.toml' : t.firefly ? 'firebase.json' : t.fly ? 'fly.toml' : t.railway ? 'railway.json' : t.render ? 'render.yaml' : null;
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'no host config found', how: 'blitzlauncher run web.hosting-target' };
    },
  },
  {
    id: 'web.live-url',
    area: 'web',
    title: 'A production URL is live',
    surfaces: ['web', 'static', 'backend'],
    async probe(ctx) {
      const live = ctx.state.deployments.find((d) => d.url);
      if (live) return { status: 'done', detail: live.url };
      return { status: 'missing', detail: 'never deployed', how: 'blitzlauncher run web.live-url' };
    },
  },
  {
    id: 'web.https',
    area: 'web',
    title: 'The live URL is served over HTTPS',
    surfaces: ['web', 'static', 'backend'],
    async probe(ctx) {
      const live = ctx.state.deployments.find((d) => d.url);
      if (!live) return { status: 'blocked', detail: 'nothing deployed yet' };
      if (live.url.startsWith('https://')) return { status: 'done', detail: 'https' };
      return { status: 'missing', detail: 'live URL is not https', how: 'blitzlauncher run web.custom-domain' };
    },
  },
  {
    id: 'web.landing-page',
    area: 'web',
    title: 'There is a landing page',
    surfaces: ['web', 'static'],
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['landing/index.html', 'public/landing.html', 'marketing/index.html', 'site/index.html']);
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'no landing page', how: 'blitzlauncher run web.landing-page' };
    },
  },
  {
    id: 'web.custom-domain',
    area: 'web',
    title: 'A custom domain is attached',
    surfaces: ['web', 'static'],
    async probe(ctx) {
      const live = ctx.state.deployments.find((d) => d.url);
      const custom = ctx.state.deployments.find((d) => d.customDomain);
      if (custom) return { status: 'done', detail: custom.url ?? custom.customDomain };
      if (!live) return { status: 'blocked', detail: 'deploy first' };
      return { status: 'manual', detail: 'needs a domain you own and a DNS change', how: 'add the domain to the host, then point a CNAME/A record at it' };
    },
  },

  // ======================= AREA: stores =======================================
  {
    id: 'stores.ios-builds',
    area: 'stores',
    title: 'The iOS project builds',
    surfaces: ['ios'],
    // Only a real build answers this, so the probe cannot be authoritative.
    probeIsAuthoritative: false,
    async probe(ctx) {
      const hasProject = ctx.d.surfaces.some((s) => s.id === 'ios');
      if (!hasProject) return { status: 'blocked', detail: 'no iOS surface' };
      return { status: 'unknown', detail: 'not built yet', how: 'blitzlauncher run stores.ios-builds' };
    },
  },
  {
    id: 'stores.ios-signing',
    area: 'stores',
    title: 'iOS signing identity is available',
    surfaces: ['ios'],
    async probe(ctx) {
      if (!ctx.tools.xcodebuild?.installed) return { status: 'blocked', detail: 'Xcode is not installed' };
      const res = await run(['security', 'find-identity', '-v', '-p', 'codesigning'], { cwd: ctx.projectDir, timeoutMs: 20000 });
      const count = (res.stdout.match(/[0-9A-F]{40}/g) ?? []).length;
      if (count > 0) return { status: 'done', detail: `${count} signing identity available` };
      return { status: 'manual', detail: 'no codesigning identity - enroll in the Apple Developer Program', how: 'https://developer.apple.com/programs/enroll/' };
    },
  },
  {
    id: 'stores.ios-testflight',
    area: 'stores',
    title: 'A build reached TestFlight',
    surfaces: ['ios'],
    async probe(ctx) {
      const rec = ctx.state.deployments.find((d) => d.surface === 'ios' && d.target === 'testflight');
      if (rec) return { status: 'done', detail: rec.detail ?? 'uploaded' };
      if (!ctx.tools.xcodebuild?.installed) return { status: 'blocked', detail: 'Xcode is not installed' };
      return { status: 'missing', detail: 'no TestFlight upload recorded', how: 'blitzlauncher run stores.ios-testflight' };
    },
  },
  {
    id: 'stores.ios-appstore',
    area: 'stores',
    title: 'The iOS app is in the App Store',
    surfaces: ['ios'],
    async probe(ctx) {
      const rec = ctx.state.deployments.find((d) => d.surface === 'ios' && d.target === 'appstore');
      if (rec) return { status: 'done', detail: rec.detail ?? 'submitted' };
      return { status: 'manual', detail: 'Apple reviews every app - prepare the build, then submit', how: 'blitzlauncher run stores.ios-appstore' };
    },
  },
  {
    id: 'stores.android-builds',
    area: 'stores',
    title: 'The Android project builds',
    surfaces: ['android'],
    async probe(ctx) {
      const gradlew = existsSync(path.join(ctx.projectDir, 'android/gradlew')) || existsSync(path.join(ctx.projectDir, 'gradlew'));
      if (!gradlew) return { status: 'unknown', detail: 'no Gradle wrapper found', how: 'blitzlauncher run stores.android-builds' };
      return { status: 'done', detail: 'Gradle wrapper present', how: 'blitzlauncher run stores.android-builds' };
    },
  },
  {
    id: 'stores.android-signing',
    area: 'stores',
    title: 'An Android upload key exists',
    surfaces: ['android'],
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['android/app/upload-keystore.jks', 'android/keystore.jks', 'keystore.jks']);
      if (found) return { status: 'done', detail: found };
      return { status: 'manual', detail: 'no upload keystore - generate one and keep it out of git', how: 'keytool -genkeypair -v -keystore android/app/upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload' };
    },
  },
  {
    id: 'stores.android-play',
    area: 'stores',
    title: 'The Android app is on Google Play',
    surfaces: ['android'],
    async probe(ctx) {
      const rec = ctx.state.deployments.find((d) => d.surface === 'android' && (d.target === 'play' || d.target === 'play-internal'));
      if (rec) return { status: 'done', detail: rec.detail ?? rec.target };
      return { status: 'manual', detail: 'needs a Play Console account ($25 once) and a service account key', how: 'blitzlauncher run stores.android-play' };
    },
  },
  {
    id: 'stores.firebase-distribution',
    area: 'stores',
    title: 'An alternative Android channel is wired',
    surfaces: ['android'],
    async probe(ctx) {
      if (ctx.d.signals.firebase) return { status: 'done', detail: 'firebase.json' };
      return { status: 'missing', detail: 'no Firebase App Distribution', how: 'blitzlauncher run stores.firebase-distribution' };
    },
  },
  {
    id: 'stores.macos-dmg',
    area: 'stores',
    title: 'A signed, notarised macOS download exists',
    surfaces: ['macos'],
    async probe(ctx) {
      const rec = ctx.state.deployments.find((d) => d.surface === 'macos');
      if (rec) return { status: 'done', detail: rec.url ?? rec.detail ?? 'built' };
      if (!ctx.tools.xcodebuild?.installed) return { status: 'blocked', detail: 'Xcode is not installed' };
      return { status: 'missing', detail: 'no DMG built', how: 'blitzlauncher run stores.macos-dmg' };
    },
  },

  // ======================= AREA: security =====================================
  {
    id: 'security.no-committed-env',
    area: 'security',
    title: 'No .env file is committed to git',
    surfaces: ALL,
    async probe(ctx) {
      const res = await gitTracked(ctx.projectDir, '.env*');
      if (!res.ok) return { status: 'unknown', detail: 'not a git repository' };
      const bad = res.files.filter((f) => !/\.example$|\.sample$|\.template$/.test(f));
      if (bad.length === 0) return { status: 'done', detail: 'no .env tracked' };
      return { status: 'missing', detail: `${bad.length} .env file(s) tracked: ${bad.join(', ')}`, how: 'blitzlauncher run security.no-committed-env' };
    },
  },
  {
    id: 'security.env-example',
    area: 'security',
    title: 'A .env.example documents the required keys',
    surfaces: ALL,
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['.env.example', '.env.sample', 'env.example']);
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'no .env.example', how: 'blitzlauncher run security.env-example' };
    },
  },
  {
    id: 'security.no-hardcoded-secrets',
    area: 'security',
    title: 'No credential is hard-coded in tracked files',
    surfaces: ALL,
    async probe(ctx) {
      const patterns = [
        '*.js', '*.jsx', '*.ts', '*.tsx', '*.mjs', '*.cjs', '*.vue', '*.svelte',
        '*.py', '*.rb', '*.go', '*.java', '*.kt', '*.swift', '*.php', '*.cs',
        '*.json', '*.yml', '*.yaml', '*.toml', '*.env', '.env*', '*.sh',
      ];
      const res = await run(['git', 'ls-files', '--', ...patterns], { cwd: ctx.projectDir, timeoutMs: 20000 });
      if (!res.ok) return { status: 'unknown', detail: 'not a git repository' };
      const skip = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Podfile\.lock|Package\.resolved|go\.sum|Cargo\.lock)$/i;
      const files = res.stdout.split('\n').map((s) => s.trim()).filter(Boolean).filter((f) => !skip.test(f)).slice(0, 500);
      const hits = [];
      for (const f of files) {
        let text = '';
        try { text = await readFile(path.join(ctx.projectDir, f), 'utf8'); } catch { continue; }
        const found = findSecrets(text);
        if (found.length) {
          hits.push(`${f} (${found.map((x) => `${x.name} - ${x.kind}`).join(', ')})`);
        }
      }
      if (hits.length === 0) return { status: 'done', detail: 'no credential-shaped content found in tracked files' };
      return { status: 'missing', detail: `possible hard-coded credential(s) in ${hits.length} file(s): ${hits.slice(0, 5).join('; ')} - the file and the key name only, never the value`, how: 'move each value into an environment variable, then rotate the credential' };
    },
  },
  {
    id: 'security.database-rules',
    area: 'security',
    title: 'The database has row-level security',
    surfaces: ['backend', 'web'],
    async probe(ctx) {
      if (!ctx.d.signals.supabase) return { status: 'blocked', detail: 'no Supabase project detected' };
      const migrations = ctx.d.signals.supabaseDir === false ? null : null;
      const found = await firstExisting(ctx.projectDir, ['supabase/migrations']);
      if (!found) return { status: 'missing', detail: 'no migrations directory', how: 'blitzlauncher run security.database-rules' };
      return { status: 'unknown', detail: 'migrations exist - review them for RLS policies' };
    },
  },
  {
    id: 'security.dependency-audit',
    area: 'security',
    title: 'Dependencies pass an audit',
    surfaces: ['web', 'backend'],
    // The audit needs the network, so it runs as a step instead of a probe.
    probeIsAuthoritative: false,
    async probe(ctx) {
      if (!ctx.d.signals.hasPackageJson) return { status: 'blocked', detail: 'no package.json' };
      return { status: 'unknown', detail: 'not audited yet', how: 'blitzlauncher run security.dependency-audit' };
    },
  },

  // ======================= AREA: analytics ====================================
  {
    id: 'analytics.product-analytics',
    area: 'analytics',
    title: 'Product analytics is wired',
    surfaces: ['web', 'ios', 'android'],
    async probe(ctx) {
      const deps = await ctx.deps();
      if (deps['posthog-js'] || deps['posthog-react-native'] || deps['@sentry/react-native']) {
        if (deps['posthog-js'] || deps['posthog-react-native']) return { status: 'done', detail: 'PostHog dependency present' };
      }
      if (deps['@sentry/react-native'] || deps['@sentry/nextjs']) return { status: 'done', detail: 'Sentry dependency present' };
      return { status: 'missing', detail: 'no analytics SDK', how: 'blitzlauncher run analytics.product-analytics' };
    },
  },
  {
    id: 'analytics.crash-reporting',
    area: 'analytics',
    title: 'Crash reporting is wired',
    surfaces: ['web', 'ios', 'android'],
    async probe(ctx) {
      const deps = await ctx.deps();
      if (deps['@sentry/nextjs'] || deps['@sentry/react-native'] || deps['@sentry/node'] || deps['@sentry/browser']) {
        return { status: 'done', detail: 'Sentry dependency present' };
      }
      return { status: 'missing', detail: 'no crash reporter', how: 'blitzlauncher run analytics.crash-reporting' };
    },
  },
  {
    id: 'analytics.uptime',
    area: 'analytics',
    title: 'Something watches the live URL',
    surfaces: ['web', 'static', 'backend'],
    async probe(ctx) {
      const live = ctx.state.deployments.find((d) => d.url);
      if (!live) return { status: 'blocked', detail: 'nothing deployed yet' };
      if (ctx.state.settings.uptimeMonitor) return { status: 'done', detail: ctx.state.settings.uptimeMonitor };
      return { status: 'manual', detail: 'add a free uptime monitor on the live URL', how: 'https://uptimerobot.com - add the production URL' };
    },
  },

  // ======================= AREA: legal ========================================
  {
    id: 'legal.privacy-policy',
    area: 'legal',
    title: 'A privacy policy exists',
    surfaces: ALL,
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['PRIVACY.md', 'privacy.md', 'PRIVACY.mdx', 'legal/privacy.md', 'public/privacy.html']);
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'no privacy policy', how: 'blitzlauncher run legal.privacy-policy' };
    },
  },
  {
    id: 'legal.terms',
    area: 'legal',
    title: 'Terms of service exist',
    surfaces: ALL,
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['TERMS.md', 'terms.md', 'TERMS.mdx', 'legal/terms.md', 'public/terms.html']);
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'no terms of service', how: 'blitzlauncher run legal.terms' };
    },
  },
  {
    id: 'legal.support-contact',
    area: 'legal',
    title: 'A support contact is published',
    surfaces: ALL,
    async probe(ctx) {
      const candidates = ['SUPPORT.md', 'support.md', 'README.md'];
      for (const c of candidates) {
        const p = path.join(ctx.projectDir, c);
        if (existsSync(p)) {
          const text = await readFile(p, 'utf8');
          if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text) || /support/i.test(text)) return { status: 'done', detail: c };
        }
      }
      return { status: 'missing', detail: 'no support contact', how: 'blitzlauncher run legal.support-contact' };
    },
  },
  {
    id: 'legal.store-compliance',
    area: 'legal',
    title: 'Store compliance notes exist',
    surfaces: ['ios', 'android'],
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['STORE.md', 'store-compliance.md', 'docs/store-compliance.md']);
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'no store compliance checklist', how: 'blitzlauncher run legal.store-compliance' };
    },
  },

  // ======================= AREA: payments =====================================
  {
    id: 'payments.account',
    area: 'payments',
    title: 'A Stripe account exists',
    surfaces: ALL,
    async probe(ctx) {
      if (!ctx.tools.stripe?.installed) return { status: 'blocked', detail: 'Stripe CLI not installed' };
      const st = await probeAuth('stripe');
      if (st.state === 'signed in') return { status: 'done', detail: 'a Stripe API key is configured' };
      return { status: 'manual', detail: 'a Stripe account is a KYC-checked legal entity - only a human can create it', how: 'https://dashboard.stripe.com/register and then run: stripe login' };
    },
  },
  {
    id: 'payments.products',
    area: 'payments',
    title: 'Products and prices are defined',
    surfaces: ALL,
    async probe(ctx) {
      if (!ctx.tools.stripe?.installed) return { status: 'blocked', detail: 'Stripe CLI not installed' };
      const st = await probeAuth('stripe');
      if (st.state !== 'signed in') return { status: 'blocked', detail: 'Stripe CLI not signed in' };
      const res = await run(['stripe', 'product', 'list', '--limit', '20'], { cwd: ctx.projectDir, timeoutMs: 30000 });
      if (res.ok && /"data"\s*:\s*\[\s*\{/.test(res.stdout)) return { status: 'done', detail: 'products exist' };
      return { status: 'missing', detail: 'no products yet', how: 'blitzlauncher run payments.products' };
    },
  },
  {
    id: 'payments.webhook',
    area: 'payments',
    title: 'A webhook endpoint is configured',
    surfaces: ALL,
    async probe(ctx) {
      if (ctx.state.settings.stripeWebhookUrl) return { status: 'done', detail: ctx.state.settings.stripeWebhookUrl };
      return { status: 'missing', detail: 'no webhook registered', how: 'blitzlauncher run payments.webhook' };
    },
  },
  {
    id: 'payments.ios-in-app-purchase',
    area: 'payments',
    title: 'iOS uses In-App Purchase for digital goods',
    surfaces: ['ios'],
    async probe(ctx) {
      const deps = await ctx.deps();
      if (deps['react-native-iap'] || deps['@expo/in-app-purchases'] || deps['purchases-ios'] || deps['react-native-purchases']) {
        return { status: 'done', detail: 'IAP library present' };
      }
      if (ctx.state.settings.paymentsModel === 'one-off') return { status: 'done', detail: 'no digital goods sold on iOS' };
      return { status: 'manual', detail: 'Apple requires IAP for digital goods - use RevenueCat or StoreKit', how: 'https://www.revenuecat.com/docs/getting-started' };
    },
  },
  {
    id: 'payments.paywall',
    area: 'payments',
    title: 'A paywall exists in the product',
    surfaces: ['web', 'ios', 'android'],
    async probe(ctx) {
      const deps = await ctx.deps();
      if (deps['@clerk/stripe'] || deps['@paddle/paddle-js'] || deps['@lemonsqueezy/lemonsqueezy.js']) return { status: 'done', detail: 'billing library present' };
      const found = await firstExisting(ctx.projectDir, ['src/app/(pricing)', 'app/pricing', 'src/pages/pricing', 'app/paywall', 'src/paywall']);
      if (found) return { status: 'done', detail: found };
      if (!ctx.state.settings.paymentsModel) return { status: 'blocked', detail: 'decide whether this app charges at all' };
      return { status: 'missing', detail: 'no paywall surface', how: 'blitzlauncher run payments.paywall' };
    },
  },

  // ======================= AREA: builds =======================================
  {
    id: 'builds.ci',
    area: 'builds',
    title: 'CI runs on every push',
    surfaces: ALL,
    async probe(ctx) {
      const workflows = ctx.d.signals.ci ?? [];
      if (workflows.length === 0) return { status: 'missing', detail: 'no GitHub Actions workflow', how: 'blitzlauncher run builds.ci' };
      return { status: 'done', detail: workflows.join(', ') };
    },
  },
  {
    id: 'builds.ci-mobile',
    area: 'builds',
    title: 'CI builds the mobile artifacts',
    surfaces: ['ios', 'android'],
    async probe(ctx) {
      const workflows = ctx.d.signals.ci ?? [];
      const mobile = workflows.filter((w) => /ios|android|mobile|fastlane|testflight|build\.yml|release\.yml/i.test(w));
      if (mobile.length) return { status: 'done', detail: mobile.join(', ') };
      return { status: 'missing', detail: 'no mobile build workflow', how: 'blitzlauncher run builds.ci-mobile' };
    },
  },
  {
    id: 'builds.lockfiles',
    area: 'builds',
    title: 'Dependency versions are pinned',
    surfaces: ['web', 'backend', 'ios', 'android'],
    async probe(ctx) {
      const locks = ctx.d.signals.lockfiles ?? [];
      if (locks.length) return { status: 'done', detail: locks.join(', ') };
      return { status: 'missing', detail: 'no lockfile', how: 'blitzlauncher run builds.lockfiles' };
    },
  },
  {
    id: 'builds.staging',
    area: 'builds',
    title: 'There is a staging environment',
    surfaces: ['web', 'static', 'backend'],
    async probe(ctx) {
      if (ctx.state.deployments.some((d) => d.target === 'staging')) return { status: 'done', detail: 'staging deployed' };
      return { status: 'missing', detail: 'no staging deployment', how: 'blitzlauncher run builds.staging' };
    },
  },

  // ======================= AREA: mission ======================================
  {
    id: 'mission.state',
    area: 'mission',
    title: 'Blitzlauncher state is recorded for this project',
    surfaces: ALL,
    async probe(ctx) {
      if (ctx.state.checks && Object.keys(ctx.state.checks).length) return { status: 'done', detail: `${Object.keys(ctx.state.checks).length} checks recorded` };
      return { status: 'missing', detail: 'no state yet', how: 'blitzlauncher run mission.state' };
    },
  },
  {
    id: 'mission.dashboard',
    area: 'mission',
    title: 'Mission Control dashboard is generated',
    surfaces: ALL,
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['.blitzlauncher/dashboard.html']);
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'dashboard not generated', how: 'blitzlauncher run mission.dashboard' };
    },
  },
  {
    id: 'mission.runbook',
    area: 'mission',
    title: 'A runbook exists for the owner',
    surfaces: ALL,
    async probe(ctx) {
      const found = await firstExisting(ctx.projectDir, ['.blitzlauncher/STATUS.md', 'RUNBOOK.md', 'docs/runbook.md']);
      if (found) return { status: 'done', detail: found };
      return { status: 'missing', detail: 'no runbook', how: 'blitzlauncher run mission.runbook' };
    },
  },
  {
    id: 'mission.database-backup',
    area: 'mission',
    title: 'The database is backed up',
    surfaces: ['backend', 'web'],
    async probe(ctx) {
      if (!ctx.d.signals.supabase) return { status: 'blocked', detail: 'no database detected' };
      return { status: 'manual', detail: 'enable a daily managed backup on the database provider', how: 'Supabase: Dashboard > Database > Backups > enable daily' };
    },
  },
];

/**
 * Filter the checklist down to the items that apply to the detected surfaces.
 * @param {object} detection
 */
export function applicableChecks(detection) {
  const surfaces = detection.surfaces.map((s) => s.id);
  if (!surfaces.length) return [];
  return CHECKS.filter((c) => c.surfaces.some((s) => surfaces.includes(s)));
}

export { ALL as ALL_SURFACES };
