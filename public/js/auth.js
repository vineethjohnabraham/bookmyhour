import { api } from './api.js';
import { state, setMe } from './state.js';
import { $, esc, icon, openModal, toast, busy, navigate } from './ui.js';
import { handleInput, wireHandle } from './handle-ui.js';
import { placeInput, wirePlace } from './place-ui.js';
import { practicePicker, wirePracticePicker, refreshPractices } from './practice-ui.js';
import { visibilityChoice } from './society-ui.js';

export function openAuth(mode = 'login', { onDone, society = null } = {}) {
  const m = openModal(`
    <div id="auth-main">
      <h2 id="auth-title"></h2>
      <div class="auth-tabs" role="tablist">
        <button type="button" data-tab="login">Log in</button>
        <button type="button" data-tab="signup">Join free</button>
      </div>
      <form id="auth-form" novalidate>
        <div class="form-error" hidden></div>
        <div data-only="signup">
          <label class="field"><span>Your name</span><input name="name" autocomplete="name" placeholder="e.g. Priya Sharma"></label>
        </div>
        <label class="field"><span id="id-label">Email</span><input name="email" type="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="you@example.com" required></label>
        <div data-only="signup">
          <label class="field"><span>Mobile number <small>(private: only you, the site admin, and your society committee if you join one)</small></span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="e.g. 98765 43210"></label>
        </div>
        <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" placeholder="At least 8 characters" required></label>
        <p data-only="login" style="margin:-.5rem 0 1rem;text-align:right"><button type="button" class="link-btn" id="forgot-link">Forgot password?</button></p>
        <div data-only="signup">
          <div class="field"><span>Your area <small>(so people nearby can find you)</small></span>${placeInput()}</div>
          <div id="soc-signup" hidden>
            <label class="field"><span>Your apartment society <small>(optional, if it's on BookMyHour)</small></span>
              <select class="input" name="societyId"><option value="">I don't live in one of these</option></select></label>
            <div id="soc-more" hidden>
              <label class="field"><span>Flat or house number <small>(only your committee and the site admin see it)</small></span><input name="flat" maxlength="30" placeholder="e.g. B-1204"></label>
              ${visibilityChoice('public')}
              <p class="muted small" style="margin:-.4rem 0 1rem">Your society's committee confirms you live there, then the BookMyHour team checks your account.</p>
            </div>
          </div>
          <p class="label">I'm here to</p>
          <div class="toggle-grid" style="margin-bottom:1.2rem">
            <label class="check"><input type="radio" name="goal" value="learn" checked> ${icon('calendar', 18)} Book sessions</label>
            <label class="check"><input type="radio" name="goal" value="offer"> ${icon('trophy', 18)} Offer my skills</label>
          </div>
          <div class="field" id="offer-practice" hidden><span>What do you offer? <small>(pick one, or add yours if it isn't listed)</small></span>${practicePicker({ name: 'practice', placeholder: 'Choose your practice…', allowEmpty: true })}</div>
          <div class="field"><span>Your page link <small>(optional, to share with people)</small></span>${handleInput({ placeholder: 'e.g. priya-yoga' })}</div>
        </div>
        <button class="btn btn-primary btn-lg btn-block" type="submit"></button>
      </form>
      ${state.meta.demoAccounts ? `<div class="demo-hint" data-only="login">
        <b>Just looking around?</b> Try a sample account:
        <button type="button" data-demo="ananya@example.com">Ananya (books sessions)</button> or
        <button type="button" data-demo="arjun@example.com">Arjun (trainer)</button>
      </div>` : ''}
    </div>
    <div id="auth-forgot" hidden>
      <h2>Forgot password</h2>
      <p class="muted">Enter the email you signed up with and we'll send you a link to choose a new password.</p>
      <form id="forgot-form" novalidate>
        <div class="form-error" hidden></div>
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" placeholder="you@example.com" required></label>
        <button class="btn btn-primary btn-lg btn-block" type="submit">Send reset link</button>
      </form>
      <div id="forgot-done" hidden>
        <div class="demo-hint" style="margin-top:0"><b>Check your inbox.</b> If an account exists for <span id="forgot-email"></span>, a reset link is on its way. It expires in 1 hour. Check spam if you can't see it.</div>
        ${state.meta.devMail ? '<p class="muted small" style="margin-top:1rem">Running locally without email set up: open the <a href="/dev/outbox" target="_blank" rel="noopener">dev mailbox</a> to see it.</p>' : ''}
      </div>
      <p style="margin:1.2rem 0 0"><button type="button" class="link-btn" id="back-login">${icon('arrowLeft', 15)} Back to log in</button></p>
    </div>`);

  const form = $('#auth-form', m.el);
  const errBox = $('.form-error', form);

  const setMode = (next) => {
    mode = next;
    $('#auth-title', m.el).textContent = mode === 'login' ? 'Welcome back' : 'Join BookMyHour.in';
    m.el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === mode));
    m.el.querySelectorAll('[data-only]').forEach((el) => { el.hidden = el.dataset.only !== mode; });
    $('button[type=submit]', form).textContent = mode === 'login' ? 'Log in' : 'Create my account';
    form.password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    // Log in with either; join with an email (the mobile number has its own box)
    $('#id-label', form).textContent = mode === 'login' ? 'Email or mobile number' : 'Email';
    form.email.type = mode === 'login' ? 'text' : 'email';
    form.email.autocomplete = mode === 'login' ? 'username' : 'email';
    form.email.placeholder = mode === 'login' ? 'you@example.com or 98765 43210' : 'you@example.com';
    errBox.hidden = true;
  };
  m.el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.tab)));
  m.el.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => {
    form.email.value = b.dataset.demo;
    form.password.value = 'demo1234';
    form.requestSubmit();
  }));
  setMode(mode);
  const placeState = wirePlace(form);
  const practiceState = wirePracticePicker(form);
  const offerBox = $('#offer-practice', form);
  form.querySelectorAll('input[name=goal]').forEach((r) => r.addEventListener('change', () => { offerBox.hidden = form.goal.value !== 'offer'; }));
  const handleState = wireHandle(form, { nameInput: form.name, optional: true });
  // Societies on the site (only shown when there are some)
  const socBox = $('#soc-signup', form);
  const socMore = $('#soc-more', form);
  api('/societies').then(({ societies }) => {
    if (!societies.length) return;
    form.societyId.insertAdjacentHTML('beforeend', societies.map((s) => `<option value="${s.id}" ${Number(society) === s.id ? 'selected' : ''}>${esc(s.name)}${s.locality || s.city ? ` (${esc([s.locality, s.city].filter(Boolean).join(', '))})` : ''}</option>`).join(''));
    socBox.hidden = false;
    socMore.hidden = !form.societyId.value;
  }).catch(() => {});
  form.societyId.addEventListener('change', () => { socMore.hidden = !form.societyId.value; });

  // ----- forgot password -----
  const forgot = $('#forgot-form', m.el);
  $('#forgot-link', m.el).addEventListener('click', () => {
    $('#auth-main', m.el).hidden = true;
    $('#auth-forgot', m.el).hidden = false;
    forgot.email.value = form.email.value;
    forgot.email.focus();
  });
  $('#back-login', m.el).addEventListener('click', () => {
    $('#auth-forgot', m.el).hidden = true;
    $('#auth-main', m.el).hidden = false;
    forgot.hidden = false;
    $('#forgot-done', m.el).hidden = true;
  });
  forgot.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', forgot);
    const fErr = $('.form-error', forgot);
    fErr.hidden = true;
    const email = forgot.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fErr.textContent = 'Please enter a valid email address'; fErr.hidden = false; return; }
    busy(btn, true, 'Sending');
    try {
      await api('/auth/forgot', { method: 'POST', body: { email } });
      $('#forgot-email', m.el).textContent = email;
      forgot.hidden = true;
      $('#forgot-done', m.el).hidden = false;
    } catch (err) {
      fErr.textContent = err.message;
      fErr.hidden = false;
    }
    busy(btn, false);
  });

  // ----- log in / sign up -----
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    errBox.hidden = true;
    const f = Object.fromEntries(new FormData(form));
    if (mode === 'signup') {
      const digits = String(f.phone || '').replace(/\D/g, '');
      if (!digits) { errBox.textContent = 'Please enter your mobile number'; errBox.hidden = false; return; }
      if (digits.length < 8 || digits.length > 15) { errBox.textContent = 'Please enter a valid mobile number, e.g. 98765 43210'; errBox.hidden = false; return; }
      const loc = placeState();
      if (loc.pending) { errBox.textContent = 'Please choose your area from the list (or add it there as a new area), or leave it empty.'; errBox.hidden = false; return; }
      if (loc.place) f.place = loc.place;
      if (f.societyId && !String(f.flat || '').trim()) { errBox.textContent = 'Please enter your flat or house number, so your society committee can confirm you'; errBox.hidden = false; return; }
      if (!f.societyId) { delete f.flat; delete f.visibility; }
      delete f.practice;
      if (f.goal === 'offer') {
        const pr = practiceState();
        if (pr.pending) { errBox.textContent = 'Please type the name of your practice, or choose one from the list.'; errBox.hidden = false; return; }
        if (pr.newCategory) f.newPractice = pr.newCategory;
        if (pr.category) f.practice = pr.category;
      }
    }
    if (mode === 'signup' && f.handle) {
      const hs = handleState();
      if (!hs.ok) { errBox.textContent = 'Please choose a different page link, or leave it empty.'; errBox.hidden = false; return; }
      f.handle = hs.handle;
    }
    busy(btn, true);
    try {
      const r = mode === 'login'
        ? await api('/auth/login', { method: 'POST', body: { email: f.email, password: f.password } })
        : await api('/auth/signup', { method: 'POST', body: { ...f, is_provider: f.goal === 'offer', timezone: localStorage.getItem('bmh-tz') || '' } });
      if (f.newPractice) await refreshPractices(); // their new practice is now listed for everyone
      setMe(r.user, r.counts);
      m.close();
      if (mode === 'signup') {
        toast(r.user.society
          ? `Welcome aboard, ${r.user.name.split(' ')[0]}! Your ${r.user.society.name} committee will confirm you, then we'll review your account. Meanwhile, please confirm your email from the link we sent.`
          : `Welcome aboard, ${r.user.name.split(' ')[0]}! We'll review your account shortly. Meanwhile, please confirm your email from the link we sent.`, 'ok', 9000);
        if (r.user.is_provider) { navigate('/profile'); return; }
      } else {
        toast(`Welcome back, ${r.user.name.split(' ')[0]}`, 'ok');
      }
      onDone?.(r.user);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      busy(btn, false);
    }
  });
  return m;
}

export function requireLogin(then, mode = 'login') {
  if (state.me) return then(state.me);
  openAuth(mode, { onDone: then });
}

export async function logout() {
  await api('/auth/logout', { method: 'POST' });
  setMe(null);
  toast('You have been logged out. See you soon.');
  navigate('/');
}
