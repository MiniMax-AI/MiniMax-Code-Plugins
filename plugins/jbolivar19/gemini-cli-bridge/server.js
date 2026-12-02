#!/usr/bin/env node
'use strict';

/**
 * Gemini CLI Bridge — servidor MCP (stdio) que expone el CLI de Gemini/Gemini CLI
 * (Antigravity CLI) como herramientas para MiniMax Code.
 *
 * Implementación mínima del protocolo MCP sobre JSON-RPC 2.0 delimitado por saltos
 * de línea. Sin dependencias externas: el paquete debe ser portable.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const usageLedger = require('./scripts/usage-ledger.cjs');

const SERVER_NAME = 'gemini-bridge';
const SERVER_VERSION = '1.0.0';
const DEFAULT_PROTOCOL = '2024-11-05';
const SUPPORTED_PROTOCOLS = ['2024-10-07', '2024-11-05', '2025-03-26', '2025-06-18'];

const DEFAULT_TIMEOUT_MS = 180000;
const MAX_TIMEOUT_MS = 900000;
const ARGV_PROMPT_LIMIT = 8000;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_SUFFIX = /-(low|medium|high|xhigh|max)$/;

/* El CLI trae sus propias herramientas (read_file, run_command, write_to_file) y
   en modo print las auto-aprueba, o sea que puede escribir en el proyecto sin
   que nadie lo pida. En modo consult se le pide por prompt que solo lea y
   responda. En plan el CLI usa su propio --mode plan, que planifica sin tocar
   el proyecto; en edit y auto las herramientas si son el objetivo. */
const CONSULT_GUARD =
  'Puedes leer archivos del proyecto para darte contexto y responder con texto. ' +
  'No modifiques ni crees archivos, no ejecutes comandos ni uses herramientas ' +
  'que cambien el disco: solo redacta la respuesta en texto.';

/* ------------------------------------------------------------------ */
/* Resolución del binario                                              */
/* ------------------------------------------------------------------ */

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch (_) {
    return false;
  }
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch (_) {
    return false;
  }
}

function readDirSafe(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (_) {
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

function runtimeRoots() {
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
  return roots;
}

function managedRuntimeCandidates() {
  const out = [];
  const binNames = ['antigravity.exe', 'antigravity', 'antigravity.cmd'];
  for (const root of runtimeRoots()) {
    for (const platform of readDirSafe(root)) {
      const platformDir = path.join(root, platform);
      if (!isDir(platformDir)) continue;
      const versions = readDirSafe(platformDir)
        .filter((v) => isDir(path.join(platformDir, v)))
        .sort(compareVersionsDesc);
      for (const version of versions) {
        for (const bin of binNames) {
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
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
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

  const explicit = [process.env.ANTIGRAVITY_CLI, process.env.GEMINI_CLI_PATH]
    .filter((v) => v && isFile(v));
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

function cliMissingMessage() {
  return [
    'No se encontró el CLI de Gemini (antigravity).',
    'Resolución probada: variable ANTIGRAVITY_CLI o GEMINI_CLI_PATH,',
    'runtime gestionado de OpenBot (provider-runtimes/antigravity) y PATH.',
    'Instala Gemini CLI o define ANTIGRAVITY_CLI con la ruta al ejecutable.',
  ].join(' ');
}

/* ------------------------------------------------------------------ */
/* Ejecución del CLI                                                   */
/* ------------------------------------------------------------------ */

function runCli(args, options) {
  const opts = options || {};
  const cli = resolveCli();
  if (!cli) {
    return Promise.resolve({
      ok: false,
      notFound: true,
      stdout: '',
      stderr: cliMissingMessage(),
      code: null,
    });
  }

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cli.path, args, {
        cwd: opts.cwd && isDir(opts.cwd) ? opts.cwd : process.cwd(),
        env: process.env,
        windowsHide: true,
        shell: false,
      });
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: String(err && err.message), code: null });
      return;
    }

    if (typeof opts.stdin === 'string') {
      child.stdin.on('error', () => {
        /* ignore EPIPE si el CLI ya cerro la entrada */
      });
      child.stdin.end(opts.stdin);
    } else {
      child.stdin.end();
    }

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch (_) {
        /* ignore */
      }
      resolve({
        ok: false,
        stdout,
        stderr: `Tiempo de espera agotado tras ${opts.timeoutMs || DEFAULT_TIMEOUT_MS} ms.`,
        code: null,
        timedOut: true,
      });
    }, opts.timeoutMs || DEFAULT_TIMEOUT_MS);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: String(err && err.message), code: null });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout, stderr, code });
    });
  });
}

