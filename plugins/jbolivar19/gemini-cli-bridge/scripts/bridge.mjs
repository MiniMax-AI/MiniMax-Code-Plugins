#!/usr/bin/env node
/**
 * Gemini CLI Bridge — puente OpenAI-compatible sobre el CLI de Gemini (Antigravity CLI).
 *
 * MiniMax Code habla OpenAI (`POST /v1/chat/completions`) contra los proveedores
 * `custom_provider` de config.yaml. Este puente traduce esa llamada al binario real
 * del CLI y devuelve la respuesta en el formato que MCode espera, con streaming SSE
 * real (el CLI emite deltas de texto).
 *
 *   MCode  ->  puente (127.0.0.1:8789)  ->  antigravity --print  ->  modelos Gemini
 *      (config.yaml: custom_provider.gemini-cli-bridge)
 *
 * El binario se resuelve en este orden: ANTIGRAVITY_CLI / GEMINI_CLI_PATH, el
 * runtime gestionado por OpenBot (provider-runtimes/antigravity) y por ultimo PATH.
 *
 * Uso: node bridge.mjs [--port 8789]
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

/* El ledger de uso es CommonJS para compartirlo con el servidor MCP. */
const require = createRequire(import.meta.url);
const usageLedger = require('./usage-ledger.cjs');

/* ------------------------------------------------------------------ */
/* Configuracion                                                       */
/* ------------------------------------------------------------------ */

const argPort = (() => {
  const i = process.argv.indexOf('--port');
  if (i !== -1 && process.argv[i + 1]) return Number(process.argv[i + 1]);
  return Number(process.env.GEMINI_BRIDGE_PORT || 8789);
})();

const HOST = '127.0.0.1';
const DEFAULT_MODEL = 'gemini-4-hydrogen';
const DEFAULT_EFFORT = 'low';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_SUFFIX = /-(low|medium|high|xhigh|max)$/;
/* Por debajo de este tamano el prompt viaja como argumento (con deltas en vivo);
   por encima va por stdin, que es el unico modo sin el limite de 32k de Windows. */
const ARGV_PROMPT_LIMIT = 24000;
/* Modo del CLI. "default" = sin --mode: responde como chat y no se pone a hacer
   planes ni a pedir aprobaciones, que es lo que espera un modelo del selector.
   "plan" lo convierte en un agente que escribe implementation_plan.md y pide
   permiso, asi que no sirve como modelo de conversacion. */
const CLI_MODE = process.env.GEMINI_BRIDGE_MODE || 'default';
/* Directorio de trabajo del CLI. Por defecto, el del proceso puente (que el hook
   SessionStart arranca en el workspace de la sesion). Se puede fijar con
   GEMINI_BRIDGE_CWD para confinar las herramientas de Gemini. */
const CLI_CWD = process.env.GEMINI_BRIDGE_CWD || process.cwd();

const DATA_DIR =
  process.env.PLUGIN_DATA ||
  process.env.MINIMAX_PLUGIN_DATA ||
  path.join(os.homedir(), '.minimax', 'plugin-data', 'gemini-cli-bridge');
const LOG_FILE = path.join(DATA_DIR, 'bridge.log');

/* ------------------------------------------------------------------ */
/* Log                                                                 */
/* ------------------------------------------------------------------ */

function log(level, message) {
  const stamp = new Date().toISOString();
  const line = `${stamp} [${level}] ${message}`;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, `${line}\n`);
  } catch {
    /* el log nunca debe romper la peticion */
  }
  process.stderr.write(`${line}\n`);
}

/* ------------------------------------------------------------------ */
/* Resolucion del binario del CLI                                      */
/* ------------------------------------------------------------------ */

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function readDirSafe(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function compareVersionsDesc(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va !== vb) return vb - va;
  }
  return 0;
}

function managedRuntimeCandidates() {
  const out = [];
  const roots = [];
  const home = os.homedir();
  const push = (p) => {
    if (p && isDir(p)) roots.push(p);
  };
  if (process.env.APPDATA) {
    push(path.join(process.env.APPDATA, 'OpenBot', 'provider-runtimes', 'antigravity'));
  }
  push(path.join(home, 'Library', 'Application Support', 'OpenBot', 'provider-runtimes', 'antigravity'));
  push(path.join(home, '.local', 'share', 'OpenBot', 'provider-runtimes', 'antigravity'));
  push(path.join(home, '.config', 'OpenBot', 'provider-runtimes', 'antigravity'));

  const bins = ['antigravity.exe', 'antigravity', 'antigravity.cmd'];
  for (const root of roots) {
    for (const platform of readDirSafe(root)) {
      const platformDir = path.join(root, platform);
      if (!isDir(platformDir)) continue;
      const versions = readDirSafe(platformDir)
        .filter((v) => isDir(path.join(platformDir, v)))
        .sort(compareVersionsDesc);
      for (const version of versions) {
        for (const bin of bins) {
          const candidate = path.join(platformDir, version, 'bin', bin);
          if (isFile(candidate)) out.push(candidate);
        }
      }
    }
  }
  return out;
}

