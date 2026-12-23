// Where customers come back after paying, and messages from the payment company.
// Both only make us ask PayTabs again. Nothing they say is trusted.
const { db } = require('../db');
const { get, post } = require('../app');
const payments = require('../payments');
const { h, money, layout } = require('../views');

// PayTabs sends the customer back with a form from another site, so there is no login here. The next page has it.
const back = (ctx) => ctx.redirect(`/pay/${ctx.id}`);
get('/pay/return/:id', back);
post('/pay/return/:id', back, { outside: true });

post('/pay/callback', async (ctx) => {
  const payment = db.prepare('SELECT id FROM payments WHERE cart_id = ?').get(String(ctx.data?.cart_id || ''));
  if (payment) await payments.check(payment.id);
  ctx.json({ ok: true });
}, { outside: true });

get('/pay/:id', async (ctx) => {
  if (!ctx.user) return ctx.redirect(`/login?next=${encodeURIComponent(ctx.url.pathname)}`);
  if (payments.byId(ctx.id)?.user_id !== ctx.user.id) return ctx.redirect('/account/orders');
  const p = await payments.check(ctx.id);
  if (p.status === 'paid') return ctx.redirect(`/order/${p.order_id}?placed=1`);
  const page = (title, body, refresh = 0) => ctx.html(layout(ctx, title, `<section class="card narrow"><h1>${title}</h1>${body}</section>`, { refresh }));
  if (p.status === 'problem') return page('We need to check your payment', '<p>Please contact us before you pay again.</p><a class="button" href="/about">Contact us</a>');
  if (p.status === 'failed') return page('Your payment did not go through', '<p>We have not placed your order. Your cart is still here, and you can try again or pay in cash.</p><a class="button" href="/checkout">Try again</a>');
  const fresh = Date.now() - p.created_at < 15 * 60 * 1000;
  page('We are waiting for your payment', `<p>${money(p.amount)}</p><p>If you already paid, wait here. This page updates by itself. Please don't pay twice.</p>${fresh ? `<p><a class="button" href="${h(p.page)}">Go to the payment page</a></p>` : ''}<p class="after"><a href="/cart">Back to my cart</a></p>`, 8);
});