function extractJson(text) {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    /* seguir buscando */
  }
  for (let i = trimmed.lastIndexOf('{'); i >= 0; i = trimmed.lastIndexOf('{', i - 1)) {
    for (let j = trimmed.lastIndexOf('}'); j > i; j = trimmed.lastIndexOf('}', j - 1)) {
      try {
        const parsed = JSON.parse(trimmed.slice(i, j + 1));
        if (parsed && typeof parsed === 'object') return parsed;
      } catch (_) {
        /* continuar */
      }
    }
  }
  return null;
}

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

/* ------------------------------------------------------------------ */
/* Tools                                                               */
/* ------------------------------------------------------------------ */

function ok(text, extra) {
  const payload = { content: [{ type: 'text', text }] };
  if (extra) Object.assign(payload, extra);
  return payload;
}

function fail(text) {
  return { content: [{ type: 'text', text }], isError: true };
}

function normalizeTimeout(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.round(n), MAX_TIMEOUT_MS);
}

async function toolGeminiStatus() {
  const cli = resolveCli();
  if (!cli) return fail(cliMissingMessage());

  const version = await runCli(['--version'], { timeoutMs: 30000 });
  const models = await runCli(['models'], { timeoutMs: 120000 });
  const parsed = parseModelLines(models.stdout) || [];
  const parsedFromErr = parsed.length ? parsed : parseModelLines(models.stderr);
  const list = parsed.length ? parsed : parsedFromErr;

  const versionText = (version.stdout || version.stderr || '').trim().split(/\r?\n/)[0] || 'desconocida';
  const authOk = list.length > 0;

  const lines = [
    `CLI: ${cli.path}`,
    `Origen: ${cli.source}`,
    `Versión: ${versionText}`,
    `Autenticación: ${authOk ? 'activa' : 'NO detectada (puede requerir inicio de sesión con Google)'}`,
    `Modelos disponibles: ${list.length}`,
  ];
  if (list.length) {
    lines.push('');
    for (const m of list) lines.push(`- ${m.id} — ${m.label}`);
  }
  return ok(lines.join('\n'));
}

async function toolGeminiModels() {
  const result = await runCli(['models'], { timeoutMs: 120000 });
  const fromOut = parseModelLines(result.stdout);
  const list = fromOut.length ? fromOut : parseModelLines(result.stderr);
  if (!list.length) {
    const detail = (result.stderr || result.stdout || '').trim();
    return fail(`No se pudieron listar los modelos.\n${detail || 'El CLI no devolvió salida.'}`);
  }
  const lines = list.map((m) => `- ${m.id} — ${m.label}`);
  return ok(`${list.length} modelo(s) disponible(s):\n${lines.join('\n')}`);
}

function buildPromptArgs(params) {
  const args = [];
  const mode = params.mode || 'consult';

  if (mode === 'plan') {
    args.push('--mode', 'plan');
  } else if (mode === 'edit') {
    args.push('--mode', 'accept-edits');
    args.push('--dangerously-skip-permissions');
  } else if (mode === 'auto') {
    args.push('--mode', 'auto');
    args.push('--dangerously-skip-permissions');
  }

  const model = typeof params.model === 'string' ? params.model.trim() : '';
  const effort = typeof params.effort === 'string' ? params.effort.trim().toLowerCase() : '';

  if (effort && !EFFORTS.includes(effort)) {
    return { error: `Esfuerzo inválido: "${effort}". Valores permitidos: ${EFFORTS.join(', ')}.` };
  }

  if (model) {
    if (effort) {
      // El sufijo de esfuerzo y --effort son excluyentes: se usa el modelo base.
      const base = model.replace(EFFORT_SUFFIX, '');
      args.push('--model', base);
      args.push('--effort', effort);
    } else {
      args.push('--model', model);
    }
  } else if (effort) {
    args.push('--effort', effort);
  }

  if (params.conversation_id) {
    args.push('--conversation', String(params.conversation_id));
  }

  const prompt =
    mode === 'consult' ? `${CONSULT_GUARD}\n\n${String(params.prompt)}` : String(params.prompt);

  // Windows limita la linea de comandos a ~32767 caracteres. Un prompt largo se
  // envia por stdin en modo stream-json; uno corto viaja como argumento.
  if (prompt.length > ARGV_PROMPT_LIMIT) {
    args.push('--input-format', 'stream-json');
    args.push('--output-format', 'stream-json');
    return {
      args,
      stdin:
        JSON.stringify({
          event: 'user',
          message: { role: 'user', content: [{ type: 'text', text: prompt }] },
        }) + '\n',
    };
  }

  args.push('--output-format', 'json');
  args.push('--print', prompt);
  return { args };
}

