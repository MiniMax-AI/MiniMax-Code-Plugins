// Secret redaction. Nothing that looks like a credential may leave this process.
//
// The rule the whole plugin is built on: name the FILE and the KEY, never the VALUE.
// This module is the single choke point that enforces it, and every piece of text
// that will be shown to a human or a model passes through here first.

const RULES = [
  // Private key blocks (whole PEM body).
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, to: '[REDACTED PRIVATE KEY]' },

  // Provider-shaped credentials.
  { re: /\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}/g, to: '[REDACTED STRIPE_KEY]' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{16,}/g, to: '[REDACTED GITHUB_TOKEN]' },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g, to: '[REDACTED GITHUB_TOKEN]' },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, to: '[REDACTED AWS_KEY]' },
  { re: /\bASIA[0-9A-Z]{16}\b/g, to: '[REDACTED AWS_KEY]' },
  { re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, to: '[REDACTED API_KEY]' },
  { re: /\bsk-[A-Za-z0-9]{32,}/g, to: '[REDACTED API_KEY]' },
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/g, to: '[REDACTED GOOGLE_KEY]' },
  { re: /\bghp_[A-Za-z0-9]{36}\b/g, to: '[REDACTED GITHUB_TOKEN]' },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, to: '[REDACTED SLACK_TOKEN]' },
  { re: /\bsbp_[A-Za-z0-9]{20,}/g, to: '[REDACTED SUPABASE_TOKEN]' },
  { re: /\bglpat-[A-Za-z0-9_-]{16,}/g, to: '[REDACTED GITLAB_TOKEN]' },
  { re: /\bnpm_[A-Za-z0-9]{30,}/g, to: '[REDACTED NPM_TOKEN]' },
  { re: /\bey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, to: '[REDACTED JWT]' },

  // Connection strings carrying an inline password.
  { re: /(\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp)\b:\/\/[^\s:@/]+:)([^\s@/]+)(@)/gi, to: '$1[REDACTED]$3' },

  // KEY=value style assignments. The key name is kept; the value goes.
  // The value must start with a word character, so an already-redacted
  // "[REDACTED]" is never redacted twice.
  {
    re: /((?:^|[\s,{])(?:[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|PWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL|APP_?KEY|CLIENT_?SECRET|AUTH)[A-Z0-9_]*)\s*[:=]\s*)("?)([A-Za-z0-9][^\s"',;}]*)(\2)/g,
    to: "$1$2[REDACTED]$4",
  },
  {
    // Lowercase, inline assignments. The value must look credential-ish -
    // at least six characters with a digit - so that prose like
    // "token: GitHub token" is not mangled.
    re: /((?:"|')?(?:secret|token|password|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|credential|client[_-]?secret|auth[_-]?token)(?:"|')?\s*[:=]\s*)("?)((?=[^\s"',;}]*[0-9])[A-Za-z0-9][^\s"',;}]{5,})(\2)/gi,
    to: "$1$2[REDACTED]$4",
  },

  // Bearer / Basic headers.
  { re: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, to: '$1 [REDACTED]' },
];

// Environment-variable names whose value must never be shown.
export const SECRET_ENV_NAMES = new Set([
  'STRIPE_SECRET_KEY', 'STRIPE_API_KEY', 'STRIPE_WEBHOOK_SECRET',
  'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD',
  'GITHUB_TOKEN', 'GH_TOKEN', 'VERCEL_TOKEN', 'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_API_KEY', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN',
  'SENTRY_AUTH_TOKEN', 'SENTRY_DSN', 'POSTHOG_API_KEY', 'FIREBASE_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS', 'APP_STORE_CONNECT_API_KEY',
  'APP_STORE_CONNECT_API_ISSUER_ID', 'APP_STORE_CONNECT_API_KEY_ID',
  'PLAY_STORE_SERVICE_ACCOUNT_JSON', 'DATABASE_URL', 'REDIS_URL',
]);

/**
 * Strip credential-shaped substrings from arbitrary text.
 * @param {unknown} input
 * @returns {string}
 */
export function redact(input) {
  if (input === null || input === undefined) return '';
  let text = typeof input === 'string' ? input : String(input);
  for (const { re, to } of RULES) {
    text = text.replace(re, to);
  }
  return text;
}

/**
 * Redact a map of key/value pairs, keeping the key names.
 * @param {Record<string, unknown>} map
 */
export function redactMap(map) {
  const out = {};
  for (const [k, v] of Object.entries(map ?? {})) {
    out[k] = SECRET_ENV_NAMES.has(k.toUpperCase()) ? '[REDACTED]' : redact(v);
  }
  return out;
}

/**
 * Credential shapes that are safe to spot wherever they appear in source.
 * Used for detection; the value is never captured or reported.
 */
const CREDENTIAL_LITERALS = [
  { re: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}/g, kind: 'Stripe key' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{16,}/g, kind: 'GitHub token' },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g, kind: 'GitHub token' },
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, kind: 'AWS access key' },
  { re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, kind: 'API key' },
  { re: /\bsk-[A-Za-z0-9]{32,}/g, kind: 'API key' },
  { re: /\bAIza[0-9A-Za-z_-]{35}/g, kind: 'Google API key' },
  { re: /\bsbp_[A-Za-z0-9]{20,}/g, kind: 'Supabase token' },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, kind: 'Slack token' },
  { re: /\bnpm_[A-Za-z0-9]{30,}/g, kind: 'npm token' },
  { re: /\bglpat-[A-Za-z0-9_-]{16,}/g, kind: 'GitLab token' },
  { re: /\bey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, kind: 'JWT' },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, kind: 'private key' },
  { re: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:@/]+:[^\s@/]+@/gi, kind: 'password in a connection string' },
];

