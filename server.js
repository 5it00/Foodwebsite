const { createServer } = require('./src/app');
const { seed } = require('./src/seed');
const { db } = require('./src/db');
const { PORT, HOST } = require('./src/config');
const { backUp } = require('./src/backup');
const { sweep } = require('./src/payments');

require('./src/routes/menu');
require('./src/routes/checkout');
require('./src/routes/pay');
require('./src/routes/accounts');
require('./src/routes/reviews');
require('./src/routes/admin');
require('./src/routes/admin-orders');
require('./src/routes/admin-menu');
require('./src/routes/admin-customers');
require('./src/routes/admin-discounts');
require('./src/routes/admin-reports');
require('./src/routes/admin-payments');
require('./src/routes/admin-arabic');
require('./src/routes/policies');
require('./src/routes/language');

function cleanUp() {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare("DELETE FROM cart_items WHERE owner LIKE 'g:%' AND added_at < ?").run(now - 30 * 24 * 60 * 60 * 1000);
  db.prepare('DELETE FROM password_resets WHERE expires_at < ?').run(now);
  db.prepare("DELETE FROM cart_codes WHERE owner LIKE 'g:%' AND owner NOT IN (SELECT owner FROM cart_items)").run();
  backUp();
}

async function start() {
  await seed();
  cleanUp();
  setInterval(cleanUp, 60 * 60 * 1000).unref();
  setInterval(() => sweep().catch((e) => console.error('Payments:', e.message)), 60 * 1000).unref();
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(PORT, HOST, resolve));
  console.log(`The food website is running at http://localhost:${server.address().port}  (press Ctrl+C to stop)`);
  return server;
}

module.exports = { start };
if (require.main === module) start().catch((e) => { console.error(e.message); process.exit(1); });
