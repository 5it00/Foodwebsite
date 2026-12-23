const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = process.env.PORT !== undefined ? Number(process.env.PORT) : 3100;

module.exports = {
  CURRENCY: '$',
  CURRENCY_CODE: 'USD', // for online payments. Change it together with CURRENCY.
  PORT,
  // Only this computer can open the site unless HOST is changed.
  HOST: process.env.HOST || '127.0.0.1',
  BASE_URL: process.env.BASE_URL || `http://localhost:${PORT}`,
  DATA_DIR,
  DB_PATH: path.join(DATA_DIR, 'food.db'),
  OUTBOX_DIR: path.join(DATA_DIR, 'outbox'),
  PHOTO_DIR: path.join(DATA_DIR, 'photos'),
  MAX_UPLOAD: 15 * 1024 * 1024,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  SESSION_DAYS: 30,
  MIN_PASSWORD: 8,
  MAX_PASSWORD: 200,
  LOGIN_MAX_FAILS: 5,
  LOGIN_LOCK_MINUTES: 15,
  RESET_LINK_MINUTES: 60,
};
