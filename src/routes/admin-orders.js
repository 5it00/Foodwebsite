// The kitchen's list of orders, and one order
const { db } = require('../db');
const { get, post } = require('../app');
const orders = require('../orders');
const payments = require('../payments');
const { CURRENCY } = require('../config');
const { whole, like } = require('../validate');
const { adminPage } = require('./admin');
const { date, time, badge, itemsView, orderSums } = require('../orderview');
const { h, money, csrfField, notice, messagePage } = require('../views');

const PER_PAGE = 30;
const SHOW = { active: ['Active', "o.status IN ('New', 'Preparing', 'On the way')"], Delivered: ['Delivered', "o.status = 'Delivered'"], Cancelled: ['Cancelled', "o.status = 'Cancelled'"], all: ['All', '1'] };
const NEXT = { New: ['Preparing', 'Start preparing'], Preparing: ['On the way', 'Send with the driver'], 'On the way': ['Delivered', 'Mark as delivered'] };

const nextForm = (ctx, o, back) => (NEXT[o.status] ? `<form method="post" action="/admin/orders/move">${csrfField(ctx)}<input type="hidden" name="id" value="${o.id}"><input type="hidden" name="status" value="${NEXT[o.status][0]}">${back ? '<input type="hidden" name="back" value="list">' : ''}<button class="button small" type="submit">${NEXT[o.status][1]}</button></form>` : '');

