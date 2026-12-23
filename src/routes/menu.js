// Home, menu, search, dish page and cart
const { get, post } = require('../app');
const cart = require('../cart');
const { methods } = require('../payments');
const reviews = require('../reviews');
const { dish, menu } = require('../menu');
const { picture } = require('../photos');
const { whole } = require('../validate');
const { DAYS, restaurant, openState, where } = require('../restaurant');
const { choiceText, sumsView, stars, reviewView } = require('../orderview');
const { h, money, csrfField, area, notice, layout, messagePage } = require('../views');

const tags = (d) => `${d.vegetarian ? '<span class="tag veg">Vegetarian</span>' : ''}${d.spicy ? '<span class="tag hot">Spicy</span>' : ''}`;
const priceOf = (d) => (d.sizes.length > 1 ? `From ${money(d.price)}` : money(d.price));

// Stays at the bottom of the menu, so the cart is always close.
function cartBar(ctx) {
  const n = ctx.cartCount();
  return n ? `<a class="cart-bar" href="/cart"><span>${n} ${n === 1 ? 'item' : 'items'}</span><strong>See my cart</strong><span>${money(cart.read(ctx.owner).subtotal)}</span></a>` : '';
}

const card = (ctx, d, back) => `<li class="dish${d.sold_out ? ' gone' : ''}" id="dish-${d.id}"><a class="picture" href="/dish/${d.id}" tabindex="-1" aria-hidden="true"><img src="${picture(d)}" alt="" width="400" height="300" loading="lazy"></a>
  <div class="dish-text"><h3><a href="/dish/${d.id}">${h(d.name)}</a></h3><p class="about">${h(d.description)}</p>${d.vegetarian || d.spicy ? `<p class="tags">${tags(d)}</p>` : ''}
  <div class="dish-end"><strong class="price">${priceOf(d)}</strong>${d.sold_out ? '<span class="meta">Sold out</span>' : d.sizes.length ? `<a class="button small light" href="/dish/${d.id}">Choose<span class="hide"> ${h(d.name)}</span></a>`
    : `<form method="post" action="/cart/add">${csrfField(ctx)}<input type="hidden" name="dish" value="${d.id}"><input type="hidden" name="back" value="${h(back)}"><button class="button small" type="submit">Add<span class="hide"> ${h(d.name)}</span></button></form>`}</div></div></li>`;
const menuView = (ctx, list, back) => list.map((s) => `<section class="menu-section" id="section-${s.id}"><h2>${h(s.name)}</h2><ul class="dishes">${s.dishes.map((d) => card(ctx, d, back)).join('')}</ul></section>`).join('');

get('/', (ctx) => {
  const r = restaurant();
  const list = menu();
  const heroes = list.flatMap((s) => s.dishes.filter((d) => !d.sold_out).slice(0, 1)).slice(0, 3);
  ctx.html(layout(ctx, 'Home', `<section class="hero"><div><h1>${h(r.name)}</h1><p>${h(r.about)}</p><a class="button light" href="#menu">See the menu</a>
      <p class="facts">${where(r) ? `<span>We deliver in ${h(where(r))}.</span> ` : ''}${r.minimum ? `<span>Smallest order ${money(r.minimum)}.</span> ` : ''}<span>${methods().length ? 'Pay online or in cash on delivery.' : 'Pay cash on delivery.'}</span></p></div>
      <div class="hero-pictures">${heroes.map((d) => `<a href="/dish/${d.id}"><img src="${picture(d)}" alt="${h(d.name)}" width="400" height="300"></a>`).join('')}</div></section>
    <div id="menu">${list.length ? `<nav class="chips menu-nav" aria-label="Menu sections">${list.map((s) => `<a href="#section-${s.id}">${h(s.name)}</a>`).join('')}<a href="/menu?vegetarian=1">Vegetarian</a></nav>${menuView(ctx, list, '/')}` : '<p>The menu is coming soon.</p>'}</div>${cartBar(ctx)}`));
});

get('/menu', (ctx) => {
  const q = (ctx.query.q || '').trim().slice(0, 100);
  const vegetarian = ctx.query.vegetarian === '1';
  const list = menu({ q, vegetarian });
  const n = list.reduce((sum, s) => sum + s.dishes.length, 0);
  const url = (veg) => { const p = new URLSearchParams({ ...(q && { q }), ...(veg && { vegetarian: '1' }) }); return `/menu${p.size ? `?${p}` : ''}`; };
  ctx.html(layout(ctx, q ? `Search: ${q}` : 'Menu', `<h1>${q ? `Results for “${h(q)}”` : vegetarian ? 'Vegetarian dishes' : 'Menu'}</h1>
    <nav class="chips" aria-label="Filter"><a href="${h(url(false))}"${vegetarian ? '' : ' aria-current="page"'}>Everything</a><a href="${h(url(true))}"${vegetarian ? ' aria-current="page"' : ''}>Vegetarian</a></nav>
    <p class="total" role="status">${n} ${n === 1 ? 'dish' : 'dishes'}</p>${n ? menuView(ctx, list, url(vegetarian)) : '<p>Nothing on the menu matches.</p><a class="button" href="/menu">See the whole menu</a>'}${cartBar(ctx)}`));
});

