// The restaurant's discount codes. Orders copy the amount, so changes here never alter old orders.
const { db } = require('../db');
const { get, post } = require('../app');
const discounts = require('../discounts');
const { cents, whole } = require('../validate');
const { adminPage } = require('./admin');
const { CURRENCY } = require('../config');
const { h, money, csrfField, field, priceText, notice, messagePage } = require('../views');

const worth = (d) => (d.kind === 'percent' ? `${d.value}% off` : `${money(d.value)} off`);
function form(ctx, id, v, errors = {}) {
  const radio = (value, label) => `<label class="choice"><input type="radio" name="kind" value="${value}"${(v.kind || 'percent') === value ? ' checked' : ''}><span>${label}</span></label>`;
  return `<form method="post" action="/admin/discounts/save" class="form-card" novalidate>${csrfField(ctx)}${id ? `<input type="hidden" name="id" value="${id}">` : ''}<section class="card">
    ${field({ label: 'Code', name: 'code', value: v.code, error: errors.code, hint: 'Like WELCOME10. Customers can type it in small or capital letters.' })}
    <fieldset class="plain"><legend>What it takes off the food</legend>${radio('percent', 'A percentage')}${radio('amount', `An amount in ${CURRENCY.trim()}`)}</fieldset>
    ${field({ label: 'How much', name: 'value', value: v.value, error: errors.value, hint: 'Like 10. The delivery fee stays the same.' })}
    <div class="two">${field({ label: 'First day (optional)', name: 'starts', type: 'date', value: v.starts, error: errors.starts, required: false })}${field({ label: 'Last day (optional)', name: 'ends', type: 'date', value: v.ends, error: errors.ends, required: false })}</div>
    ${field({ label: `Smallest food total (${CURRENCY.trim()}, optional)`, name: 'minimum', value: v.minimum, error: errors.minimum, required: false })}
    ${field({ label: 'How many orders can use it (optional)', name: 'max_uses', value: v.max_uses, error: errors.max_uses, required: false, hint: 'Leave it empty for no limit.' })}
    <label class="choice"><input type="checkbox" name="once_each" value="1"${v.once_each ? ' checked' : ''}><span>Each customer can use it once</span></label>
    <button class="button after" type="submit">Save code</button></section></form>`;
}
const page = (ctx, body) => adminPage(ctx, 'Discounts', '/admin/discounts', `${body}`);
const bad = (errors) => notice(Object.keys(errors).length ? 'Check the marked fields.' : '', 'bad');

function listPage(ctx, v = {}, errors = {}) {
  const list = db.prepare('SELECT * FROM discounts ORDER BY stopped, id DESC').all();
  const state = (d) => (d.stopped ? 'Stopped' : d.ends && discounts.problem({ ...d, minimum: 0, max_uses: 0, starts: '' }, 0) ? 'Ended' : '');
  return page(ctx, `<h1>Discount codes</h1>${notice(ctx.query.saved ? 'Saved.' : '')}
    ${list.length ? `<ul class="values sections">${list.map((d) => `<li><div><a href="/admin/discount/${d.id}"><strong translate="no">${h(d.code)}</strong></a> ${state(d) ? `<span class="badge cancelled">${state(d)}</span>` : ''}<span class="meta block"><span>${worth(d)}</span>, <span>${`used ${discounts.uses(d.id)}${d.max_uses ? ` of ${d.max_uses}` : ''} times`}</span></span></div>
      <form method="post" action="/admin/discounts/stop">${csrfField(ctx)}<input type="hidden" name="id" value="${d.id}"><input type="hidden" name="stopped" value="${d.stopped ? '' : '1'}"><button class="button small${d.stopped ? ' light' : ' danger'}" type="submit">${d.stopped ? 'Start again' : 'Stop'}</button></form></li>`).join('')}</ul>` : '<p>No codes yet.</p>'}
    <h2>Add a code</h2>${bad(errors)}${form(ctx, 0, v, errors)}`);
}
get('/admin/discounts', (ctx) => ctx.html(listPage(ctx)));

const editPage = (ctx, d, v, errors = {}) => page(ctx, `<p class="crumb"><a href="/admin/discounts">Discount codes</a></p><h1 translate="no">${h(d.code)}</h1>${bad(errors)}${form(ctx, d.id, v, errors)}`);
const missing = (ctx) => ctx.html(messagePage(ctx, 'Code not found', 'Check the link.', '<a class="button" href="/admin/discounts">Discount codes</a>'), 404);
get('/admin/discount/:id', (ctx) => {
  const d = discounts.byId(ctx.id);
  if (!d) return missing(ctx);
  ctx.html(editPage(ctx, d, { ...d, value: d.kind === 'percent' ? d.value : priceText(d.value), minimum: d.minimum ? priceText(d.minimum) : '', max_uses: d.max_uses || '' }));
});

post('/admin/discounts/save', (ctx) => {
  const v = Object.fromEntries(Object.entries(ctx.form).map(([k, x]) => [k, String(x).trim()]));
  const old = v.id ? discounts.byId(whole(v.id)) : null;
  if (v.id && !old) return missing(ctx);
  const errors = {};
  const code = (v.code || '').toUpperCase();
  const taken = discounts.find(code);
  if (!/^[A-Z0-9-]{3,20}$/.test(code)) errors.code = 'Use 3 to 20 English letters, numbers or dashes.';
  else if (taken && taken.id !== old?.id) errors.code = 'You already have this code.';
  const percent = v.kind !== 'amount';
  const value = percent ? whole(v.value) : cents(v.value);
  if (!value || (percent && value > 100)) errors.value = percent ? 'Enter a whole number from 1 to 100.' : 'Enter an amount, like 3 or 2.50.';
  const isDay = (x) => /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x));
  for (const name of ['starts', 'ends']) if (v[name] && !isDay(v[name])) errors[name] = 'Choose a date.';
  if (!errors.starts && !errors.ends && v.starts && v.ends && v.ends < v.starts) errors.ends = 'The last day must be after the first day.';
  const minimum = v.minimum ? cents(v.minimum) : 0;
  if (minimum === null) errors.minimum = 'Enter an amount, like 3 or 2.50.';
  const max = v.max_uses ? whole(v.max_uses) : 0;
  if (max === null) errors.max_uses = 'Enter a whole number.';
  if (Object.keys(errors).length) return ctx.html(old ? editPage(ctx, old, v, errors) : listPage(ctx, v, errors), 422);
  const values = [code, percent ? 'percent' : 'amount', value, v.starts || '', v.ends || '', minimum, max, v.once_each === '1' ? 1 : 0];
  if (old) db.prepare('UPDATE discounts SET code = ?, kind = ?, value = ?, starts = ?, ends = ?, minimum = ?, max_uses = ?, once_each = ? WHERE id = ?').run(...values, old.id);
  else db.prepare('INSERT INTO discounts (code, kind, value, starts, ends, minimum, max_uses, once_each) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...values);
  ctx.redirect('/admin/discounts?saved=1');
});
post('/admin/discounts/stop', (ctx) => {
  db.prepare('UPDATE discounts SET stopped = ? WHERE id = ?').run(ctx.form.stopped === '1' ? 1 : 0, whole(ctx.form.id) || 0);
  ctx.redirect('/admin/discounts');
});
