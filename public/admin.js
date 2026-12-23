// New-order alerts, and pages that update by themselves. Without this script the pages simply reload.
const button = document.querySelector('[data-alerts]');
const live = document.querySelector('[data-live]');
const words = button.dataset;
const title = document.title;
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage is blocked: alerts still work on this page */ } };
let on = read('alerts') === 'on';
let last = Math.max(Number(read('lastOrder')) || 0, on ? 0 : Number(words.last));
let audio;

function ring() {
  if (!audio) return;
  audio.resume().catch(() => {});
  [0, 0.25, 0.5].forEach((wait, i) => {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const at = audio.currentTime + wait;
    tone.frequency.value = [660, 880, 990][i];
    volume.gain.setValueAtTime(0.25, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.24);
  });
}
function startSound() {
  audio ??= new AudioContext();
  audio.resume().then(show).catch(() => {});
}
// Browsers allow sound only after a click, so an open page may need one.
function show() {
  const silent = on && audio?.state !== 'running';
  button.textContent = !on ? words.textOff : silent ? words.textSilent : words.textOn;
  button.setAttribute('aria-pressed', String(on));
}
function alertNow() {
  ring();
  if ('Notification' in window && Notification.permission === 'granted') {
    const note = new Notification(words.textNew, { tag: 'new-order' });
    note.onclick = () => { window.focus(); location.href = '/admin/orders'; };
  }
}

async function check() {
  try {
    const res = await fetch('/admin/orders/latest', { redirect: 'error' });
    if (!res.ok) return;
    const { latest, waiting } = await res.json();
    document.title = waiting ? `(${waiting}) ${title}` : title;
    last = Math.max(last, Number(read('lastOrder')) || 0);
    if (latest > last) {
      last = latest;
      write('lastOrder', latest);
      if (on) alertNow();
      if (live) refresh();
    }
  } catch { /* offline for a moment: the next check tries again */ }
}

async function refresh() {
  if (live.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
  try {
    const res = await fetch(location.href);
    const page = new DOMParser().parseFromString(await res.text(), 'text/html');
    const fresh = page.querySelector('[data-live]');
    if (!fresh) return location.reload();
    const id = live.contains(document.activeElement) && document.activeElement.closest('[data-order]')?.dataset.order;
    live.replaceChildren(...fresh.childNodes);
    if (id) live.querySelector(`[data-order="${id}"] button`)?.focus({ preventScroll: true });
  } catch { /* the next refresh tries again */ }
}

button.hidden = false;
button.addEventListener('click', () => {
  startSound();
  if (on && button.textContent === words.textSilent) return ring();
  on = !on;
  write('alerts', on ? 'on' : 'off');
  if (on) {
    ring();
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  }
  show();
});
if (on) startSound();
write('lastOrder', Math.max(last, on ? 0 : Number(words.last)));
show();
check();
setInterval(check, 10000);
if (live) setInterval(refresh, Number(live.dataset.live) * 1000);
