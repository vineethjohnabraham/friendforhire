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

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 18) logError(new Error('FriendsForHire needs Node.js 20 or newer. In Setup Node.js App choose version 22.x or 20.x, then Restart.'));

process.on('uncaughtException', (err) => { logError(err); process.exit(1); });
process.on('unhandledRejection', (err) => { logError(err); process.exit(1); });

// server.bundle.mjs has every library built in, so the host needs no npm install.
// Without it (on your own computer) the normal server.js is used.
import(fs.existsSync(path.join(__dirname, 'server.bundle.mjs')) ? './server.bundle.mjs' : './server.js').catch((err) => {
  logError(err);
  process.exit(1);
});
