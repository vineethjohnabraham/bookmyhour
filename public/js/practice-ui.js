// Practice picker: choose a listed practice, or type a new one. A new practice is saved
// when the form is sent, and from then on everyone sees it in this list.
import { api } from './api.js';
import { state, loadMeta } from './state.js';
import { esc, icon } from './ui.js';

const NEW = '__new__';
let uid = 0;

/** A <select> of practices with "+ Add a new practice…" at the end, plus the box for a new one. */
export function practicePicker({ value = '', name = 'category', placeholder = 'Choose…', allowEmpty = false } = {}) {
  const id = `prac-${++uid}`;
  const cats = state.meta.categories;
  return `<div class="practice-pick" data-pick="${id}">
    <select name="${name}" id="${id}">
      ${allowEmpty || !value ? `<option value="">${esc(placeholder)}</option>` : ''}
      ${cats.map((c) => `<option value="${esc(c.id)}" ${c.id === value ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      <option value="${NEW}">+ Add a new practice…</option>
    </select>
    <div class="practice-new" hidden>
      <input type="text" maxlength="40" placeholder="e.g. Pottery, Guitar, Kickboxing" autocomplete="off" aria-label="New practice name">
      <div class="practice-status" aria-live="polite"></div>
    </div>
  </div>`;
}

/**
 * Wires the picker. getState() → { category } for a listed one, { newCategory } for a new one,
 * { pending } if they chose "add new" but typed nothing, or {} if nothing is chosen.
 */
export function wirePracticePicker(root) {
  const box = root.querySelector('.practice-pick');
  const select = box.querySelector('select');
  const wrap = box.querySelector('.practice-new');
  const input = wrap.querySelector('input');
  const status = wrap.querySelector('.practice-status');
  let timer;
  let seq = 0;

  const show = () => {
    wrap.hidden = select.value !== NEW;
    if (!wrap.hidden) setTimeout(() => input.focus(), 30);
  };
  select.addEventListener('change', show);

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { status.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      const mine = ++seq;
      const r = await api(`/categories/suggest?q=${encodeURIComponent(q)}`).catch(() => null);
      if (!r || mine !== seq) return;
      if (r.exact) {
        status.className = 'practice-status ok';
        status.innerHTML = `${icon('check', 15)} <b>${esc(r.exact.name)}</b> is already listed. <button type="button" class="link-btn" data-use="${esc(r.exact.id)}">Use it</button>`;
      } else if (r.suggestions.length) {
        status.className = 'practice-status';
        status.innerHTML = `Did you mean ${r.suggestions.map((c) => `<button type="button" class="handle-chip" data-use="${esc(c.id)}">${esc(c.name)}</button>`).join(' ')}? Otherwise <b>${esc(q)}</b> will be added.`;
      } else {
        status.className = 'practice-status ok';
        status.innerHTML = `${icon('plus', 15)} <b>${esc(q)}</b> will be added as a new practice.`;
      }
      status.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => {
        select.value = b.dataset.use;
        input.value = '';
        status.innerHTML = '';
        show();
      }));
    }, 250);
  });

  show();
  return () => {
    if (select.value === NEW) return input.value.trim() ? { newCategory: input.value.trim() } : { pending: true };
    return select.value ? { category: select.value } : {};
  };
}

/** After saving a new practice, refresh the list so it shows everywhere. */
export const refreshPractices = () => loadMeta().catch(() => {});
