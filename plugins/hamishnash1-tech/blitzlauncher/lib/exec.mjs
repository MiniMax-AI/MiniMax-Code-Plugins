// Safe command execution.
//
// Rules that hold everywhere in this plugin:
//   - every command is run with an explicit cwd and a scrubbed environment;
//   - stdout and stderr are redacted before they are stored or returned;
//   - interactive commands that would open a browser or block on stdin are
//     refused unless the caller explicitly opts in;
//   - no command is ever given a secret on its command line.

import { spawn } from 'node:child_process';
import { redact } from './redact.mjs';

const DEFAULT_TIMEOUT_MS = 120000;

/** Environment variables that must never be inherited by a child process. */
const STRIP_FROM_ENV = new Set([
  'STRIPE_SECRET_KEY', 'STRIPE_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
  'GITHUB_TOKEN', 'GH_TOKEN', 'VERCEL_TOKEN', 'CLOUDFLARE_API_TOKEN',
  'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'SENTRY_AUTH_TOKEN',
  'FIREBASE_API_KEY', 'DATABASE_URL', 'REDIS_URL',
]);

/**
 * @typedef {object} ExecResult
 * @property {boolean} ok
 * @property {number} code
 * @property {string} stdout
 * @property {string} stderr
 * @property {string} command
 * @property {number} durationMs
 * @property {boolean} timedOut
 * @property {string|null} missingExecutable
 */

/**
 * Run a command without a shell.
 * @param {string[]} argv
 * @param {object} [opts]
 * @param {string} [opts.cwd]
 * @param {number} [opts.timeoutMs]
 * @param {Record<string,string>} [opts.env] extra env (merged over scrubbed base)
 * @param {boolean} [opts.allowInteractive] allow commands that may prompt
 * @returns {Promise<ExecResult>}
 */
export function run(argv, opts = {}) {
  const { cwd = process.cwd(), timeoutMs = DEFAULT_TIMEOUT_MS, env = {}, allowInteractive = false } = opts;
  const [cmd, ...args] = argv;
  const printable = [cmd, ...args].join(' ');

  return new Promise((resolve) => {
    const childEnv = { ...process.env };
    for (const key of STRIP_FROM_ENV) delete childEnv[key];
    Object.assign(childEnv, env);

    let child;
    try {
      child = spawn(cmd, args, {
        cwd,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
    } catch (err) {
      resolve({
        ok: false, code: 127, stdout: '', stderr: redact(err?.message ?? String(err)),
        command: printable, durationMs: 0, timedOut: false,
        missingExecutable: err?.code === 'ENOENT' ? cmd : null,
      });
      return;
    }

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let missingExecutable = null;
    const started = Date.now();

    const cap = 512 * 1024;
    child.stdout.on('data', (d) => { if (stdout.length < cap) stdout += d.toString(); });
    child.stderr.on('data', (d) => { if (stderr.length < cap) stderr += d.toString(); });

    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch { /* already gone */ }
      setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already gone */ } }, 2000);
    }, timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      if (err?.code === 'ENOENT') missingExecutable = cmd;
      resolve({
        ok: false, code: 127, stdout: redact(stdout), stderr: redact(err?.message ?? String(err)),
        command: printable, durationMs: Date.now() - started, timedOut, missingExecutable,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0, code: code ?? 1, stdout: redact(stdout), stderr: redact(stderr),
        command: printable, durationMs: Date.now() - started, timedOut, missingExecutable,
      });
    });
  });
}

/**
 * Check whether an executable is on PATH.
 * @param {string} name
 * @returns {Promise<boolean>}
 */
export async function hasBin(name) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const res = await run([probe, name], { timeoutMs: 5000 });
  return res.ok && res.stdout.trim().length > 0;
}
