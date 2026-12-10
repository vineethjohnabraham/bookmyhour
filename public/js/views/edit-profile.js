import { api } from '../api.js';
import { state, setMe } from '../state.js';
import { $, esc, icon, avatar, money, fmtHour, isIST, WEEKDAYS, MODE_TEXT, needLogin, openModal, confirmModal, toast, busy, pageBand } from '../ui.js';
import { resendVerification } from './account.js';
import { calendarPanel } from '../calendar-ui.js';
import { handleInput, wireHandle, sharePage, pageUrl } from '../handle-ui.js';
import { openPosterMaker } from '../poster-ui.js';
import { placeInput, wirePlace } from '../place-ui.js';
import { practicePicker, wirePracticePicker, refreshPractices } from '../practice-ui.js';
import { joinModal, visibilityChoice, addSocietyModal } from '../society-ui.js';

/**
 * Crop a picked image to a square (biased towards the top for portraits, where
 * faces usually are), shrink it to at most 480px and re-encode as JPEG.
 */
const fmtPhone = (p) => String(p || '').replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');

export async function squareJpeg(file, size = 480) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Please choose a JPG, PNG or WebP photo');
  if (file.size > 20 * 1024 * 1024) throw new Error('That photo is over 20 MB. Please choose a smaller one.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error("We couldn't read that photo. Please try another one."));
      i.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    const s = Math.min(w, h);
    const sx = (w - s) / 2;
    const sy = h > w ? (h - s) * 0.25 : 0;
    const out = Math.min(size, s);
    const c = document.createElement('canvas');
    c.width = c.height = out;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out, out);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, s, s, 0, 0, out, out);
    return c.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function editProfile(el) {
  if (!state.me) return needLogin(el, 'Log in to edit your profile');
  const [{ member }, { skills }] = await Promise.all([api(`/members/${state.me.id}`), api('/me/skills')]);
  const me = state.me;
  let mySkills = skills;
  let avail = member.availability.map((a) => ({ ...a }));
  const { categories } = state.meta;

  el.innerHTML = `
  ${pageBand('Your space', 'My <em>profile</em>', '', `<a class="btn" href="/member/${me.id}">${icon('eye', 18)} See my public profile</a>`)}

  <div class="container">
    <div class="edit-grid">
      <form class="panel" id="profile-form">
        <div class="panel-head"><h2>About you</h2></div>
        <div class="photo-edit">
          <span id="photo-preview">${avatar(me, 'photo')}</span>
          <div>
            <p class="label">Profile photo</p>
            <p class="muted">A clear photo of your face gets more bookings. JPG, PNG or WebP. We crop it to a square.</p>
            <div style="display:flex;gap:.5rem;flex-wrap:wrap">
              <button type="button" class="btn btn-sm btn-dark" id="photo-pick">${icon('camera', 16)} <span>${me.photo ? 'Change photo' : 'Upload photo'}</span></button>
              <button type="button" class="btn btn-sm btn-danger" id="photo-remove" ${me.photo ? '' : 'hidden'}>${icon('trash', 16)} Remove</button>
              <input type="file" id="photo-input" accept="image/jpeg,image/png,image/webp" hidden>
            </div>
          </div>
        </div>
        <label class="field"><span>Name</span><input name="name" value="${esc(me.name)}" maxlength="60" required></label>
        <label class="field"><span>Mobile number <small>(private: only you, the site admin, and your society committee see it)</small></span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" value="${esc(fmtPhone(me.phone))}" placeholder="e.g. 98765 43210" ${me.phone ? 'required' : ''}></label>
        <label class="field"><span>Tagline</span><input name="tagline" value="${esc(me.tagline)}" maxlength="120" placeholder="e.g. Certified yoga teacher · Gentle classes for all ages"></label>
        <label class="field"><span>About you</span><textarea name="bio" maxlength="1500" placeholder="Your story, experience and what people can expect.">${esc(me.bio)}</textarea></label>
        <div class="field"><span>Your area</span>${placeInput({ value: [me.locality, me.city].filter(Boolean).join(', ') })}</div>
        <label class="field"><span>Languages</span><input name="languages" value="${esc(me.languages)}" maxlength="100" placeholder="e.g. English, Hindi, Tamil"></label>
        <p class="label">I'd like to try</p>
        <div class="toggle-grid" id="interest-grid">
          ${categories.map((c) => `<label class="check"><input type="checkbox" name="interests" value="${c.id}" ${me.interests.includes(c.id) ? 'checked' : ''}> ${icon(c.id, 18)} ${esc(c.name)}</label>`).join('')}
        </div>
        <div class="add-interest">
          <input type="text" id="new-interest" maxlength="40" placeholder="Not listed? Add it, e.g. Pottery" autocomplete="off" aria-label="Add another practice">
          <button type="button" class="btn btn-sm" id="add-interest">${icon('plus', 16)} Add</button>
        </div>
        <div class="practice-status" id="interest-status" aria-live="polite"></div>
        <label class="check" style="margin:1.2rem 0 .4rem"><input type="checkbox" name="is_provider" ${me.is_provider ? 'checked' : ''}> ${icon('trophy', 18)} I offer sessions and want to be booked</label>
        <label class="check" style="margin:0 0 .4rem"><input type="checkbox" name="show_points" ${me.show_points !== false ? 'checked' : ''}> ${icon('sparkles', 18)} Show my points on my profile</label>
        <p class="small" style="margin:0 0 1.2rem"><a href="#my-sessions" class="more-link" id="go-sessions">${icon('plus', 15)} Add the sessions you offer in <b>My sessions</b></a></p>
        <button class="btn btn-primary btn-lg btn-block" type="submit">Save profile</button>
      </form>

      <div style="display:grid;gap:1.5rem">
        <div class="panel" id="society"><div class="panel-head"><h2>Your society</h2>${icon('home', 22)}</div><p class="muted">Loading…</p></div>
        <div class="panel points-panel" id="points"><div class="panel-head"><h2>Your points</h2>${icon('trophy', 22)}</div><p class="muted">Loading…</p></div>
        <div class="panel" id="page-link">
          <div class="panel-head"><h2>Your page link</h2>${icon('globe', 22)}</div>
          <p class="muted" style="margin-top:-.3rem">Choose a short link to share, so people can see your sessions and book you.</p>
          <form id="handle-form" novalidate>
            ${handleInput({ value: me.handle || '', placeholder: 'e.g. priya-yoga' })}
            <div class="share-row">
              <button class="btn btn-primary" type="submit">${me.handle ? 'Save link' : 'Create my link'}</button>
              <button class="btn" type="button" id="share-mine">${icon('send', 16)} Share my page</button>
              <button class="btn" type="button" id="poster-mine">${icon('camera', 16)} Make a poster</button>
              <a class="btn btn-ghost" id="view-mine" href="${me.handle ? `/${esc(me.handle)}` : `/member/${me.id}`}">${icon('eye', 16)} View</a>
            </div>
          </form>
        </div>

        <div class="panel">
          <div class="panel-head" id="my-sessions"><h2>My sessions</h2><button class="btn btn-sm btn-primary" id="add-skill">${icon('plus', 16)} Add</button></div>
          <div id="skills"></div>
        </div>

        <div class="panel">
          <div class="panel-head"><h2>Weekly hours ${isIST() ? '' : '<small class="tz-note">India time</small>'}</h2>${icon('clock', 22)}</div>
          <p class="muted">When can people book you? Slots start on the hour inside these times.</p>
          <div id="avail"></div>
          <button class="btn btn-dark btn-block" id="save-avail" style="margin-top:1.2rem">Save hours</button>
        </div>

        <div class="panel" id="calendar"><div class="panel-head"><h2>Calendar</h2></div><p class="muted">Loading…</p></div>

        <div class="panel">
          <div class="panel-head"><h2>Account</h2>${icon('lock', 22)}</div>
          <p style="margin:0 0 .3rem"><b>${esc(me.email)}</b></p>
          <p style="margin:0 0 1.3rem">${me.email_verified
            ? `<span class="verified yes">${icon('check', 15)} Email confirmed</span>`
            : `<span class="verified no">${icon('x', 15)} Not confirmed yet</span> · <button type="button" class="link-btn" id="acct-resend">Resend link</button>`}</p>
          <form id="pw-form" novalidate>
            <p class="label">Change password</p>
            <div class="form-error" hidden></div>
            <label class="field"><span>Current password</span><input name="current" type="password" autocomplete="current-password" required></label>
            <div class="row">
              <label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" placeholder="At least 8 characters" required></label>
              <label class="field"><span>Type it again</span><input name="confirm" type="password" autocomplete="new-password" required></label>
            </div>
            <button class="btn btn-dark btn-block" type="submit">Change password</button>
            <p class="muted small" style="margin:.8rem 0 0">This logs you out on your other devices. Forgot your current password? Log out and use “Forgot password?” to set a new one.</p>
          </form>
        </div>
      </div>
    </div>
  </div>`;

  // ----- photo -----
  const photoInput = $('#photo-input', el);
  const pickBtn = $('#photo-pick', el);
  const removeBtn = $('#photo-remove', el);
  const showPhoto = (user) => {
    $('#photo-preview', el).innerHTML = avatar(user, 'photo');
    $('span', pickBtn).textContent = user.photo ? 'Change photo' : 'Upload photo';
    removeBtn.hidden = !user.photo;
  };
  pickBtn.addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files[0];
    photoInput.value = '';
    if (!file) return;
    busy(pickBtn, true, 'Uploading');
    try {
      const image = await squareJpeg(file);
      const { user } = await api('/me/photo', { method: 'POST', body: { image } });
      setMe(user, state.counts);
      busy(pickBtn, false);
      showPhoto(user);
      toast('Photo updated', 'ok');
    } catch (err) {
      busy(pickBtn, false);
      toast(err.message, 'bad');
    }
  });
  removeBtn.addEventListener('click', async () => {
    if (!(await confirmModal('Remove your photo?', 'Your initials will show instead.', { okText: 'Remove', danger: true }))) return;
    try {
      const { user } = await api('/me/photo', { method: 'DELETE' });
      setMe(user, state.counts);
      showPhoto(user);
      toast('Photo removed');
    } catch (err) { toast(err.message, 'bad'); }
  });

  // ----- add a practice to "I'd like to try" -----
  const newInterest = $('#new-interest', el);
  const interestStatus = $('#interest-status', el);
  let interestTimer;
  newInterest.addEventListener('input', () => {
    clearTimeout(interestTimer);
    const q = newInterest.value.trim();
    if (q.length < 2) { interestStatus.innerHTML = ''; return; }
    interestTimer = setTimeout(async () => {
      const r = await api(`/categories/suggest?q=${encodeURIComponent(q)}`).catch(() => null);
      if (!r || newInterest.value.trim() !== q) return;
      interestStatus.className = 'practice-status';
      interestStatus.innerHTML = r.exact
        ? `${icon('check', 15)} <b>${esc(r.exact.name)}</b> is already listed. Add will tick it.`
        : r.suggestions.length ? `Did you mean ${r.suggestions.map((c) => `<button type="button" class="handle-chip" data-pick="${esc(c.id)}">${esc(c.name)}</button>`).join(' ')}? Otherwise Add creates <b>${esc(q)}</b>.`
          : `${icon('plus', 15)} Add creates <b>${esc(q)}</b> as a new practice.`;
      interestStatus.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => tickInterest(state.meta.categories.find((c) => c.id === b.dataset.pick))));
    }, 250);
  });
  function tickInterest(c) {
    if (!c) return;
    const grid = $('#interest-grid', el);
    let box = grid.querySelector(`input[name=interests][value="${CSS.escape(c.id)}"]`);
    if (!box) {
      grid.insertAdjacentHTML('beforeend', `<label class="check"><input type="checkbox" name="interests" value="${esc(c.id)}"> ${icon(c.id, 18)} ${esc(c.name)}</label>`);
      box = grid.querySelector(`input[name=interests][value="${CSS.escape(c.id)}"]`);
    }
    box.checked = true;
    newInterest.value = '';
    interestStatus.className = 'practice-status ok';
    interestStatus.innerHTML = `${icon('check', 15)} <b>${esc(c.name)}</b> ticked. Press <b>Save profile</b> to keep it.`;
  }
  $('#add-interest', el).addEventListener('click', async (ev) => {
    const btn = ev.currentTarget; // remember it: currentTarget is gone after awaiting
    const name = newInterest.value.trim();
    if (!name) return newInterest.focus();
    busy(btn, true, 'Adding');
    try {
      const { category, created } = await api('/categories', { method: 'POST', body: { name } });
      if (created) await refreshPractices(); // now listed for everyone
      tickInterest(category);
    } catch (err) { toast(err.message, 'bad'); }
    busy(btn, false);
  });
  newInterest.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#add-interest', el).click(); } });
  $('#go-sessions', el).addEventListener('click', (ev) => {
    ev.preventDefault();
    $('#my-sessions', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ----- page link -----
  const hForm = $('#handle-form', el);
  const handleState = wireHandle(hForm, { current: me.handle || '' });
  hForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = hForm.querySelector('[type=submit]');
    const hs = handleState();
    if (!hs.handle) return toast('Type the link you want first', 'bad');
    if (!hs.ok) return toast('That link is not available. Please choose another.', 'bad');
    busy(btn, true, 'Saving');
    try {
      const r = await api('/me/handle', { method: 'PUT', body: { handle: hs.handle } });
      setMe(r.user, state.counts);
      me.handle = r.user.handle;
      handleState.setCurrent(me.handle);
      $('#view-mine', el).href = `/${me.handle}`;
      btn.dataset.label = 'Save link';
      toast(`Your page is now ${pageUrl(me).replace(/^https?:\/\//, '')}`, 'ok', 6000);
    } catch (err) { toast(err.message, 'bad'); }
    busy(btn, false);
  });
  $('#share-mine', el).addEventListener('click', () => sharePage({ ...me, handle: me.handle }, { mine: true }));
  $('#poster-mine', el).addEventListener('click', () => openPosterMaker(me.id, { mine: true }));

  // ----- points -----
  drawPoints($('#points', el));
  drawSociety($('#society', el));

  // ----- calendar -----
  const calBox = $('#calendar', el);
  calendarPanel(calBox).catch(() => { calBox.querySelector('p').textContent = 'Could not load calendar settings.'; });
  if (location.hash === '#calendar') setTimeout(() => calBox.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);

  // ----- account -----
  $('#acct-resend', el)?.addEventListener('click', (e) => resendVerification(e.currentTarget));
  const pw = $('#pw-form', el);
  pw.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.form-error', pw);
    const show = (msg) => { err.textContent = msg; err.hidden = false; };
    err.hidden = true;
    const { current, password, confirm } = Object.fromEntries(new FormData(pw));
    if (!current) return show('Please enter your current password');
    if (password.length < 8) return show('New password must be at least 8 characters');
    if (password !== confirm) return show("The two new passwords don't match");
    const btn = $('button[type=submit]', pw);
    busy(btn, true, 'Saving');
    try {
      await api('/me/password', { method: 'POST', body: { current, password } });
      pw.reset();
      toast('Password changed', 'ok');
    } catch (e2) { show(e2.message); }
    busy(btn, false);
  });

  // ----- profile -----

  const placeState = wirePlace($('#profile-form', el));
  $('#profile-form', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = $('button[type=submit]', form);
    const fd = new FormData(form);
    const loc = placeState();
    if (loc.pending) return toast('Please choose your area from the list, or add it there as a new area', 'bad');
    busy(btn, true, 'Saving');
    try {
      const { user } = await api('/me', {
        method: 'PUT',
        body: {
          name: fd.get('name'), tagline: fd.get('tagline'), bio: fd.get('bio'),
          ...(String(fd.get('phone') || '').trim() && { phone: fd.get('phone') }),
          languages: fd.get('languages'), interests: fd.getAll('interests'),
          is_provider: fd.has('is_provider'),
          show_points: fd.has('show_points'),
          ...(loc.changed && { place: loc.place }), // only sent when they picked a new area (or cleared it)
        },
      });
      setMe(user, state.counts);
      toast('Profile saved', 'ok');
    } catch (err) { toast(err.message, 'bad'); }
    busy(btn, false);
  });

  // ----- skills -----
  const renderSkills = () => {
    $('#skills', el).innerHTML = mySkills.length ? mySkills.map((s) => `
      <div class="my-skill">
        <span class="session-ic c-${s.category}">${icon(s.category, 22)}</span>
        <div><b>${esc(s.title)}</b><div class="muted small">${money(s.price)} · ${s.duration} min · ${MODE_TEXT[s.mode]}</div></div>
        <button class="icon-btn" data-edit="${s.id}" aria-label="Edit ${esc(s.title)}">${icon('edit', 17)}</button>
        <button class="icon-btn danger" data-del="${s.id}" aria-label="Remove ${esc(s.title)}">${icon('trash', 17)}</button>
      </div>`).join('')
      : `<div class="empty" style="padding:1.5rem 1rem">${icon('plus', 36)}<p class="muted" style="margin:0">Add your first session so people can book you.</p></div>`;
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => skillModal(mySkills.find((s) => s.id === Number(b.dataset.edit)))));
    el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const s = mySkills.find((x) => x.id === Number(b.dataset.del));
      if (!(await confirmModal('Remove this session?', `"${s.title}" will no longer be bookable. Existing bookings stay as they are.`, { okText: 'Remove', danger: true }))) return;
      try {
        await api(`/me/skills/${s.id}`, { method: 'DELETE' });
        mySkills = mySkills.filter((x) => x.id !== s.id);
        renderSkills();
        toast('Session removed');
      } catch (err) { toast(err.message, 'bad'); }
    }));
  };

  function skillModal(skill) {
    const firstInterest = (state.me.interests || [])[0];
    const s = skill || { category: firstInterest || categories[0].id, title: '', description: '', price: 1000, duration: 60, mode: 'both' };
    const m = openModal(`
      <h2>${skill ? 'Edit session' : 'Add a session'}</h2>
      <form id="skill-form">
        <div class="field"><span>Practice</span>${practicePicker({ value: s.category })}</div>
        <label class="field"><span>Session title</span><input name="title" value="${esc(s.title)}" maxlength="80" placeholder="e.g. Beginner Strength Training" required></label>
        <label class="field"><span>What happens in the session?</span><textarea name="description" maxlength="600" placeholder="Describe what people will get.">${esc(s.description)}</textarea></label>
        <div class="row">
          <label class="field"><span>Price (₹)</span><input name="price" type="number" min="0" max="100000" step="50" value="${s.price}" required></label>
          <label class="field"><span>Length</span><select name="duration">${state.meta.durations.map((d) => `<option value="${d}" ${d === s.duration ? 'selected' : ''}>${d} minutes</option>`).join('')}</select></label>
        </div>
        <p class="label">Format</p>
        <div class="toggle-grid" style="margin-bottom:1.2rem">
          ${[['online', 'monitor'], ['in_person', 'pin'], ['both', 'globe']].map(([mo, ic]) => `<label class="check"><input type="radio" name="mode" value="${mo}" ${mo === s.mode ? 'checked' : ''}> ${icon(ic, 18)} ${MODE_TEXT[mo]}</label>`).join('')}
        </div>
        <button class="btn btn-primary btn-lg btn-block">${skill ? 'Save changes' : 'Add session'}</button>
      </form>`, { wide: true });
    const practiceState = wirePracticePicker($('#skill-form', m.el));
    $('#skill-form', m.el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target));
      const pr = practiceState();
      if (pr.pending) return toast('Type the name of the new practice', 'bad');
      delete fd.category;
      const btn = $('button', e.target);
      busy(btn, true, 'Saving');
      try {
        const body = { ...fd, ...pr, price: Number(fd.price), duration: Number(fd.duration) };
        const r = skill
          ? await api(`/me/skills/${skill.id}`, { method: 'PUT', body })
          : await api('/me/skills', { method: 'POST', body });
        mySkills = skill ? mySkills.map((x) => (x.id === skill.id ? r.skill : x)) : [...mySkills, r.skill];
        if (!skill && !state.me.is_provider) {
          state.me.is_provider = true;
          $('[name=is_provider]', el).checked = true;
        }
        if (pr.newCategory) await refreshPractices(); // the new practice now shows for everyone
        renderSkills();
        m.close();
        toast(skill ? 'Session updated' : 'Session added', 'ok');
        if (!skill && !avail.length) toast('Next: set your weekly hours so people can book you');
      } catch (err) { busy(btn, false); toast(err.message, 'bad'); }
    });
  }
  $('#add-skill', el).addEventListener('click', () => skillModal(null));
  renderSkills();

  // ----- availability -----
  const hourOpts = (sel, from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .map((h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${fmtHour(h)}</option>`).join('');

  function renderAvail() {
    $('#avail', el).innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => {
      const ranges = avail.map((a, i) => ({ ...a, i })).filter((a) => a.weekday === d);
      return `<div class="day-row">
        <b>${WEEKDAYS[d]}</b>
        <div class="ranges">
          ${ranges.map((r) => `<div class="range">
            <select data-i="${r.i}" data-k="start_hour" aria-label="${WEEKDAYS[d]} start">${hourOpts(r.start_hour, 0, 23)}</select> to
            <select data-i="${r.i}" data-k="end_hour" aria-label="${WEEKDAYS[d]} end">${hourOpts(r.end_hour, 1, 24)}</select>
            <button type="button" class="icon-btn danger" data-rm="${r.i}" aria-label="Remove time range">${icon('x', 16)}</button>
          </div>`).join('')}
          <button type="button" class="link-btn" data-add="${d}">${icon('plus', 15)} ${ranges.length ? 'More hours' : 'Open this day'}</button>
        </div>
      </div>`;
    }).join('');
    el.querySelectorAll('#avail select').forEach((s) => s.addEventListener('change', () => { avail[Number(s.dataset.i)][s.dataset.k] = Number(s.value); }));
    el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { avail.splice(Number(b.dataset.rm), 1); renderAvail(); }));
    el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      const d = Number(b.dataset.add);
      const has = avail.filter((a) => a.weekday === d);
      avail.push(has.length ? { weekday: d, start_hour: 17, end_hour: 20 } : { weekday: d, start_hour: 9, end_hour: 13 });
      renderAvail();
    }));
  }
  renderAvail();

  $('#save-avail', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true, 'Saving');
    try {
      const r = await api('/me/availability', { method: 'PUT', body: { slots: avail } });
      avail = r.availability.map((a) => ({ ...a }));
      renderAvail();
      toast('Hours saved', 'ok');
    } catch (err) { toast(err.message, 'bad'); }
    busy(btn, false);
  });
}

// ---------- points ----------
const fmtDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export async function drawPoints(box) {
  if (!box) return;
  try {
    const p = await api('/me/points');
    const head = box.querySelector('.panel-head').outerHTML;
    box.innerHTML = `${head}
      <div class="pts-top">
        <div><b class="pts-big">${p.points.toLocaleString('en-IN')}</b><span class="muted"> points</span></div>
        <span class="lvl lvl-${p.level.toLowerCase()}">${icon('trophy', 15)} ${p.level}</span>
      </div>
      <div class="pts-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.progress}" aria-label="Progress to the next level"><i style="width:${p.progress}%"></i></div>
      <p class="muted small" style="margin:.4rem 0 1rem">${p.next ? `${p.next.needed.toLocaleString('en-IN')} more to reach <b>${p.next.name}</b>` : 'Top level reached. Well done!'} · ${p.sessions} session${p.sessions === 1 ? '' : 's'}, ${Math.round(p.minutes / 6) / 10} hours</p>
      <p class="pts-rule">${icon('sparkles', 16)} <span>Earn <b>${p.rule.per30} points for every 30 minutes</b> of a finished session, whether you give it or take it. A 1-hour session earns ${p.rule.per30 * 2}.</span></p>
      ${p.history.length ? `<ul class="pts-list">${p.history.map((h) => `<li><span><b>${esc(h.title)}</b><small>${h.role === 'gave' ? 'Gave to' : 'With'} ${esc(h.with)} · ${fmtDay(h.date)} · ${h.minutes} min</small></span><b class="plus">+${h.points}</b></li>`).join('')}</ul>`
        : '<p class="muted small" style="margin:0">No finished sessions yet. Your points appear here after your first one.</p>'}`;
  } catch (e) {
    box.querySelector('p').textContent = e.message;
  }
}

/** "Your society": join one, change flat number or who sees you, or leave. */
async function drawSociety(box) {
  const head = box.querySelector('.panel-head').outerHTML;
  const me = state.me;
  const soc = me.society;
  let societies = [];
  try { ({ societies } = await api('/societies')); } catch { /* shown below */ }
  if (!soc || soc.status === 'rejected') {
    box.innerHTML = head + (soc?.status === 'rejected' ? `<p class="place-status bad">The ${esc(soc.name)} committee couldn't confirm you. Speak to them, then ask again.</p>` : '') + (societies.length
      ? `<p class="muted">Live in one of these apartment societies? Join it to book your neighbours, and choose whether everyone can see you or only your society.</p>
        <div class="filter-row"><select class="input" id="soc-pick" aria-label="Society"><option value="">Choose your society…</option>${societies.map((s) => `<option value="${s.id}">${esc(s.name)}${s.locality || s.city ? ` (${esc([s.locality, s.city].filter(Boolean).join(', '))})` : ''}</option>`).join('')}</select>
        <button class="btn btn-primary" type="button" id="soc-go">Ask to join</button></div>
        <p class="muted small">Your society isn't listed? <button type="button" class="link-btn" id="soc-add">Add your society</button> and we'll check it.</p>`
      : `<p class="muted">Live in an apartment society? Add it to BookMyHour. Once we've checked it, you run it: choose the committee and approve neighbours as they join.</p>
        <button class="btn btn-primary" type="button" id="soc-add">${icon('plus', 16)} Add my society</button>`);
    $('#soc-go', box)?.addEventListener('click', () => {
      const s = societies.find((x) => x.id === Number($('#soc-pick', box).value));
      if (!s) return toast('Choose your society first', 'bad');
      joinModal(s, { onDone: () => drawSociety(box) });
    });
    $('#soc-add', box)?.addEventListener('click', () => addSocietyModal({ onDone: () => drawSociety(box) }));
    return;
  }
  // They asked to add a new society: it's with the BookMyHour team
  if (soc.listing === 'pending') {
    box.innerHTML = head + `
      <p>${icon('clock', 16)} We're checking <b>${esc(soc.name)}</b>. Once it's approved it goes live and you become its society admin. We'll email you.</p>
      <button class="btn btn-sm btn-danger" type="button" id="soc-leave">Withdraw request</button>`;
    $('#soc-leave', box).addEventListener('click', async () => {
      if (!(await confirmModal(`Withdraw ${soc.name}?`, "We'll stop checking it. You can add it again later.", { okText: 'Withdraw', danger: true }))) return;
      try { const { user } = await api('/me/society/leave', { method: 'POST' }); setMe(user, state.counts); toast('Request withdrawn'); drawSociety(box); }
      catch (err) { toast(err.message, 'bad'); }
    });
    return;
  }
  const role = { admin: 'Society admin', committee: 'Committee member', member: 'Resident' }[soc.role] || 'Resident';
  box.innerHTML = head + `
    <p>${soc.status === 'approved'
      ? `${icon('check', 16)} <b>${esc(soc.name)}</b> · ${role} · <a href="/society/${esc(soc.slug)}">Open society page</a>`
      : `${icon('clock', 16)} <b>${esc(soc.name)}</b> · waiting for the committee to confirm you`}</p>
    <form id="soc-form" novalidate>
      <label class="field"><span>Flat or house number <small>(only your committee and the site admin see it)</small></span><input name="flat" maxlength="30" value="${esc(me.flat)}" placeholder="e.g. B-1204"></label>
      ${visibilityChoice(me.visibility)}
      <div class="place-add-actions"><button class="btn btn-primary btn-sm" type="submit">Save</button>${soc.role === 'admin' && soc.status === 'approved' ? '' : '<button class="btn btn-sm btn-danger" type="button" id="soc-leave">Leave society</button>'}</div>
    </form>`;
  $('#soc-form', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { user } = await api('/me/society', { method: 'PUT', body: { flat: e.target.flat.value, visibility: e.target.visibility.value } });
      setMe(user, state.counts);
      toast(user.visibility === 'society' ? `Saved. Only ${soc.name} residents can see you now.` : 'Saved. Everyone can see you.', 'ok');
    } catch (err) { toast(err.message, 'bad'); }
  });
  $('#soc-leave', box)?.addEventListener('click', async () => {
    if (!(await confirmModal(`Leave ${soc.name}?`, 'You stay on BookMyHour and everyone can see you again. You can ask to join again later.', { okText: 'Leave', danger: true }))) return;
    try { const { user } = await api('/me/society/leave', { method: 'POST' }); setMe(user, state.counts); toast('You left the society'); drawSociety(box); }
    catch (err) { toast(err.message, 'bad'); }
  });
}
