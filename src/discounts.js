// Discount codes. A code lowers the price of the food, never the delivery fee.
const { db } = require('./db');
const { money } = require('./views');

const today = () => new Date().toLocaleDateString('sv-SE'); // 2026-12-31, on this computer's clock
const find = (code) => db.prepare('SELECT * FROM discounts WHERE code = ?').get(String(code || '').trim());
const byId = (id) => db.prepare('SELECT * FROM discounts WHERE id = ?').get(id || 0);
// Cancelled orders give the use back.
const uses = (id, userId) => db.prepare(`SELECT COUNT(*) n FROM orders WHERE discount_id = ? AND status <> 'Cancelled' ${userId ? 'AND user_id = ?' : ''}`).get(...[id, userId].filter(Boolean)).n;

// Why this code can't be used, or '' when it can.
function problem(d, subtotal, userId) {
  if (!d) return 'We don\'t know this code. Check the spelling.';
  if (d.stopped) return 'This code has ended.';
  if (d.starts && today() < d.starts) return 'This code doesn\'t work yet.';
  if (d.ends && today() > d.ends) return 'This code has ended.';
  if (d.max_uses && uses(d.id) >= d.max_uses) return 'This code was used up.';
  if (d.once_each && userId && uses(d.id, userId)) return 'You already used this code.';
  if (subtotal < d.minimum) return `This code needs food for ${money(d.minimum)} or more.`;
  return '';
}
const amount = (d, subtotal) => Math.min(subtotal, d.kind === 'percent' ? Math.round((subtotal * d.value) / 100) : d.value);

module.exports = { find, byId, uses, problem, amount };
