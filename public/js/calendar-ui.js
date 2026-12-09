// "Add to calendar" choices for one booking, and the Calendar panel on the profile page.
import { api } from './api.js';
import { $, esc, icon, openModal, toast, confirmModal, fmtStamp, tzName, isIST } from './ui.js';

const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);

/** Bottom sheet (on phones) with Google / Apple / Outlook choices for one booking. */
export function addToCalendar(b) {
  const m = openModal(`
    <h2>Add to your calendar</h2>
    <p class="muted" style="margin-top:-.4rem">${esc(b.skill_title)} · ${fmtStamp(b.cal.start, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${isIST() ? '' : ` ${esc(tzName())}`}</p>
    <div class="cal-choices">
      <a class="cal-choice" href="${esc(b.cal.google)}" target="_blank" rel="noopener">${calLogo('google')}<span><b>Google Calendar</b><small>Opens Google Calendar</small></span>${icon('arrowRight', 18)}</a>
      <a class="cal-choice" href="/api/bookings/${b.id}/ics" download>${calLogo('apple')}<span><b>${isApple ? 'Apple Calendar' : 'Apple / iPhone'}</b><small>Downloads an invite file</small></span>${icon('arrowRight', 18)}</a>
      <a class="cal-choice" href="/api/bookings/${b.id}/ics" download>${calLogo('outlook')}<span><b>Outlook or other</b><small>Downloads an invite file</small></span>${icon('arrowRight', 18)}</a>
    </div>
    <p class="muted small" style="margin:1rem 0 0">Tip: to add all your bookings at once, see Calendar in <a href="/profile#calendar">your profile</a>.</p>`, { sheet: true });
  m.el.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setTimeout(() => m.close(), 150)));
}

const calLogo = (kind) => ({
  google: '<span class="cal-logo" style="--lc:#1a73e8"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3" fill="#fff" stroke="#1a73e8" stroke-width="2"/><path d="M3 9h18" stroke="#1a73e8" stroke-width="2"/><text x="12" y="18.5" text-anchor="middle" font-size="8" font-weight="700" fill="#1a73e8" font-family="Arial">31</text></svg></span>',
  apple: '<span class="cal-logo" style="--lc:#ff3b30"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3" fill="#fff" stroke="#ff3b30" stroke-width="2"/><path d="M3 9h18" stroke="#ff3b30" stroke-width="2"/><circle cx="12" cy="15" r="2.2" fill="#ff3b30"/></svg></span>',
  outlook: '<span class="cal-logo" style="--lc:#0a64d6"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3" fill="#fff" stroke="#0a64d6" stroke-width="2"/><path d="M3 9h18M8 13h3M13 13h3M8 16.5h3" stroke="#0a64d6" stroke-width="2" stroke-linecap="round"/></svg></span>',
}[kind]);

/** The Calendar panel shown on the profile page. */
export async function calendarPanel(box) {
  const c = await api('/calendar');
  box.innerHTML = `
    <div class="panel-head"><h2>Calendar</h2>${icon('calendar', 22)}</div>
    <p class="muted" style="margin-top:-.3rem">Every booking email includes a calendar invite (.ics file), and each booking has an <b>Add to calendar</b> button. To get all your bookings in one go, use one of these:</p>

    <div class="cal-row">
      ${calLogo('google')}
      <div class="cal-row-text"><b>Google Calendar</b><small>Opens Google Calendar so you can add your bookings calendar. Google refreshes it every few hours.</small></div>
      <a class="btn btn-sm" href="${esc(c.googleAddUrl)}" target="_blank" rel="noopener">Add</a>
    </div>

    <div class="cal-row">
      ${calLogo('apple')}
      <div class="cal-row-text"><b>iPhone, Mac or Outlook</b><small>Subscribe once and your bookings stay up to date.</small></div>
      <a class="btn btn-sm" id="cal-sub" href="${esc(c.webcalUrl)}">Subscribe</a>
    </div>

    <div class="cal-row">
      ${calLogo('outlook')}
      <div class="cal-row-text"><b>Download all bookings</b><small>An .ics file you can import into any calendar app.</small></div>
      <a class="btn btn-sm" id="cal-dl" href="${esc(c.feedUrl)}" download="bookmyhour-bookings.ics">${icon('calendarPlus', 16)} .ics</a>
    </div>

    <details class="cal-more">
      <summary>Your private calendar link</summary>
      <p class="muted small">Paste this into any calendar app that can “add calendar from URL”. Anyone with the link can see your bookings, so keep it to yourself.</p>
      <div class="copy-row"><input id="cal-url" readonly value="${esc(c.feedUrl)}" aria-label="Your private calendar link"><button class="btn btn-sm" id="cal-copy">${icon('copy', 16)} Copy</button></div>
      <p class="small" style="margin:.7rem 0 0"><button type="button" class="link-btn" id="cal-reset">Get a new link</button> (the old one stops working)</p>
    </details>`;

  $('#cal-copy', box).addEventListener('click', async () => {
    const input = $('#cal-url', box);
    try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
    toast('Link copied', 'ok');
  });
  $('#cal-reset', box).addEventListener('click', async () => {
    if (!(await confirmModal('Get a new link?', 'Calendars using the old link will stop updating. You will need to add the new link again.', { okText: 'Get new link' }))) return;
    await api('/calendar/reset-feed', { method: 'POST' });
    calendarPanel(box);
    toast('New link ready', 'ok');
  });
}
