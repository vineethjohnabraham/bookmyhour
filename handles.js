// Custom page names: bookmyhour.in/<handle>, e.g. bookmyhour.in/priya-yoga
import { one } from './db.js';

// Words that are pages of the site (or could be confused with them), so nobody can take them.
const RESERVED = new Set(`
  about account accounts admin administrator api app apps assets auth bmh book booking bookings bookmyhour bookmytime
  cal calendar contact css dashboard dev explore faq favicon help home img images index join js legal login logout
  mail me member members message messages null official policy privacy profile profiles register reset robots root
  search security settings signup sitemap socket static support team terms undefined uploads user users verify www you
  city practice near personal-trainers mentors yoga-classes tarot-readers sound-healing meditation-classes reiki-healers
  dance-classes classes society societies apartment apartments community
`.trim().split(/\s+/));

export const HANDLE_RULES = 'Use 3 to 30 lowercase letters, numbers or single hyphens, starting with a letter or number.';

/** Lowercases and tidies what someone typed ("Priya Yoga!" -> "priya-yoga"). */
export const normaliseHandle = (s) => String(s || '').trim().toLowerCase()
  .replace(/[\s_.]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');

export const HANDLE_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$/;

/** Why a handle can't be used, or null if it's fine to use (ignoring whether it's taken). */
export function handleProblem(h) {
  if (!h) return 'Please choose a name for your page.';
  if (!HANDLE_RE.test(h)) return HANDLE_RULES;
  if (RESERVED.has(h) || /^\d+$/.test(h)) return 'That name is reserved. Please choose another.';
  return null;
}

/** { available, handle, reason, suggestions } for what someone typed. `userId` = their own (allowed to keep it). */
export async function checkHandle(raw, userId = null) {
  const handle = normaliseHandle(raw);
  const problem = handleProblem(handle);
  if (problem) return { available: false, handle, reason: problem, suggestions: [] };
  const owner = await one('SELECT id FROM users WHERE handle = ?', handle);
  if (!owner || owner.id === userId) return { available: true, handle, reason: null, suggestions: [] };
  return { available: false, handle, reason: 'That name is already taken.', suggestions: await suggest(handle) };
}

async function suggest(base) {
  const stem = base.slice(0, 26).replace(/-+$/, '');
  const options = [`${stem}-in`, `${stem}-blr`, `${stem}-${new Date().getFullYear() % 100}`, ...[1, 2, 3, 7, 9].map((n) => `${stem}${n}`)];
  const free = [];
  for (const o of options) {
    if (free.length >= 3) break;
    if (!handleProblem(o) && !(await one('SELECT 1 AS x FROM users WHERE handle = ?', o))) free.push(o);
  }
  return free;
}

/** A free handle made from someone's name, e.g. for suggestions in the form. */
export async function suggestFromName(name, locality = '') {
  const first = normaliseHandle(name).slice(0, 24);
  const tries = [first, normaliseHandle(`${name} ${locality}`).slice(0, 30)];
  for (const t of tries) if (!handleProblem(t) && !(await one('SELECT 1 AS x FROM users WHERE handle = ?', t))) return t;
  return (await suggest(first || 'member'))[0] || null;
}
