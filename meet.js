// Google Meet for online bookings. A site admin connects one Google account (Admin › Overview › Google
// Meet); each online booking then gets an event with a Meet link on that account's calendar, with both
// people as guests (so they join without knocking). Google is told not to email anyone: people get the
// link in BookMyHour's own invite and emails. Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
import crypto from 'node:crypto';
import { one, run } from './db.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API = process.env.GOOGLE_CALENDAR_API || 'https://www.googleapis.com/calendar/v3';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events';

let key = null; // for encrypting the stored Google key
export const setMeetSecret = (s) => { key = crypto.createHash('sha256').update(`meet:${s}`).digest(); };
const seal = (obj) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
};
const open = (s) => {
  try {
    const [iv, tag, enc] = String(s).split('.').map((p) => Buffer.from(p, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString('utf8'));
  } catch { return null; }
};

const clientId = () => (process.env.GOOGLE_CLIENT_ID || '').trim();
const clientSecret = () => (process.env.GOOGLE_CLIENT_SECRET || '').trim();
export const meetConfigured = () => !!(clientId() && clientSecret());

async function saved() {
  const r = await one("SELECT v FROM site_settings WHERE k = 'google_meet'");
  return r ? open(r.v) : null;
}
async function save(obj) {
  const v = obj ? seal(obj) : '';
  if (await one("SELECT k FROM site_settings WHERE k = 'google_meet'")) await run("UPDATE site_settings SET v = ? WHERE k = 'google_meet'", v);
  else await run("INSERT INTO site_settings (k, v) VALUES ('google_meet', ?)", v);
  cached = null;
}

/** { configured, connected, email } */
export async function meetStatus() {
  const s = meetConfigured() ? await saved() : null;
  return { configured: meetConfigured(), connected: !!s?.rt, email: s?.email || '' };
}

let cached = null; // { token, until }
async function accessToken() {
  if (cached && cached.until > Date.now() + 60e3) return cached.token;
  const s = await saved();
  if (!s?.rt) throw new Error('Google Meet is not connected');
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), refresh_token: s.rt, grant_type: 'refresh_token' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description || j.error || r.status}`);
  cached = { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3000) * 1000 };
  return cached.token;
}

/** Make one Calendar event with a Google Meet. Returns { url, eventId }. */
export async function createMeet({ summary, description, start, end, attendees = [] }) {
  const token = await accessToken();
  const r = await fetch(`${API}/calendars/primary/events?conferenceDataVersion=1&sendUpdates=none`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      summary, description,
      start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
      attendees: attendees.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)).map((email) => ({ email })),
      guestsCanInviteOthers: false,
      reminders: { useDefault: false, overrides: [] }, // BookMyHour's own invite carries the reminder
      conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google Calendar: ${j.error?.message || r.status}`);
  const url = j.hangoutLink || j.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri;
  if (!url) throw new Error('Google did not return a Meet link');
  return { url, eventId: j.id };
}

/** Remove a booking's event (and its Meet) when the booking is cancelled. Best effort. */
export async function deleteMeet(eventId) {
  if (!eventId) return;
  const token = await accessToken();
  const r = await fetch(`${API}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000),
  });
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar delete: ${r.status}`);
}

export function registerMeet(app, h) {
  const { fail, getMe, auth, APP_URL } = h;
  const redirectUri = () => `${APP_URL}/admin/google/callback`;
  const isAdmin = async (req) => !!(await getMe(req.session.userId || 0))?.is_admin;

  app.get('/api/admin/google', auth, async (req, res) => {
    if (!(await isAdmin(req))) fail(403, 'Admins only');
    res.json({ ...(await meetStatus()), redirectUri: redirectUri() });
  });

  // Step 1: off to Google to allow BookMyHour to add calendar events with Meet links
  app.get('/admin/google/connect', async (req, res) => {
    if (!(await isAdmin(req))) return res.redirect('/admin');
    if (!meetConfigured()) return res.redirect('/admin?google=missing');
    req.session.googleState = crypto.randomBytes(16).toString('base64url');
    const p = new URLSearchParams({
      client_id: clientId(), redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES,
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: req.session.googleState,
    });
    req.session.save(() => res.redirect(`${AUTH_URL}?${p}`));
  });

  // Step 2: Google sends them back with a one-time code
  app.get('/admin/google/callback', async (req, res) => {
    if (!(await isAdmin(req))) return res.redirect('/admin');
    const state = req.session.googleState;
    delete req.session.googleState;
    if (!state || req.query.state !== state) return res.redirect('/admin?google=failed');
    if (req.query.error || !req.query.code) return res.redirect('/admin?google=cancelled');
    try {
      const r = await fetch(TOKEN_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ code: String(req.query.code), client_id: clientId(), client_secret: clientSecret(), redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
      });
      const j = await r.json();
      if (!r.ok || !j.refresh_token) throw new Error(j.error_description || j.error || 'no refresh token');
      let email = '';
      try { email = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString()).email || ''; } catch { /* not needed */ }
      await save({ rt: j.refresh_token, email });
      res.redirect('/admin?google=connected');
    } catch (e) {
      console.error('Google Meet connect failed:', e.message);
      res.redirect('/admin?google=failed');
    }
  });

  app.post('/api/admin/google/disconnect', auth, async (req, res) => {
    if (!(await isAdmin(req))) fail(403, 'Admins only');
    const s = await saved();
    if (s?.rt) fetch(`${REVOKE_URL}?token=${encodeURIComponent(s.rt)}`, { method: 'POST', signal: AbortSignal.timeout(8000) }).catch(() => {});
    await save(null);
    res.json({ ok: true });
  });

  // A quick check that it works: a 15-minute test meeting an hour from now
  app.post('/api/admin/google/test', auth, async (req, res) => {
    const me = await getMe(req.uid);
    if (!me?.is_admin) fail(403, 'Admins only');
    const start = new Date(Date.now() + 3600e3);
    try {
      const m = await createMeet({ summary: 'BookMyHour test meeting', description: 'Created from the BookMyHour admin page to check Google Meet works. You can delete it.', start, end: new Date(start.getTime() + 15 * 60e3) });
      res.json(m);
    } catch (e) { fail(502, e.message); }
  });
}
