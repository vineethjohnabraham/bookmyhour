import { api } from './api.js';

export const state = {
  me: null,
  meta: null,
  counts: { unread: 0, pending: 0 },
};

const emit = () => window.dispatchEvent(new Event('bmh:me'));

export async function loadMeta() {
  state.meta = await api('/meta');
  return state.meta;
}

export async function loadMe() {
  const r = await api('/auth/me');
  setMe(r.user, r.counts);
  return state.me;
}

export function setMe(user, counts) {
  state.me = user || null;
  state.counts = counts || { unread: 0, pending: 0 };
  emit();
}

export async function refreshCounts() {
  if (!state.me) return;
  try {
    const r = await api('/auth/me');
    state.counts = r.counts;
    window.dispatchEvent(new Event('bmh:counts'));
  } catch { /* ignore */ }
}
