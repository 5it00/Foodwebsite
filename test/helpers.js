// Shared by the tests: starts the site with a temporary database, never the real one.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { before, after } = require('node:test');
const assert = require('node:assert/strict');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'food-test-'));
const ADMIN = { email: 'boss@example.com', password: 'test-admin-pass' };
process.env.CURRENCY ??= 'USD'; // the tests count in $, except test/currency.test.js
Object.assign(process.env, { DATA_DIR, PORT: '0', HOST: '127.0.0.1', ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password });

const { start } = require('../server');
const { db } = require('../src/db');
let server;
let base;
before(async () => { server = await start(); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.closeAllConnections(); server.close(); db.close(); fs.rmSync(DATA_DIR, { recursive: true, force: true }); });

class Browser {
  cookie = '';
  async send(url, options = {}) {
    const res = await fetch(base + url, { redirect: 'manual', ...options, headers: { cookie: this.cookie, ...options.headers } });
    const set = res.headers.getSetCookie();
    for (const c of set) { const [name] = c.split("="); this.jar = { ...this.jar, [name]: c.split(";")[0] }; }
    this.cookie = Object.values(this.jar ?? {}).join("; ");
    return { status: res.status, to: res.headers.get('location'), headers: res.headers, body: (await res.text()).replaceAll('&#39;', "'") };
  }
  get(url) { return this.send(url); }
  async post(url, form, { from = '/login', csrf } = {}) {
    if (csrf === undefined) csrf = /name="_csrf" value="([^"]+)"/.exec((await this.get(from)).body)?.[1] ?? '';
    return this.send(url, { method: 'POST', body: new URLSearchParams({ ...form, _csrf: csrf }) });
  }
  // files: [[field, Buffer], ...]
  async upload(url, form, files, { from }) {
    const body = new FormData();
    const csrf = /name="_csrf" value="([^"]+)"/.exec((await this.get(from)).body)[1];
    for (const [k, v] of Object.entries({ ...form, _csrf: csrf })) body.append(k, v);
    for (const [field, data] of files) body.append(field, new Blob([data]), 'my photo.jpg');
    return this.send(url, { method: 'POST', body });
  }
  login(email, password, next = '') { return this.post('/login', { email, password, next }); }
}

let n = 0;
async function newCustomer(extra = {}) {
  const browser = new Browser();
  const details = { name: 'Lina Test', email: `lina${++n}@example.com`, phone: '+970 599 123 456', password: 'long-enough-1', ...extra };
  const res = await browser.post('/signup', details, { from: '/signup' });
  return { browser, details, res };
}
async function admin() {
  const browser = new Browser();
  assert.equal((await browser.login(ADMIN.email, ADMIN.password)).to, '/admin');
  return browser;
}
const emails = () => (fs.existsSync(path.join(DATA_DIR, 'outbox')) ? fs.readdirSync(path.join(DATA_DIR, 'outbox')) : [])
  .map((f) => fs.readFileSync(path.join(DATA_DIR, 'outbox', f), 'utf8'));
const resetLink = (email) => /\/reset\?token=[\w-]+/.exec(emails().findLast((m) => m.includes(`To: ${email}`)))[0];
const count = (table) => db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;

const one = (sql, ...args) => db.prepare(sql).get(...args);
const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), chunk('tEXt', Buffer.from('Location\0SECRETPLACE')), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 200, 30, 30]))), chunk('IEND', Buffer.alloc(0))]);

// Open all day, so tests don't depend on the clock
before(() => require('../src/restaurant').save({ hours: Array(7).fill(['00:00', '00:00']) }));

const dishId = (name) => one('SELECT id FROM dishes WHERE name = ?', name).id;
const choiceId = (dish, name) => one('SELECT id FROM choices WHERE dish_id = ? AND name = ?', dishId(dish), name).id;
const ADDRESS = { address: 'new', city: 'City', area: 'Area', street: 'Street', building: '1', phone: '0599123456', save: '1' };
const fillCart = (browser, name = 'Grilled Chicken Plate', form = {}) => (async () => browser.post('/cart/add', { dish: dishId(name), ...form }, { from: (await browser.get('/account')).status === 200 ? '/account' : '/login' }))();
async function checkout(browser, form = {}) {
  const { body } = await browser.get('/checkout');
  const of = (name) => new RegExp(`name="${name}" value="([^"]*)"`).exec(body)?.[1] ?? '';
  return browser.post('/checkout', { key: of('key'), total: of('total'), ...ADDRESS, ...form }, { from: '/account' });
}
async function order(name, form) {
  const { browser, details } = await newCustomer();
  await fillCart(browser, name, form);
  const res = await checkout(browser);
  assert.equal(res.status, 303);
  return { browser, details, id: Number(/order\/(\d+)/.exec(res.to)[1]) };
}
async function deliver(boss, id) {
  for (const status of ['Preparing', 'On the way', 'Delivered']) await boss.post('/admin/orders/move', { id, status }, { from: `/admin/order/${id}` });
}

module.exports = { one, PNG, dishId, choiceId, ADDRESS, fillCart, checkout, order, deliver, db, DATA_DIR, ADMIN, Browser, newCustomer, admin, emails, resetLink, count };
