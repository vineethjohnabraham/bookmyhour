// Loaded first by server.js and seed.js. Reads .env (also when a host such as
// cPanel starts the app directly, without `npm start`) and sets the timezone.
import fs from 'node:fs';
import path from 'node:path';

const file = path.join(import.meta.dirname, '.env');
if (fs.existsSync(file)) {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(file); // values already set by the host win
  } else {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([\w.]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m || line.trim().startsWith('#') || m[1] in process.env) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

process.env.TZ ||= 'Asia/Kolkata';
