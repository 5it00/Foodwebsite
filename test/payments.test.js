// Card and wallet payment, and refunds, against a pretend PayTabs
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pretendPayTabs } = require('./pretend-paytabs');

const bank = pretendPayTabs();
const PORT = 20000 + (process.pid % 20000);
process.env.PAYTABS_URL = `http://127.0.0.1:${PORT}`; // before the shop loads
const { one, fillCart, checkout, order, db, DATA_DIR, Browser, newCustomer, admin, emails, deliver, count } = require('./helpers');
const payments = require('../src/payments');
let paytabs;
const FILE = path.join(DATA_DIR, 'payments.json');
const ACCOUNT = { region: 'jordan', profileId: '12345', serverKey: 'pretend-key', card: ['creditcard'], wallet: ['applepay'] };
const connect = (changes = {}) => fs.writeFileSync(FILE, JSON.stringify({ ...ACCOUNT, ...changes }));
const DISH = 'Grilled Chicken Plate'; // $12.50, and $3.00 delivery
const last = () => bank.all.at(-1);
const lastPayment = () => one('SELECT * FROM payments ORDER BY id DESC');
const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(ok()); };
const refunds = () => bank.all.filter((t) => t.tran_type === 'Refund');
const refundOf = (id) => one('SELECT * FROM refunds WHERE order_id = ? ORDER BY id DESC', id);
const result = (status) => { last().payment_result = { response_status: status, response_message: status }; };

before(async () => { await bank.start(PORT); paytabs = require('../src/paytabs'); connect(); });
after(() => bank.server.close());
beforeEach((t) => { Object.assign(bank.mode, { down: false, refund: 'A', loseAnswer: false }); connect(); t.mock?.method(console, 'error', () => {}); });

async function begin(method = 'card') {
  const customer = await newCustomer();
  await fillCart(customer.browser, DISH);
  const res = await checkout(customer.browser, { payment: method });
  return { ...customer, res, pay: lastPayment() };
}
async function paid(method) {
  const c = await begin(method);
  result('A');
  const res = await c.browser.get(`/pay/${c.pay.id}`);
  return { ...c, id: Number(/order\/(\d+)/.exec(res.to)[1]) };
}

