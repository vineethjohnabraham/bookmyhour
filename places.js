// Location search: people type their area and pick a real place from OpenStreetMap
// (Photon search, free, no key). Each result carries a signature so the server can
// trust that a saved location really came from the map search, not typed freely.
import crypto from 'node:crypto';

const ENDPOINT = process.env.PLACES_URL || 'https://photon.komoot.io/api/';
const INDIA_BBOX = '68.1,6.5,97.4,35.7';
const USER_AGENT = 'bookmyhour.in place search (hello@bookmyhour.in)';

// Kinds of map results that are places someone can live or work in (not bus stops, shops, roads…)
const PLACE_KINDS = new Set([
  'city', 'town', 'village', 'hamlet', 'suburb', 'neighbourhood', 'quarter', 'locality', 'borough',
  'district', 'administrative', 'residential', 'isolated_dwelling', 'city_district', 'municipality',
]);
const CITY_KINDS = new Set(['city', 'town', 'municipality']);

// Spellings and district names that mean the same city
export const CITY_ALIASES = {
  bangalore: 'Bengaluru', 'bangalore north': 'Bengaluru', 'bangalore south': 'Bengaluru', 'bangalore east': 'Bengaluru',
  'bangalore urban': 'Bengaluru', 'bengaluru urban': 'Bengaluru', 'bengaluru north': 'Bengaluru', 'bengaluru south': 'Bengaluru',
  'bengaluru east': 'Bengaluru', bombay: 'Mumbai', 'mumbai suburban district': 'Mumbai', 'mumbai suburban': 'Mumbai',
  'mumbai city district': 'Mumbai', gurgaon: 'Gurugram', madras: 'Chennai', calcutta: 'Kolkata', trivandrum: 'Thiruvananthapuram',
  cochin: 'Kochi', ernakulam: 'Kochi', 'new delhi': 'Delhi', 'south delhi': 'Delhi', 'north delhi': 'Delhi', 'east delhi': 'Delhi',
  'west delhi': 'Delhi', 'south west delhi': 'Delhi', 'north west delhi': 'Delhi', 'central delhi': 'Delhi', poona: 'Pune',
  'pune city': 'Pune', 'hyderabad district': 'Hyderabad', 'rangareddy': 'Hyderabad', 'medchal-malkajgiri': 'Hyderabad',
};
// Big cities whose outlying towns people think of as part of the city (centre, radius in km).
const METROS = [
  ['Bengaluru', 12.9716, 77.5946, 40], ['Mumbai', 19.076, 72.8777, 30], ['Delhi', 28.6139, 77.209, 22],
  ['Hyderabad', 17.385, 78.4867, 30], ['Chennai', 13.0827, 80.2707, 30], ['Kolkata', 22.5726, 88.3639, 22],
  ['Pune', 18.5204, 73.8567, 25], ['Ahmedabad', 23.0225, 72.5714, 20], ['Kochi', 9.9312, 76.2673, 20],
];
const km = (lat1, lng1, lat2, lng2) => {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
};
const metroFor = (lat, lng) => METROS.find(([, la, ln, rad]) => km(lat, lng, la, ln) <= rad)?.[0];

const cityName = (s) => {
  const t = String(s || '').trim();
  return CITY_ALIASES[t.toLowerCase()] || t.replace(/\s+(District|Taluk|Taluku|Tahsil|Tehsil)$/i, '');
};

let secret = 'change-me';
export const setPlacesSecret = (s) => { secret = crypto.createHash('sha256').update(`places:${s}`).digest('hex'); };
const round = (n) => Math.round(Number(n) * 1e5) / 1e5;
// Areas from our own list may have no map position (lat/lng null).
const coord = (n) => (n === null || n === undefined || n === '' ? '' : round(n));
export const signPlace = (p) => crypto.createHmac('sha256', secret)
  .update(`${p.city}|${p.locality}|${coord(p.lat)}|${coord(p.lng)}`).digest('base64url').slice(0, 32);

/** Checks a place sent back by the browser. Returns { city, locality, lat, lng } or null. */
export function verifyPlace(p) {
  if (!p || typeof p !== 'object') return null;
  const place = {
    city: String(p.city || '').trim().slice(0, 60),
    locality: String(p.locality || '').trim().slice(0, 80),
    lat: coord(p.lat) === '' ? null : round(p.lat), lng: coord(p.lng) === '' ? null : round(p.lng),
  };
  if (!place.city || (place.lat !== null && !Number.isFinite(place.lat)) || (place.lng !== null && !Number.isFinite(place.lng))) return null;
  const expected = Buffer.from(signPlace(place));
  const got = Buffer.from(String(p.sig || ''));
  return expected.length === got.length && crypto.timingSafeEqual(expected, got) ? place : null;
}

