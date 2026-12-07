// Startup file for cPanel "Setup Node.js App" (Phusion Passenger).
// Passenger loads the startup file with require(), so this small CommonJS file
// loads the real (ES module) server. If starting fails, the error is also saved
// to startup-error.log in this folder, so it can be read in cPanel's File Manager.
const fs = require('node:fs');
const path = require('node:path');

function logError(err) {
  const text = `[${new Date().toISOString()}] Node ${process.version}\n${err?.stack || err}\n\n`;
  try { fs.appendFileSync(path.join(__dirname, 'startup-error.log'), text); } catch { /* ignore */ }
  console.error(text);
}

process.on('uncaughtException', (err) => { logError(err); process.exit(1); });
process.on('unhandledRejection', (err) => { logError(err); process.exit(1); });

import('./server.js').catch((err) => {
  logError(err);
  process.exit(1);
});