/* El modo stream-json responde con varias lineas NDJSON; la ultima lleva el evento "result". */
function extractStreamResult(text) {
  const lines = String(text || '').split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line || line[0] !== '{') continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && parsed.event === 'result' && parsed.result) return parsed.result;
    } catch (_) {
      /* seguir hacia atras */
    }
  }
  return null;
}

async function toolGeminiPrompt(params) {
  const prompt = typeof params.prompt === 'string' ? params.prompt.trim() : '';
  if (!prompt) return fail('Falta el parámetro "prompt" con la consulta para Gemini.');

  const built = buildPromptArgs(params);
  if (built.error) return fail(built.error);

  const timeoutMs = normalizeTimeout(params.timeout_ms);
  const result = await runCli(built.args, {
    cwd: params.cwd,
    timeoutMs,
    stdin: built.stdin,
  });

  if (result.notFound) return fail(cliMissingMessage());
  if (result.timedOut) {
    return fail(
      `Gemini no respondió dentro de ${timeoutMs} ms.\n` +
        'Reduce el alcance de la consulta o eleva "timeout_ms" (máximo 900000).',
    );
  }

  const payload = built.stdin
    ? extractStreamResult(result.stdout) || extractJson(result.stdout) || extractJson(result.stderr)
    : extractJson(result.stdout) || extractJson(result.stderr);
  if (!payload) {
    const detail = (result.stdout || result.stderr || '').trim();
    return fail(
      `El CLI no devolvió una respuesta interpretable (código ${result.code}).\n${detail.slice(0, 4000)}`,
    );
  }

  if (payload.status && payload.status !== 'SUCCESS') {
    const reason = payload.error || payload.finished_reason || 'error desconocido';
    const models = (result.stderr.match(/Available models:[\s\S]*/) || [''])[0].trim();
    const detail = models ? `\n${models}` : '';
    return fail(`Gemini respondió con error: ${reason}${detail}`);
  }

  const usage = payload.usage || {};

  /* Registro de uso: fuente de datos del panel de coste y latencia. */
  const effective = usageLedger.normalize(params.model, params.effort);
  usageLedger.appendUsage({
    ts: new Date().toISOString(),
    model: effective.model,
    effort: effective.effort,
    mode: params.mode || 'consult',
    duration_seconds: Number(payload.duration_seconds) || 0,
    input_tokens: Number(usage.input_tokens) || 0,
    output_tokens: Number(usage.output_tokens) || 0,
    thinking_tokens: Number(usage.thinking_tokens) || 0,
    total_tokens: Number(usage.total_tokens) || 0,
    conversation_id: payload.conversation_id || null,
  });

  const meta = [
    '',
    '---',
    `Modelo: ${params.model || 'por defecto'}`,
    params.effort ? `Esfuerzo: ${params.effort}` : null,
    `Modo: ${params.mode || 'consult'}`,
    `Duración: ${payload.duration_seconds || 0}s`,
    `Tokens: entrada ${usage.input_tokens || 0} / salida ${usage.output_tokens || 0}` +
      (usage.thinking_tokens ? ` / razonamiento ${usage.thinking_tokens}` : ''),
    payload.conversation_id ? `Conversación: ${payload.conversation_id}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const body = String(payload.response || '').replace(/\s+$/, '');
  return ok(`${body}\n${meta}`);
}

/**
 * Datos agregados de uso, listos para el panel de coste y latencia.
 * No inventa nada: solo agrega lo que el flujo ya midio.
 */
function toolGeminiUsage(params) {
  const summary = usageLedger.summarize(usageLedger.readUsage());
  const filter = typeof params.model === 'string' ? params.model.trim().toLowerCase() : '';
  if (filter) {
    summary.rows = summary.rows.filter((r) => r.model.toLowerCase().includes(filter));
    summary.totals.combinations = summary.rows.length;
  }
  return ok(JSON.stringify(summary, null, 2));
}

/* ------------------------------------------------------------------ */
/* Definición de herramientas                                          */
/* ------------------------------------------------------------------ */

const TOOLS = [
  {
    name: 'gemini_status',
    description:
      'Comprueba si el CLI de Gemini está disponible, su versión, si la autenticación con Google está activa y qué modelos expone. Úsalo antes de la primera consulta si hay dudas de acceso.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'gemini_models',
    description:
      'Lista los modelos de IA disponibles en el CLI de Gemini con su identificador exacto y su etiqueta. Usa el identificador devuelto aquí en el parámetro "model".',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'gemini_prompt',
    description:
      'Envía una consulta a Gemini y devuelve su respuesta. Admite modelo, esfuerzo de razonamiento (low|medium|high|xhigh|max) y modo: "consult" solo responde, "plan" analiza sin tocar archivos, "edit" trabaja sobre los archivos del directorio de trabajo, "auto" opera de forma autónoma. Devuelve el conversation_id para continuar la misma conversación.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'La consulta para Gemini.' },
        model: {
          type: 'string',
          description:
            'Identificador del modelo (p. ej. "gemini-4-hydrogen"). Si además indicas "effort", se usa el modelo base con ese esfuerzo.',
        },
        effort: {
          type: 'string',
          enum: EFFORTS,
          description: 'Esfuerzo de razonamiento. No puede combinarse con un modelo que ya traiga el sufijo de esfuerzo.',
        },
        mode: {
          type: 'string',
          enum: ['consult', 'plan', 'edit', 'auto'],
          description:
            'consult: solo responde. plan: analiza y propone sin modificar archivos. edit: puede editar archivos del directorio. auto: opera de forma autónoma.',
        },
        cwd: {
          type: 'string',
          description: 'Directorio de trabajo para Gemini. Por defecto, el directorio actual.',
        },
        conversation_id: {
          type: 'string',
          description: 'ID de conversación previa devuelto por una llamada anterior, para continuar el hilo.',
        },
        timeout_ms: {
          type: 'number',
          description: `Tiempo máximo de espera en milisegundos (por defecto ${DEFAULT_TIMEOUT_MS}, máximo ${MAX_TIMEOUT_MS}).`,
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'gemini_usage',
    description:
      'Devuelve el uso agregado del CLI de Gemini: por cada combinación de modelo y esfuerzo, las consultas, la latencia media y los tokens medios y totales. Úsalo para comparar el coste y la rapidez de cada nivel de esfuerzo antes de elegir uno.',
    inputSchema: {
      type: 'object',
      properties: {
        model: {
          type: 'string',
          description: 'Filtra las filas cuyo id de modelo contenga este texto. Opcional.',
        },
      },
      additionalProperties: false,
    },
  },
];

/* ------------------------------------------------------------------ */
/* Servidor MCP (JSON-RPC 2.0 sobre stdio)                            */
/* ------------------------------------------------------------------ */

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function respond(id, result) {
  if (id === undefined || id === null) return;
  send({ jsonrpc: '2.0', id, result });
}

function respondError(id, code, message) {
  if (id === undefined || id === null) return;
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function callTool(name, args) {
  switch (name) {
    case 'gemini_status':
      return toolGeminiStatus();
    case 'gemini_models':
      return toolGeminiModels();
    case 'gemini_prompt':
      return toolGeminiPrompt(args || {});
    case 'gemini_usage':
      return toolGeminiUsage(args || {});
    default:
      return fail(`Herramienta desconocida: ${name}`);
  }
}

async function handle(message) {
  const { id, method, params } = message;

  switch (method) {
    case 'initialize':
      respond(id, {
        protocolVersion: SUPPORTED_PROTOCOLS.includes(params && params.protocolVersion)
          ? params.protocolVersion
          : DEFAULT_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      });
      return;

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return;

    case 'ping':
      respond(id, {});
      return;

    case 'tools/list':
      respond(id, { tools: TOOLS });
      return;

    case 'tools/call':
      try {
        const result = await callTool(params && params.name, (params && params.arguments) || {});
        respond(id, result);
      } catch (err) {
        respond(id, fail(`Fallo interno: ${String(err && err.message)}`));
      }
      return;

    case 'resources/list':
      respond(id, { resources: [] });
      return;

    case 'prompts/list':
      respond(id, { prompts: [] });
      return;

    default:
      if (method && method.startsWith('notifications/')) return;
      respondError(id, -32601, `Método no soportado: ${method}`);
  }
}

function main() {
  let buffer = '';

  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch (_) {
        continue;
      }
      Promise.resolve(handle(message)).catch(() => {
        /* nunca romper el stream */
      });
    }
  });

  process.stdin.on('end', () => {
    process.exit(0);
  });

  process.on('uncaughtException', (err) => {
    process.stderr.write(`[gemini-bridge] ${String(err && err.stack)}\n`);
  });
}

main();
