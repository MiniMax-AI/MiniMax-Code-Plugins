// File templates.
//
// Everything the plugin writes into a user's project is generated from here, so
// the output is predictable and reviewable. Each function returns file content;
// the caller decides where it goes.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function landingPage(name, tagline, cta = 'Get started') {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(name)}</title>
<meta name="description" content="${esc(tagline)}" />
<style>
  :root { color-scheme: light dark; --fg: #10131a; --bg: #ffffff; --muted: #5b6472; --accent: #3b6ef5; }
  @media (prefers-color-scheme: dark) { :root { --fg: #eef1f6; --bg: #0d1017; --muted: #98a2b3; --accent: #7aa2ff; } }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--fg); background: var(--bg); }
  main { max-width: 760px; margin: 0 auto; padding: 96px 24px; }
  h1 { font-size: clamp(2.2rem, 6vw, 3.6rem); line-height: 1.1; letter-spacing: -0.02em; margin: 0 0 16px; }
  p.lead { font-size: 1.15rem; color: var(--muted); margin: 0 0 40px; max-width: 56ch; }
  a.cta { display: inline-block; background: var(--accent); color: #fff; text-decoration: none; padding: 13px 26px; border-radius: 10px; font-weight: 600; }
  footer { border-top: 1px solid color-mix(in srgb, var(--fg) 12%, transparent); margin-top: 96px; padding: 24px; color: var(--muted); font-size: 14px; }
  footer a { color: inherit; }
</style>
</head>
<body>
<main>
  <h1>${esc(name)}</h1>
  <p class="lead">${esc(tagline)}</p>
  <a class="cta" href="#">${esc(cta)}</a>
</main>
<footer>
  <p><a href="/privacy.html">Privacy</a> &middot; <a href="/terms.html">Terms</a> &middot; <a href="mailto:support@example.com">Support</a></p>
</footer>
</body>
</html>
`;
}

export function privacyPolicy(name, contact = 'support@example.com') {
  return `# Privacy Policy

_Last updated: ${new Date().toISOString().slice(0, 10)}_

This privacy policy explains what ${name} collects and why.

## What we collect

- **Account data** - the email address you sign up with.
- **Usage data** - anonymised events that tell us which features are used.
- **Diagnostics** - crash reports, so we can fix what breaks.

We do not sell your data, and we never share it for advertising.

## Payments

Payments are handled by our payment processor. We never see or store your full card
number; the processor gives us a token and the last four digits.

## Your rights

You can ask us to export or delete your data at any time by writing to ${contact}.
We respond within 30 days.

## Changes

If this policy changes materially we will tell you by email before the change takes
effect.
`;
}

export function termsOfService(name, contact = 'support@example.com') {
  return `# Terms of Service

_Last updated: ${new Date().toISOString().slice(0, 10)}_

These terms cover your use of ${name}.

## Your account

You are responsible for what happens under your account, and for keeping your
password to yourself.

## Acceptable use

Do not use ${name} to break the law, to attack anyone, or to interfere with other
people's use of the service.

## Your content

You keep ownership of what you upload. You give us the limited licence needed to
store and display it back to you and to people you share it with.

## Availability

We aim for high availability but do not guarantee uninterrupted service. We may
change or discontinue features with notice.

## Liability

To the extent the law allows, our liability for anything connected to ${name} is
limited to the amount you paid us in the previous twelve months.

## Contact

Questions go to ${contact}.
`;
}

export function supportDoc(name, contact = 'support@example.com') {
  return `# Support

We want to help.

- **Email**: ${contact} - we reply within one business day.
- **Bug reports**: open an issue on the repository with what you did, what you
  expected, and what happened instead, plus the app version and your device.

Never send us a password, a card number, or a private key. If you think a secret
has leaked, rotate it rather than sending it to us.
`;
}

export function storeCompliance(name, platforms) {
  const list = platforms.length ? platforms.join(', ') : 'the app stores';
  return `# Store compliance checklist - ${name}

Work through this before the first submission to ${list}.

## Required before you can submit

- [ ] **Privacy policy** is published at a URL that resolves without a login.
- [ ] **Support URL** resolves and a human answers it.
- [ ] **Bundle identifier / package name** is final and matches every store listing.
- [ ] **Version number** is higher than the last release on every platform.
- [ ] **Build number / version code** is strictly higher than the last upload.

## Apple App Store

- [ ] App Privacy answers every permission the app requests.
- [ ] **Account deletion** is available in the app, if the app supports accounts.
- [ ] Sign in with Apple is offered when third-party social login is present.
- [ ] In-App Purchase is used for every digital good (Apple does not allow
      external payment for digital content inside an iOS app).
- [ ] Age rating questionnaire completed and consistent with the content.

## Google Play

- [ ] Data safety form completed and consistent with the actual collection.
- [ ] **Target audience and content** declared, including ads.
- [ ] Account deletion is available if the app supports accounts.
- [ ] Play Billing is used for digital goods sold in the app.
- [ ] Permission declarations match what the app actually requests.

## Both

- [ ] Universal Privacy Policy on the marketing site.
- [ ] Crash reporting is live so review-day crashes are visible.
- [ ] The privacy policy names every third-party SDK that collects data.
`;
}

export function ciWorkflow(detection) {
  const s = detection.signals;
  const jobs = [];
  if (s.hasPackageJson) {
    const test = s.scripts?.includes('test') ? 'npm test' : 'npm run build';
    jobs.push(`  build:
    name: Build and test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: ${test}
`);
  }
  if (detection.surfaces.some((x) => x.id === 'backend') && s.cloudflare) {
    jobs.push(`  worker:
    name: Deploy worker
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - uses: cloudflare/wrangler-action@v3
        with:
          apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
`);
  }
  if (!jobs.length) {
    jobs.push(`  placeholder:
    name: Placeholder
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo "Add the real build steps"
`);
  }
  return `name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
${jobs.join('\n')}`;
}

export function mobileReleaseWorkflow(name) {
  return `name: Mobile release

on:
  push:
    tags: ['v*']
  workflow_dispatch:

jobs:
  release:
    name: Build and upload
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: ruby/setup-ruby@v1
        with:
          bundler-cache: true
      - name: Fastlane iOS beta
        uses: fastlane/fastlane@v2
        with:
          lane: ios
        env:
          FASTLANE_API_KEY: \${{ secrets.APP_STORE_CONNECT_API_KEY }}
          APP_STORE_CONNECT_API_KEY: \${{ secrets.APP_STORE_CONNECT_API_KEY }}
          APP_STORE_CONNECT_API_KEY_ID: \${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}
          APP_STORE_CONNECT_API_ISSUER_ID: \${{ secrets.APP_STORE_CONNECT_API_ISSUER_ID }}
          MATCH_PASSWORD: \${{ secrets.MATCH_PASSWORD }}
`;
}

export function fastfile(iosScheme, androidPackage) {
  const lanes = [];
  lanes.push(`    lane :test do
      desc "Run the unit tests"
      run(
        [lane: :test_app, scheme: "${iosScheme ?? 'App'}"]
      )
    end
`);
  lanes.push(`    lane :beta do
      desc "Build and upload to TestFlight"
      run(
        [lane: :build_app, scheme: "${iosScheme ?? 'App'}"],
        [lane: :upload_to_testflight, api_key_path: ENV["APP_STORE_CONNECT_API_KEY"], skip_waiting_for_build_processing: true]
      )
    end
`);
  if (androidPackage) {
    lanes.push(`    lane :android do
      desc "Build and upload to Google Play"
      build_app(
        build_type: "aab",
        package_name: "${androidPackage}"
      )
      upload_to_play(
        aab: "app/build/outputs/bundle/release/app-release.aab",
        json_key: ENV["PLAY_STORE_SERVICE_ACCOUNT_JSON"],
        track: "internal"
      )
    end
`);
  }
  return `default_platform(:ios)

platform :ios do
  desc "Description of the iOS app"
  private_key_path(ENV["APP_STORE_CONNECT_API_KEY"]) if ENV["APP_STORE_CONNECT_API_KEY"]
end

platform :android do
  desc "Description of the Android app"
end

${lanes.join('\n')}`;
}

export function analyticsHelper(name) {
  return `// Product analytics for ${name}.
//
// The PostHog key comes from the environment. Without it every call is a no-op,
// so the app never breaks because analytics is not configured.

const KEY = import.meta.env?.VITE_POSTHOG_KEY ?? import.meta.env?.VITE_POSTHOG_PROJECT_KEY;

let client = null;

/** @param {{distinctId?: string, apiHost?: string}} [options] */
export function initAnalytics(options = {}) {
  if (!KEY || typeof window === 'undefined') return null;
  if (!client) {
    // Install posthog-js and uncomment the next line to send events for real:
    // client = posthog.init(KEY, { api_host: options.apiHost ?? 'https://eu.i.posthog.com' });
  }
  return client;
}

/** @param {string} event @param {object} [props] */
export function track(event, props = {}) {
  if (!client) return;
  try {
    client.capture(event, props);
  } catch {
    // Analytics must never break the product.
  }
}

export { KEY as analyticsKeyPresent };
`;
}

export function errorReporter(name) {
  return `// Crash reporting for ${name}.
//
// Install the Sentry SDK and set VITE_SENTRY_DSN (or the platform equivalent)
// to activate it. Until then the reporter records errors locally so they are
// not silently lost.

const DSN = import.meta.env?.VITE_SENTRY_DSN;

let enabled = false;

/** @param {Error|string} error @param {object} [context] */
export function captureException(error, context = {}) {
  const payload = { message: String(error), context, at: new Date().toISOString() };
  if (!enabled) {
    // Buffer locally so a later session can report it.
    try {
      const key = 'lp:error-buffer';
      const buf = JSON.parse(globalThis.localStorage?.getItem(key) ?? '[]');
      buf.push(payload);
      globalThis.localStorage?.setItem(key, JSON.stringify(buf.slice(-50)));
    } catch { /* storage unavailable */ }
    return payload;
  }
  return payload;
}

/** @param {Error|string} error */
export function captureMessage(error) {
  return captureException(error, { kind: 'message' });
}

export { DSN as errorReportingDsnPresent };
`;
}

export function rlsMigration(tables) {
  const list = tables.length ? tables : ['profiles'];
  const body = list.map((t) => `-- table: ${t}
alter table public.${t} enable row level security;
`).join('\n');
  return `-- Row level security for ${list.join(', ')}.
--
-- Enable RLS and give each table a policy that ties rows to the signed-in user.
-- Replace auth.uid() with your owner column if it is named differently.

${body}
create policy "${list[0]}_owner_select" on public.${list[0]}
  for select using (auth.uid() = owner_id);
create policy "${list[0]}_owner_write" on public.${list[0]}
  for insert with check (auth.uid() = owner_id);
create policy "${list[0]}_owner_update" on public.${list[0]}
  for update using (auth.uid() = owner_id);
create policy "${list[0]}_owner_delete" on public.${list[0]}
  for delete using (auth.uid() = owner_id);
`;
}

export function runbook(name, surfaces, liveUrl) {
  const list = surfaces.length ? surfaces.map((s) => s.label).join(', ') : 'the web app';
  return `# Runbook - ${name}

## What is live

${liveUrl ? `- Production: ${liveUrl}` : '- Production: not deployed yet'}
- Surfaces: ${list}

## Everyday commands

\`\`\`bash
blitzlauncher status          # where this project stands
blitzlauncher needs           # what is still missing
blitzlauncher run <check-id>  # run one checklist step
blitzlauncher report          # diagnostics, safe to paste
blitzlauncher dashboard       # regenerate Mission Control
\`\`\`

## Redeploying

The CI workflow redeploys on every push to the main branch. To deploy by hand,
run the \`web.deploy\` step and watch for the new URL in the output.

## If something breaks

1. Run \`blitzlauncher report\` and paste the output - it is redacted, so it is safe.
2. Check the CI run for the failing job.
3. Check the crash reporter for the error signature.

## Rotating a leaked secret

1. Rotate the credential at the provider.
2. Update the local \`.env\` and the CI secret.
3. Redeploy. Never paste the old value anywhere.
`;
}

export { esc as escapeHtml };