function pathCandidates() {
  const out = [];
  const bins = ['antigravity.exe', 'antigravity', 'antigravity.cmd'];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const bin of bins) {
      const candidate = path.join(dir, bin);
      if (isFile(candidate)) out.push(candidate);
    }
  }
  return out;
}

let cachedCli;

function resolveCli() {
  if (cachedCli !== undefined) return cachedCli;
  const explicit = [process.env.ANTIGRAVITY_CLI, process.env.GEMINI_CLI_PATH].filter((v) => v && isFile(v));
  if (explicit.length) {
    cachedCli = { path: explicit[0], source: 'env' };
    return cachedCli;
  }
  const managed = managedRuntimeCandidates();
  if (managed.length) {
    cachedCli = { path: managed[0], source: 'openbot-runtime' };
    return cachedCli;
  }
  const onPath = pathCandidates();
  if (onPath.length) {
    cachedCli = { path: onPath[0], source: 'PATH' };
    return cachedCli;
  }
  cachedCli = null;
  return cachedCli;
}

/* ------------------------------------------------------------------ */
/* Catalogo de modelos                                                  */
/* ------------------------------------------------------------------ */

let modelCache = { at: 0, list: [] };

function parseModelLines(text) {
  const models = [];
  const seen = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line || line.startsWith('Fetching')) continue;
    const tab = line.indexOf('\t');
    if (tab <= 0) continue;
    const id = line.slice(0, tab).trim();
    const label = line.slice(tab + 1).trim();
    if (!id || !label || seen.has(id)) continue;
    if (!/^[A-Za-z0-9._-]+$/.test(id)) continue;
    seen.add(id);
    models.push({ id, label });
  }
  return models;
}

function runCli(args, { timeoutMs = 120000, stdin = null, onLine = null } = {}) {
  const cli = resolveCli();
  if (!cli) {
    return Promise.resolve({ code: null, stdout: '', stderr: 'CLI de Gemini no encontrado', notFound: true });
  }
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cli.path, args, {
        cwd: CLI_CWD,
        env: process.env,
        windowsHide: true,
        shell: false,
      });
    } catch (err) {
      resolve({ code: null, stdout: '', stderr: String(err && err.message) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      resolve({ code: null, stdout, stderr: `Tiempo de espera agotado (${timeoutMs} ms)`, timedOut: true });
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (onLine) {
        for (const line of chunk.split(/\r?\n/)) {
          if (line.trim()) onLine(line.trim());
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    if (stdin !== null) {
      child.stdin.on('error', () => {});
      child.stdin.end(stdin);
    } else {
      child.stdin.end();
    }
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: String(err && err.message) });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function listModels() {
  if (Date.now() - modelCache.at < 60000 && modelCache.list.length) return modelCache.list;
  const res = await runCli(['models'], { timeoutMs: 120000 });
  let list = parseModelLines(res.stdout);
  if (!list.length) list = parseModelLines(res.stderr);
  if (list.length) modelCache = { at: Date.now(), list };
  return list;
}

/* ------------------------------------------------------------------ */
/* Composicion del prompt                                               */
/* ------------------------------------------------------------------ */

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof part.text === 'string') return part.text;
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

/* Guard de la ruta selector: el CLI trae sus propias herramientas (read_file,
   run_command, write_to_file...) y en modo print las auto-aprueba, o sea que
   puede escribir en el proyecto sin que MCode lo pida. Ninguna forma de
   --settings lo bloquea (solo acepta "permissions", pero no la hace cumplir),
   asi que se le pide por prompt que se limite a leer y responder. */
const CHAT_GUARD =
  'Puedes leer archivos del proyecto para darte contexto y responder con texto. ' +
  'No modifiques ni crees archivos, no ejecutes comandos ni uses herramientas ' +
  'que cambien el disco: solo redacta la respuesta en texto.';

function composePrompt(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const system = [];
  const turns = [];
  for (const m of list) {
    const role = (m && m.role) || 'user';
    const text = textFromContent(m && m.content);
    if (!text) continue;
    if (role === 'system' || role === 'developer') system.push(text);
    else if (role === 'tool') turns.push(`Resultado de herramienta: ${text}`);
    else if (role === 'assistant') turns.push(`Asistente: ${text}`);
    else turns.push(`Usuario: ${text}`);
  }
  const parts = [];
  if (system.length) parts.push(`Instrucciones:\n${system.join('\n\n')}`);
  if (turns.length) parts.push(turns.join('\n\n'));
  if (!parts.length) return '';
  return `${CHAT_GUARD}\n\n${parts.join('\n\n')}`;
}

function pickEffort(body) {
  const candidates = [
    body && body.reasoning_effort,
    body && body.effort,
    body && body.reasoning && body.reasoning.effort,
    body && body.thinking && body.thinking.effort,
    body && body.thinking_config && body.thinking_config.effort,
    body && body.extra_body && body.extra_body.reasoning_effort,
    body && body.extra_body && body.extra_body.effort,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && EFFORTS.includes(c.toLowerCase())) return c.toLowerCase();
  }
  return null;
}

/**
 * Traduce el modelo pedido a los flags del CLI.
 * El CLI rechaza --model con sufijo de esfuerzo junto a --effort, asi que el
 * sufijo gana y el --effort solo se usa con el modelo base.
 */
function buildCliArgs(body, prompt) {
  const requested = typeof (body && body.model) === 'string' && body.model.trim() ? body.model.trim() : DEFAULT_MODEL;
  const args = [];

  if (CLI_MODE && CLI_MODE !== 'default') {
    args.push('--mode', CLI_MODE);
  }

  const suffixMatch = requested.match(EFFORT_SUFFIX);
  let cliModel = requested;
  let cliEffort = null;
  let effectiveEffort = null;
  if (suffixMatch) {
    cliModel = requested;
    effectiveEffort = suffixMatch[1];
  } else {
    const effort = pickEffort(body);
    cliEffort = effort || DEFAULT_EFFORT;
    effectiveEffort = cliEffort;
  }
  args.push('--model', cliModel);
  if (cliEffort) args.push('--effort', cliEffort);

  /* Modelo base y esfuerzo efectivo, para el registro de uso. */
  const effectiveModel = cliModel.replace(EFFORT_SUFFIX, '');

  if (prompt.length > ARGV_PROMPT_LIMIT) {
    args.push('--input-format', 'stream-json');
    args.push('--output-format', 'stream-json');
    return {
      args,
      model: effectiveModel,
      effort: effectiveEffort,
      stdin: `${JSON.stringify({
        event: 'user',
        message: { role: 'user', content: [{ type: 'text', text: prompt }] },
      })}\n`,
    };
  }

  args.push('--output-format', 'stream-json');
  args.push('--print', prompt);
  return { args, model: effectiveModel, effort: effectiveEffort, stdin: null };
}

/* ------------------------------------------------------------------ */
/* Traduccion de la respuesta                                           */
/* ------------------------------------------------------------------ */

function extractStreamEvents(text) {
  const events = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed[0] !== '{') continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.event) events.push(parsed);
    } catch {
      /* linea no JSON */
    }
  }
  return events;
}

