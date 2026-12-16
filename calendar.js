// Getting bookings into people's calendars, without connecting to any calendar account:
// 1. Calendar invites (.ics) attached to booking emails. Gmail, Outlook, Apple Mail
//    and most others offer "Add to calendar" for these.
// 2. An "Add to calendar" button per booking: a Google Calendar link (opens Google Calendar
//    with the event filled in) or an .ics file for Apple, Outlook and others.
// 3. A private feed link (/cal/<token>.ics) any calendar app can subscribe to.
import crypto from 'node:crypto';
import { one, all, run } from './db.js';
import { atMin, todayStr, addDays, fmtMin, fmtDate } from './time.js';

const HOST = 'bookmyhour.in';
const MODE_TEXT = { online: 'Online', in_person: 'In person' };

// ---------------------------------------------------------------- iCalendar (.ics)
const icsDate = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds long lines at 75 bytes, as the iCalendar format requires. */
function fold(line) {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/**
 * Booking row (from bookingForCal) → calendar event, as seen by `viewerId`.
 * Pending = tentative, confirmed = busy, declined/cancelled = cancelled.
 */
function vevent(b, viewerId, appUrl, { organizerEmail } = {}) {
  const isProvider = b.provider_id === viewerId;
  const other = isProvider ? b.client_name : b.provider_name;
  const status = b.status === 'confirmed' ? 'CONFIRMED' : b.status === 'pending' ? 'TENTATIVE' : 'CANCELLED';
  const title = `${b.status === 'pending' ? '[Request] ' : ''}${b.skill_title} with ${other}`;
  const meet = b.mode === 'online' && b.meet_url && status !== 'CANCELLED' ? b.meet_url : '';
  const where = meet || (b.mode === 'online' ? 'Online' : [b.provider_locality, b.provider_city].filter(Boolean).join(', ') || 'In person');
  const desc = [
    meet ? `Join on Google Meet: ${meet}` : '',
    `${b.skill_title} · ${MODE_TEXT[b.mode] || b.mode} · ₹${Number(b.price).toLocaleString('en-IN')}`,
    isProvider ? `Client: ${b.client_name}` : `With: ${b.provider_name}`,
    b.status === 'pending' ? 'Waiting for the practitioner to accept.' : '',
    b.note ? `Note: “${b.note}”` : '',
    `Booking details and chat: ${appUrl}/bookings`,
  ].filter(Boolean).join('\n');
  const seq = { pending: 0, confirmed: 1, declined: 2, cancelled: 2 }[b.status] ?? 0;
  const lines = [
    'BEGIN:VEVENT',
    `UID:booking-${b.id}@${HOST}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(atMin(b.date, b.start_min))}`,
    `DTEND:${icsDate(atMin(b.date, b.end_min))}`,
    `SEQUENCE:${seq}`,
    `STATUS:${status}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(desc)}`,
    `LOCATION:${icsText(where)}`,
    `URL:${meet || `${appUrl}/bookings`}`,
    ...(meet ? [`X-GOOGLE-CONFERENCE:${meet}`] : []),
    `TRANSP:${status === 'CANCELLED' ? 'TRANSPARENT' : 'OPAQUE'}`,
  ];
  if (organizerEmail) {
    lines.push(`ORGANIZER;CN=BookMyHour.in:mailto:${organizerEmail}`);
    for (const [name, email] of [[b.provider_name, b.provider_email], [b.client_name, b.client_email]]) {
      lines.push(`ATTENDEE;CN=${icsText(name)};ROLE=REQ-PARTICIPANT;PARTSTAT=${status === 'CONFIRMED' ? 'ACCEPTED' : 'NEEDS-ACTION'}:mailto:${email}`);
    }
  }
  if (status !== 'CANCELLED') {
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, 'TRIGGER:-PT1H', 'END:VALARM');
  }
  lines.push('END:VEVENT');
  return lines;
}

export function buildIcs(bookings, viewerId, appUrl, { method, name, organizerEmail } = {}) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${HOST}//Bookings//EN`, 'CALSCALE:GREGORIAN',
    ...(method ? [`METHOD:${method}`] : []),
    ...(name ? [`X-WR-CALNAME:${icsText(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'] : []),
    ...bookings.flatMap((b) => vevent(b, viewerId, appUrl, { organizerEmail })),
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

const BOOKING_SQL = `
  SELECT b.*, s.title AS skill_title, s.category,
         p.name AS provider_name, p.email AS provider_email, p.locality AS provider_locality, p.city AS provider_city, p.timezone AS provider_tz,
         c.name AS client_name, c.email AS client_email, c.timezone AS client_tz
  FROM bookings b JOIN skills s ON s.id = b.skill_id
  JOIN users p ON p.id = b.provider_id JOIN users c ON c.id = b.client_id`;

export const bookingForCal = (id) => one(`${BOOKING_SQL} WHERE b.id = ?`, id);

/** Bookings for a user's subscribed feed: the last 30 days and everything ahead. */
export const feedBookings = (userId) => all(
  `${BOOKING_SQL} WHERE (b.provider_id = ? OR b.client_id = ?) AND b.date >= ? ORDER BY b.date, b.start_min`,
  userId, userId, addDays(todayStr(), -30));

/** Start/end in UTC plus a ready-made "add to Google Calendar" link for one booking. */
export function calLinks(b, viewerId, appUrl) {
  const start = atMin(b.date, b.start_min), end = atMin(b.date, b.end_min);
  const other = b.provider_id === viewerId ? b.client_name : b.provider_name;
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${b.skill_title} with ${other}`,
    dates: `${icsDate(start)}/${icsDate(end)}`,
    details: `${b.meet_url ? `Join on Google Meet: ${b.meet_url}\n` : ''}Booked on BookMyHour.in\n${appUrl}/bookings`,
    location: b.mode === 'online' ? (b.meet_url || 'Online') : [b.provider_locality, b.provider_city].filter(Boolean).join(', '),
  });
  return { start: start.toISOString(), end: end.toISOString(), google: `https://calendar.google.com/calendar/render?${p}` };
}

// ---------------------------------------------------------------- feed links
const newFeedToken = () => crypto.randomBytes(32).toString('base64url'); // 43 characters

export async function calendarRow(userId) {
  let row = await one('SELECT * FROM calendars WHERE user_id = ?', userId);
  if (!row) {
    await run('INSERT INTO calendars (user_id, feed_token) VALUES (?, ?)', userId, newFeedToken());
    row = await one('SELECT * FROM calendars WHERE user_id = ?', userId);
  }
  return row;
}

export const resetFeedToken = (userId) => run('UPDATE calendars SET feed_token = ? WHERE user_id = ?', newFeedToken(), userId);
export const userByFeedToken = (token) =>
  (/^[\w-]{43}$/.test(token) ? one('SELECT user_id FROM calendars WHERE feed_token = ?', token) : Promise.resolve(null));

/** Email subject/heading wording plus the calendar-invite attachment for a booking change. */
export function bookingInvite(b, appUrl, organizerEmail) {
  const cancelled = b.status === 'declined' || b.status === 'cancelled';
  return {
    method: cancelled ? 'CANCEL' : 'REQUEST',
    content: buildIcs([b], b.client_id, appUrl, { method: cancelled ? 'CANCEL' : 'REQUEST', organizerEmail }),
    when: `${fmtDate(b.date)}, ${fmtMin(b.start_min)} to ${fmtMin(b.end_min)}`,
  };
}
