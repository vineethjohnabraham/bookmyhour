// "Your area" box: type part of a place name and pick a real place from the map search.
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
    <div class="place-status" id="${id}-status" aria-live="polite"></div>`;
}

/**
 * Makes the box search as you type. Returns getState() → { changed, place, pending }:
 * changed = they picked a new place or cleared it; pending = they typed but didn't pick.
 */
export function wirePlace(root) {
  const box = root.querySelector('.place-box');
  const input = box.querySelector('input');
  const list = box.querySelector('.place-list');
  const status = root.querySelector(`#${input.id}-status`);
  const original = input.value;
  let picked = null;
  let changed = false;
  let results = [];
  let active = -1;
  let timer;
  let seq = 0;

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const say = (html, cls = '') => { status.className = `place-status ${cls}`; status.innerHTML = html; };

  function render() {
    list.innerHTML = results.map((p, i) => `
      <li role="option" id="${input.id}-o${i}" data-i="${i}" class="${i === active ? 'active' : ''}" aria-selected="${i === active}">
        ${icon('pin', 15)}<span><b>${esc(p.locality || p.city)}</b><small>${esc([p.locality ? p.city : '', p.state].filter(Boolean).join(', '))}</small></span>
      </li>`).join('') + '<li class="place-credit" aria-hidden="true">Places © OpenStreetMap contributors</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', active >= 0 ? `${input.id}-o${active}` : '');
  }

  function pick(i) {
    const p = results[i];
    if (!p) return;
    picked = p;
    changed = true;
    input.value = p.locality ? `${p.locality}, ${p.city}` : p.city;
    close();
    say(`${icon('check', 15)} ${esc(p.label)}`, 'ok');
  }

  async function search() {
    const q = input.value.trim();
    const mine = ++seq;
    if (q.length < 2) { close(); return; }
    say('<span class="muted">Searching…</span>');
    try {
      let r;
      try {
        r = await api(`/places?q=${encodeURIComponent(q)}`);
      } catch (e) {
        // The map service hiccups now and then: wait a moment and try once more
        if (mine !== seq || e.status === 429) throw e;
        say('<span class="muted">Still searching…</span>');
        await new Promise((res) => setTimeout(res, 1500));
        if (mine !== seq) return;
        r = await api(`/places?q=${encodeURIComponent(q)}`);
      }
      if (mine !== seq) return;
      results = r.places;
      active = results.length ? 0 : -1;
      if (results.length) { render(); say(''); } else { close(); say(`${icon('x', 15)} No places found. Try another spelling, or a nearby area or city.`, 'bad'); }
    } catch (e) {
      if (mine === seq) { close(); say(e.status === 429 ? esc(e.message) : 'Area search is busy right now. Try again in a moment, or leave this empty and add your area later from your profile.', 'bad'); }
    }
  }

  input.addEventListener('input', () => {
    picked = null;
    changed = input.value.trim() === '' && original !== '';
    if (!input.value.trim()) { close(); say(original ? '<span class="muted">Your location will be removed when you save.</span>' : ''); return; }
    clearTimeout(timer);
    timer = setTimeout(search, 450);
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active >= 0 ? active : 0);
    } else if (e.key === 'Escape') {
      close();
    }
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) { e.preventDefault(); pick(Number(li.dataset.i)); }
  });
  input.addEventListener('blur', () => setTimeout(close, 150));

  return () => ({
    changed: changed || !!picked,
    place: picked ? { city: picked.city, locality: picked.locality, lat: picked.lat, lng: picked.lng, sig: picked.sig } : null,
    pending: !picked && input.value.trim() !== '' && input.value !== original,
  });
}
