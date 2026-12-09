import { state } from './state.js';
import { icon } from './icons.js';

export { icon };

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

const PHOTO_RE = /^\/uploads\/[\w-]+\.jpg$/;

export function avatar(u, size = 'md') {
  const photo = PHOTO_RE.test(u?.photo || '') ? u.photo : '';
  // Soft, warm initials colours: keep hues in the orange → rose → violet → teal family.
  const hue = Number.isFinite(Number(u?.avatar_hue)) ? (Number(u.avatar_hue) % 360) : 25;
  return `<span class="avatar avatar-${size} ${photo ? 'has-photo' : ''}" style="--h:${hue}" aria-hidden="true">${esc(initials(u?.name))}${
    photo ? `<img src="${esc(photo)}" alt="" loading="lazy" decoding="async">` : ''}</span>`;
}

export const bigName = (name) => esc(name);

export const cat = (id) => state.meta?.categories.find((c) => c.id === id) || { id, name: id };

export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export const fmtMin = (m) => {
  const h = Math.floor(m / 60), mm = m % 60;
  return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
export const fmtHour = (h) => (h === 24 ? '12 AM' : fmtMin(h * 60).replace(':00', ''));

// ---------- time zones ----------
// Sessions are planned in India time (IST). Members can pick another zone from the top bar;
// it's saved on their account (or in this browser for guests).
export const IST = 'Asia/Kolkata';
const okTz = (z) => { try { return !!z && !!new Intl.DateTimeFormat('en-IN', { timeZone: z }); } catch { return false; } };
const alias = (z) => (z === 'Asia/Calcutta' ? IST : z); // old name for India time
export const deviceTz = () => { try { return alias(Intl.DateTimeFormat().resolvedOptions().timeZone) || IST; } catch { return IST; } };
export function tz() {
  const z = alias(state.me?.timezone || localStorage.getItem('bmh-tz') || IST);
  return okTz(z) ? z : IST;
}
export const isIST = () => tz() === IST;
/** "Dubai time" for Asia/Dubai; "India time" for IST. */
export const tzName = (z = tz()) => (z === IST ? 'India time' : `${z.split('/').pop().replace(/_/g, ' ')} time`);
/** "GMT+4" style offset for a zone, for the picker. */
export function tzOffset(z) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName')?.value.replace(/^GMT$/, 'GMT+0') || '';
  } catch { return ''; }
}
/** The moment an IST date + minutes since midnight happens. */
export function istMoment(ds, min) {
  const [y, m, d] = ds.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + (min - 330) * 60000);
}
const ymd = (t, z) => t.toLocaleDateString('en-CA', { timeZone: z });
/** A session time in the chosen zone: "4:30 PM", plus " (next day)"/" (day before)" when the date shifts. */
export function fmtSlot(ds, min, { dayNote = true } = {}) {
  if (isIST()) return fmtMin(min);
  const t = istMoment(ds, min);
  const s = t.toLocaleTimeString('en-US', { timeZone: tz(), hour: 'numeric', minute: '2-digit' });
  const shift = ymd(t, tz()) === ds ? '' : ymd(t, tz()) > ds ? ' (next day)' : ' (day before)';
  return dayNote ? s + shift : s;
}
/** Date + time of a session in the chosen zone: "Tuesday, 9 December at 4:30 PM". */
export function fmtWhen(ds, min, opts = { weekday: 'long', day: 'numeric', month: 'long' }) {
  if (isIST()) return `${fmtDate(ds, opts)} at ${fmtMin(min)}`;
  const t = istMoment(ds, min);
  return `${t.toLocaleDateString('en-IN', { ...opts, timeZone: tz() })} at ${fmtSlot(ds, min, { dayNote: false })}`;
}
/** The local date (YYYY-MM-DD) of a session in the chosen zone. */
export const localDate = (ds, min) => (isIST() ? ds : ymd(istMoment(ds, min), tz()));
/** A real moment (ISO string) formatted in the chosen zone. */
export const fmtStamp = (iso, opts) => new Date(iso).toLocaleString('en-IN', { ...opts, timeZone: tz() });

export const dateObj = (ds) => new Date(`${ds}T00:00:00`);
export const fmtDate = (ds, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => dateObj(ds).toLocaleDateString('en-IN', opts);
export const addDays = (ds, n) => {
  const d = dateObj(ds);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const MODE_TEXT = { online: 'Online', in_person: 'In person', both: 'Online / In person' };
export const modeLabel = (m) => `${icon(m === 'online' ? 'monitor' : m === 'in_person' ? 'pin' : 'globe', 15)} ${MODE_TEXT[m] || m}`;

export function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export const stars = (r, size = 16) => {
  const full = Math.round(Number(r) || 0);
  return `<span class="stars" aria-label="${full} out of 5 stars">${Array.from({ length: 5 }, (_, i) => icon(i < full ? 'starFill' : 'star', size)).join('')}</span>`;
};

export const ratingBadge = (m) =>
  m.review_count ? `<span class="rating">${icon('starFill', 15)} ${Number(m.rating).toFixed(1)} <small>(${m.review_count})</small></span>` : '';

export const place = (u) => [u.locality, u.city].filter(Boolean).map(esc).join(', ');

export function memberCard(m, i = 0) {
  const skills = m.skills || [];
  const isPro = skills.length > 0;
  const minPrice = isPro ? Math.min(...skills.map((s) => s.price)) : null;
  const mainCat = isPro ? cat(skills[0].category) : null;
  const tags = isPro
    ? skills.slice(0, 2).map((s) => `<span class="tag">${esc(s.title)}</span>`).join('') +
      (skills.length > 2 ? `<span class="tag">+${skills.length - 2} more</span>` : '')
    : (m.interests || []).map((c) => `<span class="tag">${icon(c, 14)} ${esc(cat(c).name)}</span>`).join('');

  return `
    <a class="pcard" href="${m.handle ? `/${esc(m.handle)}` : `/member/${m.id}`}" style="animation-delay:${Math.min(i, 12) * 40}ms">
      <div class="pcard-head">
        ${avatar(m, 'lg')}
        <div style="min-width:0">
          <h3>${esc(m.name)}</h3>
          <p>${icon('pin', 14)} ${place(m) || 'Location not set'}</p>
        </div>
      </div>
      ${isPro
        ? `<span class="pcard-kicker c-${mainCat.id}">${icon(mainCat.id, 15)} ${esc(mainCat.name)}</span>`
        : `<span class="pcard-kicker learner">${icon('sparkles', 15)} Here to learn</span>`}
      ${m.tagline ? `<p class="tagline">${esc(m.tagline)}</p>` : ''}
      ${tags ? `<div class="tags">${tags}</div>` : ''}
      <div class="pcard-foot">
        ${isPro
          ? `<span class="price">from<b>${money(minPrice)}</b></span>${ratingBadge(m) || '<span class="muted small">New</span>'}`
          : `<span class="muted small">View profile</span>`}
        <span class="pcard-go">${icon('arrowRight', 18)}</span>
      </div>
    </a>`;
}

// ---------- toast ----------
export function toast(message, type = 'info', ms = 3800) {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.append(el);
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260); };
  el.addEventListener('click', kill);
  setTimeout(kill, ms);
  return el;
}

