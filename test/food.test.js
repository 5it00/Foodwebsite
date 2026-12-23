const { test } = require('node:test');
const assert = require('node:assert/strict');
const { one, PNG, dishId, choiceId, ADDRESS, fillCart, checkout, order, deliver, db, Browser, newCustomer, admin, emails, count } = require('./helpers');
const { openState, restaurant, save } = require('../src/restaurant');

/* Menu */
test('the menu shows every section, and hides hidden dishes', async () => {
  const { body } = await new Browser().get('/');
  for (const text of ['Burgers', 'Pizza', 'Drinks', 'Margherita', 'From $8.00']) assert.ok(body.includes(text), text);
  db.prepare('UPDATE dishes SET hidden = 1 WHERE name = ?').run('Water');
  assert.ok(!(await new Browser().get('/')).body.includes('/dish/' + dishId('Water') + '"'));
  assert.equal((await new Browser().get(`/dish/${dishId('Water')}`)).status, 404);
  assert.equal((await fillCart(new Browser(), 'Water')).status, 404);
  db.prepare('UPDATE dishes SET hidden = 0').run();
});
test('search and the vegetarian filter', async () => {
  const b = new Browser();
  assert.match((await b.get('/menu?q=lentil')).body, /1 dish</);
  assert.match((await b.get('/menu?q=zzzz')).body, /Nothing on the menu matches/);
  const veg = (await b.get('/menu?q=pizza&vegetarian=1')).body;
  assert.ok(veg.includes('Margherita') && !veg.includes('Spicy Beef'));
  assert.ok(!(await b.get('/menu?q=%3Cscript%3E')).body.includes('<script>'));
});

