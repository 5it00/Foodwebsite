// Order rules shared by customers and the restaurant. Change a status only through move().
const { db, tx } = require('./db');
const { sendMail } = require('./mailer');
const { money } = require('./views');
const { restaurant } = require('./restaurant');

const MOVES = { New: ['Preparing', 'Cancelled'], Preparing: ['On the way', 'Cancelled'], 'On the way': ['Delivered', 'Cancelled'], Delivered: [], Cancelled: [] };
const ACTIVE = ['New', 'Preparing', 'On the way'];
const numberOf = (id) => String(1000 + id);
// "1012" or "#1012" gives 12
const idFromNumber = (text) => { const id = Number(/^\s*#?(\d{4,9})\s*$/.exec(text || '')?.[1]) - 1000; return id > 0 ? id : null; };

function load(id) {
  const order = db.prepare('SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(id || 0);
  if (!order) return null;
  order.number = numberOf(order.id);
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(id);
  order.events = db.prepare('SELECT status, at, user_id FROM order_events WHERE order_id = ? ORDER BY id').all(id);
  order.total = order.items.reduce((sum, i) => sum + i.price * i.qty, 0) + order.delivery_fee - order.discount;
  return order;
}

// Customers can only cancel, and only before the kitchen starts. Returns false when the move isn't allowed (any more).
function move(id, status, userId, { reason = '', customer = false } = {}) {
  const done = tx(() => {
    const order = db.prepare('SELECT status FROM orders WHERE id = ?').get(id);
    if (!order || !MOVES[order.status].includes(status) || (customer && (status !== 'Cancelled' || order.status !== 'New'))) return false;
    db.prepare('UPDATE orders SET status = ?, cancel_reason = ? WHERE id = ?').run(status, reason, id);
    db.prepare('INSERT INTO order_events (order_id, status, user_id, at) VALUES (?, ?, ?, ?)').run(id, status, userId, Date.now());
    return true;
  });
  if (!done) return false;
  const order = load(id);
  const text = { Preparing: 'We are preparing your food.', 'On the way': `Your food is on the way. Please have ${money(order.total)} in cash ready.`, Delivered: 'Your food was delivered. Enjoy your meal!', Cancelled: 'Your order is cancelled. You have nothing to pay.' }[status];
  sendMail({ lang: order.lang, to: order.email, subject: `Order ${order.number}: ${status.toLowerCase()}`, text: `${text}${reason ? `\nReason: ${reason}` : ''}` });
  return true;
}

const details = (i) => [i.size, i.extras && `with ${i.extras}`, i.note && `note: ${i.note}`].filter(Boolean).join(', ');
function sendConfirmation(order) {
  const r = restaurant();
  const items = order.items.map((i) => `${i.qty} x ${i.name}${details(i) ? ` (${details(i)})` : ''}: ${money(i.price * i.qty)}`).join('\n');
  return sendMail({ lang: order.lang, to: order.email, subject: `Your order ${order.number} from ${r.name}`, text: `Thank you, ${order.name}.\n\n${items}${order.discount ? `\nDiscount ${order.discount_code}: ${money(-order.discount)}` : ''}\nDelivery: ${money(order.delivery_fee)}\nTotal: ${money(order.total)}\n\nPayment: cash on delivery\nDeliver to: ${order.address}\nPhone: ${order.phone}${r.phone ? `\n\nQuestions? Call us: ${r.phone}` : ''}` });
}

// An email to the restaurant for each new order, when it has set an address for that.
function alertRestaurant(order) {
  const { alertEmail } = restaurant();
  if (!alertEmail) return;
  const items = order.items.map((i) => `${i.qty} x ${i.name}${details(i) ? ` (${details(i)})` : ''}`).join('\n');
  sendMail({ to: alertEmail, subject: `New order ${order.number}`, text: `${items}\n\nTotal: ${money(order.total)}\nDeliver to: ${order.address}\nPhone: ${order.phone}` });
}

module.exports = { alertRestaurant, MOVES, ACTIVE, idFromNumber, numberOf, load, move, sendConfirmation };