test('without an account only cash is offered, and a made-up card order is refused', async () => {
  fs.rmSync(FILE);
  const { browser } = await newCustomer();
  await fillCart(browser, DISH);
  const { body } = await browser.get('/checkout');
  assert.ok(body.includes('value="cash" checked') && !body.includes('value="card"') && body.includes('To pay in cash'));
  assert.equal((await checkout(browser, { payment: 'card' })).status, 422);
  assert.equal((await checkout(browser, { payment: 'cash' })).status, 303);
});
test('a card order reaches the kitchen only after PayTabs says it is paid', async () => {
  const before = count('orders');
  const { browser, details, res, pay } = await begin('card');
  assert.equal(res.status, 303);
  assert.equal(res.to, `${paytabs.settings().url}/payment/page/${last().tran_ref}`);
  assert.match(res.headers.get('content-security-policy'), new RegExp(`form-action 'self' ${paytabs.settings().url};`));
  assert.deepEqual([last().cart_amount, last().cart_currency, last().payment_methods, last().callback], ['15.50', 'USD', ['creditcard'], undefined]);
  assert.match((await browser.get(`/pay/${pay.id}`)).body, /We are waiting for your payment/);
  result('P');
  assert.match((await browser.get(`/pay/${pay.id}`)).body, /We are waiting for your payment/);
  assert.equal(count('orders'), before);
  assert.ok((await browser.get('/cart')).body.includes(DISH)); // the cart is still there
  result('A');
  const done = await browser.get(`/pay/${pay.id}`);
  const id = lastPayment().order_id;
  assert.equal(done.to, `/order/${id}?placed=1`);
  assert.ok(!(await browser.get('/cart')).body.includes(DISH));
  const { body } = await browser.get(`/order/${id}`);
  assert.ok(body.includes('Paid by card') && body.includes('Paid online') && !body.includes('in cash'));
  const boss = await admin();
  assert.ok((await boss.get('/admin/orders')).body.includes('already paid'));
  await deliver(boss, id);
  const mails = emails().filter((m) => m.includes(details.email));
  assert.ok(mails.some((m) => m.includes('Payment: paid by card')) && mails.some((m) => m.includes('It is already paid')) && !mails.some((m) => m.includes('in cash')));
});
test('a wallet payment uses the wallet, and a refused one keeps the cart', async () => {
  const { browser, pay } = await begin('wallet');
  assert.deepEqual(last().payment_methods, ['applepay']);
  result('D');
  assert.match((await browser.get(`/pay/${pay.id}`)).body, /did not go through/);
  assert.equal(lastPayment().order_id, null);
  assert.equal((await checkout(browser, { payment: 'cash' })).status, 303);
});
test('a browser or a message can\'t fake a payment', async () => {
  const before = count('orders');
  const { pay } = await begin();
  const stranger = new Browser();
  const back = await stranger.send(`/pay/return/${pay.id}`, { method: 'POST', body: new URLSearchParams({ respStatus: 'A', tranRef: 'X' }) });
  assert.equal(back.to, `/pay/${pay.id}`);
  assert.equal(back.headers.getSetCookie().length, 0); // the customer stays logged in
  const call = (body, type = 'application/json') => stranger.send('/pay/callback', { method: 'POST', headers: { 'content-type': type }, body });
  assert.equal((await call(JSON.stringify({ cart_id: pay.cart_id, payment_result: { response_status: 'A' } }))).status, 200);
  for (const bad of ['{ broken', 'null', '[]', '{"cart_id":{}}']) assert.equal((await call(bad)).status, 200, bad);
  assert.equal(count('orders'), before);
  assert.equal((await (await newCustomer()).browser.get(`/pay/${pay.id}`)).to, '/account/orders');
  assert.match((await stranger.get(`/pay/${pay.id}`)).to, /^\/login/);
  last().cart_amount = '0.10';
  result('A');
  assert.equal((await payments.check(pay.id)).status, 'problem');
  Object.assign(last(), { cart_amount: '15.50', cart_currency: 'EGP' });
  assert.equal((await payments.check(pay.id)).status, 'problem');
  assert.equal(count('orders'), before);
  assert.match((await (await admin()).get('/admin')).body, /A payment needs a check/);
});
test('paying and closing the browser still places one order', async () => {
  const before = count('orders');
  const { pay } = await begin();
  result('A');
  db.prepare('UPDATE payments SET created_at = created_at - 120000 WHERE id = ?').run(pay.id);
  await Promise.all([payments.sweep(), payments.check(pay.id), payments.check(pay.id)]);
  assert.equal(count('orders'), before + 1);
  await payments.check(pay.id);
  assert.equal(count('orders'), before + 1);
});
test('a slow, late or refused payment is never lost', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { pay } = await begin();
  result('D');
  assert.equal((await payments.check(pay.id)).status, 'failed');
  result('A'); // the customer used another card on the same page
  bank.mode.down = true;
  db.prepare('UPDATE payments SET checked_at = 0 WHERE id = ?').run(pay.id);
  assert.equal((await payments.check(pay.id)).status, 'failed');
  bank.mode.down = false;
  await payments.sweep();
  assert.equal(payments.byId(pay.id).status, 'paid');
});
test('sending the same checkout twice opens one payment page', async () => {
  const { browser } = await newCustomer();
  await fillCart(browser, DISH);
  const key = 'k'.repeat(43);
  const a = await checkout(browser, { payment: 'card', key });
  const n = bank.all.length;
  assert.equal((await checkout(browser, { payment: 'card', key })).to, a.to);
  assert.equal(bank.all.length, n);
});
test('when PayTabs can\'t be reached or the key is wrong, the customer can still pay in cash', async (t) => {
  t.mock.method(console, 'error', () => {});
  bank.mode.down = true;
  const { browser, res } = await begin();
  assert.equal(res.status, 502);
  assert.match(res.body, /Online payment doesn't work right now/);
  bank.mode.down = false;
  connect({ serverKey: 'secret-wrong-key' });
  const again = await checkout(browser, { payment: 'card' });
  assert.equal(again.status, 502);
  assert.ok(!again.body.includes('secret-wrong-key') && !(await (await admin()).get('/admin/payments')).body.includes('secret-wrong-key'));
  connect();
  assert.equal((await checkout(browser, { payment: 'cash' })).status, 303);
});
test('a deleted dish does not stop a paid order', async () => {
  db.prepare("INSERT INTO dishes (section_id, name, price, created_at) VALUES (1, 'Short Life', 2000, 0)").run();
  const { browser } = await newCustomer();
  await fillCart(browser, 'Short Life');
  await checkout(browser, { payment: 'card' });
  db.prepare("DELETE FROM dishes WHERE name = 'Short Life'").run();
  result('A');
  assert.equal((await payments.check(lastPayment().id)).status, 'paid');
});

test('cancelling a paid order sends all the money back, once', async () => {
  const { browser, details, id } = await paid();
  const sale = last();
  const n = refunds().length;
  await browser.post('/order/cancel', { id }, { from: '/account' });
  await until(() => refundOf(id).status === 'done');
  assert.equal(refunds().length, n + 1);
  assert.deepEqual([last().tran_ref !== sale.tran_ref, last().cart_amount], [true, '15.50']);
  assert.equal(bank.seen.at(-1).tran_ref, sale.tran_ref);
  assert.match((await browser.get(`/order/${id}`)).body, /We sent \$15\.50 back to you/);
  assert.ok(emails().some((m) => m.includes(details.email) && m.includes('We are sending your money back')) && emails().some((m) => m.includes(details.email) && m.includes('We sent $15.50 back')));
  await payments.sendRefund(refundOf(id).id, { again: true });
  assert.equal(refunds().length, n + 1);
});
test('staff can send back a part, never more than was paid', async () => {
  const { browser, id } = await paid();
  const boss = await admin();
  const send = (amount, reason = 'Missing drink') => boss.post('/admin/refund', { id, amount, reason }, { from: '/admin' });
  for (const [amount, reason] of [['15.51'], ['0'], ['-1'], ['x'], ['5', '']]) assert.match((await send(amount, reason)).to, /error=refund/, amount);
  assert.equal((await send('5')).to, `/admin/order/${id}`);
  assert.match((await send('10.51')).to, /error=refund/);
  assert.match((await boss.get(`/admin/order/${id}`)).body, /up to \$10\.50/);
  await boss.post('/admin/orders/move', { id, status: 'Cancelled', reason: 'Closed' }, { from: '/admin' });
  await until(() => refundOf(id).status === 'done');
  assert.equal(refundOf(id).amount, 1050); // only the rest
  assert.equal((await browser.post('/admin/refund', { id, amount: '1', reason: 'x' }, { from: '/account' })).status, 403);
  const cash = await order(DISH);
  assert.match((await boss.post('/admin/refund', { id: cash.id, amount: '1', reason: 'x' }, { from: '/admin' })).to, /error=refund/);
});
test('a lost answer never pays twice', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { id } = await paid();
  const boss = await admin();
  const n = refunds().length;
  bank.mode.loseAnswer = true;
  await boss.post('/admin/refund', { id, amount: '4', reason: 'Late' }, { from: '/admin' });
  assert.equal(refundOf(id).status, 'sending');
  bank.mode.loseAnswer = false;
  await payments.sweep(Date.now() + 120000);
  assert.equal(refundOf(id).status, 'done');
  assert.equal(refunds().length, n + 1);
});
test('a refund PayTabs refuses is shown, and can be sent again', async () => {
  const { id } = await paid();
  const boss = await admin();
  const n = refunds().length;
  bank.mode.refund = 'refuse';
  await boss.post('/admin/refund', { id, amount: '4', reason: 'Late' }, { from: '/admin' });
  assert.match((await boss.get(`/admin/order/${id}`)).body, /Not enough balance/);
  assert.match((await boss.get('/admin')).body, /Money was not sent back/);
  bank.mode.refund = 'D';
  await boss.post('/admin/refund/again', { id: refundOf(id).id }, { from: '/admin' });
  assert.equal(refundOf(id).status, 'failed');
  bank.mode.refund = 'A';
  await boss.post('/admin/refund/again', { id: refundOf(id).id }, { from: '/admin' });
  assert.equal(refundOf(id).status, 'done');
  assert.equal(refunds().filter((r) => r.payment_result.response_status === 'A').length, refunds().length - 1);
  assert.equal(refunds().length, n + 2);
});
test('a failed refund can\'t be sent again when the money was already sent another way', async () => {
  const { id } = await paid();
  const boss = await admin();
  bank.mode.refund = 'refuse';
  await boss.post('/admin/refund', { id, amount: '10', reason: 'a' }, { from: '/admin' });
  const failed = refundOf(id).id;
  bank.mode.refund = 'A';
  await boss.post('/admin/refund', { id, amount: '10', reason: 'b' }, { from: '/admin' });
  await boss.post('/admin/refund/again', { id: failed }, { from: '/admin' });
  assert.equal(payments.refundById(failed).status, 'failed');
  assert.equal(payments.left(id), 550);
});
test('reports take refunds off the total', async () => {
  const { id } = await paid();
  const boss = await admin();
  await boss.post('/admin/refund', { id, amount: '4', reason: 'Late' }, { from: '/admin' });
  db.prepare('UPDATE orders SET created_at = ? WHERE id = ?').run(new Date(2025, 2, 3, 12).getTime(), id);
  const { body } = await boss.get('/admin/reports?from=2025-03-03&to=2025-03-03');
  assert.ok(body.includes('<td>$4.00</td><td>$11.50</td>') && body.includes('<strong>$11.50</strong>'));
});
test('payment pages can be read in Arabic', async () => {
  const LEFT = />[^<]*[A-Za-z]{2}[^<]*</g;
  const see = async (b, url) => {
    const { body } = await b.get(url);
    const main = /<main[\s\S]*<\/main>/.exec(body)[0].replace(/<\w+\b[^>]*translate="no"[^>]*>[^<]*/g, '').match(LEFT) || [];
    return main.filter((x) => !/^>(Lina Test|City|Area|lina)|PayTabs|\.json|Excel|Short Life|\d{4}, \d\d:/.test(x));
  };
  const arabic = async (b) => { await b.get('/language?to=ar&back=/'); return b; };
  const boss = await arabic(await admin());
  const c = await begin();
  await arabic(c.browser);
  const wrong = {};
  const look = async (b, url) => { const x = await see(b, url); if (x.length) wrong[url] = x; };
  await look(c.browser, '/checkout');
  await look(c.browser, `/pay/${c.pay.id}`);
  result('D');
  await look(c.browser, `/pay/${c.pay.id}`);
  await look(boss, '/admin/payments');
  result('A');
  await c.browser.get(`/pay/${c.pay.id}`);
  const { order_id: id } = payments.byId(c.pay.id);
  for (const status of ['refuse', 'P', 'A']) { bank.mode.refund = status; await boss.post('/admin/refund', { id, amount: '1', reason: 'x' }, { from: '/admin' }); }
  await look(c.browser, `/order/${id}`);
  await look(boss, `/admin/order/${id}?error=refund`);
  await look(boss, '/admin');
  await look(boss, '/admin/reports');
  fs.writeFileSync(FILE, '{ broken');
  await look(boss, '/admin/payments');
  fs.rmSync(FILE);
  await look(boss, '/admin/payments');
  assert.deepEqual(wrong, {});
});
