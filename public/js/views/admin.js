// Admin page: overview numbers, everyone's accounts, all bookings, sample practitioners.
import { api } from '../api.js';
import { state, setMe } from '../state.js';
import { $, esc, icon, avatar, money, fmtMin, fmtDate, openModal, confirmModal, toast, busy, pageBand, needLogin, navigate, cat } from '../ui.js';
import { squareJpeg } from './edit-profile.js';
import { activity, emails } from './admin-engage.js';

const fmtPhone = (p) => String(p || '').replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');
const STATUS = { pending: 'Awaiting reply', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled' };

export async function adminPage(el, { params }) {
  if (!state.me) return needLogin(el, 'Log in to open the admin page');
  if (!state.me.is_admin) {
    el.innerHTML = `<div class="container"><div class="empty" style="margin-top:3rem">${icon('lock', 44)}
      <h3>This page is for site admins</h3><a class="btn btn-primary" href="/">Go home</a></div></div>`;
    return;
  }
  const tab = ['overview', 'approvals', 'people', 'activity', 'emails', 'bookings', 'societies', 'practices', 'areas', 'samples'].includes(params.get('tab')) ? params.get('tab') : 'overview';
  const { users: waiting } = await api('/admin/approvals');
  el.innerHTML = `
    ${pageBand('Admin', 'Site <em>admin</em>', 'Everything on BookMyHour.in at a glance.')}
    <div class="container">
      <div class="seg admin-tabs" role="tablist">
        ${[['overview', 'Overview'], ['approvals', 'Approvals'], ['people', 'People'], ['activity', 'Activity'], ['emails', 'Emails'], ['bookings', 'Bookings'], ['societies', 'Societies'], ['practices', 'Practices'], ['areas', 'Areas'], ['samples', 'Sample practitioners']]
          .map(([k, l]) => `<button role="tab" data-tab="${k}" class="${k === tab ? 'active' : ''}" aria-selected="${k === tab}">${l}${k === 'approvals' && waiting.length ? `<span class="count" aria-label="${waiting.length} waiting">${waiting.length}</span>` : ''}</button>`).join('')}
      </div>
      <div id="admin-body" class="admin-body"></div>
    </div>`;
  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => navigate(`/admin?tab=${b.dataset.tab}`, { replace: true })));
  const body = $('#admin-body', el);
  await ({ overview, approvals, people, activity, emails, bookings, societies, practices, areas, samples })[tab](body);
}

