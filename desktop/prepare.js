// Copies the built editor (../docs/app) next to the desktop shell so it can be packaged.
const fs = require('node:fs'), path = require('node:path');
const from = path.join(__dirname, '..', 'docs', 'app'), to = path.join(__dirname, 'app');
if (!fs.existsSync(path.join(from, 'index.html'))) { console.error('Editor build not found in ' + from); process.exit(1); }
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
fs.rmSync(path.join(to, 'sw.js'), { force: true }); // the desktop app needs no offline worker
console.log('editor copied to desktop/app');
