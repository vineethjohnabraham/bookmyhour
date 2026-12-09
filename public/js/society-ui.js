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

/** A member adds their apartment society; the bookmyhour team checks it before it goes live. */
export function addSocietyModal({ onDone } = {}) {
  const m = openModal(`<h2>Add your society</h2>
    <p class="muted">Tell us about your apartment society. The bookmyhour team checks it's real, then it goes live and you become its society admin: you choose the committee and approve neighbours as they join.</p>
    <form id="soc-add" novalidate><div class="form-error" hidden></div>
      <label class="field"><span>Society name</span><input name="name" maxlength="80" placeholder="e.g. Prestige Lakeside Habitat" required></label>
      <div class="a-two">
        <label class="field"><span>Area</span><input name="locality" maxlength="80" placeholder="e.g. Varthur"></label>
        <label class="field"><span>City</span><input name="city" maxlength="60" placeholder="e.g. Bengaluru" required></label>
      </div>
      <label class="field"><span>About <small>(optional: number of homes, landmark)</small></span><textarea name="about" maxlength="500" style="min-height:64px" placeholder="e.g. 600 homes near Varthur lake"></textarea></label>
      <label class="field"><span>Your flat or house number <small>(only the committee and the site admin see it)</small></span><input name="flat" maxlength="30" placeholder="e.g. B-1204" required></label>
      ${visibilityChoice('public')}
      <button class="btn btn-primary btn-block" type="submit">Send for approval</button>
    </form>`);
  $('#soc-add', m.el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const box = $('.form-error', f);
    const missing = !f.name.value.trim() ? 'Please enter the society name' : !f.city.value.trim() ? 'Please enter the city' : !f.flat.value.trim() ? 'Please enter your flat or house number' : '';
    if (missing) { box.textContent = missing; box.hidden = false; return; }
    const btn = $('button[type=submit]', f);
    busy(btn, true, 'Sending');
    try {
      await api('/societies/request', { method: 'POST', body: { name: f.name.value, locality: f.locality.value, city: f.city.value, about: f.about.value, flat: f.flat.value, visibility: f.visibility.value } });
      await loadMe();
      m.close();
      toast("Thanks! We'll check your society and email you once it's live.", 'ok', 7000);
      onDone?.();
    } catch (err) {
      busy(btn, false);
      box.textContent = err.message; box.hidden = false;
    }
  });
}

/** A society's card (home page and Explore): its cover photo, or a house icon. */
export function societyCard(s) {
  const cover = /^\/uploads\/[\w-]+\.jpg$/.test(s.cover || '') ? s.cover : '';
  return `<a class="soc-card ${cover ? 'has-cover' : ''}" href="/society/${esc(s.slug)}">
    ${cover ? `<img class="soc-cover" src="${esc(cover)}" alt="" loading="lazy" decoding="async">` : `<span class="soc-ic">${icon('home', 22)}</span>`}
    <span class="soc-text"><b>${esc(s.name)}</b><small>${esc([s.locality, s.city].filter(Boolean).join(', '))}${s.members ? ` · ${s.members} resident${s.members === 1 ? '' : 's'}` : ''}</small></span>
    ${icon('arrowRight', 16)}
  </a>`;
}

/** Shrink a picked photo so its longer side is at most `max` px, keeping its shape, as a JPEG data URL. */
export async function fitJpeg(file, max = 1600) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Please choose JPG, PNG or WebP photos');
  if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} is over 25 MB. Please choose a smaller one.`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error(`We couldn't read ${file.name}. Please try another photo.`));
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.84);
  } finally {
    URL.revokeObjectURL(url);
  }
}