// ---------------------------------------------------------------- overview
async function overview(body) {
  const s = await api('/admin/stats');
  const tile = (n, label, sub = '') => `<div class="a-tile"><b>${Number(n).toLocaleString('en-IN')}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  body.innerHTML = `
    ${s.users.pending ? `<a class="a-tile alert" href="/admin?tab=approvals" style="margin-bottom:1rem;text-decoration:none;color:inherit;max-width:22rem"><b>${s.users.pending}</b><span>Waiting for your approval</span><small>Open the Approvals tab</small></a>` : ''}
    <h2 class="a-h">People</h2>
    <div class="a-tiles">
      ${tile(s.users.total, 'Members', `${s.users.newThisWeek} new this week`)}
      ${tile(s.users.practitioners, 'Practitioners', `${s.sessions} sessions listed`)}
      ${tile(s.users.verified, 'Emails confirmed')}
      ${tile(s.users.demo, 'Sample accounts')}
    </div>
    <h2 class="a-h">Bookings</h2>
    <div class="a-tiles">
      ${tile(s.bookings.total, 'All bookings', `${s.bookings.newThisWeek} new this week`)}
      ${tile(s.bookings.pending, 'Awaiting reply')}
      ${tile(s.bookings.confirmed, 'Confirmed', `${s.bookings.upcoming} upcoming`)}
      ${tile(s.bookings.declined + s.bookings.cancelled, 'Declined or cancelled')}
    </div>
    <h2 class="a-h">Activity</h2>
    <div class="a-tiles">
      ${tile(s.messages, 'Messages sent')}
      ${tile(s.reviews, 'Reviews')}
    </div>
    <h2 class="a-h">Latest booking requests</h2>
    ${s.latestRequests.length ? `<div class="a-list a-requests">${s.latestRequests.map((b) => `
      <div class="a-row">
        <div class="a-main">
          <div><a href="/member/${b.client_id}" target="_blank" rel="noopener"><b>${esc(b.client_name)}</b></a> asked <a href="/member/${b.provider_id}" target="_blank" rel="noopener"><b>${esc(b.provider_name)}</b></a> for <b>${esc(b.title)}</b> <span class="status ${b.status}">${STATUS[b.status]}</span></div>
          <small>${b.series_id ? `${b.series_count} repeating sessions from ` : ''}${fmtDate(b.date)} at ${fmtMin(b.start_min)} · requested ${new Date(b.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small>
        </div>
      </div>`).join('')}</div>
      <p class="small"><a class="more-link" href="/admin?tab=bookings">See all bookings</a></p>` : '<p class="muted">No booking requests yet.</p>'}
    <h2 class="a-h">Google Meet</h2>
    <div id="a-meet" class="panel a-mail"><p class="muted">Loading…</p></div>
    <h2 class="a-h">Email check</h2>
    <div id="a-mail" class="panel a-mail"><p class="muted">Loading…</p></div>
    ${s.topLocalities.length ? `<h2 class="a-h">Top localities</h2>
      <div class="a-bars">${s.topLocalities.map((l) => `<div><span>${esc(l.locality)}</span><i style="--w:${Math.round((Number(l.n) / Number(s.topLocalities[0].n)) * 100)}%"></i><b>${l.n}</b></div>`).join('')}</div>` : ''}`;
  mailCheck($('#a-mail', body)).catch((e) => { $('#a-mail', body).innerHTML = `<p class="bad-text">${esc(e.message)}</p>`; });
  meetPanel($('#a-meet', body)).catch((e) => { $('#a-meet', body).innerHTML = `<p class="bad-text">${esc(e.message)}</p>`; });
}

// ---------------------------------------------------------------- email check
async function mailCheck(box) {
  const m = await api('/admin/mail');
  const row = (ok, label, value) => `<li class="${ok ? 'ok' : 'no'}">${icon(ok ? 'check' : 'x', 16)}<span><b>${label}</b> ${value}</span></li>`;
  box.innerHTML = `
    <ul class="a-checks">
      ${row(m.smtp, 'Sending email:', m.smtp ? `on, through ${esc(m.host)}:${m.port} as ${esc(m.user || '(no login)')}` : 'off. SMTP_HOST is not set, so emails are only saved on the server and nobody receives them.')}
      ${row(m.adminEmails.length > 0, 'Admin alerts go to:', m.adminEmails.length ? `${m.adminEmails.map(esc).join(', ')} <span class="muted">(${m.alertSource === 'env' ? 'from ADMIN_EMAIL on the server' : 'saved on this page'})</span>` : 'nobody yet, so no new-member or approval emails are sent. Type your address below and press Save.')}
      ${row(true, 'Sent from:', esc(m.from))}
      ${row(/^https:\/\//.test(m.appUrl), 'Links in emails open:', esc(m.appUrl))}
      ${row(true, 'New members need approval:', m.approval ? 'yes' : 'no')}
      ${row(true, 'App last started:', new Date(m.startedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}
      ${row(true, 'Settings the app can see:', m.settings.length ? m.settings.map(esc).join(', ') : 'none')}
    </ul>
    <form id="a-alerts" class="a-alerts" novalidate>
      <label class="field"><span>Send new-member and approval emails to</span>
        <input name="emails" type="text" inputmode="email" autocomplete="email" placeholder="you@gmail.com (separate several with commas)" value="${esc((m.savedAlertEmails || []).join(', '))}" ${m.alertSource === 'env' ? 'disabled' : ''}></label>
      <button class="btn" type="submit" ${m.alertSource === 'env' ? 'disabled' : ''}>Save</button>
      ${m.alertSource === 'env' ? '<p class="muted small" style="flex-basis:100%;margin:0">Set by ADMIN_EMAIL in the server settings. Remove that setting to change it here.</p>' : ''}
    </form>
    <div class="a-mail-actions">
      <button class="btn btn-primary" id="a-mail-test" ${m.adminEmails.length ? '' : 'disabled'}>${icon('message', 16)} Send a test email</button>
      <span class="muted small" id="a-mail-result"></span>
    </div>
    <details class="a-log"><summary>Recent email log (${m.log.length} lines)</summary>
      <pre>${m.log.length ? m.log.map((l) => esc(l)).reverse().join('\n') : 'Nothing logged yet.'}</pre></details>`;
  $('#a-alerts', box)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    busy(btn, true, 'Saving');
    try {
      const r = await api('/admin/mail/alerts', { method: 'PUT', body: { emails: e.target.emails.value } });
      toast(r.adminEmails.length ? `Admin emails will go to ${r.adminEmails.join(', ')}` : 'Admin alert address removed', 'ok');
      mailCheck(box);
    } catch (err) { toast(err.message, 'bad'); busy(btn, false); }
  });
  $('#a-mail-test', box)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const out = $('#a-mail-result', box);
    busy(btn, true, 'Sending');
    try {
      const r = await api('/admin/mail/test', { method: 'POST' });
      out.textContent = r.smtp ? `Sent to ${r.to.join(', ')}. Check the inbox, and the Spam and Promotions folders.` : 'Saved to the dev mailbox (no SMTP on this computer).';
      out.className = 'small ok-text';
    } catch (err) {
      out.textContent = err.message;
      out.className = 'small bad-text';
    }
    busy(btn, false);
    mailCheck(box).then(() => { const o = $('#a-mail-result', box); if (o) { o.textContent = out.textContent; o.className = out.className; } });
  });
}

// ---------------------------------------------------------------- approvals
async function approvals(body, show = 'pending') {
  const { users } = await api(`/admin/approvals?show=${show}`);
  const joined = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  body.innerHTML = `
    <div class="a-approve-bulk">
      <p class="muted" style="margin:0">${show === 'pending'
        ? 'New members wait here until you approve them. Until then they are hidden from the site and cannot book. Approving emails them to say they are in.'
        : 'People you rejected. They cannot log in. You can still approve them.'}</p>
      <div class="seg" role="group" aria-label="Show">
        <button data-show="pending" class="${show === 'pending' ? 'active' : ''}">Waiting</button>
        <button data-show="rejected" class="${show === 'rejected' ? 'active' : ''}">Rejected</button>
      </div>
    </div>
    ${show === 'pending' && users.length > 1 ? `<button class="btn btn-primary" id="a-approve-all" style="margin-bottom:1rem">${icon('check', 16)} Approve all ${users.length}</button>` : ''}
    <div class="a-list">${users.length ? users.map((u) => `
      <div class="a-row" data-id="${u.id}">
        ${avatar(u, 'md')}
        <div class="a-main">
          <div><b>${esc(u.name)}</b>${u.email_verified ? '<span class="a-tag">Email confirmed</span>' : '<span class="a-tag warn">Email not confirmed</span>'}${u.society_name
            ? ({ approved: `<span class="a-tag">${esc(u.society_name)}: committee approved</span>`, pending: `<span class="a-tag warn">${esc(u.society_name)}: waiting for committee</span>`, rejected: `<span class="a-tag warn">${esc(u.society_name)}: committee declined</span>` })[u.society_status] || '' : ''}</div>
          <small>${esc(u.email)}${u.phone ? ` · <a href="tel:${esc(u.phone)}">${esc(fmtPhone(u.phone))}</a>` : ''}${u.flat ? ` · Flat ${esc(u.flat)}` : ''}</small>
          <small>${[u.locality, u.city].filter(Boolean).map(esc).join(', ') || 'No location'} · ${u.is_provider || u.skill_count ? `Practitioner${u.interests ? ` (${esc(cat(u.interests.split(',')[0]).name)})` : ''}${u.skill_count ? `, ${u.skill_count} session${u.skill_count === 1 ? '' : 's'}` : ''}` : 'Member, here to book'} · joined ${joined(u.created_at)}</small>
          ${u.tagline ? `<small>“${esc(u.tagline)}”</small>` : ''}
        </div>
        <div class="a-actions">
          <button class="btn btn-sm btn-primary" data-decide="approve">${icon('check', 16)} Approve</button>
          ${show === 'pending' ? '<button class="btn btn-sm btn-danger" data-decide="reject">Reject</button>' : ''}
          <a class="btn btn-sm btn-ghost" href="/member/${u.id}" target="_blank" rel="noopener">Profile</a>
        </div>
      </div>`).join('') : `<div class="empty">${icon('check', 40)}<h3>${show === 'pending' ? 'Nobody is waiting' : 'Nobody rejected'}</h3><p class="muted">${show === 'pending' ? "You'll get an email with an approval link whenever someone new joins." : ''}</p></div>`}</div>`;

  const refreshBadge = async () => {
    const { users: w } = await api('/admin/approvals');
    const tabBtn = document.querySelector('.admin-tabs [data-tab="approvals"]');
    if (tabBtn) tabBtn.innerHTML = `Approvals${w.length ? `<span class="count">${w.length}</span>` : ''}`;
  };
  body.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => approvals(body, b.dataset.show)));
  body.querySelectorAll('[data-decide]').forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.closest('.a-row').dataset.id);
    const u = users.find((x) => x.id === id);
    const decision = b.dataset.decide;
    if (decision === 'reject' && !(await confirmModal(`Reject ${u.name}?`, 'They will be logged out and unable to log in. They are not emailed. You can approve them later from Rejected.', { okText: 'Reject', danger: true }))) return;
    busy(b, true, '');
    try {
      await api(`/admin/users/${id}/approval`, { method: 'POST', body: { decision } });
      toast(decision === 'approve' ? `${u.name} approved and emailed` : `${u.name} rejected`, decision === 'approve' ? 'ok' : undefined);
      await approvals(body, show);
      refreshBadge();
    } catch (err) { toast(err.message, 'bad'); busy(b, false); }
  }));
  $('#a-approve-all', body)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmModal(`Approve all ${users.length}?`, 'Each of them gets an email saying they are in.', { okText: 'Approve all' }))) return;
    busy(btn, true, 'Approving');
    for (const u of users) await api(`/admin/users/${u.id}/approval`, { method: 'POST', body: { decision: 'approve' } }).catch(() => {});
    toast(`Approved ${users.length} people`, 'ok');
    await approvals(body, show);
    refreshBadge();
  });
}

// ---------------------------------------------------------------- people
async function people(body) {
  body.innerHTML = `
    <div class="a-toolbar">
      <input class="input" id="a-q" type="search" placeholder="Search name, email or locality" aria-label="Search people">
      <select class="input" id="a-filter" aria-label="Show">
        <option value="all">Everyone</option><option value="real">Real members</option>
        <option value="demo">Sample accounts</option><option value="unverified">Email not confirmed</option>
        <option value="pending">Waiting for approval</option><option value="rejected">Rejected</option>
      </select>
    </div>
    <p class="muted small" id="a-count"></p>
    <div id="a-list" class="a-list"></div>`;
  const list = $('#a-list', body);
  let timer;
  const load = async () => {
    const q = $('#a-q', body).value.trim();
    const filter = $('#a-filter', body).value;
    const { users } = await api(`/admin/users?q=${encodeURIComponent(q)}&filter=${filter}`);
    $('#a-count', body).textContent = `${users.length}${users.length === 500 ? '+' : ''} ${users.length === 1 ? 'person' : 'people'}`;
    list.innerHTML = users.length ? users.map((u) => `
      <div class="a-row" data-id="${u.id}">
        ${avatar(u, 'md')}
        <div class="a-main">
          <div><b>${esc(u.name)}</b>${u.is_admin ? '<span class="a-tag admin">Admin</span>' : ''}${u.is_demo ? '<span class="a-tag">Sample</span>' : ''}${u.email_verified ? '' : '<span class="a-tag warn">Not confirmed</span>'}${u.approval === 'pending' ? '<span class="a-tag pending">Waiting approval</span>' : u.approval === 'rejected' ? '<span class="a-tag rejected">Rejected</span>' : ''}</div>
          <small>${esc(u.email)}${u.phone ? ` · <a href="tel:${esc(u.phone)}">${esc(fmtPhone(u.phone))}</a>` : ' · no phone'}</small>
          <small>${[u.locality, u.city].filter(Boolean).map(esc).join(', ') || 'No location'} · ${u.is_provider || u.skill_count ? `Practitioner, ${u.skill_count} session${u.skill_count === 1 ? '' : 's'}` : 'Member'} · ${u.booking_count} booking${u.booking_count === 1 ? '' : 's'} · joined ${new Date(u.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
        </div>
        <div class="a-actions">
          <button class="btn btn-sm" data-act="edit">${icon('edit', 16)} Edit</button>
          <button class="btn btn-sm" data-act="password">${icon('lock', 16)} Password</button>
          ${u.id === state.me.id ? '' : `<button class="btn btn-sm" data-act="login-as">${icon('eye', 16)} Log in as</button>
          <a class="btn btn-sm btn-ghost" href="/member/${u.id}" target="_blank" rel="noopener">Profile</a>
          <button class="btn btn-sm btn-danger" data-act="delete" aria-label="Delete ${esc(u.name)}">${icon('trash', 16)}</button>`}
        </div>
      </div>`).join('') : '<p class="muted">Nobody matches.</p>';
    list.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      const id = Number(b.closest('.a-row').dataset.id);
      const u = users.find((x) => x.id === id);
      ({ edit: editUser, password: passwordUser, 'login-as': loginAs, delete: deleteUser })[b.dataset.act](u, load, b);
    }));
  };
  $('#a-q', body).addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 250); });
  $('#a-filter', body).addEventListener('change', load);
  await load();
}

async function editUser(u, reload) {
  const { user } = await api(`/admin/users/${u.id}`);
  const m = openModal(`
    <h2>Edit ${esc(user.name)}</h2>
    <div class="photo-edit a-photo">
      <span id="a-photo-preview">${avatar(user, 'photo')}</span>
      <div>
        <p class="label">Profile photo</p>
        <p class="muted small">JPG, PNG or WebP. It's cropped to a square and saved straight away.</p>
        <div class="a-photo-actions">
          <button type="button" class="btn btn-sm btn-dark" id="a-photo-pick">${icon('camera', 16)} <span>${user.photo ? 'Change photo' : 'Upload photo'}</span></button>
          <button type="button" class="btn btn-sm btn-danger" id="a-photo-remove" ${user.photo ? '' : 'hidden'}>${icon('trash', 16)} Remove</button>
          <input type="file" id="a-photo-input" accept="image/jpeg,image/png,image/webp" hidden>
        </div>
      </div>
    </div>
    <form id="a-edit" novalidate>
      <div class="form-error" hidden></div>
      <div class="row">
        <label class="field"><span>Name</span><input name="name" value="${esc(user.name)}" maxlength="60" required></label>
        <label class="field"><span>Email</span><input name="email" type="email" value="${esc(user.email)}" maxlength="120" required></label>
      </div>
      <label class="field"><span>Mobile number</span><input name="phone" type="tel" inputmode="tel" value="${esc(fmtPhone(user.phone))}" maxlength="20" placeholder="e.g. 98765 43210"></label>
      <label class="field"><span>Tagline</span><input name="tagline" value="${esc(user.tagline)}" maxlength="120"></label>
      <label class="field"><span>About</span><textarea name="bio" maxlength="1500">${esc(user.bio)}</textarea></label>
      <div class="row">
        <label class="field"><span>City</span><input name="city" value="${esc(user.city)}" maxlength="40"></label>
        <label class="field"><span>Locality</span><input name="locality" value="${esc(user.locality)}" maxlength="60"></label>
      </div>
      <label class="field"><span>Languages</span><input name="languages" value="${esc(user.languages)}" maxlength="100"></label>
      <div class="toggle-grid" style="margin-bottom:1rem">
        <label class="check"><input type="checkbox" name="is_provider" ${user.is_provider ? 'checked' : ''}> Offers sessions</label>
        <label class="check"><input type="checkbox" name="email_verified" ${user.email_verified ? 'checked' : ''}> Email confirmed</label>
      </div>
      <button class="btn btn-primary btn-block" type="submit">Save changes</button>
    </form>
    ${user.skills.length ? `<h3 class="a-sub">Sessions</h3><ul class="a-mini">${user.skills.map((s) => `<li>${esc(s.title)} <span class="muted">· ${esc(cat(s.category).name)} · ${money(s.price)} · ${s.duration} min</span></li>`).join('')}</ul>
      <p class="muted small">To change sessions or hours, use <b>Log in as</b> and edit their profile.</p>` : ''}
    ${user.bookings.length ? `<h3 class="a-sub">Recent bookings</h3><ul class="a-mini">${user.bookings.slice(0, 10).map((b) => `<li>${fmtDate(b.date)} ${fmtMin(b.start_min)} · ${esc(b.title)} · ${esc(b.provider_name)} ← ${esc(b.client_name)} <span class="status ${b.status}">${STATUS[b.status]}</span></li>`).join('')}</ul>` : ''}`, { wide: true });
  // photo
  const pick = $('#a-photo-pick', m.el), input = $('#a-photo-input', m.el), remove = $('#a-photo-remove', m.el);
  const showPhoto = (photo) => {
    user.photo = photo;
    $('#a-photo-preview', m.el).innerHTML = avatar(user, 'photo');
    $('span', pick).textContent = photo ? 'Change photo' : 'Upload photo';
    remove.hidden = !photo;
    reload();
  };
  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    busy(pick, true, 'Uploading');
    let saved = null;
    try {
      saved = (await api(`/admin/users/${u.id}/photo`, { method: 'POST', body: { image: await squareJpeg(file) } })).photo;
      toast(`Photo saved for ${user.name}`, 'ok');
    } catch (err) { toast(err.message, 'bad'); }
    busy(pick, false); // restores the button first, so the label below sticks
    if (saved) showPhoto(saved);
  });
  remove.addEventListener('click', async () => {
    if (!(await confirmModal(`Remove ${user.name}'s photo?`, 'Their initials will show instead.', { okText: 'Remove photo', danger: true }))) return;
    try { await api(`/admin/users/${u.id}/photo`, { method: 'DELETE' }); showPhoto(''); toast('Photo removed'); } catch (err) { toast(err.message, 'bad'); }
  });

  const form = $('#a-edit', m.el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    const f = Object.fromEntries(new FormData(form));
    busy(btn, true, 'Saving');
    try {
      await api(`/admin/users/${u.id}`, { method: 'PUT', body: { ...f, is_provider: !!f.is_provider, email_verified: !!f.email_verified } });
      m.close();
      toast('Saved', 'ok');
      reload();
    } catch (err) {
      const box = $('.form-error', form);
      box.textContent = err.message;
      box.hidden = false;
      busy(btn, false);
    }
  });
}

function passwordUser(u) {
  const m = openModal(`
    <h2>Password for ${esc(u.name)}</h2>
    <p class="muted">${esc(u.email)}</p>
    <form id="a-pw" novalidate>
      <div class="form-error" hidden></div>
      <label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" placeholder="At least 8 characters"></label>
      <button class="btn btn-primary btn-block" type="submit">Set this password</button>
    </form>
    <div class="or-line"><span>or</span></div>
    <button class="btn btn-block" id="a-send">${icon('message', 18)} Email them a reset link</button>
    <p class="muted small" style="margin-top:.8rem">Setting a password logs them out on every device.</p>`);
  const form = $('#a-pw', m.el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    busy(btn, true, 'Saving');
    try {
      await api(`/admin/users/${u.id}/password`, { method: 'POST', body: { password: form.password.value } });
      m.close();
      toast(`New password set for ${u.name}`, 'ok');
    } catch (err) {
      const box = $('.form-error', form);
      box.textContent = err.message;
      box.hidden = false;
      busy(btn, false);
    }
  });
  $('#a-send', m.el).addEventListener('click', async (e) => {
    busy(e.currentTarget, true, 'Sending');
    await api(`/admin/users/${u.id}/password`, { method: 'POST', body: { sendLink: true } });
    m.close();
    toast(`Reset link sent to ${u.email}`, 'ok');
  });
}

async function loginAs(u) {
  if (!(await confirmModal(`Log in as ${u.name}?`, 'You will see the site exactly as they do and can answer their bookings and messages. Use "Back to admin" at the top to return.', { okText: 'Log in as them' }))) return;
  const { user } = await api(`/admin/users/${u.id}/login-as`, { method: 'POST' });
  user.acting_as = true;
  setMe(user);
  navigate(user.is_provider ? '/bookings?tab=requests' : '/bookings');
}

async function deleteUser(u, reload) {
  if (!(await confirmModal(`Delete ${u.name}?`, `This permanently removes their account, sessions, bookings, messages and reviews. It cannot be undone.`, { okText: 'Delete for good', danger: true }))) return;
  try {
    await api(`/admin/users/${u.id}`, { method: 'DELETE' });
    toast(`${u.name} deleted`);
    reload();
  } catch (err) { toast(err.message, 'bad'); }
}

// ---------------------------------------------------------------- bookings
async function bookings(body) {
  body.innerHTML = `
    <div class="a-toolbar">
      <select class="input" id="a-status" aria-label="Status">
        <option value="">All bookings</option>
        ${Object.entries(STATUS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}
      </select>
    </div>
    <div id="a-blist" class="a-list"></div>`;
  const list = $('#a-blist', body);
  const load = async () => {
    const { bookings: rows } = await api(`/admin/bookings?status=${$('#a-status', body).value}`);
    list.innerHTML = rows.length ? rows.map((b) => `
      <div class="a-row">
        <div class="a-date"><b>${new Date(`${b.date}T00:00:00`).getDate()}</b><small>${new Date(`${b.date}T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })}</small></div>
        <div class="a-main">
          <div><a href="/member/${b.client_id}" target="_blank" rel="noopener"><b>${esc(b.client_name)}</b></a> asked <a href="/member/${b.provider_id}" target="_blank" rel="noopener"><b>${esc(b.provider_name)}</b></a> for <b>${esc(b.title)}</b> <span class="status ${b.status}">${STATUS[b.status]}</span></div>
          <small>${fmtDate(b.date)} · ${fmtMin(b.start_min)}–${fmtMin(b.end_min)} · ${b.mode === 'online' ? 'Online' : 'In person'} · ${money(b.price)}</small>
          <small>Member: ${esc(b.client_email)} · requested ${new Date(b.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small>
          ${b.note ? `<small>“${esc(b.note)}”</small>` : ''}
        </div>
        <div class="a-actions">${['pending', 'confirmed'].includes(b.status) ? `<button class="btn btn-sm btn-danger" data-cancel="${b.id}">Cancel</button>` : ''}</div>
      </div>`).join('') : '<p class="muted">No bookings yet.</p>';
    list.querySelectorAll('[data-cancel]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!(await confirmModal('Cancel this booking?', 'Both people get an email and the time is freed up.', { okText: 'Cancel booking', danger: true }))) return;
      try { await api(`/admin/bookings/${btn.dataset.cancel}/cancel`, { method: 'POST' }); toast('Booking cancelled'); load(); } catch (err) { toast(err.message, 'bad'); }
    }));
  };
  $('#a-status', body).addEventListener('change', load);
  await load();
}

// ---------------------------------------------------------------- practices
async function practices(body) {
  const { categories } = await api('/admin/categories');
  body.innerHTML = `
    <p class="muted">Members can add a practice that isn't listed when they add a session or join. It's then offered to everyone. Rename one to fix its spelling, or remove one nobody uses.</p>
    <div class="a-list">${categories.map((c) => `
      <div class="a-row" data-id="${esc(c.id)}">
        <span class="session-ic c-${esc(c.id)}">${icon(c.id, 20)}</span>
        <div class="a-main">
          <div><b>${esc(c.name)}</b>${c.custom ? '<span class="a-tag">Added by a member</span>' : '<span class="a-tag">Built-in</span>'}</div>
          <small>${c.sessions} session${c.sessions === 1 ? '' : 's'}${c.addedBy ? ` · added by ${esc(c.addedBy)}` : ''}</small>
        </div>
        <div class="a-actions">
          <button class="btn btn-sm" data-act="rename">${icon('edit', 16)} Rename</button>
          ${c.custom ? `<button class="btn btn-sm btn-danger" data-act="remove" aria-label="Remove ${esc(c.name)}">${icon('trash', 16)}</button>` : ''}
        </div>
      </div>`).join('')}</div>`;
  body.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.closest('.a-row').dataset.id;
    const c = categories.find((x) => x.id === id);
    if (b.dataset.act === 'rename') {
      const m = openModal(`<h2>Rename practice</h2><form id="a-cat" novalidate><div class="form-error" hidden></div>
        <label class="field"><span>Name</span><input name="name" value="${esc(c.name)}" maxlength="40" required></label>
        <button class="btn btn-primary btn-block" type="submit">Save</button></form>`);
      $('#a-cat', m.el).addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await api(`/admin/categories/${encodeURIComponent(id)}`, { method: 'PUT', body: { name: e.target.name.value } }); m.close(); toast('Renamed', 'ok'); practices(body); }
        catch (err) { const box = $('.form-error', e.target); box.textContent = err.message; box.hidden = false; }
      });
    } else if (await confirmModal(`Remove ${c.name}?`, 'It will no longer be offered when people add sessions.', { okText: 'Remove', danger: true })) {
      try { await api(`/admin/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('Removed'); practices(body); } catch (err) { toast(err.message, 'bad'); }
    }
  }));
}

