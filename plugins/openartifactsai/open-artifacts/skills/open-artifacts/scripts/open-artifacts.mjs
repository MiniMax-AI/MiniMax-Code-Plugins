// Open Artifacts v0.26.3, Apache-2.0. Local runtime discovery and process forwarding.

// launcher.ts
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

// packages/harness-kit/src/legacy.ts
import { lstatSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
var DEFAULT_HOME = "~/.agents/open-artifacts";
var LEGACY_HOME = "~/.agents/open-artifact";
function homeFromEnv(env = process.env) {
  return env.OPEN_ARTIFACTS_HOME || env.OPEN_ARTIFACT_HOME || void 0;
}
function expandUserHome(path, userHome = homedir()) {
  if (path === "~") return userHome;
  if (path.startsWith("~/") || process.platform === "win32" && path.startsWith("~\\")) return join(userHome, path.slice(2));
  return path;
}
var resolved = /* @__PURE__ */ new Map();
var RENAME_RETRY_DELAY_MS = 20;
var RENAME_RETRIES = 50;
var RENAME_CONTENTION_ERRORS = /* @__PURE__ */ new Set(["EBUSY", "EEXIST", "ENOENT", "ENOTEMPTY"]);
function samePath(a, b) {
  const left = resolve(a);
  const right = resolve(b);
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}
function lstatOrNull(path) {
  try {
    return lstatSync(path, { bigint: true });
  } catch {
    return null;
  }
}
function statOrNull(path) {
  try {
    return statSync(path, { bigint: true });
  } catch {
    return null;
  }
}
function isDirectory(path) {
  return statOrNull(path)?.isDirectory() ?? false;
}
function realOrNull(path) {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}
function errorText(error) {
  return error?.code ?? error?.message ?? String(error);
}
function linkFolder(target, at) {
  if (process.platform !== "win32") {
    symlinkSync(target, at, "dir");
    return;
  }
  const staging = mkdtempSync(join(dirname(at), ".open-artifact-move-"));
  try {
    const junction = join(staging, "link");
    symlinkSync(target, junction, "junction");
    renameSync(junction, at);
  } finally {
    try {
      rmSync(staging, { recursive: true, force: true });
    } catch {
    }
  }
}
function moveHome(legacy, target, copyLink) {
  try {
    if (copyLink) {
      linkFolder(readlinkSync(legacy), target);
      return null;
    }
    renameSync(legacy, target);
  } catch (error) {
    return { error: errorText(error), stage: "move" };
  }
  try {
    linkFolder(target, legacy);
    return null;
  } catch (first) {
    try {
      const at = lstatSync(legacy);
      if (at.isDirectory() && !at.isSymbolicLink() && readdirSync(legacy).length === 0) {
        rmdirSync(legacy);
        linkFolder(target, legacy);
        return null;
      }
    } catch {
    }
    try {
      renameSync(target, legacy);
      return { error: errorText(first), stage: "rolled-back" };
    } catch {
      return { error: errorText(first), stage: "rollback-failed" };
    }
  }
}
function defaults(userHome) {
  return { defaultPath: resolve(expandUserHome(DEFAULT_HOME, userHome)), legacyPath: resolve(expandUserHome(LEGACY_HOME, userHome)) };
}
function explicitHome(given, userHome) {
  if (!given) return null;
  const base = defaults(userHome);
  const path = resolve(expandUserHome(given, userHome));
  if (samePath(path, base.defaultPath) || samePath(path, base.legacyPath)) return null;
  return { path, choice: "explicit", ...base };
}
function decide(userHome, migrate, retriesLeft = RENAME_RETRIES) {
  const base = defaults(userHome);
  const { defaultPath, legacyPath } = base;
  const current = statOrNull(defaultPath);
  const old = lstatOrNull(legacyPath);
  const oldIsFolder = !!old && old.isDirectory() && !old.isSymbolicLink();
  const oldLeadsToFolder = !!old && old.isSymbolicLink() && isDirectory(legacyPath);
  if (current?.isDirectory()) {
    if (oldIsFolder) {
      if (old.ino !== 0n && old.dev === current.dev && old.ino === current.ino) return { path: defaultPath, choice: "new", ...base };
      const realDefault = realOrNull(defaultPath);
      if (realDefault && realDefault === realOrNull(legacyPath)) return { path: defaultPath, choice: "new", ...base };
      return {
        path: legacyPath,
        choice: "both",
        ...base,
        note: `Both ${legacyPath} (the home before 0.23) and ${defaultPath} exist: using ${legacyPath} and moving nothing.`,
        fix: `Keep one of them: move what you need from ${defaultPath} into ${legacyPath} and delete ${defaultPath} (it is then moved there on the next start), or delete ${legacyPath} to use ${defaultPath}.`
      };
    }
    return { path: defaultPath, choice: "new", ...base };
  }
  if (!oldIsFolder && !oldLeadsToFolder) return { path: defaultPath, choice: "new", ...base };
  if (!migrate) return { path: legacyPath, choice: "move-failed", ...base, note: `Using the home ${legacyPath} (the home before 0.23).` };
  const copyLink = oldLeadsToFolder && process.platform !== "win32";
  const failed = moveHome(legacyPath, defaultPath, copyLink);
  if (!failed) {
    const note = copyLink ? `The home ${defaultPath} now links to the same folder as ${legacyPath}.` : `Moved the home ${legacyPath} to ${defaultPath}; ${legacyPath} now links to it.`;
    return { path: defaultPath, choice: "moved", ...base, note };
  }
  if (failed.stage === "rollback-failed") {
    return {
      path: defaultPath,
      choice: "moved",
      ...base,
      note: `Moved the home ${legacyPath} to ${defaultPath}, but could not leave a link at ${legacyPath} (${failed.error}): versions before 0.23 use ${legacyPath}.`
    };
  }
  if (failed.stage === "move" && retriesLeft > 0 && RENAME_CONTENTION_ERRORS.has(failed.error)) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_RETRY_DELAY_MS);
    return decide(userHome, true, retriesLeft - 1);
  }
  if (isDirectory(defaultPath)) return decide(userHome, false);
  return {
    path: legacyPath,
    choice: "move-failed",
    ...base,
    note: `Could not move the home ${legacyPath} to ${defaultPath} (${failed.error}): using ${legacyPath}; the move is tried again on the next start.`,
    fix: `Quit every app that uses Open Artifacts (its daemon: open-artifacts daemon stop), then start again.`
  };
}
function resolveHomeDetail(options = {}) {
  const userHome = options.userHome ?? homedir();
  const given = options.home || homeFromEnv(options.env ?? process.env);
  const explicit = explicitHome(given, userHome);
  if (explicit) return explicit;
  const key = resolve(userHome);
  if (options.cache !== false) {
    const known = resolved.get(key);
    if (known) return known;
  }
  const found = decide(userHome, true);
  resolved.set(key, found);
  return found;
}
function resolveHome(options = {}) {
  return resolveHomeDetail(options).path;
}

