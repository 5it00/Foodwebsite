// Discount codes, delivery areas, reports, alerts, policies, email and backups
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
process.env.MAIL_RETRY = '20';
const { one, dishId, ADDRESS, fillCart, checkout, order, deliver, db, DATA_DIR, Browser, newCustomer, admin, emails } = require('./helpers');
const { restaurant, save } = require('../src/restaurant');

const DISH = 'Grilled Chicken Plate'; // $12.50, and $3.00 delivery
const addCode = async (boss, form) => boss.post('/admin/discounts/save', { kind: 'percent', value: '10', ...form }, { from: '/admin/discounts' });
const useCode = (browser, code) => browser.post('/cart/code', { code }, { from: '/cart' });
const dayAway = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE');

/* Discount codes */
test('a code lowers the food price, and the order and email keep the amount', async () => {
  const boss = await admin();
  assert.equal((await addCode(boss, { code: 'welcome10' })).status, 303);
  const { browser, details } = await newCustomer();
  await fillCart(browser, DISH);
  assert.equal((await useCode(browser, ' Welcome10 ')).status, 303);
  for (const url of ['/cart', '/checkout']) { const { body } = await browser.get(url); assert.ok(body.includes('-$1.25') && body.includes('$14.25'), url); }
  const id = Number(/order\/(\d+)/.exec((await checkout(browser)).to)[1]);
  await boss.post('/admin/discounts/save', { id: one("SELECT id FROM discounts WHERE code = 'WELCOME10'").id, code: 'WELCOME10', kind: 'percent', value: '50' }, { from: '/admin/discounts' });
  assert.ok((await browser.get(`/order/${id}`)).body.includes('$14.25'));
  const mail = emails().find((m) => m.includes(details.email));
  assert.ok(mail.includes('Discount WELCOME10: -$1.25') && mail.includes('Total: $14.25'));
  await fillCart(browser, DISH);
  assert.ok((await browser.get('/cart')).body.includes('$15.50')); // the code was for that order only
});
test('codes that can\'t be used say why', async () => {
  const boss = await admin();
  for (const form of [{ code: 'OLD1', ends: dayAway(-2) }, { code: 'SOON', starts: dayAway(2) }, { code: 'BIG', minimum: '50' }, { code: 'STOP' }, { code: 'TODAY', starts: dayAway(0), ends: dayAway(0) }]) assert.equal((await addCode(boss, form)).status, 303, form.code);
  await boss.post('/admin/discounts/stop', { id: one("SELECT id FROM discounts WHERE code = 'STOP'").id, stopped: '1' }, { from: '/admin/discounts' });
  const b = new Browser();
  await fillCart(b, DISH);
  for (const [code, why] of [['NOPE', /don't know this code/], ['OLD1', /has ended/], ['SOON', /doesn't work yet/], ['BIG', /\$50\.00 or more/], ['STOP', /has ended/]]) {
    const res = await useCode(b, code);
    assert.equal(res.status, 422, code);
    assert.match(res.body, why);
  }
  assert.equal((await useCode(b, 'TODAY')).status, 303);
});
test('a code has a limit, and once for each customer. A cancelled order gives it back', async () => {
  const boss = await admin();
  await addCode(boss, { code: 'ONCE', once_each: '1', max_uses: '2' });
  const first = await newCustomer();
  const buy = async (b) => { await fillCart(b, DISH); const used = await useCode(b, 'ONCE'); return used.status === 303 ? Number(/order\/(\d+)/.exec((await checkout(b)).to)[1]) : used.body; };
  const id = await buy(first.browser);
  assert.match(await buy(first.browser), /already used this code/);
  await first.browser.post('/order/cancel', { id }, { from: '/account' });
  assert.equal(typeof await buy(first.browser), 'number');
  assert.equal(typeof await buy((await newCustomer()).browser), 'number');
  assert.match(await buy((await newCustomer()).browser), /used up/);
});
test('a code stopped during checkout changes the total before the order is placed', async () => {
  const boss = await admin();
  await addCode(boss, { code: 'GONE' });
  const { browser } = await newCustomer();
  await fillCart(browser, DISH);
  await useCode(browser, 'GONE');
  const { body } = await browser.get('/checkout');
  const form = { ...ADDRESS, key: /name="key" value="([^"]+)/.exec(body)[1], total: /name="total" value="(\d+)/.exec(body)[1] };
  await boss.post('/admin/discounts/stop', { id: one("SELECT id FROM discounts WHERE code = 'GONE'").id, stopped: '1' }, { from: '/admin/discounts' });
  const res = await browser.post('/checkout', form, { from: '/cart' });
  assert.equal(res.status, 409);
  assert.ok(res.body.includes('This code has ended') && res.body.includes('$15.50'));
});
test('the total never goes below the delivery fee, and a visitor keeps the code at login', async () => {
  const boss = await admin();
  await addCode(boss, { code: 'HUGE', kind: 'amount', value: '500' });
  const { details } = await newCustomer();
  const visitor = new Browser();
  await fillCart(visitor, DISH);
  await useCode(visitor, 'HUGE');
  await visitor.login(details.email, details.password);
  const { body } = await visitor.get('/cart');
  assert.ok(body.includes('-$12.50') && body.includes('<dd>$3.00</dd></div></dl>'));
});
test('bad codes are refused, and customers can\'t open the pages', async () => {
  const boss = await admin();
  for (const bad of [{ code: 'A' }, { code: 'A B C' }, { value: '0' }, { value: '101' }, { value: '1.5' }, { starts: '2026-13-01' }, { starts: '2026-12-10', ends: '2026-12-01' }, { minimum: 'x' }, { max_uses: '-1' }, { code: 'welcome10' }]) {
    assert.equal((await addCode(boss, { code: 'FINE', ...bad })).status, 422, JSON.stringify(bad));
  }
  const { browser } = await newCustomer();
  for (const url of ['/admin/discounts', '/admin/reports', '/admin/reports/csv', '/admin/arabic', '/admin/policies', '/admin/email', '/admin/orders/latest']) assert.equal((await browser.get(url)).status, 403, url);
});

