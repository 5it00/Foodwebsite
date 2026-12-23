// Card and wallet payments, and refunds.
// - An order exists only after PayTabs itself tells us that the money is paid. What a browser or a message says is never enough.
// - A refund that may have been sent is looked up before it is sent again, so nobody is paid back twice.
const crypto = require('node:crypto');
const { db, tx } = require('./db');
const { CURRENCY_CODE } = require('./config');
const { money } = require('./views');
const { sendMail } = require('./mailer');
const orders = require('./orders');
const paytabs = require('./paytabs');

const MINUTE = 60 * 1000;
const newNumber = (letter, id) => `${letter}${id}-${crypto.randomBytes(12).toString('hex')}`;
const byId = (id) => db.prepare('SELECT * FROM payments WHERE id = ?').get(id || 0);

// The ways to pay online that are connected: [], ['card'], ['wallet'] or both
function methods() {
  const s = paytabs.settings();
  return !s || s.error ? [] : ['card', 'wallet'].filter((m) => s[m].length);
}

/* ---------- Payments ---------- */

// Keeps the order as it is now, and returns the address where the customer pays.
async function begin({ user, key, method, amount, order }) {
  const old = db.prepare("SELECT * FROM payments WHERE user_id = ? AND checkout_key = ? AND status = 'waiting' AND page <> '' ORDER BY id DESC").get(user.id, key);
  if (old && old.amount === amount && old.method === method && Date.now() - old.created_at < 15 * MINUTE) return old.page;
  const id = Number(db.prepare('INSERT INTO payments (user_id, checkout_key, cart_id, method, amount, order_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, key, crypto.randomUUID(), method, amount, JSON.stringify(order), Date.now()).lastInsertRowid);
  const cartId = newNumber('P', id);
  db.prepare('UPDATE payments SET cart_id = ? WHERE id = ?').run(cartId, id);
  try {
    const { page, ref } = await paytabs.start({ id, cartId, method, amount, lang: order.lang, customer: { name: order.name, email: user.email, phone: order.phone, street1: order.address.slice(0, 120) } });
    db.prepare('UPDATE payments SET page = ?, ref = ? WHERE id = ?').run(page, ref, id);
    return page;
  } catch (e) {
    db.prepare("UPDATE payments SET status = 'failed', message = ? WHERE id = ?").run(e.message, id);
    throw e;
  }
}

// Asks PayTabs about a payment, and places the order when it is paid. Returns the payment as it is now.
async function check(id) {
  const before = byId(id);
  if (!before || before.status === 'paid') return before;
  let found;
  try { found = await paytabs.find(before.cart_id); } catch (e) { console.error(`Payment ${id} could not be checked:`, e.message); return before; }
  const sales = found.filter((t) => t.type === 'sale');
  const paid = sales.find((t) => t.state === 'ok');
  const right = paid && paid.amount === before.amount && paid.currency === CURRENCY_CODE;
  if (paid && !right) console.error(`Payment ${id} has a different amount or currency at PayTabs.`);
  const orderId = tx(() => {
    const p = byId(id);
    if (p.status === 'paid') return 0; // another check was faster
    if (right) {
      const placed = orders.place({ ...JSON.parse(p.order_data), user_id: p.user_id, key: p.cart_id, payment: p.method, payment_id: id });
      db.prepare("UPDATE payments SET status = 'paid', ref = ?, order_id = ?, message = '', checked_at = ? WHERE id = ?").run(paid.ref, placed, Date.now(), id);
      return placed;
    }
    const status = paid ? 'problem' : sales.some((t) => t.state === 'open') ? 'waiting' : sales.length || Date.now() - p.created_at > 60 * MINUTE ? 'failed' : p.status;
    const message = paid ? 'The amount at PayTabs is different.' : sales[0]?.message || p.message;
    db.prepare('UPDATE payments SET status = ?, message = ?, checked_at = ? WHERE id = ?').run(status, message, Date.now(), id);
    return 0;
  });
  if (orderId) orders.announce(orderId);
  return byId(id);
}

/* ---------- Refunds ---------- */

const refundById = (id) => db.prepare('SELECT * FROM refunds WHERE id = ?').get(id || 0);
// What can still be sent back. A failed refund doesn't count, because its money never left.
function left(orderId) {
  const p = db.prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'paid'").get(orderId || 0);
  return p ? p.amount - db.prepare("SELECT COALESCE(SUM(amount), 0) n FROM refunds WHERE payment_id = ? AND status <> 'failed'").get(p.id).n : 0;
}
// Writes the refund down first. Call it inside tx(), then sendRefund(). Returns 0 when the amount is not possible.
function addRefund(orderId, amount, reason, userId) {
  if (!(amount > 0) || amount > left(orderId)) return 0;
  const p = db.prepare("SELECT id FROM payments WHERE order_id = ? AND status = 'paid'").get(orderId);
  const id = Number(db.prepare('INSERT INTO refunds (payment_id, order_id, cart_id, amount, reason, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(p.id, orderId, crypto.randomUUID(), amount, reason, userId, Date.now()).lastInsertRowid);
  db.prepare('UPDATE refunds SET cart_id = ? WHERE id = ?').run(newNumber('R', id), id);
  return id;
}

function finish(id, status, message = '') {
  if (!db.prepare("UPDATE refunds SET status = ?, message = ? WHERE id = ? AND status <> 'done'").run(status, message, id).changes || status !== 'done') return;
  const r = refundById(id);
  const o = orders.load(r.order_id);
  sendMail({ lang: o.lang, to: o.email, subject: `Order ${o.number}: money sent back`, text: `We sent ${money(r.amount)} back to you.\nYour bank can take several days to show it.` });
}
const settle = (id, t) => finish(id, { ok: 'done', no: 'failed', open: 'sending' }[t.state], t.message);

const busy = new Set();
// again: the staff asked to send a failed refund once more.
async function sendRefund(id, { again = false } = {}) {
  if (busy.has(id)) return;
  busy.add(id);
  try {
    let r = refundById(id);
    if (!r || r.status === 'done') return;
    if (r.sent_at) {
      // It may have arrived. Look first.
      const known = (await paytabs.find(r.cart_id)).filter((t) => t.type === 'refund');
      const best = known.find((t) => t.state === 'ok') || known.find((t) => t.state === 'open');
      if (best) return settle(id, best);
      if (r.status !== 'failed') {
        if (known.length) return settle(id, known[0]);
        if (Date.now() - r.sent_at > 10 * MINUTE) finish(id, 'failed', 'PayTabs did not get this refund.');
        return;
      }
      if (!again) return;
    }
    // The last look at the limit and the "sent" mark happen together, before anything leaves.
    const ready = tx(() => {
      r = refundById(id);
      if (r.status === 'failed' && r.amount > left(r.order_id)) return false;
      if (r.sent_at) db.prepare('UPDATE refunds SET cart_id = ? WHERE id = ?').run(newNumber('R', id), id);
      db.prepare("UPDATE refunds SET status = 'sending', message = '', sent_at = ? WHERE id = ?").run(Date.now(), id);
      r = refundById(id);
      return true;
    });
    if (!ready) return;
    try { settle(id, await paytabs.refund({ ref: byId(r.payment_id).ref, cartId: r.cart_id, amount: r.amount, reason: r.reason })); } catch (e) {
      if (e.sure) finish(id, 'failed', e.message);
      else console.error(`Refund ${id}: no clear answer from PayTabs. It will be looked up:`, e.message);
    }
  } catch (e) { console.error(`Refund ${id} could not be checked:`, e.message); } finally { busy.delete(id); }
}

/* ---------- Every minute ---------- */

// Finds customers who paid but closed their browser, and refunds without a clear answer.
// New payments are checked every minute for an hour, then every hour for three days.
async function sweep(now = Date.now()) {
  const due = db.prepare(`SELECT id FROM payments WHERE status IN ('waiting', 'failed') AND page <> '' AND created_at > ?
    AND checked_at < CASE WHEN created_at > ? THEN ? ELSE ? END ORDER BY checked_at LIMIT 8`).all(now - 72 * 60 * MINUTE, now - 60 * MINUTE, now - 0.9 * MINUTE, now - 60 * MINUTE);
  for (const { id } of due) await check(id);
  for (const { id } of db.prepare("SELECT id FROM refunds WHERE status = 'sending' AND COALESCE(sent_at, created_at) < ? ORDER BY id LIMIT 8").all(now - 0.9 * MINUTE)) await sendRefund(id);
}

module.exports = { methods, begin, check, byId, left, addRefund, refundById, sendRefund, sweep };
