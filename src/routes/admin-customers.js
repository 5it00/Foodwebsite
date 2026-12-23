// Find a customer and their orders. Passwords are never read here.
const { db } = require('../db');
const { get } = require('../app');
const orders = require('../orders');
const { like } = require('../validate');
const { date, badge } = require('../orderview');
const { adminPage } = require('./admin');
const { h, money, messagePage } = require('../views');

function search(q) {
  // "+970 599-123" and "0599 123" find the same phone, however it was typed.
  const digits = /^[\d\s().+-]+$/.test(q) ? q.replace(/\D/g, '').replace(/^0+/, '') : '';
  const phone = digits.length >= 4 ? like(digits) : null;
  return db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.created_at, (SELECT COUNT(*) FROM orders WHERE user_id = u.id) AS orders FROM users u
    WHERE u.role = 'customer' AND (u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.phone LIKE ? OR EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND (o.id = ? OR o.phone LIKE ?)))
    ORDER BY u.id DESC LIMIT 51`).all(like(q), like(q), phone, orders.idFromNumber(q), phone);
}

get('/admin/customers', (ctx) => {
  const q = (ctx.query.q || '').trim().slice(0, 100);
  const found = q ? search(q) : [];
  ctx.html(adminPage(ctx, 'Customers', '/admin/customers', `<h1>Customers</h1>
    <form method="get" action="/admin/customers" class="card reason-form"><label>Name, email, phone or order number<input name="q" value="${h(q)}"></label><button class="button small" type="submit">Find</button></form>
    ${!q ? '' : found.length ? `${found.length > 50 ? '<p class="total">Showing the first 50. Type more to narrow it down.</p>' : ''}<ul class="values after">${found.slice(0, 50).map((u) => `<li><a class="order-row" href="/admin/customer/${u.id}"><strong>${h(u.name)}</strong><span class="meta">${h(u.email)}, ${h(u.phone)}</span>
      <span></span><strong>${u.orders} ${u.orders === 1 ? 'order' : 'orders'}</strong></a></li>`).join('')}</ul>` : `<p class="after">Nobody found for “${h(q)}”.</p>`}`));
});

get('/admin/customer/:id', (ctx) => {
  const u = db.prepare('SELECT u.id, u.name, u.email, u.phone, u.created_at FROM users u WHERE u.id = ?').get(ctx.id);
  if (!u) return ctx.html(messagePage(ctx, 'Customer not found', 'Check the link.', '<a class="button" href="/admin/customers">Customers</a>'), 404);
  const list = db.prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(u.id).map((o) => orders.load(o.id));
  ctx.html(adminPage(ctx, u.name, '/admin/customers', `<p class="crumb"><a href="/admin/customers">Customers</a></p><h1>${h(u.name)}</h1>
    <section class="card"><dl class="details"><div><dt>Email</dt><dd>${h(u.email)}</dd></div><div><dt>Phone</dt><dd>${h(u.phone) || 'Not added'}</dd></div><div><dt>Joined</dt><dd>${date(u.created_at)}</dd></div></dl></section>
    <h2>Orders</h2>${list.length ? `<ul class="values">${list.map((o) => `<li><a class="order-row" href="/admin/order/${o.id}"><strong>Order ${o.number}</strong><span>${badge(o.status)}</span><span class="meta">${date(o.created_at)}</span><strong>${money(o.total)}</strong></a></li>`).join('')}</ul>` : '<p>No orders yet.</p>'}`));
});
