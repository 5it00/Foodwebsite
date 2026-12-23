// Reading and changing the menu.
const { db, tx } = require('./db');
const { word } = require('./arabic');

const MAX = { size: 4, extra: 10 };
const choicesOf = (dishId) => {
  const all = db.prepare('SELECT * FROM choices WHERE dish_id = ? ORDER BY id').all(dishId);
  return { sizes: all.filter((c) => c.kind === 'size'), extras: all.filter((c) => c.kind === 'extra') };
};
const withChoices = (dish) => (dish ? { ...dish, ...choicesOf(dish.id) } : null);
const dish = (id) => withChoices(db.prepare('SELECT * FROM dishes WHERE id = ?').get(id || 0));
const sections = () => db.prepare('SELECT * FROM sections ORDER BY position, id').all();

// Sections with their dishes. Customers never see hidden dishes.
function menu({ q = '', vegetarian = false, all = false } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const dishes = db.prepare(`SELECT d.*, s.name AS section FROM dishes d JOIN sections s ON s.id = d.section_id ${all ? '' : 'WHERE d.hidden = 0'} ORDER BY d.id`).all()
    .filter((d) => (!vegetarian || d.vegetarian) && words.every((w) => [d.name, d.description, d.section].flatMap((t) => [t, word(t)]).join(' ').toLowerCase().includes(w))).map(withChoices);
  return sections().map((s) => ({ ...s, dishes: dishes.filter((d) => d.section_id === s.id) })).filter((s) => all || s.dishes.length);
}

// choices: { size: [{ id, name, price }], extra: [...] }. Known ids are kept, so carts stay correct.
function saveDish(id, v, choices) {
  return tx(() => {
    const values = [v.section_id, v.name, v.description, choices.size.length ? Math.min(...choices.size.map((c) => c.price)) : v.price, v.vegetarian, v.spicy, v.allergens, v.hidden];
    const dishId = id || db.prepare('INSERT INTO dishes (section_id, name, description, price, vegetarian, spicy, allergens, hidden, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...values, Date.now()).lastInsertRowid;
    if (id) db.prepare('UPDATE dishes SET section_id = ?, name = ?, description = ?, price = ?, vegetarian = ?, spicy = ?, allergens = ?, hidden = ? WHERE id = ?').run(...values, id);
    for (const kind of ['size', 'extra']) {
      const old = db.prepare('SELECT id FROM choices WHERE dish_id = ? AND kind = ?').all(dishId, kind).map((c) => c.id);
      const kept = [];
      for (const c of choices[kind]) {
        if (old.includes(c.id) && !kept.includes(c.id)) {
          kept.push(c.id);
          db.prepare('UPDATE choices SET name = ?, price = ? WHERE id = ?').run(c.name, c.price, c.id);
        } else db.prepare('INSERT INTO choices (dish_id, kind, name, price) VALUES (?, ?, ?, ?)').run(dishId, kind, c.name, c.price);
      }
      for (const c of old) if (!kept.includes(c)) db.prepare('DELETE FROM choices WHERE id = ?').run(c);
    }
    return Number(dishId);
  });
}

module.exports = { MAX, dish, sections, menu, saveDish };
