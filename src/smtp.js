// Sends one email through a mail server (SMTP), always over an encrypted connection.
const net = require('node:net');
const tls = require('node:tls');
const crypto = require('node:crypto');

const WAIT = 20000;
const LOCAL = ['localhost', '127.0.0.1', '::1'];
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');

// Header text in any language: short pieces that never split a character
function word(text) {
  const clean = String(text).replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(clean) && !clean.includes('=?')) return clean;
  const parts = [''];
  for (const c of clean) {
    if (Buffer.byteLength(parts.at(-1) + c) > 42) parts.push('');
    parts[parts.length - 1] += c;
  }
  return parts.map((p) => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ');
}
const address = (value) => {
  if (!/^[^\s<>@,;"]+@[^\s<>@,;"]+$/.test(value || '')) throw new Error('This is not an email address');
  return value;
};

// Reads the server's replies one at a time.
function talk(socket) {
  let text = '';
  const replies = [];
  const waiting = [];
  let failed = null;
  const fail = (e) => { failed ??= e; for (const w of waiting.splice(0)) w.reject(failed); };
  const onData = (data) => {
    text += data.toString('utf8');
    for (let m; (m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\n/.exec(text)); text = text.slice(m[0].length)) {
      const reply = { code: Number(m[1]), text: m[0].trim() };
      if (waiting.length) waiting.shift().resolve(reply); else replies.push(reply);
    }
  };
  const onClose = () => fail(new Error('The mail server closed the connection'));
  socket.on('data', onData).on('error', fail).on('close', onClose);
  socket.setTimeout(WAIT, () => { fail(new Error('The mail server did not answer')); socket.destroy(); });
  const reply = () => (replies.length ? Promise.resolve(replies.shift()) : failed ? Promise.reject(failed) : new Promise((resolve, reject) => waiting.push({ resolve, reject })));
  return {
    // step: what we were doing, for the error text. Never includes the password.
    async expect(codes, step) {
      const r = await reply();
      if (!codes.includes(r.code)) throw new Error(`${step}: ${r.text.slice(0, 200)}`);
      return r;
    },
    say(line, codes, step) { socket.write(`${line}\r\n`); return this.expect(codes, step); },
    stop() { socket.off('data', onData).off('close', onClose).off('error', fail); socket.setTimeout(0); },
  };
}

async function send(server, { from, fromName, to, subject, text }) {
  const { host, port = 587, user, password } = server;
  const sender = address(from);
  const receiver = address(to);
  const direct = Number(port) === 465;
  const servername = net.isIP(host) ? undefined : host;
  let socket = direct ? tls.connect({ host, port: 465, servername }) : net.connect({ host, port: Number(port) });
  try {
    let line = talk(socket);
    const hello = () => line.say(`EHLO ${sender.split('@')[1]}`, [250], 'Greeting');
    await line.expect([220], 'Connecting');
    let can = (await hello()).text;
    if (!direct && /STARTTLS/i.test(can)) {
      await line.say('STARTTLS', [220], 'Encryption');
      line.stop();
      const plain = socket;
      plain.on('error', () => {});
      socket = tls.connect({ socket: plain, servername });
      line = talk(socket);
      await new Promise((resolve, reject) => socket.once('secureConnect', resolve).once('error', reject));
      can = (await hello()).text;
    } else if (!direct && !LOCAL.includes(host)) throw new Error('The mail server does not offer an encrypted connection');
    if (user) {
      if (/AUTH[ =][^\r\n]*PLAIN/i.test(can)) await line.say(`AUTH PLAIN ${b64(`\0${user}\0${password}`)}`, [235], 'Login');
      else {
        await line.say('AUTH LOGIN', [334], 'Login');
        await line.say(b64(user), [334], 'Login');
        await line.say(b64(password), [235], 'Login');
      }
    }
    await line.say(`MAIL FROM:<${sender}>`, [250], 'Sender');
    await line.say(`RCPT TO:<${receiver}>`, [250, 251], 'Receiver');
    await line.say('DATA', [354], 'Message');
    const head = [`From: ${word(fromName || sender)} <${sender}>`, `To: <${receiver}>`, `Subject: ${word(subject)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
      `Message-ID: <${crypto.randomUUID()}@${sender.split('@')[1]}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64'];
    await line.say(`${head.join('\r\n')}\r\n\r\n${b64(text).replace(/.{76}/g, '$&\r\n')}\r\n.`, [250], 'Message');
    socket.write('QUIT\r\n');
  } finally { socket.end(); setTimeout(() => socket.destroy(), 1000).unref(); }
}

module.exports = { send };
