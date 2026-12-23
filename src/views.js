const { CURRENCY } = require('./config');
const { restaurant, openState } = require('./restaurant');

const money = (cents) => `${cents < 0 ? '-' : ''}${CURRENCY}${(Math.abs(cents) / 100).toFixed(2)}`;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const h = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const csrfField = (ctx) => `<input type="hidden" name="_csrf" value="${h(ctx.csrf)}">`;

function field({ label, name, type = 'text', value = '', error, hint, autocomplete, required = true }) {
  const describedBy = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(' ');
  return `<div class="field${error ? ' has-error' : ''}">
    <label for="${name}">${h(label)}</label>
    <input id="${name}" name="${name}" type="${type}" value="${type === 'password' ? '' : h(value)}"
      ${autocomplete ? `autocomplete="${autocomplete}"` : ''} ${required ? 'required' : ''}
      ${describedBy ? `aria-describedby="${describedBy}"` : ''} ${error ? 'aria-invalid="true"' : ''}>
    ${hint ? `<p class="hint" id="${name}-hint">${h(hint)}</p>` : ''}
    ${error ? `<p class="error" id="${name}-error">${h(error)}</p>` : ''}
  </div>`;
}

const area = ({ label, name, value = '', error, hint, rows = 3 }) => `<div class="field${error ? ' has-error' : ''}"><label for="${name}">${h(label)}</label>
  <textarea id="${name}" name="${name}" rows="${rows}" ${error ? `aria-invalid="true" aria-describedby="${name}-error"` : ''}>${h(value)}</textarea>
  ${hint ? `<p class="hint">${h(hint)}</p>` : ''}${error ? `<p class="error" id="${name}-error">${h(error)}</p>` : ''}</div>`;
const priceText = (cents) => (cents ? (cents / 100).toFixed(2) : cents === 0 ? '0' : '');

const notice = (text, kind = 'ok') => (text ? `<p class="notice ${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${h(text)}</p>` : '');

// refresh: seconds until the page loads again, for pages that follow an order. A page with its own script updates itself.
function layout(ctx, title, body, { refresh = 0, script = '' } = {}) {
  const r = restaurant();
  const state = openState();
  const { user } = ctx;
  const links = user
    ? `${user.role === 'admin' ? '<a href="/admin">Admin</a>' : ''}<a href="/account">My account</a>
       <form method="post" action="/logout">${csrfField(ctx)}<button class="link" type="submit">Log out</button></form>`
    : '<a href="/login">Log in</a><a class="button small" href="/signup">Sign up</a>';
  const n = ctx.cartCount ? ctx.cartCount() : 0;
  const other = ctx.lang === 'ar' ? ['en', 'English'] : ['ar', 'العربية'];
  const switchLink = `<a href="${h(`/language?${new URLSearchParams({ to: other[0], back: ctx.here || '/' })}`)}" lang="${other[0]}" translate="no">${other[1]}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${refresh ? (script ? `<noscript><meta http-equiv="refresh" content="${refresh}"></noscript>\n` : `<meta http-equiv="refresh" content="${refresh}">\n`) : ''}<title>${h(title)} · ${h(r.name)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
<script src="/shop.js" defer></script>${script ? `\n<script src="${script}" defer></script>` : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
  <a class="logo" href="/">${h(r.name)}</a>
  <form class="search" action="/menu" method="get" role="search">
    <input type="search" name="q" aria-label="Search the menu" placeholder="Search the menu" value="${h(ctx.url?.pathname === '/menu' ? ctx.query.q : '')}">
    <button class="button small" type="submit">Search</button>
  </form>
  <nav aria-label="Your account">${switchLink}${links}<a class="cart-link" href="/cart">Cart<span class="count">${n}</span></a></nav>
</div>
<div class="state${state.open ? '' : ' closed'}"><div class="wrap"><span>${h(state.text)}</span><span>Delivery ${r.fee ? money(r.fee) : 'free'}, about ${h(r.minutes)} minutes</span></div></div></header>
<main id="main" class="wrap">
${body}
</main>
<footer><div class="wrap"><strong>${h(r.name)}</strong>${r.address ? `<span>${h(r.address)}</span>` : ''}${r.phone ? `<a href="tel:${h(r.phone)}">${h(r.phone)}</a>` : ''}<a href="/about">Opening hours and delivery</a><a href="/policy/delivery">Delivery</a><a href="/policy/cancellation">Cancellation</a><a href="/policy/privacy">Privacy</a><a href="/policy/terms">Terms</a></div></footer>
</body>
</html>`;
}

const messagePage = (ctx, title, text, action = '<a class="button" href="/">Go to the home page</a>') =>
  layout(ctx, title, `<section class="card narrow"><h1>${h(title)}</h1><p>${h(text)}</p>${action}</section>`);

module.exports = { h, money, csrfField, field, area, priceText, notice, layout, messagePage };
