// Accounts, admin protection and safety
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { db, Browser, newCustomer, admin, emails, resetLink, count } = require('./helpers');

test('valid details create the account and log me in', async () => {
  const { browser, details, res } = await newCustomer();
  assert.equal(res.status, 303);
  const page = await browser.get('/account');
  assert.equal(page.status, 200);
  assert.ok(page.body.includes(details.email));
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(details.email);
  assert.equal(row.role, 'customer');
  assert.ok(!row.password_hash.includes(details.password));
});
test('a registered email is refused, in any letter case', async () => {
  const { details } = await newCustomer();
  const users = count('users');
  const { res } = await newCustomer({ email: details.email.toUpperCase() });
  assert.equal(res.status, 422);
  assert.match(res.body, /already registered/);
  assert.equal(count('users'), users);
});
test('a short password is refused with the rule, 8 characters pass', async () => {
  const { res } = await newCustomer({ password: '1234567' });
  assert.equal(res.status, 422);
  assert.match(res.body, /at least 8 characters/);
  assert.ok(!res.body.includes('1234567'));
  assert.equal((await newCustomer({ password: '12345678' })).res.status, 303);
});
test('missing name, bad email and bad phone are refused', async () => {
  for (const bad of [{ name: ' ' }, { email: 'nope' }, { phone: 'abc' }, { phone: '123' }]) {
    assert.equal((await newCustomer(bad)).res.status, 422, JSON.stringify(bad));
  }
});
test('two sign-ups at the same moment create one account', async () => {
  const email = 'race@example.com';
  const results = await Promise.all([newCustomer({ email }), newCustomer({ email })]);
  assert.deepEqual(results.map((r) => r.res.status).sort(), [303, 422]);
});

test('correct details open my account', async () => {
  const { details } = await newCustomer();
  const browser = new Browser();
  assert.equal((await browser.login(details.email, details.password)).to, '/account');
  assert.equal((await browser.get('/account')).status, 200);
});
test('wrong password and unknown email show the same message', async () => {
  const { details } = await newCustomer();
  const wrong = await new Browser().login(details.email, 'wrong-password');
  const unknown = await new Browser().login('nobody@example.com', 'wrong-password');
  for (const res of [wrong, unknown]) {
    assert.equal(res.status, 401);
    assert.match(res.body, /Email or password is incorrect\./);
  }
});
test('five failed attempts pause login for 15 minutes', async () => {
  const { details } = await newCustomer();
  const browser = new Browser();
  for (let i = 0; i < 5; i++) assert.equal((await browser.login(details.email, 'wrong-password')).status, 401);
  assert.equal((await browser.login(details.email, details.password)).status, 429);
  const minutes = (db.prepare('SELECT locked_until t FROM login_attempts WHERE email = ?').get(details.email).t - Date.now()) / 60000;
  assert.ok(minutes > 14 && minutes <= 15);
  db.prepare('UPDATE login_attempts SET locked_until = ? WHERE email = ?').run(Date.now() - 1, details.email);
  assert.equal((await browser.login(details.email, 'wrong-password')).status, 401);
  assert.equal((await browser.login(details.email, details.password)).status, 303);
});
test('a success on the fifth attempt works and clears the count', async () => {
  const { details } = await newCustomer();
  for (let i = 0; i < 4; i++) await new Browser().login(details.email, 'wrong-password');
  assert.equal((await new Browser().login(details.email, details.password)).status, 303);
  assert.equal((await new Browser().login(details.email, 'wrong-password')).status, 401);
  assert.equal((await new Browser().login(details.email, details.password)).status, 303);
});
test('many attempts at once can\'t pass the limit', async () => {
  const { details } = await newCustomer();
  const results = await Promise.all(Array.from({ length: 12 }, () => new Browser().login(details.email, 'wrong-password')));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
});
test('after logging out, account pages ask me to log in and the old cookie is useless', async () => {
  const { browser } = await newCustomer();
  const old = browser.cookie;
  const page = await browser.get('/account');
  assert.equal(page.headers.get('cache-control'), 'no-store');
  await browser.post('/logout', {}, { from: '/account' });
  assert.match((await browser.get('/account')).to, /^\/login/);
  const thief = new Browser();
  thief.cookie = old;
  assert.match((await thief.get('/account')).to, /^\/login/);
});
test('login never sends me to another website', async () => {
  const { details } = await newCustomer();
  for (const next of ['https://evil.example', '//evil.example', '/\\evil.example', '/.//evil.example', 'javascript:alert(1)']) {
    assert.equal((await new Browser().login(details.email, details.password, next)).to, '/account', next);
  }
});

