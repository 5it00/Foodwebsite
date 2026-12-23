// Talks to PayTabs, the payment company. Everything that belongs to PayTabs only is in this file.
// The account is in data/payments.json (example: docs/payments.example.json). Never print its server key.
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR, CURRENCY_CODE, BASE_URL } = require('./config');

const FILE = path.join(DATA_DIR, 'payments.json');
const REGIONS = {
  saudi: 'secure.paytabs.sa', uae: 'secure.paytabs.com', egypt: 'secure-egypt.paytabs.com', oman: 'secure-oman.paytabs.com', jordan: 'secure-jordan.paytabs.com', kuwait: 'secure-kuwait.paytabs.com',
  iraq: 'secure-iraq.paytabs.com', morocco: 'secure-morocco.paytabs.com', qatar: 'secure-doha.paytabs.com', global: 'secure-global.paytabs.com',
};
// The tests and the demo use a pretend PayTabs on this computer. Any other address is ignored.
const PRETEND = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.PAYTABS_URL || '') ? process.env.PAYTABS_URL : '';

// The account, null when there is no file, or { error } when the file can't be used
function settings() {
  if (!fs.existsSync(FILE)) return null;
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (!Object.hasOwn(REGIONS, s.region || '')) return { error: 'The region in data/payments.json is not right.' };
    if (!/^\d+$/.test(s.profileId) || !s.serverKey) return { error: 'data/payments.json needs your profile ID and server key.' };
    const list = (x) => (Array.isArray(x) ? x.filter((m) => /^[a-z]+$/.test(m)) : []);
    return { url: PRETEND || `https://${REGIONS[s.region]}`, region: s.region, profileId: Number(s.profileId), serverKey: String(s.serverKey), card: list(s.card), wallet: list(s.wallet) };
  } catch { return { error: 'data/payments.json is not written correctly.' }; }
}

// Fails with { sure: true } when PayTabs refused the request, so we know that nothing happened.
async function call(address, body) {
  const s = settings();
  if (!s || s.error) throw new Error(s?.error || 'Online payment is not connected.');
  const res = await fetch(`${s.url}/payment/${address}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { authorization: s.serverKey, 'content-type': 'application/json' }, body: JSON.stringify({ profile_id: s.profileId, ...body }),
  });
  const answer = await res.json().catch(() => null);
  if (res.ok && answer) return answer;
  throw Object.assign(new Error(String(answer?.message || `PayTabs answered with error ${res.status}.`).slice(0, 200)), { status: res.status, sure: res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429 });
}

const amountText = (cents) => (cents / 100).toFixed(2);

// Starts a payment and returns the address of PayTabs' own page. We never see card numbers.
async function start({ id, cartId, method, amount, lang, customer }) {
  const answer = await call('request', {
    tran_type: 'sale', tran_class: 'ecom', cart_id: cartId, cart_description: 'Food order', cart_currency: CURRENCY_CODE, cart_amount: Number(amountText(amount)),
    payment_methods: settings()[method], paypage_lang: lang, paypage_ttl: 20, hide_shipping: true, customer_details: customer,
    return: `${BASE_URL}/pay/return/${id}`,
    ...(BASE_URL.startsWith('https://') ? { callback: `${BASE_URL}/pay/callback` } : {}), // PayTabs can't reach this computer without a real address
  });
  if (!answer.tran_ref || !String(answer.redirect_url).startsWith(`${settings().url}/`)) throw new Error('PayTabs did not give a payment page.');
  return { ref: String(answer.tran_ref), page: String(answer.redirect_url) };
}

const read = (t) => ({
  ref: String(t.tran_ref || ''), type: String(t.tran_type || '').toLowerCase(), cartId: String(t.cart_id || ''), currency: String(t.cart_currency || ''), amount: Math.round(Number(t.cart_amount) * 100),
  // Only A means success. H, P and anything we don't know can still change.
  state: { A: 'ok', D: 'no', E: 'no', C: 'no', X: 'no', V: 'no' }[t.payment_result?.response_status] || 'open',
  message: String(t.payment_result?.response_message || '').slice(0, 200),
});

// Everything PayTabs knows about one of our numbers. An empty list means it knows nothing.
async function find(cartId) {
  try {
    return [await call('query', { cart_id: cartId })].flat().map(read).filter((t) => t.cartId === cartId);
  } catch (e) {
    if (e.sure && ![401, 403].includes(e.status)) return [];
    throw e;
  }
}
const refund = async ({ ref, cartId, amount, reason }) => read(await call('request', {
  tran_type: 'refund', tran_class: 'ecom', tran_ref: ref, cart_id: cartId, cart_description: reason.slice(0, 120) || 'Refund', cart_currency: CURRENCY_CODE, cart_amount: Number(amountText(amount)),
}));

module.exports = { REGIONS, settings, start, find, refund };
