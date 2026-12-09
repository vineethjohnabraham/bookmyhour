// A society's page: bookmyhour.in/society/<slug>. Residents see their neighbours; the committee
// approves new residents and (the society admin) chooses the committee.
import { api } from '../api.js';
import { state } from '../state.js';
import { openAuth } from '../auth.js';
import { $, esc, icon, avatar, memberCard, pageBand, openModal, confirmModal, toast, busy, navigate, setMeta } from '../ui.js';
import { joinModal, fitJpeg } from '../society-ui.js';

const PHOTO_RE = /^\/uploads\/[\w-]+\.jpg$/;

const ROLE = { admin: 'Society admin', committee: 'Committee', member: 'Resident' };
const fmtPhone = (p) => String(p || '').replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');

export async function society(el, { match, params }) {
  const data = await api(`/societies/${match[1]}`);
  const s = data.society;
  setMeta({ title: s.name });
  const me = data.me;
  const resident = me.status === 'approved' || me.siteAdmin;
  const tab = me.canManage && params.get('tab') === 'manage' ? 'manage' : 'people';
  const where = [s.locality, s.city].filter(Boolean).join(', ');

  el.innerHTML = `
    ${pageBand('Society', esc(s.name), `${where ? `${icon('pin', 16)} ${esc(where)} · ` : ''}${s.members} resident${s.members === 1 ? '' : 's'} on BookMyHour`)}
    <div class="container">
      ${gallery(s, me)}
      ${s.about ? `<p class="soc-about">${esc(s.about)}</p>` : ''}
      ${resident && data.committee.length ? `<p class="muted small">Committee: ${data.committee.map((c) => `<a href="/member/${c.id}">${esc(c.name)}</a>${c.role === 'admin' ? ' (admin)' : ''}`).join(', ')}</p>` : ''}
      ${me.canManage ? `<div class="seg admin-tabs" role="tablist">
        <button role="tab" data-tab="people" class="${tab === 'people' ? 'active' : ''}">Residents</button>
        <button role="tab" data-tab="manage" class="${tab === 'manage' ? 'active' : ''}">Manage<span class="count" id="soc-pending" hidden></span></button>
      </div>` : ''}
      <div id="soc-body"></div>
    </div>`;
  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => navigate(`/society/${s.slug}${b.dataset.tab === 'manage' ? '?tab=manage' : ''}`, { replace: true })));
  const body = $('#soc-body', el);
  wireGallery(el, s);

  if (!resident) return gate(body, s, me);
  if (tab === 'manage') return manage(body, s);
  const { members } = await api(`/members?society=${s.id}`);
  body.innerHTML = `
    <div class="filter-row"><div class="search">${icon('search', 18)}<input class="input" id="soc-q" type="search" placeholder="Search your neighbours or a session" aria-label="Search"></div></div>
    <p class="muted small">Only residents of ${esc(s.name)} see this page. People marked <span class="a-tag">Society only</span> are not shown anywhere else on the site.</p>
    <div class="pgrid" id="soc-list"></div>`;
  const draw = (q = '') => {
    const t = q.trim().toLowerCase();
    const list = members.filter((m) => !t || [m.name, m.tagline, m.locality, ...m.skills.map((k) => k.title)].join(' ').toLowerCase().includes(t));
    $('#soc-list', body).innerHTML = list.length ? list.map(memberCard).join('') : '<p class="muted">No one matches that yet.</p>';
  };
  draw();
  $('#soc-q', body).addEventListener('input', (e) => draw(e.target.value));
  if (me.canManage) api(`/societies/${s.id}/manage`).then(({ pending }) => { const c = $('#soc-pending', el); if (c && pending.length) { c.textContent = pending.length; c.hidden = false; } }).catch(() => {});
}