test('the link changes the password, works once and ends other sessions', async () => {
  const { browser, details } = await newCustomer();
  const visitor = new Browser();
  await visitor.post('/forgot', { email: details.email }, { from: '/forgot' });
  const link = resetLink(details.email);
  const token = link.split('=')[1];
  assert.equal((await visitor.get(link)).status, 200);
  assert.equal((await visitor.post('/reset', { token, password: 'short' }, { from: link })).status, 422);
  assert.equal((await visitor.post('/reset', { token, password: 'brand-new-pass' }, { from: link })).to, '/login?msg=reset');
  assert.match((await visitor.get(link)).body, /Link expired/);
  assert.equal((await visitor.post('/reset', { token, password: 'another-pass-1' })).status, 410);
  assert.match((await browser.get('/account')).to, /^\/login/);
  assert.equal((await new Browser().login(details.email, details.password)).status, 401);
  assert.equal((await new Browser().login(details.email, 'brand-new-pass')).status, 303);
});
test('the link expires after 1 hour', async () => {
  const { details } = await newCustomer();
  const visitor = new Browser();
  await visitor.post('/forgot', { email: details.email }, { from: '/forgot' });
  const row = db.prepare('SELECT r.* FROM password_resets r JOIN users u ON u.id = r.user_id WHERE u.email = ?').get(details.email);
  assert.ok(Math.abs(row.expires_at - Date.now() - 3600000) < 10000);
  db.prepare('UPDATE password_resets SET expires_at = ? WHERE token_hash = ?').run(Date.now() - 1, row.token_hash);
  assert.equal((await visitor.get(resetLink(details.email))).status, 410);
});
test('the page is the same for registered and unregistered emails', async () => {
  const { details } = await newCustomer();
  const visitor = new Browser();
  const known = await visitor.post('/forgot', { email: details.email }, { from: '/forgot' });
  const sent = emails().length;
  const unknown = await visitor.post('/forgot', { email: 'nobody@example.com' }, { from: '/forgot' });
  assert.equal(known.status, unknown.status);
  assert.equal(known.body, unknown.body);
  assert.equal(emails().length, sent);
});

test('visitors are sent to log in, customers are refused, admins get in', async () => {
  const { browser: customer } = await newCustomer();
  const boss = await admin();
  for (const url of ['/admin', '/admin/menu', '/admin/anything']) {
    assert.match((await new Browser().get(url)).to, /^\/login\?next=/);
    assert.equal((await customer.get(url)).status, 403);
  }
  assert.equal((await boss.get('/admin')).status, 200);
  const sections = count('sections');
  assert.equal((await customer.post('/admin/sections/save', { name: 'Hack' }, { from: '/account' })).status, 403);
  assert.equal((await new Browser().post('/admin/sections/save', { name: 'Hack' })).status, 303);
  assert.equal(count('sections'), sections);
});
test('nobody can give themselves the admin role', async () => {
  const { browser, details } = await newCustomer({ role: 'admin' });
  assert.equal(db.prepare('SELECT role FROM users WHERE email = ?').get(details.email).role, 'customer');
  assert.equal((await browser.get('/admin')).status, 403);
});

/* Whole site */
test('forms without a valid token are refused', async () => {
  const boss = await admin();
  const sections = count('sections');
  assert.equal((await boss.post('/admin/sections/save', { name: 'Forged' }, { csrf: 'wrong' })).status, 403);
  assert.equal(count('sections'), sections);
});
test('typed text is never run as page code', async () => {
  const { browser } = await newCustomer({ name: '<script>alert(1)</script>' });
  const { body } = await browser.get('/account');
  assert.ok(!body.includes('<script>'));
  assert.ok(body.includes('&lt;script&gt;'));
});
test('unknown pages, bad addresses and private files are not served', async () => {
  for (const url of ['/nothing', '/data/food.db', '/..%2fserver.js', '/%5c..%5cserver.js']) assert.equal((await new Browser().get(url)).status, 404, url);
  assert.equal((await new Browser().get('/style.css')).status, 200);
});
test('a form that is too large is refused', async () => {
  assert.equal((await new Browser().post('/login', { email: 'a'.repeat(70000) })).status, 413);
});
