#!/usr/bin/env node
// MiniMax Code Firefox bridge: Native Messaging host <-> local TCP bridge.
// This file is copied into the per-user data directory and launched by Firefox
// through a generated launcher script (no external dependencies).
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';

const PORT = Number(process.env.MCODE_FIREFOX_BRIDGE_PORT || 0);
const TOKEN = String(process.env.MCODE_FIREFOX_BRIDGE_TOKEN || '');
const LOG_FILE = String(process.env.MCODE_FIREFOX_HOST_LOG || '');
const HOST = '127.0.0.1';
const VERSION = '1.0.0';
const MAX_FROM_EXTENSION = 512 * 1024 * 1024;
const IS_LE = os.endianness() === 'LE';

function log(...args) {
  if (!LOG_FILE) return;
  try {
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} [native-host ${process.pid}] ${args.join(' ')}\n`);
  } catch {}
}

if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535 || !TOKEN) {
  log('missing bridge port/token in environment');
  process.exit(2);
}

let socket = null;
let exiting = false;
let input = Buffer.alloc(0);

function exitHost(code, reason) {
  if (exiting) return;
  exiting = true;
  if (reason) log('exit:', reason);
  try {
    socket?.destroy();
  } catch {}
  process.exitCode = code;
  setTimeout(() => process.exit(code), 25);
}

function writeNative(msg) {
  let body;
  try {
    body = Buffer.from(JSON.stringify(msg), 'utf8');
  } catch (e) {
    log('serialize failed', e?.message || e);
    return;
  }
  const header = Buffer.alloc(4);
  if (IS_LE) header.writeUInt32LE(body.length, 0);
  else header.writeUInt32BE(body.length, 0);
  try {
    process.stdout.write(Buffer.concat([header, body]));
  } catch (e) {
    log('stdout write failed', e?.message || e);
    exitHost(0, 'stdout closed');
  }
}

function readLen(buf) {
  return IS_LE ? buf.readUInt32LE(0) : buf.readUInt32BE(0);
}

process.stdin.on('data', (chunk) => {
  input = input.length ? Buffer.concat([input, chunk]) : chunk;
  while (input.length >= 4) {
    const len = readLen(input);
    if (len > MAX_FROM_EXTENSION) {
      exitHost(1, `oversized message ${len}`);
      return;
    }
    if (input.length < 4 + len) break;
    const raw = input.subarray(4, 4 + len);
    input = input.subarray(4 + len);
    let msg;
    try {
      msg = JSON.parse(raw.toString('utf8'));
    } catch (e) {
      log('bad native message JSON', e?.message || e);
      continue;
    }
    if (socket && !socket.destroyed) socket.write(`${JSON.stringify({ type: 'native', msg })}\n`);
    else log('dropping native message: bridge not connected');
  }
});
process.stdin.on('end', () => exitHost(0, 'stdin ended'));
process.stdin.on('error', () => exitHost(0, 'stdin error'));
process.stdout.on('error', () => exitHost(0, 'stdout error'));

socket = net.createConnection({ host: HOST, port: PORT });
socket.setNoDelay(true);
socket.setEncoding('utf8');
let outbuf = '';
socket.on('connect', () => {
  log(`connected to bridge 127.0.0.1:${PORT}`);
  socket.write(
    `${JSON.stringify({ type: 'host_hello', token: TOKEN, pid: process.pid, hostname: os.hostname(), version: VERSION })}\n`,
  );
});
socket.on('data', (chunk) => {
  outbuf += chunk;
  let idx;
  while ((idx = outbuf.indexOf('\n')) >= 0) {
    const line = outbuf.slice(0, idx);
    outbuf = outbuf.slice(idx + 1);
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg?.type === 'native') writeNative(msg.msg);
  }
});
socket.on('error', (e) => {
  log('bridge error', e?.code || e?.message || String(e));
  if (!exiting) setTimeout(() => exitHost(1, 'bridge unreachable'), 10);
});
socket.on('close', () => exitHost(0, 'bridge closed'));
process.on('SIGTERM', () => exitHost(0, 'SIGTERM'));
process.on('SIGINT', () => exitHost(0, 'SIGINT'));
