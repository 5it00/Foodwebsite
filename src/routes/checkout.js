// Addresses, checkout, and my orders
const { db, tx } = require('../db');
const { get, post } = require('../app');
const cart = require('../cart');
const orders = require('../orders');
const payments = require('../payments');
const reviews = require('../reviews');
const { newToken } = require('../security');
const { cleanPhone, whole } = require('../validate');
const { restaurant, openState, delivers, where } = require('../restaurant');
const { date, time, badge, itemsView, sumsView, orderSums, refundsView } = require('../orderview');
const { h, money, csrfField, field, notice, layout, messagePage } = require('../views');

const mustLogIn = (ctx, next) => (ctx.user ? false : (ctx.redirect(`/login?next=${encodeURIComponent(next)}`), true));
const addressText = (a) => [a.building, a.street, a.area, a.city].join(', ') + (a.notes ? ` (${a.notes})` : '');

/* ---------- Addresses ---------- */

const PARTS = [['city', 'City'], ['area', 'Area'], ['street', 'Street'], ['building', 'Building'], ['notes', 'Notes for the driver (optional)']];
const addressesOf = (userId) => db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id').all(userId);
const NO_DELIVERY = 'We don\'t deliver to this area.';
// When the restaurant lists its areas, customers choose one of them.
function areaSelect(value, error) {
  const { areas } = restaurant();
  return `<div class="field${error ? ' has-error' : ''}"><label for="area">Area</label><select id="area" name="area" required${error ? ' aria-invalid="true" aria-describedby="area-error"' : ''}><option value="">Choose your area</option>
    ${areas.map((a) => `<option value="${h(a)}"${a.toLowerCase() === String(value || '').toLowerCase() ? ' selected' : ''}>${h(a)}</option>`).join('')}</select><p class="hint">We only deliver to these areas.</p>${error ? `<p class="error" id="area-error">${h(error)}</p>` : ''}</div>`;
}
const addressFields = (values = {}, errors = {}) => PARTS.map(([name, label]) => (name === 'area' && restaurant().areas.length ? areaSelect(values.area, errors.area)
  : field({ label, name, value: values[name], error: errors[name], required: name !== 'notes' }))).join('');

function readAddress(form) {
  const values = Object.fromEntries(PARTS.map(([name]) => [name, String(form[name] || '').trim()]));
  const errors = {};
  for (const [name, label] of PARTS) {
    if (name !== 'notes' && !values[name]) errors[name] = `Enter the ${label.toLowerCase()}.`;
    else if (values[name].length > 200) errors[name] = 'Use 200 characters or fewer.';
  }
  if (!errors.area && !delivers(values.area)) errors.area = NO_DELIVERY;
  return { values, errors, ok: !Object.keys(errors).length };
}
// The first address becomes the default.
const saveAddress = (userId, a) => db.prepare(`INSERT INTO addresses (user_id, city, area, street, building, notes, is_default)
  VALUES (?, ?, ?, ?, ?, ?, NOT EXISTS (SELECT 1 FROM addresses WHERE user_id = ?))`).run(userId, a.city, a.area, a.street, a.building, a.notes, userId);

function addressesPage(ctx, { id = null, values = {}, errors = {} } = {}) {
  const list = addressesOf(ctx.user.id);
  const act = (a, action, label) => `<form method="post" action="/account/addresses/${action}">${csrfField(ctx)}<input type="hidden" name="id" value="${a.id}"><button class="link remove" type="submit">${label}</button></form>`;
  return layout(ctx, 'My addresses', `<p class="crumb"><a href="/account">My account</a></p><h1>My addresses</h1>
    ${list.length ? `<ul class="values">${list.map((a) => `<li class="address"><div><p translate="no">${h(addressText(a))}</p>${a.is_default ? '<p class="meta">Default address</p>' : ''}${delivers(a.area) ? '' : `<p class="error">${NO_DELIVERY}</p>`}</div>
      <div class="actions"><a href="/account/addresses?edit=${a.id}#form">Edit</a>${a.is_default ? '' : act(a, 'default', 'Make default')}${act(a, 'delete', 'Delete')}</div></li>`).join('')}</ul>` : '<p>No saved addresses yet.</p>'}
    <section class="card narrow" id="form"><h2>${id ? 'Edit address' : 'Add an address'}</h2>
      <form method="post" action="/account/addresses/save" novalidate>${csrfField(ctx)}${id ? `<input type="hidden" name="id" value="${id}">` : ''}${addressFields(values, errors)}
      <button class="button" type="submit">Save address</button></form></section>`);
}
const ownAddress = (ctx, id) => db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(Number(id) || 0, ctx.user.id);

