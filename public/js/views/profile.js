import { api } from '../api.js';
import { state } from '../state.js';
import { requireLogin } from '../auth.js';
import { art, CAT_ART } from '../art.js';
import { addToCalendar } from '../calendar-ui.js';
import { sharePage } from '../handle-ui.js';
import { openPosterMaker } from '../poster-ui.js';
import {
  $, esc, icon, avatar, bigName, initials, cat, money, fmtDate, fmtMin, fmtHour, fmtSlot, fmtWhen, isIST, tzName, addDays, dateObj, WEEKDAYS,
  MODE_TEXT, modeLabel, stars, place, timeAgo, openModal, toast, busy, navigate, setMeta,
} from '../ui.js';

/** bookmyhour.in/<page-name> → the same profile page. */
export async function profileByHandle(el, ctx) {
  const { id } = await api(`/members/by-handle/${encodeURIComponent(ctx.match[1])}`);
  return profile(el, { ...ctx, match: [null, id] });
}

export async function profile(el, { match, params, signal }) {
  const id = Number(match[1]);
  const { member: m } = await api(`/members/${id}`);
  // Show the nicer address in the browser bar when they have a page name
  if (m.handle && location.pathname !== `/${m.handle}`) history.replaceState(null, '', `/${m.handle}${location.search}${location.hash}`);
  setMeta({
    title: `${m.name}${m.skills?.length ? ` · ${m.skills.map((s) => s.title).slice(0, 2).join(', ')}` : ''}`,
    description: (m.tagline || m.bio || `${m.name} on BookMyHour.in`).slice(0, 160),
  });
  const isMe = state.me?.id === m.id;
  const isPro = m.skills.length > 0;
  const first = esc(m.name.split(' ')[0]);
  const since = new Date(m.created_at).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  const minPrice = isPro ? Math.min(...m.skills.map((s) => s.price)) : 0;
  const availByDay = WEEKDAYS.map((_, d) => m.availability.filter((a) => a.weekday === d));
  const pts = m.points; // null when they keep points private
  const ptsCell = pts ? `<div class="pts-cell"><b>${pts.points.toLocaleString('en-IN')}</b><span>Points · ${pts.level}</span></div>` : '';

  el.innerHTML = `
  <div class="container">
    <div class="phead">
      <div class="phead-cover" aria-hidden="true">${art.clock('')}${art[CAT_ART[m.skills[0]?.category] || 'star']('')}${art.star('')}</div>
      <div class="phead-main">
        ${avatar(m, 'xl')}
        <div class="phead-id">
          <span class="eyebrow">${isPro ? [...new Set(m.skills.map((s) => cat(s.category).name))].map(esc).join(' · ') : 'Here to learn'}</span>
          <h1>${esc(m.name)}</h1>
          ${m.tagline ? `<p class="tagline">${esc(m.tagline)}</p>` : ''}
          ${pts && pts.points > 0 ? `<p class="lvl-line"><span class="lvl lvl-${pts.level.toLowerCase()}">${icon('trophy', 15)} ${pts.level}</span> <span class="muted small">${pts.sessions} session${pts.sessions === 1 ? '' : 's'} completed${isMe && !m.show_points ? ' · only you can see your points' : ''}</span></p>` : ''}
          <div class="pmeta">
            ${place(m) ? `<span>${icon('pin', 16)} ${place(m)}</span>` : ''}
            ${m.society ? `<span>${icon('home', 16)} <a href="/society/${esc(m.society.slug)}">${esc(m.society.name)}</a>${m.society_only ? ' · society only' : ''}</span>` : ''}
            ${m.languages ? `<span>${icon('globe', 16)} ${esc(m.languages)}</span>` : ''}
            ${m.more ? `<span><a class="more-link" href="${esc(m.more.href)}">${icon('users', 16)} ${esc(m.more.label)}</a></span>` : ''}
          </div>
        </div>
        <div class="phead-actions">
          ${isMe
            ? `<a class="btn btn-primary" href="/profile">${icon('edit', 18)} Edit profile</a>
               <button class="btn" id="share-btn">${icon('send', 18)} Share my page</button>
               ${isPro ? `<button class="btn" id="poster-btn">${icon('camera', 18)} Make a poster</button>` : ''}`
            : `${m.can_message ? `<button class="btn" id="msg-btn">${icon('message', 18)} Message</button>` : ''}
               <button class="btn" id="share-btn" aria-label="Share this page">${icon('send', 18)} Share</button>
               ${isPro ? `<a class="btn btn-primary" href="#book" id="jump-book">${icon('calendar', 18)} Book a session</a>` : ''}`}
        </div>
      </div>
      <div id="with-me"></div>
      <div class="statstrip">
        ${isPro ? `
          <div class="hl"><b>${m.review_count ? Number(m.rating).toFixed(1) : '–'}</b><span>Rating</span></div>
          <div><b>${m.review_count}</b><span>Reviews</span></div>
          <div><b>${m.sessions_done}</b><span>Sessions done</span></div>
          <div><b>${money(minPrice)}</b><span>From</span></div>
          ${ptsCell}
          <div><b>${since}</b><span>Joined</span></div>`
        : `
          <div class="hl"><b>${m.interests.length}</b><span>Interests</span></div>
          <div><b>${esc(m.city || '–')}</b><span>City</span></div>
          ${ptsCell}
          <div><b>${since}</b><span>Joined</span></div>`}
      </div>
    </div>
  </div>

  <div class="container">
    <div class="profile-grid">
      <div>
        ${m.bio ? `<div class="panel"><div class="panel-head"><h2>About ${first}</h2></div><p style="white-space:pre-line;margin:0">${esc(m.bio)}</p></div>` : ''}

        ${isPro ? `<div class="panel">
          <div class="panel-head"><h2>Sessions</h2><span class="muted">${m.skills.length} offered</span></div>
          ${m.skills.map((s) => `<div class="session">
              <span class="session-ic c-${s.category}">${icon(s.category, 26)}</span>
              <div>
                <span class="kicker">${esc(cat(s.category).name)}</span>
                <h4>${esc(s.title)}</h4>
                ${s.description ? `<p>${esc(s.description)}</p>` : ''}
                <div class="tags"><span class="tag">${icon('clock', 14)} ${s.duration} min</span><span class="tag">${modeLabel(s.mode)}</span></div>
              </div>
              <div class="price"><b>${money(s.price)}</b>${isMe ? '' : `<button class="btn btn-sm btn-dark" data-pick="${s.id}">Book</button>`}</div>
            </div>`).join('')}
        </div>` : ''}

        ${m.interests.length ? `<div class="panel"><div class="panel-head"><h2>${isPro ? 'Also into' : 'Wants to try'}</h2></div>
          <div class="tags">${m.interests.map((i) => `<span class="tag">${icon(i, 15)} ${esc(cat(i).name)}</span>`).join('')}</div>
          ${!isPro && !isMe ? `<p class="muted" style="margin:1rem 0 0">Offer one of these? Send ${first} a message.</p>` : ''}</div>` : ''}

        ${isPro ? `<div class="panel">
          <div class="panel-head"><h2>Reviews</h2>${m.review_count ? `<span class="rating">${icon('starFill', 16)} ${Number(m.rating).toFixed(1)} <small>/ ${m.review_count}</small></span>` : ''}</div>
          ${m.reviews.length ? m.reviews.map((r) => `
            <div class="review">
              ${avatar({ name: r.client_name, photo: r.client_photo }, 'md')}
              <div>
                <b>${esc(r.client_name)}</b> <span class="muted small">· ${esc(r.skill_title)} · ${timeAgo(r.created_at)}</span><br>
                ${stars(r.rating, 15)}
                ${r.text ? `<p>${esc(r.text)}</p>` : ''}
              </div>
            </div>`).join('') : '<p class="muted" style="margin:0">No reviews yet.</p>'}
        </div>` : ''}
      </div>

      <div>
        ${isPro && !isMe ? `<div class="book" id="book">
          <div class="book-head"><h3>Book a session</h3>${icon('calendar', 24)}</div>
          <div class="book-body">
            <p class="label"><b>01</b> Session</p>
            <div class="skill-pick">
              ${m.skills.map((s, i) => `<label><input type="radio" name="skill" value="${s.id}" ${i === 0 ? 'checked' : ''}>
                <span class="sp-title">${esc(s.title)}<small>${s.duration} min · ${MODE_TEXT[s.mode]}</small></span>
                <span class="sp-price">${money(s.price)}</span></label>`).join('')}
            </div>
            <p class="label"><b>02</b> Day</p>
            <div class="date-strip" id="dates"></div>
            <p class="label"><b>03</b> Time${isIST() ? '' : ` <small class="tz-note">in ${esc(tzName())}</small>`}</p>
            <div class="slot-grid" id="slots"></div>
            <div id="mode-wrap"></div>
            <div id="repeat-wrap" hidden>
              <p class="label"><b>05</b> How often?</p>
              <div class="seg repeat-seg" role="group" aria-label="How often">
                <button type="button" data-repeat="once" class="active" aria-pressed="true">One time</button>
                <button type="button" data-repeat="weekly" aria-pressed="false">Weekly</button>
                <button type="button" data-repeat="biweekly" aria-pressed="false">Every 2 weeks</button>
              </div>
              <div id="repeat-more" hidden>
                <label class="field repeat-count"><span>Number of sessions</span>
                  <select id="repeat-count">${[2, 3, 4, 5, 6, 8, 10, 12].map((n) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} sessions</option>`).join('')}</select></label>
                <ul class="series-dates" id="series-dates" aria-live="polite"></ul>
              </div>
            </div>
            <div class="book-about">
              <p class="label">Help ${first} prepare <small>(only ${first} sees this)</small></p>
              <label class="field"><span>What would you like from this session? <small class="req">Required</small></span>
                <textarea id="bk-goal" maxlength="300" rows="2" required aria-required="true" placeholder="e.g. Prepare for a product manager interview, ease back pain, start from zero"></textarea></label>
              <label class="field"><span>A little about you <small class="req">Required</small></span>
                <textarea id="bk-about" maxlength="300" rows="2" required aria-required="true" placeholder="e.g. 6 years in marketing, beginner at yoga, Class 10 student"></textarea></label>
              <label class="field"><span>LinkedIn profile <small>(optional)</small></span>
                <input class="input" id="bk-linkedin" type="url" inputmode="url" maxlength="200" placeholder="linkedin.com/in/your-name"></label>
              <label class="field"><span>Anything else? <small>(optional)</small></span>
                <textarea id="note" maxlength="500" placeholder="First time? Any injuries? Anything they should know." style="min-height:64px"></textarea></label>
            </div>
            <div class="summary" id="summary" hidden></div>
            <button class="btn btn-primary btn-lg btn-block" id="book-btn" disabled>Choose a time</button>
            <p class="muted small" style="text-align:center;margin:.8rem 0 0">No payment now. ${first} confirms your request and you can sort out the details in chat.</p>
          </div>
        </div>` : ''}

        ${isPro ? `<div class="panel">
          <div class="panel-head"><h2>Hours${isIST() ? '' : ' <small class="tz-note">India time</small>'}</h2>${icon('clock', 22)}</div>
          <div class="hours">
            ${[1, 2, 3, 4, 5, 6, 0].map((d) => `<div class="${availByDay[d].length ? '' : 'off'}"><b>${WEEKDAYS[d].slice(0, 3)}</b>
              <span>${availByDay[d].length ? availByDay[d].map((a) => `${fmtHour(a.start_hour)} – ${fmtHour(a.end_hour)}`).join(', ') : 'Closed'}</span></div>`).join('')}
          </div>
        </div>` : ''}

        ${isMe ? `<div class="panel"><div class="panel-head"><h2>Your public page</h2></div><p class="muted" style="margin:0">This is how others see you. Add sessions, hours and a short bio to get booked.</p></div>` : ''}
      </div>
    </div>
  </div>
  ${isPro && !isMe ? `<div class="book-bar" id="book-bar" hidden>
    <div><small>From</small><b>${money(minPrice)}</b></div>
    <button class="btn btn-primary" id="bar-book">Book a time ${icon('arrowRight', 18, 'ic-go')}</button>
  </div>` : ''}`;

  $('#share-btn', el)?.addEventListener('click', () => sharePage(m, { mine: isMe }));
  if (state.me && !isMe) bookedTogether($('#with-me', el), m);
  $('#poster-btn', el)?.addEventListener('click', () => openPosterMaker(m.id, { mine: true }));
  $('#msg-btn', el)?.addEventListener('click', () => requireLogin(() => { navigate(`/messages/${m.id}`); }));
  $('#jump-book', el)?.addEventListener('click', (e) => { e.preventDefault(); $('#book', el).scrollIntoView({ behavior: 'smooth', block: 'start' }); });

  if (isPro && !isMe) {
    setupBooking(el, m, params);
    // Phones: a sticky "Book a time" bar until the booking box is on screen
    const bar = $('#book-bar', el), book = $('#book', el);
    $('#bar-book', el).addEventListener('click', () => book.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    let ticking = false;
    const jump = $('#jump-book', el);
    const update = () => {
      ticking = false;
      // Hide it while the profile's own "Book a session" button or the booking box is on screen
      const j = jump?.getBoundingClientRect();
      const jumpVisible = j && j.bottom > 70 && j.top < innerHeight;
      bar.hidden = jumpVisible || book.getBoundingClientRect().top < innerHeight - 140;
      document.body.classList.toggle('has-book-bar', !bar.hidden);
    };
    signal?.addEventListener('abort', () => document.body.classList.remove('has-book-bar'));
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    addEventListener('scroll', onScroll, { passive: true, signal });
    addEventListener('resize', onScroll, { passive: true, signal });
    update();
  }
}

function setupBooking(el, m, params) {
  const sel = { skillId: m.skills[0].id, date: null, start: null, mode: null, repeat: 'once', count: 4, freeDates: [] };
  const today = state.meta.today;
  const workDays = new Set(m.availability.map((a) => a.weekday));
  const skill = () => m.skills.find((s) => s.id === sel.skillId);
  const first = esc(m.name.split(' ')[0]);

  const days = Array.from({ length: 30 }, (_, i) => addDays(today, i));
  const datesEl = $('#dates', el);
  datesEl.innerHTML = days.map((d) => {
    const open = workDays.has(dateObj(d).getDay());
    const label = d === today ? 'Today' : fmtDate(d, { weekday: 'short' });
    return `<button class="date-btn" data-date="${d}" ${open ? '' : 'disabled'} aria-label="${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}">
      <small>${label}</small><b>${dateObj(d).getDate()}</b><small>${fmtDate(d, { month: 'short' })}</small></button>`;
  }).join('');

  try { $('#bk-about', el).value = localStorage.getItem('bmh-book-about') || ''; $('#bk-linkedin', el).value = localStorage.getItem('bmh-book-linkedin') || ''; } catch { /* private mode */ }
  const slotsEl = $('#slots', el);
  const modeWrap = $('#mode-wrap', el);
  const btn = $('#book-btn', el);
  const repeatWrap = $('#repeat-wrap', el);
  const repeatMore = $('#repeat-more', el);
  const datesList = $('#series-dates', el);
  const summary = $('#summary', el);

  function renderSummary() {
    const s = skill();
    if (s.mode === 'both') {
      if (!modeWrap.innerHTML) {
        modeWrap.innerHTML = `<p class="label"><b>04</b> Format</p>
          <div class="toggle-grid" style="margin-bottom:1.2rem">
            <label class="check"><input type="radio" name="bmode" value="online"> ${icon('monitor', 18)} Online</label>
            <label class="check"><input type="radio" name="bmode" value="in_person"> ${icon('pin', 18)} In person</label>
          </div>`;
        modeWrap.querySelectorAll('input').forEach((i) => i.addEventListener('change', () => { sel.mode = i.value; renderSummary(); }));
      }
    } else {
      modeWrap.innerHTML = '';
      sel.mode = s.mode;
    }
    const picked = sel.date && sel.start !== null;
    const repeating = sel.repeat !== 'once';
    const sessions = repeating ? sel.freeDates.length : 1;
    const ready = picked && sel.mode && sessions > 0;
    repeatWrap.hidden = !picked;
    repeatWrap.querySelector('.label b').textContent = modeWrap.innerHTML ? '05' : '04'; // step number follows the Format step
    btn.disabled = !ready;
    btn.innerHTML = ready
      ? `${repeating ? `Request ${sessions} sessions` : 'Request booking'} ${icon('arrowRight', 20, 'ic-go')}`
      : picked ? (sel.mode ? 'Checking dates…' : 'Choose online or in person') : 'Choose a time';
    summary.hidden = !picked;
    if (picked) {
      const day = fmtDate(sel.date, { weekday: 'long' });
      summary.innerHTML = `
        <div><span>${esc(s.title)}</span><span>${s.duration} min</span></div>
        <div><span>${repeating ? `${sel.repeat === 'weekly' ? 'Every' : 'Every other'} ${day}, from ${fmtDate(sel.date, { day: 'numeric', month: 'short' })}` : fmtWhen(sel.date, sel.start).replace(/ at .*/, '')}</span><span>${fmtSlot(sel.date, sel.start, { dayNote: false })}</span></div>${isIST() ? '' : `<div><span class="muted">India time</span><span class="muted">${fmtDate(sel.date, { day: 'numeric', month: 'short' })}, ${fmtMin(sel.start)}</span></div>`}
        ${sel.mode ? `<div><span>${MODE_TEXT[sel.mode]}</span><span></span></div>` : ''}
        ${repeating ? `<div><span>${sessions} sessions × ${money(s.price)}</span><span></span></div>` : ''}
        <div class="total"><span>Total</span><span>${money(s.price * sessions)}</span></div>`;
    }
  }

  // Which dates of a repeating booking are free
  let seriesSeq = 0;
  async function loadSeries() {
    const mine = ++seriesSeq;
    sel.freeDates = [];
    if (sel.repeat === 'once' || !sel.date || sel.start === null) { datesList.innerHTML = ''; renderSummary(); return; }
    datesList.innerHTML = '<li class="muted">Checking dates…</li>';
    renderSummary();
    try {
      const { dates } = await api(`/members/${m.id}/series?skillId=${sel.skillId}&date=${sel.date}&start=${sel.start}&repeat=${sel.repeat}&count=${sel.count}`);
      if (mine !== seriesSeq) return;
      sel.freeDates = dates.filter((d) => d.free).map((d) => d.date);
      datesList.innerHTML = dates.map((d) => `<li class="${d.free ? 'ok' : 'no'}">${icon(d.free ? 'check' : 'x', 15)} <span>${esc(d.label)}</span>${d.free ? '' : `<small>${esc(d.reason)}, skipped</small>`}</li>`).join('');
    } catch (e) {
      if (mine === seriesSeq) datesList.innerHTML = `<li class="no">${esc(e.message)}</li>`;
    }
    renderSummary();
  }
  repeatWrap.querySelectorAll('[data-repeat]').forEach((b) => b.addEventListener('click', () => {
    sel.repeat = b.dataset.repeat;
    repeatWrap.querySelectorAll('[data-repeat]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    repeatMore.hidden = sel.repeat === 'once';
    loadSeries();
  }));
  $('#repeat-count', el).addEventListener('change', (e) => { sel.count = Number(e.target.value); loadSeries(); });

  async function loadSlots() {
    sel.start = null;
    renderSummary();
    if (!sel.date) { slotsEl.innerHTML = '<p class="muted" style="grid-column:1/-1;margin:0">Pick a day to see open times.</p>'; return; }
    slotsEl.innerHTML = '<p class="muted" style="grid-column:1/-1;margin:0">Loading times…</p>';
    const { slots } = await api(`/members/${m.id}/slots?date=${sel.date}&skillId=${sel.skillId}`);
    if (!slots.length) { slotsEl.innerHTML = '<p class="muted" style="grid-column:1/-1;margin:0">No open times this day. Try another day.</p>'; return; }
    slotsEl.innerHTML = slots.map((s) => `<button class="slot-btn" data-start="${s.start}" ${s.free ? '' : 'disabled title="Already booked"'}>${esc(fmtSlot(sel.date, s.start))}</button>`).join('');
  }

  function pickDate(d) {
    sel.date = d;
    datesEl.querySelectorAll('.date-btn').forEach((b) => b.classList.toggle('active', b.dataset.date === d));
    loadSlots();
  }

  datesEl.addEventListener('click', (e) => { const b = e.target.closest('.date-btn'); if (b && !b.disabled) pickDate(b.dataset.date); });
  slotsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.slot-btn');
    if (!b || b.disabled) return;
    sel.start = Number(b.dataset.start);
    slotsEl.querySelectorAll('.slot-btn').forEach((x) => x.classList.toggle('active', x === b));
    renderSummary();
    loadSeries();
  });
  el.querySelectorAll('input[name=skill]').forEach((r) => r.addEventListener('change', () => {
    sel.skillId = Number(r.value);
    modeWrap.innerHTML = '';
    sel.mode = null;
    loadSlots();
  }));
  el.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
    const radio = el.querySelector(`input[name=skill][value="${b.dataset.pick}"]`);
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
    $('#book', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  btn.addEventListener('click', () => requireLogin(async (me) => {
    if (me.id === m.id) return toast("You can't book yourself");
    // The two questions for the host are required: point at the first empty one
    for (const [id, msg] of [['#bk-goal', `Please tell ${m.name.split(' ')[0]} what you would like from this session`], ['#bk-about', 'Please write a line about yourself']]) {
      const box = $(id, el);
      box.classList.remove('invalid');
      if (box.value.trim().length < 5) {
        box.classList.add('invalid');
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        box.focus({ preventScroll: true });
        box.addEventListener('input', () => box.classList.remove('invalid'), { once: true });
        return toast(msg, 'bad');
      }
    }
    busy(btn, true, 'Sending request');
    try {
      const { booking, series } = await api('/bookings', { method: 'POST', body: { skillId: sel.skillId, date: sel.date, start: sel.start, mode: sel.mode, note: $('#note', el).value, goal: $('#bk-goal', el).value, about: $('#bk-about', el).value, linkedin: $('#bk-linkedin', el).value, repeat: sel.repeat, count: sel.count } });
      // Remember "about you" and LinkedIn for next time
      try { localStorage.setItem('bmh-book-about', $('#bk-about', el).value); localStorage.setItem('bmh-book-linkedin', $('#bk-linkedin', el).value); } catch { /* private mode */ }
      const s = skill();
      const modal = openModal(`<div class="success">
        <span class="tick">${icon('check', 40)}</span>
        <h2>Request sent</h2>
        <p><b>${esc(s.title)}</b> with ${esc(m.name)}<br>${series
          ? `${series.count} sessions, ${series.repeat === 'weekly' ? 'every' : 'every other'} ${fmtDate(sel.date, { weekday: 'long' })} at ${fmtMin(sel.start)} India time, from ${fmtDate(sel.date, { day: 'numeric', month: 'long' })}`
          : fmtWhen(sel.date, sel.start)}${isIST() ? '' : `<br><small class="muted">${esc(tzName())} · ${fmtDate(sel.date, { day: 'numeric', month: 'short' })}, ${fmtMin(sel.start)} India time</small>`}</p>
        ${series?.skipped?.length ? `<p class="muted small">Skipped because they weren't free: ${series.skipped.map((d) => esc(d.label)).join(', ')}</p>` : ''}
        <p class="muted">${first} will confirm shortly. The time is held for you and we've emailed you a calendar invite.</p>
        <div class="success-actions">
          <button class="btn btn-primary" id="ok-cal">${icon('calendarPlus', 18)} Add to calendar</button>
          <a class="btn" href="/bookings">${icon('calendar', 18)} My bookings</a>
        </div></div>`, { sheet: true });
      modal.el.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => modal.close()));
      $('#ok-cal', modal.el).addEventListener('click', () => { modal.close(); addToCalendar(booking); });
      $('#note', el).value = '';
      $('#bk-goal', el).value = '';
      busy(btn, false);
      loadSlots();
    } catch (err) {
      busy(btn, false);
      toast(err.message, 'bad');
      if (err.status === 409) loadSlots();
    }
  }));

  const pre = params.get('skill');
  if (pre && m.skills.some((s) => s.id === Number(pre))) {
    el.querySelector(`input[name=skill][value="${pre}"]`).checked = true;
    sel.skillId = Number(pre);
  }
  const firstOpen = days.find((d) => workDays.has(dateObj(d).getDay()));
  if (firstOpen) pickDate(firstOpen); else loadSlots();
}

// ---------- "You've booked Arjun before" ----------
const STATUS_TEXT = { pending: 'Awaiting reply', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled' };
const statusOf = (b) => (b.status === 'confirmed' && b.past ? ['done', 'Completed'] : b.status === 'pending' && b.past ? ['cancelled', 'Expired'] : [b.status, STATUS_TEXT[b.status] || b.status]);

/** On someone's page: your sessions with them (either way round), and their details on a click. */
async function bookedTogether(box, m) {
  let data;
  try { data = await api('/bookings'); } catch { return; }
  const mine = data.asClient.filter((b) => b.provider_id === m.id).map((b) => ({ ...b, role: 'you booked' }));
  const theirs = data.asProvider.filter((b) => b.client_id === m.id).map((b) => ({ ...b, role: 'they booked you' }));
  const list = [...mine, ...theirs].sort((a, b) => (b.date + String(b.start_min).padStart(4, '0')).localeCompare(a.date + String(a.start_min).padStart(4, '0')));
  if (!list.length || !document.body.contains(box)) return;
  const first = esc(m.name.split(' ')[0]);
  const next = list.filter((b) => !b.past && ['pending', 'confirmed'].includes(b.status)).at(-1);
  const last = list.find((b) => b.past && b.status === 'confirmed');
  const who = mine.length && theirs.length ? `You and ${first} have booked each other` : mine.length ? `You've booked ${first}` : `${first} has booked you`;
  box.innerHTML = `<button type="button" class="with-me">${icon('calendar', 18)}<span><b>${who} ${list.length} time${list.length === 1 ? '' : 's'}</b>
    <small>${next ? `Next: ${esc(fmtWhen(next.date, next.start_min, { weekday: 'short', day: 'numeric', month: 'short' }))}` : last ? `Last session: ${esc(fmtWhen(last.date, last.start_min, { weekday: 'short', day: 'numeric', month: 'short' }))}` : 'See the details'}</small></span>${icon('arrowRight', 16)}</button>`;
  box.querySelector('button').addEventListener('click', () => {
    const mm = openModal(`<h2>Your sessions with ${esc(m.name)}</h2>
      <p class="muted">${list.length} booking${list.length === 1 ? '' : 's'}, newest first.</p>
      <ul class="with-list">${list.map((b) => {
        const [cls, label] = statusOf(b);
        return `<li><div class="with-when"><b>${esc(fmtWhen(b.date, b.start_min, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</b>
          <small>${esc(b.skill_title)} · ${b.end_min - b.start_min} min · ${b.mode === 'online' ? 'Online' : 'In person'} · ${money(b.price)}</small>
          <small class="muted">${b.role === 'you booked' ? 'You booked' : `${first} booked you`}${b.created_at ? ` on ${esc(new Date(b.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))}` : ''}${b.note ? ` · “${esc(b.note)}”` : ''}${b.my_rating ? ` · you rated ${b.my_rating}★` : ''}</small></div>
          <span class="status ${cls}">${label}</span></li>`;
      }).join('')}</ul>
      <a class="btn btn-block" href="/bookings${theirs.length && !mine.length ? '?tab=requests' : '?tab=mine'}">${icon('calendar', 18)} Open my bookings</a>`, { sheet: true });
    mm.el.querySelector('a').addEventListener('click', () => mm.close());
  });
}
