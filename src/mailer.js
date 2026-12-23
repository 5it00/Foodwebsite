// Sends emails through the mail server in data/email.json. Without that file, or when sending fails,
// each email is saved as a text file in data/outbox. A failed email never stops an order.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const smtp = require('./smtp');
const { restaurant } = require('./restaurant');
const { translateMail } = require('./arabic');
const { DATA_DIR, OUTBOX_DIR } = require('./config');

const FILE = path.join(DATA_DIR, 'email.json');
const RETRY = process.env.MAIL_RETRY ? process.env.MAIL_RETRY.split(',').map(Number) : [30 * 1000, 5 * 60 * 1000];

// The settings, null when there is no file, or { error } when the file can't be used
function settings() {
  if (!fs.existsSync(FILE)) return null;
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
    return s.host && s.from ? s : { error: 'data/email.json needs at least "host" and "from".' };
  } catch { return { error: 'data/email.json is not written correctly.' }; }
}

function save({ to, subject, text }, note = '') {
  try {
    fs.mkdirSync(OUTBOX_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.writeFileSync(path.join(OUTBOX_DIR, `${stamp}-${crypto.randomBytes(3).toString('hex')}.txt`), `${note && `Not sent: ${note}\n`}To: ${to}\nSubject: ${subject}\n\n${text}\n`);
    return true;
  } catch (e) {
    console.error('Email could not be saved:', e.message);
    return false;
  }
}
const deliver = (s, mail) => smtp.send(s, { ...mail, from: s.from, fromName: restaurant().name });

async function tryAll(mail) {
  for (let i = 0; ; i++) {
    const s = settings();
    try {
      if (!s || s.error) throw new Error(s?.error || 'no mail server');
      return await deliver(s, mail);
    } catch (e) {
      console.error(`Email not sent (try ${i + 1}):`, e.message);
      if (i >= RETRY.length) return save(mail, e.message);
      await new Promise((resolve) => setTimeout(resolve, RETRY[i]).unref());
    }
  }
}

// lang: 'ar' sends the email in Arabic.
function sendMail({ to, subject, text, lang = 'en' }) {
  const mail = lang === 'ar' ? { to, subject: translateMail(subject), text: translateMail(text) } : { to, subject, text };
  const s = settings();
  if (!s) return save(mail);
  if (s.error) { console.error('Email:', s.error); return save(mail, s.error); }
  tryAll(mail);
  return true;
}

module.exports = { settings, sendMail, deliver };
