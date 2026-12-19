// Per-tool authentication probes.
//
// "Installed" and "ready to use" are different questions, and each CLI answers
// them differently. Each probe returns a truthful label and NEVER prints a
// credential - only whether one is present.

import { run, hasBin } from './exec.mjs';

const NOT_SIGNED_IN = [
  /no existing credentials/i,
  /not (logged ?in|authenticated|authorized)/i,
  /login required/i,
  /please (run\s+[`'"]?\w* ?)?(log ?in|login|authenticate)/i,
  /you are not authenticated/i,
  /unauthorized/i,
  /api[_ ]?key (is )?(missing|not set|required)/i,
  /no api key/i,
  /run [`'"]?\w+ login/i,
];

/**
 * @typedef {object} AuthResult
 * @property {boolean} installed
 * @property {'ready'|'signed in'|'not signed in'} state
 * @property {string} detail
 */

/**
 * Probe one tool.
 * @param {string} name
 * @returns {Promise<AuthResult>}
 */
export async function probeAuth(name) {
  const installed = await hasBin(name);
  if (!installed) return { installed: false, state: 'not signed in', detail: 'not installed' };

  switch (name) {
    case 'xcodebuild': {
      const res = await run(['xcodebuild', '-version'], { timeoutMs: 20000 });
      return { installed: true, state: res.ok ? 'ready' : 'not signed in', detail: res.ok ? res.stdout.split('\n')[0].trim() : 'xcodebuild is not usable' };
    }
    case 'fastlane': {
      const res = await run(['fastlane', '--version'], { timeoutMs: 30000 });
      return { installed: true, state: res.ok ? 'ready' : 'not signed in', detail: res.ok ? 'fastlane is usable' : 'fastlane is not usable' };
    }
    case 'stripe': {
      // `stripe config --list` succeeds even with no key, so look for the key
      // itself and report only whether it is there.
      const res = await run(['stripe', 'config', '--list'], { timeoutMs: 15000 });
      const configured = /api_key\s*=\s*'([^']+)'/.exec(res.stdout)?.[1] ?? '';
      if (configured && !configured.startsWith('sk_test_XXXX')) {
        return { installed: true, state: 'signed in', detail: 'a Stripe API key is configured' };
      }
      return { installed: true, state: 'not signed in', detail: 'no Stripe API key - run: stripe login' };
    }
    default: {
      const known = {
        vercel: ['whoami'],
        wrangler: ['whoami'],
        gh: ['auth', 'status'],
        firebase: ['projects:list'],
        netlify: ['status'],
        supabase: ['projects', 'list'],
      };
      if (!known[name]) {
        // A tool with no sign-in concept is simply ready when it runs.
        const res = await run([name, '--version'], { timeoutMs: 20000 });
        return { installed: true, state: res.ok ? 'ready' : 'not signed in', detail: res.ok ? `${name} is usable` : `${name} is not usable` };
      }
      const res = await run([name, ...known[name]], { timeoutMs: 25000 });
      const combined = `${res.stdout}\n${res.stderr}`;
      if (NOT_SIGNED_IN.some((re) => re.test(combined))) {
        return { installed: true, state: 'not signed in', detail: `${name} needs sign-in` };
      }
      if (!res.ok) {
        return { installed: true, state: 'not signed in', detail: `${name} returned an error` };
      }
      return { installed: true, state: 'signed in', detail: `${name} responded` };
    }
  }
}

/**
 * Probe every tool in a list.
 * @param {string[]} names
 * @returns {Promise<Record<string, AuthResult>>}
 */
export async function probeAll(names) {
  const out = {};
  for (const name of names) {
    out[name] = await probeAuth(name);
  }
  return out;
}
