// Time zone picker in the top bar. Saved on the account when logged in, in this browser otherwise.
import { api } from './api.js';
import { state } from './state.js';
import { $, esc, icon, openModal, toast, IST, tz, deviceTz, tzName, tzOffset } from './ui.js';

const COMMON = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Riyadh', 'Asia/Qatar', 'Asia/Kuwait', 'Asia/Muscat', 'Asia/Bahrain',
  'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Kathmandu', 'Asia/Colombo', 'Asia/Dhaka', 'Asia/Tokyo',
  'Europe/London', 'Europe/Dublin', 'Europe/Berlin', 'Europe/Paris', 'Europe/Amsterdam',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'America/Vancouver',
  'Australia/Sydney', 'Australia/Melbourne', 'Australia/Perth', 'Pacific/Auckland', 'Africa/Johannesburg', 'Africa/Nairobi',
];

function allZones() {
  let list = [];
  try { list = Intl.supportedValuesOf('timeZone'); } catch { /* older browsers: the common list only */ }
  const rest = list.filter((z) => !COMMON.includes(z) && z.includes('/'));
  return [...new Set([deviceTz(), ...COMMON, ...rest.filter((z) => z !== 'Asia/Calcutta')])];
}

const label = (z) => `${z === IST ? 'India (IST)' : z.replace(/_/g, ' ').replace('/', ' · ')} — ${tzOffset(z)}`;

/** Short text for the top bar button: "IST" or "GMT+4". */
export const tzBadge = () => (tz() === IST ? 'IST' : tzOffset(tz()) || 'Time');

/** Save a choice and redraw the page so every time follows it. */
export async function setTz(zone) {
  const z = zone === IST ? '' : zone;
  if (z) localStorage.setItem('bmh-tz', z); else localStorage.removeItem('bmh-tz');
  if (state.me) {
    try {
      await api('/me/timezone', { method: 'PUT', body: { timezone: z } });
      state.me.timezone = z;
    } catch (e) { toast(e.message); return; }
  }
  toast(`Times now show in ${tzName(zone)}`);
  window.dispatchEvent(new Event('bmh:me'));
  window.dispatchEvent(new Event('bmh:route'));
}

/** After logging in: keep a zone chosen as a guest if the account has none yet. */
export function adoptGuestTz() {
  const saved = localStorage.getItem('bmh-tz');
  if (state.me && !state.me.timezone && saved) {
    api('/me/timezone', { method: 'PUT', body: { timezone: saved } })
      .then(() => { state.me.timezone = saved; window.dispatchEvent(new Event('bmh:route')); }).catch(() => {});
  } else if (state.me?.timezone) {
    localStorage.setItem('bmh-tz', state.me.timezone);
  }
}

export function openTzPicker() {
  const zones = allZones();
  const cur = tz();
  const dev = deviceTz();
  const m = openModal(`
    <h2>${icon('globe', 22)} Your time zone</h2>
    <p class="muted" style="margin-top:-.4rem">Sessions are planned in India time. Pick your zone and we'll show every time in it.</p>
    <div class="tz-quick">
      <button class="btn btn-sm ${cur === IST ? 'btn-primary' : ''}" data-z="${IST}">India time (IST)</button>
      ${dev !== IST ? `<button class="btn btn-sm ${cur === dev ? 'btn-primary' : ''}" data-z="${esc(dev)}">This device: ${esc(tzName(dev))}</button>` : ''}
    </div>
    <label class="field"><span>Search</span><input id="tz-q" type="search" placeholder="City or country, e.g. Dubai, London" autocomplete="off"></label>
    <ul class="tz-list" id="tz-list" role="listbox" aria-label="Time zones"></ul>`, { sheet: true });
  const list = $('#tz-list', m.el);
  const draw = (q = '') => {
    const s = q.trim().toLowerCase().replace(/\s+/g, '_');
    const hits = zones.filter((z) => !s || z.toLowerCase().includes(s) || (z === IST && 'india ist'.includes(q.trim().toLowerCase())));
    list.innerHTML = hits.slice(0, 80).map((z) => `<li><button type="button" role="option" aria-selected="${z === cur}" class="${z === cur ? 'on' : ''}" data-z="${esc(z)}">${esc(label(z))}${z === cur ? icon('check', 16) : ''}</button></li>`).join('')
      || '<li class="muted" style="padding:.6rem">No match. Try a big city near you.</li>';
  };
  draw();
  $('#tz-q', m.el).addEventListener('input', (e) => draw(e.target.value));
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-z]');
    if (!b) return;
    m.close();
    if (b.dataset.z !== cur) setTz(b.dataset.z);
  });
}