/** Not a resident (yet): how to join. */
function gate(body, s, me) {
  const status = {
    pending: `${icon('clock', 20)} <div><b>Your request is with the committee</b><p class="muted">They'll confirm you live in ${esc(s.name)}, usually within a day. You'll get an email.</p></div>`,
    rejected: `${icon('x', 20)} <div><b>The committee couldn't confirm you</b><p class="muted">If this is a mistake, speak to your committee, then ask again below.</p></div>`,
  }[me.status];
  body.innerHTML = `
    <div class="soc-gate">
      ${status ? `<div class="soc-status">${status}</div>` : ''}
      <h2>${icon('lock', 22)} For residents of ${esc(s.name)}</h2>
      <p class="muted">Residents book yoga, fitness, tuition, music and more with their neighbours. Each new resident is confirmed by the society's committee.</p>
      ${me.status === 'pending' ? '' : state.me
        ? `<button class="btn btn-primary" id="soc-join">${icon('home', 18)} I live here: ask to join</button>${me.inOther ? '<p class="muted small">You\'re in another society now. Joining this one moves you here (after the committee approves).</p>' : ''}`
        : `<div class="success-actions" style="justify-content:flex-start"><button class="btn btn-primary" id="soc-signup">Join BookMyHour as a resident</button><button class="btn" id="soc-login">I have an account: log in</button></div>`}
    </div>`;
  $('#soc-signup', body)?.addEventListener('click', () => openAuth('signup', { society: s.id, onDone: () => navigate(`/society/${s.slug}`, { replace: true }) }));
  $('#soc-login', body)?.addEventListener('click', () => openAuth('login', { onDone: () => navigate(`/society/${s.slug}`, { replace: true }) }));
  $('#soc-join', body)?.addEventListener('click', () => joinModal(s));
}

/** Committee: approve residents; society admin: choose the committee. */
async function manage(body, s) {
  const { pending, members, you } = await api(`/societies/${s.id}/manage`);
  const person = (u, actions) => `
    <div class="a-row" data-id="${u.id}">
      ${avatar(u, 'md')}
      <div class="a-main">
        <div><b>${esc(u.name)}</b>${u.flat ? ` · Flat ${esc(u.flat)}` : ''}${u.role && u.role !== 'member' ? ` <span class="a-tag">${ROLE[u.role]}</span>` : ''}${u.visibility === 'society' ? ' <span class="a-tag">Society only</span>' : ''}${u.approval === 'pending' ? ' <span class="a-tag">Site check pending</span>' : ''}</div>
        <small>${esc(u.email)}${u.phone ? ` · <a href="tel:${esc(u.phone)}">${esc(fmtPhone(u.phone))}</a>` : ''}</small>
      </div>
      <div class="a-actions">${actions(u)}</div>
    </div>`;
  body.innerHTML = `
    <h3 class="a-sub">Waiting for you (${pending.length})</h3>
    ${pending.length ? `<p class="muted small">Check each person lives in ${esc(s.name)} (flat number, a quick call) before approving. ${'Approved residents then get a final check from the BookMyHour team if they are new to the site.'}</p>
      <div class="a-list">${pending.map((u) => person(u, () => `
        <button class="btn btn-sm btn-primary" data-act="approve">${icon('check', 16)} Approve</button>
        <button class="btn btn-sm btn-danger" data-act="reject">Decline</button>`)).join('')}</div>`
      : '<p class="muted">No requests right now.</p>'}
    <h3 class="a-sub">Residents (${members.length})</h3>
    <div class="a-list">${members.map((u) => person(u, (x) => [
      you.societyAdmin && x.role === 'member' ? '<button class="btn btn-sm" data-act="committee">Add to committee</button>' : '',
      you.societyAdmin && x.role === 'committee' ? '<button class="btn btn-sm" data-act="member">Remove from committee</button>' : '',
      you.siteAdmin && x.role !== 'admin' ? '<button class="btn btn-sm" data-act="admin">Make society admin</button>' : '',
      x.id !== state.me.id && (x.role === 'member' || (x.role === 'committee' && you.societyAdmin) || you.siteAdmin) ? `<button class="btn btn-sm btn-danger" data-act="remove" aria-label="Remove ${esc(x.name)} from the society">${icon('trash', 16)}</button>` : '',
    ].join(''))).join('')}</div>`;

  body.insertAdjacentHTML('beforeend', '<div id="soc-photos"></div>');
  photoManager($('#soc-photos', body), s);
  if (location.hash === '#photos') $('#soc-photos', body).scrollIntoView({ block: 'start' });
  body.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const id = Number(b.closest('.a-row').dataset.id);
    const u = [...pending, ...members].find((x) => x.id === id);
    const act = b.dataset.act;
    try {
      if (act === 'approve' || act === 'reject') {
        if (act === 'reject' && !(await confirmModal(`Decline ${u.name}?`, `They won't be added to ${s.name}. They can ask again later.`, { okText: 'Decline', danger: true }))) return;
        await api(`/societies/${s.id}/members/${id}/decision`, { method: 'POST', body: { decision: act } });
        toast(act === 'approve' ? `${u.name} approved` : 'Declined', act === 'approve' ? 'ok' : '');
      } else if (act === 'remove') {
        if (!(await confirmModal(`Remove ${u.name} from ${s.name}?`, 'They stay on BookMyHour, but are no longer in the society. Society-only people become public.', { okText: 'Remove', danger: true }))) return;
        await api(`/societies/${s.id}/members/${id}/remove`, { method: 'POST' });
        toast('Removed');
      } else {
        await api(`/societies/${s.id}/members/${id}/role`, { method: 'POST', body: { role: act } });
        toast(act === 'committee' ? `${u.name} is now on the committee` : act === 'admin' ? `${u.name} is now society admin` : 'Removed from the committee', 'ok');
      }
      manage(body, s);
    } catch (err) { toast(err.message, 'bad'); }
  }));
}

