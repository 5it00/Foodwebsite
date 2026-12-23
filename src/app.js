const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const { BASE_URL, PUBLIC_DIR, SESSION_DAYS, MAX_UPLOAD } = require('./config');
const { newToken, hashToken, csrfFor, csrfOk } = require('./security');
const { messagePage } = require('./views');
const cart = require('./cart');
const { draw } = require('./drawings');
const { translatePage } = require('./arabic');
const photos = require('./photos');
const paytabs = require('./paytabs');

const DAY = 24 * 60 * 60 * 1000;
const MAX_BODY = 64 * 1024;
const TYPES = { '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.js': 'text/javascript; charset=utf-8' };
const SECURE = BASE_URL.startsWith('https://') ? '; Secure' : '';

const routes = new Map();
const get = (url, fn) => routes.set(`GET ${url}`, fn);
// { outside: true } is for the payment company: no login, no cookies and no form protection, so such a route must not trust what it gets.
// { files: true } lets the form carry photos, for logged-in people only.
const post = (url, fn, { files = false, outside = false } = {}) => routes.set(`POST ${url}`, Object.assign(fn, { files, outside }));

// Reads a form that carries files: { form, files: [{ name, data }] }
function readParts(body, boundary) {
  const form = {};
  const files = [];
  const mark = Buffer.from(`\r\n--${boundary}`);
  const all = Buffer.concat([Buffer.from('\r\n'), body]);
  let at = all.indexOf(mark);
  while (at !== -1) {
    const next = all.indexOf(mark, at + mark.length);
    const headEnd = all.indexOf('\r\n\r\n', at + mark.length);
    if (next === -1 || headEnd === -1 || headEnd > next) break;
    const head = all.toString('utf8', at + mark.length, headEnd);
    const data = all.subarray(headEnd + 4, next);
    const name = /[; ]name="([^"]*)"/i.exec(head)?.[1];
    if (name && /[; ]filename=/i.test(head)) { if (data.length) files.push({ name, data }); } else if (name) form[name] = data.toString('utf8');
    at = next;
  }
  return { form, files };
}

function readForm(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= max) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > max) return reject(Object.assign(new Error('Form too large'), { status: 413 }));
      const body = Buffer.concat(chunks);
      if (/^application\/json/i.test(req.headers['content-type'] || '')) {
        try { return resolve({ form: {}, files: [], data: JSON.parse(body.toString('utf8')) }); } catch { return resolve({ form: {}, files: [], data: null }); }
      }
      const boundary = /^multipart\/form-data;.*boundary="?([^";]{1,100})/i.exec(req.headers['content-type'] || '')?.[1];
      resolve(boundary ? readParts(body, boundary) : { form: Object.fromEntries(new URLSearchParams(body.toString('utf8'))), files: [] });
    });
    req.on('error', reject);
  });
}

