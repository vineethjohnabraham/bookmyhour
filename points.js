// Points for finished sessions.
// Both people in a session (the practitioner and the person who booked) earn points once a
// confirmed session's end time has passed: 100 points for every 30 minutes, pro-rated by length
// (30 min = 100, 45 = 150, 60 = 200, 90 = 300, 120 = 400).
// Points are worked out from the bookings each time, so a session cancelled before it ends never counts.
import { all } from './db.js';
import { isPast, todayStr } from './time.js';

export const POINTS_PER_30_MIN = 100;
export const sessionPoints = (minutes) => Math.max(0, Math.round((Number(minutes) * POINTS_PER_30_MIN) / 30));

export const LEVELS = [
  { name: 'Starter', min: 0 },
  { name: 'Bronze', min: 500 },
  { name: 'Silver', min: 2000 },
  { name: 'Gold', min: 5000 },
  { name: 'Platinum', min: 10000 },
];

/** The level for a points total, plus how far it is to the next one. */
export function levelFor(points) {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1].min) i++;
  const next = LEVELS[i + 1] || null;
  return {
    level: LEVELS[i].name,
    next: next && { name: next.name, at: next.min, needed: next.min - points },
    progress: next ? Math.round(((points - LEVELS[i].min) / (next.min - LEVELS[i].min)) * 100) : 100,
  };
}

/**
 * A member's points. With `history`, also the most recent sessions that earned them.
 * Returns { points, sessions, minutes, level, next, progress, history? }.
 */
export async function pointsFor(userId, { history = 0 } = {}) {
  const rows = await all(`
    SELECT b.id, b.date, b.start_min, b.end_min, b.provider_id, b.client_id, s.title,
           p.name AS provider_name, c.name AS client_name
    FROM bookings b JOIN skills s ON s.id = b.skill_id
    JOIN users p ON p.id = b.provider_id JOIN users c ON c.id = b.client_id
    WHERE b.status = 'confirmed' AND (b.provider_id = ? OR b.client_id = ?) AND b.date <= ?
    ORDER BY b.date DESC, b.start_min DESC`, userId, userId, todayStr());
  const done = rows.filter((b) => isPast(b.date, b.end_min));
  let points = 0;
  let minutes = 0;
  for (const b of done) {
    const m = b.end_min - b.start_min;
    minutes += m;
    points += sessionPoints(m);
  }
  const out = { points, sessions: done.length, minutes, ...levelFor(points) };
  if (history) {
    out.history = done.slice(0, history).map((b) => {
      const taught = b.provider_id === userId;
      return {
        id: b.id, date: b.date, start_min: b.start_min, minutes: b.end_min - b.start_min, title: b.title,
        role: taught ? 'gave' : 'took', with: taught ? b.client_name : b.provider_name,
        points: sessionPoints(b.end_min - b.start_min),
      };
    });
  }
  return out;
}