// ---------- photos ----------
/** Cover picture and a strip of the society's other photos (everyone can see them). */
function gallery(s, me) {
  const photos = (s.photos || []).filter((p) => PHOTO_RE.test(p.path));
  if (!photos.length) {
    return me.canManage ? `<p class="soc-nophoto">${icon('camera', 18)} No photos yet. <a href="/society/${esc(s.slug)}?tab=manage#photos">Add photos of ${esc(s.name)}</a> so residents recognise it.</p>` : '';
  }
  const [cover, ...rest] = photos;
  return `<div class="soc-gallery">
    <button type="button" class="soc-hero" data-photo="0" aria-label="View photo${cover.caption ? `: ${esc(cover.caption)}` : ''}">
      <img src="${esc(cover.path)}" alt="${esc(cover.caption || s.name)}" decoding="async">
      ${photos.length > 1 ? `<span class="soc-count">${icon('camera', 15)} ${photos.length} photos</span>` : ''}
    </button>
    ${rest.length ? `<div class="soc-thumbs">${rest.slice(0, 4).map((p, i) => `
      <button type="button" data-photo="${i + 1}" aria-label="View photo${p.caption ? `: ${esc(p.caption)}` : ''}">
        <img src="${esc(p.path)}" alt="${esc(p.caption || '')}" loading="lazy" decoding="async">
        ${i === 3 && rest.length > 4 ? `<span class="soc-more">+${rest.length - 4}</span>` : ''}
      </button>`).join('')}</div>` : ''}
  </div>`;
}

function wireGallery(el, s) {
  const photos = (s.photos || []).filter((p) => PHOTO_RE.test(p.path));
  el.querySelectorAll('[data-photo]').forEach((b) => b.addEventListener('click', () => viewer(photos, Number(b.dataset.photo), s.name)));
}

/** Full-size photo with previous / next (buttons and arrow keys). */
function viewer(photos, start, name) {
  let i = start;
  const m = openModal('<div class="soc-viewer"></div>', { wide: true });
  const box = $('.soc-viewer', m.el);
  const draw = () => {
    const p = photos[i];
    box.innerHTML = `<img src="${esc(p.path)}" alt="${esc(p.caption || name)}">
      <div class="soc-viewer-bar">
        <span>${p.caption ? esc(p.caption) : `<span class="muted">${esc(name)}</span>`}</span>
        ${photos.length > 1 ? `<span class="soc-viewer-nav">
          <button type="button" class="btn btn-sm" data-go="-1" aria-label="Previous photo">${icon('arrowLeft', 16)}</button>
          <span class="muted small">${i + 1} / ${photos.length}</span>
          <button type="button" class="btn btn-sm" data-go="1" aria-label="Next photo">${icon('arrowRight', 16)}</button></span>` : ''}
      </div>`;
    box.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.go))));
  };
  const go = (d) => { i = (i + d + photos.length) % photos.length; draw(); };
  const onKey = (e) => {
    if (!document.body.contains(box)) { document.removeEventListener('keydown', onKey); return; }
    if (e.key === 'ArrowRight') go(1);
    if (e.key === 'ArrowLeft') go(-1);
  };
  document.addEventListener('keydown', onKey);
  draw();
}

