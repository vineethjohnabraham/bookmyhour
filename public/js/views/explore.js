import { api } from '../api.js';
import { state } from '../state.js';
import { $, esc, icon, memberCard, loaderHTML, pageBand, navigate, setMeta } from '../ui.js';
import { requireLogin } from '../auth.js';
import { addSocietyModal, societyCard } from '../society-ui.js';

/** Members | Societies: underline tabs, each with how many there are. */
const viewTabs = (view) => `<nav class="explore-tabs" role="tablist" aria-label="Explore">
  <a role="tab" href="/explore" class="${view === 'members' ? 'active' : ''}" aria-selected="${view === 'members'}">${icon('users', 18)} Members<span class="tab-count" data-count="members">${state.meta?.stats?.members ?? ''}</span></a>
  <a role="tab" href="/explore?view=societies" class="${view === 'societies' ? 'active' : ''}" aria-selected="${view === 'societies'}">${icon('home', 18)} Societies<span class="tab-count" data-count="societies"></span></a></nav>`;
/** Fill in the societies count (one small, cached request). */
const fillSocietyCount = (el) => api('/societies').then(({ societies }) => {
  const c = el.querySelector('[data-count="societies"]');
  if (c) c.textContent = societies.length;
}).catch(() => {});

export async function explore(el, { params, signal }) {
  if (params.get('view') === 'societies') return societiesView(el);
  const { categories, cities } = state.meta;
  const f = {
    q: params.get('q') || '',
    category: params.get('category') || '',
    city: params.get('city') || '',
    mode: params.get('mode') || '',
    type: params.get('type') || 'all',
  };

  el.innerHTML = `
  ${pageBand('Our community', 'Meet the <em>members</em>', 'Practitioners offering sessions, and people looking to learn, across India and online.')}
  <div class="container">
    ${viewTabs('members')}
    <div class="cat-tabs" role="group" aria-label="Discipline">
      <button class="cat-tab" data-cat="">${icon('users', 18)} All</button>
      ${categories.map((c) => `<button class="cat-tab" data-cat="${c.id}">${icon(c.id, 18)} ${esc(c.name)}</button>`).join('')}
    </div>
    <div class="filter-row">
      <div class="search">${icon('search', 18)}<input class="input" id="f-q" type="search" placeholder="Search name, session or locality" value="${esc(f.q)}" aria-label="Search"></div>
      <select class="input" id="f-city" aria-label="City"><option value="">All cities</option>${cities.map((c) => `<option ${c === f.city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select class="input" id="f-mode" aria-label="Session format">
        <option value="">Online or in person</option>
        <option value="online" ${f.mode === 'online' ? 'selected' : ''}>Online</option>
        <option value="in_person" ${f.mode === 'in_person' ? 'selected' : ''}>In person</option>
      </select>
    </div>
    <div class="result-bar">
      <p class="result-count" id="count" aria-live="polite"></p>
      <div class="seg" role="group" aria-label="Show">
        <button data-type="all">Everyone</button>
        <button data-type="providers">Practitioners</button>
        <button data-type="learners">Learners</button>
      </div>
    </div>
    <div id="results">${loaderHTML}</div>
  </div>`;

  const results = $('#results', el);
  fillSocietyCount(el);
  let seq = 0;

  const syncUI = () => {
    el.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('active', b.dataset.cat === f.category));
    el.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('active', b.dataset.type === f.type));
  };

  async function load() {
    syncUI();
    const p = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && !(k === 'type' && v === 'all')));
    history.replaceState(null, '', `/explore${p.size ? `?${p}` : ''}`);
    const my = ++seq;
    const { members, total } = await api(`/members?${p}`);
    const mc = el.querySelector('[data-count="members"]');
    if (mc && total !== undefined) mc.textContent = total; // everyone they can see, before filters
    if (my !== seq || signal.aborted) return;
    $('#count', el).innerHTML = `<b>${members.length}</b> ${members.length === 1 ? 'member' : 'members'}`;
    results.innerHTML = members.length
      ? `<div class="pgrid">${members.map(memberCard).join('')}</div>`
      : `<div class="empty">${icon('search', 44)}<h3>No one matches yet</h3>
         <p class="muted">Try a different city or discipline, or clear your filters.</p>
         <button class="btn" id="clear">Clear filters</button></div>`;
    $('#clear', results)?.addEventListener('click', () => {
      Object.assign(f, { q: '', category: '', city: '', mode: '', type: 'all' });
      $('#f-q', el).value = ''; $('#f-city', el).value = ''; $('#f-mode', el).value = '';
      load();
    });
  }

  el.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { f.category = b.dataset.cat; load(); }));
  el.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => { f.type = b.dataset.type; load(); }));
  $('#f-city', el).addEventListener('change', (e) => { f.city = e.target.value; load(); });
  $('#f-mode', el).addEventListener('change', (e) => { f.mode = e.target.value; load(); });
  let t;
  $('#f-q', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value.trim(); load(); }, 250); });

  await load();
  const active = el.querySelector('.cat-tab.active');
  if (active) active.parentElement.scrollLeft = active.offsetLeft - 40;
}

/** Explore › Societies: apartment societies on BookMyHour, and adding yours. */
async function societiesView(el) {
  setMeta({ title: 'Apartment societies', description: 'Apartment societies on BookMyHour.in: residents book yoga, fitness, tuition, music and more with their neighbours.' });
  el.innerHTML = `
  ${pageBand('Our community', 'Apartment <em>societies</em>', 'Residents book yoga, fitness, tuition, music and more with their neighbours. Each society\'s committee confirms who lives there.')}
  <div class="container">
    ${viewTabs('societies')}
    <div class="filter-row">
      <div class="search">${icon('search', 18)}<input class="input" id="s-q" type="search" placeholder="Search a society, area or city" aria-label="Search societies"></div>
      <button class="btn btn-primary" id="s-add">${icon('plus', 16)} Add your society</button>
    </div>
    <div id="s-results">${loaderHTML}</div>
  </div>`;
  const { societies } = await api('/societies');
  $('[data-count="societies"]', el).textContent = societies.length;
  const draw = (q = '') => {
    const t = q.trim().toLowerCase();
    const list = societies.filter((s) => !t || [s.name, s.locality, s.city].join(' ').toLowerCase().includes(t));
    $('#s-results', el).innerHTML = list.length
      ? `<p class="result-count"><b>${list.length}</b> ${list.length === 1 ? 'society' : 'societies'}</p>
        <div class="soc-grid">${list.map(societyCard).join('')}</div>`
      : `<div class="empty">${icon('home', 44)}<h3>${societies.length ? 'No society matches' : 'No societies yet'}</h3>
         <p class="muted">Live in an apartment society? Add it, and once we've checked it you can invite your neighbours.</p></div>`;
  };
  draw();
  $('#s-q', el).addEventListener('input', (e) => draw(e.target.value));
  $('#s-add', el).addEventListener('click', () => requireLogin((me) => {
    if (me.society && me.society.status !== 'rejected') {
      navigate('/profile#society');
      return;
    }
    addSocietyModal({ onDone: () => navigate('/profile#society') });
  }, 'signup'));
}
