// "Your area" box: type part of a place name and pick it from the site's own area list (plus map
// search results when the list has little). Anything missing can be added, and is then offered to everyone.
import { api } from './api.js';
import { esc, icon } from './ui.js';

let uid = 0;

/** The search box. `value` is what to show for their current location, e.g. "Hennur, Bengaluru". */
export function placeInput({ value = '', placeholder = 'Start typing your area, e.g. Hennur' } = {}) {
  const id = `place-${++uid}`;
  return `<div class="place-box" data-place="${id}">
      <span class="place-ic">${icon('pin', 18)}</span>
      <input class="input" type="text" id="${id}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off"
        autocapitalize="words" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list">
      <ul class="place-list" id="${id}-list" role="listbox" hidden></ul>
    </div>
    <div class="place-status" id="${id}-status" aria-live="polite"></div>
    <div class="place-add" id="${id}-add" hidden></div>`;
}

let citiesPromise = null;
const loadCities = () => (citiesPromise ||= api('/areas/cities').catch((e) => { citiesPromise = null; throw e; }));

/**
 * Makes the box search as you type. Returns getState() → { changed, place, pending }:
 * changed = they picked a new place or cleared it; pending = they typed but didn't pick.
 */
export function wirePlace(root) {
  const box = root.querySelector('.place-box');
  const input = box.querySelector('input');
  const list = box.querySelector('.place-list');
  const status = root.querySelector(`#${input.id}-status`);
  const addBox = root.querySelector(`#${input.id}-add`);
  const original = input.value;
  const originalCity = original.includes(',') ? original.split(',').pop().trim() : original.trim();
  let picked = null;
  let changed = false;
  let results = [];
  let offerAdd = false; // last row: "Add … as a new area"
  let active = -1;
  let timer;
  let seq = 0;

  const typed = () => input.value.split(',')[0].trim();
  const rows = () => results.length + (offerAdd ? 1 : 0);
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const say = (html, cls = '') => { status.className = `place-status ${cls}`; status.innerHTML = html; };

  function render() {
    const fromMap = results.some((p) => p.source === 'map');
    list.innerHTML = results.map((p, i) => `
      <li role="option" id="${input.id}-o${i}" data-i="${i}" class="${i === active ? 'active' : ''}" aria-selected="${i === active}">
        ${icon('pin', 15)}<span><b>${esc(p.locality || p.city)}</b><small>${esc([p.locality ? p.city : '', p.state].filter(Boolean).join(', '))}</small></span>
      </li>`).join('') +
      (offerAdd ? `<li role="option" id="${input.id}-o${results.length}" data-add="1" class="place-addrow ${active === results.length ? 'active' : ''}" aria-selected="${active === results.length}">
        ${icon('plus', 15)}<span><b>Add “${esc(typed())}” as a new area</b><small>Not listed? Add it and others can pick it too</small></span></li>` : '') +
      (fromMap ? '<li class="place-credit" aria-hidden="true">Some places © OpenStreetMap contributors</li>' : '');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', active >= 0 ? `${input.id}-o${active}` : '');
  }

  function choose(p, note = '') {
    picked = p;
    changed = true;
    input.value = p.locality ? `${p.locality}, ${p.city}` : p.city;
    close();
    addBox.hidden = true;
    say(`${icon('check', 15)} <span>${esc(p.label)}${note}</span>`, 'ok');
  }
  const pick = (i) => (i === results.length && offerAdd ? openAdd() : results[i] && choose(results[i]));

  async function search() {
    const q = input.value.trim();
    const mine = ++seq;
    if (q.length < 2) { close(); return; }
    say('<span class="muted">Searching…</span>');
    let failed = false;
    try {
      const r = await api(`/places?q=${encodeURIComponent(q)}`);
      if (mine !== seq) return;
      results = r.places;
    } catch (e) {
      if (mine !== seq) return;
      if (e.status === 429) { close(); say(esc(e.message), 'bad'); return; }
      results = [];
      failed = true;
    }
    const t = typed().toLowerCase();
    offerAdd = t.length >= 2 && !results.some((p) => (p.locality || p.city).toLowerCase() === t);
    active = results.length ? 0 : offerAdd ? results.length : -1;
    if (rows()) render(); else close();
    say(failed ? '<span class="muted">Search is slow right now. You can add your area below.</span>'
      : results.length ? '' : '<span class="muted">Not in our list yet. Add it below.</span>');
  }

  // ----- adding an area that isn't listed -----
  async function openAdd() {
    close();
    const name = typed();
    addBox.hidden = false;
    addBox.innerHTML = '<p class="muted small">Loading cities…</p>';
    let data;
    try { data = await loadCities(); } catch (e) { addBox.innerHTML = `<p class="place-status bad">${esc(e.message)}</p>`; return; }
    const guess = (input.value.split(',')[1] || '').trim().toLowerCase() || results[0]?.city.toLowerCase() || originalCity.toLowerCase();
    const match = data.cities.find((c) => c.city.toLowerCase() === guess)
      || data.cities.find((c) => guess && c.city.toLowerCase().startsWith(guess));
    const isCity = false; // most missing names are areas; "My city isn't listed" covers a new city
    addBox.innerHTML = `
      <p class="place-add-head">${icon('plus', 16)} Add <b>${esc(name)}</b> as a new area</p>
      <label class="field"><span>Which city is it in?</span>
        <select class="input" data-f="city">
          <option value="">Choose the city…</option>
          ${data.cities.map((c) => `<option value="${esc(c.city)}" ${match && match.city === c.city ? 'selected' : ''}>${esc(c.city)}${c.state && c.state !== c.city ? ` (${esc(c.state)})` : ''}</option>`).join('')}
          <option value="__new" ${isCity ? 'selected' : ''}>My city isn't listed…</option>
        </select></label>
      <div data-f="newcity" ${isCity ? '' : 'hidden'}>
        <label class="field"><span>City or town</span><input class="input" data-f="cityname" maxlength="40" value="${isCity ? esc(name) : ''}" placeholder="e.g. Hosur"></label>
        <label class="field"><span>State</span><select class="input" data-f="state"><option value="">Choose the state…</option>${data.states.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
        <label class="check small"><input type="checkbox" data-f="cityonly" ${isCity ? 'checked' : ''}> “${esc(name)}” is the city itself, not an area in it</label>
      </div>
      <div class="place-add-actions">
        <button type="button" class="btn btn-sm btn-primary" data-f="save">Add area</button>
        <button type="button" class="btn btn-sm" data-f="cancel">Cancel</button>
      </div>
      <p class="place-status bad" data-f="err" hidden></p>`;
    const f = (k) => addBox.querySelector(`[data-f="${k}"]`);
    f('city').addEventListener('change', () => { f('newcity').hidden = f('city').value !== '__new'; });
    f('cancel').addEventListener('click', () => { addBox.hidden = true; input.focus(); });
    // Enter here must not submit the sign-up / profile form around it
    addBox.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); f('save').click(); } });
    f('save').addEventListener('click', async () => {
      const err = f('err');
      err.hidden = true;
      const newCity = f('city').value === '__new';
      const body = newCity
        ? { city: f('cityname').value, state: f('state').value, locality: f('cityonly').checked ? '' : name }
        : { city: f('city').value, locality: name };
      if (!body.city) { err.textContent = newCity ? 'Please type the city or town' : 'Please choose the city'; err.hidden = false; return; }
      if (newCity && !body.state) { err.textContent = 'Please choose the state'; err.hidden = false; return; }
      f('save').disabled = true;
      try {
        const { place } = await api('/areas', { method: 'POST', body });
        choose(place, ' <span class="muted">· added to the list</span>');
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
        f('save').disabled = false;
      }
    });
    (match && !isCity ? f('save') : isCity ? f('state') : f('city')).focus();
  }

  input.addEventListener('input', () => {
    picked = null;
    addBox.hidden = true;
    changed = input.value.trim() === '' && original !== '';
    if (!input.value.trim()) { close(); say(original ? '<span class="muted">Your location will be removed when you save.</span>' : ''); return; }
    clearTimeout(timer);
    timer = setTimeout(search, 300);
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + rows()) % rows();
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active >= 0 ? active : 0);
    } else if (e.key === 'Escape') {
      close();
    }
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[data-i], [data-add]');
    if (!li) return;
    e.preventDefault();
    if (li.dataset.add) openAdd(); else pick(Number(li.dataset.i));
  });
  input.addEventListener('blur', () => setTimeout(close, 150));

  return () => ({
    changed: changed || !!picked,
    place: picked ? { city: picked.city, locality: picked.locality, lat: picked.lat, lng: picked.lng, sig: picked.sig } : null,
    pending: !picked && input.value.trim() !== '' && input.value !== original,
  });
}