/* Delivery areas */
test('only listed areas can order', async () => {
  const boss = await admin();
  const { browser } = await newCustomer();
  await fillCart(browser, DISH);
  await checkout(browser); // saves an address in "Area"
  save({ areas: ['Old Town', 'North <b>'] });
  await fillCart(browser, DISH);
  const { body } = await browser.get('/checkout');
  assert.ok(body.includes('disabled') && body.includes('North &lt;b&gt;') && body.includes("We don't deliver to this area."));
  const saved = one('SELECT MAX(id) id FROM addresses').id;
  assert.equal((await checkout(browser, { address: saved })).status, 422);
  assert.equal((await checkout(browser, { area: 'Far Away' })).status, 422);
  assert.equal((await checkout(browser, { area: 'old town' })).status, 303);
  const form = { name: 'A', about: 'B', fee: '3', minimum: '10', minutes: '30', areas: ' Center \n\ncenter\nWest  Side', ...Object.fromEntries(Array.from({ length: 7 }, (_, i) => [[`open_${i}`, '00:00'], [`close_${i}`, '00:00']]).flat()) };
  assert.equal((await boss.post('/admin/restaurant', form, { from: '/admin' })).status, 303);
  assert.deepEqual(restaurant().areas, ['center', 'West Side']);
  save({ name: 'My Restaurant', about: 'Food', areas: [] });
});

/* Reports */
test('reports add up, leave out cancelled orders, and download safely', async () => {
  const boss = await admin();
  db.prepare("INSERT INTO dishes (section_id, name, price, created_at) VALUES (1, '=SUM(A1)', 2000, 0)").run();
  const a = await order('=SUM(A1)', { qty: '2' });
  const b = await order('=SUM(A1)');
  await boss.post('/admin/orders/move', { id: b.id, status: 'Cancelled', reason: 'x' }, { from: '/admin' });
  const jan = new Date(2025, 0, 15, 12).getTime();
  db.prepare('UPDATE orders SET created_at = ? WHERE id IN (?, ?)').run(jan, a.id, b.id);
  const q = 'from=2025-01-15&to=2025-01-15';
  const { body } = await boss.get(`/admin/reports?${q}`);
  assert.ok(body.includes('<strong>$43.00</strong>') && body.includes('2025-01-15</td><td>1</td><td>$40.00'));
  assert.match((await boss.get('/admin/reports?from=2025-01-16&to=2025-01-16')).body, /No sales on these days/);
  assert.match((await boss.get('/admin/reports?from=2025-02-01&to=2025-01-01')).body, /not after the last day/);
  const csv = await boss.get(`/admin/reports/csv?by=dish&${q}`);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.ok(csv.body.includes(`"'=SUM(A1)",2,40.00`));
  assert.equal((await boss.get(`/admin/reports/csv?by=section&${q}`)).body.split('\r\n').length, 3);
});

/* Alerts */
test('admin pages can see the latest order, and the restaurant gets an email', async () => {
  const boss = await admin();
  assert.equal((await boss.post('/admin/email', { alertEmail: 'nope' }, { from: '/admin' })).status, 422);
  await boss.post('/admin/email', { alertEmail: 'kitchen@example.com' }, { from: '/admin' });
  const { id } = await order(DISH);
  const { latest, waiting } = JSON.parse((await boss.get('/admin/orders/latest')).body);
  assert.equal(latest, id);
  assert.ok(waiting >= 1);
  assert.ok(emails().some((m) => m.includes('To: kitchen@example.com') && m.includes(`New order ${1000 + id}`)));
  save({ alertEmail: '' });
  assert.match((await boss.get('/admin/orders')).body, /<noscript><meta http-equiv="refresh"/);
});