function setSid(ctx, sid) {
  ctx.sid = sid;
  ctx.csrf = csrfFor(sid);
  ctx.res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${(SESSION_DAYS * DAY) / 1000}${SECURE}`);
}

// A new session id at every login, so an old id can never become a logged-in one.
function logIn(ctx, userId) {
  const guest = cart.ownerOf({ sid: ctx.sid });
  const sid = newToken();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(hashToken(sid), userId, Date.now() + SESSION_DAYS * DAY);
  cart.merge(guest, `u:${userId}`);
  setSid(ctx, sid);
}

function logOut(ctx) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(ctx.sid));
  setSid(ctx, newToken());
}

// Only paths inside this site are allowed after login.
function safeNext(next) {
  try {
    const url = new URL(String(next || ''), 'http://site.invalid');
    if (url.origin === 'http://site.invalid' && String(next).startsWith('/') && !url.pathname.startsWith('//')) return url.pathname + url.search;
  } catch { /* not a valid address */ }
  return '';
}

function serveFile(pathname, res) {
  const picture = /^\/img\/([a-z-]+)\.svg$/.exec(pathname);
  const svg = picture && draw(picture[1]);
  if (svg) {
    res.writeHead(200, { 'Content-Type': TYPES['.svg'], 'Cache-Control': 'public, max-age=3600' });
    res.end(svg);
    return true;
  }
  if (photos.serve(pathname, res)) return true;
  const type = TYPES[path.extname(pathname)];
  if (!type || !/^\/[a-z0-9-]+\.[a-z]+$/.test(pathname)) return false;
  const file = path.join(PUBLIC_DIR, pathname);
  if (!fs.existsSync(file)) return false;
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(file));
  return true;
}

// The checkout form leads to the payment page, so the content policy must allow that address.
const payPage = () => { const s = paytabs.settings(); return s?.url ? ` ${s.url}` : ''; };

async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy',
    `default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'self'${payPage()}; base-uri 'none'; frame-ancestors 'none'`);

  const ctx = { req, res, user: null, lang: /(?:^|;\s*)lang=ar(?:;|$)/.test(req.headers.cookie || '') ? 'ar' : 'en' };
  ctx.html = (body, status = 200) => {
    // no-store: after logging out, the Back button must not show account pages.
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(ctx.lang === 'ar' ? translatePage(body) : body);
  };
  ctx.json = (value) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
  ctx.redirect = (to) => { res.writeHead(303, { Location: to }); res.end(); };

  try {
    const url = new URL(req.url, 'http://site.invalid');
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (method === 'GET' && serveFile(url.pathname, res)) return;

    // "/dish/12" uses the route "/dish/:id".
    const numbered = /^(.*\/)([1-9]\d{0,8})$/.exec(url.pathname);
    if (numbered) ctx.id = Number(numbered[2]);
    const route = routes.get(`${method} ${numbered ? `${numbered[1]}:id` : url.pathname}`);
    if (route?.outside) {
      Object.assign(ctx, await readForm(req, MAX_BODY));
      return await route(ctx);
    }

    const cookie = /(?:^|;\s*)sid=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || '');
    if (cookie) {
      ctx.sid = cookie[1];
      ctx.csrf = csrfFor(ctx.sid);
      ctx.user = db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.role FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?`).get(hashToken(ctx.sid), Date.now()) || null;
    } else {
      setSid(ctx, newToken());
    }
    ctx.url = url;
    ctx.query = Object.fromEntries(url.searchParams);
    // Where to return after changing the language: this page, or the home page when it only answers forms
    ctx.here = method === 'GET' || routes.has(`GET ${url.pathname}`) ? url.pathname + url.search : '/';

    ctx.owner = cart.ownerOf(ctx);
    ctx.cartCount = () => cart.count(ctx.owner);

    // Every address under /admin is checked here, including ones added later.
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
      if (!ctx.user) return ctx.redirect(`/login?next=${encodeURIComponent(method === 'GET' ? url.pathname + url.search : '/admin')}`);
      if (ctx.user.role !== 'admin') return ctx.html(messagePage(ctx, 'Staff only', 'Your account can\'t open this page.'), 403);
    }

    if (method === 'POST') {
      Object.assign(ctx, await readForm(req, route?.files && ctx.user ? MAX_UPLOAD : MAX_BODY));
      if (!csrfOk(ctx.sid, ctx.form._csrf)) {
        return ctx.html(messagePage(ctx, 'Please try again', 'This form is out of date. Go back, reload the page and send it again.'), 403);
      }
    }

    if (!route) return ctx.html(messagePage(ctx, 'Page not found', 'This page doesn\'t exist or has moved.'), 404);
    await route(ctx);
  } catch (e) {
    if (!e.status) console.error(e);
    if (res.headersSent) return res.end();
    ctx.csrf ??= '';
    ctx.html(e.status === 413 ? messagePage(ctx, 'That was too large', 'Go back and send fewer or smaller files.') : messagePage(ctx, 'Something went wrong', 'Please go back and try again.'), e.status || 500);
  }
}

module.exports = { get, post, logIn, logOut, safeNext, createServer: () => http.createServer(handle) };
