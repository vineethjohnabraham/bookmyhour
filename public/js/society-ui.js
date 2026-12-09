// Shared by the society page, sign-up and the profile: joining a society, and who can see you.
import { api } from './api.js';
import { loadMe } from './state.js';
import { $, esc, icon, openModal, toast, busy, navigate } from './ui.js';

/** Flat number and who sees them, then ask to join. */
export function joinModal(s, { onDone } = {}) {
  const m = openModal(`<h2>Join ${esc(s.name)}</h2>
    <p class="muted">Your committee checks you live here before you're added.</p>
    <form id="soc-jf" novalidate><div class="form-error" hidden></div>
      <label class="field"><span>Flat or house number <small>(only your committee and the site admin see it)</small></span><input name="flat" maxlength="30" placeholder="e.g. B-1204" required></label>
      ${visibilityChoice('public')}
      <button class="btn btn-primary btn-block" type="submit">Ask to join</button>
    </form>`);
  $('#soc-jf', m.el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const box = $('.form-error', f);
    if (!f.flat.value.trim()) { box.textContent = 'Please enter your flat or house number'; box.hidden = false; return; }
    busy($('button[type=submit]', f), true, 'Sending');
    try {
      await api(`/societies/${s.id}/join`, { method: 'POST', body: { flat: f.flat.value, visibility: f.visibility.value } });
      await loadMe();
      m.close();
      toast('Request sent to your committee', 'ok');
      if (onDone) onDone(); else navigate(`/society/${s.slug}`, { replace: true });
    } catch (err) {
      busy($('button[type=submit]', f), false);
      box.textContent = err.message; box.hidden = false;
    }
  });
}

/** "Who can see me?" radio pair, used when joining and in the profile. */
export function visibilityChoice(current = 'public') {
  return `<p class="label">Who can see and book you?</p>
    <div class="toggle-grid vis-grid" style="margin-bottom:1rem">
      <label class="check"><input type="radio" name="visibility" value="public" ${current !== 'society' ? 'checked' : ''}> ${icon('globe', 18)} <span><b>Everyone</b><small>On the public site and in your society</small></span></label>
      <label class="check"><input type="radio" name="visibility" value="society" ${current === 'society' ? 'checked' : ''}> ${icon('lock', 18)} <span><b>Only my society</b><small>Hidden from everyone else</small></span></label>
    </div>`;
}
