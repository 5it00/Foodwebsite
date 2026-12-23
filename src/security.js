const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { db } = require('./db');

const scrypt = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':');
  const actual = await scrypt(password, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(actual, Buffer.from(key, 'hex'));
}

const newToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// One secret per installation, used to sign form tokens.
db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('csrf_secret', ?)").run(newToken());
const secret = db.prepare("SELECT value FROM settings WHERE key = 'csrf_secret'").get().value;

const csrfFor = (sid) => crypto.createHmac('sha256', secret).update(sid).digest('base64url');
function csrfOk(sid, given) {
  const expected = Buffer.from(csrfFor(sid));
  const actual = Buffer.from(String(given || ''));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

module.exports = { hashPassword, checkPassword, newToken, hashToken, csrfFor, csrfOk };
