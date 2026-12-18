'use strict';
/**
 * Registro de uso del CLI de Gemini.
 *
 * Cada consulta al CLI (por herramienta MCP o por el puente del selector) deja una
 * linea JSONL con modelo, esfuerzo, tokens y duracion. Ese registro es la fuente
 * de datos del Visualizer: el panel de coste y latencia por combinacion
 * modelo/esfuerzo dibuja lo que el flujo de negocio ya midio, sin inventar nada.
 *
 * Vive en el directorio de datos del plugin (PLUGIN_DATA), que es de solo
 * escritura para el host.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_SUFFIX = /-(low|medium|high|xhigh|max)$/;

function dataDir() {
  const injected = process.env.PLUGIN_DATA || process.env.MINIMAX_PLUGIN_DATA;
  if (injected && injected.trim()) return path.resolve(injected);
  return path.join(os.homedir(), '.minimax', 'plugin-data', 'gemini-cli-bridge');
}

function ledgerFile() {
  return path.join(dataDir(), 'usage.jsonl');
}

/** Anade una linea de uso. Nunca debe romper la consulta original. */
function appendUsage(record) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.appendFileSync(ledgerFile(), `${JSON.stringify(record)}\n`);
    return true;
  } catch {
    return false;
  }
}

/** Lee el registro completo, ignorando lineas corruptas. */
function readUsage() {
  let raw = '';
  try {
    raw = fs.readFileSync(ledgerFile(), 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') out.push(parsed);
    } catch {
      /* linea corrupta: se ignora */
    }
  }
  return out;
}

/** Divide un id de modelo en modelo base y esfuerzo, sin importar cual se uso. */
function normalize(model, effort) {
  let base = typeof model === 'string' ? model.trim() : '';
  let resolved = typeof effort === 'string' ? effort.trim().toLowerCase() : '';
  const suffix = base.match(EFFORT_SUFFIX);
  if (suffix) {
    resolved = suffix[1];
    base = base.replace(EFFORT_SUFFIX, '');
  }
  if (!resolved || !EFFORTS.includes(resolved)) resolved = 'low';
  return { model: base || 'gemini-4-hydrogen', effort: resolved };
}

function labelFor(model) {
  const base = typeof model === 'string' ? model.replace(EFFORT_SUFFIX, '') : '';
  if (base === 'gemini-4-hydrogen') return 'Gemini 4 Hydrogen';
  const words = base.replace(/[-_]/g, ' ').trim();
  if (!words) return 'Gemini';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Agrega el registro por combinacion modelo/esfuerzo.
 * Devuelve el contrato que consume el Visualizer.
 */
function summarize(records) {
  const groups = new Map();
  let totalCalls = 0;
  let totalTokens = 0;
  let durationSum = 0;

  for (const rec of records) {
    const norm = normalize(rec.model, rec.effort);
    const key = `${norm.model}::${norm.effort}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        id: key,
        model: norm.model,
        effort: norm.effort,
        model_label: labelFor(norm.model),
        calls: 0,
        duration_sum_s: 0,
        input_tokens: 0,
        output_tokens: 0,
        thinking_tokens: 0,
        total_tokens: 0,
        last_conversation_id: null,
      };
      groups.set(key, g);
    }
    g.calls += 1;
    g.duration_sum_s += Number(rec.duration_seconds) || 0;
    g.input_tokens += Number(rec.input_tokens) || 0;
    g.output_tokens += Number(rec.output_tokens) || 0;
    g.thinking_tokens += Number(rec.thinking_tokens) || 0;
    g.total_tokens += Number(rec.total_tokens) || 0;
    if (rec.conversation_id) g.last_conversation_id = rec.conversation_id;
    totalCalls += 1;
    totalTokens += Number(rec.total_tokens) || 0;
    durationSum += Number(rec.duration_seconds) || 0;
  }

  const rows = Array.from(groups.values()).map((g) => ({
    id: g.id,
    model: g.model,
    effort: g.effort,
    model_label: g.model_label,
    calls: g.calls,
    avg_duration_s: g.calls ? Math.round((g.duration_sum_s / g.calls) * 10) / 10 : 0,
    avg_input_tokens: g.calls ? Math.round(g.input_tokens / g.calls) : 0,
    avg_output_tokens: g.calls ? Math.round(g.output_tokens / g.calls) : 0,
    avg_thinking_tokens: g.calls ? Math.round(g.thinking_tokens / g.calls) : 0,
    total_tokens: g.total_tokens,
    last_conversation_id: g.last_conversation_id,
  }));

  rows.sort((a, b) => b.calls - a.calls || a.model.localeCompare(b.model) || a.effort.localeCompare(b.effort));

  return {
    generated_at: new Date().toISOString(),
    source: 'registro de consultas al CLI de Gemini (usage.jsonl del plugin)',
    totals: {
      calls: totalCalls,
      total_tokens: totalTokens,
      avg_duration_s: totalCalls ? Math.round((durationSum / totalCalls) * 10) / 10 : 0,
      combinations: rows.length,
    },
    rows,
  };
}

module.exports = { appendUsage, readUsage, summarize, normalize, labelFor, EFFORTS };
