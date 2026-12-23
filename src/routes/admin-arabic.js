// The restaurant's Arabic words for its menu and details
const { get, post } = require('../app');
const { menu } = require('../menu');
const { exact, saveWord } = require('../arabic');
const { restaurant } = require('../restaurant');
const { adminPage, settingsNav } = require('./admin');
const { h, csrfField, notice } = require('../views');

const list = (text) => text.split(',').map((x) => x.trim()).filter(Boolean);
// Every English text the restaurant wrote, once, in the order customers see it
function groups() {
  const r = restaurant();
  const seen = new Set();
  const fresh = (texts) => texts.filter((t) => t && /[A-Za-z]/.test(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  return [['Restaurant', fresh([r.name, r.about, r.address, r.area, ...r.areas])],
    ...menu({ all: true }).map((s) => [s.name, fresh([s.name, ...s.dishes.flatMap((d) => [d.name, d.description, ...list(d.allergens), ...d.sizes.map((c) => c.name), ...d.extras.map((c) => c.name)])])])].filter(([, texts]) => texts.length);
}

get('/admin/arabic', (ctx) => {
  const all = groups();
  const missing = all.flatMap(([, texts]) => texts).filter((t) => exact(t) === undefined).length;
  let n = 0;
  ctx.html(adminPage(ctx, 'Arabic', '/admin/restaurant', `${settingsNav('/admin/arabic')}<h1>Arabic</h1>${notice(ctx.query.saved ? 'Saved.' : '')}
    <p>Write the Arabic for your own texts. A text without Arabic is shown in English.</p>${missing ? `<p class="notice bad">${missing} ${missing === 1 ? 'text has' : 'texts have'} no Arabic yet.</p>` : ''}
    <form method="post" action="/admin/arabic">${csrfField(ctx)}${all.map(([title, texts]) => `<section class="card"><h2>${h(title)}</h2><div class="words">${texts.map((t) => { n++; return `<label><span lang="en" dir="ltr" translate="no">${h(t)}</span><input type="hidden" name="en_${n}" value="${h(t)}"><input name="ar_${n}" value="${h(exact(t))}" lang="ar" dir="rtl" maxlength="800"${exact(t) === undefined ? ' class="empty"' : ''}></label>`; }).join('')}</div></section>`).join('')}
    <button class="button after" type="submit">Save</button></form>`));
});
post('/admin/arabic', (ctx) => {
  for (const [key, en] of Object.entries(ctx.form)) {
    const n = /^en_(\d{1,5})$/.exec(key)?.[1];
    if (n && en) saveWord(en, String(ctx.form[`ar_${n}`] || '').replace(/\s+/g, ' ').trim().slice(0, 800));
  }
  ctx.redirect('/admin/arabic?saved=1');
}, { files: true }); // a long menu is larger than the usual form limit