// ---------- modal ----------
export function openModal(html, { wide = false, sheet = false, onClose } = {}) {
  const root = $('#modal-root');
  const back = document.createElement('div');
  back.className = `modal-back ${sheet ? 'as-sheet' : ''}`;
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <button class="icon-btn modal-close" aria-label="Close">${icon('x', 18)}</button>${html}</div>`;
  root.append(back);
  const prevFocus = document.activeElement;
  const modal = $('.modal', back);
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
    prevFocus?.focus?.();
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  $('.modal-close', back).addEventListener('click', close);
  setTimeout(() => ($('input, select, textarea', modal) || $('button:not(.modal-close)', modal))?.focus(), 30);
  return { el: modal, close };
}

export function confirmModal(title, message, { okText = 'Yes', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal(`<h2>${esc(title)}</h2><p>${esc(message)}</p>
      <div style="display:flex;gap:.6rem;justify-content:flex-end;margin-top:1.5rem;flex-wrap:wrap">
        <button class="btn" data-no>Go back</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${esc(okText)}</button>
      </div>`, { onClose: () => { if (!done) resolve(false); } });
    $('[data-no]', m.el).onclick = () => m.close();
    $('[data-yes]', m.el).onclick = () => { done = true; m.close(); resolve(true); };
  });
}

// ---------- misc ----------
export function busy(btn, on, label) {
  if (on) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> ${label || 'Please wait'}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

export const loaderHTML = '<div class="loader" role="status"><span></span><b class="sr-only">Loading</b></div>';

export function pageBand(eyebrow, title, sub = '', side = '') {
  return `<div class="page-band ${side ? 'split' : ''}"><div class="container">
    <div><span class="eyebrow">${esc(eyebrow)}</span>
    <h1>${title}</h1>
    ${sub ? `<p>${sub}</p>` : ''}</div>${side}
  </div></div>`;
}

export function needLogin(el, message = 'Log in to continue') {
  el.innerHTML = `<div class="container"><div class="empty" style="margin-top:3rem">
    ${icon('lock', 44)}<h3>${esc(message)}</h3>
    <p class="muted">Joining is free and takes a minute.</p>
    <div style="display:flex;gap:.6rem;justify-content:center;flex-wrap:wrap">
      <button class="btn btn-primary btn-lg" data-auth="signup">Join free</button>
      <button class="btn btn-lg" data-auth="login">Log in</button>
    </div></div></div>`;
}

// ---------- clean-URL navigation (no # in addresses) ----------
export function navigate(to, { replace = false } = {}) {
  if (to === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  window.dispatchEvent(new Event('bmh:route'));
}

/** Updates the page title, description and canonical link for search engines and sharing. */
export function setMeta({ title, description } = {}) {
  const full = title ? `${title} · bookmyhour.in` : 'bookmyhour.in · Book trainers, mentors, healers, readers and teachers';
  document.title = full;
  const set = (sel, attr, val) => { const el = document.querySelector(sel); if (el && val != null) el.setAttribute(attr, val); };
  if (description) {
    set('meta[name="description"]', 'content', description);
    set('meta[property="og:description"]', 'content', description);
  }
  set('meta[property="og:title"]', 'content', full);
  const url = location.origin + location.pathname + (location.pathname === '/explore' ? location.search : '');
  set('link[rel="canonical"]', 'href', url);
  set('meta[property="og:url"]', 'content', url);
}

// ---------- show/hide password ----------
/** Adds an eye button to every password box under `root` (safe to call repeatedly). */
export function enhancePasswords(root = document) {
  for (const input of root.querySelectorAll('input[type="password"]:not([data-eye])')) {
    input.dataset.eye = '1';
    // When shown as text, stop phone keyboards capitalising or autocorrecting the password.
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('spellcheck', 'false');
    const wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.append(input);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    const set = (shown) => {
      btn.innerHTML = icon(shown ? 'eyeOff' : 'eye', 20);
      btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', String(shown));
      btn.title = shown ? 'Hide password' : 'Show password';
    };
    set(false);
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      set(show);
      input.focus();
    });
    wrap.append(btn);
  }
}
