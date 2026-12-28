import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

let cachedKey = null;

function machineId() {
  if (process.env.LSM_MACHINE_ID) return process.env.LSM_MACHINE_ID;
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf8', timeout: 5000, windowsHide: true },
      );
      const m = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]+)/.exec(out);
      if (m) return m[1].trim();
    } else {
      const id = fs.readFileSync('/etc/machine-id', 'utf8').trim();
      if (id) return id;
    }
  } catch {
    // fall through to host name
  }
  return `${os.hostname()}|${os.userInfo().username}`;
}

function key() {
  if (!cachedKey) cachedKey = crypto.scryptSync(machineId(), 'lsm-v1-salt', 32);
  return cachedKey;
}

// AES-256-GCM with a key derived from this machine's id. The database alone is
// not enough to read a stored password on another machine.
export function encryptSecret(plain) {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return 'v1:' + Buffer.concat([iv, tag, ct]).toString('base64');
}

export function decryptSecret(enc) {
  if (!enc) return '';
  try {
    const raw = Buffer.from(String(enc).replace(/^v1:/, ''), 'base64');
    if (raw.length < 29) return '';
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ct = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
