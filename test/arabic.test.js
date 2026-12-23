const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { one, dishId, choiceId, fillCart, checkout, order, deliver, Browser, newCustomer, admin, emails, resetLink } = require('./helpers');
const { word } = require('../src/arabic');

const arabic = async (browser) => { await browser.get('/language?to=ar&back=/'); return browser; };
// English left on an Arabic page. Names, emails, addresses and codes stay as they are.
const FINE = /&nbsp;|zzz|pizza|30 to 45|Lina|Test|example\.com|boss|Admin$|Area|Street|Excel|SAVE5|MY-|^\W*(CSV|JPG|name@)|data\/|WELCOME10|wheat, milk, egg, nuts, sesame\. /;
function left(html) {
  const out = [];
  const body = html.replace(/<(textarea|script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<\w+\b[^>]*\stranslate="no"[^>]*>[^<]*/g, '');
  for (const [, name, value] of body.matchAll(/ (placeholder|aria-label|alt|data-text-\w+)="([^"]*)"/g)) if (/[A-Za-z]{2}/.test(value)) out.push(`${name}: ${value}`);
  for (const text of body.replace(/<[^>]*>/g, '\n').split('\n')) if (/[A-Za-z]{2}/.test(text)) out.push(text.trim());
  return out.filter((t) => !FINE.test(t));
}

test('every page can be read in Arabic', async () => {
  const boss = await arabic(await admin());
  const { browser, id, details } = await order('Grilled Chicken Plate', { qty: '2', note: 'My note', [`extra_${choiceId('Grilled Chicken Plate', 'Extra rice')}`]: '1' });
  await arabic(browser);
  await boss.post('/admin/discounts/save', { code: 'SAVE5', kind: 'amount', value: '1', max_uses: '9' }, { from: '/admin/discounts' });
  const visitor = await arabic(new Browser());
  const seen = {};
  const look = async (name, res) => { const r = await res; const rest = left(r.body); if (rest.length) seen[name] = rest; assert.ok(r.status !== 500, name); assert.match(r.body, /<html lang="ar" dir="rtl">/); };
  const open = async (b, ...urls) => { for (const url of urls) await look(url, b.get(url)); };
  await open(visitor, '/', '/menu', '/menu?q=pizza', '/menu?vegetarian=1', '/menu?q=zzz', '/cart', '/about', '/login', '/login?next=/account', '/login?msg=out', '/login?msg=reset', '/signup', '/forgot', '/reset?token=x', '/nothing', '/policy/delivery', '/policy/cancellation', '/policy/privacy', '/policy/terms',
    `/dish/${dishId('Margherita')}`, `/dish/${dishId('Water')}`, '/dish/9999');
  const user = one('SELECT id FROM users WHERE email = ?', details.email).id;
  await open(boss, '/admin', '/admin/orders', '/admin/orders?show=all', '/admin/orders?q=zzz', `/admin/order/${id}`, `/admin/order/${id}?error=late`, `/admin/order/${id}?error=reason`, '/admin/menu', '/admin/menu?done=deleted', '/admin/dish/new', `/admin/dish/${dishId('Margherita')}`, '/admin/sections?error=used', '/admin/sections?error=name', '/admin/customers', '/admin/customers?q=Lina', '/admin/customers?q=zzz', `/admin/customer/${user}`,
    '/admin/discounts', '/admin/reports', '/admin/restaurant', '/admin/policies', '/admin/arabic', '/admin/email', '/admin/email?saved=1');
  await look('bad settings', boss.post('/admin/restaurant', { phone: 'x', fee: 'x' }, { from: '/admin' }));
  await look('bad code', boss.post('/admin/discounts/save', { code: '!', value: 'x', starts: 'x', ends: 'x', minimum: 'x', max_uses: 'x' }, { from: '/admin' }));
  await look('bad dish', boss.upload('/admin/dish/save', { section_id: 1, size_name_0: 'x', extra_name_0: 'x' }, [['photo', Buffer.from('x')]], { from: '/admin/dish/new' }));
  await open(browser, '/account', '/account?msg=welcome', '/account?msg=saved', '/account?msg=password', '/account/edit', '/account/password', '/account/orders', '/account/addresses', `/order/${id}`, `/order/${id}?placed=1`, `/order/${id}?late=1`, `/review/new?item=${one('SELECT id FROM order_items WHERE order_id = ?', id).id}`, '/review/new?item=0', '/admin');
  await fillCart(browser, 'Water', { qty: '5' });
  await open(browser, '/cart');
  await look('small code', browser.post('/cart/code', { code: 'NOPE' }, { from: '/cart' }));
  await fillCart(browser, 'Margherita', { size: choiceId('Margherita', 'Large'), qty: '2' });
  await browser.post('/cart/code', { code: 'SAVE5' }, { from: '/cart' });
  await open(browser, '/cart', '/checkout');
  await look('bad address', checkout(browser, { city: '', area: '', street: '', building: '', phone: 'x' }));
  await look('bad signup', visitor.post('/signup', { name: '', email: 'x', phone: 'x', password: 'x' }));
  await look('bad login', visitor.post('/login', { email: 'x', password: 'x' }));
  await look('bad email', visitor.post('/forgot', { email: 'x' }));
  await look('sent email', visitor.post('/forgot', { email: details.email }));
  for (const status of ['Preparing', 'On the way']) { await boss.post('/admin/orders/move', { id, status }, { from: `/admin/order/${id}` }); await open(browser, `/order/${id}`); }
  await boss.post('/admin/orders/move', { id, status: 'Delivered' }, { from: '/admin' });
  const item = one('SELECT id FROM order_items WHERE order_id = ?', id).id;
  await open(browser, `/order/${id}`, `/review/new?item=${item}`);
  await look('bad review', browser.post('/review/send', { item }, { from: '/account' }));
  await browser.post('/review/send', { item, rating: '4', body: 'Good' }, { from: '/account' });
  await open(browser, `/order/${id}?reviewed=1`, `/review/new?item=${item}`, `/dish/${dishId('Grilled Chicken Plate')}`);
  assert.ok((await browser.get(`/dish/${dishId('Grilled Chicken Plate')}`)).body.includes('translate="no">Good</p>')); // reviews are never changed
  assert.deepEqual(seen, {});
});

test('messages in the code all have Arabic', () => {
  const SRC = path.join(__dirname, '..', 'src');
  const files = ['cart.js', 'discounts.js', 'reviews.js', 'restaurant.js', 'payments.js', 'paytabs.js', 'orderview.js', ...fs.readdirSync(path.join(SRC, 'routes')).map((f) => `routes/${f}`)];
  const missing = [];
  for (const file of files) {
    for (const [, raw] of fs.readFileSync(path.join(SRC, file), 'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
      const text = raw.replace(/\\'/g, "'");
      if (/^[A-Z][a-z']+ [\w ',.“”-]+[.a-z)]$/.test(text) && word(text) === text) missing.push(`${file}: ${text}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('changing the language keeps the page and the cart', async () => {
  const b = new Browser();
  await fillCart(b, 'Lentil Soup');
  const link = /href="(\/language\?to=ar[^"]*)"/.exec((await b.get('/menu?q=soup')).body)[1].replace('&amp;', '&');
  assert.equal((await b.get(link)).to, '/menu?q=soup');
  const cart = (await b.get('/cart')).body;
  assert.ok(cart.includes('شوربة عدس') && cart.includes('class="count">1<') && cart.includes('to=en'));
  assert.match((await b.get(`/menu?q=${encodeURIComponent('عدس')}`)).body, /طبق واحد/);
  assert.equal((await b.get('/language?to=en&back=//evil.example')).to, '/');
  assert.match((await b.get('/cart')).body, /<html lang="en">/);
});

test('emails use the customer\'s language', async () => {
  const { browser, details } = await newCustomer();
  await arabic(browser);
  await fillCart(browser, 'Margherita', { size: choiceId('Margherita', 'Large'), [`extra_${choiceId('Margherita', 'Olives')}`]: '1' });
  const id = Number(/order\/(\d+)/.exec((await checkout(browser)).to)[1]);
  await deliver(await admin(), id);
  await browser.post('/logout', {}, { from: '/account' });
  await browser.post('/forgot', { email: details.email });
  assert.ok(resetLink(details.email));
  const mine = emails().filter((m) => m.includes(details.email));
  assert.equal(mine.length, 5);
  assert.ok(mine[0].includes('1 × مارغريتا (كبير، مع زيتون): \u200e$15.00'));
  for (const m of mine) for (const line of m.split('\n').slice(1)) if (!/https?:|Street/.test(line)) assert.ok(!/[A-Za-z]{3}/.test(line.replace(/Subject:|Lina Test/g, '')), line);
});

test('staff write Arabic for their own menu, safely', async () => {
  const boss = await admin();
  const b = await arabic(new Browser());
  await boss.post('/admin/arabic', { en_1: 'Greek Salad', ar_1: 'سلطة <b>بلدية' }, { from: '/admin' });
  assert.ok((await b.get('/')).body.includes('سلطة &lt;b&gt;بلدية'));
  await boss.post('/admin/arabic', { en_1: 'Greek Salad', ar_1: '' }, { from: '/admin' });
  assert.ok((await b.get('/')).body.includes('سلطة يونانية'));
});
