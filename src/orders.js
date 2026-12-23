// Order rules shared by customers and the restaurant. Change a status only through move().
const { db, tx } = require('./db');
const { sendMail } = require('./mailer');
const { money } = require('./views');
const { restaurant } = require('./restaurant');

const payments = () => require('./payments'); // loaded late, because payments.js needs this file

const MOVES = { New: ['Preparing', 'Cancelled'], Preparing: ['On the way', 'Cancelled'], 'On the way': ['Delivered', 'Cancelled'], Delivered: [], Cancelled: [] };
const ACTIVE = ['New', 'Preparing', 'On the way'];
const numberOf = (id) => String(1000 + id);
// "1012" or "#1012" gives 12
const idFromNumber = (text) => { const id = Number(/^\s*#?(\d{4,9})\s*$/.exec(text || '')?.[1]) - 1000; return id > 0 ? id : null; };

// Writes the order. Call it inside tx(), then announce(). order: name, phone, address, fee, discount, code, code_id, lang, lines
function place({ user_id: userId, key, payment = 'cash', payment_id: paymentId = null, ...o }) {
  const now = Date.now();
  const id = Number(db.prepare('INSERT INTO orders (user_id, checkout_key, name, phone, address, payment, delivery_fee, created_at, discount, discount_code, discount_id, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, key, o.name, o.phone, o.address, payment, o.fee, now, o.discount, o.code, o.code_id, o.lang).lastInsertRowid);
  db.prepare("INSERT INTO order_events (order_id, status, user_id, at) VALUES (?, 'New', ?, ?)").run(id, userId, now);
  for (const l of o.lines) {
    // A dish can be deleted while the customer pays.
    db.prepare('INSERT INTO order_items (order_id, dish_id, name, size, extras, note, image, price, qty) VALUES (?, (SELECT id FROM dishes WHERE id = ?), ?, ?, ?, ?, ?, ?, ?)')
      .run(id, l.dish_id, l.name, l.size, l.extras, l.note, l.image, l.price, l.qty);
    db.prepare('DELETE FROM cart_items WHERE id = ? AND owner = ?').run(l.id, `u:${userId}`);
  }
  db.prepare('DELETE FROM cart_codes WHERE owner = ?').run(`u:${userId}`);
  return id;
}
function announce(id) {
  const order = load(id);
  sendConfirmation(order);
  alertRestaurant(order);
}

const PAYMENT = { cash: 'Cash on delivery', card: 'Paid by card', wallet: 'Paid by wallet' };
function load(id) {
  const order = db.prepare('SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(id || 0);
  if (!order) return null;
  order.number = numberOf(order.id);
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(id);
  order.events = db.prepare('SELECT status, at, user_id FROM order_events WHERE order_id = ? ORDER BY id').all(id);
  order.online = order.payment !== 'cash';
  order.refunds = db.prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY id').all(id);
  order.total = order.items.reduce((sum, i) => sum + i.price * i.qty, 0) + order.delivery_fee - order.discount;
  return order;
}

// Customers can only cancel, and only before the kitchen starts. Returns false when the move isn't allowed (any more).
function move(id, status, userId, { reason = '', customer = false } = {}) {
  let refund = 0;
  const done = tx(() => {
    const order = db.prepare('SELECT status FROM orders WHERE id = ?').get(id);
    if (!order || !MOVES[order.status].includes(status) || (customer && (status !== 'Cancelled' || order.status !== 'New'))) return false;
    db.prepare('UPDATE orders SET status = ?, cancel_reason = ? WHERE id = ?').run(status, reason, id);
    db.prepare('INSERT INTO order_events (order_id, status, user_id, at) VALUES (?, ?, ?, ?)').run(id, status, userId, Date.now());
    if (status === 'Cancelled') refund = payments().addRefund(id, payments().left(id), reason || 'Order cancelled', userId);
    return true;
  });
  if (!done) return false;
  if (refund) payments().sendRefund(refund);
  const order = load(id);
  const text = { Preparing: 'We are preparing your food.', 'On the way': order.online ? 'Your food is on the way. It is already paid.' : `Your food is on the way. Please have ${money(order.total)} in cash ready.`, Delivered: 'Your food was delivered. Enjoy your meal!', Cancelled: refund ? 'Your order is cancelled. We are sending your money back.' : 'Your order is cancelled. You have nothing to pay.' }[status];
  sendMail({ lang: order.lang, to: order.email, subject: `Order ${order.number}: ${status.toLowerCase()}`, text: `${text}${reason ? `\nReason: ${reason}` : ''}` });
  return true;
}

const details = (i) => [i.size, i.extras && `with ${i.extras}`, i.note && `note: ${i.note}`].filter(Boolean).join(', ');
function sendConfirmation(order) {
  const r = restaurant();
  const items = order.items.map((i) => `${i.qty} x ${i.name}${details(i) ? ` (${details(i)})` : ''}: ${money(i.price * i.qty)}`).join('\n');
  return sendMail({ lang: order.lang, to: order.email, subject: `Your order ${order.number} from ${r.name}`, text: `Thank you, ${order.name}.\n\n${items}${order.discount ? `\nDiscount ${order.discount_code}: ${money(-order.discount)}` : ''}\nDelivery: ${money(order.delivery_fee)}\nTotal: ${money(order.total)}\n\nPayment: ${PAYMENT[order.payment].toLowerCase()}\nDeliver to: ${order.address}\nPhone: ${order.phone}${r.phone ? `\n\nQuestions? Call us: ${r.phone}` : ''}` });
}

// An email to the restaurant for each new order, when it has set an address for that.
function alertRestaurant(order) {
  const { alertEmail } = restaurant();
  if (!alertEmail) return;
  const items = order.items.map((i) => `${i.qty} x ${i.name}${details(i) ? ` (${details(i)})` : ''}`).join('\n');
  sendMail({ to: alertEmail, subject: `New order ${order.number}`, text: `${items}\n\nTotal: ${money(order.total)}\nPayment: ${PAYMENT[order.payment].toLowerCase()}\nDeliver to: ${order.address}\nPhone: ${order.phone}` });
}

module.exports = { PAYMENT, place, announce, MOVES, ACTIVE, idFromNumber, numberOf, load, move };