/* Cart */
test('sizes, extras and notes give the right price and separate lines', async () => {
  const b = new Browser();
  const pizza = { size: choiceId('Margherita', 'Large'), [`extra_${choiceId('Margherita', 'Olives')}`]: '1', qty: '2', note: 'No basil <b>' };
  assert.equal((await fillCart(b, 'Margherita', pizza)).status, 303);
  await fillCart(b, 'Margherita', { size: choiceId('Margherita', 'Small') });
  const { body } = await b.get('/cart');
  for (const text of ['Large, Olives', 'No basil &lt;b&gt;', '$30.00', '$8.00', '$38.00', '$41.00']) assert.ok(body.includes(text), text);
  assert.match(body, /class="count">3</);
});
test('bad choices are refused', async () => {
  const b = new Browser();
  for (const form of [{}, { size: 999999 }, { size: choiceId('Classic Beef Burger', 'Single') }, { size: choiceId('Margherita', 'Small'), extra_999999: '1' }, { size: choiceId('Margherita', 'Small'), qty: '21' }, { size: choiceId('Margherita', 'Small'), qty: '-1' }, { size: choiceId('Margherita', 'Small'), note: 'x'.repeat(201) }]) {
    assert.equal((await fillCart(b, 'Margherita', form)).status, 422, JSON.stringify(form));
  }
  assert.match((await b.get('/cart')).body, /cart is empty/);
});
test('after adding, I only go back to pages of this menu', async () => {
  const b = new Browser();
  assert.match((await fillCart(b, 'Water', { back: '/menu?q=water' })).to, /^\/menu\?q=water#dish-/);
  for (const back of ['//evil.example', 'https://evil.example', '/\\evil']) assert.match((await fillCart(b, 'Water', { back })).to, /^\/#dish-/);
});
test('quantity can change, stay in limits and be removed, only in my own cart', async () => {
  const b = new Browser();
  await fillCart(b);
  const id = one('SELECT MAX(id) id FROM cart_items').id;
  const qty = () => one('SELECT qty FROM cart_items WHERE id = ?', id)?.qty;
  await b.post('/cart/change', { id, qty: 5 }, { from: '/cart' });
  assert.equal(qty(), 5);
  await b.post('/cart/change', { id, qty: 99 }, { from: '/cart' });
  await new Browser().post('/cart/change', { id, qty: 0 });
  assert.equal(qty(), 5);
  await b.post('/cart/change', { id, qty: 0 }, { from: '/cart' });
  assert.equal(qty(), undefined);
});
test('a visitor\'s cart joins the account at login', async () => {
  const { details, browser } = await newCustomer();
  await fillCart(browser);
  const visitor = new Browser();
  await fillCart(visitor);
  await visitor.login(details.email, details.password);
  assert.match((await visitor.get('/cart')).body, /class="count">2</);
});

/* Checkout */
test('an order needs an account and the smallest amount', async () => {
  const visitor = new Browser();
  await fillCart(visitor);
  assert.match((await visitor.get('/checkout')).to, /^\/login/);
  const { browser } = await newCustomer();
  await fillCart(browser, 'Water');
  assert.match((await browser.get('/cart')).body, /smallest order is \$10\.00\. Add \$9\.00 more/);
  assert.equal((await browser.get('/checkout')).to, '/cart');
});
test('placing an order saves it, empties the cart and sends an email', async () => {
  const { browser, details, id } = await order('Grilled Chicken Plate', { qty: '2', note: 'Well done' });
  const page = (await browser.get(`/order/${id}?placed=1`)).body;
  for (const text of ['Thank you!', '$28.00', '>Well done<', '1, Street, Area, City']) assert.ok(page.includes(text), text);
  assert.match((await browser.get('/cart')).body, /cart is empty/);
  const mail = emails().find((m) => m.includes(details.email));
  assert.match(mail, /Total: \$28\.00/);
  assert.match((await browser.get('/account/addresses')).body, /Default address/);
  await fillCart(browser);
  await checkout(browser);
  assert.equal((await browser.get('/account/addresses')).body.split('<p translate="no">1, Street, Area, City</p>').length, 2); // saved once
});
test('sending the same checkout twice makes one order', async () => {
  const { browser } = await newCustomer();
  await fillCart(browser);
  const { body } = await browser.get('/checkout');
  const form = { ...ADDRESS, key: /name="key" value="([^"]+)/.exec(body)[1], total: /name="total" value="(\d+)/.exec(body)[1] };
  const before = count('orders');
  const both = await Promise.all([1, 2].map(() => browser.post('/checkout', form, { from: '/checkout' })));
  assert.equal(count('orders'), before + 1);
  assert.equal(both[0].to.split('?')[0], both[1].to.split('?')[0]);
});
test('a missing address or phone is refused', async () => {
  const { browser } = await newCustomer();
  await fillCart(browser);
  assert.equal((await checkout(browser, { street: ' ' })).status, 422);
  assert.equal((await checkout(browser, { phone: 'x' })).status, 422);
});
test('I must see a changed price before ordering', async () => {
  const { browser } = await newCustomer();
  await fillCart(browser);
  assert.equal((await checkout(browser, { total: '100' })).status, 409);
  db.prepare('UPDATE dishes SET price = 1300 WHERE name = ?').run('Grilled Chicken Plate');
  assert.equal((await checkout(browser)).to, '/cart');
  assert.match((await browser.get('/cart')).body, /price of Grilled Chicken Plate changed/);
  assert.match((await checkout(browser)).to, /^\/order/);
  db.prepare('UPDATE dishes SET price = 1250 WHERE name = ?').run('Grilled Chicken Plate');
});
test('sold-out dishes can\'t be ordered', async () => {
  const boss = await admin();
  const { browser } = await newCustomer();
  await fillCart(browser);
  const id = dishId('Grilled Chicken Plate');
  await boss.post('/admin/menu/sold-out', { id, sold_out: '1' }, { from: '/admin/menu' });
  assert.match((await browser.get('/cart')).body, /isn't available now/);
  assert.equal((await browser.get('/checkout')).to, '/cart');
  assert.equal((await fillCart(browser, 'Grilled Chicken Plate')).status, 422);
  await boss.post('/admin/menu/sold-out', { id, sold_out: '' }, { from: '/admin/menu' });
  assert.equal((await browser.get('/checkout')).status, 200);
});
test('no orders while paused', async () => {
  const boss = await admin();
  const { browser } = await newCustomer();
  await fillCart(browser);
  await boss.post('/admin/pause', { paused: '1' }, { from: '/admin' });
  assert.match((await browser.get('/cart')).body, /not taking orders right now/);
  assert.equal((await browser.post('/checkout', ADDRESS, { from: '/cart' })).to, '/cart');
  await boss.post('/admin/pause', { paused: '' }, { from: '/admin' });
  assert.equal((await browser.get('/checkout')).status, 200);
});

/* Opening hours: 2026-12-23 is a Wednesday */
test('opening hours, also past midnight', () => {
  const at = (day, time, hours) => openState(new Date(`2026-12-${day}T${time}:00`), { ...restaurant(), paused: false, hours });
  const daily = Array(7).fill(['10:00', '23:00']);
  assert.deepEqual(at(23, '09:59', daily), { open: false, text: 'Closed now. Opens today at 10:00' });
  assert.deepEqual(at(23, '10:00', daily), { open: true, text: 'Open until 23:00' });
  assert.deepEqual(at(23, '23:00', daily), { open: false, text: 'Closed now. Opens tomorrow at 10:00' });
  const late = [null, null, null, ['18:00', '02:00'], null, null, null];
  assert.equal(at(24, '01:59', late).open, true);
  assert.deepEqual(at(24, '02:00', late), { open: false, text: 'Closed now. Opens Wednesday at 18:00' });
  assert.equal(at(23, '01:00', late).open, false);
  assert.equal(at(23, '12:00', Array(7).fill(null)).text, 'Closed');
});

/* Orders */
test('an order moves step by step and the customer follows it', async () => {
  const boss = await admin();
  const { browser, details, id } = await order();
  assert.ok((await boss.get('/admin/orders')).body.includes(`/admin/order/${id}"`));
  assert.match((await boss.post('/admin/orders/move', { id, status: 'Delivered' }, { from: '/admin' })).to, /error=late/);
  await deliver(boss, id);
  assert.equal(one('SELECT status FROM orders WHERE id = ?', id).status, 'Delivered');
  assert.ok((await browser.get(`/order/${id}`)).body.includes('Paid in cash'));
  assert.equal(emails().filter((m) => m.includes(details.email)).length, 4);
  assert.ok(!(await boss.get('/admin/orders')).body.includes(`/admin/order/${id}"`));
});
test('I can cancel only before cooking starts, and only my own order', async () => {
  const boss = await admin();
  const mine = await order();
  const other = await newCustomer();
  await other.browser.post('/order/cancel', { id: mine.id }, { from: '/account' });
  assert.equal(one('SELECT status FROM orders WHERE id = ?', mine.id).status, 'New');
  assert.equal((await other.browser.get(`/order/${mine.id}`)).status, 404);
  await mine.browser.post('/order/cancel', { id: mine.id }, { from: '/account' });
  assert.equal(one('SELECT status FROM orders WHERE id = ?', mine.id).status, 'Cancelled');
  const late = await order();
  await boss.post('/admin/orders/move', { id: late.id, status: 'Preparing' }, { from: '/admin' });
  assert.match((await late.browser.post('/order/cancel', { id: late.id }, { from: '/account' })).to, /late=1/);
  assert.equal(one('SELECT status FROM orders WHERE id = ?', late.id).status, 'Preparing');
});
test('the restaurant needs a reason to cancel, and the customer sees it', async () => {
  const boss = await admin();
  const { browser, id } = await order();
  assert.match((await boss.post('/admin/orders/move', { id, status: 'Cancelled', reason: ' ' }, { from: '/admin' })).to, /error=reason/);
  await boss.post('/admin/orders/move', { id, status: 'Cancelled', reason: 'Too far away' }, { from: '/admin' });
  assert.match((await browser.get(`/order/${id}`)).body, /Reason: Too far away/);
});
test('staff find orders and customers', async () => {
  const boss = await admin();
  const { details, id } = await order();
  for (const url of [`/admin/orders?q=${1000 + id}`, '/admin/orders?show=all', '/admin/orders?q=Lina']) assert.ok((await boss.get(url)).body.includes(`/admin/order/${id}"`), url);
  assert.ok((await boss.get(`/admin/customers?q=${1000 + id}`)).body.includes(details.email));
  const user = one('SELECT id FROM users WHERE email = ?', details.email).id;
  assert.ok((await boss.get(`/admin/customer/${user}`)).body.includes(`/admin/order/${id}"`));
});

/* Menu changes */
const dishForm = { name: 'Test Wrap', description: 'Tasty', section_id: 1, price: '7.50', allergens: 'Wheat' };
test('staff add, change, hide and delete a dish with a clean photo', async () => {
  const boss = await admin();
  const added = await boss.upload('/admin/dish/save', { ...dishForm, extra_name_0: 'Cheese', extra_price_0: '1' }, [['photo', PNG]], { from: '/admin/dish/new' });
  const id = Number(/dish\/(\d+)/.exec(added.to)[1]);
  const { photo } = one('SELECT photo FROM dishes WHERE id = ?', id);
  assert.ok(!(await new Browser().get(`/photos/${photo}`)).body.includes('SECRETPLACE'));
  const extra = one('SELECT id FROM choices WHERE dish_id = ?', id).id;
  const { browser } = await newCustomer();
  await fillCart(browser, 'Test Wrap', { [`extra_${extra}`]: '1', qty: '2' });
  const placed = Number(/order\/(\d+)/.exec((await checkout(browser)).to)[1]);
  await boss.upload('/admin/dish/save', { ...dishForm, id, name: 'New Wrap', price: '', size_name_0: 'Big', size_price_0: '9', size_name_1: 'Small', size_price_1: '6', extra_id_0: extra, extra_name_0: 'Cheese', extra_price_0: '2' }, [], { from: `/admin/dish/${id}` });
  assert.equal(one('SELECT price FROM dishes WHERE id = ?', id).price, 600);
  assert.equal(one("SELECT id FROM choices WHERE dish_id = ? AND kind = 'extra'", id).id, extra);
  await boss.post('/admin/dish/delete', { id }, { from: '/admin/menu' });
  const old = (await browser.get(`/order/${placed}`)).body;
  assert.ok(old.includes('Test Wrap') && old.includes('$17.00') && old.includes(photo));
  assert.equal((await new Browser().get(`/photos/${photo}`)).status, 200);
});
test('bad dishes are refused', async () => {
  const boss = await admin();
  const before = count('dishes');
  for (const bad of [{ name: '' }, { price: '' }, { price: '0' }, { price: 'abc' }, { size_name_0: 'Big' }, { extra_price_0: '1' }, { size_name_0: 'A', size_price_0: '1', size_name_1: 'a', size_price_1: '2' }]) {
    assert.equal((await boss.upload('/admin/dish/save', { ...dishForm, ...bad }, [], { from: '/admin/dish/new' })).status, 422, JSON.stringify(bad));
  }
  assert.equal((await boss.upload('/admin/dish/save', dishForm, [['photo', Buffer.from('<svg onload=alert(1)>')]], { from: '/admin/dish/new' })).status, 422);
  assert.equal(count('dishes'), before);
});
test('a removed size blocks the cart line until it is removed', async () => {
  const boss = await admin();
  const { browser } = await newCustomer();
  await fillCart(browser, 'French Fries', { size: choiceId('French Fries', 'Large'), qty: '3' });
  const id = dishId('French Fries');
  await boss.upload('/admin/dish/save', { id, name: 'French Fries', section_id: one('SELECT section_id s FROM dishes WHERE id = ?', id).s, price: '3' }, [], { from: `/admin/dish/${id}` });
  assert.match((await browser.get('/cart')).body, /choices for French Fries changed/);
  assert.equal((await browser.get('/checkout')).to, '/cart');
});
test('sections: add, rename, move, and delete only when empty', async () => {
  const boss = await admin();
  const from = '/admin/sections';
  assert.match((await boss.post('/admin/sections/save', { name: 'Breakfast' }, { from })).to, /done=saved/);
  const { id } = one("SELECT id FROM sections WHERE name = 'Breakfast'");
  assert.match((await boss.post('/admin/sections/save', { name: 'breakfast' }, { from })).to, /error=name/);
  await boss.post('/admin/sections/save', { id, name: 'Brunch' }, { from });
  await boss.post('/admin/sections/up', { id }, { from });
  const names = db.prepare('SELECT name FROM sections ORDER BY position').all().map((s) => s.name);
  assert.equal(names.at(-2), 'Brunch');
  assert.match((await boss.post('/admin/sections/delete', { id }, { from })).to, /done=deleted/);
  assert.match((await boss.post('/admin/sections/delete', { id: 1 }, { from })).to, /error=used/);
});
test('restaurant settings are saved and checked', async () => {
  const boss = await admin();
  const old = restaurant();
  const hours = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [[`open_${i}`, '00:00'], [`close_${i}`, '00:00']]).flat());
  const form = { name: 'Olive & Oak', about: 'Good food', phone: '0599 111 222', address: '', area: 'Downtown', fee: '0', minimum: '5', minutes: '20 to 30', ...hours };
  assert.equal((await boss.post('/admin/restaurant', form, { from: '/admin/restaurant' })).status, 303);
  const home = (await new Browser().get('/')).body;
  for (const text of ['Olive &amp; Oak', 'Downtown', 'Delivery free', 'Open all day']) assert.ok(home.includes(text), text);
  assert.equal((await new Browser().get('/about')).status, 200);
  for (const bad of [{ name: '' }, { fee: '-1' }, { phone: 'x' }, { open_3: '25:00' }]) assert.equal((await boss.post('/admin/restaurant', { ...form, ...bad }, { from: '/admin/restaurant' })).status, 422);
  save(old);
});

