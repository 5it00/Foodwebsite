const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db } = require('./db');
const { hashPassword } = require('./security');
const { DATA_DIR, MIN_PASSWORD } = require('./config');

const { addSamples } = require('./samples');
const { addSamplePhotos } = require('./sample-photos');

async function seed() {
  if (process.env.NO_SAMPLES !== '1') { addSamples(); addSamplePhotos(); }

  // The only way to become an admin is to be created here.
  if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
    const email = process.env.ADMIN_EMAIL || 'admin@food.local';
    const chosen = process.env.ADMIN_PASSWORD;
    if (chosen && chosen.length < MIN_PASSWORD) throw new Error(`ADMIN_PASSWORD needs at least ${MIN_PASSWORD} characters`);
    const password = chosen || crypto.randomBytes(12).toString('base64url');
    db.prepare("INSERT INTO users (name, email, phone, password_hash, role, created_at) VALUES ('Admin', ?, '', ?, 'admin', ?)")
      .run(email, await hashPassword(password), Date.now());
    if (!chosen) {
      const file = path.join(DATA_DIR, 'admin-login.txt');
      fs.writeFileSync(file, `Admin login\nEmail: ${email}\nPassword: ${password}\n`);
      console.log(`Admin account created. The login is saved in ${file}`);
    }
  }
}

module.exports = { seed };
