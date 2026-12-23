// Dishes, sizes, extras, photos, and menu sections
const { db, tx } = require('../db');
const { get, post } = require('../app');
const menus = require('../menu');
const photos = require('../photos');
const reviews = require('../reviews');
const { cents, whole } = require('../validate');
const { reviewView } = require('../orderview');
const { adminPage } = require('./admin');
const { CURRENCY } = require('../config');
const { h, money, csrfField, field, area, priceText, notice, messagePage } = require('../views');

const DONE = { saved: 'Saved.', deleted: 'Deleted.' };
const PROBLEMS = { used: 'Move or delete the dishes in this section first.', name: 'Use a name of 1 to 40 characters that isn\'t taken.' };
const pick = (texts, key) => (Object.hasOwn(texts, key || '') ? texts[key] : '');
const messages = (ctx) => notice(pick(DONE, ctx.query.done)) + notice(pick(PROBLEMS, ctx.query.error), 'bad');

get('/admin/menu', (ctx) => {
  const list = menus.menu({ all: true });
  const soldOut = (d) => `<form method="post" action="/admin/menu/sold-out">${csrfField(ctx)}<input type="hidden" name="id" value="${d.id}"><input type="hidden" name="sold_out" value="${d.sold_out ? '' : '1'}"><button class="button small${d.sold_out ? '' : ' danger'}" type="submit">${d.sold_out ? 'Back in stock' : 'Mark sold out'}<span class="hide">: ${h(d.name)}</span></button></form>`;
  ctx.html(adminPage(ctx, 'Menu', '/admin/menu', `<div class="heading"><h1>Menu</h1><a class="button small" href="/admin/dish/new">Add a dish</a></div>${messages(ctx)}
    <p><a href="/admin/sections">Change the sections</a></p>
    ${list.map((s) => `<h2 id="section-${s.id}">${h(s.name)}</h2>${s.dishes.length ? `<ul class="values">${s.dishes.map((d) => `<li class="dish-row"><img src="${photos.picture(d)}" alt="" width="400" height="300"><div><a href="/admin/dish/${d.id}">${h(d.name)}</a><span class="meta">${d.sizes.length > 1 ? 'From ' : ''}${money(d.price)}${d.hidden ? ', <strong>hidden</strong>' : d.sold_out ? ', <strong>sold out</strong>' : ''}</span></div>${soldOut(d)}</li>`).join('')}</ul>` : '<p>No dishes yet.</p>'}`).join('')}`));
});
post('/admin/menu/sold-out', (ctx) => {
  const d = menus.dish(whole(ctx.form.id));
  if (d) db.prepare('UPDATE dishes SET sold_out = ? WHERE id = ?').run(ctx.form.sold_out === '1' ? 1 : 0, d.id);
  ctx.redirect(`/admin/menu${d ? `#section-${d.section_id}` : ''}`);
});

/* ---------- One dish ---------- */

const missing = (ctx) => ctx.html(messagePage(ctx, 'Dish not found', 'It may be deleted.', '<a class="button" href="/admin/menu">Menu</a>'), 404);

// The form's fields for a saved dish
function valuesOf(d) {
  const rows = (kind, list) => list.flatMap((c, i) => [[`${kind}_id_${i}`, c.id], [`${kind}_name_${i}`, c.name], [`${kind}_price_${i}`, priceText(c.price)]]);
  return { ...d, price: d.sizes.length ? '' : priceText(d.price), ...Object.fromEntries([...rows('size', d.sizes), ...rows('extra', d.extras)]) };
}

function dishPage(ctx, d, v, errors = {}) {
  const rows = (kind, label) => `<div class="choice-rows">${Array.from({ length: menus.MAX[kind] }, (_, i) => `<div><input type="hidden" name="${kind}_id_${i}" value="${h(v[`${kind}_id_${i}`])}">
    <label>${label} ${i + 1}<input name="${kind}_name_${i}" maxlength="40" value="${h(v[`${kind}_name_${i}`])}"></label><label>Price (${CURRENCY.trim()})<input name="${kind}_price_${i}" inputmode="decimal" value="${h(v[`${kind}_price_${i}`])}"></label></div>`).join('')}</div>${errors[kind] ? `<p class="error">${errors[kind]}</p>` : ''}`;
  const check = (name, label) => `<label class="choice"><input type="checkbox" name="${name}" value="1"${v[name] ? ' checked' : ''}><span>${label}</span></label>`;
  const list = d ? reviews.list(d.id, { hidden: true }) : [];
  return adminPage(ctx, d ? d.name : 'Add a dish', '/admin/menu', `<p class="crumb"><a href="/admin/menu">Menu</a></p><h1>${d ? h(d.name) : 'Add a dish'}</h1>${messages(ctx)}${notice(Object.keys(errors).length ? 'Check the marked fields.' : '', 'bad')}
    <form method="post" action="/admin/dish/save" enctype="multipart/form-data" class="form-card" novalidate>${csrfField(ctx)}${d ? `<input type="hidden" name="id" value="${d.id}">` : ''}
    <section class="card">${field({ label: 'Name', name: 'name', value: v.name, error: errors.name })}${area({ label: 'Description', name: 'description', value: v.description, error: errors.description })}
      <div class="field"><label for="section_id">Section</label><select id="section_id" name="section_id">${menus.sections().map((s) => `<option value="${s.id}"${Number(v.section_id) === s.id ? ' selected' : ''}>${h(s.name)}</option>`).join('')}</select></div>
      ${field({ label: `Price (${CURRENCY.trim()})`, name: 'price', value: v.price, error: errors.price, required: false, hint: 'Leave it empty if the dish has sizes with their own prices.' })}
      ${field({ label: 'Allergens', name: 'allergens', value: v.allergens, error: errors.allergens, required: false, hint: 'Like wheat, milk, egg, nuts, sesame. Customers rely on this, so check it carefully.' })}
      ${check('vegetarian', 'Vegetarian')}${check('spicy', 'Spicy')}${check('hidden', 'Hide from customers')}</section>
    <section class="card"><h2>Photo</h2>${d ? `<img class="dish-picture small" src="${photos.picture(d)}" alt="" width="400" height="300">` : ''}
      <div class="field${errors.photo ? ' has-error' : ''}"><label for="photo">${d?.photo ? 'New photo' : 'Photo'} (optional)</label><input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" data-shrink><p class="hint">A wide photo looks best.</p>${errors.photo ? `<p class="error">${errors.photo}</p>` : ''}</div></section>
    <section class="card"><h2>Sizes (optional)</h2><p>Each size has its full price. Leave empty if there is only one size.</p>${rows('size', 'Size')}</section>
    <section class="card"><h2>Extras (optional)</h2><p>The price is added to the dish. Use 0 for a free extra.</p>${rows('extra', 'Extra')}<button class="button after" type="submit">Save dish</button></section></form>
    ${d ? `<details class="fold form-card"><summary>Delete this dish</summary><p>It leaves the menu and every cart, and its reviews are deleted. Old orders keep it. To bring it back later, hide it instead.</p><form method="post" action="/admin/dish/delete">${csrfField(ctx)}<input type="hidden" name="id" value="${d.id}"><button class="button small danger" type="submit">Delete dish</button></form></details>
    <section class="reviews" id="reviews"><h2>Reviews</h2>${list.length ? `<ul class="review-list">${list.map((r) => reviewView(r, `<form method="post" action="/admin/review">${csrfField(ctx)}<input type="hidden" name="id" value="${r.id}"><input type="hidden" name="hide" value="${r.hidden ? '' : '1'}"><button class="link remove" type="submit">${r.hidden ? 'Hidden. Show it again' : 'Hide this review'}</button></form>`)).join('')}</ul>` : '<p>No reviews yet.</p>'}</section>` : ''}`);
}
get('/admin/dish/new', (ctx) => (menus.sections().length ? ctx.html(dishPage(ctx, null, {})) : ctx.redirect('/admin/sections')));
get('/admin/dish/:id', (ctx) => {
  const d = menus.dish(ctx.id);
  if (!d) return missing(ctx);
  ctx.html(dishPage(ctx, d, valuesOf(d)));
});

// Sizes or extras from the form, or an error text
function readChoices(form, kind) {
  const out = [];
  for (let i = 0; i < menus.MAX[kind]; i++) {
    const name = String(form[`${kind}_name_${i}`] || '').trim().slice(0, 40);
    const typed = String(form[`${kind}_price_${i}`] || '').trim();
    if (!name && !typed) continue;
    const price = cents(typed);
    if (!name || price === null || (kind === 'size' && !price)) return `Give each ${kind} a name and a price, like 4 or 3.50.`;
    if (out.some((c) => c.name.toLowerCase() === name.toLowerCase())) return `Use each ${kind} name once.`;
    out.push({ id: whole(form[`${kind}_id_${i}`]), name, price });
  }
  return out;
}

post('/admin/dish/save', (ctx) => {
  const { form } = ctx;
  const d = form.id ? menus.dish(whole(form.id)) : null;
  if (form.id && !d) return missing(ctx);
  const text = (name) => String(form[name] || '').trim();
  const errors = {};
  const choices = { size: readChoices(form, 'size'), extra: readChoices(form, 'extra') };
  for (const kind of ['size', 'extra']) if (typeof choices[kind] === 'string') errors[kind] = choices[kind];
  if (!text('name') || text('name').length > 80) errors.name = 'Enter a name of 1 to 80 characters.';
  if (text('description').length > 500) errors.description = 'Use 500 characters or fewer.';
  if (text('allergens').length > 200) errors.allergens = 'Use 200 characters or fewer.';
  if (!choices.size.length && !cents(text('price'))) errors.price = 'Enter a price, like 8 or 7.50.';
  const section = db.prepare('SELECT id FROM sections WHERE id = ?').get(whole(form.section_id) || 0);
  if (!section) return missing(ctx);
  const upload = ctx.files.find((f) => f.name === 'photo');
  const photo = upload && photos.clean(upload.data);
  if (upload && !photo) errors.photo = 'Use a JPG, PNG or WebP picture.';
  if (Object.keys(errors).length) return ctx.html(dishPage(ctx, d, form, errors), 422);
  const flag = (name) => (form[name] === '1' ? 1 : 0);
  const id = menus.saveDish(d?.id, { section_id: section.id, name: text('name'), description: text('description'), price: cents(text('price')), allergens: text('allergens'), vegetarian: flag('vegetarian'), spicy: flag('spicy'), hidden: flag('hidden') }, choices);
  if (photo) {
    db.prepare('UPDATE dishes SET photo = ? WHERE id = ?').run(photos.save(photo), id);
    if (d) photos.remove(d.photo);
  }
  ctx.redirect(`/admin/dish/${id}?done=saved`);
}, { files: true });

post('/admin/dish/delete', (ctx) => {
  const d = menus.dish(whole(ctx.form.id));
  if (!d) return missing(ctx);
  db.prepare('DELETE FROM dishes WHERE id = ?').run(d.id);
  photos.remove(d.photo);
  ctx.redirect('/admin/menu?done=deleted');
});

/* ---------- Sections ---------- */

get('/admin/sections', (ctx) => {
  const list = menus.sections();
  const form = (action, s, inner, label, cls = 'button small light') => `<form method="post" action="/admin/sections/${action}">${csrfField(ctx)}${s ? `<input type="hidden" name="id" value="${s.id}">` : ''}${inner}<button class="${cls}" type="submit">${label}</button></form>`;
  const name = (s) => `<label><span class="hide">Name</span><input name="name" maxlength="40" value="${h(s?.name)}" required></label>`;
  ctx.html(adminPage(ctx, 'Sections', '/admin/menu', `<p class="crumb"><a href="/admin/menu">Menu</a></p><h1>Menu sections</h1>${messages(ctx)}
    <ul class="values sections">${list.map((s, i) => `<li>${form('save', s, name(s), 'Rename')}<div class="actions">${i ? form('up', s, '', 'Move up', 'link remove') : ''}${form('delete', s, '', 'Delete', 'link remove')}</div></li>`).join('')}</ul>
    <section class="card after sections"><h2>Add a section</h2>${form('save', null, name(), 'Add', 'button small')}</section>`));
});
post('/admin/sections/save', (ctx) => {
  const name = String(ctx.form.name || '').trim();
  const id = whole(ctx.form.id) || 0;
  if (!name || name.length > 40 || db.prepare('SELECT 1 FROM sections WHERE name = ? AND id <> ?').get(name, id)) return ctx.redirect('/admin/sections?error=name');
  if (id) db.prepare('UPDATE sections SET name = ? WHERE id = ?').run(name, id);
  else db.prepare('INSERT INTO sections (name, position) VALUES (?, (SELECT COALESCE(MAX(position), 0) + 1 FROM sections))').run(name);
  ctx.redirect('/admin/sections?done=saved');
});
post('/admin/sections/up', (ctx) => {
  tx(() => {
    const ids = menus.sections().map((s) => s.id);
    const at = ids.indexOf(whole(ctx.form.id));
    if (at > 0) [ids[at - 1], ids[at]] = [ids[at], ids[at - 1]];
    ids.forEach((id, i) => db.prepare('UPDATE sections SET position = ? WHERE id = ?').run(i + 1, id));
  });
  ctx.redirect('/admin/sections');
});
post('/admin/sections/delete', (ctx) => {
  const id = whole(ctx.form.id) || 0;
  if (db.prepare('SELECT 1 FROM dishes WHERE section_id = ?').get(id)) return ctx.redirect('/admin/sections?error=used');
  db.prepare('DELETE FROM sections WHERE id = ?').run(id);
  ctx.redirect('/admin/sections?done=deleted');
});