/* Reviews */
test('only customers who received a dish review it, once, and staff can hide it', async () => {
  const boss = await admin();
  const { browser, id } = await order('Lentil Soup', { qty: '3' });
  const item = one('SELECT id FROM order_items WHERE order_id = ?', id).id;
  assert.equal((await browser.get(`/review/new?item=${item}`)).status, 409);
  await deliver(boss, id);
  assert.match((await browser.get(`/order/${id}`)).body, /Write a review/);
  const form = { item, rating: '4', body: 'Warm and good <i>' };
  const from = `/review/new?item=${item}`;
  assert.equal((await browser.post('/review/send', { ...form, rating: '6' }, { from })).status, 422);
  assert.equal((await (await newCustomer()).browser.post('/review/send', form, { from: '/account' })).status, 404);
  assert.match((await browser.post('/review/send', form, { from })).to, /reviewed=1/);
  assert.equal((await browser.post('/review/send', form, { from: '/account' })).status, 409);
  const dish = (await new Browser().get(`/dish/${dishId('Lentil Soup')}`)).body;
  assert.ok(dish.includes('Warm and good &lt;i&gt;') && dish.includes('>Lina</strong>') && !dish.includes('Lina Test'));
  await boss.post('/admin/review', { id: one('SELECT MAX(id) id FROM reviews').id, hide: '1' }, { from: '/admin' });
  assert.ok(!(await new Browser().get(`/dish/${dishId('Lentil Soup')}`)).body.includes('Warm and good'));
});

test('sample dishes have photos, and a photo from the restaurant is never replaced', () => {
  const { addSamplePhotos } = require('../src/sample-photos');
  assert.equal(one("SELECT COUNT(*) n FROM dishes WHERE drawing <> '' AND photo = ''").n, 0);
  db.prepare("UPDATE dishes SET photo = 'mine.jpg', description = 'My text' WHERE drawing = 'cake'").run();
  db.prepare("DELETE FROM settings WHERE key = 'sample_photos_added'").run();
  addSamplePhotos();
  assert.deepEqual({ ...one("SELECT photo, description FROM dishes WHERE drawing = 'cake'") }, { photo: 'mine.jpg', description: 'My text' });
});