function textFromEvents(events) {
  let text = '';
  let usage = null;
  let error = null;
  for (const ev of events) {
    if (ev.event === 'step_update') {
      const su = ev.step_update || {};
      if (su.step_type === 'agent_response' && typeof su.text_delta === 'string') text += su.text_delta;
      if (su.usage) usage = su.usage;
    } else if (ev.event === 'result') {
      const r = ev.result || {};
      if (r.usage) usage = r.usage;
      if (r.status && r.status !== 'SUCCESS') error = r.error || r.finished_reason || 'error desconocido';
      if (typeof r.response === 'string' && r.response.trim() && !text.trim()) text = r.response;
    }
  }
  return { text, usage, error };
}

function sseSend(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

/**
 * Registra el uso de esta consulta en el ledger del plugin.
 * El panel de coste y latencia se alimenta de aqui, asi que la ruta del selector
 * y la ruta MCP dejan la misma trazabilidad.
 */
function recordUsage(model, built, usage, events) {
  try {
    const duration = Number(
      (events || []).reduce((acc, ev) => {
        if (ev.event === 'result' && ev.result && ev.result.duration_seconds) {
          return Math.max(acc, Number(ev.result.duration_seconds) || 0);
        }
        return acc;
      }, 0),
    );
    const conversation = (events || []).reduce((acc, ev) => {
      if (ev.event === 'result' && ev.result && ev.result.conversation_id) return ev.result.conversation_id;
      return acc;
    }, null);
    const norm = usageLedger.normalize(built && built.effort ? built.model : model, built && built.effort);
    usageLedger.appendUsage({
      ts: new Date().toISOString(),
      model: norm.model,
      effort: norm.effort,
      mode: 'picker',
      duration_seconds: duration,
      input_tokens: Number(usage && usage.input_tokens) || 0,
      output_tokens: Number(usage && usage.output_tokens) || 0,
      thinking_tokens: Number(usage && usage.thinking_tokens) || 0,
      total_tokens: Number(usage && usage.total_tokens) || 0,
      conversation_id: conversation,
    });
  } catch {
    /* el registro de uso nunca debe romper una respuesta */
  }
}

function openAiError(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { message, type: 'gemini_bridge_error' } }));
}