/** Committee: add photos, write captions, choose the cover, remove. */
function photoManager(box, s) {
  let photos = s.photos || [];
  const MAX = 12;
  const draw = () => {
    box.innerHTML = `
      <h3 class="a-sub" id="photos">Photos (${photos.length} of ${MAX})</h3>
      <p class="muted small">Everyone can see these on the society page; the cover also shows on its card on the home page and in Explore. Gate, towers, clubhouse, garden, events: whatever makes ${esc(s.name)} recognisable.</p>
      <div class="soc-pm">
        ${photos.map((p) => `
          <div class="soc-pm-item" data-pid="${p.id}">
            <div class="soc-pm-img"><img src="${esc(p.path)}" alt="" loading="lazy">${Number(p.is_cover) ? '<span class="a-tag">Cover</span>' : ''}</div>
            <input class="input" data-caption maxlength="140" value="${esc(p.caption)}" placeholder="Caption (optional)" aria-label="Caption">
            <div class="soc-pm-actions">
              ${Number(p.is_cover) ? '' : '<button type="button" class="btn btn-sm" data-cover>Make cover</button>'}
              <button type="button" class="btn btn-sm btn-danger" data-remove aria-label="Remove photo">${icon('trash', 16)}</button>
            </div>
          </div>`).join('')}
        ${photos.length < MAX ? `<label class="soc-pm-add">${icon('camera', 26)}<b>Add photos</b><small>JPG, PNG or WebP · you can pick several</small>
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></label>` : ''}
      </div>
      <p class="place-status" id="pm-status" aria-live="polite"></p>`;
    const status = $('#pm-status', box);
    const file = $('.soc-pm-add input', box);
    file?.addEventListener('change', async () => {
      const files = [...file.files].slice(0, MAX - photos.length);
      if (file.files.length > files.length) toast(`Only ${MAX - photos.length} more fit, so the rest were skipped`);
      for (const [n, f] of files.entries()) {
        status.innerHTML = `<span class="muted">Uploading ${n + 1} of ${files.length}…</span>`;
        try {
          const image = await fitJpeg(f);
          ({ photos } = await api(`/societies/${s.id}/photos`, { method: 'POST', body: { image } }));
        } catch (err) { toast(err.message, 'bad'); }
      }
      toast(files.length === 1 ? 'Photo added' : `${files.length} photos added`, 'ok');
      s.photos = photos;
      draw();
    });
    box.querySelectorAll('.soc-pm-item').forEach((item) => {
      const pid = Number(item.dataset.pid);
      const cap = $('[data-caption]', item);
      cap.addEventListener('change', async () => {
        try { ({ photos } = await api(`/societies/${s.id}/photos/${pid}`, { method: 'PUT', body: { caption: cap.value } })); s.photos = photos; toast('Caption saved', 'ok'); }
        catch (err) { toast(err.message, 'bad'); }
      });
      $('[data-cover]', item)?.addEventListener('click', async () => {
        try { ({ photos } = await api(`/societies/${s.id}/photos/${pid}`, { method: 'PUT', body: { cover: true } })); s.photos = photos; toast('Cover changed', 'ok'); draw(); }
        catch (err) { toast(err.message, 'bad'); }
      });
      $('[data-remove]', item).addEventListener('click', async () => {
        if (!(await confirmModal('Remove this photo?', 'It will no longer show on the society page.', { okText: 'Remove', danger: true }))) return;
        try { ({ photos } = await api(`/societies/${s.id}/photos/${pid}`, { method: 'DELETE' })); s.photos = photos; toast('Removed'); draw(); }
        catch (err) { toast(err.message, 'bad'); }
      });
    });
  };
  draw();
}
