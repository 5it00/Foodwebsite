// Sales by day, menu section and dish. Cancelled orders are never counted.
const { db } = require('../db');
const { get } = require('../app');
const { adminPage } = require('./admin');
const { h, money, field, notice } = require('../views');

const isDay = (x) => /^\d{4}-\d\d-\d\d$/.test(x || '') && !Number.isNaN(Date.parse(x));
const dayText = (d) => d.toLocaleDateString('sv-SE');
const startOf = (day, plus = 0) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + plus).getTime(); };

// The chosen days, both included. The last 30 days when nothing valid is chosen.
function range(query) {
  const now = new Date();
  const ok = isDay(query.from) && isDay(query.to) && query.from <= query.to;
  const from = ok ? query.from : dayText(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29));
  const to = ok ? query.to : dayText(now);
  return { from, to, times: [startOf(from), startOf(to, 1)], bad: Boolean(query.from || query.to) && !ok };
}

const IN = "o.status <> 'Cancelled' AND o.created_at >= ? AND o.created_at < ?";
const GONE = 'Not on the menu any more';
const REPORTS = {
  day: { title: 'By day', columns: [['day', 'Day'], ['orders', 'Orders'], ['food', 'Food', 1], ['discount', 'Discounts', 1], ['delivery', 'Delivery', 1], ['refunds', 'Refunds', 1], ['total', 'Total', 1]],
    rows: (t) => db.prepare(`SELECT strftime('%Y-%m-%d', o.created_at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*) AS orders, SUM(f.food) AS food, SUM(o.discount) AS discount, SUM(o.delivery_fee) AS delivery, SUM(COALESCE(b.back, 0)) AS refunds, SUM(f.food - o.discount + o.delivery_fee - COALESCE(b.back, 0)) AS total
      FROM orders o LEFT JOIN (SELECT order_id, SUM(amount) AS back FROM refunds WHERE status = 'done' GROUP BY order_id) b ON b.order_id = o.id JOIN (SELECT order_id, SUM(price * qty) AS food FROM order_items GROUP BY order_id) f ON f.order_id = o.id WHERE ${IN} GROUP BY day ORDER BY day DESC`).all(...t) },
  section: { title: 'By menu section', columns: [['name', 'Section'], ['sold', 'Sold'], ['food', 'Food', 1]],
    rows: (t) => db.prepare(`SELECT COALESCE(s.name, '${GONE}') AS name, SUM(i.qty) AS sold, SUM(i.price * i.qty) AS food FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN dishes d ON d.id = i.dish_id LEFT JOIN sections s ON s.id = d.section_id
      WHERE ${IN} GROUP BY s.id ORDER BY food DESC, name`).all(...t) },
  dish: { title: 'By dish', columns: [['name', 'Dish'], ['sold', 'Sold'], ['food', 'Food', 1]],
    rows: (t) => db.prepare(`SELECT COALESCE(d.name, i.name) AS name, SUM(i.qty) AS sold, SUM(i.price * i.qty) AS food FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN dishes d ON d.id = i.dish_id
      WHERE ${IN} GROUP BY COALESCE(CAST(i.dish_id AS TEXT), 'x' || i.name) ORDER BY food DESC, name`).all(...t) },
};

get('/admin/reports', (ctx) => {
  const r = range(ctx.query);
  const days = REPORTS.day.rows(r.times);
  const sum = (key) => days.reduce((n, d) => n + d[key], 0);
  const table = ([key, { title, columns, rows }]) => {
    const list = key === 'day' ? days : rows(r.times);
    return `<section class="card"><div class="heading"><h2>${title}</h2><a href="${h(`/admin/reports/csv?${new URLSearchParams({ by: key, from: r.from, to: r.to })}`)}">Download for Excel (CSV)</a></div>
      <div class="scroll"><table><thead><tr>${columns.map(([, label]) => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${list.map((row) => `<tr>${columns.map(([k, , cash]) => `<td>${cash ? money(row[k]) : h(row[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  };
  ctx.html(adminPage(ctx, 'Reports', '/admin/reports', `<h1>Sales reports</h1>${notice(r.bad ? 'Choose a first day that is not after the last day.' : '', 'bad')}
    <form method="get" action="/admin/reports" class="card reason-form">${field({ label: 'First day', name: 'from', type: 'date', value: r.from })}${field({ label: 'Last day', name: 'to', type: 'date', value: r.to })}<button class="button small" type="submit">Show</button></form>
    <ul class="tiles after"><li class="tile"><strong>${money(sum('total'))}</strong><span>Total sales</span></li><li class="tile"><strong>${sum('orders')}</strong><span>Orders</span></li><li class="tile"><strong>${money(sum('orders') ? Math.round(sum('total') / sum('orders')) : 0)}</strong><span>Average order</span></li></ul>
    <p class="hint">Cancelled orders are not counted. Discounts and refunds are taken off the total, not off each dish.</p>
    <div class="after">${days.length ? Object.entries(REPORTS).map(table).join('') : '<p>No sales on these days.</p>'}</div>`));
});

// A name that starts like a formula gets a ' so Excel shows it as text.
const cell = (value) => `"${String(value).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
get('/admin/reports/csv', (ctx) => {
  const by = Object.hasOwn(REPORTS, ctx.query.by || '') ? ctx.query.by : 'day';
  const { columns, rows } = REPORTS[by];
  const r = range(ctx.query);
  const lines = [columns.map(([, label]) => cell(label)), ...rows(r.times).map((row) => columns.map(([k, , cash]) => (cash ? (row[k] / 100).toFixed(2) : typeof row[k] === 'number' ? row[k] : cell(row[k]))))];
  ctx.res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="sales-by-${by}-${r.from}-to-${r.to}.csv"` });
  ctx.res.end(`\uFEFF${lines.map((l) => l.join(',')).join('\r\n')}\r\n`);
});
