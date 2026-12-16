import { state, loadMe, loadMeta, refreshCounts, setMe } from './state.js';
import { api } from './api.js';
import { $, esc, avatar, icon, toast, loaderHTML, navigate, setMeta, enhancePasswords, tzName } from './ui.js';
import { openAuth, logout } from './auth.js';
import { openTzPicker, tzBadge, adoptGuestTz } from './tz-ui.js';
import { home } from './views/home.js';
import { explore } from './views/explore.js';
import { profile, profileByHandle } from './views/profile.js';
import { messages } from './views/messages.js';
import { bookings } from './views/bookings.js';
import { editProfile } from './views/edit-profile.js';
import { resetPassword, verifyEmail, resendVerification } from './views/account.js';
import { privacy, terms } from './views/legal.js';
import { adminPage } from './views/admin.js';
import { landing } from './views/landing.js';
import { society } from './views/society.js';

// [pattern, view, page title, description] — titles help search engines and shared links.
const routes = [
  [/^\/?$/, home, '', 'Find personal trainers, mentors, yoga teachers, tarot readers, sound healers and more near you. View profiles, book an hour and chat directly.'],
  [/^\/explore$/, explore, 'Explore members', 'Browse trainers, mentors, yoga teachers, tarot readers, sound healers and other practitioners by practice and city.'],
  [/^\/member\/(\d+)$/, profile, 'Member profile'],
  [/^\/messages(?:\/(\d+))?$/, messages, 'Messages'],
  [/^\/bookings$/, bookings, 'My bookings'],
  [/^\/profile$/, editProfile, 'My profile'],
  [/^\/reset$/, resetPassword, 'Reset password'],
  [/^\/verify$/, verifyEmail, 'Confirm email'],
  [/^\/privacy$/, privacy, 'Privacy policy', 'How BookMyHour.in collects, uses and protects your information.'],
  [/^\/admin$/, adminPage, 'Admin'],
  [/^\/society\/([a-z0-9-]+)$/, society, 'Society'],
  [/^\/terms$/, terms, 'Terms of use', 'The terms for using BookMyHour.in to list, find and book sessions.'],
  // Local search pages: /yoga-classes, /yoga-classes/bengaluru(/hennur), /city/bengaluru, /practice/pottery-classes/…
  [/^\/(?:practice\/[a-z0-9-]+|personal-trainers|mentors|yoga-classes|tarot-readers|sound-healing|meditation-classes|reiki-healers|dance-classes|classes|city)(?:\/[a-z0-9-]+){0,2}$/, landing, 'Find a practitioner'],
  // Must stay last: someone's page link, e.g. /priya-yoga (the site's own pages above win)
  [/^\/([a-z0-9-]{3,30})$/, profileByHandle, 'Member profile'],
];

