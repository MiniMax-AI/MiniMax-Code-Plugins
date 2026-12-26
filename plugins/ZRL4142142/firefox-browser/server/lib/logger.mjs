import fs from 'node:fs';
import path from 'node:path';

export function createLogger(file) {
  let disabled = !file;
  function write(level, args) {
    if (disabled) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const text = args
        .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.stack || a.message : JSON.stringify(a)))
        .join(' ');
      fs.appendFileSync(file, `${new Date().toISOString()} [${process.pid}] ${level} ${text}\n`);
    } catch {
      disabled = true;
    }
  }
  const log = (...args) => write('INFO', args);
  log.warn = (...args) => write('WARN', args);
  log.error = (...args) => write('ERROR', args);
  log.file = file;
  return log;
}
