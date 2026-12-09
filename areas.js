// The site's own list of areas (city + locality). Searched first, instantly, with no outside service.
// It starts from AREA_SEED, takes in every area members already use and every place the map search
// finds, and members can add an area that's missing. Admins can rename or hide entries.
import { one, all, run, dialect } from './db.js';
import { AREA_SEED, STATES } from './areas-seed.js';
import { signPlace, CITY_ALIASES } from './places.js';

const IGNORE = dialect === 'mysql' ? 'INSERT IGNORE' : 'INSERT OR IGNORE';

/** "  hsr   layout " → "HSR Layout"-ish: trims, single spaces, capitalises words typed all in lower case. */
export function tidyArea(v, max) {
  let s = String(v ?? '').normalize('NFC').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length > max) return null;
  if (s && !/^[\p{L}\p{N} .,'()&/-]+$/u.test(s)) return null;
  if (s && !/\p{L}/u.test(s)) return null;
  if (s && s === s.toLowerCase()) s = s.replace(/(^|[\s(/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return s;
}

const shape = (r) => {
  const place = { city: r.city, locality: r.locality || '', lat: r.lat ?? null, lng: r.lng ?? null };
  return { ...place, state: r.state || '', label: [place.locality, place.city, r.state].filter(Boolean).join(', '), sig: signPlace(place), source: r.source };
};

async function insertMany(rows) {
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    await run(`${IGNORE} INTO areas (city, locality, state, lat, lng, source, added_by) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
      ...chunk.flatMap((r) => [r.city, r.locality || '', r.state || '', r.lat ?? null, r.lng ?? null, r.source, r.added_by ?? null]));
  }
}

/** At start-up: the starting list (new entries only) plus every area members already use. */
export async function ensureAreas() {
  const rows = [];
  for (const [state, cities] of Object.entries(AREA_SEED)) {
    for (const [city, localities] of Object.entries(cities)) {
      rows.push({ city, locality: '', state, source: 'seed' });
      for (const locality of localities) rows.push({ city, locality, state, source: 'seed' });
    }
  }
  await insertMany(rows);
  const states = new Map((await all("SELECT city, state FROM areas WHERE locality = ''")).map((r) => [r.city.toLowerCase(), r.state]));
  const used = await all("SELECT DISTINCT city, locality FROM users WHERE city <> ''");
  await insertMany(used.flatMap((u) => [
    { city: u.city, locality: '', state: states.get(u.city.toLowerCase()) || '', source: 'member' },
    ...(u.locality ? [{ city: u.city, locality: u.locality, state: states.get(u.city.toLowerCase()) || '', source: 'member' }] : []),
  ]));
  cityCache = null;
}

// '!' escapes LIKE wildcards; it means the same in MySQL and SQLite (a backslash does not)
const like = (s) => s.replace(/[!%_]/g, (c) => `!${c}`);

/** Up to 8 areas from our own list matching what someone typed ("hsr", "Hebbal, Beng", "bangalore"). */
export async function findAreas(q) {
  const query = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (query.length < 2) return [];
  const [placePart, cityPart = ''] = query.split(',').map((s) => s.trim());
  const p = placePart.toLowerCase();
  if (p.length < 2 && !cityPart) return [];
  // "Bangalore" → also look for Bengaluru
  const alias = Object.entries(CITY_ALIASES).find(([k]) => k.startsWith(p))?.[1];
  const terms = [p, ...(alias ? [alias.toLowerCase()] : [])];
  const where = terms.map(() => "(locality LIKE ? ESCAPE '!' OR locality LIKE ? ESCAPE '!' OR city LIKE ? ESCAPE '!' OR city LIKE ? ESCAPE '!')").join(' OR ');
  const rows = await all(`SELECT city, locality, state, lat, lng, source FROM areas WHERE hidden = 0 AND (${where}) LIMIT 300`,
    ...terms.flatMap((t) => [`${like(t)}%`, `% ${like(t)}%`, `${like(t)}%`, `% ${like(t)}%`]));
  const c = cityPart.toLowerCase();
  const score = (r) => {
    const loc = (r.locality || '').toLowerCase(), city = r.city.toLowerCase();
    if (c && !city.startsWith(c)) return 99;
    if (!loc && terms.includes(city)) return 0;      // the city itself, typed in full
    if (loc === p) return 1;                          // exact locality
    if (loc.startsWith(p)) return 2;
    if (!loc && terms.some((t) => city.startsWith(t))) return 3;
    if (loc.includes(` ${p}`)) return 4;
    if (terms.some((t) => city.startsWith(t))) return 6; // a locality of a matching city
    return 7;
  };
  return rows.map((r) => [score(r), r]).filter(([s]) => s < 99)
    .sort((a, b) => a[0] - b[0] || (a[1].locality || '').length - (b[1].locality || '').length || a[1].city.localeCompare(b[1].city))
    .slice(0, 8).map(([, r]) => shape(r));
}

/** Places the map search found: remember them so the next search is instant. Returns those not hidden by an admin. */
export async function rememberAreas(places) {
  if (!places.length) return [];
  await insertMany(places.map((p) => ({ city: p.city, locality: p.locality, state: p.state, lat: p.lat, lng: p.lng, source: 'map' })));
  const hidden = new Set((await all(`SELECT city, locality FROM areas WHERE hidden = 1 AND (${places.map(() => '(city = ? AND locality = ?)').join(' OR ')})`,
    ...places.flatMap((p) => [p.city, p.locality || '']))).map((r) => `${r.city}|${r.locality}`.toLowerCase()));
  return places.filter((p) => !hidden.has(`${p.city}|${p.locality || ''}`.toLowerCase()));
}

let cityCache = null;
/** Every city in the list, for "Which city is it in?" */
export async function listCities() {
  if (!cityCache || Date.now() - cityCache.at > 5 * 60e3) {
    cityCache = { at: Date.now(), cities: await all("SELECT city, state FROM areas WHERE locality = '' AND hidden = 0 ORDER BY city") };
  }
  return cityCache.cities;
}

/**
 * A member adds an area that isn't listed. `city` must be in the list, unless `state` is given
 * (then the city is added too). Returns the place, ready to pick.
 */
export async function addArea({ locality, city, state }, userId) {
  const loc = tidyArea(locality, 60);
  let cityName = tidyArea(city, 40);
  if (loc === null) throw Object.assign(new Error('Please type just the area name, e.g. Hennur or Sector 62'), { status: 400 });
  if (!cityName) throw Object.assign(new Error('Please choose the city'), { status: 400 });
  cityName = CITY_ALIASES[cityName.toLowerCase()] || cityName;
  let c = await one("SELECT city, state, hidden FROM areas WHERE city = ? AND locality = ''", cityName);
  if (!c) {
    if (!STATES.includes(state)) throw Object.assign(new Error('Please choose the state your city is in'), { status: 400 });
    await insertMany([{ city: cityName, locality: '', state, source: 'member', added_by: userId }]);
    c = await one("SELECT city, state, hidden FROM areas WHERE city = ? AND locality = ''", cityName);
    cityCache = null;
  }
  if (c.hidden) throw Object.assign(new Error('Please choose a city from the list'), { status: 400 });
  if (loc && loc.toLowerCase() === c.city.toLowerCase()) return shape({ ...c, locality: '' });
  if (loc) await insertMany([{ city: c.city, locality: loc, state: c.state, source: 'member', added_by: userId }]);
  const row = await one('SELECT city, locality, state, lat, lng, source, hidden FROM areas WHERE city = ? AND locality = ?', c.city, loc);
  if (row.hidden) throw Object.assign(new Error('That area was removed from the list. Please choose another, or the city itself.'), { status: 400 });
  return shape(row);
}

export { STATES };
