// Sign up, log in and out, reset a forgotten password, and my details
const { db, tx } = require('../db');
const { get, post, logIn, logOut, safeNext } = require('../app');
const { hashPassword, checkPassword, newToken, hashToken } = require('../security');
const { sendMail } = require('../mailer');
const { cleanPhone } = require('../validate');
const { h, csrfField, field, notice, layout } = require('../views');
const { BASE_URL, MIN_PASSWORD, MAX_PASSWORD, LOGIN_MAX_FAILS, LOGIN_LOCK_MINUTES, RESET_LINK_MINUTES } = require('../config');

const MINUTE = 60 * 1000;
const PASSWORD_RULE = `Use at least ${MIN_PASSWORD} characters.`;
const cleanEmail = (value) => String(value || '').trim().toLowerCase();
const emailOk = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function passwordError(password) {
  if (password.length < MIN_PASSWORD) return `Your password is too short. ${PASSWORD_RULE}`;
  if (password.length > MAX_PASSWORD) return `Use ${MAX_PASSWORD} characters or fewer.`;
  return '';
}


/* ---------- Sign up ---------- */

function signupPage(ctx, values = {}, errors = {}) {
  const next = safeNext(values.next ?? ctx.query.next);
  return layout(ctx, 'Sign up', `<section class="card narrow">
    <h1>Create your account</h1>
    <form method="post" action="/signup" novalidate>
      ${csrfField(ctx)}
      <input type="hidden" name="next" value="${h(next)}">
      ${field({ label: 'Full name', name: 'name', value: values.name, error: errors.name, autocomplete: 'name' })}
      ${field({ label: 'Email', name: 'email', type: 'email', value: values.email, error: errors.email, autocomplete: 'email' })}
      ${field({ label: 'Phone', name: 'phone', type: 'tel', value: values.phone, error: errors.phone, autocomplete: 'tel', hint: 'The driver may call this number.' })}
      ${field({ label: 'Password', name: 'password', type: 'password', error: errors.password, autocomplete: 'new-password', hint: PASSWORD_RULE })}
      <button class="button" type="submit">Create account</button>
    </form>
    <p class="after">Already have an account? <a href="/login">Log in</a></p>
  </section>`);
}

get('/signup', (ctx) => (ctx.user ? ctx.redirect('/account') : ctx.html(signupPage(ctx))));

post('/signup', async (ctx) => {
  if (ctx.user) return ctx.redirect('/account');
  const name = String(ctx.form.name || '').trim();
  const email = cleanEmail(ctx.form.email);
  const phone = cleanPhone(ctx.form.phone);
  const password = String(ctx.form.password || '');
  const taken = 'This email is already registered. Log in instead.';

  const errors = {};
  if (!name) errors.name = 'Enter your name.';
  else if (name.length > 100) errors.name = 'Use 100 characters or fewer.';
  if (!emailOk(email)) errors.email = 'Enter an email address like name@example.com.';
  else if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) errors.email = taken;
  if (!phone) errors.phone = 'Enter a phone number with 7 to 15 digits.';
  if (passwordError(password)) errors.password = passwordError(password);
  if (Object.keys(errors).length) return ctx.html(signupPage(ctx, ctx.form, errors), 422);

  const hash = await hashPassword(password);
  // ON CONFLICT covers two sign-ups with the same email at the same moment.
  const result = db.prepare(`INSERT INTO users (name, email, phone, password_hash, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (email) DO NOTHING`).run(name, email, phone, hash, Date.now());
  if (!result.changes) return ctx.html(signupPage(ctx, ctx.form, { email: taken }), 422);
  logIn(ctx, result.lastInsertRowid);
  ctx.redirect(safeNext(ctx.form.next) || '/account?msg=welcome');
});

/* ---------- Log in and log out ---------- */

const NOTICES = {
  out: 'You are logged out.',
  reset: 'Your password is changed. Log in with the new one.',
  welcome: 'Your account is ready.',
  saved: 'Your details are saved.',
  password: 'Your password is changed. Your other devices are logged out.',
};

function loginPage(ctx, { email = '', next = '', error = '' } = {}) {
  const info = NOTICES[ctx.query.msg] || (next ? 'Log in to continue.' : '');
  return layout(ctx, 'Log in', `<section class="card narrow">
    <h1>Log in</h1>
    ${error ? notice(error, 'bad') : notice(info)}
    <form method="post" action="/login" novalidate>
      ${csrfField(ctx)}
      <input type="hidden" name="next" value="${h(next)}">
      ${field({ label: 'Email', name: 'email', type: 'email', value: email, autocomplete: 'email' })}
      ${field({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password' })}
      <button class="button" type="submit">Log in</button>
    </form>
    <p class="after"><a href="/forgot">Forgot your password?</a></p>
    <p>New here? <a href="/signup${next ? `?next=${encodeURIComponent(next)}` : ''}">Create an account</a></p>
  </section>`);
}

