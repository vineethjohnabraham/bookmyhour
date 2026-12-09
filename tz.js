// Time zones. Sessions are always planned in India time (IST); members may choose to see them in
// another zone. IST has no daylight saving, so a session's moment is simply the date + minutes - 5:30.
export const IST = 'Asia/Kolkata';

/** A real IANA zone name such as "Asia/Dubai", or '' when it isn't one. */
export function cleanTz(v) {
  const s = String(v ?? '').trim();
  if (!s || s.length > 64 || !/^[A-Za-z][\w+\-/]*$/.test(s)) return '';
  if (s === IST || s === 'Asia/Calcutta') return ''; // India time is the default
  try { new Intl.DateTimeFormat('en-IN', { timeZone: s }); return s; } catch { return ''; }
}

/** The moment an IST date (YYYY-MM-DD) + minutes since midnight happens. */
export function istMoment(ds, min) {
  const [y, m, d] = ds.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + (min - 330) * 60000);
}

/** "Tue, 9 Dec, 4:30 pm Dubai time", or '' when the zone is IST (nothing to add). */
export function localWhen(ds, min, tz) {
  const zone = cleanTz(tz);
  if (!zone || zone === IST) return '';
  const t = istMoment(ds, min);
  const when = t.toLocaleString('en-IN', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return `${when} ${zoneName(zone)}`;
}

/** "Dubai time" from "Asia/Dubai". */
export const zoneName = (zone) => `${zone.split('/').pop().replace(/_/g, ' ')} time`;
