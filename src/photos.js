// Uploaded photos. Files are checked by content, and hidden data (such as where a phone took the photo) is removed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db } = require('./db');
const { PHOTO_DIR } = require('./config');

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// The rotation (1 to 8) saved by the camera. It is the only camera data we keep.
function orientationOf(exif) {
  const tiff = exif.subarray(6);
  const little = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (at) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  const start = u32(4);
  for (let i = 0; i < u16(start); i++) {
    const at = start + 2 + i * 12;
    if (u16(at) === 0x0112) return u16(at + 8);
  }
  return 1;
}

function cleanJpeg(b) {
  const out = [];
  let orientation = 1;
  let at = 2;
  for (;;) {
    if (b[at] !== 0xff) throw new Error('Bad JPEG');
    while (b[at + 1] === 0xff) at++;
    const marker = b[at + 1];
    if (marker === 0xd9) break; // anything after the end (such as a motion video) is dropped
    const end = at + 2 + b.readUInt16BE(at + 2);
    if (end > b.length) throw new Error('Bad JPEG');
    const body = b.subarray(at + 4, end);
    const isExif = marker === 0xe1 && body.toString('latin1', 0, 6) === 'Exif\0\0';
    if (isExif) { try { orientation = orientationOf(body); } catch { /* unreadable camera data: no rotation */ } }
    const keep = marker < 0xe0 || marker === 0xe0 || marker === 0xee || (marker === 0xe2 && body.toString('latin1', 0, 11) === 'ICC_PROFILE');
    if (keep && marker !== 0xfe) out.push(b.subarray(at, end));
    at = end;
    if (marker === 0xda) {
      while (at < b.length - 1 && !(b[at] === 0xff && b[at + 1] !== 0 && !(b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7))) at++;
      out.push(b.subarray(end, at));
      if (at >= b.length - 1) throw new Error('Bad JPEG');
    }
  }
  const rotate = orientation > 1 && orientation <= 8
    ? [Buffer.from([0xff, 0xe1, 0, 34, ...Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0', 'latin1'), orientation, 0, 0, 0, 0, 0, 0])] : [];
  return Buffer.concat([b.subarray(0, 2), ...rotate, ...out, Buffer.from([0xff, 0xd9])]);
}

function cleanPng(b) {
  const out = [b.subarray(0, 8)];
  for (let at = 8; ;) {
    const type = b.toString('latin1', at + 4, at + 8);
    const end = at + 12 + b.readUInt32BE(at);
    if (end > b.length) throw new Error('Bad PNG');
    if (!['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)) out.push(b.subarray(at, end));
    if (type === 'IEND') return Buffer.concat(out);
    at = end;
  }
}

function cleanWebp(b) {
  const out = [];
  const stop = Math.min(b.length, 8 + b.readUInt32LE(4));
  for (let at = 12; at < stop;) {
    const type = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    if (end > b.length) throw new Error('Bad WebP');
    const chunk = Buffer.from(b.subarray(at, end));
    if (type === 'VP8X') chunk[8] &= ~0x0c;
    if (type !== 'EXIF' && type !== 'XMP ') out.push(chunk);
    at = end;
  }
  if (!out.length) throw new Error('Bad WebP');
  const body = Buffer.concat(out);
  const head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}

// Returns { ext, data }, or null when it isn't a JPEG, PNG or WebP picture.
function clean(b) {
  try {
    if (b.length > 100 && b[0] === 0xff && b[1] === 0xd8) return { ext: 'jpg', data: cleanJpeg(b) };
    if (b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n') return { ext: 'png', data: cleanPng(b) };
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { ext: 'webp', data: cleanWebp(b) };
  } catch { /* damaged file */ }
  return null;
}

function save({ ext, data }) {
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const file = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(PHOTO_DIR, file), data);
  return file;
}

// Old orders keep their pictures.
function remove(file) {
  if (file && !db.prepare('SELECT 1 FROM order_items WHERE image = ?').get(`/photos/${file}`)) fs.rmSync(path.join(PHOTO_DIR, file), { force: true });
}

function serve(pathname, res) {
  const match = /^\/photos\/([0-9a-f]{32}\.(jpg|png|webp))$/.exec(pathname);
  const file = match && path.join(PHOTO_DIR, match[1]);
  if (!file || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'Content-Type': TYPES[match[2]], 'Cache-Control': 'public, max-age=31536000, immutable' });
  res.end(fs.readFileSync(file));
  return true;
}

// A dish's photo, the sample drawing, or a placeholder.
const picture = (dish) => (dish.photo ? `/photos/${dish.photo}` : dish.drawing ? `/img/${dish.drawing}.svg` : '/no-photo.svg');

module.exports = { clean, save, remove, serve, picture };