get('/admin/orders', (ctx) => {
  const show = Object.hasOwn(SHOW, ctx.query.show || '') ? ctx.query.show : 'active';
  const q = (ctx.query.q || '').trim().slice(0, 100);
  const where = q ? "(o.id = ? OR o.name LIKE ? ESCAPE '\\' OR o.phone LIKE ? ESCAPE '\\')" : SHOW[show][1];
  const args = q ? [orders.idFromNumber(q), like(q), like(q)] : [];
  const total = db.prepare(`SELECT COUNT(*) n FROM orders o WHERE ${where}`).get(...args).n;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(pages, Math.max(1, whole(ctx.query.page) || 1));
  // Active orders: the oldest first, because it has waited longest.
  const list = db.prepare(`SELECT o.id FROM orders o WHERE ${where} ORDER BY o.id ${show === 'active' && !q ? 'ASC' : 'DESC'} LIMIT ? OFFSET ?`).all(...args, PER_PAGE, (page - 1) * PER_PAGE).map((o) => orders.load(o.id));
  const link = (p) => h(`/admin/orders?${new URLSearchParams({ ...(q ? { q } : { show }), page: p })}`);
  const card = (o) => `<li class="card ticket ${o.status === 'New' ? 'fresh' : ''}" data-order="${o.id}"><div class="heading"><h2><a href="/admin/order/${o.id}">Order ${o.number}</a></h2>${badge(o.status)}</div>
    <p class="meta">${time(o.created_at)}, ${Math.max(0, Math.floor((Date.now() - o.created_at) / 60000))} minutes ago</p>
    <ul class="kitchen">${o.items.map((i) => `<li><b>${i.qty} ×</b> ${h(i.name)}${i.size ? `<small>${h(i.size)}</small>` : ''}${i.extras ? `<small>With ${h(i.extras)}</small>` : ''}${i.note ? `<small class="note"><span>Note:</span> <span translate="no">${h(i.note)}</span></small>` : ''}</li>`).join('')}</ul>
    <p><span translate="no">${h(o.name)}</span>, <a href="tel:${h(o.phone)}">${h(o.phone)}</a><br><span translate="no">${h(o.address)}</span><br><strong>${money(o.total)}</strong> <span>${o.online ? 'already paid' : 'in cash'}</span></p>${nextForm(ctx, o, true)}</li>`;
  const row = (o) => `<li><a class="order-row" href="/admin/order/${o.id}"><strong>Order ${o.number}, ${h(o.name)}</strong><span>${badge(o.status)}</span><span class="meta">${date(o.created_at)}</span><strong>${money(o.total)}</strong></a></li>`;
  const board = show === 'active' && !q;
  ctx.html(adminPage(ctx, 'Orders', '/admin/orders', `<h1>Orders</h1>${notice(ctx.query.late ? 'That order had already changed. Check its status.' : '', 'bad')}
    <nav class="chips" aria-label="Show">${Object.entries(SHOW).map(([k, [label]]) => `<a href="/admin/orders?show=${k}"${k === show && !q ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    ${board ? '' : `<form method="get" action="/admin/orders" class="card reason-form"><label>Order number, name or phone<input name="q" value="${h(q)}"></label><button class="button small" type="submit">Find</button></form>`}
    <p class="total after" role="status">${total} ${total === 1 ? 'order' : 'orders'}${board ? '. This page updates by itself.' : ''}</p>
    ${!list.length ? `<p>${board ? 'Nothing to do right now. New orders appear here.' : 'No orders match.'}</p>` : board ? `<ul class="tickets">${list.map(card).join('')}</ul>` : `<ul class="values">${list.map(row).join('')}</ul>`}
    ${pages > 1 ? `<nav class="pages" aria-label="Pages">${page > 1 ? `<a href="${link(page - 1)}">Previous</a>` : ''}<span>Page ${page} of ${pages}</span>${page < pages ? `<a href="${link(page + 1)}">Next</a>` : ''}</nav>` : ''}`, { refresh: board ? 20 : 0 }));
});

const REFUND = { done: 'Sent back', sending: 'Being sent', failed: 'Not sent' };
function refundCard(ctx, o) {
  if (!o.online) return '';
  const left = payments.left(o.id);
  return `<section class="card" id="refunds"><h2>Refunds</h2>${o.refunds.length ? `<ul class="values">${o.refunds.map((r) => `<li class="address"><div><p><strong>${money(r.amount)}</strong> <span class="${r.status === 'failed' ? 'error' : 'meta'}">${REFUND[r.status]}</span></p><p class="meta"><span>${date(r.created_at)}</span> <span translate="no">${h(r.reason)}</span></p>${r.message && r.status === 'failed' ? `<p class="error" translate="no">${h(r.message)}</p>` : ''}</div>
      ${r.status === 'failed' && r.amount <= left ? `<form method="post" action="/admin/refund/again">${csrfField(ctx)}<input type="hidden" name="id" value="${r.id}"><button class="button small light" type="submit" data-once>Try again</button></form>` : ''}</li>`).join('')}</ul>` : ''}
    ${left > 0 ? `<form method="post" action="/admin/refund" class="reason-form after">${csrfField(ctx)}<input type="hidden" name="id" value="${o.id}"><label>${`Amount to send back (${CURRENCY.trim()})`}<input name="amount" inputmode="decimal" maxlength="10" required></label><label>Reason<input name="reason" maxlength="100" required></label><button class="button small danger" type="submit" data-once>Send money back</button></form><p class="hint">You can send back up to ${money(left)}. This can't be undone.</p>` : ''}</section>`;
}

const PROBLEMS = { refund: 'Enter a reason, and an amount that is not more than what is left.', late: 'This order had already changed. Check its status and try again.', reason: 'Write a reason. The customer will see it.' };
get('/admin/order/:id', (ctx) => {
  const o = orders.load(ctx.id);
  if (!o) return ctx.html(messagePage(ctx, 'Order not found', 'Check the link.', '<a class="button" href="/admin/orders">Orders</a>'), 404);
  const who = (e) => (e.user_id === o.user_id ? 'customer' : db.prepare('SELECT name FROM users WHERE id = ?').get(e.user_id || 0)?.name || '');
  ctx.html(adminPage(ctx, `Order ${o.number}`, '/admin/orders', `<p class="crumb"><a href="/admin/orders">Orders</a></p><h1>Order ${o.number} ${badge(o.status)}</h1>
    ${notice(Object.hasOwn(PROBLEMS, ctx.query.error || '') ? PROBLEMS[ctx.query.error] : '', 'bad')}
    <section class="card">${itemsView(o.items)}${orderSums(o)}
      ${orders.MOVES[o.status].length ? `<div class="order-actions">${nextForm(ctx, o)}<form method="post" action="/admin/orders/move" class="reason-form">${csrfField(ctx)}<input type="hidden" name="id" value="${o.id}"><input type="hidden" name="status" value="Cancelled">
        <label>Reason for cancelling<input name="reason" maxlength="300" required></label><button class="button small danger" type="submit">Cancel order</button></form>${o.online ? '<p class="hint">If you cancel, the customer gets all the money back by itself.</p>' : ''}</div>` : ''}</section>${refundCard(ctx, o)}
    <section class="card"><h2>Deliver to</h2><dl class="details"><div><dt>Name</dt><dd><a href="/admin/customer/${o.user_id}">${h(o.name)}</a></dd></div><div><dt>Address</dt><dd translate="no">${h(o.address)}</dd></div><div><dt>Phone</dt><dd><a href="tel:${h(o.phone)}">${h(o.phone)}</a></dd></div>
      <div><dt>Payment</dt><dd>${orders.PAYMENT[o.payment]}</dd></div>${o.cancel_reason ? `<div><dt>Reason</dt><dd>${h(o.cancel_reason)}</dd></div>` : ''}</dl></section>
    <section class="card"><h2>History</h2><ol class="steps">${o.events.map((e) => `<li><strong>${e.status}</strong> <span class="meta">${h(who(e))}, ${date(e.at)}</span></li>`).join('')}</ol></section>`));
});

post('/admin/orders/move', (ctx) => {
  const id = whole(ctx.form.id) || 0;
  const status = String(ctx.form.status);
  const reason = status === 'Cancelled' ? String(ctx.form.reason || '').trim().slice(0, 300) : '';
  if (status === 'Cancelled' && !reason) return ctx.redirect(`/admin/order/${id}?error=reason`);
  const done = orders.move(id, status, ctx.user.id, { reason });
  if (ctx.form.back === 'list') return ctx.redirect(`/admin/orders${done ? '' : '?late=1'}`);
  ctx.redirect(`/admin/order/${id}${done ? '' : '?error=late'}`);
});
