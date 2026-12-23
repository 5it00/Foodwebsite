// The restaurant's payment settings, payments that need a look, and refunds.
const { db, tx } = require('../db');
const { get, post } = require('../app');
const { cents, whole } = require('../validate');
const orders = require('../orders');
const payments = require('../payments');
const paytabs = require('../paytabs');
const { date } = require('../orderview');
const { adminPage, settingsNav } = require('./admin');
const { h, money, csrfField, notice } = require('../views');

const STATE = { waiting: 'Not paid yet', failed: 'Not paid', problem: 'Check it in PayTabs' };
get('/admin/payments', (ctx) => {
  const s = paytabs.settings();
  const on = payments.methods();
  const list = db.prepare("SELECT p.*, u.name FROM payments p JOIN users u ON u.id = p.user_id WHERE p.status <> 'paid' AND p.page <> '' ORDER BY p.id DESC LIMIT 30").all();
  ctx.html(adminPage(ctx, 'Payments', '/admin/restaurant', `${settingsNav('/admin/payments')}<h1>Payments</h1>${notice(ctx.query.checked ? 'Checked with PayTabs.' : '')}
    <section class="card"><h2>Ways to pay</h2><ul class="steps"><li>Cash on delivery</li>${on.includes('card') ? '<li>Card</li>' : ''}${on.includes('wallet') ? '<li>Mobile wallet</li>' : ''}</ul>
      ${!s ? '<p>Card and wallet payments are off. You need an account with PayTabs.</p><p>Copy docs/payments.example.json to data/payments.json and fill in the details from your PayTabs account. Keep that file private.</p>' : s.error ? `<p class="error">${h(s.error)}</p>` : '<p>Online payment is connected to PayTabs. Make a small order yourself to try it.</p>'}</section>
    ${list.length ? `<section class="card after"><h2>Not paid online</h2><p class="hint">These customers started to pay but have no order. The website checks them by itself for three days.</p><ul class="values">${list.map((p) => `<li class="address"><div><p><strong translate="no">${h(p.name)}</strong> ${money(p.amount)}</p><p class="meta">${date(p.created_at)}</p><p class="meta"><span>${STATE[p.status]}</span>${p.message && p.status !== 'problem' ? ` <bdi translate="no">${h(p.message)}</bdi>` : ''}</p></div>
      <form method="post" action="/admin/payments/check">${csrfField(ctx)}<input type="hidden" name="id" value="${p.id}"><button class="button small light" type="submit" data-once>Check again</button></form></li>`).join('')}</ul></section>` : ''}`));
});
post('/admin/payments/check', async (ctx) => {
  const p = await payments.check(whole(ctx.form.id) || 0);
  ctx.redirect(p?.order_id ? `/admin/order/${p.order_id}` : '/admin/payments?checked=1');
});

post('/admin/refund', async (ctx) => {
  const order = orders.load(whole(ctx.form.id) || 0);
  if (!order) return ctx.redirect('/admin/orders');
  const amount = cents(ctx.form.amount);
  const reason = String(ctx.form.reason || '').trim().slice(0, 100);
  const id = amount && reason ? tx(() => payments.addRefund(order.id, amount, reason, ctx.user.id)) : 0;
  if (!id) return ctx.redirect(`/admin/order/${order.id}?error=refund`);
  await payments.sendRefund(id);
  ctx.redirect(`/admin/order/${order.id}`);
});
post('/admin/refund/again', async (ctx) => {
  const refund = payments.refundById(whole(ctx.form.id) || 0);
  if (!refund) return ctx.redirect('/admin/orders');
  await payments.sendRefund(refund.id, { again: true });
  ctx.redirect(`/admin/order/${refund.order_id}`);
});