/** Placeholders that look like credentials but are not. */
const PLACEHOLDER = /(xxx|placeholder|your[_-]?\w+|example|redacted|changeme|<[^>]+>|\$\{|\{\{|process\.env|import\.meta\.env|os\.environ|ENV\[)/i;

/**
 * Work out which name a credential on this line belongs to.
 * @param {string} line
 * @returns {string|null}
 */
function attributeName(line) {
  const patterns = [
    /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/,
    /["']([A-Za-z_$][\w$]*)["']\s*:/,
    /^\s*([A-Z0-9_]{3,})\s*=/,
    /([A-Za-z_$][\w$]*)\s*[:=]\s*["'`]/,
  ];
  for (const re of patterns) {
    const m = re.exec(line);
    if (m) return m[1];
  }
  return null;
}

/**
 * Find credential-shaped content in a file and report the NAME of the key that
 * holds it - never the value, not a prefix, not a length.
 * @param {string} text
 * @returns {Array<{name:string, kind:string}>}
 */
export function findSecrets(text) {
  const source = String(text ?? '');
  const findings = [];
  const seen = new Set();

  const lines = source.split('\n');
  lines.forEach((line, index) => {
    if (PLACEHOLDER.test(line)) return;
    for (const { re, kind } of CREDENTIAL_LITERALS) {
      const probe = new RegExp(re.source, re.flags);
      if (!probe.test(line)) continue;
      const name = attributeName(line) ?? `line ${index + 1}`;
      const key = `${name}:${kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ name, kind });
    }
  });

  // Environment-variable style assignments, whatever their case.
  for (const m of source.matchAll(/^\s*(?:export\s+)?([A-Za-z][A-Za-z0-9_]{2,})\s*=\s*(.+)$/gm)) {
    const name = m[1];
    if (!/(SECRET|TOKEN|PASSWORD|PASSWD|PWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL|APP_?KEY|CLIENT_?SECRET|AUTH)/i.test(name)) continue;
    const key = `${name}:env key`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({ name, kind: 'environment key' });
  }

  return findings;
}

/**
 * Report only the NAMES of sensitive keys present in a file - never their values.
 * @param {string} text
 * @returns {string[]} key names only
 */
export function secretKeyNames(text) {
  return findSecrets(text).map((f) => f.name);
}

/**
 * True when the string looks like it carries a live credential.
 * @param {string} text
 */
export function looksSecret(text) {
  const s = String(text ?? '');
  return RULES.some(({ re }) => {
    const r = new RegExp(re.source, re.flags);
    return r.test(s);
  });
}
