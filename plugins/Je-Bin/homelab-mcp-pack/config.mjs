// Configuration loader for the Homelab MCP Pack hub.
//
// The hub reads the list of upstream MCP servers from a JSON file that the
// operator owns. Nothing in this repository contains a real host, port, key
// path, URL, or credential: every value is either a placeholder in
// config.example.json or an environment variable reference such as
// ${NETALERTX_TOKEN}.
//
// Resolution order for the configuration file:
//   1. $HOMELAB_MCP_CONFIG            (explicit path)
//   2. $PLUGIN_DATA/config.json       (per-plugin data directory, when the host provides one)
//   3. ~/.config/homelab-mcp-pack/config.json
//   4. <package root>/config.json

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = HERE;

export const CONFIG_ENV_VAR = 'HOMELAB_MCP_CONFIG';
export const SUPPORTED_TRANSPORTS = ['stdio', 'sse', 'streamable-http'];

export class ConfigError extends Error {}
export class MissingEnvironmentVariableError extends Error {
  constructor(name) {
    super(`environment variable ${name} is not set`);
    this.name = 'MissingEnvironmentVariableError';
    this.variable = name;
  }
}

function homeDirectory(env) {
  return env.HOME || env.USERPROFILE || homedir();
}

export function expandTilde(value, env = process.env) {
  if (value === '~') return homeDirectory(env);
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(homeDirectory(env), value.slice(2));
  }
  return value;
}

// Replaces ${VAR} and ${VAR:-fallback} with values taken from the process
// environment. A reference to an unset variable without a fallback is an
// error: the hub refuses to start that upstream rather than sending a
// literal "${VAR}" to a remote system.
export function interpolate(value, env = process.env) {
  if (typeof value !== 'string') return value;
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/gu,
    (_match, name, fallback) => {
      const found = env[name];
      if (found !== undefined && found !== '') return found;
      if (fallback !== undefined) return fallback;
      throw new MissingEnvironmentVariableError(name);
    },
  );
}

export function candidateConfigPaths(env = process.env) {
  const candidates = [];
  if (env[CONFIG_ENV_VAR]) candidates.push(env[CONFIG_ENV_VAR]);
  if (env.PLUGIN_DATA) candidates.push(path.join(env.PLUGIN_DATA, 'config.json'));
  candidates.push(path.join(homeDirectory(env), '.config', 'homelab-mcp-pack', 'config.json'));
  candidates.push(path.join(PACKAGE_ROOT, 'config.json'));
  return candidates.map((candidate) => path.resolve(expandTilde(candidate, env)));
}

export function resolveConfigPath(env = process.env) {
  for (const candidate of candidateConfigPaths(env)) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function requireString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError(`${label} must be a non-empty string`);
  }
  return value;
}

function interpolateDeep(value, env) {
  if (typeof value === 'string') return interpolate(value, env);
  if (Array.isArray(value)) return value.map((item) => interpolateDeep(item, env));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = interpolateDeep(item, env);
    return out;
  }
  return value;
}

// Validates one upstream entry and returns it in a normalised shape.
// The accepted fields mirror the `mcpServers` entries of a MiniMax Code MCP
// configuration file, so an operator can copy existing entries verbatim.
export function normalizeServer(name, raw, env = process.env) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(name)) {
    throw new ConfigError(`server name "${name}" may only contain letters, digits, dot, underscore, and dash`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError(`server "${name}" must be an object`);
  }
  if (raw.enabled === false) return null;

  const transport = requireString(raw.type, `server "${name}" type`);
  if (!SUPPORTED_TRANSPORTS.includes(transport)) {
    throw new ConfigError(`server "${name}" uses unsupported transport "${transport}"`);
  }

  const server = { name, transport, description: typeof raw.description === 'string' ? raw.description : '' };

  if (transport === 'stdio') {
    server.command = requireString(raw.command, `server "${name}" command`);
    server.args = Array.isArray(raw.args) ? raw.args.map((item) => requireString(item, `server "${name}" args`)) : [];
    server.env = {};
    if (raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env)) {
      for (const [key, value] of Object.entries(raw.env)) {
        server.env[key] = requireString(value, `server "${name}" env.${key}`);
      }
    }
    if (raw.cwd !== undefined) server.cwd = requireString(raw.cwd, `server "${name}" cwd`);
    if (raw.timeoutMs !== undefined) {
      const timeout = Number(raw.timeoutMs);
      if (!Number.isFinite(timeout) || timeout <= 0) {
        throw new ConfigError(`server "${name}" timeoutMs must be a positive number`);
      }
      server.timeoutMs = timeout;
    }
  } else {
    server.url = requireString(raw.url, `server "${name}" url`);
    server.headers = {};
    if (raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers)) {
      for (const [key, value] of Object.entries(raw.headers)) {
        server.headers[key] = requireString(value, `server "${name}" headers.${key}`);
      }
    }
    if (raw.timeoutMs !== undefined) {
      const timeout = Number(raw.timeoutMs);
      if (!Number.isFinite(timeout) || timeout <= 0) {
        throw new ConfigError(`server "${name}" timeoutMs must be a positive number`);
      }
      server.timeoutMs = timeout;
    }
  }

  return interpolateDeep(server, env);
}

// Reads and validates the configuration file. Returns an empty server list
// when no file exists yet, so the hub still starts and can report the
// situation through its status tool.
export function loadConfig(env = process.env) {
  const configPath = resolveConfigPath(env);
  if (!configPath) {
    return { path: null, servers: [], error: null };
  }

  let parsed;
  try {
    parsed = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    return { path: configPath, servers: [], error: `cannot parse ${configPath}: ${error.message}` };
  }

  const container = parsed && typeof parsed === 'object' ? (parsed.mcpServers ?? parsed.servers ?? {}) : {};
  if (!container || typeof container !== 'object' || Array.isArray(container)) {
    return { path: configPath, servers: [], error: `mcpServers in ${configPath} must be an object` };
  }

  const servers = [];
  const errors = [];
  for (const [name, raw] of Object.entries(container)) {
    try {
      const server = normalizeServer(name, raw, env);
      if (server) servers.push(server);
    } catch (error) {
      errors.push(`${name}: ${error.message}`);
    }
  }

  return {
    path: configPath,
    servers,
    error: errors.length > 0 ? errors.join('; ') : null,
  };
}

export { PACKAGE_ROOT };
