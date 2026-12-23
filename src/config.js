const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = process.env.PORT !== undefined ? Number(process.env.PORT) : 3100;

// To add a currency, add a line here. Amounts always have two decimals.
const MONEY = { EGP: ['EGP ', 'ج.م'], USD: ['$', ''] };
const CODE = process.env.CURRENCY || 'EGP';
if (!Object.hasOwn(MONEY, CODE)) throw new Error(`Unknown currency ${CODE}. Add it in src/config.js.`);

module.exports = {
  CURRENCY: MONEY[CODE][0],
  CURRENCY_ARABIC: MONEY[CODE][1], // written after the amount. Empty keeps the English way.
  CURRENCY_CODE: CODE, // for online payments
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