get('/account/addresses', (ctx) => {
  if (mustLogIn(ctx, '/account/addresses')) return;
  const editing = ctx.query.edit && ownAddress(ctx, ctx.query.edit);
  ctx.html(addressesPage(ctx, editing ? { id: editing.id, values: editing } : {}));
});
post('/account/addresses/save', (ctx) => {
  if (mustLogIn(ctx, '/account/addresses')) return;
  const old = ctx.form.id ? ownAddress(ctx, ctx.form.id) : null;
  if (ctx.form.id && !old) return ctx.redirect('/account/addresses');
  const { values: a, errors, ok } = readAddress(ctx.form);
  if (!ok) return ctx.html(addressesPage(ctx, { id: old?.id, values: a, errors }), 422);
  if (old) db.prepare('UPDATE addresses SET city = ?, area = ?, street = ?, building = ?, notes = ? WHERE id = ?').run(a.city, a.area, a.street, a.building, a.notes, old.id);
  else saveAddress(ctx.user.id, a);
  ctx.redirect('/account/addresses');
});
post('/account/addresses/default', (ctx) => {
  if (mustLogIn(ctx, '/account/addresses')) return;
  const a = ownAddress(ctx, ctx.form.id);
  if (a) db.prepare('UPDATE addresses SET is_default = (id = ?) WHERE user_id = ?').run(a.id, ctx.user.id);
  ctx.redirect('/account/addresses');
});
post('/account/addresses/delete', (ctx) => {
  if (mustLogIn(ctx, '/account/addresses')) return;
  const a = ownAddress(ctx, ctx.form.id);
  if (a) tx(() => {
    db.prepare('DELETE FROM addresses WHERE id = ?').run(a.id);
    if (a.is_default) db.prepare('UPDATE addresses SET is_default = 1 WHERE id = (SELECT MIN(id) FROM addresses WHERE user_id = ?)').run(ctx.user.id);
  });
  ctx.redirect('/account/addresses');
});

/* ---------- Checkout ---------- */

function checkoutPage(ctx, { form = {}, errors = {}, error = '' } = {}) {
  const { lines, subtotal, fee, total, discount, code, codeProblem } = cart.read(ctx.owner);
  const r = restaurant();
  const saved = addressesOf(ctx.user.id);
  const online = total > 0 ? payments.methods() : [];
  const pay = online.includes(form.payment) ? form.payment : 'cash';
  const way = (name, label, text) => `<label class="choice"><input type="radio" name="payment" value="${name}"${pay === name ? ' checked' : ''}><span>${label}<small>${text}</small></span></label>`;
  const chosen = form.address || String(saved.find((a) => delivers(a.area, r))?.id ?? 'new');
  return layout(ctx, 'Checkout', `<h1>Checkout</h1>${notice(error, 'bad')}${notice(codeProblem, 'bad')}
  <form method="post" action="/checkout" novalidate class="cart">${csrfField(ctx)}<input type="hidden" name="key" value="${h(form.key || newToken())}"><input type="hidden" name="total" value="${total}">
    <div>
      <section class="card"><h2>Where should we deliver?</h2>${where(r) ? `<p>We deliver in ${h(where(r))}.</p>` : ''}
        ${saved.map((a) => `<label class="choice"><input type="radio" name="address" value="${a.id}"${!delivers(a.area, r) ? ' disabled' : chosen === String(a.id) ? ' checked' : ''}><span><span translate="no">${h(addressText(a))}</span>${!delivers(a.area, r) ? ` <small>${NO_DELIVERY}</small>` : a.is_default ? ' <small>Default</small>' : ''}</span></label>`).join('')}
        ${saved.length ? `<label class="choice"><input type="radio" name="address" value="new"${chosen === 'new' ? ' checked' : ''}><span>Use a new address</span></label>` : '<input type="hidden" name="address" value="new">'}
        <div class="${saved.length ? 'new-address' : ''}">${addressFields(form, errors)}
          <label class="choice"><input type="checkbox" name="save" value="1"${form.key && !form.save ? '' : ' checked'}><span>Save this address to my account</span></label></div>
        ${field({ label: 'Phone for the driver', name: 'phone', type: 'tel', value: form.phone ?? ctx.user.phone, error: errors.phone, autocomplete: 'tel' })}
      </section>
      <section class="card"><h2>How do you want to pay?</h2>
        ${way('cash', 'Cash on delivery', 'Pay the driver when your food arrives.')}${online.includes('card') ? way('card', 'Card', 'You pay now, on the secure page of PayTabs. We never see your card number.') : ''}${online.includes('wallet') ? way('wallet', 'Mobile wallet', 'You pay now, on the secure page of PayTabs.') : ''}</section>
      <section class="card"><h2>Your food</h2>${itemsView(lines)}</section>
    </div>
    <aside class="card summary"><h2>Total</h2>${sumsView(subtotal, fee, total, online.length ? 'To pay' : 'To pay in cash', discount, code?.code)}
      <button class="button wide" type="submit" data-once>Place order</button><p class="hint"><span>By ordering, you accept our</span> <a href="/policy/terms">terms</a> <span>and</span> <a href="/policy/cancellation">cancellation policy</a>.</p><p class="hint">Delivery takes about ${h(r.minutes)} minutes.</p></aside>
  </form>`);
}
// The cart page says what is wrong.
function cartNotReady(ctx) {
  const { lines, missing } = cart.read(ctx.owner);
  return !lines.length || missing > 0 || cart.problems(lines).length > 0 || !openState().open;
}

