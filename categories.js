// Practices (categories). The built-in ones come from constants.js; members can add new ones,
// which are saved and then offered to everyone after them. Kept in memory and refreshed on change.
import { one, all, run } from './db.js';
import { CATEGORIES as BUILTIN } from './constants.js';

let cache = null;

/** Lowercase words joined by hyphens: "Pottery & Ceramics" -> "pottery-and-ceramics". */
export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// Other words people may type for a built-in practice, so they find it instead of making a copy
const SYNONYMS = {
  fitness: ['personal training', 'personal trainer', 'personal trainers', 'fitness', 'gym', 'gym trainer', 'workout', 'strength training'],
  mentoring: ['mentoring', 'mentor', 'mentors', 'career coaching', 'coaching', 'life coaching', 'career mentoring'],
  yoga: ['yoga', 'yoga classes', 'yoga teacher', 'yoga teachers'],
  tarot: ['tarot', 'tarot reading', 'tarot reader', 'tarot readers', 'tarot card reading', 'tarot card reader', 'card reading'],
  sound: ['sound healing', 'sound healer', 'sound healers', 'sound bath', 'sound therapy', 'singing bowl', 'gong bath'],
  meditation: ['meditation', 'mindfulness', 'breathwork', 'pranayama'],
  reiki: ['reiki', 'reiki healing', 'reiki healer', 'reiki healers', 'energy healing', 'reiki and energy'],
  dance: ['dance', 'dancing', 'dance classes', 'zumba'],
  other: ['other', 'other skills'],
};

/** Puts the built-in practices in the database once (safe to call on every start). */
export async function ensureBuiltins() {
  for (const [i, c] of BUILTIN.entries()) {
    if (!(await one('SELECT id FROM categories WHERE id = ?', c.id))) {
      await run('INSERT INTO categories (id, name, blurb, builtin, sort) VALUES (?, ?, ?, 1, ?)', c.id, c.name, c.blurb, i);
    }
  }
  cache = null;
}

/** All practices: built-in ones first (in their usual order, "Other Skills" last), then added ones A–Z. */
export async function listCategories() {
  if (cache) return cache;
  const rows = await all('SELECT id, name, blurb, builtin, sort FROM categories');
  const builtins = rows.filter((r) => r.builtin && r.id !== 'other').sort((a, b) => a.sort - b.sort);
  const added = rows.filter((r) => !r.builtin).sort((a, b) => a.name.localeCompare(b.name));
  const other = rows.filter((r) => r.id === 'other');
  cache = [...builtins, ...added, ...other].map((r) => ({ id: r.id, name: r.name, blurb: r.blurb, custom: !r.builtin }));
  return cache;
}
export const categoryIds = async () => (await listCategories()).map((c) => c.id);
export const getCategory = async (id) => (await listCategories()).find((c) => c.id === id) || null;
export const clearCategoryCache = () => { cache = null; };

// "yoga class", "Guitar Lessons", "pottery teachers" -> "yoga", "guitar", "pottery": the core of a practice name
const FILLER = new Set(['class', 'classes', 'lesson', 'lessons', 'teacher', 'teachers', 'tutor', 'tutors', 'tuition', 'coach', 'coaches',
  'coaching', 'session', 'sessions', 'course', 'courses', 'training', 'trainer', 'trainers', 'expert', 'experts', 'and', 'for']);
const core = (s) => slugify(s).split('-').filter((w) => w && !FILLER.has(w)).map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join('-');

/** Finds a practice someone typed ("yoga classes", "Pottery") among existing ones. */
export async function findCategory(name) {
  const key = slugify(name);
  if (!key) return null;
  const cats = await listCategories();
  return cats.find((c) => c.id === key || slugify(c.name) === key || slugify(c.name).replace(/-and-/g, '-') === key.replace(/-and-/g, '-'))
    || cats.find((c) => (SYNONYMS[c.id] || []).some((s) => slugify(s) === key))
    // "pottery classes" -> "pottery", "guitar lessons" -> "guitar"
    || cats.find((c) => c.custom && [`${slugify(c.name)}-classes`, `${slugify(c.name)}-lessons`, `${slugify(c.name)}-coaching`].includes(key))
    // Same core words: "yoga class" = Yoga, "guitar lessons" = Guitar, "Pottery Teachers" = Pottery Classes
    || (core(name) && cats.find((c) => core(c.name) === core(name) || (SYNONYMS[c.id] || []).some((s) => core(s) === core(name))))
    // A name containing a built-in practice's own word: "Yoga therapy" = Yoga, "Reiki healers" = Reiki
    || cats.find((c) => ['yoga', 'tarot', 'reiki', 'dance', 'meditation'].includes(c.id) && slugify(name).split('-').includes(c.id))
    || null;
}

/** Practices whose name starts with or contains what someone is typing (for suggestions). */
export async function suggestCategories(q, limit = 6) {
  const key = slugify(q);
  if (key.length < 2) return [];
  const cats = await listCategories();
  const score = (c) => {
    const n = slugify(c.name);
    const syn = (SYNONYMS[c.id] || []).map(slugify);
    if (n.startsWith(key) || syn.some((s) => s.startsWith(key))) return 0;
    if (n.includes(key) || syn.some((s) => s.includes(key))) return 1;
    return 9;
  };
  return cats.map((c) => [score(c), c]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, c]) => c);
}

export const NAME_RULES = 'Use 3 to 40 letters, numbers, spaces, "&" or "-".';

/** Tidies a typed practice name: trims, single spaces, capital first letters ("pottery  classes" -> "Pottery Classes"). */
export function tidyName(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.split(' ').map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
}

/** Returns the existing practice with this name, or creates it. { category, created } */
export async function getOrCreateCategory(rawName, userId) {
  const name = tidyName(rawName);
  if (name.length < 3 || name.length > 40 || !/^[\p{L}\p{N}][\p{L}\p{N} &'-]*$/u.test(name)) {
    const e = new Error(`Practice name: ${NAME_RULES}`); e.status = 400; throw e;
  }
  const existing = await findCategory(name);
  if (existing) return { category: existing, created: false };
  let id = slugify(name).slice(0, 40).replace(/-+$/, '');
  if (!id || id.length < 3) { const e = new Error(`Practice name: ${NAME_RULES}`); e.status = 400; throw e; }
  if (await one('SELECT id FROM categories WHERE id = ?', id)) id = `${id.slice(0, 36)}-${Math.floor(Math.random() * 900 + 100)}`;
  try {
    await run("INSERT INTO categories (id, name, blurb, builtin, sort, created_by) VALUES (?, ?, '', 0, 100, ?)", id, name, userId || null);
  } catch (e) {
    cache = null; // someone added the same practice at the same moment: use theirs
    const again = await findCategory(name);
    if (again) return { category: again, created: false };
    throw e;
  }
  cache = null;
  return { category: await getCategory(id), created: true };
}
