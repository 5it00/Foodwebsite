// Choose Arabic or English. The choice is kept in a cookie, and the page and the cart stay the same.
const { get, safeNext } = require('../app');
const { BASE_URL } = require('../config');

get('/language', (ctx) => {
  const lang = ctx.query.to === 'ar' ? 'ar' : 'en';
  ctx.res.appendHeader('Set-Cookie', `lang=${lang}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 24 * 60 * 60}${BASE_URL.startsWith('https://') ? '; Secure' : ''}`);
  ctx.redirect(safeNext(ctx.query.back) || '/');
});