// ---------- "please confirm your email" banner ----------
function renderNotice() {
  const box = $('#notice');
  const me = state.me;
  if (me?.acting_as) {
    // An admin is seeing the site as this person
    box.hidden = false;
    box.innerHTML = `<div class="container notice-inner acting">
      <span>${icon('eye', 18)} You're viewing the site as <b>${esc(me.name)}</b> (${esc(me.email)}).</span>
      <span class="notice-actions"><button class="btn btn-sm btn-primary" id="back-admin">Back to admin</button></span></div>`;
    $('#back-admin').onclick = async () => {
      const r = await api('/admin/back', { method: 'POST' });
      setMe(r.user);
      navigate('/admin?tab=people');
    };
    return;
  }
  if (me?.approval === 'pending') {
    box.hidden = false;
    box.innerHTML = `<div class="container notice-inner pending">
      <span>${icon('clock', 18)} <span>Thanks for joining! Your account is <b>waiting for approval</b>, usually within a day. Meanwhile you can set up your profile; you'll be visible and able to book once approved.</span></span>
      ${me.email_verified ? '' : '<span class="notice-actions"><button class="link-btn" id="resend-verify">Resend email confirmation</button></span>'}</div>`;
    if (!me.email_verified) $('#resend-verify').onclick = (e) => resendVerification(e.currentTarget);
    return;
  }
  if (!me || me.email_verified || currentPath === '/verify') { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = `<div class="container notice-inner">
    <span>${icon('message', 18)} Please confirm your email. We sent a link to <b>${esc(me.email)}</b>.</span>
    <span class="notice-actions">
      <button class="link-btn" id="resend-verify">Resend link</button>
      ${state.meta.devMail ? '<a class="link-btn" href="/dev/outbox" target="_blank" rel="noopener">Dev mailbox</a>' : ''}
    </span></div>`;
  $('#resend-verify').onclick = (e) => resendVerification(e.currentTarget);
}

let ctrl = null;
let currentPath = '/';

async function route() {
  ctrl?.abort();
  ctrl = new AbortController();
  const path = location.pathname.replace(/\/+$/, '') || '/';
  currentPath = path;
  const params = new URLSearchParams(location.search);
  const app = $('#app');
  const el = document.createElement('div');
  el.innerHTML = loaderHTML;
  app.replaceChildren(el);
  window.scrollTo({ top: 0, behavior: 'instant' });
  renderNav();
  renderNotice();

  const match = routes.map(([re, view, title, description]) => [path.match(re), view, title, description]).find(([m]) => m);
  if (!match) {
    setMeta({ title: 'Page not found' });
    el.innerHTML = `<div class="container"><div class="empty" style="margin-top:3rem">${icon('compass', 44)}
      <h3>We couldn't find that page</h3><a class="btn btn-primary" href="/">Go home</a></div></div>`;
    return;
  }
  const [m, view, title, description] = match;
  setMeta({ title, description: description || 'Book trainers, mentors, healers, readers and teachers on BookMyHour.in.' });
  try {
    await view(el, { match: m, params, signal: ctrl.signal });
  } catch (err) {
    console.error(err);
    el.innerHTML = `<div class="container"><div class="empty" style="margin-top:3rem">${icon('x', 44)}
      <h3>${esc(err.message || 'Something went wrong')}</h3><a class="btn btn-primary" href="/">Go home</a></div></div>`;
  }
}

// ---------- navigation ----------
function navItems() {
  const items = [
    ['/', 'home', 'Home', currentPath === '/' || currentPath === ''],
    ['/explore', 'compass', 'Explore', currentPath === '/explore' || (currentPath.startsWith('/member') && currentPath !== `/member/${state.me?.id}`)],
  ];
  if (state.me) {
    items.push(['/messages', 'message', 'Messages', currentPath.startsWith('/messages'), state.counts.unread]);
    items.push(['/bookings', 'calendar', 'Bookings', currentPath === '/bookings', state.counts.pending]);
    items.push(['/profile', 'user', 'Profile', currentPath === '/profile' || currentPath === `/member/${state.me.id}`]);
  }
  return items;
}

function renderNav() {
  const items = navItems();
  $('#mainnav').innerHTML = items
    .map(([href, , label, active, badge]) =>
      `<a href="${href}" class="${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>${label}${badge ? `<span class="badge">${badge}</span>` : ''}</a>`).join('');
  $('#tabbar').innerHTML = items
    .map(([href, ic, label, active, badge]) =>
      `<a href="${href}" class="${active ? 'active' : ''}">${icon(ic, 22)}${label}${badge ? `<span class="badge">${badge}</span>` : ''}</a>`).join('');

  const root = document.documentElement;
  const size = root.dataset.size || 'md';
  const dark = root.dataset.theme === 'dark';
  const tools = `
    <button class="head-btn tz-btn" id="tz-toggle" title="Time zone: ${esc(tzName())}" aria-label="Time zone: ${esc(tzName())}. Change">${icon('globe', 17)}<span>${esc(tzBadge())}</span></button>
    <button class="head-btn" id="theme-toggle" title="${dark ? 'Switch to white theme' : 'Switch to black theme'}" aria-label="${dark ? 'Switch to white theme' : 'Switch to black theme'}">${icon(dark ? 'sun' : 'moon', 18)}</button>
    <button class="head-btn" id="size-toggle" title="Text size" aria-label="Text size: ${size === 'md' ? 'normal' : size === 'lg' ? 'large' : 'extra large'}">Aa${size === 'md' ? '' : size === 'lg' ? '+' : '++'}</button>`;
  $('#topbar-actions').innerHTML = state.me
    ? `${tools}
      <div class="menu" id="user-menu">
        <button class="head-btn user-chip" aria-haspopup="true" aria-expanded="false">${avatar(state.me, 'sm')}<span class="hide-sm">${esc(state.me.name.split(' ')[0])}</span>${icon('chevronDown', 16)}</button>
        <div class="menu-pop">
          <a href="/member/${state.me.id}">${icon('eye', 18)} View my public profile</a>
          <a href="/profile">${icon('edit', 18)} Edit profile & skills</a>
          ${state.me.society?.status === 'approved' ? `<a href="/society/${esc(state.me.society.slug)}">${icon('home', 18)} ${esc(state.me.society.name)}</a>` : ''}
          <a href="/bookings">${icon('calendar', 18)} My bookings</a>
          <a href="/messages">${icon('message', 18)} Messages</a>
          ${state.me.is_admin && !state.me.acting_as ? `<a href="/admin">${icon('lock', 18)} Admin</a>` : ''}
          <button data-logout>${icon('logout', 18)} Log out</button>
        </div>
      </div>`
    : `${tools}<button class="head-btn hide-sm" data-auth="login">Log in</button>
       <button class="head-btn solid" data-auth="signup">Join free</button>`;

  $('#tz-toggle').onclick = openTzPicker;
  $('#theme-toggle').onclick = () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    localStorage.setItem('bmh-theme', next);
    renderNav();
  };
  $('#size-toggle').onclick = () => {
    const order = ['md', 'lg', 'xl'];
    const next = order[(order.indexOf(root.dataset.size || 'md') + 1) % 3];
    root.dataset.size = next;
    localStorage.setItem('bmh-size', next);
    renderNav();
    toast(next === 'md' ? 'Text size: normal' : next === 'lg' ? 'Text size: large' : 'Text size: extra large');
  };
  const menu = $('#user-menu');
  if (menu) {
    const btn = $('.user-chip', menu);
    btn.onclick = (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle('open');
      btn.setAttribute('aria-expanded', open);
    };
    $('[data-logout]', menu).onclick = () => logout();
  }
}

