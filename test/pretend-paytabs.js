// A pretend PayTabs for the tests and the demo. No real money moves. It follows the PayTabs manual as we understand it.
const http = require('node:http');

function pretendPayTabs({ key = 'pretend-key', profile = 12345 } = {}) {
  const all = []; // every payment and refund
  const seen = []; // every request from the shop
  const mode = { down: false, refund: 'A', loseAnswer: false };
  let n = 0;
  let base;
  const server = http.createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part;
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const page = /^\/payment\/page\/(\w+)(?:\/(pay|no))?$/.exec(req.url);
    if (page) {
      const t = all.find((x) => x.tran_ref === page[1]);
      if (!t) return json(404, {});
      if (!page[2]) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html><title>Pretend payment</title><meta name="viewport" content="width=device-width"><h1>Pretend payment page</h1><p>This is a demo. No real money moves. Don't type a card number.</p><p><b>${t.cart_amount} ${t.cart_currency}</b></p>
          <form method="post" action="${req.url}/pay"><button>Pay</button></form><form method="post" action="${req.url}/no"><button>Refuse the card</button></form>`);
      }
      t.payment_result = page[2] === 'pay' ? { response_status: 'A', response_message: 'Authorised' } : { response_status: 'D', response_message: 'Declined' };
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(`<!doctype html><title>Done</title><p>Finished.</p><form method="post" action="${t.return}"><input type="hidden" name="respStatus" value="A"><button>Back to the shop</button></form>`);
    }
    if (req.method !== 'POST' || !text) return json(404, {}); // such as the browser asking for an icon
    if (mode.down) return req.socket.destroy();
    const body = JSON.parse(text);
    seen.push({ url: req.url, ...body });
    if (req.headers.authorization !== key || body.profile_id !== profile) return json(401, { code: 1, message: 'Authentication failed. Check authentication header.' });
    if (req.url === '/payment/query') {
      const found = all.filter((t) => t.cart_id === body.cart_id && t.payment_result);
      return found.length ? json(200, found) : json(400, { code: 2, message: 'Invalid transaction' });
    }
    const t = { ...body, tran_ref: `TST${++n}`, cart_amount: body.cart_amount.toFixed(2), tran_type: body.tran_type === 'refund' ? 'Refund' : 'Sale' };
    if (t.tran_type === 'Refund') {
      if (mode.refund === 'refuse') return json(400, { code: 206, message: 'Not enough balance' });
      all.push(Object.assign(t, { payment_result: { response_status: mode.refund, response_message: mode.refund === 'A' ? 'Authorised' : 'Declined' } }));
      if (mode.loseAnswer) return req.socket.destroy(); // the refund happened, but the shop never hears it
      return json(200, t);
    }
    all.push(t);
    json(200, { tran_ref: t.tran_ref, cart_id: t.cart_id, redirect_url: `${base}/payment/page/${t.tran_ref}` });
  });
  return { all, seen, mode, server, start: (port = 0) => new Promise((resolve) => server.listen(port, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; resolve(base); })) };
}
module.exports = { pretendPayTabs };