/* Policies */
test('policy pages are linked everywhere, and staff can change them', async () => {
  const boss = await admin();
  const b = new Browser();
  for (const name of ['delivery', 'cancellation', 'privacy', 'terms']) {
    assert.equal((await b.get(`/policy/${name}`)).status, 200);
    assert.ok((await b.get('/login')).body.includes(`/policy/${name}`));
  }
  assert.equal((await b.get('/policy/other')).status, 404);
  await boss.post('/admin/policies', { name: 'terms', en: 'First <i>\n\nSecond', ar: 'أولًا' }, { from: '/admin' });
  assert.ok((await b.get('/policy/terms')).body.includes('First &lt;i&gt;</p><p translate="no">Second'));
  assert.equal((await boss.post('/admin/policies', { name: 'terms', en: '' }, { from: '/admin' })).status, 422);
  assert.equal((await boss.post('/admin/policies', { name: '__proto__', en: 'x' }, { from: '/admin' })).status, 303);
});

/* Email: a small mail server that keeps what it receives */
function mailServer({ failFirst = 0, host = '127.0.0.1' } = {}) {
  const got = [];
  let tries = 0;
  const server = net.createServer((s) => {
    let text = '';
    let data = false;
    const mail = { lines: [] };
    const bad = ++tries <= failFirst;
    s.on('error', () => {});
    s.write('220 hello\r\n');
    s.on('data', (d) => {
      text += d;
      for (let at; (at = text.indexOf('\r\n')) !== -1;) {
        const line = text.slice(0, at);
        text = text.slice(at + 2);
        if (data) { if (line === '.') { data = false; got.push(mail); s.write('250 ok\r\n'); } else mail.lines.push(line); continue; }
        mail.lines.push(line);
        if (/^EHLO/.test(line)) s.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (/^AUTH/.test(line)) s.write(bad ? '535 wrong login\r\n' : '235 ok\r\n');
        else if (line === 'DATA') { data = true; s.write('354 go\r\n'); } else if (line === 'QUIT') s.end('221 bye\r\n'); else s.write('250 ok\r\n');
      }
    });
  });
  return new Promise((resolve) => server.listen(0, host, () => resolve({ server, got, port: server.address().port })));
}
const FILE = path.join(DATA_DIR, 'email.json');
const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(ok()); };
test('emails are sent through the mail server, tried again, and kept as a file when it fails', async (t) => {
  const { server, got, port } = await mailServer({ failFirst: 1 });
  t.after(() => { server.close(); fs.rmSync(FILE, { force: true }); });
  t.mock.method(console, 'error', () => {});
  save({ name: 'مطعم الزيتون' });
  const write = (s) => fs.writeFileSync(FILE, JSON.stringify(s));
  write({ host: '127.0.0.1', port, user: 'shop', password: 'secret-pass', from: 'shop@example.com' });
  const { details } = await order(DISH);
  await until(() => got.length === 1);
  const { lines } = got[0];
  assert.ok(lines.includes(`RCPT TO:<${details.email}>`) && lines.includes('MAIL FROM:<shop@example.com>'));
  assert.ok(lines.some((l) => l.startsWith('From: =?UTF-8?B?')) && lines.every((l) => l.length < 200));
  assert.match(Buffer.from(lines.slice(lines.indexOf('') + 1).join(''), 'base64').toString(), /Total: \$15\.50/);
  const boss = await admin();
  assert.match((await boss.post('/admin/email/test', {}, { from: '/admin/email' })).body, /test email is sent/);
  write({ host: '127.0.0.1', port: 1, from: 'shop@example.com' });
  assert.equal((await boss.post('/admin/email/test', {}, { from: '/admin/email' })).status, 502);
  const late = await order(DISH); // the order is still accepted
  await until(() => emails().some((m) => m.startsWith('Not sent:') && m.includes(late.details.email)));
  fs.writeFileSync(FILE, '{ broken');
  assert.match((await boss.get('/admin/email')).body, /not written correctly/);
  assert.ok(!emails().some((m) => m.includes('secret-pass')));
  save({ name: 'My Restaurant' });
});
test('the login is never sent without encryption to another computer', async (t) => {
  const { server, port, got } = await mailServer({ host: '127.0.0.2' });
  t.after(() => server.close());
  const smtp = require('../src/smtp');
  await assert.rejects(smtp.send({ host: '127.0.0.2', port, user: 'a', password: 'b' }, { from: 'a@b.c', to: 'd@e.f', subject: 's', text: 't' }), /encrypted/);
  for (const to of ['d@e.f>\r\nDATA', 'a b@c.d', '']) await assert.rejects(smtp.send({ host: '127.0.0.2', port }, { from: 'a@b.c', to, subject: 's', text: 't' }), /not an email/);
  assert.equal(got.length, 0);
});

/* Backup */
test('a daily copy of the data is made', () => {
  const dir = path.join(DATA_DIR, 'backup', 'daily');
  const [file] = fs.readdirSync(dir);
  const { DatabaseSync } = require('node:sqlite');
  const copy = new DatabaseSync(path.join(dir, file), { readOnly: true });
  assert.equal(copy.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin'").get().n, 1);
  copy.close();
});
