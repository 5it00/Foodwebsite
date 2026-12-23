// Review a dish
const { db } = require('../db');
const { get, post } = require('../app');
const reviews = require('../reviews');
const { whole } = require('../validate');
const { h, csrfField, area, notice, layout, messagePage } = require('../views');

const { RATINGS } = reviews;
const MAX_TEXT = 1000;
const logInFirst = (ctx) => (ctx.user ? false : (ctx.redirect(`/login?next=${encodeURIComponent(ctx.req.method === 'POST' ? '/account/orders' : ctx.url.pathname + ctx.url.search)}`), true));
const missing = (ctx) => ctx.html(messagePage(ctx, 'Not found', 'Open the order and try again.', '<a class="button" href="/account/orders">My orders</a>'), 404);
const closed = (ctx, item) => ctx.html(messagePage(ctx, 'You can\'t review this dish', item.closed, `<a class="button" href="/order/${item.order_id}">Back to the order</a>`), 409);

function reviewPage(ctx, item, v = {}, errors = {}) {
  const radios = (name, options, chosen) => options.map(([value, label]) => `<label class="choice"><input type="radio" name="${name}" value="${value}"${String(value) === String(chosen) ? ' checked' : ''}><span>${label}</span></label>`).join('');
  const problem = (name) => (errors[name] ? `<p class="error">${errors[name]}</p>` : '');
  return layout(ctx, 'Write a review', `<p class="crumb"><a href="/order/${item.order_id}">Back to the order</a></p><h1>Write a review</h1>
    ${notice(Object.keys(errors).length ? 'Check the marked fields.' : '', 'bad')}
    <form method="post" action="/review/send" class="form-card" novalidate>${csrfField(ctx)}<input type="hidden" name="item" value="${item.id}">
    <section class="card"><ul class="mini"><li><img src="${h(item.image)}" alt="" width="400" height="300"><span>${h(item.name)}<br><small>${h([item.size, item.extras].filter(Boolean).join(', '))}</small></span></li></ul></section>
    <section class="card"><fieldset class="plain"><legend>How was it?</legend>${radios('rating', [5, 4, 3, 2, 1].map((n) => [n, `<span class="stars" aria-hidden="true">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span> ${n} of 5, ${RATINGS[n].toLowerCase()}`]), v.rating)}</fieldset>${problem('rating')}</section>
    <section class="card">${area({ label: 'Your review (optional)', name: 'body', value: v.body, error: errors.body, hint: 'Everyone can read this. We show your first name with it. You can\'t change a review after sending it.' })}
      <button class="button wide" type="submit" data-once>Send review</button></section></form>`);
}

get('/review/new', (ctx) => {
  if (logInFirst(ctx)) return;
  const item = reviews.itemFor(whole(ctx.query.item) || 0, ctx.user.id);
  if (!item) return missing(ctx);
  if (item.closed) return closed(ctx, item);
  ctx.html(reviewPage(ctx, item));
});

post('/review/send', (ctx) => {
  if (logInFirst(ctx)) return;
  const item = reviews.itemFor(whole(ctx.form.item) || 0, ctx.user.id);
  if (!item) return missing(ctx);
  if (item.closed) return closed(ctx, item);
  const v = { rating: String(ctx.form.rating || ''), body: String(ctx.form.body || '').trim() };
  const errors = {};
  if (!Object.hasOwn(RATINGS, v.rating)) errors.rating = 'Choose 1 to 5 stars.';
  if (v.body.length > MAX_TEXT) errors.body = `Use ${MAX_TEXT} characters or fewer.`;
  if (Object.keys(errors).length) return ctx.html(reviewPage(ctx, item, v, errors), 422);
  if (!reviews.add(item, ctx.user.id, { ...v, rating: Number(v.rating) })) return closed(ctx, { ...item, closed: 'You already reviewed this dish.' });
  ctx.redirect(`/order/${item.order_id}?reviewed=1`);
});

// Staff can hide a review that breaks the rules, and show it again. They can't change what it says.
post('/admin/review', (ctx) => {
  const review = db.prepare('SELECT id, dish_id FROM reviews WHERE id = ?').get(whole(ctx.form.id) || 0);
  if (!review) return ctx.redirect('/admin/menu');
  db.prepare('UPDATE reviews SET hidden = ? WHERE id = ?').run(ctx.form.hide === '1' ? 1 : 0, review.id);
  ctx.redirect(`/admin/dish/${review.dish_id}#reviews`);
});
