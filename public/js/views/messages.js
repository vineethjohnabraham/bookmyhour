import { api } from '../api.js';
import { state, refreshCounts } from '../state.js';
import { $, esc, icon, avatar, place, timeAgo, needLogin, toast, navigate } from '../ui.js';

const QUICK = ['Hi there!', 'Is this time okay for you?', 'What should I bring?', 'Thank you so much!'];

export async function messages(el, { match, signal }) {
  if (!state.me) return needLogin(el, 'Log in to see your messages');
  const otherId = match[1] ? Number(match[1]) : null;
  if (otherId === state.me.id) { navigate('/messages'); return; }

  const [{ conversations }, thread] = await Promise.all([
    api('/conversations'),
    otherId ? api(`/messages/${otherId}`) : Promise.resolve(null),
  ]);
  if (otherId) refreshCounts();

  el.innerHTML = `
  <div class="container">
    <div class="chat ${otherId ? 'has-thread' : ''}">
      <aside class="chat-list">
        <h2>Messages</h2>
        <div id="convos"></div>
      </aside>
      <section class="chat-thread" aria-label="Conversation">
        ${thread ? `
          <div class="thread-head">
            <a class="icon-btn back" href="/messages" aria-label="Back to all chats">${icon('arrowLeft', 18)}</a>
            ${avatar(thread.user, 'md')}
            <div style="flex:1;min-width:0">
              <a class="name" href="/member/${thread.user.id}">${esc(thread.user.name)}</a>
              <div class="muted small">${place(thread.user) ? `${icon('pin', 13)} ${place(thread.user)}` : esc(thread.user.tagline)}</div>
            </div>
            <a class="btn btn-sm hide-sm" href="/member/${thread.user.id}">Profile</a>
          </div>
          <div class="thread-msgs" id="msgs" aria-live="polite"></div>
          ${thread.canMessage ? `
          <div class="quick-replies">${QUICK.map((q) => `<button type="button">${esc(q)}</button>`).join('')}</div>
          <form class="composer" id="composer">
            <label class="sr-only" for="msg-input">Message</label>
            <textarea id="msg-input" rows="1" maxlength="2000" placeholder="Write a message"></textarea>
            <button class="btn btn-primary" aria-label="Send">${icon('send', 20)}</button>
          </form>` : `
          <div class="chat-locked" role="note">
            <span class="lock-ic">${icon('lock', 20)}</span>
            <div><b>Messaging opens once a booking is accepted</b>
              <p>You can chat with ${esc(thread.user.name.split(' ')[0])} after a booking between you has been accepted. Booking updates will still show here.</p></div>
            <a class="btn btn-sm" href="/bookings">${icon('calendar', 16)} My bookings</a>
          </div>`}`
        : `<div class="chat-empty"><div>${icon('message', 48)}
            <h2>Your conversations</h2>
            <p class="muted">${conversations.length ? 'Pick a chat to continue.' : 'Chats open here once a booking is accepted.'}</p>
            ${conversations.length ? '' : '<a class="btn btn-primary" href="/explore">Explore members</a>'}</div></div>`}
      </section>
    </div>
  </div>`;

  const convosEl = $('#convos', el);
  function renderConvos(list) {
    if (otherId && thread && !list.some((c) => c.user.id === otherId)) {
      list = [{ user: thread.user, last: null, unread: 0 }, ...list];
    }
    convosEl.innerHTML = list.length ? list.map((c) => `
      <a class="convo ${c.user.id === otherId ? 'active' : ''} ${c.unread ? 'unread' : ''}" href="/messages/${c.user.id}">
        ${avatar(c.user, 'md')}
        <div class="c-body">
          <div class="c-top"><b>${esc(c.user.name)}</b><small>${c.last ? timeAgo(c.last.created_at) : 'new'}</small></div>
          <div class="c-last">${c.last ? `${c.last.from_id === state.me.id ? 'You: ' : ''}${esc(c.last.body.split('\n')[0])}` : (thread?.canMessage ? 'Start the conversation' : 'No messages yet')}</div>
        </div>
        ${c.unread ? `<span class="badge">${c.unread}</span>` : ''}
      </a>`).join('') : '<p class="muted" style="padding:0 1.2rem">No conversations yet.</p>';
  }
  renderConvos(conversations);

  const reloadConvos = async () => {
    try { const r = await api('/conversations'); if (!signal.aborted) renderConvos(r.conversations); } catch { /* ignore */ }
  };

  if (!thread) {
    window.addEventListener('bmh:message', reloadConvos, { signal });
    return;
  }

  const msgsEl = $('#msgs', el);
  let lastDay = null;
  const dayLabel = (iso) => {
    const d = new Date(iso);
    const today = new Date();
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  };
  const seen = new Set();

  function append(msg) {
    if (seen.has(msg.id)) return;
    seen.add(msg.id);
    const day = new Date(msg.created_at).toDateString();
    if (day !== lastDay) {
      lastDay = day;
      msgsEl.insertAdjacentHTML('beforeend', `<div class="day-sep">${dayLabel(msg.created_at)}</div>`);
    }
    const mine = msg.from_id === state.me.id;
    const time = new Date(msg.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    const cls = msg.kind === 'booking' ? 'sys' : mine ? 'me' : 'them';
    msgsEl.insertAdjacentHTML('beforeend', msg.kind === 'booking'
      ? `<div class="bubble sys"><span class="sys-label">${icon('calendar', 14)} Booking update</span><br>${esc(msg.body)}<br><a href="/bookings">View bookings ${icon('arrowRight', 14)}</a><time>${time}</time></div>`
      : `<div class="bubble ${cls}">${esc(msg.body)}<time>${time}</time></div>`);
  }

  thread.messages.forEach(append);
  if (!thread.messages.length) {
    msgsEl.innerHTML = `<div class="chat-empty"><div>${icon('message', 40)}<p>${thread.canMessage ? `Say hello to ${esc(thread.user.name.split(' ')[0])}.` : 'No messages yet.'}</p></div></div>`;
  }
  const scrollDown = () => { msgsEl.scrollTop = msgsEl.scrollHeight; };
  requestAnimationFrame(scrollDown);

  window.addEventListener('bmh:message', (e) => {
    const msg = e.detail;
    const inThread = (msg.from_id === otherId && msg.to_id === state.me.id) || (msg.from_id === state.me.id && msg.to_id === otherId);
    if (inThread) {
      $('.chat-empty', msgsEl)?.remove();
      append(msg);
      scrollDown();
      if (msg.from_id === otherId) api(`/messages/${otherId}/read`, { method: 'POST' }).catch(() => {});
    }
    reloadConvos();
  }, { signal });

  const form = $('#composer', el);
  if (!form) {
    // Chat is locked: open it as soon as a booking between us is accepted.
    window.addEventListener('bmh:booking', (e) => {
      if (e.detail?.type === 'confirmed') window.dispatchEvent(new Event('bmh:route'));
    }, { signal });
    return;
  }
  const input = $('#msg-input', el);
  const grow = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
    input.style.overflowY = input.scrollHeight > 140 ? 'auto' : 'hidden';
  };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
  el.querySelectorAll('.quick-replies button').forEach((b) => b.addEventListener('click', () => { input.value = b.textContent; input.focus(); grow(); }));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    input.value = '';
    grow();
    try {
      const { message } = await api(`/messages/${otherId}`, { method: 'POST', body: { body } });
      $('.chat-empty', msgsEl)?.remove();
      append(message);
      scrollDown();
      reloadConvos();
    } catch (err) {
      input.value = body;
      toast(err.message, 'bad');
    }
  });
  input.focus();
}
