// A sample menu, added once, so the website isn't empty. Replace it with the real menu, prices and allergens.
const { db, tx } = require('./db');

const V = 'vegetarian';
const S = 'spicy';
const SIZES = (small, medium, large) => [['Small', small], ['Medium', medium], ['Large', large]];
const BURGER = [['Extra cheese', 100], ['Fried egg', 150], ['Avocado', 200]];
const PIZZA = [['Extra cheese', 200], ['Mushrooms', 150], ['Olives', 100], ['Hot peppers', 100]];
// drawing, name, price or sizes, description, tags, allergens, extras
const MENU = {
  Burgers: [
    ['beef-burger', 'Classic Beef Burger', [['Single', 850], ['Double', 1150]], 'Grilled beef, cheddar, lettuce, tomato and our own sauce.', [], 'Wheat, milk, egg, sesame, mustard', BURGER],
    ['chicken-burger', 'Crispy Chicken Burger', 890, 'Fried chicken breast, cheddar, lettuce and hot sauce.', [S], 'Wheat, milk, egg, sesame', BURGER],
    ['veggie-burger', 'Veggie Burger', 790, 'Chickpea and vegetable patty with cheddar, lettuce and tomato.', [V], 'Wheat, milk, sesame', BURGER],
  ],
  Pizza: [
    ['margherita', 'Margherita', SIZES(800, 1100, 1400), 'Tomato sauce, mozzarella and fresh basil.', [V], 'Wheat, milk', PIZZA],
    ['beef-pizza', 'Spicy Beef Sausage Pizza', SIZES(950, 1300, 1650), 'Beef sausage, green chilli, tomato sauce and mozzarella.', [S], 'Wheat, milk', PIZZA],
    ['vegetable-pizza', 'Garden Pizza', SIZES(900, 1250, 1550), 'Tomato, olives, basil and mozzarella.', [V], 'Wheat, milk', PIZZA],
  ],
  Mains: [
    ['chicken', 'Grilled Chicken Plate', 1250, 'Marinated chicken with herb rice and salad.', [], 'Milk, mustard', [['Extra rice', 200], ['Garlic sauce', 50]]],
    ['pasta', 'Creamy Mushroom Pasta', 1050, 'Pasta in a light cream sauce with mushrooms and herbs.', [V], 'Wheat, milk', [['Grilled chicken', 300], ['Parmesan', 100]]],
  ],
  'Salads and soup': [
    ['salad', 'Greek Salad', 690, 'Lettuce, tomato, cucumber, olives and white cheese.', [V], 'Milk', [['Grilled chicken', 300]]],
    ['soup', 'Lentil Soup', 450, 'Red lentils with cumin and lemon, served with bread.', [V], 'Wheat', []],
  ],
  Sides: [['fries', 'French Fries', [['Regular', 300], ['Large', 450]], 'Crisp and salted.', [V], '', [['Cheese sauce', 100], ['Garlic sauce', 50]]]],
  Desserts: [
    ['cake', 'Chocolate Cake', 500, 'Two layers of dark chocolate cake with cream.', [V], 'Wheat, milk, egg', []],
    ['ice-cream', 'Three Scoop Ice Cream', 450, 'Vanilla, strawberry and chocolate.', [V], 'Milk', []],
  ],
  Drinks: [
    ['orange-juice', 'Fresh Orange Juice', 350, 'Pressed when you order.', [V], '', []],
    ['lemonade', 'Mint Lemonade', 350, 'Lemon, fresh mint and ice.', [V], '', []],
    ['water', 'Water', 100, 'Half a litre, still.', [V], '', []],
  ],
};

function addSamples() {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'samples_added'").get()) return;
  tx(() => {
    Object.entries(MENU).forEach(([name, dishes], position) => {
      const section = db.prepare('INSERT INTO sections (name, position) VALUES (?, ?)').run(name, position + 1).lastInsertRowid;
      for (const [drawing, dish, price, description, tags, allergens, extras] of dishes) {
        const sizes = Array.isArray(price) ? price : [];
        const id = db.prepare('INSERT INTO dishes (section_id, name, description, price, vegetarian, spicy, allergens, drawing, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(section, dish, description, sizes.length ? sizes[0][1] : price, tags.includes(V) ? 1 : 0, tags.includes(S) ? 1 : 0, allergens, drawing, Date.now()).lastInsertRowid;
        for (const [kind, list] of [['size', sizes], ['extra', extras]]) for (const [label, cents] of list) db.prepare('INSERT INTO choices (dish_id, kind, name, price) VALUES (?, ?, ?, ?)').run(id, kind, label, cents);
      }
    });
    db.prepare("INSERT INTO settings (key, value) VALUES ('samples_added', '1')").run();
  });
}
module.exports = { addSamples };
