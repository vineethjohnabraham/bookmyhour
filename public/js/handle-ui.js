// Page name box (bookmyhour.in/<name>) with a live "is it free?" check, and sharing a page.
import { api } from './api.js';
import { $, esc, icon, openModal, toast } from './ui.js';

export const pageUrl = (m) => `${location.origin}/${m.handle ? m.handle : `member/${m.id}`}`;
const shortUrl = (handle) => `${location.host}/${handle}`;

/** Same tidy-up as the server: "Priya Yoga!" -> "priya-yoga". */
export const normalise = (s) => String(s || '').trim().toLowerCase()
  .replace(/[\s_.]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');

/** The input with the site address in front of it. */
export function handleInput({ name = 'handle', value = '', placeholder = 'your-name' } = {}) {
  return `<div class="handle-box">
      <span class="handle-prefix">${esc(location.host)}/</span>
      <input name="${name}" value="${esc(value)}" maxlength="40" placeholder="${esc(placeholder)}"
        autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" aria-describedby="${name}-status">
    </div>
    <div class="handle-status" id="${name}-status" aria-live="polite"></div>`;
}

/**
 * Checks the name as the person types. `getState()` returns { handle, ok } for the form to use.
 * Pass `nameInput` to suggest a free name from their name until they type their own.
 */
export function wireHandle(root, { name = 'handle', current: initial = '', nameInput = null, localityInput = null, optional = false } = {}) {
  let current = initial;
  const input = root.querySelector(`input[name="${name}"]`);
  const status = root.querySelector(`#${name}-status`);
  let state = { handle: normalise(input.value), ok: !!input.value && input.value === current };
  let timer;
  let seq = 0;
  let touched = !!input.value;

  const show = (html, cls) => { status.className = `handle-status ${cls || ''}`; status.innerHTML = html; };

  async function check() {
    const handle = normalise(input.value);
    const mine = ++seq;
    if (!handle) {
      state = { handle: '', ok: optional };
      show(optional ? '<span class="muted">Optional. You can add it later in your profile.</span>' : '', '');
      return;
    }
    if (handle === current) { state = { handle, ok: true }; show(`${icon('check', 15)} This is your page: <b>${esc(shortUrl(handle))}</b>`, 'ok'); return; }
    show('<span class="muted">Checking…</span>', '');
    try {
      const r = await api(`/handles/check?h=${encodeURIComponent(handle)}`);
      if (mine !== seq) return; // a newer check is on its way
      state = { handle: r.handle, ok: r.available };
      if (r.available) {
        show(`${icon('check', 15)} <b>${esc(shortUrl(r.handle))}</b> is available`, 'ok');
      } else {
        show(`${icon('x', 15)} ${esc(r.reason)}${r.suggestions?.length ? ` Try: ${r.suggestions.map((s) => `<button type="button" class="handle-chip" data-h="${esc(s)}">${esc(s)}</button>`).join(' ')}` : ''}`, 'bad');
        status.querySelectorAll('[data-h]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.h; touched = true; check(); }));
      }
    } catch { if (mine === seq) show('<span class="muted">Could not check right now.</span>', ''); }
  }

  input.addEventListener('input', () => { touched = true; clearTimeout(timer); timer = setTimeout(check, 300); });
  input.addEventListener('blur', () => { const n = normalise(input.value); if (n !== input.value) { input.value = n; check(); } });

  // Suggest from their name until they type their own
  if (nameInput) {
    let st;
    const suggestName = () => {
      if (touched) return;
      clearTimeout(st);
      st = setTimeout(async () => {
        if (touched || !nameInput.value.trim()) return;
        const r = await api(`/handles/check?name=${encodeURIComponent(nameInput.value)}&locality=${encodeURIComponent(localityInput?.value || '')}`).catch(() => null);
        if (r?.suggestion && !touched) { input.value = r.suggestion; check(); }
      }, 500);
    };
    nameInput.addEventListener('input', suggestName);
  }
  check();
  // getState() for the form; getState.setCurrent(h) after saving a new name
  return Object.assign(() => state, { setCurrent: (h) => { current = h; check(); } });
}

/** Share someone's page: the phone's share sheet where available, otherwise copy / WhatsApp. */
export async function sharePage(m, { mine = false } = {}) {
  const url = pageUrl(m);
  const text = mine ? `Book a session with me on BookMyHour.in` : `Book a session with ${m.name} on BookMyHour.in`;
  if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await navigator.share({ title: m.name, text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  const modal = openModal(`
    <h2>Share ${mine ? 'your page' : `${esc(m.name.split(' ')[0])}'s page`}</h2>
    <p class="muted">${mine ? 'Send this link to people so they can see your sessions and book you.' : 'Anyone with this link can see the profile and book a session.'}</p>
    <div class="copy-row"><input readonly value="${esc(url)}" aria-label="Page link" id="share-url"><button class="btn btn-sm btn-primary" id="share-copy">${icon('copy', 16)} Copy</button></div>
    <div class="share-row">
      <a class="btn" href="https://wa.me/?text=${encodeURIComponent(`${text}: ${url}`)}" target="_blank" rel="noopener">${icon('message', 18)} WhatsApp</a>
      <a class="btn" href="mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(`${text}:\n${url}`)}">${icon('send', 18)} Email</a>
    </div>`, { sheet: true });
  $('#share-copy', modal.el).addEventListener('click', async () => {
    const i = $('#share-url', modal.el);
    try { await navigator.clipboard.writeText(i.value); } catch { i.select(); document.execCommand('copy'); }
    toast('Link copied', 'ok');
  });
}
