// Phone numbers: one stored format, private to the member and the admins.
// Indian mobiles can be typed any common way (98765 43210, 098765 43210, 91 98765 43210, +91-98765-43210)
// and are stored as +919876543210. Other countries need the + and country code (8 to 15 digits).

/** The number in stored form, or null if it isn't a valid phone number. */
export function normalisePhone(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const compact = s.replace(/[\s\-().]/g, ''); // spaces, dashes, dots and brackets people type
  if (!/^\+?\d+$/.test(compact)) return null;
  const digits = compact.replace(/\D/g, '');
  if (compact.startsWith('+')) {
    if (digits.startsWith('91')) return /^91[6-9]\d{9}$/.test(digits) ? `+${digits}` : null;
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

/** Readable form: +91 98765 43210 for India, otherwise as stored. */
export const formatPhone = (p) => {
  const m = /^\+91(\d{5})(\d{5})$/.exec(String(p || ''));
  return m ? `+91 ${m[1]} ${m[2]}` : String(p || '');
};

export const PHONE_HELP = 'Please enter a valid mobile number, e.g. 98765 43210 (or with + and country code if outside India)';
