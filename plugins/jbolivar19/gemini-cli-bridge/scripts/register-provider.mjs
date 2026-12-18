#!/usr/bin/env node
/**
 * Registra (o actualiza) el proveedor `gemini-cli-bridge` en el config.yaml de
 * MiniMax Code y retira el proveedor `google-gemini` que dejo el plugin eliminado.
 *
 * El bloque generado es un hijo de `custom_provider` y apunta al puente local
 * (127.0.0.1:8789), que traduce las peticiones OpenAI de MCode al CLI de Gemini.
 *
 *   node register-provider.mjs           -> registra/actualiza
 *   node register-provider.mjs --remove  -> quita el bloque
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CFG =
  process.env.MCODE_CONFIG ||
  path.join(process.env.USERPROFILE || os.homedir(), '.minimax', 'config.yaml');

const PROVIDER_ID = 'gemini-cli-bridge';
const LEGACY_PROVIDER_ID = 'google-gemini';
const PORT = Number(process.env.GEMINI_BRIDGE_PORT || 8789);

/* Modelos del CLI de Gemini. El identificador base admite el selector de
   esfuerzo; las variantes fijan un nivel concreto (son IDs reales del CLI). */
const MODELS = [
  ['gemini-4-hydrogen', 'Gemini 4 Hydrogen (Antigravity CLI)', true],
  ['gemini-4-hydrogen-low', 'Gemini 4 Hydrogen (Low)', false],
  ['gemini-4-hydrogen-medium', 'Gemini 4 Hydrogen (Medium)', false],
  ['gemini-4-hydrogen-high', 'Gemini 4 Hydrogen (High)', false],
  ['gemini-4-hydrogen-xhigh', 'Gemini 4 Hydrogen (XHigh)', false],
];

function blockLines() {
  const lines = [];
  lines.push('  # --- Gemini CLI (Antigravity CLI): modelos de Gemini ------------------');
  lines.push('  # Puente local que traduce las peticiones OpenAI de MCode al binario');
  lines.push('  # real del CLI de Gemini. Se levanta solo al iniciar sesion.');
  lines.push(`  ${PROVIDER_ID}:`);
  lines.push('    name: Gemini CLI (Antigravity)');
  lines.push('    kind: custom');
  lines.push('    enabled: true');
  lines.push('    api: openai-completions');
  lines.push('    options:');
  lines.push(`      baseURL: http://127.0.0.1:${PORT}/v1`);
  lines.push('      authMode: api-key');
  lines.push('      # Placeholder: el puente autentica con la sesion de Google del CLI.');
  lines.push('      apiKey: local-gemini-cli-bridge');
  lines.push('    models:');
  for (const [id, name, withEffort] of MODELS) {
    lines.push(`      ${id}:`);
    lines.push(`        name: "${name}"`);
    lines.push('        configuration_source: discovered');
    lines.push('        enabled: true');
    lines.push('        attachment: false');
    lines.push('        tool_call: false');
    lines.push('        reasoning: true');
    lines.push('        modalities:');
    lines.push('          input:');
    lines.push('            - text');
    lines.push('          output:');
    lines.push('            - text');
    lines.push('        limit:');
    lines.push('          context: 1048576');
    lines.push('          output: 65536');
    if (withEffort) {
      lines.push('        thinking:');
      lines.push('          effortOptions:');
      lines.push('            - low');
      lines.push('            - medium');
      lines.push('            - high');
      lines.push('            - xhigh');
      lines.push('            - max');
      lines.push('        thinking_config:');
      lines.push('          mode: forced_on');
    }
  }
  return lines;
}

const isKey = (line, indent) =>
  new RegExp(`^ {'${indent}'}[A-Za-z0-9._-]+:\\s*$`).test(line);

/**
 * Localiza el bloque de un proveedor dentro de `custom_provider`.
 * Devuelve null si no existe. El bloque va desde la linea del proveedor hasta
 * justo antes del siguiente proveedor hermano.
 */
function providerBlock(lines, cpStart, cpEnd, id) {
  const header = new RegExp(`^  ${id}:\\s*$`);
  let start = -1;
  for (let i = cpStart + 1; i < cpEnd; i += 1) {
    if (header.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start === -1) return null;

  let end = cpEnd;
  for (let i = start + 1; i < cpEnd; i += 1) {
    if (isKey(lines[i], 2)) {
      end = i;
      break;
    }
  }
  /* Los comentarios que preceden al bloque son suyos (p.ej. "# managed-by: ..."). */
  let head = start;
  while (head > cpStart + 1 && /^\s*#/.test(lines[head - 1])) head -= 1;
  return { head, start, end };
}

function main() {
  const remove = process.argv.includes('--remove');
  if (!fs.existsSync(CFG)) {
    console.error(`No se encontro el config: ${CFG}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(CFG, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);

  /* 1. Localizar la seccion custom_provider y sus hijos. */
  const cpStart = lines.findIndex((l) => /^custom_provider:\s*$/.test(l));
  if (cpStart === -1) {
    console.error('No se encontro la seccion custom_provider en config.yaml');
    process.exit(1);
  }
  let cpEnd = lines.length;
  for (let i = cpStart + 1; i < lines.length; i += 1) {
    if (/^[A-Za-z_][A-Za-z0-9_]*:\s*$/.test(lines[i])) {
      cpEnd = i;
      break;
    }
  }

  /* 2. Retirar el proveedor heredado (lo dejaba el plugin eliminado). */
  const legacy = providerBlock(lines, cpStart, cpEnd, LEGACY_PROVIDER_ID);
  if (legacy) {
    lines.splice(legacy.head, legacy.end - legacy.head);
    console.log(`Proveedor ${LEGACY_PROVIDER_ID} retirado de config.yaml.`);
  }

  /* 3. Reemplazar el bloque previo de este proveedor, si habia uno. */
  cpEnd = Math.min(cpEnd, lines.length);
  const current = providerBlock(lines, cpStart, cpEnd, PROVIDER_ID);
  if (current) {
    lines.splice(current.head, current.end - current.head);
    console.log(`Bloque anterior de ${PROVIDER_ID} reemplazado.`);
  }

  /* 4. Insertar como primer hijo de custom_provider. */
  if (!remove) {
    const at = cpStart + 1;
    lines.splice(at, 0, ...blockLines());
    console.log(`Proveedor ${PROVIDER_ID} registrado con ${MODELS.length} modelo(s).`);
  }

  const next = lines.join(eol).replace(/(\r?\n){3,}/g, eol + eol);
  const bak = `${CFG}.bak-${PROVIDER_ID}`;
  if (!fs.existsSync(bak)) fs.writeFileSync(bak, raw, 'utf8');
  fs.writeFileSync(CFG, next, 'utf8');
  console.log('Backup:', bak);
  if (!remove) {
    console.log('Reinicia MiniMax Code para que el selector cargue los modelos nuevos.');
  }
}

main();
