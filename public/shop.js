// Small helpers. Every page also works without them.
document.documentElement.classList.add('js');
document.addEventListener('change', (event) => {
  const form = event.target.closest('form[data-auto]');
  if (form) form.requestSubmit();
});
document.addEventListener('submit', (event) => {
  const button = event.target.querySelector('button[data-once]');
  if (button) setTimeout(() => { button.disabled = true; });
});
window.addEventListener('pageshow', () => document.querySelectorAll('button[data-once]').forEach((b) => { b.disabled = false; }));

// Makes large photos smaller before they are sent, so uploads and pages stay fast.
async function shrink(file) {
  if (file.size < 400000) return file;
  try {
    const photo = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(photo.width, photo.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(photo.width * scale), height: Math.round(photo.height * scale) });
    const paint = canvas.getContext('2d');
    paint.fillStyle = '#fff';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
document.addEventListener('change', async (event) => {
  const input = event.target;
  if (!input.matches('input[type="file"][data-shrink]')) return;
  const button = input.form.querySelector('button[type="submit"]');
  button.disabled = true;
  const smaller = new DataTransfer();
  for (const file of input.files) smaller.items.add(await shrink(file));
  input.files = smaller.files;
  button.disabled = false;
});
