// Photos for the sample dishes, from Unsplash (see docs/photo-credits.md). Added once, and never over a photo the restaurant added.
const fs = require('node:fs');
const path = require('node:path');
const { db, tx } = require('./db');
const photos = require('./photos');

// Text that changed to match the photos: drawing, old description, new description, old allergens, new allergens
const TEXTS = [
  ['chicken-burger', 'Fried chicken breast, cheddar, lettuce and hot sauce.', 'Crispy fried chicken, lettuce and a spicy white sauce.', 'Wheat, milk, egg, sesame', 'Wheat, milk, egg, sesame'],
  ['beef-pizza', 'Beef sausage, green chilli, tomato sauce and mozzarella.', 'Beef sausage, peppers, mushrooms, olives and mozzarella.', 'Wheat, milk', 'Wheat, milk'],
  ['vegetable-pizza', 'Tomato, olives, basil and mozzarella.', 'Tomato, peppers, onion, olives and mozzarella, with sesame on the crust.', 'Wheat, milk', 'Wheat, milk, sesame'],
  ['chicken', 'Marinated chicken with herb rice and salad.', 'Marinated chicken with spiced rice, salad and a white cheese dip.', 'Milk, mustard', 'Milk, mustard'],
  ['salad', 'Lettuce, tomato, cucumber, olives and white cheese.', 'Tomato, cucumber, red onion, peppers, olives and white cheese.', 'Milk', 'Milk'],
  ['fries', 'Crisp and salted.', 'Crisp and salted, with ketchup.', '', ''],
  ['cake', 'Two layers of dark chocolate cake with cream.', 'Dark chocolate cake with chocolate cream, a cherry and an almond.', 'Wheat, milk, egg', 'Wheat, milk, egg, nuts'],
  ['ice-cream', 'Vanilla, strawberry and chocolate.', 'Three scoops of chocolate ice cream.', 'Milk', 'Milk'],
];

function addSamplePhotos() {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'sample_photos_added'").get()) return;
  tx(() => {
    for (const { id, drawing } of db.prepare("SELECT id, drawing FROM dishes WHERE drawing <> '' AND photo = ''").all()) {
      const file = path.join(__dirname, 'sample-photos', `${drawing}.jpg`);
      const photo = fs.existsSync(file) && photos.clean(fs.readFileSync(file));
      if (photo) db.prepare('UPDATE dishes SET photo = ? WHERE id = ?').run(photos.save(photo), id);
    }
    for (const [drawing, was, now, had, has] of TEXTS) {
      db.prepare('UPDATE dishes SET description = ?, allergens = ? WHERE drawing = ? AND description = ? AND allergens = ?').run(now, has, drawing, was, had);
    }
    db.prepare("INSERT INTO settings (key, value) VALUES ('sample_photos_added', '1')").run();
  });
}
module.exports = { addSamplePhotos };
