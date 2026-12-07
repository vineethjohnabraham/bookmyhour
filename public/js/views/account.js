// Pages reached from emailed links: /reset?token=… and /verify?token=…
import { api } from '../api.js';
import { state, setMe } from '../state.js';
import { $, icon, toast, busy, navigate } from '../ui.js';
import { openAuth } from '../auth.js';

const card = (inner) => `<div class="container"><div class="panel account-card">${inner}</div></div>`;

export async function resetPassword(el, { params }) {
  const token = params.get('token') || '';
  // Drop the token from the address bar so it isn't left in history or shared by accident.
  history.replaceState(null, '', '/reset');
  const { valid } = token ? await api('/auth/reset/check', { method: 'POST', body: { token } }) : { valid: false };

  if (!valid) {
    el.innerHTML = card(`<div class="empty" style="border:0;padding:1rem 0">${icon('lock', 44)}
      <h3>This link has expired</h3>
      <p class="muted">Reset links work once and expire after 1 hour. You can ask for a new one.</p>
      <button class="btn btn-primary" id="again">Send a new link</button></div>`);
    $('#again', el).addEventListener('click', () => {
      const m = openAuth('login');
      $('#forgot-link', m.el).click();
    });
    return;
  }

  el.innerHTML = card(`
    <div class="panel-head"><h2>Choose a new password</h2>${icon('lock', 22)}</div>
    <form id="reset-form" novalidate>
      <div class="form-error" hidden></div>
      <label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" placeholder="At least 8 characters" required minlength="8"></label>
      <label class="field"><span>Type it again</span><input name="confirm" type="password" autocomplete="new-password" required></label>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Save new password</button>
      <p class="muted small" style="margin:1rem 0 0">For your safety, this logs you out on all other devices.</p>
    </form>`);

  const form = $('#reset-form', el);
  const err = $('.form-error', form);
  form.password.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    const { password, confirm } = Object.fromEntries(new FormData(form));
    const show = (msg) => { err.textContent = msg; err.hidden = false; };
    if (password.length < 8) return show('Password must be at least 8 characters');
    if (password !== confirm) return show("The two passwords don't match");
    const btn = $('button[type=submit]', form);
    busy(btn, true, 'Saving');
    try {
      const r = await api('/auth/reset', { method: 'POST', body: { token, password } });
      setMe(r.user, r.counts);
      toast('Password changed. You are logged in.', 'ok');
      navigate('/');
    } catch (e2) {
      busy(btn, false);
      show(e2.message);
    }
  });
}

export async function verifyEmail(el, { params }) {
  const token = params.get('token') || '';
  history.replaceState(null, '', '/verify');
  try {
    const r = await api('/auth/verify', { method: 'POST', body: { token } });
    if (r.user) setMe(r.user, state.counts);
    el.innerHTML = card(`<div class="success" style="padding:1rem 0">
      <span class="tick">${icon('check', 40)}</span>
      <h2>Email confirmed</h2>
      <p class="muted">${r.already ? 'Your email was already confirmed.' : 'Thanks! Your email address is confirmed.'}</p>
      <a class="btn btn-primary" href="/explore">Explore members ${icon('arrowRight', 18, 'ic-go')}</a></div>`);
  } catch (e) {
    el.innerHTML = card(`<div class="empty" style="border:0;padding:1rem 0">${icon('x', 44)}
      <h3>Link expired</h3><p class="muted">${e.message} ${state.me ? 'You can send a fresh one below.' : 'Log in to get a fresh one.'}</p>
      ${state.me ? '<button class="btn btn-primary" id="resend">Send a new link</button>' : '<button class="btn btn-primary" data-auth="login">Log in</button>'}</div>`);
    $('#resend', el)?.addEventListener('click', (ev) => resendVerification(ev.currentTarget));
  }
}

export async function resendVerification(btn) {
  if (btn) busy(btn, true, 'Sending');
  try {
    const r = await api('/auth/verify/resend', { method: 'POST' });
    toast(r.already ? 'Your email is already confirmed' : `Confirmation email sent to ${state.me.email}`, 'ok');
  } catch (e) { toast(e.message, 'bad'); }
  if (btn) busy(btn, false);
}