// Counts the attempt before checking the password, so many attempts at once can't pass the limit.
function startAttempt(email) {
  return tx(() => {
    const now = Date.now();
    const row = db.prepare('SELECT fails, locked_until FROM login_attempts WHERE email = ?').get(email);
    if (row && row.locked_until > now) return false;
    const fails = row && !row.locked_until ? row.fails + 1 : 1; // an ended pause starts a new count
    const lockedUntil = fails >= LOGIN_MAX_FAILS ? now + LOGIN_LOCK_MINUTES * MINUTE : 0;
    db.prepare(`INSERT INTO login_attempts (email, fails, locked_until) VALUES (?, ?, ?)
      ON CONFLICT (email) DO UPDATE SET fails = excluded.fails, locked_until = excluded.locked_until`).run(email, fails, lockedUntil);
    return true;
  });
}
const clearAttempts = (email) => db.prepare('DELETE FROM login_attempts WHERE email = ?').run(email);

// Checked when the email is unknown, so the reply takes the same time either way.
const dummyHash = hashPassword(newToken());

get('/login', (ctx) => (ctx.user ? ctx.redirect('/account') : ctx.html(loginPage(ctx, { next: safeNext(ctx.query.next) }))));

post('/login', async (ctx) => {
  if (ctx.user) return ctx.redirect('/account');
  const email = cleanEmail(ctx.form.email).slice(0, 254);
  const password = String(ctx.form.password || '').slice(0, MAX_PASSWORD + 1);
  const next = safeNext(ctx.form.next);
  if (!startAttempt(email)) {
    return ctx.html(loginPage(ctx, { email, next, error: `Too many failed attempts. Try again in ${LOGIN_LOCK_MINUTES} minutes.` }), 429);
  }
  const user = db.prepare('SELECT id, role, password_hash FROM users WHERE email = ?').get(email);
  const correct = await checkPassword(password, user ? user.password_hash : await dummyHash);
  if (!user || !correct) return ctx.html(loginPage(ctx, { email, next, error: 'Email or password is incorrect.' }), 401);
  clearAttempts(email);
  logIn(ctx, user.id);
  ctx.redirect(next || (user.role === 'admin' ? '/admin' : '/account'));
});

post('/logout', (ctx) => {
  logOut(ctx);
  ctx.redirect('/login?msg=out');
});

get('/account', (ctx) => {
  if (!ctx.user) return ctx.redirect('/login?next=%2Faccount');
  const { name, email, phone } = ctx.user;
  ctx.html(layout(ctx, 'My account', `<h1>Hello, ${h(name)}</h1>
    ${notice(['welcome', 'saved', 'password'].includes(ctx.query.msg) ? NOTICES[ctx.query.msg] : '')}
    <section class="card">
      <h2>Your details</h2>
      <dl class="details">
        <div><dt>Name</dt><dd>${h(name)}</dd></div>
        <div><dt>Email</dt><dd>${h(email)}</dd></div>
        <div><dt>Phone</dt><dd>${h(phone) || 'Not added'}</dd></div>
      </dl>
      <div class="actions after"><a href="/account/edit">Edit my details</a><a href="/account/password">Change my password</a></div>
    </section>
    <ul class="tiles after"><li><a href="/account/orders"><strong>My orders</strong><span>Follow or cancel an order</span></a></li>
      <li><a href="/account/addresses"><strong>My addresses</strong><span>Where we deliver</span></a></li></ul>`));
});

/* ---------- Manage my profile ---------- */

const editPage = (ctx, v, errors = {}) => layout(ctx, 'Edit my details', `<section class="card narrow"><p class="crumb"><a href="/account">My account</a></p>
    <h1>Edit my details</h1><form method="post" action="/account/edit" novalidate>${csrfField(ctx)}
    ${field({ label: 'Full name', name: 'name', value: v.name, error: errors.name, autocomplete: 'name' })}
    ${field({ label: 'Phone', name: 'phone', type: 'tel', value: v.phone, error: errors.phone, autocomplete: 'tel' })}
    <p class="hint">Orders you already placed keep their old name and phone.</p>
    <button class="button" type="submit">Save</button></form></section>`);

get('/account/edit', (ctx) => (ctx.user ? ctx.html(editPage(ctx, ctx.user)) : ctx.redirect('/login?next=%2Faccount%2Fedit')));
post('/account/edit', (ctx) => {
  if (!ctx.user) return ctx.redirect('/login?next=%2Faccount%2Fedit');
  const name = String(ctx.form.name || '').trim();
  const phone = cleanPhone(ctx.form.phone);
  const errors = {};
  if (!name) errors.name = 'Enter your name.';
  else if (name.length > 100) errors.name = 'Use 100 characters or fewer.';
  if (!phone) errors.phone = 'Enter a phone number with 7 to 15 digits.';
  if (Object.keys(errors).length) return ctx.html(editPage(ctx, ctx.form, errors), 422);
  db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone, ctx.user.id);
  ctx.redirect('/account?msg=saved');
});

