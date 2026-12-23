// The restaurant's details, delivery rules and opening hours. The admin changes them under Restaurant.
const { db } = require('./db');

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DEFAULTS = {
  name: 'My Restaurant', about: 'Fresh food, cooked when you order and brought to your door.', phone: '', address: '', area: '', areas: [], alertEmail: '',
  fee: 300, minimum: 1000, minutes: '30 to 45', paused: false,
  hours: DAYS.map(() => ['10:00', '23:00']), // null on a closed day. The same time twice means all day.
};

const restaurant = () => ({ ...DEFAULTS, ...JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'restaurant'").get()?.value || '{}') });
const save = (changes) => db.prepare("INSERT INTO settings (key, value) VALUES ('restaurant', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ ...restaurant(), ...changes }));

// An empty list means every address is accepted.
const delivers = (area, { areas } = restaurant()) => !areas.length || areas.some((a) => a.toLowerCase() === String(area || '').trim().toLowerCase());
const where = (r) => r.area || r.areas.join(', ');

const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// { open, text }. Hours like 18:00 to 02:00 run into the next day.
function openState(now = new Date(), r = restaurant()) {
  if (r.paused) return { open: false, text: 'We are not taking orders right now' };
  const day = now.getDay();
  const at = now.getHours() * 60 + now.getMinutes();
  const slot = (d) => r.hours[(d + 7) % 7]?.map(minutesOf);
  const today = slot(day);
  const last = slot(day - 1);
  const until = (d) => `Open until ${r.hours[(d + 7) % 7][1]}`;
  if (last && last[1] < last[0] && at < last[1]) return { open: true, text: until(day - 1) };
  if (today) {
    const [from, to] = today;
    if (from === to) return { open: true, text: 'Open all day' };
    if (at >= from && (to < from || at < to)) return { open: true, text: until(day) };
  }
  for (let i = 0; i <= 7; i++) {
    const next = slot(day + i);
    if (!next || (i === 0 && at >= next[0])) continue;
    return { open: false, text: `Closed now. Opens ${i === 0 ? 'today' : i === 1 ? 'tomorrow' : DAYS[(day + i) % 7]} at ${r.hours[(day + i) % 7][0]}` };
  }
  return { open: false, text: 'Closed' };
}

module.exports = { DAYS, restaurant, save, openState, delivers, where };
