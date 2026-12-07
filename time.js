// Date/time helpers. All times are in the server's timezone (Asia/Kolkata by default).
const pad = (n) => String(n).padStart(2, '0');

export const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => dateStr(new Date());
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

export const addDays = (ds, n) => {
  const d = new Date(`${ds}T00:00:00`);
  d.setDate(d.getDate() + n);
  return dateStr(d);
};

export const weekdayOf = (ds) => new Date(`${ds}T00:00:00`).getDay();

export const isValidDate = (ds) =>
  typeof ds === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ds) && dateStr(new Date(`${ds}T00:00:00`)) === ds;

export const fmtMin = (m) => {
  const h = Math.floor(m / 60), mm = m % 60;
  return `${((h + 11) % 12) + 1}:${pad(mm)} ${h >= 12 ? 'PM' : 'AM'}`;
};

export const fmtDate = (ds) =>
  new Date(`${ds}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

export const isPast = (date, endMin) => {
  const t = todayStr();
  return date < t || (date === t && endMin <= nowMin());
};

/** The moment a booking starts or ends (date + minutes since midnight, in the server's timezone). */
export const atMin = (ds, min) => {
  const d = new Date(`${ds}T00:00:00`);
  d.setMinutes(min);
  return d;
};
