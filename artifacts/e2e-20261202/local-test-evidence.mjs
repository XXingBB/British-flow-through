// Preserve only console messages from the isolated E2E launcher, not HTTP bodies.
import fs from 'node:fs';
import { format } from 'node:util';
import { fileURLToPath } from 'node:url';
const logFile = fileURLToPath(new URL('./local-server.log', import.meta.url));
for (const level of ['log', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    original(...args);
    try { fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${level}: ${format(...args)}\n`, 'utf8'); }
    catch { /* Console remains available if artifact disk writes fail. */ }
  };
}