/* ---------- Dish ---------- */

const optionsIn = (form) => ({
  size: whole(form.size) || 0, extras: Object.keys(form).map((k) => Number(/^extra_(\d{1,9})$/.exec(k)?.[1])).filter(Boolean),
  note: String(form.note || '').replace(/\s+/g, ' ').trim(), qty: form.qty === undefined ? 1 : whole(form.qty) || 0,
});
const qtyOptions = (qty) => Array.from({ length: cart.MAX_QTY }, (_, i) => `<option${i + 1 === qty ? ' selected' : ''}>${i + 1}</option>`).join('');

function dishPage(ctx, d, { chosen = { size: 0, extras: [], note: '', qty: 1 }, error = '' } = {}) {
  const { phone } = restaurant();
  const total = reviews.totals(d.id);
  const list = reviews.list(d.id, { limit: reviews.SHOWN });
  return layout(ctx, d.name, `<p class="crumb"><a href="/#dish-${d.id}">Menu</a></p><div class="detail"><img class="dish-picture" src="${picture(d)}" alt="" width="400" height="300">
    <div><h1>${h(d.name)}</h1>${total.n ? `<p><a class="rating" href="#reviews">${stars(Math.round(total.average * 10) / 10)} ${total.average.toFixed(1)} (${total.n})</a></p>` : ''}
      <p class="price big">${priceOf(d)}</p><p>${h(d.description)}</p><p class="tags">${tags(d)}</p>
      <p class="allergens"><strong>Allergens:</strong> ${d.allergens ? h(d.allergens) : 'none listed'}. ${phone ? `Allergic to something? Call us first: <a href="tel:${h(phone)}">${h(phone)}</a>` : 'If you are allergic to something, ask the restaurant before you order.'}</p>
      ${notice(error, 'bad')}${d.sold_out ? '<p class="notice bad">Sold out for now.</p>' : `<form method="post" action="/cart/add">${csrfField(ctx)}<input type="hidden" name="dish" value="${d.id}">
      ${d.sizes.length ? `<fieldset class="sizes"><legend>Size</legend>${d.sizes.map((s, i) => `<label><input type="radio" name="size" value="${s.id}" required${chosen.size === s.id || (!d.sizes.some((x) => x.id === chosen.size) && i === 0) ? ' checked' : ''}><span>${h(s.name)}<small>${money(s.price)}</small></span></label>`).join('')}</fieldset>` : ''}
      ${d.extras.length ? `<fieldset class="plain extras"><legend>Extras</legend>${d.extras.map((e) => `<label class="choice"><input type="checkbox" name="extra_${e.id}" value="1"${chosen.extras.includes(e.id) ? ' checked' : ''}><span>${h(e.name)}</span><small>${e.price ? `+${money(e.price)}` : 'Free'}</small></label>`).join('')}</fieldset>` : ''}
      ${area({ label: 'Note for the kitchen (optional)', name: 'note', value: chosen.note, rows: 2, hint: 'Like “no onions”.' })}
      <div class="add-row"><label>Quantity<select name="qty">${qtyOptions(chosen.qty)}</select></label><button class="button" type="submit">Add to cart</button></div></form>`}</div></div>
    <section class="reviews" id="reviews"><h2>Reviews</h2>${list.length ? `<ul class="review-list">${list.map((r) => reviewView(r)).join('')}</ul>${total.n > list.length ? `<p class="hint">Showing the newest ${list.length} of ${total.n}.</p>` : ''}` : '<p>No reviews yet. Customers can write one after their food is delivered.</p>'}</section>`);
}
const noDish = (ctx) => ctx.html(messagePage(ctx, 'Dish not found', 'This dish isn\'t on the menu any more.', '<a class="button" href="/">See the menu</a>'), 404);

get('/dish/:id', (ctx) => {
  const d = dish(ctx.id);
  if (!d || d.hidden) return noDish(ctx);
  ctx.html(dishPage(ctx, d));
});

/* ---------- Cart ---------- */

post('/cart/add', (ctx) => {
  const d = dish(whole(ctx.form.dish));
  if (!d || d.hidden) return noDish(ctx);
  const chosen = optionsIn(ctx.form);
  const error = cart.add(ctx.owner, d.id, chosen);
  if (error) return ctx.html(dishPage(ctx, d, { chosen, error }), 422);
  // Back to the same place on the menu
  const back = /^\/(menu(\?[\w=&%+.*~-]*)?)?$/.test(ctx.form.back || '') ? ctx.form.back : '/';
  ctx.redirect(`${back}#dish-${d.id}`);
});