/* ------------------------------------------------------------------ */
/* Servidor                                                            */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/__health')) {
      const cli = resolveCli();
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(
        JSON.stringify({
          ok: true,
          cli: cli ? cli.path : null,
          source: cli ? cli.source : null,
          mode: CLI_MODE,
          port: argPort,
        }),
      );
    }

    if (req.url.startsWith('/v1/models')) {
      const models = await listModels();
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(
        JSON.stringify({
          object: 'list',
          data: models.map((m) => ({ id: m.id, object: 'model', created: 0, owned_by: 'antigravity-cli' })),
        }),
      );
    }

    if (req.url.startsWith('/v1/chat/completions') && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        return openAiError(res, 400, 'Cuerpo JSON invalido');
      }

      const prompt = composePrompt(body.messages);
      if (!prompt.trim()) return openAiError(res, 400, 'La peticion no trae mensajes con contenido.');

      const built = buildCliArgs(body, prompt);
      const id = `chatcmpl-${Date.now().toString(36)}`;
      const created = Math.floor(Date.now() / 1000);
      const model = body.model || DEFAULT_MODEL;
      const wantsStream = body.stream === true;

      log(
        'INFO',
        `peticion model=${model} stream=${wantsStream} modo=${CLI_MODE} ` +
          `promptChars=${prompt.length} claves=${Object.keys(body).sort().join(',')}`,
      );

      if (!wantsStream) {
        const res2 = await runCli(built.args, {
          timeoutMs: 900000,
          stdin: built.stdin,
        });
        if (res2.notFound) return openAiError(res, 503, res2.stderr);
        const events = extractStreamEvents(res2.stdout);
        const parsed = textFromEvents(events);
        if (parsed.error) return openAiError(res, 502, `Gemini respondio con error: ${parsed.error}`);
        const usage = parsed.usage || {};
        recordUsage(model, built, usage, events);
        return res.end(
          JSON.stringify({
            id,
            object: 'chat.completion',
            created,
            model,
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: parsed.text || '' },
                finish_reason: 'stop',
              },
            ],
            usage: {
              prompt_tokens: usage.input_tokens || 0,
              completion_tokens: usage.output_tokens || 0,
              total_tokens: usage.total_tokens || 0,
            },
          }),
        );
      }

      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });

      let sent = false;
      let usage = null;
      let failure = null;

      const res2 = await runCli(built.args, {
        timeoutMs: 900000,
        stdin: built.stdin,
        onLine: (line) => {
          let ev;
          try {
            ev = JSON.parse(line);
          } catch {
            return;
          }
          if (!ev || !ev.event) return;
          if (ev.event === 'step_update') {
            const su = ev.step_update || {};
            if (su.step_type === 'agent_response' && typeof su.text_delta === 'string' && su.text_delta) {
              sent = true;
              sseSend(res, {
                id,
                object: 'chat.completion.chunk',
                created,
                model,
                choices: [{ index: 0, delta: { content: su.text_delta }, finish_reason: null }],
              });
            }
            if (su.usage) usage = su.usage;
          } else if (ev.event === 'result') {
            const r = ev.result || {};
            if (r.usage) usage = r.usage;
            if (r.status && r.status !== 'SUCCESS') failure = r.error || r.finished_reason || 'error desconocido';
          }
        },
      });

      if (res2.notFound) {
        sseSend(res, { error: { message: res2.stderr, type: 'gemini_bridge_error' } });
      } else if (failure) {
        sseSend(res, { error: { message: `Gemini respondio con error: ${failure}`, type: 'gemini_bridge_error' } });
      } else if (!sent) {
        sseSend(res, { id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: '' }, finish_reason: null }] });
      }

      const u = usage || {};
      sseSend(res, {
        id,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: u.input_tokens || 0,
          completion_tokens: u.output_tokens || 0,
          total_tokens: u.total_tokens || 0,
        },
      });
      res.write('data: [DONE]\n\n');
      return res.end();
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: { message: `Ruta no soportada: ${req.url}`, type: 'gemini_bridge_error' } }));
  } catch (err) {
    log('ERROR', String(err && err.stack));
    if (!res.headersSent) openAiError(res, 500, String(err && err.message));
    else res.end();
    return undefined;
  }
});

server.listen(argPort, HOST, () => {
  const cli = resolveCli();
  log('INFO', `Puente escuchando en http://${HOST}:${argPort} -> ${cli ? cli.path : 'CLI NO ENCONTRADO'} (modo ${CLI_MODE})`);
});

server.on('error', (err) => {
  log('ERROR', `El servidor no pudo arrancar: ${err.message}`);
  process.exit(1);
});