function toPlace(f) {
  const p = f.properties || {};
  if (p.countrycode !== 'IN' || !PLACE_KINDS.has(p.osm_value)) return null;
  const [lng, lat] = f.geometry?.coordinates || [];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const name = String(p.name || '').trim();
  const state = String(p.state || '').trim();
  // A city's own districts ("Bangalore North", "Bengaluru Urban") count as the city itself
  const aliased = CITY_ALIASES[name.toLowerCase()];
  const isCity = !!aliased || (CITY_KINDS.has(p.osm_value) && !p.city);
  let city = isCity ? (aliased || cityName(name)) : cityName(p.city || p.county || p.district || state);
  let locality = isCity || cityName(name) === city ? '' : name;
  // No city known (only the state): the place itself is the town, e.g. "Devanahalli taluku"
  if (city === state || !city) { city = cityName(name); locality = ''; }
  if (!city || city === state) return null;
  // A town with no city of its own inside a big city's area is a locality of that city (Yelahanka → Bengaluru)
  const metro = !p.city && metroFor(lat, lng);
  if (metro && city !== metro && !Object.values(CITY_ALIASES).includes(city) && !METROS.some(([m]) => m === city)) {
    locality = locality || city;
    city = metro;
  }
  const place = { city, locality, lat: round(lat), lng: round(lng) };
  return { ...place, state, label: [locality, city, state].filter(Boolean).join(', '), sig: signPlace(place), source: 'map' };
}

const cache = new Map(); // query -> { at, places }

// Photon first; after it fails, skip it for 15 minutes so searches don't wait on a dead server.
let photonDownUntil = 0;
async function photon(query) {
  if (Date.now() < photonDownUntil) throw new Error('still down');
  try {
    const url = `${ENDPOINT}?${new URLSearchParams({ q: query, limit: '15', lang: 'en', bbox: INDIA_BBOX })}`;
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return await res.json();
  } catch (e) {
    photonDownUntil = Date.now() + 15 * 60e3;
    throw e;
  }
}

// Backup: OpenStreetMap's Nominatim, at most one request a second (its usage policy),
// with results reshaped to look like Photon's so the same rules pick city and locality.
const NOMINATIM = process.env.PLACES_FALLBACK_URL || 'https://nominatim.openstreetmap.org/search';
let nominatimGate = Promise.resolve();
let nominatimLast = 0;
function nominatim(query) {
  const job = nominatimGate.then(async () => {
    const wait = nominatimLast + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    nominatimLast = Date.now();
    const url = `${NOMINATIM}?${new URLSearchParams({
      q: query, format: 'jsonv2', limit: '12', addressdetails: '1', countrycodes: 'in',
      layer: 'address', featureType: 'settlement', 'accept-language': 'en' })}`;
    // Slow now and then from shared hosting: allow 5 seconds, and try once more if it times out or errors
    let rows;
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw Object.assign(new Error(`Nominatim ${res.status}`), { status: res.status });
        rows = await res.json();
        break;
      } catch (e) {
        console.error(`Place search: Nominatim attempt ${attempt} failed (${e.message})`);
        if (attempt >= 2 || (e.status >= 400 && e.status < 500 && e.status !== 429)) throw e;
        await new Promise((r) => setTimeout(r, 1200));
        nominatimLast = Date.now();
      }
    }
    return {
      features: rows.map((r) => {
        const a = r.address || {};
        const kind = r.addresstype || r.type;
        const town = a.city || a.town || '';
        return {
          geometry: { coordinates: [Number(r.lon), Number(r.lat)] },
          properties: {
            countrycode: String(a.country_code || '').toUpperCase(),
            osm_value: kind,
            name: r.name,
            state: a.state,
            // Photon leaves "city" out when the result is the city itself
            city: CITY_KINDS.has(kind) && town === r.name ? undefined : town || undefined,
            county: a.county,
            district: a.state_district,
          },
        };
      }),
    };
  });
  nominatimGate = job.catch(() => {});
  return job;
}

/** Up to 6 real places in India matching what someone typed. */
export async function searchPlaces(q) {
  const query = String(q || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (query.length < 2) return [];
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600e3) return hit.places;
  let data;
  try {
    data = await photon(query);
  } catch (e) {
    // Photon's free public server goes down now and then: use OpenStreetMap's own search instead
    if (e.message !== 'still down') console.error(`Place search: Photon failed (${e.message}); using Nominatim for 15 minutes`);
    data = await nominatim(query);
  }
  const seen = new Set();
  const places = [];
  for (const f of data.features || []) {
    const place = toPlace(f);
    if (!place || seen.has(place.label.toLowerCase())) continue;
    seen.add(place.label.toLowerCase());
    places.push(place);
    if (places.length >= 6) break;
  }
  cache.set(key, { at: Date.now(), places });
  if (cache.size > 3000) cache.delete(cache.keys().next().value);
  return places;
}