document.addEventListener('click', (e) => {
  const authBtn = e.target.closest('[data-auth]');
  if (authBtn) { e.preventDefault(); openAuth(authBtn.dataset.auth, { onDone: () => route() }); }
  if (!e.target.closest('#user-menu')) $('#user-menu')?.classList.remove('open');
});

// ---------- realtime ----------
let socket = null;
function syncSocket() {
  if (!state.me) { socket?.disconnect(); socket = null; return; }
  if (socket || typeof io === 'undefined') return;
  socket = io({ withCredentials: true });
  socket.on('message', (msg) => {
    window.dispatchEvent(new CustomEvent('bmh:message', { detail: msg }));
    const viewing = currentPath === `/messages/${msg.from_id}`;
    if (msg.to_id === state.me?.id && !viewing) {
      state.counts.unread++;
      renderNav();
      const t = toast(`${msg.from_name}: ${msg.body.split('\n')[0].slice(0, 70)}`);
      t.addEventListener('click', () => { navigate(`/messages/${msg.from_id}`); });
    }
  });
  socket.on('approved', async () => {
    const r = await api('/auth/me');
    setMe(r.user, r.counts);
    toast("Your account is approved. You're now visible and can book sessions.", 'ok', 7000);
  });
  socket.on('booking', (b) => {
    window.dispatchEvent(new CustomEvent('bmh:booking', { detail: b }));
    refreshCounts();
  });
}

let lastUserId;
window.addEventListener('bmh:me', () => {
  const id = state.me?.id;
  if (id !== lastUserId) { socket?.disconnect(); socket = null; lastUserId = id; adoptGuestTz(); }
  syncSocket();
  renderNav();
  renderNotice();
});
window.addEventListener('bmh:counts', renderNav);
// Eye button on every password box, wherever it appears (login box, reset page, profile)
new MutationObserver(() => enhancePasswords()).observe(document.body, { childList: true, subtree: true });

window.addEventListener('popstate', route);
window.addEventListener('bmh:route', route);

// Old #/ links (bookmarks, earlier emails) → clean address
if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1));

// Handle clicks on in-site links without reloading the page
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || a.target || a.hasAttribute('download') || a.hasAttribute('data-native')) return;
  const url = new URL(a.href, location.href);
  // Addresses the server answers itself (e.g. "Connect Google" goes on to Google), not pages of this app
  if (url.origin !== location.origin || /^\/(api|auth|cal|dev|uploads|socket\.io|unsubscribe)(\/|$)|^\/admin\/(google|approve)(\/|$)/.test(url.pathname)) return;
  if (url.pathname === location.pathname && url.search === location.search && url.hash) return; // same-page anchor
  e.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});

// ---------- boot ----------
(async function boot() {
  $('#year').textContent = new Date().getFullYear();
  $('#app').innerHTML = loaderHTML;
  try {
    await Promise.all([loadMeta(), loadMe()]);
  } catch {
    $('#app').innerHTML = `<div class="container"><div class="empty" style="margin-top:3rem"><h3>Can't reach BookMyHour.in right now</h3><p>Please check your connection and refresh.</p></div></div>`;
    return;
  }
  route();
})();
