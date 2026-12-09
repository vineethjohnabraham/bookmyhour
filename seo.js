// Local search pages, e.g. /yoga-classes/bengaluru or /personal-trainers/bengaluru/hennur:
// "Yoga teachers in Bengaluru" with the practitioners, prices, an FAQ and related links.
// Used by the server (HTML for search engines, sitemap) and the API (/api/landing) for the app.
import { all } from './db.js';
import { listCategories } from './categories.js';

// Practice -> address and wording used in titles ("Yoga teachers in Bengaluru")
export const PRACTICES = {
  fitness: { slug: 'personal-trainers', plural: 'Personal trainers', one: 'personal trainer', search: 'personal training' },
  mentoring: { slug: 'mentors', plural: 'Mentors', one: 'mentor', search: 'mentoring' },
  yoga: { slug: 'yoga-classes', plural: 'Yoga teachers', one: 'yoga teacher', search: 'yoga classes' },
  tarot: { slug: 'tarot-readers', plural: 'Tarot readers', one: 'tarot reader', search: 'tarot reading' },
  sound: { slug: 'sound-healing', plural: 'Sound healers', one: 'sound healer', search: 'sound healing' },
  meditation: { slug: 'meditation-classes', plural: 'Meditation teachers', one: 'meditation teacher', search: 'meditation classes' },
  reiki: { slug: 'reiki-healers', plural: 'Reiki healers', one: 'Reiki healer', search: 'Reiki healing' },
  dance: { slug: 'dance-classes', plural: 'Dance teachers', one: 'dance teacher', search: 'dance classes' },
  other: { slug: 'classes', plural: 'Teachers and coaches', one: 'teacher', search: 'classes and coaching' },
};
export const PRACTICE_SLUGS = Object.values(PRACTICES).map((p) => p.slug);
const BY_SLUG = Object.fromEntries(Object.entries(PRACTICES).map(([id, p]) => [p.slug, id]));
export const ALL_SLUG = 'city'; // /city/bengaluru = every practice in a city
export const ADDED_SLUG = 'practice'; // /practice/pottery-classes/bengaluru = a practice members added

/** Wording for any practice: built-in ones have their own; added ones use their name. */
export function practiceInfo(id, cats) {
  if (PRACTICES[id]) return PRACTICES[id];
  const c = cats.find((x) => x.id === id);
  const name = c ? c.name : id;
  return { slug: `${ADDED_SLUG}/${id}`, plural: name, one: `${name.toLowerCase()} teacher`, search: name.toLowerCase(), added: true };
}

export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** Path -> { category, citySlug, localitySlug } or null. */
export function parseLandingPath(p) {
  const added = String(p).match(/^\/practice\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?(?:\/([a-z0-9-]+))?$/);
  if (added) return { category: added[1], citySlug: added[2] || null, localitySlug: added[3] || null, added: true };
  const m = String(p).match(/^\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?(?:\/([a-z0-9-]+))?$/);
  if (!m) return null;
  const [, first, citySlug, localitySlug] = m;
  if (first === ALL_SLUG) return citySlug ? { category: null, citySlug, localitySlug: localitySlug || null } : null;
  const category = BY_SLUG[first];
  if (!category) return null;
  return { category, citySlug: citySlug || null, localitySlug: localitySlug || null };
}

export function landingPath({ category, city, locality }) {
  const first = category ? (PRACTICES[category]?.slug || `${ADDED_SLUG}/${category}`) : ALL_SLUG;
  return `/${[first, city && slugify(city), city && locality && slugify(locality)].filter(Boolean).join('/')}`;
}

const RATING = `(SELECT ROUND(AVG(rating), 1) FROM reviews r WHERE r.provider_id = u.id) AS rating,
  (SELECT COUNT(*) FROM reviews r WHERE r.provider_id = u.id) AS review_count`;

/** Every practitioner with active sessions (small sites: one query, filtered in code). */
async function practitioners() {
  const users = await all(`SELECT u.id, u.name, u.handle, u.tagline, u.city, u.locality, u.photo, u.avatar_hue, ${RATING}
    FROM users u WHERE u.approval = 'approved' AND u.visibility = 'public' AND (u.is_provider = 1 OR EXISTS (SELECT 1 FROM skills s WHERE s.user_id = u.id AND s.active = 1))`);
  const skills = await all('SELECT user_id, category, title, price, duration, mode FROM skills WHERE active = 1 ORDER BY price');
  const byUser = new Map();
  for (const s of skills) { if (!byUser.has(s.user_id)) byUser.set(s.user_id, []); byUser.get(s.user_id).push(s); }
  return users.map((u) => ({ ...u, skills: byUser.get(u.id) || [] })).filter((u) => u.skills.length);
}