// ---------------------------------------------------------------- societies
async function societies(body) {
  const { societies: list } = await api('/admin/societies');
  const form = (s = {}) => `
    <form id="a-soc" novalidate><div class="form-error" hidden></div>
      <label class="field"><span>Society name</span><input name="name" maxlength="80" value="${esc(s.name || '')}" placeholder="e.g. Prestige Lakeside Habitat" required></label>
      <div class="a-two">
        <label class="field"><span>Area</span><input name="locality" maxlength="80" value="${esc(s.locality || '')}" placeholder="e.g. Varthur"></label>
        <label class="field"><span>City</span><input name="city" maxlength="60" value="${esc(s.city || '')}" placeholder="e.g. Bengaluru"></label>
      </div>
      <label class="field"><span>About <small>(optional, shown on the society page)</small></span><textarea name="about" maxlength="500" style="min-height:70px">${esc(s.about || '')}</textarea></label>
      <label class="field"><span>${s.id ? 'Add a society admin' : 'Society admin'} <small>(their BookMyHour email; they then choose the committee)</small></span><input name="adminEmail" type="email" placeholder="secretary@example.com"></label>
      ${s.id ? `<label class="check" style="margin-bottom:1rem"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Live (shown on the home page, residents can join)</label>` : ''}
      <button class="btn btn-primary btn-block" type="submit">${s.id ? 'Save' : 'Create society'}</button>
    </form>`;
  body.innerHTML = `
    <p class="muted">Each society gets its own page. Its admin adds committee members; the committee confirms who lives there, then you approve new accounts as usual (they show in Approvals as “committee approved”). Residents choose to be seen by everyone, or only by their society.</p>
    <button class="btn btn-primary" id="a-soc-new" style="margin-bottom:1rem">${icon('plus', 16)} New society</button>
    ${list.some((s) => s.status === 'pending') ? `<h3 class="a-sub">Added by members, waiting for you</h3>
      <p class="muted small">Check the society is real and the member lives there (a quick call, the address, or the association's details). Approving makes it live and makes the member its society admin.</p>` : ''}
    <div class="a-list">${list.length ? list.map((s) => s.status === 'pending' ? `
      <div class="a-row" data-id="${s.id}">
        <span class="session-ic">${icon('home', 20)}</span>
        <div class="a-main">
          <div><b>${esc(s.name)}</b> <span class="a-tag warn">New request</span></div>
          <small>${esc([s.locality, s.city].filter(Boolean).join(', ') || 'No area given')}${s.about ? ` · “${esc(s.about)}”` : ''}</small>
          <small>Asked by ${esc(s.requested_by_name || 'a member')}${s.requested_by_email ? ` · ${esc(s.requested_by_email)}` : ''}${s.requested_by_phone ? ` · <a href="tel:${esc(s.requested_by_phone)}">${esc(s.requested_by_phone.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2'))}</a>` : ''}${s.requested_by_flat ? ` · Flat ${esc(s.requested_by_flat)}` : ''}</small>
        </div>
        <div class="a-actions">
          <button class="btn btn-sm btn-primary" data-act="approve">${icon('check', 16)} Approve</button>
          <button class="btn btn-sm btn-danger" data-act="reject">Decline</button>
        </div>
      </div>` : `
      <div class="a-row ${s.active ? '' : 'is-hidden'}" data-id="${s.id}">
        <span class="session-ic">${icon('home', 20)}</span>
        <div class="a-main">
          <div><b>${esc(s.name)}</b>${s.status === 'rejected' ? ' <span class="a-tag">Declined</span>' : s.active ? '' : ' <span class="a-tag">Not live</span>'}${s.pending ? ` <span class="a-tag warn">${s.pending} waiting for committee</span>` : ''}</div>
          <small>${esc([s.locality, s.city].filter(Boolean).join(', ') || 'No area set')} · ${s.members} resident${s.members === 1 ? '' : 's'} · /society/${esc(s.slug)}${s.requested_by_name ? ` · added by ${esc(s.requested_by_name)}` : ''}</small>
          ${s.status === 'live' ? `<small>${s.committee.length ? s.committee.map((c) => `${esc(c.name)} (${c.role === 'admin' ? 'admin' : 'committee'})`).join(', ') : '<span class="warn-text">No admin yet: add one so join requests get approved</span>'}</small>` : ''}
        </div>
        ${s.status === 'live' ? `<div class="a-actions">
          <a class="btn btn-sm" href="/society/${esc(s.slug)}?tab=manage">Manage</a>
          <button class="btn btn-sm" data-act="edit">${icon('edit', 16)} Edit</button>
        </div>` : ''}
      </div>`).join('') : '<p class="muted">No societies yet. Create the first one, or wait for members to add theirs.</p>'}</div>`;
  body.querySelectorAll('[data-act="approve"], [data-act="reject"]').forEach((b) => b.addEventListener('click', async () => {
    const s = list.find((x) => x.id === Number(b.closest('.a-row').dataset.id));
    const approve = b.dataset.act === 'approve';
    if (!approve && !(await confirmModal(`Decline ${s.name}?`, `${s.requested_by_name || 'The member'} is told we couldn't confirm it, and can reply with more details.`, { okText: 'Decline', danger: true }))) return;
    try {
      await api(`/admin/societies/${s.id}/decision`, { method: 'POST', body: { decision: approve ? 'approve' : 'reject' } });
      toast(approve ? `${s.name} is live. ${s.requested_by_name || 'The member'} runs it.` : 'Declined', approve ? 'ok' : '');
      societies(body);
    } catch (err) { toast(err.message, 'bad'); }
  }));
  const open = (s) => {
    const m = openModal(`<h2>${s ? `Edit ${esc(s.name)}` : 'New society'}</h2>${form(s || {})}`);
    $('#a-soc', m.el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const payload = { name: f.name.value, locality: f.locality.value, city: f.city.value, about: f.about.value, adminEmail: f.adminEmail.value.trim(), ...(s && { active: f.active.checked }) };
      try {
        await api(s ? `/admin/societies/${s.id}` : '/admin/societies', { method: s ? 'PUT' : 'POST', body: payload });
        m.close();
        toast(s ? 'Saved' : 'Society created', 'ok');
        societies(body);
      } catch (err) { const box = $('.form-error', f); box.textContent = err.message; box.hidden = false; }
    });
  };
  $('#a-soc-new', body).addEventListener('click', () => open(null));
  body.querySelectorAll('[data-act="edit"]').forEach((b) => b.addEventListener('click', () => open(list.find((x) => x.id === Number(b.closest('.a-row').dataset.id)))));
}

// ---------------------------------------------------------------- areas
async function areas(body, q = '') {
  const { areas: list, total } = await api(`/admin/areas${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const SRC = { member: 'Added by a member', map: 'From map search', seed: 'Starting list' };
  body.innerHTML = `
    <p class="muted">People pick their area from the site's own list of ${total.toLocaleString('en-IN')} areas. Anything missing, they add themselves, and it's offered to everyone after. Fix spellings here, or hide junk. Members who already picked an area keep it.</p>
    <form id="a-area-q" class="a-search" role="search"><input class="input" name="q" value="${esc(q)}" placeholder="Search all areas, e.g. Hebbal"><button class="btn" type="submit">${icon('search', 16)} Search</button></form>
    <h3 class="a-sub">${q ? `Areas matching “${esc(q)}”` : 'Recently added by members or found by map search'}</h3>
    ${list.length ? `<div class="a-list">${list.map((a) => `
      <div class="a-row ${a.hidden ? 'is-hidden' : ''}" data-id="${a.id}">
        <span class="session-ic">${icon('pin', 20)}</span>
        <div class="a-main">
          <div><b>${esc(a.locality || a.city)}</b>${a.locality ? `, ${esc(a.city)}` : ' <span class="a-tag">City</span>'}${a.hidden ? ' <span class="a-tag">Hidden</span>' : ''}</div>
          <small>${esc(a.state || 'State unknown')} · ${SRC[a.source] || esc(a.source)}${a.added_by_name ? ` (${esc(a.added_by_name)})` : ''} · ${a.members} member${a.members === 1 ? '' : 's'}</small>
        </div>
        <div class="a-actions">
          ${a.locality ? `<button class="btn btn-sm" data-act="rename">${icon('edit', 16)} Fix spelling</button>` : ''}
          <button class="btn btn-sm ${a.hidden ? '' : 'btn-danger'}" data-act="hide">${a.hidden ? 'Bring back' : 'Hide'}</button>
        </div>
      </div>`).join('')}</div>` : '<p class="muted">Nothing here yet.</p>'}`;
  $('#a-area-q', body).addEventListener('submit', (e) => { e.preventDefault(); areas(body, e.target.q.value.trim()); });
  body.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.closest('.a-row').dataset.id);
    const a = list.find((x) => x.id === id);
    if (b.dataset.act === 'rename') {
      const m = openModal(`<h2>Fix spelling</h2><p class="muted">${esc(a.locality)}, ${esc(a.city)}. Members who picked it move to the new spelling.</p>
        <form id="a-ar" novalidate><div class="form-error" hidden></div>
        <label class="field"><span>Area name</span><input name="locality" value="${esc(a.locality)}" maxlength="60" required></label>
        <button class="btn btn-primary btn-block" type="submit">Save</button></form>`);
      $('#a-ar', m.el).addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await api(`/admin/areas/${id}`, { method: 'PUT', body: { locality: e.target.locality.value } }); m.close(); toast('Saved', 'ok'); areas(body, q); }
        catch (err) { const box = $('.form-error', e.target); box.textContent = err.message; box.hidden = false; }
      });
    } else {
      try { await api(`/admin/areas/${id}/hidden`, { method: 'POST', body: { hidden: !a.hidden } }); toast(a.hidden ? 'Brought back' : 'Hidden'); areas(body, q); }
      catch (err) { toast(err.message, 'bad'); }
    }
  }));
}

// ---------------------------------------------------------------- sample practitioners
async function samples(body) {
  const s = await api('/admin/stats');
  const off = s.users.demoSwitchOff;
  body.innerHTML = `
    <div class="panel a-samples a-switch ${off ? 'is-off' : ''}">
      <div class="panel-head"><h2>${off ? 'Sample accounts are switched off' : 'Sample accounts are on'}</h2>${icon(off ? 'eyeOff' : 'eye', 22)}</div>
      <p>${off
        ? `All ${s.users.demo} sample accounts are hidden from the site and can't be booked or log in. Sample accounts you create now start switched off too.`
        : `${s.users.demo} sample account${s.users.demo === 1 ? ' is' : 's are'} showing on the site${s.users.demoOff ? ` (${s.users.demoOff} switched off)` : ''}. Switch them all off with one click. Nothing is deleted, so you can switch them back on any time.`}</p>
      <button class="btn ${off ? 'btn-primary' : 'btn-danger'} btn-block" id="a-demo-switch" ${s.users.demo || off ? '' : 'disabled'}>
        ${icon(off ? 'eye' : 'eyeOff', 18)} ${off ? `Switch all ${s.users.demo} sample accounts back on` : `Switch off all ${s.users.demo} sample accounts`}</button>
    </div>
    <div class="panel a-samples">
      <div class="panel-head"><h2>Sample practitioners</h2>${icon('users', 22)}</div>
      <p>Create practitioners across north Bengaluru (Hennur, Hebbal, Indiranagar, Marathahalli, Devanahalli, Yelahanka, Thanisandra and more), each with real-looking sessions, prices and weekly hours, so visitors can browse and request them.</p>
      <p class="muted small">They log in as <b>dummy+001@…</b> to <b>dummy+100@…</b> on the address below, all with the password you type here (stored only as a secure hash, never in the code or the browser). No mailbox is needed: their booking emails are sent to your admin email, marked with which sample practitioner they are for. You currently have <b>${s.users.demo}</b> sample accounts.</p>
      <form id="a-demo" novalidate>
        <div class="form-error" hidden></div>
        <div class="row">
          <label class="field"><span>Login email pattern</span><input name="emailBase" type="email" value="dummy@bookmyhour.in" required></label>
          <label class="field"><span>How many</span><input name="count" type="number" min="1" max="200" value="100"></label>
        </div>
        <label class="field"><span>Password for all of them</span><input name="password" type="password" autocomplete="new-password" placeholder="At least 8 characters" required></label>
        <button class="btn btn-primary btn-block" type="submit">${icon('plus', 18)} Create sample practitioners</button>
      </form>
      <div class="or-line"><span>or</span></div>
      <button class="btn btn-danger btn-block" id="a-demo-del" ${s.users.demo ? '' : 'disabled'}>${icon('trash', 18)} Delete all ${s.users.demo} sample accounts</button>
    </div>`;
  const form = $('#a-demo', body);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    const box = $('.form-error', form);
    busy(btn, true, 'Creating, this takes a few seconds');
    try {
      const r = await api('/admin/demo', { method: 'POST', body: { emailBase: form.emailBase.value, password: form.password.value, count: Number(form.count.value) } });
      toast(r.created ? `Created ${r.created} practitioners (${r.first} to ${r.last})` : 'They already exist, nothing new created', 'ok', 8000);
      samples(body);
    } catch (err) {
      box.textContent = err.message;
      box.hidden = false;
      busy(btn, false);
    }
  });
  $('#a-demo-switch', body).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!off && !(await confirmModal(`Switch off all ${s.users.demo} sample accounts?`,
      'They disappear from the site and search, and can no longer be booked or log in. Any upcoming bookings with them are cancelled and both sides are emailed. New sample accounts will start switched off. You can switch them back on any time.',
      { okText: 'Switch them off', danger: true }))) return;
    busy(btn, true, off ? 'Switching on' : 'Switching off');
    try {
      const r = await api('/admin/demo/switch', { method: 'POST', body: { active: off } });
      toast(r.off
        ? `Switched off ${r.changed} sample account${r.changed === 1 ? '' : 's'}${r.cancelled ? `, cancelled ${r.cancelled} upcoming booking${r.cancelled === 1 ? '' : 's'}` : ''}`
        : `Switched ${r.changed} sample account${r.changed === 1 ? '' : 's'} back on`, 'ok', 7000);
    } catch (err) { toast(err.message, 'bad'); }
    samples(body);
  });
  $('#a-demo-del', body).addEventListener('click', async () => {
    if (!(await confirmModal('Delete all sample accounts?', `This permanently removes ${s.users.demo} sample practitioners with their sessions, bookings and messages.`, { okText: 'Delete them', danger: true }))) return;
    const r = await api('/admin/demo', { method: 'DELETE' });
    toast(`Deleted ${r.deleted} sample accounts`);
    samples(body);
  });
}

// ---------------------------------------------------------------- Google Meet
/** Connect a Google account so online bookings get their own Google Meet link. */
async function meetPanel(box) {
  const g = await api('/admin/google');
  const flash = new URLSearchParams(location.search).get('google');
  const note = { connected: ['ok', 'Google is connected. New online bookings get a Google Meet link.'], failed: ['bad', "Couldn't connect to Google. Please try again."],
    cancelled: ['bad', 'Connecting was cancelled.'], missing: ['bad', 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in cPanel first, then restart.'] }[flash];
  if (flash) history.replaceState(null, '', '/admin');
  box.innerHTML = `
    ${note ? `<p class="${note[0] === 'ok' ? 'ok-text' : 'bad-text'}">${esc(note[1])}</p>` : ''}
    ${!g.configured ? `
      <p><b>Not set up yet.</b> Online bookings get a Google Meet link once you connect a Google account.</p>
      <ol class="small meet-steps">
        <li>In <a href="https://console.cloud.google.com/" target="_blank" rel="noopener">Google Cloud Console</a>, create a project and turn on the <b>Google Calendar API</b>.</li>
        <li>Set up the <b>OAuth consent screen</b> (External, app name BookMyHour), then press <b>Publish app</b> so the connection doesn't expire after 7 days.</li>
        <li>Create an <b>OAuth client ID</b> of type <b>Web application</b> with this redirect URI:<br><code>${esc(g.redirectUri)}</code></li>
        <li>In cPanel › Setup Node.js App, add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code>, then restart the app.</li>
        <li>Come back here and press <b>Connect Google</b>.</li>
      </ol>`
    : g.connected ? `
      <p class="ok-text">${icon('check', 16)} Connected as <b>${esc(g.email || 'your Google account')}</b>. Every new online booking gets its own Google Meet, on this account's calendar, with both people as guests.</p>
      <div class="mail-actions">
        <button class="btn btn-sm" id="meet-test">${icon('monitor', 16)} Create a test meeting</button>
        <a class="btn btn-sm" href="/admin/google/connect" data-native>Reconnect</a>
        <button class="btn btn-sm btn-danger" id="meet-off">Disconnect</button>
      </div>
      <p id="meet-out" class="small"></p>`
    : `
      <p>Ready to connect. Sign in with the Google account that should own the meetings (for example hello@bookmyhour.in on Google Workspace, or a Gmail account). Google may say the app isn't verified: choose <b>Advanced › Go to BookMyHour</b>, as it's your own app.</p>
      <a class="btn btn-primary" href="/admin/google/connect" data-native>${icon('monitor', 18)} Connect Google</a>`}`;
  $('#meet-test', box)?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    busy(b, true, 'Creating');
    try { const m = await api('/admin/google/test', { method: 'POST' }); $('#meet-out', box).innerHTML = `Works: <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.url)}</a> (a 15-minute test event an hour from now; you can delete it from the calendar)`; }
    catch (err) { $('#meet-out', box).innerHTML = `<span class="bad-text">${esc(err.message)}</span>`; }
    busy(b, false);
  });
  $('#meet-off', box)?.addEventListener('click', async () => {
    if (!(await confirmModal('Disconnect Google?', 'New online bookings will no longer get a Google Meet link. Existing links keep working.', { okText: 'Disconnect', danger: true }))) return;
    await api('/admin/google/disconnect', { method: 'POST' });
    meetPanel(box);
  });
}
