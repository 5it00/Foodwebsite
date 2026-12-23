// npm run demo: the shop with pretend payments, on http://localhost:3101. It uses its own temporary data, never the real data.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pretendPayTabs } = require('./pretend-paytabs');

(async () => {
  const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'food-demo-'));
  Object.assign(process.env, { DATA_DIR, PORT: process.env.PORT || '3101', PAYTABS_URL: await pretendPayTabs().start() });
  delete process.env.BASE_URL;
  fs.writeFileSync(path.join(DATA_DIR, 'payments.json'), JSON.stringify({ region: 'global', profileId: 12345, serverKey: 'pretend-key', card: ['creditcard'], wallet: ['applepay'] }));
  await require('../server').start();
  require('../src/restaurant').save({ hours: Array(7).fill(['00:00', '00:00']) });
  console.log('This is a demo. Orders and payments here are not real.');
})();