get('/checkout', (ctx) => {
  if (mustLogIn(ctx, '/checkout')) return;
  if (cartNotReady(ctx)) return ctx.redirect('/cart');
  ctx.html(checkoutPage(ctx));
});

post('/checkout', async (ctx) => {
  if (mustLogIn(ctx, '/checkout')) return;
  const { form, user } = ctx;
  const key = /^[\w-]{43}$/.test(form.key || '') ? form.key : newToken();
  // The same checkout sent twice shows the order that was already placed.
  const existing = db.prepare('SELECT id FROM orders WHERE user_id = ? AND checkout_key = ?').get(user.id, key);
  if (existing) return ctx.redirect(`/order/${existing.id}`);
  if (cartNotReady(ctx)) return ctx.redirect('/cart');

  const method = form.payment || 'cash';
  if (method !== 'cash' && !(payments.methods().includes(method) && cart.read(ctx.owner).total > 0)) return ctx.html(checkoutPage(ctx, { form: { ...form, key }, error: 'Choose another way to pay.' }), 422);
  const phone = cleanPhone(form.phone);
  const errors = phone ? {} : { phone: 'Enter a phone number with 7 to 15 digits.' };
  let address = form.address === 'new' ? null : ownAddress(ctx, form.address);
  if (!address) {
    const read = readAddress(form);
    Object.assign(errors, read.errors);
    address = read.values;
  } else if (!delivers(address.area)) return ctx.html(checkoutPage(ctx, { form: { ...form, key, address: '' }, error: `${NO_DELIVERY} Choose another address.` }), 422);
  if (Object.keys(errors).length) return ctx.html(checkoutPage(ctx, { form: { ...form, key }, errors, error: 'Check the marked fields.' }), 422);
  if (whole(form.total) !== cart.read(ctx.owner).total) return ctx.html(checkoutPage(ctx, { form: { ...form, key }, error: 'The total changed. Check it and place the order again.' }), 409);

  const { lines, fee, discount, code, total } = cart.read(ctx.owner);
  const order = { name: user.name, phone, address: addressText(address), fee, discount, code: discount ? code.code : '', code_id: discount ? code.id : null, lang: ctx.lang,
    lines: lines.map(({ id, dish_id, name, size, extras, note, image, price, qty }) => ({ id, dish_id, name, size, extras, note, image, price, qty })) };
  const saveIt = () => { if (form.address === 'new' && form.save && !addressesOf(user.id).some((a) => addressText(a) === order.address)) saveAddress(user.id, address); };
  if (method !== 'cash') {
    saveIt();
    // The order is placed when PayTabs says it is paid. Until then the cart stays as it is.
    try { return ctx.redirect(await payments.begin({ user, key, method, amount: total, order })); } catch (e) {
      console.error('A payment could not start:', e.message);
      return ctx.html(checkoutPage(ctx, { form: { ...form, key: newToken() }, error: 'Online payment doesn\'t work right now. Try again, or pay in cash.' }), 502);
    }
  }
  const orderId = tx(() => { saveIt(); return orders.place({ ...order, user_id: user.id, key }); });
  orders.announce(orderId);
  ctx.redirect(`/order/${orderId}?placed=1`);
});

/* ---------- My orders ---------- */