function cartPage(ctx, { typed = '', error = '' } = {}) {
  const { lines, subtotal, fee, total, missing, minimum, code, codeProblem, discount } = cart.read(ctx.owner);
  const changed = cart.problems(lines);
  cart.acceptPrices(changed);
  const state = openState();
  if (!lines.length) return layout(ctx, 'Cart', '<section class="card narrow"><h1>Your cart is empty</h1><p>Choose something from the menu.</p><a class="button" href="/">See the menu</a></section>');
  const blocked = changed.some((c) => c.blocking);
  const codeForm = code ? `${notice(codeProblem, 'bad')}<form method="post" action="/cart/code">${csrfField(ctx)}<input type="hidden" name="code" value=""><button class="link remove" type="submit"><span>Remove the code</span>&nbsp;<span translate="no">${h(code.code)}</span></button></form>`
    : `<details class="code"${error ? ' open' : ''}><summary>I have a discount code</summary><form method="post" action="/cart/code" class="reason-form">${csrfField(ctx)}<label>Discount code<input name="code" value="${h(typed)}" autocomplete="off" autocapitalize="characters" maxlength="20" required></label><button class="button small light" type="submit">Use code</button></form>${error ? `<p class="error" role="alert">${h(error)}</p>` : ''}</details>`;
  return layout(ctx, 'Cart', `<h1>Your cart</h1>${changed.map((c) => notice(c.text, 'bad')).join('')}<div class="cart"><section class="card">${lines.map((l) => `<div class="line${l.available ? '' : ' gone'}">
      <img src="${h(l.image)}" alt="" width="400" height="300"><div><h3><a href="/dish/${l.dish_id}">${h(l.name)}</a></h3>${choiceText(l)}</div>
      <div class="line-end">${l.available ? `<form method="post" action="/cart/change" data-auto>${csrfField(ctx)}<input type="hidden" name="id" value="${l.id}"><label>Quantity<select name="qty">${qtyOptions(l.qty)}</select></label><button class="button small light no-js" type="submit">Update</button></form>` : '<span>Not available</span>'}
      <form method="post" action="/cart/change">${csrfField(ctx)}<input type="hidden" name="id" value="${l.id}"><input type="hidden" name="qty" value="0"><button class="link remove" type="submit">Remove<span class="hide"> ${h(l.name)}</span></button></form><strong>${money(l.available ? l.price * l.qty : 0)}</strong></div></div>`).join('')}</section>
    <aside class="card summary"><h2>Total</h2>${sumsView(subtotal, fee, total, methods().length ? 'To pay' : 'To pay in cash', discount, code?.code)}${codeForm}
      ${!state.open ? `<p class="notice bad">${h(state.text)}. Your cart will be kept.</p>` : missing ? `<p class="notice bad">The smallest order is ${money(minimum)}. Add ${money(missing)} more.</p>` : blocked ? '' : '<a class="button wide" href="/checkout">Go to checkout</a>'}
      <p class="after"><a href="/">Add more food</a></p></aside></div>`);
}
get('/cart', (ctx) => ctx.html(cartPage(ctx)));

// An empty code removes the one in use.
post('/cart/code', (ctx) => {
  const typed = String(ctx.form.code || '').trim().slice(0, 20);
  if (!typed) { cart.dropCode(ctx.owner); return ctx.redirect('/cart'); }
  const error = cart.useCode(ctx.owner, typed);
  if (error) return ctx.html(cartPage(ctx, { typed, error }), 422);
  ctx.redirect('/cart');
});

post('/cart/change', (ctx) => {
  const qty = whole(ctx.form.qty);
  if (qty !== null) cart.setQty(ctx.owner, whole(ctx.form.id) || 0, qty);
  ctx.redirect('/cart');
});

/* ---------- About ---------- */

get('/about', (ctx) => {
  const r = restaurant();
  const row = (label, text) => (text ? `<div><dt>${label}</dt><dd>${text}</dd></div>` : '');
  ctx.html(layout(ctx, 'Opening hours and delivery', `<h1>Opening hours and delivery</h1><div class="two"><section class="card"><h2>Opening hours</h2><dl class="details">${r.hours.map((t, i) => row(DAYS[i], !t ? 'Closed' : t[0] === t[1] ? 'All day' : `${t[0]} to ${t[1]}`)).join('')}</dl></section>
    <section class="card"><h2>Delivery</h2><dl class="details">${row('Fee', r.fee ? money(r.fee) : 'Free')}${row('Time', `About ${h(r.minutes)} minutes`)}${row('Smallest order', r.minimum ? money(r.minimum) : '')}${row('Where', h(where(r)))}${row('Payment', ['Cash on delivery', ...methods().map((m) => ({ card: 'Card', wallet: 'Mobile wallet' })[m])].map((w) => `<span>${w}</span>`).join('<br>'))}${row('Phone', r.phone && `<a href="tel:${h(r.phone)}">${h(r.phone)}</a>`)}${row('Address', h(r.address))}</dl></section></div>`));
});