const passwordPage = (ctx, errors = {}) => layout(ctx, 'Change my password', `<section class="card narrow"><p class="crumb"><a href="/account">My account</a></p>
    <h1>Change my password</h1><form method="post" action="/account/password" novalidate>${csrfField(ctx)}
    ${field({ label: 'Current password', name: 'current', type: 'password', error: errors.current, autocomplete: 'current-password' })}
    ${field({ label: 'New password', name: 'password', type: 'password', error: errors.password, autocomplete: 'new-password', hint: PASSWORD_RULE })}
    <p class="hint">This logs out your other devices.</p>
    <button class="button" type="submit">Change password</button></form></section>`);

get('/account/password', (ctx) => (ctx.user ? ctx.html(passwordPage(ctx)) : ctx.redirect('/login?next=%2Faccount%2Fpassword')));
post('/account/password', async (ctx) => {
  if (!ctx.user) return ctx.redirect('/login?next=%2Faccount%2Fpassword');
  const { id, email } = ctx.user;
  const password = String(ctx.form.password || '');
  if (passwordError(password)) return ctx.html(passwordPage(ctx, { password: passwordError(password) }), 422);
  // Wrong guesses count like failed logins, so an open device can't be used to guess the password.
  if (!startAttempt(email)) return ctx.html(passwordPage(ctx, { current: `Too many failed attempts. Try again in ${LOGIN_LOCK_MINUTES} minutes.` }), 429);
  const { password_hash: stored } = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id);
  if (!await checkPassword(String(ctx.form.current || '').slice(0, MAX_PASSWORD + 1), stored)) return ctx.html(passwordPage(ctx, { current: 'This is not your current password.' }), 422);
  const hash = await hashPassword(password);
  tx(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(id);
    clearAttempts(email);
  });
  logIn(ctx, id); // this device stays logged in
  ctx.redirect('/account?msg=password');
});

/* ---------- Reset a forgotten password ---------- */

get('/forgot', (ctx) => ctx.html(forgotPage(ctx)));

function forgotPage(ctx, { email = '', error = '' } = {}) {
  return layout(ctx, 'Reset your password', `<section class="card narrow">
    <h1>Reset your password</h1>
    <p>Enter your email and we'll send you a link to choose a new password.</p>
    <form method="post" action="/forgot" novalidate>
      ${csrfField(ctx)}
      ${field({ label: 'Email', name: 'email', type: 'email', value: email, error, autocomplete: 'email' })}
      <button class="button" type="submit">Send reset link</button>
    </form>
    <p class="after"><a href="/login">Back to log in</a></p>
  </section>`);
}

post('/forgot', (ctx) => {
  const email = cleanEmail(ctx.form.email);
  if (!emailOk(email)) return ctx.html(forgotPage(ctx, { email: ctx.form.email, error: 'Enter an email address like name@example.com.' }), 422);
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
  if (user) {
    const token = newToken();
    db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(hashToken(token), user.id, Date.now() + RESET_LINK_MINUTES * MINUTE);
    sendMail({
      lang: ctx.lang,
      to: user.email,
      subject: 'Reset your password',
      text: `Open this link to choose a new password. It works once and expires in 1 hour.\n\n${BASE_URL}/reset?token=${token}\n\nIf you didn't ask for this, you can ignore this email.`,
    });
  }
  // The same page is shown whether or not the email is registered.
  ctx.html(layout(ctx, 'Check your email', `<section class="card narrow">
    <h1>Check your email</h1>
    <p>If an account uses this email, we've sent a link to reset the password. It works for 1 hour.</p>
    <p><a href="/login">Back to log in</a></p>
  </section>`));
});

const findReset = (token) => db.prepare('SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?')
  .get(hashToken(String(token || '')), Date.now());

const expiredPage = (ctx) => ctx.html(layout(ctx, 'Link expired', `<section class="card narrow">
    <h1>Link expired</h1>
    <p>This link is too old or was already used.</p>
    <a class="button" href="/forgot">Send a new link</a>
  </section>`), 410);

const resetPage = (ctx, token, error) => layout(ctx, 'Choose a new password', `<section class="card narrow">
    <h1>Choose a new password</h1>
    <form method="post" action="/reset" novalidate>
      ${csrfField(ctx)}
      <input type="hidden" name="token" value="${h(token)}">
      ${field({ label: 'New password', name: 'password', type: 'password', error, autocomplete: 'new-password', hint: PASSWORD_RULE })}
      <button class="button" type="submit">Save password</button>
    </form>
  </section>`);

get('/reset', (ctx) => (findReset(ctx.query.token) ? ctx.html(resetPage(ctx, ctx.query.token)) : expiredPage(ctx)));

post('/reset', async (ctx) => {
  const { token } = ctx.form;
  const password = String(ctx.form.password || '');
  if (!findReset(token)) return expiredPage(ctx);
  const error = passwordError(password);
  if (error) return ctx.html(resetPage(ctx, token, error), 422);
  const hash = await hashPassword(password);
  const done = tx(() => {
    const reset = findReset(token); // checked again: the link must work only once
    if (!reset) return false;
    const { email } = db.prepare('SELECT email FROM users WHERE id = ?').get(reset.user_id);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, reset.user_id);
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(reset.user_id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(reset.user_id);
    clearAttempts(email);
    return true;
  });
  if (!done) return expiredPage(ctx);
  ctx.redirect('/login?msg=reset');
});