get('/account/orders', (ctx) => {
  if (mustLogIn(ctx, '/account/orders')) return;
  const list = db.prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(ctx.user.id).map((o) => orders.load(o.id));
  ctx.html(layout(ctx, 'My orders', `<p class="crumb"><a href="/account">My account</a></p><h1>My orders</h1>
    ${list.length ? `<ul class="values">${list.map((o) => `<li><a class="order-row" href="/order/${o.id}"><strong>Order ${o.number}</strong><span>${badge(o.status)}</span><span class="meta">${date(o.created_at)}</span><strong>${money(o.total)}</strong></a></li>`).join('')}</ul>`
    : '<p>You haven\'t ordered anything yet.</p><a class="button" href="/">See the menu</a>'}`));
});

const STEPS = [['New', 'Order received'], ['Preparing', 'Preparing your food'], ['On the way', 'On the way'], ['Delivered', 'Delivered']];
function track(o) {
  if (o.status === 'Cancelled') return `<p class="notice bad">This order was cancelled.${o.cancel_reason ? ` Reason: ${h(o.cancel_reason)}` : ''}</p>`;
  const at = STEPS.findIndex(([s]) => s === o.status);
  const when = (s) => o.events.find((e) => e.status === s)?.at;
  return `<ol class="track">${STEPS.map(([s, label], i) => `<li class="${i <= at ? 'done' : ''}"${i === at ? ' aria-current="step"' : ''}><strong>${label}</strong><span class="meta">${when(s) ? time(when(s)) : ''}</span></li>`).join('')}</ol>`;
}

get('/order/:id', (ctx) => {
  if (mustLogIn(ctx, ctx.url.pathname)) return;
  const order = orders.load(ctx.id);
  if (!order || order.user_id !== ctx.user.id) return ctx.html(messagePage(ctx, 'Order not found', 'Check the link, or open My orders.', '<a class="button" href="/account/orders">My orders</a>'), 404);
  const r = restaurant();
  const active = orders.ACTIVE.includes(order.status);
  const extra = (i) => {
    const review = reviews.itemFor(i.id, ctx.user.id);
    return !review.closed ? `<a href="/review/new?item=${i.id}">Write a review</a>` : review.reviewed ? '<small>You reviewed this</small>' : '';
  };
  ctx.html(layout(ctx, `Order ${order.number}`, `${ctx.query.placed ? `<div class="thanks"><h1>Thank you! We have your order.</h1><p>Your order number is <strong>${order.number}</strong>.${active ? ` It takes about ${h(r.minutes)} minutes.` : ''}</p></div>`
    : `<p class="crumb"><a href="/account/orders">My orders</a></p><h1>Order ${order.number}</h1>`}
    ${notice(ctx.query.late ? 'We already started cooking, so this order can\'t be cancelled here. Please call us.' : '', 'bad')}${notice(ctx.query.reviewed ? 'Thank you! Your review is on the dish\'s page.' : '')}
    <section class="card">${track(order)}${active ? '<p class="hint">This page updates by itself.</p>' : ''}
      ${order.status === 'New' ? `<form method="post" action="/order/cancel" class="after">${csrfField(ctx)}<input type="hidden" name="id" value="${order.id}"><button class="button small danger" type="submit">Cancel order</button>${order.online ? '<p class="hint">We send all your money back.</p>' : ''}</form>` : ''}</section>
    <section class="card"><h2>Your food</h2>${itemsView(order.items, extra)}${orderSums(order)}${refundsView(order)}</section>
    <section class="card"><h2>Delivery</h2><dl class="details"><div><dt>Name</dt><dd translate="no">${h(order.name)}</dd></div><div><dt>Address</dt><dd translate="no">${h(order.address)}</dd></div><div><dt>Phone</dt><dd>${h(order.phone)}</dd></div>
      <div><dt>Payment</dt><dd>${orders.PAYMENT[order.payment]}</dd></div><div><dt>Ordered</dt><dd>${date(order.created_at)}</dd></div>${r.phone ? `<div><dt>Questions?</dt><dd><a href="tel:${h(r.phone)}">${h(r.phone)}</a></dd></div>` : ''}</dl></section>`, { refresh: active ? 30 : 0 }));
});

post('/order/cancel', (ctx) => {
  if (mustLogIn(ctx, '/account/orders')) return;
  const order = db.prepare('SELECT id FROM orders WHERE id = ? AND user_id = ?').get(whole(ctx.form.id) || 0, ctx.user.id);
  if (!order) return ctx.redirect('/account/orders');
  ctx.redirect(`/order/${order.id}${orders.move(order.id, 'Cancelled', ctx.user.id, { customer: true }) ? '' : '?late=1'}`);
});
