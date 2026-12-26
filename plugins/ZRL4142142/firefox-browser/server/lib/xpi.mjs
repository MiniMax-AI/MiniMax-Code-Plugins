import fs from 'node:fs';
import path from 'node:path';
import { createZip } from './zip.mjs';
import { EXTENSION_DIR, DIST_DIR, xpiFileName } from './paths.mjs';

function listFiles(dir, rel = '') {
  const out = [];
  const entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(dir, child));
    else if (entry.isFile()) out.push(child);
  }
  return out;
}

export function buildXpi({ extensionDir = EXTENSION_DIR, outFile, log = () => {} } = {}) {
  const manifestPath = path.join(extensionDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const target = outFile || path.join(DIST_DIR, xpiFileName(manifest.version));
  const files = listFiles(extensionDir);
  files.sort((a, b) => (a === 'manifest.json' ? -1 : 0) - (b === 'manifest.json' ? -1 : 0) || a.localeCompare(b));
  const entries = files.map((name) => ({ name, data: fs.readFileSync(path.join(extensionDir, name)) }));
  const zip = createZip(entries, { date: new Date('2026-01-01T00:00:00Z') });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, zip);
  log(`built ${target} (${zip.length} bytes, ${entries.length} files)`);
  return { outFile: target, files: entries.length, bytes: zip.length, version: manifest.version };
}
