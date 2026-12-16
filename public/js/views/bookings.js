import { api } from '../api.js';
import { addToCalendar } from '../calendar-ui.js';
import { state, refreshCounts } from '../state.js';
import { $, esc, icon, cat, money, fmtSlot, localDate, isIST, tzName, dateObj, modeLabel, needLogin, openModal, confirmModal, toast, busy, pageBand } from '../ui.js';

export async function bookings(el, { params, signal }) {
  if (!state.me) return needLogin(el, 'Log in to see your bookings');
  let tab = params.get('tab') || null;

  async function render() {
    const data = await api('/bookings');
    if (signal.aborted) return;
    const isProvider = data.asProvider.length > 0 || state.me.is_provider;
    if (!tab) tab = data.asProvider.some((b) => b.status === 'pending' && !b.past) ? 'requests' : 'mine';
    if (!isProvider) tab = 'mine';
    const list = tab === 'requests' ? data.asProvider : data.asClient;
    const pendingCount = data.asProvider.filter((b) => b.status === 'pending' && !b.past).length;

    const upcoming = list.filter((b) => !b.past && ['pending', 'confirmed'].includes(b.status));
    const past = list.filter((b) => b.past || !['pending', 'confirmed'].includes(b.status)).reverse();

    const series = new Map();
    for (const b of [...list].sort((x, y) => (x.date + String(x.start_min).padStart(4, '0')).localeCompare(y.date + String(y.start_min).padStart(4, '0')))) {
      if (!b.series_id) continue;
      if (!series.has(b.series_id)) series.set(b.series_id, []);
      series.get(b.series_id).push(b);
    }
    const fx = (b) => fixture(b, tab, series.get(b.series_id));

    el.innerHTML = `
    ${pageBand('Your schedule', 'My <em>bookings</em>')}
    <div class="container">
      ${isProvider ? `<div class="seg" role="group" aria-label="Which bookings" style="margin-top:2rem">
        <button class="${tab === 'mine' ? 'active' : ''}" data-tab="mine">${icon('calendar', 16)} I booked</button>
        <button class="${tab === 'requests' ? 'active' : ''}" data-tab="requests">${icon('trophy', 16)} Booked with me ${pendingCount ? `<span class="badge">${pendingCount}</span>` : ''}</button>
      </div>` : ''}

      <div class="fx-group">
        <h2>Upcoming <small>${upcoming.length}</small></h2>
        ${upcoming.length ? upcoming.map(fx).join('') : `<div class="empty">${icon('inbox', 44)}
          <h3>${tab === 'requests' ? 'No upcoming bookings' : 'Nothing booked yet'}</h3>
          <p class="muted">${tab === 'requests' ? 'Share your profile so people can find you.' : 'Find a pro and book your first hour.'}</p>
          <a class="btn btn-primary" href="${tab === 'requests' ? `/member/${state.me.id}` : '/explore'}">${tab === 'requests' ? 'View my profile' : 'Explore members'}</a></div>`}
      </div>
      ${past.length ? `<div class="fx-group past"><h2>Past & closed <small>${past.length}</small></h2>${past.map(fx).join('')}</div>` : ''}
    </div>`;

    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab;
      history.replaceState(null, '', `/bookings?tab=${tab}`);
      render();
    }));

    el.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', async () => {
      const status = b.dataset.status;
      const all = b.dataset.all === '1';
      if (status !== 'confirmed') {
        const ok = await confirmModal(
          status === 'declined' ? (all ? 'Decline all these sessions?' : 'Decline this request?') : (all ? 'Cancel all upcoming sessions?' : 'Cancel this session?'),
          all ? 'Every upcoming session in this series will be changed. We\'ll let the other person know in your chat.' : "We'll let the other person know in your chat.",
          { okText: status === 'declined' ? 'Yes, decline' : 'Yes, cancel', danger: true });
        if (!ok) return;
      }
      busy(b, true, '');
      try {
        const r = await api(`/bookings/${b.dataset.id}/status`, { method: 'POST', body: { status, all } });
        const n = r.changed > 1 ? `${r.changed} sessions` : '';
        toast(status === 'confirmed' ? `${n || 'Booking'} confirmed` : status === 'declined' ? `${n || 'Request'} declined` : `${n || 'Booking'} cancelled`, 'ok');
        refreshCounts();
        render();
      } catch (err) { busy(b, false); toast(err.message, 'bad'); }
    }));

    const byId = new Map([...data.asClient, ...data.asProvider].map((b) => [b.id, b]));
    el.querySelectorAll('[data-cal]').forEach((b) => b.addEventListener('click', () => addToCalendar(byId.get(Number(b.dataset.cal)))));
    el.querySelectorAll('[data-review]').forEach((b) => b.addEventListener('click', () => reviewModal(Number(b.dataset.review), b.dataset.name, render)));
  }

  window.addEventListener('bmh:booking', () => render(), { signal });
  await render();
  // From the "How was your session?" email: open the rating box for that booking
  const ask = Number(params.get('review'));
  if (ask) {
    history.replaceState(null, '', '/bookings?tab=mine');
    const { asClient } = await api('/bookings').catch(() => ({ asClient: [] }));
    const b = asClient.find((x) => x.id === ask);
    if (!b) toast("We couldn't find that session in your bookings", 'bad');
    else if (b.my_rating) toast(`You already rated this session ${b.my_rating}★. Thank you!`, 'ok');
    else if (b.status !== 'confirmed' || !b.past) toast('You can rate this session once it has happened', '');
    else reviewModal(b.id, b.provider_name, render);
  }
}