// packages/harness-kit/src/runtimes.ts
import { existsSync, readdirSync as readdirSync2, readFileSync, realpathSync as realpathSync2, statSync as statSync2 } from "node:fs";
import { isAbsolute, join as join2, relative, resolve as resolve2, sep } from "node:path";
var RUNTIME_ENTRY = join2("scripts", "open-artifacts.mjs");
var LEGACY_RUNTIME = Object.freeze({
  /** The entry: the only one of a 0.22 runtime; in a newer runtime, a shim that runs {@link RUNTIME_ENTRY}. */
  entry: join2("scripts", "open-artifact.mjs"),
  /** The daemon bundle the 0.22 daemon checks for before it copies a registered runtime into the shared folder. */
  bundle: join2("vendor", "open-artifact.mjs"),
  /** The `package.json` field that holds the protocols (`openArtifact.protocols`). */
  packageField: "openArtifact",
  /** The npm package 0.22 runtimes update from; 0.23.0 is the last version published under it. */
  packageName: "@open-artifact/cli",
  /** The command 0.22 installed on the PATH. */
  command: "open-artifact"
});
var LEGACY_PROTOCOLS = Object.freeze({ min: 1, max: 1 });
function parseVersion(version) {
  if (typeof version !== "string") return null;
  const match = /^[v=\s]*(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?\s*$/.exec(version);
  if (!match) return null;
  return { n: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split(".") : [] };
}
function comparePre(a, b) {
  if (!a.length || !b.length) return a.length === b.length ? 0 : a.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === void 0) return -1;
    if (y === void 0) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny && Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1;
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i] ? -1 : 1;
  return comparePre(x.pre, y.pre);
}
var tuple = (n) => ({ n: [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0], pre: [] });
function comparatorsOf(token) {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*v?(\*|x|X|\d+)(?:\.(\*|x|X|\d+))?(?:\.(\*|x|X|\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(token);
  if (!match) throw new Error(`not a version range: ${token}`);
  const op = match[1] ?? "";
  const parts = [match[2], match[3], match[4]];
  const wild = (p) => p === void 0 || /^[*xX]$/.test(p);
  const fixed = [];
  for (const part of parts) {
    if (wild(part)) break;
    fixed.push(Number(part));
  }
  const pre = match[5] ? match[5].split(".") : [];
  if (fixed.length === 0) return op === "<" || op === ">" ? [{ op: "<", v: tuple([0, 0, 0]) }] : [];
  const low = { ...tuple(fixed), pre: fixed.length === 3 ? pre : [] };
  const next = (n) => tuple(n.length === 1 ? [n[0] + 1, 0, 0] : n.length === 2 ? [n[0], n[1] + 1, 0] : [n[0], n[1], n[2] + 1]);
  switch (op) {
    case "^": {
      const [a = 0, b = 0, c = 0] = fixed;
      const upper = a > 0 || fixed.length === 1 ? tuple([a + 1, 0, 0]) : b > 0 || fixed.length === 2 ? tuple([0, b + 1, 0]) : tuple([0, 0, c + 1]);
      return [{ op: ">=", v: low }, { op: "<", v: upper }];
    }
    case "~":
      return [{ op: ">=", v: low }, { op: "<", v: next(fixed.length === 3 ? fixed.slice(0, 2) : fixed) }];
    case ">=":
      return [{ op: ">=", v: low }];
    case "<":
      return [{ op: "<", v: low }];
    case ">":
      return fixed.length === 3 ? [{ op: ">", v: low }] : [{ op: ">=", v: next(fixed) }];
    case "<=":
      return fixed.length === 3 ? [{ op: "<=", v: low }] : [{ op: "<", v: next(fixed) }];
    default:
      return fixed.length === 3 ? [{ op: "=", v: low }] : [{ op: ">=", v: low }, { op: "<", v: next(fixed) }];
  }
}
var cmp = (a, b) => {
  for (let i = 0; i < 3; i++) if (a.n[i] !== b.n[i]) return a.n[i] < b.n[i] ? -1 : 1;
  return comparePre(a.pre, b.pre);
};
function parseRange(range) {
  const text = range.trim();
  if (!text) throw new Error("an empty range");
  return text.split("||").map((set) => {
    const hyphen = /^\s*(\S+)\s+-\s+(\S+)\s*$/.exec(set);
    if (hyphen) return [...comparatorsOf(`>=${hyphen[1]}`), ...comparatorsOf(`<=${hyphen[2]}`)];
    const tokens = set.trim().replace(/(\^|~|>=|<=|>|<|=)\s+/g, "$1").split(/\s+/).filter(Boolean);
    if (!tokens.length) throw new Error(`an empty part in ${range}`);
    return tokens.flatMap(comparatorsOf);
  });
}
function validRange(range) {
  try {
    parseRange(range);
    return true;
  } catch {
    return false;
  }
}
function satisfies(version, range) {
  const v = parseVersion(version);
  if (!v) return false;
  let sets;
  try {
    sets = parseRange(range);
  } catch {
    return false;
  }
  return sets.some((set) => {
    if (v.pre.length && !set.some((c) => c.op === "=" && cmp(c.v, v) === 0)) return false;
    return set.every((c) => {
      const order = cmp(v, c.v);
      return c.op === "=" ? order === 0 : c.op === ">=" ? order >= 0 : c.op === ">" ? order > 0 : c.op === "<" ? order < 0 : order <= 0;
    });
  });
}
function rangesMeet(a, b) {
  return Math.max(a.min, b.min) <= Math.min(a.max, b.max);
}
function protocolRangeOf(value) {
  const range = value;
  if (!range || typeof range !== "object" || !Number.isInteger(range.min) || !Number.isInteger(range.max) || range.min < 1 || range.max < range.min) return null;
  return { min: range.min, max: range.max };
}
var readJsonFile = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
function packageProtocols(pkg) {
  const fields = pkg && typeof pkg === "object" ? pkg : {};
  return protocolRangeOf(fields.openArtifacts?.protocols) ?? protocolRangeOf(fields[LEGACY_RUNTIME.packageField]?.protocols);
}
function runtimeInfo(dir) {
  const bin = [RUNTIME_ENTRY, LEGACY_RUNTIME.entry].map((entry) => join2(dir, entry)).find((file) => existsSync(file));
  if (!bin) return null;
  const pkg = readJsonFile(join2(dir, "package.json"));
  const own = readJsonFile(join2(dir, "vendor", "runtime.json"));
  const version = [pkg?.version, own?.version].find((v) => typeof v === "string" && !!parseVersion(v)) ?? null;
  return { bin, version, protocols: packageProtocols(pkg) ?? protocolRangeOf(own?.protocols) };
}
var runtimesFileOf = (home2) => join2(home2, "runtimes.json");
var sharedRuntimesOf = (home2) => join2(home2, "runtime");
function readRuntimesFile(home2) {
  const raw = readJsonFile(runtimesFileOf(home2));
  const runtimes = Array.isArray(raw?.runtimes) ? raw.runtimes.filter((r) => !!r && typeof r.dir === "string" && isAbsolute(r.dir) && typeof r.version === "string") : [];
  const adapters = {};
  for (const [name, entry] of Object.entries(raw?.adapters ?? {})) {
    const protocols = protocolRangeOf(entry?.protocols);
    if (protocols) adapters[name] = { protocols, seenAt: String(entry.seenAt ?? "") };
  }
  return { runtimes, adapters };
}
function readRuntimePin(home2) {
  const settings = readJsonFile(join2(home2, "settings.json"));
  const pin2 = settings?.runtime?.pin;
  return typeof pin2 === "string" && pin2.trim() && validRange(pin2) ? pin2.trim() : null;
}
function sharedRuntimes(home2) {
  const root = sharedRuntimesOf(home2);
  let names;
  try {
    names = readdirSync2(root);
  } catch {
    return [];
  }
  const found = [];
  for (const name of names) {
    if (name.startsWith(".") || !parseVersion(name)) continue;
    const dir = join2(root, name);
    const info = runtimeInfo(dir);
    if (!info || info.version && info.version !== name) continue;
    found.push({ source: "shared", dir, bin: info.bin, version: name, protocols: info.protocols ?? LEGACY_PROTOCOLS });
  }
  return found.sort((a, b) => compareVersions(b.version, a.version));
}
function ownCandidate(own) {
  if (!own?.version) return null;
  if (own.dir) {
    const info = runtimeInfo(own.dir);
    const bin = own.bin ?? info?.bin;
    if (!bin || !existsSync(bin)) return null;
    return { source: "own", dir: resolve2(own.dir), bin, version: own.version, protocols: own.protocols ?? info?.protocols ?? LEGACY_PROTOCOLS };
  }
  if (!own.bin || !existsSync(own.bin)) return null;
  return { source: "own", dir: null, bin: own.bin, version: own.version, protocols: own.protocols ?? LEGACY_PROTOCOLS };
}
function runtimeCandidates(home2, own) {
  const out = [];
  const mine = ownCandidate(own);
  if (mine) out.push(mine);
  for (const record of readRuntimesFile(home2).runtimes) {
    const info = runtimeInfo(record.dir);
    if (!info || !parseVersion(record.version) || info.version && info.version !== record.version) continue;
    out.push({ source: "registered", dir: record.dir, bin: info.bin, version: record.version, protocols: info.protocols ?? LEGACY_PROTOCOLS, ...record.harness ? { harness: record.harness } : {} });
  }
  out.push(...sharedRuntimes(home2));
  return out;
}
var SOURCE_RANK = { own: 0, shared: 1, registered: 2 };
function runsOnThisNode(c) {
  if (c.source === "own" || !c.dir) return true;
  const node = readJsonFile(join2(c.dir, "package.json"))?.engines?.node;
  return typeof node !== "string" || !validRange(node) || satisfies(process.versions.node, node);
}
function rankRuntimes(candidates2, options) {
  const usable = candidates2.filter((c) => !!parseVersion(c.version) && rangesMeet(c.protocols, options.protocols) && runsOnThisNode(c));
  const pinned = options.pin ? usable.filter((c) => satisfies(c.version, options.pin)) : usable;
  const pool = pinned.length ? pinned : usable;
  const seen = /* @__PURE__ */ new Set();
  return [...pool].sort((a, b) => compareVersions(b.version, a.version) || SOURCE_RANK[a.source] - SOURCE_RANK[b.source]).filter((c) => {
    const key = realOrResolved(c.bin);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function realOrResolved(path) {
  try {
    return realpathSync2(path);
  } catch {
    return resolve2(path);
  }
}
function within(dir, path) {
  const rel = relative(realOrResolved(dir), realOrResolved(path));
  return rel === "" || !!rel && !rel.startsWith("..") && !isAbsolute(rel) && !rel.startsWith(`..${sep}`);
}
var RUNTIME_VARIABLES = ["OPEN_ARTIFACTS_DAEMON_BIN", "OPEN_ARTIFACTS_SHELL_DIR", "OPEN_ARTIFACTS_HOME_DIR", "OPEN_ARTIFACTS_BUILTIN_TYPES", "OPEN_ARTIFACTS_HARNESS_PROFILES"];
var LEGACY_RUNTIME_VARIABLES = RUNTIME_VARIABLES.map((name) => name.replace(/^OPEN_ARTIFACTS_/, "OPEN_ARTIFACT_"));
function runtimeEnv(env, chosen2, others) {
  const out = { ...env };
  delete out[RUNTIME_VARIABLES[0]];
  delete out[LEGACY_RUNTIME_VARIABLES[0]];
  const foreign = others.map((c) => c.dir ?? null).filter((dir) => !!dir && (!chosen2.dir || realOrResolved(dir) !== realOrResolved(chosen2.dir)));
  for (const name of [...RUNTIME_VARIABLES, ...LEGACY_RUNTIME_VARIABLES]) {
    const value = out[name];
    if (value && foreign.some((dir) => within(dir, value))) delete out[name];
  }
  return out;
}

// packages/protocol/src/harness.ts
var PROTOCOL_MIN = 1;
var PROTOCOL_MAX = 1;
var HARNESS_FEATURES = Object.freeze(["hello.profile", "embed.origins", "shell.command", "shell.event", "view.context", "wake.from", "wake.drafted", "wake.session", "skill.get", "commands.list", "session.may", "tools.actions", "quickstart.steps", "types.remote", "hello.runtime", "runtime.update", "types.source", "view.open", "inbox.return", "wake.request.parts", "sample.create", "mcp.proxy", "wake.held", "session.start", "session.models"]);
var RECENT_SESSION_WINDOW_MS = 24 * 60 * 6e4;

// launcher.ts
var required = "0.26.3";
var home = resolveHome();
var candidates = runtimeCandidates(home);
var pin = readRuntimePin(home);
var eligible = candidates.filter((candidate) => compareVersions(candidate.version, required) >= 0);
var chosen = rankRuntimes(eligible, { pin, protocols: { min: PROTOCOL_MIN, max: PROTOCOL_MAX } })[0];
var args = process.argv.slice(2);
if (args[0] === "runtime-path") {
  console.log(JSON.stringify({ runtime: chosen?.dir ?? null, version: chosen?.version ?? null, required, pin, home }, null, 2));
} else if (chosen) {
  const env = runtimeEnv(process.env, chosen, candidates);
  for (const key of Object.keys(env)) {
    if (/^MCODE_PROVIDER_API_KEY$|^(MINIMAX|MAVIS|MCODE)_.*(TOKEN|KEY|SECRET)/i.test(key)) delete env[key];
  }
  env.OPEN_ARTIFACTS_PLUGIN_DIR = fileURLToPath(new URL("../../../", import.meta.url));
  env.OPEN_ARTIFACTS_HARNESS = "minimax";
  process.exitCode = await run(chosen.bin, args, env);
} else if (args[0] !== "hook") {
  console.error("Open Artifacts needs a registered runtime compatible with 0.26.3 and your version pin. See the plugin README for setup.");
  process.exitCode = 1;
}
function run(bin, args2, env) {
  return new Promise((resolveExit) => {
    const child = spawn(process.execPath, [bin, ...args2], { stdio: "inherit", env });
    const forward = (signal) => {
      child.kill(signal);
    };
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"].filter((signal) => process.platform !== "win32" || signal !== "SIGHUP");
    for (const signal of signals) process.on(signal, forward);
    const done = (code) => {
      for (const signal of signals) process.off(signal, forward);
      resolveExit(code);
    };
    child.on("error", (error) => {
      process.stderr.write(`${error.message}
`);
      done(1);
    });
    child.on("exit", (code, signal) => done(code ?? (signal ? 128 + signalNumber(signal) : 1)));
  });
}
function signalNumber(signal) {
  const numbers = { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 };
  return numbers[signal] ?? 1;
}
