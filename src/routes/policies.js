// Delivery, cancellation, privacy and terms pages, and the admin page that changes them
const { get, post } = require('../app');
const { POLICIES, policy, savePolicy } = require('../policies');
const { restaurant } = require('../restaurant');
const { adminPage, settingsNav } = require('./admin');
const { h, csrfField, area, notice, layout } = require('../views');

const MAX = 10000;
for (const name of Object.keys(POLICIES)) {
  get(`/policy/${name}`, (ctx) => {
    const p = policy(name);
    const { phone } = restaurant();
    const text = (ctx.lang === 'ar' && p.ar) || p.en;
    ctx.html(layout(ctx, p.title, `<article class="policy"><h1>${p.title}</h1>${text.split(/\r?\n/).filter((line) => line.trim()).map((line) => `<p translate="no">${h(line)}</p>`).join('')}
      ${phone ? `<p><span>Contact us:</span> <a href="tel:${h(phone)}">${h(phone)}</a></p>` : ''}</article>
      <nav class="chips after" aria-label="Policies">${Object.entries(POLICIES).map(([key, x]) => `<a href="/policy/${key}"${key === name ? ' aria-current="page"' : ''}>${x.title}</a>`).join('')}</nav>`));
  });
}

function editPage(ctx, name, v, errors = {}) {
  return adminPage(ctx, 'Policies', '/admin/restaurant', `${settingsNav('/admin/policies')}<h1>Policies</h1>${notice(ctx.query.saved ? 'Saved.' : '')}
    <p>Read these texts before you open. They must match what your restaurant really does and the law where you work.</p>
    <nav class="chips" aria-label="Policies">${Object.entries(POLICIES).map(([key, x]) => `<a href="/admin/policies?name=${key}"${key === name ? ' aria-current="page"' : ''}>${x.title}</a>`).join('')}</nav>
    <form method="post" action="/admin/policies" class="form-card" novalidate>${csrfField(ctx)}<input type="hidden" name="name" value="${name}"><section class="card">
      ${area({ label: 'English text', name: 'en', value: v.en, error: errors.en, rows: 12, hint: 'Each line becomes its own paragraph.' })}
      ${area({ label: 'Arabic text', name: 'ar', value: v.ar, error: errors.ar, rows: 12, hint: 'If you leave this empty, Arabic pages show the English text.' })}
      <button class="button" type="submit">Save</button> <a href="/policy/${name}">See the page</a></section></form>`);
}
get('/admin/policies', (ctx) => {
  const name = Object.hasOwn(POLICIES, ctx.query.name || '') ? ctx.query.name : 'delivery';
  ctx.html(editPage(ctx, name, policy(name)));
});
post('/admin/policies', (ctx) => {
  const { name } = ctx.form;
  if (!Object.hasOwn(POLICIES, name || '')) return ctx.redirect('/admin/policies');
  const v = { en: String(ctx.form.en || '').trim(), ar: String(ctx.form.ar || '').trim() };
  const errors = {};
  if (!v.en) errors.en = 'Fill this in.';
  for (const key of ['en', 'ar']) if (v[key].length > MAX) errors[key] = `Use ${MAX} characters or fewer.`;
  if (Object.keys(errors).length) return ctx.html(editPage(ctx, name, v, errors), 422);
  savePolicy(name, v);
  ctx.redirect(`/admin/policies?name=${name}&saved=1`);
}, { files: true }); // Arabic takes more room than the usual form limit