function fixture(b, tab, seriesList) {
  const other = tab === 'requests'
    ? { id: b.client_id, name: b.client_name }
    : { id: b.provider_id, name: b.provider_name };
  const d = dateObj(localDate(b.date, b.start_min));
  const [h, ap] = fmtSlot(b.date, b.start_min, { dayNote: false }).split(' ');
  const [cls, label] = b.status === 'confirmed' && b.past ? ['done', 'Completed'] :
    b.status === 'pending' && b.past ? ['cancelled', 'Expired'] :
    [b.status, { pending: 'Awaiting reply', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled' }[b.status]];

  // Part of a recurring booking: how many other upcoming sessions could change together
  const open = (seriesList || []).filter((x) => !x.past && ['pending', 'confirmed'].includes(x.status));
  const openPending = open.filter((x) => x.status === 'pending');
  const seriesLabel = seriesList && seriesList.length > 1
    ? `<span class="series-tag">${icon('calendar', 13)} ${b.series_rule === 'biweekly' ? 'Every 2 weeks' : 'Weekly'} · ${seriesList.indexOf(seriesList.find((x) => x.id === b.id)) + 1} of ${seriesList.length}</span>` : '';

  const actions = [];
  if (!b.past) {
    if (tab === 'requests' && b.status === 'pending') {
      if (openPending.length > 1 && openPending[0].id === b.id) {
        actions.push(`<button class="btn btn-sm btn-primary" data-status="confirmed" data-all="1" data-id="${b.id}">${icon('check', 16)} Accept all ${openPending.length}</button>`);
        actions.push(`<button class="btn btn-sm btn-danger" data-status="declined" data-all="1" data-id="${b.id}">Decline all</button>`);
      }
      actions.push(`<button class="btn btn-sm ${openPending.length > 1 && openPending[0].id === b.id ? '' : 'btn-primary'}" data-status="confirmed" data-id="${b.id}">${icon('check', 16)} Accept${openPending.length > 1 ? ' this one' : ''}</button>`);
      actions.push(`<button class="btn btn-sm btn-danger" data-status="declined" data-id="${b.id}">Decline${openPending.length > 1 ? ' this one' : ''}</button>`);
    } else if (['pending', 'confirmed'].includes(b.status)) {
      actions.push(`<button class="btn btn-sm btn-danger" data-status="cancelled" data-id="${b.id}">Cancel${open.length > 1 ? ' this one' : ''}</button>`);
      if (open.length > 1 && open[0].id === b.id) actions.push(`<button class="btn btn-sm btn-danger" data-status="cancelled" data-all="1" data-id="${b.id}">Cancel all upcoming</button>`);
    }
  }
  if (tab === 'mine' && b.past && b.status === 'confirmed') {
    actions.push(b.my_rating
      ? `<span class="rating">${icon('starFill', 15)} You rated ${b.my_rating}</span>`
      : `<button class="btn btn-sm btn-primary" data-review="${b.id}" data-name="${esc(other.name)}">${icon('star', 16)} Review</button>`);
  }
  if (!b.past && ['pending', 'confirmed'].includes(b.status) && /^https:\/\/meet\.google\.com\//.test(b.meet_url || '')) {
    actions.unshift(`<a class="btn btn-sm btn-primary" href="${esc(b.meet_url)}" target="_blank" rel="noopener noreferrer">${icon('monitor', 16)} Join Google Meet</a>`);
  }
  if (!b.past && ['pending', 'confirmed'].includes(b.status)) {
    actions.push(`<button class="btn btn-sm" data-cal="${b.id}">${icon('calendarPlus', 16)} Add to calendar</button>`);
  }
  if (b.status === 'confirmed') actions.push(`<a class="btn btn-sm" href="/messages/${other.id}">${icon('message', 16)} Chat</a>`);

  return `<div class="fixture">
    <div class="fx-date"><small>${d.toLocaleDateString('en-IN', { weekday: 'short' })}</small><b>${String(d.getDate()).padStart(2, '0')}</b><small>${d.toLocaleDateString('en-IN', { month: 'short' })}</small></div>
    <div class="fx-time"><b>${h}</b><small>${ap}</small></div>
    <div class="fx-main">
      <span class="status ${cls}">${label}</span>${seriesLabel}
      <h3>${esc(b.skill_title)}</h3>
      <div class="fx-meta">
        <span>${icon(tab === 'requests' ? 'user' : b.category, 15)} ${tab === 'requests' ? 'Client' : esc(cat(b.category).name)}: <a href="/member/${other.id}">${esc(other.name)}</a></span>
        <span>${icon('clock', 15)} ${fmtSlot(b.date, b.start_min, { dayNote: false })} – ${fmtSlot(b.date, b.end_min, { dayNote: false })}${isIST() ? '' : ` ${esc(tzName())}`}</span>
        <span>${modeLabel(b.mode)}</span>
        <span>${icon('wallet', 15)} ${money(b.price)}</span>
      </div>
      ${tab === 'requests' && (b.goal || b.about || b.linkedin) ? `<div class="bk-about">
        ${b.goal ? `<p><b>Would like:</b> ${esc(b.goal)}</p>` : ''}
        ${b.about ? `<p><b>About them:</b> ${esc(b.about)}</p>` : ''}
        ${/^https:\/\/www\.linkedin\.com\//.test(b.linkedin || '') ? `<p><a href="${esc(b.linkedin)}" target="_blank" rel="noopener noreferrer">${icon('user', 14)} LinkedIn profile</a></p>` : ''}
      </div>` : ''}
      ${b.note ? `<p class="note">“${esc(b.note)}”</p>` : ''}
    </div>
    <div class="fx-actions">${actions.join('')}</div>
  </div>`;
}

function reviewModal(bookingId, name, after) {
  let rating = 0;
  const m = openModal(`<h2>Rate your session with ${esc(name)}</h2>
    <div class="star-input" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" aria-label="${n} stars">${icon('starFill', 38)}</button>`).join('')}</div>
    <label class="field"><span>Your review <small>(optional)</small></span><textarea id="rv-text" maxlength="600" placeholder="What was it like?"></textarea></label>
    <button class="btn btn-primary btn-lg btn-block" id="rv-send" disabled>Post review</button>`);
  const btns = m.el.querySelectorAll('[data-n]');
  btns.forEach((b) => b.addEventListener('click', () => {
    rating = Number(b.dataset.n);
    btns.forEach((x) => x.classList.toggle('on', Number(x.dataset.n) <= rating));
    $('#rv-send', m.el).disabled = false;
  }));
  const send = $('#rv-send', m.el);
  send.addEventListener('click', async () => {
    busy(send, true);
    try {
      await api(`/bookings/${bookingId}/review`, { method: 'POST', body: { rating, text: $('#rv-text', m.el).value } });
      m.close();
      toast('Thanks for your review', 'ok');
      after();
    } catch (err) { busy(send, false); toast(err.message, 'bad'); }
  });
}
