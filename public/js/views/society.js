// A society's page: bookmyhour.in/society/<slug>. Residents see their neighbours; the committee
// approves new residents and (the society admin) chooses the committee.
import { api } from '../api.js';
import { state } from '../state.js';
import { openAuth } from '../auth.js';
import { $, esc, icon, avatar, memberCard, pageBand, confirmModal, toast, navigate, setMeta } from '../ui.js';
import { joinModal } from '../society-ui.js';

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
    ${pageBand('Society', esc(s.name), `${where ? `${icon('pin', 16)} ${esc(where)} · ` : ''}${s.members} resident${s.members === 1 ? '' : 's'} on bookmyhour`)}
    <div class="container">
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
        : `<div class="success-actions" style="justify-content:flex-start"><button class="btn btn-primary" id="soc-signup">Join bookmyhour as a resident</button><button class="btn" id="soc-login">I have an account: log in</button></div>`}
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
    ${pending.length ? `<p class="muted small">Check each person lives in ${esc(s.name)} (flat number, a quick call) before approving. ${'Approved residents then get a final check from the bookmyhour team if they are new to the site.'}</p>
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
        if (!(await confirmModal(`Remove ${u.name} from ${s.name}?`, 'They stay on bookmyhour, but are no longer in the society. Society-only people become public.', { okText: 'Remove', danger: true }))) return;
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
