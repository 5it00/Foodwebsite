// Turns finished English pages and emails into Arabic. The English text is the key, so pages are written once.
// Words come from the restaurant (table "words") first, then from src/arabic-words.js.
// Text inside an element with translate="no", and what people typed into forms, is never changed.
const { db } = require('./db');
const { WORDS, PATTERNS } = require('./arabic-words');
const { CURRENCY, CURRENCY_ARABIC } = require('./config');

const known = new Map(Object.entries(WORDS).map(([en, ar]) => [en.replace('$', () => CURRENCY.trim()).toLowerCase(), ar.replace('$', () => CURRENCY_ARABIC || CURRENCY.trim())]));
let own = null;
const ownWords = () => (own ??= new Map(db.prepare('SELECT en, ar FROM words').all().map((w) => [w.en.toLowerCase(), w.ar])));

// An empty Arabic text removes the restaurant's own word.
function saveWord(en, ar) {
  if (ar && ar !== known.get(en.toLowerCase())) db.prepare('INSERT INTO words (en, ar) VALUES (?, ?) ON CONFLICT (en) DO UPDATE SET ar = excluded.ar').run(en, ar);
  else db.prepare('DELETE FROM words WHERE en = ?').run(en);
  own = null;
}
const exact = (text) => ownWords().get(text.toLowerCase()) ?? known.get(text.toLowerCase());

// Amounts: "EGP 12.50" becomes "12.50 ج.م". A $ stays before its number, with an invisible left-to-right mark.
const AMOUNT = new RegExp(`\u200e?(-?)${CURRENCY.replace(/\W/g, '\\$&')}(\\d[\\d.]*\\d|\\d)`, 'g');
const word = (text) => {
  const arabic = find(text);
  if (CURRENCY_ARABIC) return arabic.replace(AMOUNT, (_, minus, n) => `${minus && '\u200e-'}${n} ${CURRENCY_ARABIC}`);
  return arabic === text ? text : arabic.replace(AMOUNT, (_, minus, n) => `\u200e${minus}${CURRENCY}${n}`);
};
// Returns the same text when there is no translation.
function find(text) {
  const found = exact(text);
  if (found !== undefined) return found;
  for (const [pattern, make] of PATTERNS) {
    const m = pattern.exec(text);
    if (m) return typeof make === 'function' ? make(m, word) : make.replace(/\$(\d)/g, (_, n) => word(m[n] ?? ''));
  }
  const parts = text.split(', ');
  if (parts.length > 1 && parts.every((p) => exact(p) !== undefined)) return parts.map(exact).join('، ');
  return text;
}

const PLAIN = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (text) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => PLAIN[e]);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const encode = (text) => text.replace(/[&<>"']/g, (c) => ESC[c]);

// Escaped text in, escaped text out. Spaces around it are kept.
function translate(raw) {
  const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
  if (!/[A-Za-z]/.test(middle)) return raw;
  const text = decode(middle.replace(/\s+/g, ' '));
  const arabic = word(text);
  return arabic === text ? raw : before + encode(arabic) + after;
}

const PIECES = /<(textarea|script|style)\b[^>]*>[\s\S]*?<\/\1>|<\w+\b[^>]*\stranslate="no"[^>]*>[^<]*|<[^>]*>|[^<]+/g;
const attributes = (tag) => tag.replace(/ (placeholder|aria-label|alt|data-text-\w+)="([^"]*)"/g, (_, name, value) => ` ${name}="${translate(value)}"`);
function translatePage(html) {
  return html.replace(PIECES, (piece, whole) => (piece[0] !== '<' ? translate(piece) : whole ? piece : piece.endsWith('>') ? attributes(piece) : piece))
    .replace('<html lang="en">', '<html lang="ar" dir="rtl">');
}
const translateMail = (text) => text.split('\n').map(word).join('\n');

module.exports = { word, exact, saveWord, translatePage, translateMail };