const fmt = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const listWords = (arr) => (arr.length <= 1 ? arr.join('') : `${arr.slice(0, -1).join(', ')} and ${arr.at(-1)}`);

/** Everything a local search page shows. Returns null if the city/locality isn't one we know. */
export async function landingData(parsed) {
  if (!parsed) return null;
  const { category, citySlug, localitySlug } = parsed;
  const cats = await listCategories();
  if (category && !cats.some((c) => c.id === category)) return null;
  const pros = await practitioners();
  const inCat = category ? pros.filter((u) => u.skills.some((s) => s.category === category)) : pros;
  const city = citySlug ? inCat.find((u) => slugify(u.city) === citySlug)?.city || pros.find((u) => slugify(u.city) === citySlug)?.city : null;
  if (citySlug && !city) return null;
  const inCity = city ? inCat.filter((u) => slugify(u.city) === citySlug) : inCat;
  const locality = localitySlug ? inCity.find((u) => slugify(u.locality) === localitySlug)?.locality : null;
  if (localitySlug && !locality) return null;
  const list = locality ? inCity.filter((u) => slugify(u.locality) === localitySlug) : inCity;

  const P = category ? practiceInfo(category, cats) : { plural: 'Trainers, mentors, healers and teachers', one: 'practitioner', search: 'sessions' };
  const catName = category ? cats.find((c) => c.id === category).name : null;
  const place = locality ? `${locality}, ${city}` : city || 'India';
  const relevant = (u) => (category ? u.skills.filter((s) => s.category === category) : u.skills);
  const prices = list.flatMap((u) => relevant(u).map((s) => s.price)).filter((n) => n > 0);
  const online = list.filter((u) => relevant(u).some((s) => s.mode !== 'in_person')).length;
  const inPerson = list.filter((u) => relevant(u).some((s) => s.mode !== 'online')).length;
  const rated = list.filter((u) => u.review_count > 0);
  const localities = [...new Set(list.map((u) => u.locality).filter(Boolean))];
  const citiesHere = [...new Set(list.map((u) => u.city).filter(Boolean))];

  const members = list
    .map((u) => ({ ...u, from: Math.min(...relevant(u).map((s) => s.price)), titles: relevant(u).map((s) => s.title) }))
    .sort((a, b) => (b.rating || 0) - (a.rating || 0) || b.review_count - a.review_count || a.from - b.from);

  const h1 = `${P.plural} in ${place}`;
  const n = list.length;
  const priceText = prices.length ? `Sessions cost from ${fmt(Math.min(...prices))}${Math.max(...prices) > Math.min(...prices) ? ` to ${fmt(Math.max(...prices))}` : ''}.` : '';
  const intro = n
    ? `Find and book ${n} ${n === 1 ? P.one : P.plural.toLowerCase()} in ${place} on BookMyHour.in. ${priceText} Compare profiles, prices and reviews, pick a free time and request a session${online ? ', online or in person' : ''}.`
    : `There are no ${P.plural.toLowerCase()} listed in ${place} yet. If you offer ${P.search}, join BookMyHour.in for free and be the first.`;

  const faq = n ? [
    prices.length && {
      q: `How much does a ${P.one} cost in ${place}?`,
      a: `On BookMyHour.in, sessions with ${P.plural.toLowerCase()} in ${place} cost from ${fmt(Math.min(...prices))}${Math.max(...prices) > Math.min(...prices) ? ` to ${fmt(Math.max(...prices))}` : ''} per session, with an average of ${fmt(Math.round(prices.reduce((a, b) => a + b, 0) / prices.length / 50) * 50)}. Each practitioner sets their own price.`,
    },
    {
      q: `Can I book ${P.search} online or at home?`,
      a: `${online} of the ${n} ${n === 1 ? P.one : P.plural.toLowerCase()} here offer online sessions and ${inPerson} offer in-person sessions. Each session shows whether it is online, in person or both.`,
    },
    // Areas within a city, or cities across India
    city && !locality && localities.length > 1 && {
      q: `Which areas of ${city} are covered?`,
      a: `${P.plural} on BookMyHour.in are based in ${listWords(localities.slice(0, 12))}${localities.length > 12 ? ' and more' : ''}.`,
    },
    !city && citiesHere.length > 1 && {
      q: `Which cities are covered?`,
      a: `${P.plural} on BookMyHour.in are in ${listWords(citiesHere.slice(0, 12))}${citiesHere.length > 12 ? ' and more' : ''}, and many also offer online sessions.`,
    },
    {
      q: `How do I book a ${P.one} on BookMyHour.in?`,
      a: 'Open a profile, choose a session, pick a free day and time and send a request. The practitioner accepts or declines, you both get a calendar invite by email, and you can message each other once it is accepted. Creating an account is free.',
    },
    rated.length > 0 && {
      q: `Are there reviews for ${P.plural.toLowerCase()} in ${place}?`,
      a: `Yes. ${rated.length} of them have reviews from people who booked and attended a session, with an average rating of ${(rated.reduce((a, u) => a + Number(u.rating), 0) / rated.length).toFixed(1)} out of 5.`,
    },
  ].filter(Boolean) : [];

  // Related pages for internal links: same practice in other places, other practices here
  const related = [];
  if (category) {
    const cities = countBy(inCat.map((u) => u.city).filter(Boolean)).filter(([c]) => c !== city).slice(0, 8);
    for (const [c, k] of cities) related.push({ label: `${P.plural} in ${c}`, href: landingPath({ category, city: c }), count: k });
    if (city && !locality) {
      for (const [l, k] of countBy(inCity.map((u) => u.locality).filter(Boolean)).slice(0, 10)) related.push({ label: `${P.plural} in ${l}`, href: landingPath({ category, city, locality: l }), count: k });
    }
  }
  if (city) {
    const here = pros.filter((u) => slugify(u.city) === citySlug && (!locality || slugify(u.locality) === localitySlug));
    for (const c of cats) {
      if (c.id === category) continue;
      const k = here.filter((u) => u.skills.some((s) => s.category === c.id)).length;
      if (k) related.push({ label: `${practiceInfo(c.id, cats).plural} in ${place}`, href: landingPath({ category: c.id, city, locality }), count: k });
    }
  }

  const crumbs = [{ name: 'Home', href: '/' }];
  if (category) crumbs.push({ name: `${P.plural}`, href: landingPath({ category }) });
  if (city) crumbs.push({ name: category ? `${P.plural} in ${city}` : `In ${city}`, href: landingPath({ category, city }) });
  if (locality) crumbs.push({ name: locality, href: landingPath({ category, city, locality }) });

  return {
    path: landingPath({ category, city, locality }),
    category, catName, city, locality, place, count: n,
    title: `${h1}${n ? ` · ${n} to book` : ''} | BookMyHour.in`,
    desc: (n ? `${n} ${n === 1 ? P.one : P.plural.toLowerCase()} in ${place}. ${priceText} See profiles, reviews and free times, and book a session on BookMyHour.in.` : intro).slice(0, 158),
    h1, intro, faq, related, crumbs,
    members: members.map((u) => ({
      id: u.id, name: u.name, handle: u.handle, tagline: u.tagline, city: u.city, locality: u.locality, photo: u.photo,
      avatar_hue: u.avatar_hue, rating: u.rating, review_count: Number(u.review_count), from: u.from, titles: u.titles,
      url: u.handle ? `/${u.handle}` : `/member/${u.id}`,
    })),
  };
}

function countBy(arr) {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

/** Every local search page that has at least one practitioner (for the sitemap and "Popular searches"). */
export async function allLandingPages() {
  const cats = await listCategories();
  const known = new Set(cats.map((c) => c.id));
  const pros = await practitioners();
  const pages = new Map();
  const add = (category, city, locality, u) => {
    const path = landingPath({ category, city, locality });
    const label = `${category ? practiceInfo(category, cats).plural : 'Practitioners'}${city ? ` in ${locality ? `${locality}, ` : ''}${city}` : ''}`;
    const e = pages.get(path) || { path, label, count: 0, category, city, locality };
    e.count++;
    pages.set(path, e);
  };
  for (const u of pros) {
    const mine = [...new Set(u.skills.map((s) => s.category))].filter((c) => known.has(c));
    for (const c of mine) {
      add(c, null, null, u);
      if (u.city) add(c, u.city, null, u);
      if (u.city && u.locality) add(c, u.city, u.locality, u);
    }
    if (u.city) add(null, u.city, null, u);
    if (u.city && u.locality) add(null, u.city, u.locality, u);
  }
  return [...pages.values()].sort((a, b) => b.count - a.count);
}
