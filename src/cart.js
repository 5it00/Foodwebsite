// The cart belongs to an account, or to a visitor's browser until they log in.
const { db, tx } = require('./db');
const { hashToken } = require('./security');
const { dish } = require('./menu');
const { picture } = require('./photos');
const { restaurant } = require('./restaurant');
const discounts = require('./discounts');

const MAX_QTY = 20;
const MAX_NOTE = 200;
const ownerOf = (ctx) => (ctx.user ? `u:${ctx.user.id}` : `g:${hashToken(ctx.sid)}`);
const count = (owner) => db.prepare('SELECT COALESCE(SUM(qty), 0) n FROM cart_items WHERE owner = ?').get(owner).n;

// The dish with the chosen size and extras, and whether it can be ordered now.
function pick(d, sizeId, extraIds) {
  const size = d.sizes.find((s) => s.id === sizeId);
  const extras = d.extras.filter((e) => extraIds.includes(e.id));
  const fits = (d.sizes.length ? Boolean(size) : sizeId === 0) && extras.length === extraIds.length;
  return { size: size?.name || '', extras: extras.map((e) => e.name).join(', '), price: (size?.price ?? d.price) + extras.reduce((sum, e) => sum + e.price, 0), fits, available: fits && !d.hidden && !d.sold_out };
}
const idsOf = (text) => text.split(',').filter(Boolean).map(Number);

const put = (owner, l) => db.prepare(`INSERT INTO cart_items (owner, dish_id, size_id, extras, note, qty, price_seen, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (owner, dish_id, size_id, extras, note) DO UPDATE SET qty = MIN(${MAX_QTY}, qty + excluded.qty), price_seen = excluded.price_seen`)
  .run(owner, l.dish_id, l.size_id, l.extras, l.note, l.qty, l.price_seen, Date.now());

// Returns an error text, or '' when added.
function add(owner, dishId, { size = 0, extras = [], note = '', qty = 1 }) {
  const d = dish(dishId);
  if (!d || d.hidden) return 'This dish isn\'t on the menu any more.';
  if (d.sold_out) return 'This dish is sold out.';
  if (d.sizes.length && !d.sizes.some((s) => s.id === size)) return 'Choose a size.';
  const chosen = pick(d, d.sizes.length ? size : 0, extras);
  if (!chosen.available) return 'The menu changed. Please choose again.';
  if (!(qty >= 1 && qty <= MAX_QTY)) return `Choose 1 to ${MAX_QTY}.`;
  if (note.length > MAX_NOTE) return `Use ${MAX_NOTE} characters or fewer for the note.`;
  put(owner, { dish_id: d.id, size_id: d.sizes.length ? size : 0, extras: [...extras].sort((a, b) => a - b).join(','), note, qty, price_seen: chosen.price });
  return '';
}
function setQty(owner, id, qty) {
  if (qty === 0) db.prepare('DELETE FROM cart_items WHERE owner = ? AND id = ?').run(owner, id);
  else if (qty >= 1 && qty <= MAX_QTY) db.prepare('UPDATE cart_items SET qty = ? WHERE owner = ? AND id = ?').run(qty, owner, id);
}

// Dishes that can't be ordered are listed but never counted.
function read(owner) {
  const { fee, minimum } = restaurant();
  const lines = db.prepare('SELECT * FROM cart_items WHERE owner = ? ORDER BY added_at, id').all(owner).map((l) => {
    const d = dish(l.dish_id);
    return { ...l, ...pick(d, l.size_id, idsOf(l.extras)), name: d.name, image: picture(d) };
  });
  const subtotal = lines.reduce((sum, l) => sum + (l.available ? l.price * l.qty : 0), 0);
  const code = db.prepare('SELECT d.* FROM cart_codes c JOIN discounts d ON d.id = c.discount_id WHERE c.owner = ?').get(owner);
  const codeProblem = code ? discounts.problem(code, subtotal, userOf(owner)) : '';
  const discount = code && !codeProblem ? discounts.amount(code, subtotal) : 0;
  return { lines, subtotal, fee, code, codeProblem, discount, total: subtotal - discount + fee, missing: Math.max(0, minimum - subtotal), minimum };
}

const userOf = (owner) => (owner.startsWith('u:') ? Number(owner.slice(2)) : 0);
// Returns why the code can't be used, or '' when it is added.
function useCode(owner, text) {
  const d = discounts.find(text);
  const problem = discounts.problem(d, read(owner).subtotal, userOf(owner));
  if (!problem) db.prepare('INSERT INTO cart_codes (owner, discount_id) VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET discount_id = excluded.discount_id').run(owner, d.id);
  return problem;
}
const dropCode = (owner) => db.prepare('DELETE FROM cart_codes WHERE owner = ?').run(owner);

// What changed since the customer last saw the cart.
function problems(lines) {
  return lines.flatMap((l) => {
    if (!l.available) return [{ text: l.fits ? `${l.name} isn't available now. Remove it to continue.` : `The choices for ${l.name} changed. Remove it and add it again.`, blocking: true }];
    return l.price === l.price_seen ? [] : [{ text: `The price of ${l.name} changed.`, line: l }];
  });
}
const acceptPrices = (list) => { for (const { line } of list) if (line) db.prepare('UPDATE cart_items SET price_seen = ? WHERE id = ?').run(line.price, line.id); };

// At login the visitor's cart joins the account's cart.
function merge(guest, account) {
  tx(() => {
    for (const line of db.prepare('SELECT * FROM cart_items WHERE owner = ? ORDER BY id').all(guest)) put(account, line);
    db.prepare('DELETE FROM cart_items WHERE owner = ?').run(guest);
    db.prepare('INSERT INTO cart_codes (owner, discount_id) SELECT ?, discount_id FROM cart_codes WHERE owner = ? ON CONFLICT (owner) DO UPDATE SET discount_id = excluded.discount_id').run(account, guest);
    dropCode(guest);
  });
}

module.exports = { MAX_QTY, ownerOf, count, add, setQty, read, problems, acceptPrices, merge, useCode, dropCode };
