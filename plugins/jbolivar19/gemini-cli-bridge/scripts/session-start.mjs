#!/usr/bin/env node
/**
 * SessionStart: asegura que el puente OpenAI-compatible este escuchando antes de
 * que MiniMax Code intente usar el proveedor `gemini-cli-bridge`.
 *
 * Fallo abierto: si el puente no arranca, la sesion sigue normal y el proveedor
 * simply responde con un error claro en vez de romper el inicio.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

/* PLUGIN_ROOT lo inyecta el runtime, pero se deduce de la ubicacion del propio
   script para que el hook tambien funcione cuando se ejecuta a mano. */
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT =
  process.env.PLUGIN_ROOT || process.env.MINIMAX_PLUGIN_ROOT || path.resolve(SCRIPT_DIR, '..');
const PORT = Number(process.env.GEMINI_BRIDGE_PORT || 8789);
const HEALTH_TIMEOUT_MS = 1500;

function dataDir() {
  const injected = process.env.PLUGIN_DATA || process.env.MINIMAX_PLUGIN_DATA;
  if (injected && injected.trim()) return path.resolve(injected);
  return path.join(process.env.USERPROFILE || process.env.HOME || '', '.minimax', 'plugin-data', 'gemini-cli-bridge');
}

function healthy() {
  return new Promise((resolve) => {
    const req = fetch(`http://127.0.0.1:${PORT}/__health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
      .then((r) => r.ok)
      .catch(() => false);
    req.then(resolve, () => resolve(false));
  });
}

function startBridge() {
  const script = path.join(PLUGIN_ROOT, 'scripts', 'bridge.mjs');
  const child = spawn(process.execPath, [script, '--port', String(PORT)], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PLUGIN_DATA: dataDir() },
  });
  child.on('error', () => {});
  child.unref();
}

async function main() {
  if (!PLUGIN_ROOT) return 0;
  if (!(await healthy())) {
    try {
      startBridge();
    } catch {
      /* fallo abierto */
    }
  }
  return 0;
}

main().then(
  () => {
    process.exitCode = 0;
  },
  () => {
    process.exitCode = 0;
  },
);
