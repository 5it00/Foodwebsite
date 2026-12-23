// A copy of the data every day, for the last 14 days, plus every photo. Copy data/backup to another place as well.
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const { DATA_DIR, PHOTO_DIR } = require('./config');

const KEEP = 14;
function backUp() {
  try {
    const dir = path.join(DATA_DIR, 'backup', 'daily');
    const photos = path.join(DATA_DIR, 'backup', 'photos');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `food-${new Date().toLocaleDateString('sv-SE')}.db`);
    if (fs.existsSync(file)) return;
    fs.rmSync(`${file}.part`, { force: true });
    db.prepare('VACUUM INTO ?').run(`${file}.part`);
    fs.renameSync(`${file}.part`, file); // a half-written copy never looks finished
    if (fs.existsSync(PHOTO_DIR)) fs.cpSync(PHOTO_DIR, photos, { recursive: true, force: false });
    for (const old of fs.readdirSync(dir).filter((f) => /^food-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -KEEP)) fs.rmSync(path.join(dir, old));
  } catch (e) { console.error('The daily backup failed:', e.message); }
}
module.exports = { backUp };
