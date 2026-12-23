// The restaurant's overview and settings. Who may open /admin is checked in src/app.js.
const { db } = require('../db');
const { get, post } = require('../app');
const { cents, cleanPhone } = require('../validate');
const { DAYS, restaurant, save, openState } = require('../restaurant');
const { CURRENCY } = require('../config');
const mailer = require('../mailer');
const { h, money, csrfField, field, area, priceText, notice, layout } = require('../views');

const TABS = [['/admin', 'Overview'], ['/admin/orders', 'Orders'], ['/admin/menu', 'Menu'], ['/admin/customers', 'Customers'], ['/admin/discounts', 'Discounts'], ['/admin/reports', 'Reports'], ['/admin/restaurant', 'Restaurant']];
const latestOrder = () => db.prepare('SELECT COALESCE(MAX(id), 0) n FROM orders').get().n;
// refresh: seconds between updates of this page. admin.js does it without reloading, so the alert sound keeps working.
const adminPage = (ctx, title, tab, body, { refresh = 0 } = {}) => layout(ctx, title, `<nav class="tabs" aria-label="Admin">${TABS.map(([url, label]) => `<a href="${url}"${url === tab ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
  <button type="button" class="button small light alerts" data-alerts data-last="${latestOrder()}" data-text-on="Order alerts are on" data-text-silent="Click for alert sound" data-text-off="Turn on order alerts" data-text-new="New order" hidden></button>
  <div${refresh ? ` data-live="${refresh}"` : ''}>${body}</div>`, { refresh, script: '/admin.js' });

get('/admin/orders/latest', (ctx) => ctx.json({ latest: latestOrder(), waiting: db.prepare("SELECT COUNT(*) n FROM orders WHERE status = 'New'").get().n }));

const SETTINGS = [['/admin/restaurant', 'Details and hours'], ['/admin/policies', 'Policies'], ['/admin/arabic', 'Arabic'], ['/admin/email', 'Email'], ['/admin/payments', 'Payments']];
const settingsNav = (now) => `<nav class="chips" aria-label="Settings">${SETTINGS.map(([url, label]) => `<a href="${url}"${url === now ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;

get('/admin', (ctx) => {
  const r = restaurant();
  const n = (sql, ...args) => db.prepare(sql).get(...args).n;
  const start = new Date().setHours(0, 0, 0, 0);
  const today = n("SELECT COUNT(*) n FROM orders WHERE status <> 'Cancelled' AND created_at >= ?", start);
  const sales = n("SELECT COALESCE(SUM(delivery_fee - discount - (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE order_id = o.id AND status = 'done') + (SELECT SUM(price * qty) FROM order_items WHERE order_id = o.id)), 0) n FROM orders o WHERE status <> 'Cancelled' AND created_at >= ?", start);
  const fresh = n("SELECT COUNT(*) n FROM orders WHERE status = 'New'");
  const stuck = db.prepare("SELECT DISTINCT r.order_id AS id FROM refunds r WHERE r.status = 'failed' ORDER BY r.id DESC LIMIT 5").all();
  const odd = n("SELECT COUNT(*) n FROM payments WHERE status = 'problem'");
  ctx.html(adminPage(ctx, 'Overview', '/admin', `<h1>${h(r.name)}</h1>
    ${stuck.map((o) => `<p class="notice bad"><span>Money was not sent back.</span> <a href="/admin/order/${o.id}#refunds">Order ${1000 + o.id}</a></p>`).join('')}${odd ? '<p class="notice bad"><a href="/admin/payments">A payment needs a check.</a></p>' : ''}
    <section class="card status-card"><p><strong>${h(openState().text)}</strong><br><span class="meta">${r.paused ? 'Customers can see the menu but can\'t order.' : 'Too busy? You can pause new orders.'}</span></p>
      <form method="post" action="/admin/pause">${csrfField(ctx)}<input type="hidden" name="paused" value="${r.paused ? '' : '1'}"><button class="button small${r.paused ? '' : ' danger'}" type="submit">${r.paused ? 'Take orders again' : 'Pause orders'}</button></form></section>
    <ul class="tiles after"><li><a href="/admin/orders"><strong>${fresh} new ${fresh === 1 ? 'order' : 'orders'}</strong><span>${n("SELECT COUNT(*) n FROM orders WHERE status IN ('Preparing', 'On the way')")} being prepared or delivered</span></a></li>
      <li><a href="/admin/orders?show=all"><strong>${money(sales)} today</strong><span>${today} ${today === 1 ? 'order' : 'orders'}, without cancelled ones</span></a></li>
      <li><a href="/admin/menu"><strong>${n('SELECT COUNT(*) n FROM dishes WHERE hidden = 0')} dishes on the menu</strong><span>${n('SELECT COUNT(*) n FROM dishes WHERE hidden = 0 AND sold_out = 1')} sold out</span></a></li></ul>
    ${r.name === 'My Restaurant' ? '<p class="after">Start here: <a href="/admin/restaurant">add your restaurant\'s name, phone and opening hours</a>.</p>' : ''}`, { refresh: 60 }));
});
post('/admin/pause', (ctx) => {
  save({ paused: ctx.form.paused === '1' });
  ctx.redirect('/admin');
});

function settingsPage(ctx, v, errors = {}) {
  const bad = Object.keys(errors).length;
  return adminPage(ctx, 'Restaurant', '/admin/restaurant', `${settingsNav('/admin/restaurant')}<h1>Restaurant</h1>${notice(ctx.query.saved && !bad ? 'Saved.' : '')}${notice(bad ? 'Check the marked fields.' : '', 'bad')}
    <form method="post" action="/admin/restaurant" class="form-card" novalidate>${csrfField(ctx)}
    <section class="card"><h2>About</h2>${field({ label: 'Name', name: 'name', value: v.name, error: errors.name })}
      ${area({ label: 'Short description', name: 'about', value: v.about, error: errors.about, hint: 'Shown at the top of the home page.' })}
      ${field({ label: 'Phone (optional)', name: 'phone', type: 'tel', value: v.phone, error: errors.phone, required: false, hint: 'Customers call it with questions and about allergies.' })}
      ${field({ label: 'Address (optional)', name: 'address', value: v.address, error: errors.address, required: false })}</section>
    <section class="card"><h2>Delivery</h2>${field({ label: 'Where you deliver (optional)', name: 'area', value: v.area, error: errors.area, required: false, hint: 'For example, a city. Customers see this text.' })}
      ${area({ label: 'Only these areas (optional)', name: 'areas', value: v.areas, error: errors.areas, rows: 5, hint: 'One area on each line. Customers then choose their area from this list, and nobody else can order. Leave it empty to accept every address.' })}
      ${field({ label: `Delivery fee (${CURRENCY.trim()})`, name: 'fee', value: v.fee, error: errors.fee, hint: 'Enter 0 for free delivery.' })}
      ${field({ label: `Smallest order (${CURRENCY.trim()})`, name: 'minimum', value: v.minimum, error: errors.minimum, hint: 'Without the delivery fee. Enter 0 for no limit.' })}
      ${field({ label: 'Usual time in minutes', name: 'minutes', value: v.minutes, error: errors.minutes, hint: 'Like 30 to 45.' })}</section>
    <section class="card"><h2>Opening hours</h2><p>Hours can run past midnight, like 18:00 to 02:00. For all day, use the same time twice.</p>
      ${errors.hours ? `<p class="error">${errors.hours}</p>` : ''}<div class="hours">${DAYS.map((d, i) => `<fieldset class="plain"><legend>${d}</legend><label><span class="hide">${d} opens at</span><input type="time" name="open_${i}" value="${h(v[`open_${i}`])}"></label><span>to</span><label><span class="hide">${d} closes at</span><input type="time" name="close_${i}" value="${h(v[`close_${i}`])}"></label>
        <label class="choice"><input type="checkbox" name="closed_${i}" value="1"${v[`closed_${i}`] ? ' checked' : ''}><span>Closed</span></label></fieldset>`).join('')}</div>
      <button class="button after" type="submit">Save</button></section></form>`);
}
get('/admin/restaurant', (ctx) => {
  const r = restaurant();
  const hours = Object.fromEntries(r.hours.flatMap((t, i) => [[`open_${i}`, t?.[0] || '10:00'], [`close_${i}`, t?.[1] || '23:00'], [`closed_${i}`, !t]]));
  ctx.html(settingsPage(ctx, { ...r, ...hours, areas: r.areas.join('\n'), fee: priceText(r.fee), minimum: priceText(r.minimum) }));
});
post('/admin/restaurant', (ctx) => {
  const v = Object.fromEntries(Object.entries(ctx.form).map(([k, x]) => [k, String(x).trim()]));
  const errors = {};
  const text = (name, max, least = 0) => { if ((v[name] || '').length > max) errors[name] = `Use ${max} characters or fewer.`; else if ((v[name] || '').length < least) errors[name] = 'Fill this in.'; };
  text('name', 60, 1); text('about', 200, 1); text('address', 200); text('area', 200); text('minutes', 20, 1);
  if (v.phone && !cleanPhone(v.phone)) errors.phone = 'Enter a phone number with 7 to 15 digits.';
  for (const name of ['fee', 'minimum']) if (cents(v[name]) === null) errors[name] = 'Enter an amount, like 3 or 2.50.';
  const areas = [...new Map((v.areas || '').split(/\r?\n/).map((a) => a.replace(/\s+/g, ' ').trim()).filter(Boolean).map((a) => [a.toLowerCase(), a])).values()];
  if (areas.length > 200 || areas.some((a) => a.length > 60)) errors.areas = 'Use up to 200 areas of 60 characters or fewer.';
  const hours = DAYS.map((_, i) => (v[`closed_${i}`] ? null : [v[`open_${i}`], v[`close_${i}`]]));
  if (hours.some((t) => t && !t.every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x || '')))) errors.hours = 'Enter both times for each open day.';
  if (Object.keys(errors).length) return ctx.html(settingsPage(ctx, v, errors), 422);
  save({ name: v.name, about: v.about, phone: v.phone || '', address: v.address || '', area: v.area || '', areas, minutes: v.minutes, fee: cents(v.fee), minimum: cents(v.minimum), hours });
  ctx.redirect('/admin/restaurant?saved=1');
});

/* ---------- Email ---------- */

function emailPage(ctx, { form = {}, errors = {}, result = '', ok = false } = {}) {
  const s = mailer.settings();
  return adminPage(ctx, 'Email', '/admin/restaurant', `${settingsNav('/admin/email')}<h1>Email</h1>${notice(ctx.query.saved && !result ? 'Saved.' : '')}${notice(result, ok ? 'ok' : 'bad')}
    <form method="post" action="/admin/email" class="form-card" novalidate>${csrfField(ctx)}<section class="card"><h2>New orders</h2>
      ${field({ label: 'Send an email for each new order to (optional)', name: 'alertEmail', type: 'email', value: form.alertEmail ?? restaurant().alertEmail, error: errors.alertEmail, required: false })}<button class="button" type="submit">Save</button></section></form>
    <section class="card after form-card"><h2>Sending emails</h2>${!s ? `<p>Emails are not sent yet. They are saved as files in data/outbox on this computer.</p><p>To send them, copy docs/email.example.json to data/email.json and fill in the details from your email service.</p>`
      : s.error ? `<p class="error">${h(s.error)}</p>` : `<p><span>Emails are sent through</span> <bdi>${h(s.host)}</bdi>.</p><form method="post" action="/admin/email/test">${csrfField(ctx)}<button class="button small light" type="submit" data-once>Send me a test email</button></form>`}</section>`);
}
get('/admin/email', (ctx) => ctx.html(emailPage(ctx)));
post('/admin/email', (ctx) => {
  const alertEmail = String(ctx.form.alertEmail || '').trim();
  if (alertEmail && !(alertEmail.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(alertEmail))) return ctx.html(emailPage(ctx, { form: { alertEmail }, errors: { alertEmail: 'Enter an email address like name@example.com.' } }), 422);
  save({ alertEmail });
  ctx.redirect('/admin/email?saved=1');
});
post('/admin/email/test', async (ctx) => {
  const s = mailer.settings();
  if (!s || s.error) return ctx.redirect('/admin/email');
  try {
    await mailer.deliver(s, { to: ctx.user.email, subject: 'Test email', text: 'It works. Customers will now get their emails.' });
    ctx.html(emailPage(ctx, { result: 'The test email is sent. Check the inbox of your admin email.', ok: true }));
  } catch (e) { ctx.html(emailPage(ctx, { result: `The email could not be sent. ${e.message}` }), 502); }
});

module.exports = { adminPage, settingsNav };
