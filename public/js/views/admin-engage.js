// Admin › Activity (who's been on the site, and "we miss you" emails) and Admin › Emails (news broadcasts).
import { api } from '../api.js';
import { $, esc, icon, avatar, openModal, confirmModal, toast, busy } from '../ui.js';

const ago = (ms) => {
  if (!ms) return 'Not seen yet';
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return 'Just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 45) return `${Math.round(s / 86400)} days ago`;
  return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const TEMPLATES = {
  blank: { label: 'Blank', kind: 'broadcast', audience: 'all', subject: '', heading: '', body: 'Hi {first},\n\n', button: 'Open BookMyHour', url: '/' },
  poster: {
    label: 'New feature: profile posters', kind: 'broadcast', audience: 'practitioners',
    subject: 'New on BookMyHour: make a poster of your profile',
    heading: 'Your own poster, in one tap',
    body: 'Hi {first},\n\nYou can now turn your BookMyHour profile into a ready-to-share poster for WhatsApp, Instagram, LinkedIn and Facebook. It has your photo, your sessions and prices, your rating and your booking link, so people can book you straight away.\n\nPick from three looks (Royal, Sunny and Night), download or share it, and we even write the caption for you.\n\nOpen your profile and tap “Make a poster” to try it.',
    button: 'Make my poster', url: '/profile',
  },
  nudge: {
    label: 'We miss you', kind: 'nudge', audience: 'idle:30',
    subject: "It's been a while, {first}",
    heading: "We've missed you on BookMyHour",
    body: "Hi {first},\n\nIt's been some time since we saw you on BookMyHour. Quite a bit is new since then:\n\n• Apartment societies: book the talent in your own building\n• Make a poster of your profile to share on social media\n• Weekly sessions, calendar invites and reviews\n\nCome and see who's teaching near you, or pick up where you left off.",
    button: "See what's new", url: '/explore',
  },
};

/**
 * The email form: template, who gets it, the words, preview, test and send.
 * `fixed` = { audience: 'ids', ids: [...] } when the people were chosen on the Activity tab.
 */
async function composer(box, { template = 'poster', fixed = null, onSent } = {}) {
  const t = TEMPLATES[template];
  let societies = [];
  try { ({ societies } = await api('/societies')); } catch { /* none */ }
  box.innerHTML = `
    <form class="mail-form" novalidate>
      <div class="form-error" hidden></div>
      <div class="a-two">
        <label class="field"><span>Start from</span><select class="input" name="template">${Object.entries(TEMPLATES).map(([k, v]) => `<option value="${k}" ${k === template ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
        ${fixed ? `<div class="field"><span>Goes to</span><p class="mail-fixed">${fixed.ids.length} chosen member${fixed.ids.length === 1 ? '' : 's'}</p></div>` : `<label class="field"><span>Send to</span><select class="input" name="audience">
          <option value="all">All members</option>
          <option value="practitioners">Practitioners (people offering sessions)</option>
          <option value="learners">Learners (people booking)</option>
          <option value="idle:30">Members not seen for 30+ days</option>
          <option value="idle:90">Members not seen for 90+ days</option>
          ${societies.map((s) => `<option value="society:${s.id}">Residents of ${esc(s.name)}</option>`).join('')}
        </select></label>`}
      </div>
      <label class="check small"><input type="checkbox" name="confirmedOnly" checked> Only members who confirmed their email address <small class="muted">(fewer bounces)</small></label>
      <p class="mail-count muted small" aria-live="polite"></p>
      <label class="field"><span>Subject</span><input class="input" name="subject" maxlength="160" required></label>
      <label class="field"><span>Heading</span><input class="input" name="heading" maxlength="160" required></label>
      <label class="field"><span>Message <small>({first} becomes each person's first name)</small></span><textarea class="input" name="body" rows="9" maxlength="4000" required></textarea></label>
      <div class="a-two">
        <label class="field"><span>Button text</span><input class="input" name="button" maxlength="60"></label>
        <label class="field"><span>Button link <small>(/profile, /explore or https://…)</small></span><input class="input" name="url" maxlength="300"></label>
      </div>
      <div class="mail-actions">
        <button type="button" class="btn" data-act="preview">${icon('eye', 16)} Preview</button>
        <button type="button" class="btn" data-act="test">${icon('send', 16)} Send me a test</button>
        <button type="submit" class="btn btn-primary">${icon('send', 16)} Send</button>
      </div>
      <p class="muted small">Emails go out gradually in the background to stay within your host's hourly limit. Each one has an unsubscribe link; people who unsubscribed are skipped automatically.</p>
    </form>`;
  const f = $('.mail-form', box);
  const err = $('.form-error', f);
  const fillFrom = (key) => {
    const v = TEMPLATES[key];
    for (const k of ['subject', 'heading', 'body', 'button', 'url']) f[k].value = v[k];
    if (f.audience && v.audience) f.audience.value = v.audience;
    f.dataset.kind = v.kind;
    count();
  };
  const payload = () => ({
    kind: f.dataset.kind, subject: f.subject.value, heading: f.heading.value, body: f.body.value, button: f.button.value, url: f.url.value,
    confirmedOnly: f.confirmedOnly.checked, ...(fixed ? { audience: 'ids', ids: fixed.ids } : { audience: f.audience.value }),
    features: (f.dataset.features || '').split(',').filter(Boolean),
  });
  let seq = 0;
  async function count() {
    const mine = ++seq;
    const el = $('.mail-count', f);
    el.textContent = 'Counting…';
    try {
      const { count: n } = await api('/admin/emails/count', { method: 'POST', body: payload() });
      if (mine !== seq) return;
      f.dataset.count = n;
      el.innerHTML = `Goes to <b>${n}</b> member${n === 1 ? '' : 's'}${f.dataset.kind === 'nudge' ? ' (anyone emailed “we miss you” in the last 14 days is left out)' : ''}.`;
      $('[type=submit]', f).innerHTML = `${icon('send', 16)} Send to ${n}`;
      $('[type=submit]', f).disabled = !n;
    } catch (e) { if (mine === seq) el.textContent = e.message; }
  }
  f.template.addEventListener('change', () => { f.dataset.features = ''; fillFrom(f.template.value); });
  f.audience?.addEventListener('change', count);
  f.confirmedOnly.addEventListener('change', count);
  const fail = (e) => { err.textContent = e.message; err.hidden = false; };
  f.querySelector('[data-act=preview]').addEventListener('click', async () => {
    err.hidden = true;
    try {
      const { subject, html } = await api('/admin/emails/preview', { method: 'POST', body: payload() });
      const m = openModal(`<h2>Preview</h2><p class="muted small">Subject: <b>${esc(subject)}</b></p><iframe class="mail-preview" title="Email preview" sandbox=""></iframe>`, { wide: true });
      $('iframe', m.el).srcdoc = html;
    } catch (e) { fail(e); }
  });
  f.querySelector('[data-act=test]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    err.hidden = true;
    busy(b, true, 'Sending');
    try { const { to } = await api('/admin/emails/test', { method: 'POST', body: payload() }); toast(`Test sent to ${to}`, 'ok'); } catch (x) { fail(x); }
    busy(b, false);
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    const n = Number(f.dataset.count || 0);
    if (!(await confirmModal(`Send this email to ${n} member${n === 1 ? '' : 's'}?`, 'It goes out gradually over the next while. This can’t be undone.', { okText: `Send to ${n}` }))) return;
    const b = $('[type=submit]', f);
    busy(b, true, 'Queuing');
    try {
      const r = await api('/admin/emails/send', { method: 'POST', body: payload() });
      toast(`Queued for ${r.total} member${r.total === 1 ? '' : 's'}. About ${r.perHour} go out each hour.`, 'ok', 8000);
      onSent?.(r);
    } catch (x) { busy(b, false); fail(x); }
  });
  fillFrom(template);
  // Fill the form from the What's new list (and remember which features it announces)
  return {
    use(v, featureIds) {
      for (const k of ['subject', 'heading', 'body', 'button', 'url']) f[k].value = v[k];
      if (f.audience && v.audience) f.audience.value = v.audience;
      f.dataset.kind = 'broadcast';
      f.dataset.features = featureIds.join(',');
      count();
      f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  };
}

// ---------------------------------------------------------------- activity
const FILTERS = [
  ['hour', 'Last hour'], ['day', 'Last 24 hours'], ['week', 'Last 7 days'], ['month', 'Last 30 days'],
  ['idle7', 'Inactive 7+ days'], ['idle30', 'Inactive 30+ days'], ['idle90', 'Inactive 90+ days'], ['never', 'Not seen yet'],
];
export async function activity(body, show = 'day') {
  const d = await api(`/admin/activity?show=${show}`);
  const idle = show.startsWith('idle') || show === 'never';
  body.innerHTML = `
    <p class="muted">Who has used BookMyHour, and who hasn't been back. Tracking started on ${esc(new Date(d.since).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}; members not seen since then show as “Not seen yet”. Sample accounts are left out. ${d.counts.optedOut ? `${d.counts.optedOut} member${d.counts.optedOut === 1 ? ' has' : 's have'} unsubscribed from news emails.` : ''}</p>
    <div class="act-filters" role="group" aria-label="Show">${FILTERS.map(([k, l]) => `<button type="button" data-show="${k}" class="${k === show ? 'active' : ''}">${l}<span>${d.counts[k]}</span></button>`).join('')}</div>
    ${idle && d.users.length ? `<div class="act-bar"><label class="check small"><input type="checkbox" id="act-all"> Select all</label>
      <button class="btn btn-primary btn-sm" id="act-nudge" disabled>${icon('send', 16)} Send “we miss you” email</button></div>` : ''}
    <div class="a-list">${d.users.length ? d.users.map((u) => `
      <div class="a-row" data-id="${u.id}">
        ${idle ? `<input type="checkbox" class="act-pick" value="${u.id}" ${u.email_opt_out || u.recentlyNudged ? 'disabled' : ''} aria-label="Choose ${esc(u.name)}">` : ''}
        ${avatar(u, 'md')}
        <div class="a-main">
          <div><b>${esc(u.name)}</b>${u.is_provider ? ' <span class="a-tag">Practitioner</span>' : ''}${u.email_opt_out ? ' <span class="a-tag">Unsubscribed</span>' : ''}${u.recentlyNudged ? ` <span class="a-tag">Emailed ${esc(ago(u.nudged_at))}</span>` : ''}</div>
          <small>${esc(u.email)} · ${esc([u.locality, u.city].filter(Boolean).join(', ') || 'No area')} · ${u.bookings} booking${u.bookings === 1 ? '' : 's'}</small>
        </div>
        <div class="act-seen"><b>${esc(ago(u.last_seen))}</b><small>joined ${esc(new Date(u.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))}</small></div>
      </div>`).join('') : '<p class="muted">No one here.</p>'}</div>
    ${d.users.length >= 500 ? '<p class="muted small">Showing the first 500.</p>' : ''}`;
  body.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => activity(body, b.dataset.show)));
  const picks = () => [...body.querySelectorAll('.act-pick:checked')].map((c) => Number(c.value));
  const btn = $('#act-nudge', body);
  const sync = () => { const n = picks().length; if (btn) { btn.disabled = !n; btn.innerHTML = `${icon('send', 16)} Send “we miss you” email${n ? ` to ${n}` : ''}`; } };
  body.querySelectorAll('.act-pick').forEach((c) => c.addEventListener('change', sync));
  $('#act-all', body)?.addEventListener('change', (e) => { body.querySelectorAll('.act-pick:not(:disabled)').forEach((c) => { c.checked = e.target.checked; }); sync(); });
  btn?.addEventListener('click', () => {
    const m = openModal('<h2>“We miss you” email</h2><div class="mail-box"></div>', { wide: true });
    composer($('.mail-box', m.el), { template: 'nudge', fixed: { ids: picks() }, onSent: () => { m.close(); activity(body, show); } });
  });
}

// ---------------------------------------------------------------- emails
const FOR = { all: 'Everyone', practitioners: 'Practitioners', members: 'People booking', societies: 'Societies' };
const day = (ds) => new Date(`${ds}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** An email about the chosen features: one feature gets its own email, several get a list. */
function featureEmail(list) {
  const one = list.length === 1 ? list[0] : null;
  const onlyPros = list.every((x) => x.for === 'practitioners');
  return {
    subject: one ? `New on BookMyHour: ${one.title}` : `What's new on BookMyHour: ${list[0].title} and ${list.length - 1} more`,
    heading: one ? one.title : "What's new on BookMyHour",
    body: `Hi {first},\n\n${one ? one.text : `Here's what's new:\n\n${list.map((x) => `• ${x.title}: ${x.text}`).join('\n\n')}`}\n\nTake a look, and let us know what you think.`,
    button: one ? 'Try it' : "See what's new",
    url: one ? one.url : '/',
    audience: onlyPros ? 'practitioners' : 'all',
  };
}

export async function emails(body) {
  const [{ sends, perHour }, { features }] = await Promise.all([api('/admin/emails'), api('/admin/features')]);
  body.innerHTML = `
    <div class="panel"><div class="panel-head"><h2>What's new</h2>${icon('sparkles', 22)}</div>
      <p class="muted">Every feature members can use, newest first. Tick the ones to announce and press <b>Use in email</b>: the email below is written for you, ready to check and send.</p>
      <div class="wn-tools">
        <button type="button" class="btn btn-sm" id="wn-new">Tick the ones not announced yet (${features.filter((x) => !x.announced).length})</button>
        <button type="button" class="btn btn-sm btn-ghost" id="wn-none">Clear</button>
      </div>
      <ul class="wn-list">${features.map((x) => `
        <li><label class="wn-item">
          <input type="checkbox" value="${esc(x.id)}">
          <span><span class="wn-title"><b>${esc(x.title)}</b> <span class="a-tag">${FOR[x.for] || 'Everyone'}</span>${x.announced ? ` <span class="a-tag">Announced ${esc(new Date(x.announced).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}</span>` : ' <span class="a-tag warn">Not announced</span>'}</span>
            <small>${esc(x.text)}</small><small class="muted">Added ${esc(day(x.date))}</small></span>
        </label></li>`).join('')}</ul>
      <button type="button" class="btn btn-primary" id="wn-use" disabled>${icon('send', 16)} Use in email</button>
    </div>
    <div class="panel"><div class="panel-head"><h2>Email members</h2>${icon('send', 22)}</div>
      <p class="muted">Tell members about something new. Start from a template, check the preview, send yourself a test, then send. About ${perHour} emails go out each hour (set MAIL_PER_HOUR in cPanel to change it).</p>
      <div class="mail-box"></div></div>
    <h3 class="a-sub">Sent before</h3>
    <div class="a-list">${sends.length ? sends.map((s) => {
      const done = s.sent + s.failed;
      const pct = s.total ? Math.round((done / s.total) * 100) : 100;
      return `<div class="a-row"><span class="session-ic">${icon(s.kind === 'nudge' ? 'message' : 'send', 20)}</span>
        <div class="a-main"><div><b>${esc(s.subject)}</b> <span class="a-tag">${s.kind === 'nudge' ? 'We miss you' : 'News'}</span></div>
          <small>${esc(new Date(s.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))} · to ${esc(s.audience)} · ${s.sent} of ${s.total} sent${s.failed ? ` · ${s.failed} skipped or failed` : ''}</small>
          <div class="mail-progress"><span style="width:${pct}%"></span></div></div></div>`;
    }).join('') : '<p class="muted">Nothing sent yet.</p>'}</div>
    ${sends.some((s) => s.sent + s.failed < s.total) ? '<button class="btn btn-sm" id="mail-refresh">Refresh progress</button>' : ''}`;
  const form = await composer($('.mail-box', body), { template: 'poster', onSent: () => emails(body) });
  $('#mail-refresh', body)?.addEventListener('click', () => emails(body));
  // What's new: tick features, then write the email from them
  const boxes = [...body.querySelectorAll('.wn-item input')];
  const picked = () => boxes.filter((c) => c.checked).map((c) => features.find((x) => x.id === c.value));
  const use = $('#wn-use', body);
  const sync = () => { const n = picked().length; use.disabled = !n; use.innerHTML = `${icon('send', 16)} Use ${n || ''} in email`.replace('  ', ' '); };
  boxes.forEach((c) => c.addEventListener('change', sync));
  $('#wn-new', body).addEventListener('click', () => { boxes.forEach((c) => { c.checked = !features.find((x) => x.id === c.value).announced; }); sync(); });
  $('#wn-none', body).addEventListener('click', () => { boxes.forEach((c) => { c.checked = false; }); sync(); });
  use.addEventListener('click', () => {
    const list = picked();
    form.use(featureEmail(list), list.map((x) => x.id));
    toast(`Email written from ${list.length} feature${list.length === 1 ? '' : 's'}. Check it, preview, then send.`, 'ok');
  });
}
