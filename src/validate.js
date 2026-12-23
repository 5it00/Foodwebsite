// Accepts numbers from any country: 7 to 15 digits, with spaces, dashes, brackets or a leading +.
function cleanPhone(value) {
  const digits = String(value || '').trim().replace(/[\s().-]/g, '');
  return /^\+?\d{7,15}$/.test(digits) ? digits : '';
}
const whole = (value) => (/^\d{1,9}$/.test(value || '') ? Number(value) : null);
const cents = (value) => (/^\d{1,6}(\.\d{1,2})?$/.test((value || '').trim()) ? Math.round(Number(value) * 100) : null);
// For LIKE ... ESCAPE '\\'
const like = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;
module.exports = { like, cleanPhone, whole, cents };
