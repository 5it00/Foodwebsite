// The website in Egyptian pounds
process.env.CURRENCY = 'EGP';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fillCart, checkout, newCustomer, admin, emails } = require('./helpers');
const { word } = require('../src/arabic');

test('prices are in Egyptian pounds, in English and Arabic', async () => {
  const { browser, details } = await newCustomer();
  const boss = await admin();
  await boss.post('/admin/discounts/save', { code: 'SAVE1', kind: 'amount', value: '1' }, { from: '/admin/discounts' });
  await fillCart(browser);
  await browser.post('/cart/code', { code: 'SAVE1' }, { from: '/cart' });
  const english = (await browser.get('/cart')).body;
  assert.ok(english.includes('EGP 14.50') && english.includes('-EGP 1.00') && !/\$\d/.test(english));
  assert.ok((await boss.get('/admin/restaurant')).body.includes('Delivery fee (EGP)'));
  await browser.get('/language?to=ar&back=/');
  await boss.get('/language?to=ar&back=/');
  for (const [b, url] of [[browser, '/'], [browser, '/cart'], [browser, '/checkout'], [browser, '/about'], [browser, '/dish/1'], [boss, '/admin'], [boss, '/admin/restaurant'], [boss, '/admin/dish/1'], [boss, '/admin/discounts'], [boss, '/admin/reports']]) assert.ok(!(await b.get(url)).body.includes('EGP'), url);
  assert.ok((await browser.get('/cart')).body.includes('14.50 ج.م'));
  await checkout(browser);
  const mail = emails().find((m) => m.includes(details.email));
  assert.ok(mail.includes('14.50 ج.م') && !mail.includes('EGP'));
  assert.equal(word('EGP 5.00 off'), 'خصم 5.00 ج.م');
});
