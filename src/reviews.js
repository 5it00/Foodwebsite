// Only customers who received a dish can review it, once each. Never add made-up reviews.
const { db } = require('./db');

const RATINGS = { 5: 'Excellent', 4: 'Good', 3: 'OK', 2: 'Poor', 1: 'Bad' };
const SHOWN = 10;

// The ordered item, and why it can't be reviewed (empty when it can).
function itemFor(itemId, userId) {
  const item = db.prepare('SELECT i.*, o.status FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.id = ? AND o.user_id = ?').get(itemId, userId);
  if (!item) return null;
  item.reviewed = Boolean(item.dish_id && db.prepare('SELECT 1 FROM reviews WHERE dish_id = ? AND user_id = ?').get(item.dish_id, userId));
  item.closed = item.status !== 'Delivered' ? 'You can review a dish after it is delivered.'
    : !item.dish_id ? 'This dish isn\'t on the menu any more.' : item.reviewed ? 'You already reviewed this dish.' : '';
  return item;
}

// Returns false if this customer already reviewed the dish (such as in another tab).
const add = (item, userId, { rating, body }) => db.prepare('INSERT INTO reviews (dish_id, user_id, rating, body, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (dish_id, user_id) DO NOTHING')
  .run(item.dish_id, userId, rating, body, Date.now()).changes > 0;
const totals = (dishId) => db.prepare('SELECT COUNT(*) AS n, AVG(rating) AS average FROM reviews WHERE dish_id = ? AND hidden = 0').get(dishId);
const list = (dishId, { limit = -1, hidden = false } = {}) => db.prepare(`SELECT r.*, u.name FROM reviews r JOIN users u ON u.id = r.user_id
  WHERE r.dish_id = ? ${hidden ? '' : 'AND r.hidden = 0'} ORDER BY r.id DESC LIMIT ?`).all(dishId, limit);

module.exports = { RATINGS, SHOWN, itemFor, add, totals, list };
