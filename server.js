// BookMyHour.in — Node.js server (Express + Socket.IO + MySQL or SQLite)
import "./env.js";

import express from 'express';
import compression from 'compression';
import session from 'express-session';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { Server } from 'socket.io';

import fs from 'node:fs';
import { one, all, run, tx, uploadDir, dialect, NO_PHONE } from "./db.js";
import { CITIES, MODES, DURATIONS } from './constants.js';
import { ensureBuiltins, listCategories, categoryIds, getOrCreateCategory, suggestCategories, findCategory } from './categories.js';
import { todayStr, nowMin, addDays, weekdayOf, isValidDate, fmtMin, fmtDate, isPast, atMin } from './time.js';
import { seedIfEmpty, demoEnabled } from './seed.js';
import { PRIVACY_HTML, TERMS_HTML, ABOUT_HTML } from './public/js/legal-content.js';
import { registerAdmin } from './admin.js';
import { pointsFor, LEVELS, POINTS_PER_30_MIN } from './points.js';
import { normalisePhone, formatPhone, PHONE_HELP } from './phone.js';
import { cleanTz, localWhen } from './tz.js';
import { checkHandle, handleProblem, suggestFromName } from './handles.js';
import { searchPlaces, verifyPlace, setPlacesSecret } from './places.js';
import { ensureAreas, findAreas, rememberAreas, listCities, addArea, STATES } from './areas.js';
import { registerSocieties, viewerOf, visibleTo, canSee } from './societies.js';
import { registerEngage } from './engage.js';
import { registerMeet, setMeetSecret, createMeet, deleteMeet, meetStatus } from './meet.js';
import { parseLandingPath, landingData, landingPath, allLandingPages, practiceInfo } from './seo.js';
import { DbStore, sessionSecret } from './session-store.js';
import { sendMail, layout, smtpEnabled, readOutbox, escHtml, fromAddress, setRecipientRedirect, mailLog, readMailLog } from './mailer.js';
import {
  buildIcs, bookingForCal, feedBookings, calLinks, calendarRow, resetFeedToken, userByFeedToken, bookingInvite,
} from './calendar.js';

const PORT = Number(process.env.PORT) || 3000;
// Public address used in emailed links. Never derived from the request's Host
// header, which an attacker could spoof to point reset links at their own site.
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
if (process.env.NODE_ENV === 'production' && !process.env.APP_URL) console.warn('⚠️  Set APP_URL (e.g. https://bookmyhour.in) so emailed links work.');
const DEV_MAIL = process.env.NODE_ENV !== 'production' && !smtpEnabled;
const BOOKING_WINDOW_DAYS = 60;
const MIN_NOTICE_MIN = 60;

await ensureBuiltins();
if (await seedIfEmpty()) console.log('🌱 Empty database: added sample members.');

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server);

const SECRET = sessionSecret();
setPlacesSecret(SECRET);
setMeetSecret(SECRET);
const sessionMw = session({
  name: 'bmh.sid',
  secret: SECRET,
  store: new DbStore({ ttl: 30 * 864e5 }),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 864e5 },
});
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

const PHOTO_PATH = '/api/me/photo';
app.use(compression()); // gzip pages, scripts, styles and API replies
// Tiny endpoint for a keep-awake ping (cPanel cron) and uptime checks
app.get('/api/health', (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true }));
const jsonSmall = express.json({ limit: '64kb' });
// Photo uploads (your own, or an admin's for a member) carry a larger body and read it themselves.
const isPhotoUpload = (p) => p === PHOTO_PATH || /^\/api\/admin\/users\/\d+\/photo$/.test(p) || /^\/api\/societies\/\d+\/photos$/.test(p);
app.use((req, res, next) => (isPhotoUpload(req.path) ? next() : jsonSmall(req, res, next)));
app.use(sessionMw);
app.use(express.static(path.join(import.meta.dirname, 'public'), { index: false }));
app.use('/uploads', express.static(uploadDir, {
  maxAge: '30d',
  immutable: true,
  setHeaders: (res) => res.set('X-Content-Type-Options', 'nosniff'),
}));

// ---------- helpers ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function text(v, max, { required = false, label = 'Field' } = {}) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) fail(400, `${label} is required`);
  if (s.length > max) fail(400, `${label} is too long (max ${max} characters)`);
  return s;
}
function int(v, min, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be between ${min} and ${max}`);
  return n;
}
const idParam = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) fail(404, 'Not found'); return n; };

let touchSeen = () => {}; // notes when someone last used the site (set up in engage.js)
async function auth(req, res, next) {
  const id = req.session.userId;
  if (!id || !await one("SELECT id FROM users WHERE id = ? AND approval NOT IN ('rejected', 'hidden')", id)) {
    return res.status(401).json({ error: 'Please log in first' });
  }
  req.uid = id;
  touchSeen(id);
  next();
}

const login = (req, id) => new Promise((ok, no) => {
  req.session.regenerate((e) => {
    if (e) return no(e);
    req.session.userId = Number(id);
    req.session.save((e2) => (e2 ? no(e2) : ok()));
  });
});

const USER_COLS = 'id, name, handle, tagline, bio, city, locality, languages, interests, avatar_hue, photo, is_provider, show_points, created_at';
const shapeUser = (u) => u && ({
  ...u,
  is_provider: !!u.is_provider,
  ...('show_points' in u && { show_points: !!Number(u.show_points) }),
  interests: u.interests ? u.interests.split(',').filter(Boolean) : [],
});
const getUser = async (id) => shapeUser(await one(`SELECT ${USER_COLS} FROM users WHERE id = ?`, id));
const getMe = async (id) => {
  const u = await getUser(id);
  if (u) {
    const p = await one('SELECT email, email_verified, approval, phone, timezone, society_id, society_role, society_status, flat, visibility FROM users WHERE id = ?', id);
    u.email = p.email;
    u.visibility = p.visibility || 'public';
    u.flat = p.flat || '';
    u.society = p.society_id ? { ...(await one('SELECT id, name, slug, status AS listing FROM societies WHERE id = ?', p.society_id)), role: p.society_role, status: p.society_status } : null;
    u.timezone = p.timezone || '';
    u.phone = p.phone || '';
    u.approval = p.approval || 'approved';
    u.email_verified = !!p.email_verified;
    u.is_admin = u.email_verified && isAdminEmail(p.email);
    u.is_superadmin = !!SUPERADMIN_PASSWORD && String(p.email).toLowerCase() === SUPERADMIN_EMAIL;
  }
  return u;
};

// ---------- email tokens, rate limits, password rules ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const RESET_TTL = 60 * 60 * 1000;          // 1 hour
const VERIFY_TTL = 3 * 24 * 60 * 60 * 1000; // 3 days

async function createToken(userId, kind, ttl) {
  await run('DELETE FROM tokens WHERE user_id = ? AND kind = ?', userId, kind); // only the newest link works
  const raw = crypto.randomBytes(32).toString('base64url');
  await run('INSERT INTO tokens (hash, user_id, kind, expires) VALUES (?, ?, ?, ?)', sha256(raw), userId, kind, Date.now() + ttl);
  return raw;
}

async function findToken(raw, kind) {
  if (typeof raw !== 'string' || raw.length < 20 || raw.length > 100) return null;
  const t = await one('SELECT * FROM tokens WHERE hash = ? AND kind = ?', sha256(raw), kind);
  return t && !t.used && t.expires > Date.now() ? t : null;
}

// Tiny in-memory limiter: at most `max` hits per key within `windowMs`.
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.every((t) => now - t > 3600e3)) hits.delete(k); }, 600e3).unref();

function newPassword(p) {
  // Spaces at the start or end are almost always added by a phone keyboard by accident.
  const password = typeof p === 'string' ? p.trim() : '';
  if (password.length < 8) fail(400, 'Password must be at least 8 characters');
  if (password.length > 200) fail(400, 'Password is too long');
  return password;
}

/** Log a user out everywhere, optionally keeping one session (the current one). */
async function endSessions(userId, keepSid = null) {
  if (keepSid) await run('DELETE FROM sessions WHERE user_id = ? AND sid <> ?', userId, keepSid);
  else await run('DELETE FROM sessions WHERE user_id = ?', userId);
  if (!keepSid) io.in(`u${userId}`).disconnectSockets(true);
}

async function sendVerifyEmail(user) {
  const token = await createToken(user.id, 'verify', VERIFY_TTL);
  const url = `${APP_URL}/verify?token=${token}`;
  await sendMail({
    to: user.email,
    subject: 'Confirm your email for BookMyHour.in',
    ...layout({
      heading: `Welcome, ${user.name.split(' ')[0]}`,
      intro: 'Please confirm your email address so members know you are real and you can recover your account.',
      button: 'Confirm my email', url,
      outro: "This link works for 3 days. If you didn't create an account, you can ignore this email.",
    }),
  });
}

async function sendResetEmail(user) {
  const token = await createToken(user.id, 'reset', RESET_TTL);
  const url = `${APP_URL}/reset?token=${token}`;
  await sendMail({
    to: user.email,
    subject: 'Reset your BookMyHour.in password',
    ...layout({
      heading: 'Reset your password',
      intro: `Hi ${user.name.split(' ')[0]}, we received a request to reset your password. Click below to choose a new one.`,
      button: 'Choose a new password', url,
      outro: "This link expires in 1 hour and can be used once. If you didn't ask for this, ignore this email and your password stays the same.",
    }),
  });
}

const mailError = (e) => console.error('Email failed to send:', e.message);

// Site owner alert for every new member. Set ADMIN_EMAIL (one or more addresses, comma-separated).
// Forgiving about how it was typed in the host's panel: stray spaces, letter case, quotes,
// or ADMIN_EMAILS / ADMIN_MAIL instead of ADMIN_EMAIL.
function envLoose(...names) {
  const want = names.map((n) => n.toUpperCase());
  const key = names.find((n) => process.env[n]?.trim()) ||
    Object.keys(process.env).find((k) => want.includes(k.trim().toUpperCase()) && process.env[k]?.trim());
  return key ? process.env[key].trim().replace(/^(['"])(.*)\1$/, '$2') : '';
}
const parseEmails = (s) => [...new Set(String(s || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))];
// From the server settings. These addresses also get admin rights (once their email is confirmed).
const ADMIN_EMAILS = parseEmails(envLoose('ADMIN_EMAIL', 'ADMIN_EMAILS', 'ADMIN_MAIL'));
// Where new-member / approval alerts go: ADMIN_EMAIL if set, otherwise the address saved on the admin page.
let savedAlertEmails = [];
async function loadAlertEmails() {
  savedAlertEmails = parseEmails((await one("SELECT v FROM site_settings WHERE k = 'alert_emails'"))?.v);
}
async function saveAlertEmails(list) {
  const v = parseEmails(list.join(',')).join(', ');
  if (await one("SELECT k FROM site_settings WHERE k = 'alert_emails'")) await run("UPDATE site_settings SET v = ? WHERE k = 'alert_emails'", v);
  else await run("INSERT INTO site_settings (k, v) VALUES ('alert_emails', ?)", v);
  await loadAlertEmails();
}
const alertEmails = () => (ADMIN_EMAILS.length ? ADMIN_EMAILS : savedAlertEmails);
await loadAlertEmails().catch((e) => console.error('Could not read site settings:', e.message));
await ensureAreas().catch((e) => console.error('Could not set up the area list:', e.message));
const STARTED_AT = new Date();
// Names (never values) of the settings this app can see, to spot a typo or a missing restart.
const settingNames = () => Object.keys(process.env)
  .filter((k) => /^\s*(ADMIN|SMTP_|MAIL_|APP_URL|SUPERADMIN|DB_|SESSION_SECRET|APPROVE)/i.test(k))
  .map((k) => (k !== k.trim() ? `"${k}" (has spaces)` : k)).sort();

// Superadmin: a login set only by environment variables (SUPERADMIN_ID, SUPERADMIN_PASSWORD),
// never stored in the code. It has a hidden account so the rest of the site works as normal,
// but it can't be logged into with any password other than SUPERADMIN_PASSWORD.
const SUPERADMIN_ID = String(process.env.SUPERADMIN_ID || 'superadmin').trim().toLowerCase();
const SUPERADMIN_PASSWORD = process.env.SUPERADMIN_PASSWORD || '';
const SUPERADMIN_EMAIL = SUPERADMIN_ID.includes('@') ? SUPERADMIN_ID : `${SUPERADMIN_ID}@superadmin.local`;
const isAdminEmail = (email) => {
  const e = String(email || '').toLowerCase();
  return (!!SUPERADMIN_PASSWORD && e === SUPERADMIN_EMAIL) || ADMIN_EMAILS.map((a) => a.toLowerCase()).includes(e);
};
const sameText = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
async function superadminAccount() {
  let u = await one('SELECT id FROM users WHERE email = ?', SUPERADMIN_EMAIL);
  if (!u) {
    const unusable = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10); // only SUPERADMIN_PASSWORD works
    const r = await run(
      "INSERT INTO users (name, email, password_hash, email_verified, avatar_hue, interests) VALUES ('Super Admin', ?, ?, 1, 220, '')",
      SUPERADMIN_EMAIL, unusable);
    u = { id: r.insertId };
  }
  return u.id;
}

// Sample accounts have no real mailbox: their emails go to the admin, marked with who they were for.
setRecipientRedirect(async (to) => {
  const u = await one('SELECT name, email, is_demo FROM users WHERE email = ?', String(to).toLowerCase());
  if (!u || !u.is_demo) return null;
  return alertEmails().length ? { to: alertEmails().join(', '), label: `${u.name}, ${u.email}` } : false;
});

// New members are hidden and can't book until an admin approves them.
const APPROVE_TTL = 14 * 24 * 60 * 60 * 1000; // 14 days
const LIVE = "approval = 'approved'";
// On unless turned off with APPROVE_NEW_MEMBERS=off, and only when there is an admin to do the approving.
const needsApproval = () => !/^(off|false|0|no)$/i.test(String(process.env.APPROVE_NEW_MEMBERS || '').trim()) && (alertEmails().length > 0 || ADMIN_EMAILS.length > 0 || !!SUPERADMIN_PASSWORD);

function notifyNewMember(u) {
  if (!alertEmails().length) {
    mailLog(`SKIPPED  new-member alert for ${u.email}: no admin alert address (set ADMIN_EMAIL, or save one in Email check on the admin page)${u.pending ? ' (they are waiting for approval in the Approvals tab)' : ''}`);
    return;
  }
  (async () => {
    const token = u.pending ? await createToken(u.id, 'approve', APPROVE_TTL) : null;
    const total = (await one('SELECT COUNT(*) AS n FROM users')).n;
    const when = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    const details = [
      `Name: ${u.name}`,
      `Email: ${u.email}`,
      `Phone: ${u.phone ? formatPhone(u.phone) : 'not given'}`,
      `City: ${[u.locality, u.city].filter(Boolean).join(', ') || 'not given'}`,
      `Joined as: ${u.isProvider ? 'Practitioner (wants to be booked)' : 'Member (here to book / learn)'}`,
      `Signed up with: ${u.method}`,
      `When: ${when}`,
      `Members now: ${total}`,
      ...(u.pending ? ['', 'Status: waiting for your approval. Until you approve them, they are hidden from the site and cannot book anyone.'] : []),
    ];
    await sendMail({
      to: alertEmails().join(', '),
      subject: u.pending ? `Approve new member: ${u.name}` : `New member on BookMyHour: ${u.name}`,
      ...layout({
        heading: `${u.name} just joined`,
        intro: details.join('\n'),
        ...(u.pending ? {
          button: 'Review and approve',
          url: `${APP_URL}/admin/approve?token=${token}`,
          outro: `This link works for 14 days. You can also approve or reject them any time in the Approvals tab: ${APP_URL}/admin?tab=approvals . You get this email because your address is set to receive admin alerts for the site.`,
        } : { button: 'View their profile', url: `${APP_URL}/member/${u.id}`, outro: 'You get this email because your address is set to receive admin alerts for the site.' }),
      }),
    });
  })().catch(mailError);
}

/** A new resident asked to join a society at sign-up: tell its committee (the site admin hears once they approve). */
function notifySocietyJoin(userId, societyId) {
  (async () => {
    const u = await one('SELECT name, email, phone, flat FROM users WHERE id = ?', userId);
    const s = await one('SELECT name, slug FROM societies WHERE id = ?', societyId);
    const to = (await all("SELECT email FROM users WHERE society_id = ? AND society_status = 'approved' AND society_role IN ('committee', 'admin')", societyId)).map((r) => r.email);
    if (!to.length) { mailLog(`SKIPPED  join request for ${s.name} from ${u.email}: the society has no committee yet`); return; }
    await sendMail({
      to: to.join(', '), subject: `Join request for ${s.name}: ${u.name}`,
      ...layout({
        heading: `${u.name} wants to join ${s.name}`,
        intro: [`Name: ${u.name}`, `Flat: ${u.flat || 'not given'}`, `Mobile: ${u.phone ? formatPhone(u.phone) : 'not given'}`, `Email: ${u.email}`, '',
          'Please check they live in your society, then approve or decline them on your society page.'].join('\n'),
        button: 'Review the request', url: `${APP_URL}/society/${s.slug}?tab=manage`,
        outro: `You get this email because you're on the committee of ${s.name} on BookMyHour.in.`,
      }),
    });
  })().catch(mailError);
}

/** A committee approved a new resident whose account still needs the site admin's approval. */
function notifyCommitteeApproved(u, s, byName) {
  notifyNewMember({ id: u.id, name: u.name, email: u.email, phone: u.phone, city: u.city, locality: u.locality, isProvider: !!u.is_provider,
    method: `Email and password · approved by the ${s.name} committee (${byName})`, pending: true });
}

// Site owner alert for every booking request: who asked whom, for which session and when.
// ---------- Google Meet for online bookings ----------
/** Give each online booking its own Google Meet (if an admin connected Google). Returns the first link, or ''. */
async function addMeets(ids) {
  try {
    if (!(await meetStatus()).connected) return '';
    const made = await Promise.race([
      Promise.allSettled(ids.map(async (id) => {
        const b = await bookingForCal(id);
        const m = await createMeet({
          summary: `${b.skill_title}: ${b.client_name} with ${b.provider_name}`,
          description: `Booked on BookMyHour.in\n${APP_URL}/bookings`,
          start: atMin(b.date, b.start_min), end: atMin(b.date, b.end_min),
          attendees: [b.provider_email, b.client_email],
        });
        await run('UPDATE bookings SET meet_url = ?, meet_event_id = ? WHERE id = ?', m.url, m.eventId, id);
        return m.url;
      })),
      new Promise((ok) => setTimeout(() => ok([]), 12000)), // don't hold the booking up if Google is slow
    ]);
    for (const r of made) if (r.status === 'rejected') console.error('Google Meet:', r.reason?.message || r.reason);
    return made.find((r) => r.status === 'fulfilled')?.value || '';
  } catch (e) {
    console.error('Google Meet:', e.message);
    return '';
  }
}
/** Cancelled or declined: remove their Meets from Google Calendar. */
function removeMeets(bookings) {
  for (const b of bookings) {
    if (!b.meet_event_id) continue;
    deleteMeet(b.meet_event_id)
      .then(() => run("UPDATE bookings SET meet_event_id = '' WHERE id = ?", b.id))
      .catch((e) => console.error('Google Meet remove:', e.message));
  }
}

/** "linkedin.com/in/priya" (any common form) → "https://www.linkedin.com/in/priya"; '' if empty. */
function linkedinUrl(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(in|pub|company)\/([A-Za-z0-9\-_%.]{2,100})\/?(?:[?#].*)?$/i.exec(s);
  if (!m) fail(400, 'That doesn\'t look like a LinkedIn profile link. It should look like linkedin.com/in/your-name');
  return `https://www.linkedin.com/${m[1].toLowerCase()}/${m[2]}`;
}
/** The member's answers for the host, as lines of text. */
const aboutLines = ({ goal, about, linkedin, note }) => [
  ...(goal ? [`What they'd like: ${goal}`] : []),
  ...(about ? [`About them: ${about}`] : []),
  ...(linkedin ? [`LinkedIn: ${linkedin}`] : []),
  ...(note ? [`Note: “${note}”`] : []),
];

function notifyBookingRequest({ ids, clientId, skill, date, start, mode, note, howOften, goal, about, linkedin }) {
  if (!alertEmails().length) {
    mailLog(`SKIPPED  booking alert (${skill.title}): no admin alert address set`);
    return;
  }
  (async () => {
    const c = await one('SELECT id, name, email, phone, city, locality FROM users WHERE id = ?', clientId);
    const p = await one('SELECT id, name, email, phone, is_demo FROM users WHERE id = ?', skill.user_id);
    const tel = (u) => (u.phone ? `, ${formatPhone(u.phone)}` : '');
    const where = (u) => [u.locality, u.city].filter(Boolean).join(', ');
    await sendMail({
      to: alertEmails().join(', '),
      subject: `Booking request: ${c.name} → ${p.name} (${skill.title})`,
      ...layout({
        heading: `${c.name} asked ${p.name} for a session`,
        intro: [
          `Member: ${c.name} (${c.email}${tel(c)})${where(c) ? `, ${where(c)}` : ''}`,
          `Practitioner: ${p.name} (${p.email}${tel(p)})${p.is_demo ? ' · sample account' : ''}`,
          `Session: ${skill.title} · ${skill.duration} min · ${MODE_LABEL[mode]} · ₹${Number(skill.price).toLocaleString('en-IN')}${ids.length > 1 ? ' each' : ''}`,
          `When: ${howOften}${ids.length > 1 ? ` (${ids.length} sessions)` : ''}`,
          ...aboutLines({ goal, about, linkedin, note }),
          '',
          `Status: waiting for ${p.name} to accept. They have been emailed too.`,
        ].join('\n'),
        button: 'See it in the admin page',
        url: `${APP_URL}/admin?tab=bookings`,
        outro: 'You get this email for every booking request because your address is set to receive admin alerts for the site.',
      }),
    });
  })().catch(mailError);
}

async function counts(uid) {
  return {
    unread: (await one('SELECT COUNT(*) AS n FROM messages WHERE to_id = ? AND is_read = 0', uid)).n,
    pending: (await one("SELECT COUNT(*) AS n FROM bookings WHERE provider_id = ? AND status = 'pending'", uid)).n,
  };
}

async function shapeMessage(m) {
  const from = await one('SELECT name, avatar_hue FROM users WHERE id = ?', m.from_id);
  return { ...m, from_name: from?.name, from_hue: from?.avatar_hue };
}

/**
 * "Priya sent you a message": emailed for the first unread message from someone. While earlier
 * ones from them are still unread, no more emails, so a quick back-and-forth doesn't flood the inbox.
 */
function notifyNewMessage(fromId, toId, body) {
  (async () => {
    const unread = Number((await one("SELECT COUNT(*) AS n FROM messages WHERE from_id = ? AND to_id = ? AND is_read = 0 AND kind = 'text'", fromId, toId)).n);
    if (unread !== 1) return;
    const from = await one('SELECT name FROM users WHERE id = ?', fromId);
    const to = await one('SELECT name, email, approval FROM users WHERE id = ?', toId);
    if (!from || !to || to.approval !== 'approved') return;
    const preview = body.length > 280 ? `${body.slice(0, 277).trimEnd()}…` : body;
    await sendMail({
      to: to.email,
      subject: `${from.name} sent you a message on BookMyHour`,
      ...layout({
        heading: `New message from ${from.name}`,
        intro: `Hi ${to.name.split(' ')[0]}, ${from.name} wrote:\n\n“${preview}”`,
        button: 'Log in to reply', url: `${APP_URL}/messages/${fromId}`,
        outro: "We email you once per conversation until you've read it, so you won't get one for every message.",
      }),
    });
  })().catch(mailError);
}

async function sendMessage(fromId, toId, body, kind = 'text') {
  const r = await run('INSERT INTO messages (from_id, to_id, body, kind) VALUES (?, ?, ?, ?)', fromId, toId, body, kind);
  const msg = await shapeMessage(await one('SELECT * FROM messages WHERE id = ?', r.insertId));
  io.to(`u${fromId}`).to(`u${toId}`).emit('message', msg);
  return msg;
}

// ---------- meta ----------
app.get('/api/meta', async (req, res) => {
  const used = (await all("SELECT city FROM users WHERE city <> '' GROUP BY city")).map((r) => r.city);
  res.json({
    categories: await listCategories(), cities: [...new Set([...CITIES, ...used])].sort((a, b) => a.localeCompare(b)), modes: MODES, durations: DURATIONS,
    today: todayStr(), bookingWindowDays: BOOKING_WINDOW_DAYS, devMail: DEV_MAIL,
    demoAccounts: demoEnabled() && !!(await one("SELECT 1 AS ok FROM users WHERE email = 'ananya@example.com'")),
    stats: {
      members: (await one(`SELECT COUNT(*) AS n FROM users WHERE ${LIVE} AND visibility = 'public' AND email <> ?`, SUPERADMIN_EMAIL)).n,
      providers: (await one('SELECT COUNT(DISTINCT user_id) AS n FROM skills WHERE active = 1')).n,
      skills: (await one('SELECT COUNT(*) AS n FROM skills WHERE active = 1')).n,
      cities: (await one("SELECT COUNT(DISTINCT city) AS n FROM users WHERE city <> ''")).n,
    },
  });
});

// ---------- auth ----------
app.post('/api/auth/signup', async (req, res) => {
  const b = req.body || {};
  const name = text(b.name, 60, { required: true, label: 'Name' });
  const email = text(b.email, 120, { required: true, label: 'Email' }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Please enter a valid email address');
  const phone = normalisePhone(b.phone);
  if (!phone) fail(400, String(b.phone ?? '').trim() ? PHONE_HELP : 'Please enter your mobile number');
  await phoneFree(phone);
  const password = newPassword(b.password);
  const timezone = cleanTz(b.timezone);
  // Their apartment society, if they live in one on the site: their committee approves them first
  const societyId = Number(b.societyId) || null;
  if (societyId && !(await one("SELECT 1 FROM societies WHERE id = ? AND active = 1 AND status = 'live'", societyId))) fail(400, 'Please choose your society from the list');
  const flat = societyId ? text(b.flat, 30, { label: 'Flat number' }) : '';
  if (societyId && !flat) fail(400, 'Please enter your flat or house number, so your committee can confirm you');
  const visibility = societyId && b.visibility === 'society' ? 'society' : 'public';
  const place = readPlace(b);
  const { city, locality } = place || { city: '', locality: '' };
  // "What do you offer?" for people joining to offer sessions: an existing practice or a new one
  let interests = '';
  if (typeof b.newPractice === 'string' && b.newPractice.trim()) {
    try { interests = (await getOrCreateCategory(b.newPractice, null)).category.id; } catch (e) { fail(e.status || 400, e.message); }
  } else if (b.practice && (await categoryIds()).includes(String(b.practice))) {
    interests = String(b.practice);
  }
  if (await one('SELECT 1 FROM users WHERE email = ?', email)) fail(409, 'An account with this email already exists. Try logging in.');
  let handle = null;
  if (typeof b.handle === 'string' && b.handle.trim()) {
    const c = await checkHandle(b.handle);
    if (!c.available) fail(409, `Page name: ${c.reason}`);
    handle = c.handle;
  }

  const hash = await bcrypt.hash(password, 10);
  const r = await run(
    "INSERT INTO users (name, email, password_hash, city, locality, lat, lng, is_provider, avatar_hue, handle, interests, approval, phone, timezone, society_id, society_role, society_status, flat, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    name, email, hash, city, locality, place?.lat ?? null, place?.lng ?? null, b.is_provider ? 1 : 0, crypto.randomInt(0, 360), handle, interests, needsApproval() ? 'pending' : 'approved', phone, timezone,
    societyId, societyId ? 'member' : '', societyId ? 'pending' : '', flat, visibility,
  ).catch(dupPhone).catch(dupHandle);
  const id = r.insertId;
  await login(req, id);
  sendVerifyEmail({ id, name, email }).catch(mailError);
  if (societyId) {
    // Committee first: they're told now; the site admin is told once the committee approves
    await run("UPDATE users SET society_status = 'pending' WHERE id = ?", id);
    notifySocietyJoin(id, societyId);
  } else {
    notifyNewMember({ id, name, email, phone, city, locality, isProvider: !!b.is_provider, method: 'Email and password', pending: needsApproval() });
  }
  res.status(201).json({ user: await getMe(id), counts: { unread: 0, pending: 0 } });
});

// Always answers the same way, so it can't be used to discover who has an account.
app.post('/api/auth/forgot', async (req, res) => {
  const email = text(req.body?.email, 120, { required: true, label: 'Email' }).toLowerCase();
  const ipLimited = limited(`forgot-ip:${req.ip}`, 10, 15 * 60e3);
  const emailLimited = limited(`forgot:${email}`, 3, 15 * 60e3);
  if (ipLimited) fail(429, 'Too many requests. Please wait a few minutes and try again.');
  const u = await one('SELECT id, name, email FROM users WHERE email = ?', email);
  if (u && !emailLimited && u.email !== SUPERADMIN_EMAIL) sendResetEmail(u).catch(mailError);
  res.json({ ok: true });
});

app.post('/api/auth/reset/check', async (req, res) => {
  res.json({ valid: !!await findToken(req.body?.token, 'reset') });
});

app.post('/api/auth/reset', async (req, res) => {
  if (limited(`reset-ip:${req.ip}`, 20, 15 * 60e3)) fail(429, 'Too many attempts. Please wait a few minutes.');
  const t = await findToken(req.body?.token, 'reset');
  if (!t) fail(400, 'This reset link is invalid or has expired. Please request a new one.');
  const password = newPassword(req.body?.password);
  const hash = await bcrypt.hash(password, 10);
  if (!await findToken(req.body?.token, 'reset')) fail(400, 'This reset link has already been used.'); // used while hashing
  await tx(async ({ run }) => {
    await run('UPDATE tokens SET used = 1 WHERE hash = ?', t.hash);
    // Following the emailed link also proves they own the address.
    await run('UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?', hash, t.user_id);
  });
  await endSessions(t.user_id);
  await login(req, t.user_id);
  res.json({ user: await getMe(t.user_id), counts: await counts(t.user_id) });
});

app.post('/api/auth/verify', async (req, res) => {
  const t = await findToken(req.body?.token, 'verify');
  if (!t) {
    const signedIn = req.session.userId && await getMe(req.session.userId);
    if (signedIn?.email_verified) return res.json({ ok: true, already: true, user: signedIn });
    fail(400, 'This confirmation link is invalid or has expired.');
  }
  await tx(async ({ run }) => {
    await run('UPDATE tokens SET used = 1 WHERE hash = ?', t.hash);
    await run('UPDATE users SET email_verified = 1 WHERE id = ?', t.user_id);
  });
  res.json({ ok: true, user: req.session.userId === t.user_id ? await getMe(t.user_id) : null });
});

app.post('/api/auth/verify/resend', auth, async (req, res) => {
  const u = await getMe(req.uid);
  if (u.email_verified) return res.json({ ok: true, already: true });
  if (limited(`verify:${req.uid}`, 3, 15 * 60e3)) fail(429, 'We just sent one. Please check your inbox (and spam) or try again in a few minutes.');
  sendVerifyEmail(u).catch(mailError);
  res.json({ ok: true });
});

app.post('/api/me/password', auth, async (req, res) => {
  if (limited(`pw:${req.uid}`, 10, 15 * 60e3)) fail(429, 'Too many attempts. Please wait a few minutes.');
  const current = typeof req.body?.current === 'string' ? req.body.current : '';
  const row = await one('SELECT password_hash FROM users WHERE id = ?', req.uid);
  if (!(await bcrypt.compare(current, row.password_hash)) && !(current !== current.trim() && await bcrypt.compare(current.trim(), row.password_hash))) fail(400, 'Your current password is incorrect');
  const password = newPassword(req.body?.password);
  if (password === current) fail(400, 'Your new password must be different');
  await run('UPDATE users SET password_hash = ? WHERE id = ?', await bcrypt.hash(password, 10), req.uid);
  await endSessions(req.uid, req.sessionID); // sign out other devices
  res.json({ ok: true });
});

app.post('/api/auth/login', async (req, res) => {
  const b = req.body || {};
  const email = text(b.email, 120, { required: true, label: 'Email or mobile number' }).toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  if (limited(`login:${req.ip}`, 30, 15 * 60e3)) fail(429, 'Too many login attempts. Please wait a few minutes.');
  if (SUPERADMIN_PASSWORD && (email === SUPERADMIN_ID || email === SUPERADMIN_EMAIL)) {
    if (limited(`superadmin:${req.ip}`, 8, 15 * 60e3)) fail(429, 'Too many attempts. Please wait a few minutes.');
    if (!sameText(password.trim(), SUPERADMIN_PASSWORD.trim())) fail(401, 'Email or password is incorrect');
    const id = await superadminAccount();
    await login(req, id);
    return res.json({ user: await getMe(id), counts: await counts(id) });
  }
  // An email address, or the mobile number they joined with (any common way of writing it)
  const byPhone = !email.includes('@') && normalisePhone(email);
  const u = byPhone
    ? await one('SELECT id, password_hash, approval FROM users WHERE phone = ?', byPhone)
    : await one('SELECT id, password_hash, approval FROM users WHERE email = ?', email);
  // Exact match first; then without stray spaces a phone keyboard may have added.
  const matches = u && ((await bcrypt.compare(password, u.password_hash)) ||
    (password !== password.trim() && (await bcrypt.compare(password.trim(), u.password_hash))));
  if (!matches) fail(401, byPhone ? 'Mobile number or password is incorrect' : 'Email or password is incorrect');
  if (u.approval === 'rejected') fail(403, 'This account was not approved. If you think this is a mistake, write to hello@bookmyhour.in.');
  if (u.approval === 'hidden') fail(403, 'This sample account is switched off.');
  await login(req, u.id);
  res.json({ user: await getMe(u.id), counts: await counts(u.id) });
});

app.post('/api/auth/logout', async (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('bmh.sid');
    res.json({ ok: true });
  });
});

app.get('/api/auth/me', async (req, res) => {
  const id = req.session.userId;
  if (id) touchSeen(id);
  const user = id ? await getMe(id) : null;
  if (user && req.session.adminId) user.acting_as = true; // an admin is viewing the site as this person
  res.json({ user, counts: user ? await counts(id) : { unread: 0, pending: 0 } });
});

// ---------- location search (OpenStreetMap) ----------
// A location is only accepted if it was picked from these results (each carries a signature).
function readPlace(b) {
  if (b.place === null || b.place === undefined || b.place === '') return null;
  const place = verifyPlace(b.place);
  if (!place) fail(400, 'Please choose your area from the suggestions list.');
  return place;
}

let mapBusy = false; // one background map lookup at a time
// Our own area list first (instant). Only when it has little to offer, also ask the map search,
// briefly; if that's slow or down, people still get our list and can add a missing area.
app.get('/api/places', async (req, res) => {
  if (limited(`places:${req.ip}`, 90, 60e3)) fail(429, 'Too many searches. Please wait a moment.');
  const q = String(req.query.q || '');
  let places = await findAreas(q);
  const fromMap = () => searchPlaces(q).then((found) => {
    const seen = new Set(places.map((p) => `${p.city}|${p.locality}`.toLowerCase()));
    return rememberAreas(found.filter((p) => !seen.has(`${p.city}|${p.locality}`.toLowerCase()))); // drops ones an admin hid
  });
  if (!places.length && q.trim().length >= 3) {
    // Nothing in our list: wait briefly for the map search
    try {
      places = (await Promise.race([fromMap(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3500))])).slice(0, 8);
    } catch (e) {
      if (e.message !== 'slow') console.error('Map search failed:', e.message);
    }
  } else if (places.length < 3 && q.trim().length >= 4 && !mapBusy) {
    // A few matches: answer now, and quietly look on the map so the next search has more
    mapBusy = true;
    fromMap().catch(() => {}).finally(() => { mapBusy = false; });
  }
  res.set('Cache-Control', 'private, max-age=300').json({ places });
});

// "Which city is it in?" when adding a missing area
app.get('/api/areas/cities', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300').json({ cities: await listCities(), states: STATES });
});

// Add an area that isn't listed (anyone joining or editing their profile). It's offered to everyone after.
app.post('/api/areas', async (req, res) => {
  if (limited(`areas:${req.ip}`, 15, 60 * 60e3)) fail(429, 'You have added a lot of areas. Please try again later.');
  try {
    res.json({ place: await addArea(req.body || {}, req.session.userId || null) });
  } catch (e) { fail(e.status || 400, e.message); }
});

// ---------- local search pages ----------
app.get('/api/landing', async (req, res) => {
  const d = await landingData(parseLandingPath(String(req.query.path || '')));
  if (!d) fail(404, 'Nothing here yet');
  res.json(d);
});
app.get('/api/landing/popular', async (req, res) => {
  const pages = (await allLandingPages()).filter((p) => p.city && !p.locality).slice(0, 18);
  res.set('Cache-Control', 'public, max-age=300').json({ pages });
});

// ---------- practices (categories) ----------
// Add a practice that isn't listed (or get the existing one with that name). Logged-in members only.
app.post('/api/categories', auth, async (req, res) => {
  if (limited(`newcat:${req.uid}`, 20, 60 * 60e3)) fail(429, 'You have added a lot of practices. Please try again later.');
  try {
    res.json(await getOrCreateCategory(req.body?.name, req.uid));
  } catch (e) { fail(e.status || 400, e.message); }
});

// Suggestions while someone types a practice, and whether it already exists.
app.get('/api/categories/suggest', async (req, res) => {
  if (limited(`cat:${req.ip}`, 120, 60e3)) fail(429, 'Too many requests. Please wait a moment.');
  const q = String(req.query.q || '').slice(0, 60);
  res.json({ suggestions: await suggestCategories(q), exact: await findCategory(q) });
});

// ---------- page names (bookmyhour.in/<handle>) ----------
// A unique index protects against two people saving the same name at the same moment.
/** One account per mobile number. */
async function phoneFree(phone, exceptId = 0) {
  if (await one('SELECT 1 FROM users WHERE phone = ? AND id <> ?', phone, exceptId)) fail(409, PHONE_TAKEN);
}
const PHONE_TAKEN = 'This mobile number is already used by another account. Try logging in with it, or use a different number.';
// Two sign-ups with the same number at the same moment: the database key stops the second one.
const dupPhone = (e) => {
  if (/duplicate|unique/i.test(e?.message || '') && /phone/i.test(e?.message || '')) fail(409, PHONE_TAKEN);
  throw e;
};

const dupHandle = (e) => {
  if (/duplicate|unique/i.test(e?.message || '') && /handle/i.test(e?.message || '')) fail(409, 'That page name was just taken. Please choose another.');
  throw e;
};

// Is this name free? ?h=priya-yoga. With ?name=Priya Sharma and no h, suggests a free one.
app.get('/api/handles/check', async (req, res) => {
  if (limited(`handle:${req.ip}`, 120, 60e3)) fail(429, 'Too many checks. Please wait a moment.');
  const h = String(req.query.h || '');
  if (!h.trim()) return res.json({ suggestion: await suggestFromName(String(req.query.name || '').slice(0, 60), String(req.query.locality || '').slice(0, 60)) });
  res.json(await checkHandle(h.slice(0, 60), req.session.userId || null));
});

app.put('/api/me/handle', auth, async (req, res) => {
  const raw = typeof req.body?.handle === 'string' ? req.body.handle : '';
  if (!raw.trim()) {
    await run('UPDATE users SET handle = NULL WHERE id = ?', req.uid);
    return res.json({ user: await getMe(req.uid) });
  }
  const c = await checkHandle(raw, req.uid);
  if (!c.available) fail(409, c.reason);
  await run('UPDATE users SET handle = ? WHERE id = ?', c.handle, req.uid).catch(dupHandle);
  res.json({ user: await getMe(req.uid) });
});

app.get('/api/members/by-handle/:handle', async (req, res) => {
  const u = await one('SELECT id, approval, visibility, society_id, society_status FROM users WHERE handle = ?', String(req.params.handle).toLowerCase());
  if (!u || !canSee(await viewerOf(req.session.userId, getMe), u)) fail(404, 'No one has that page name');
  res.json({ id: u.id });
});

// ---------- members ----------
const RATING_COLS = `
  (SELECT ROUND(AVG(rating), 1) FROM reviews WHERE provider_id = users.id) AS rating,
  (SELECT COUNT(*) FROM reviews WHERE provider_id = users.id) AS review_count`;

app.get('/api/members', async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  const category = String(req.query.category || '');
  const city = String(req.query.city || '').toLowerCase();
  const mode = String(req.query.mode || '');
  const type = String(req.query.type || 'all');

  const viewer = await viewerOf(req.session.userId, getMe);
  const [vis, visArg] = visibleTo(viewer);
  // A society page: only its approved residents, and only for them (and site admins)
  const sid = Number(req.query.society) || 0;
  if (sid && !viewer.isAdmin && Number(viewer.societyId) !== sid) fail(403, 'Only residents of this society can see its members');
  const users = (await all(`SELECT ${USER_COLS}, ${RATING_COLS} FROM users WHERE email <> ? AND ${vis}${sid ? " AND society_id = ? AND society_status = 'approved'" : ''} ORDER BY created_at DESC`,
    SUPERADMIN_EMAIL, visArg, ...(sid ? [sid] : []))).map(shapeUser);
  const skillsByUser = new Map();
  for (const s of await all('SELECT id, user_id, category, title, price, duration, mode FROM skills WHERE active = 1 ORDER BY price')) {
    if (!skillsByUser.has(s.user_id)) skillsByUser.set(s.user_id, []);
    skillsByUser.get(s.user_id).push(s);
  }
  const catName = Object.fromEntries((await listCategories()).map((c) => [c.id, c.name.toLowerCase()]));

  let list = users.map(({ bio, ...u }) => ({ ...u, skills: skillsByUser.get(u.id) || [] }));

  if (type === 'providers') list = list.filter((u) => u.skills.length);
  if (type === 'learners') list = list.filter((u) => !u.skills.length);
  if (category) list = list.filter((u) => u.skills.some((s) => s.category === category) || u.interests.includes(category));
  if (city) list = list.filter((u) => u.city.toLowerCase() === city);
  if (mode === 'online' || mode === 'in_person') {
    list = list.filter((u) => u.skills.some((s) => s.mode === mode || s.mode === 'both'));
  }
  if (q) {
    list = list.filter((u) => [
      u.name, u.tagline, u.city, u.locality, u.languages,
      ...u.skills.flatMap((s) => [s.title, catName[s.category]]),
      ...u.interests.map((i) => catName[i]),
    ].join(' ').toLowerCase().includes(q));
  }

  list.sort((a, b) =>
    (b.skills.length > 0) - (a.skills.length > 0) ||
    (b.rating || 0) - (a.rating || 0) ||
    b.review_count - a.review_count ||
    b.id - a.id);

  res.json({ members: list, total: users.length });
});

// A few recent 5-star reviews with text, for the home page.
app.get('/api/reviews/featured', async (req, res) => {
  const reviews = await all(`
    SELECT r.text, r.rating, c.name AS client_name, c.city AS client_city, c.photo AS client_photo, c.avatar_hue AS client_hue,
           p.id AS provider_id, p.name AS provider_name, s.category
    FROM reviews r
    JOIN users c ON c.id = r.client_id JOIN users p ON p.id = r.provider_id
    JOIN bookings b ON b.id = r.booking_id JOIN skills s ON s.id = b.skill_id
    WHERE r.rating = 5 AND length(r.text) > 20 AND p.visibility = 'public' AND c.visibility = 'public' AND p.approval = 'approved'
    ORDER BY r.created_at DESC LIMIT 12`);
  // One review per practitioner and no repeated wording, up to three.
  const seen = new Set();
  const fresh = (r) => !seen.has(`p${r.provider_id}`) && !seen.has(`t${r.text}`) && seen.add(`p${r.provider_id}`).add(`t${r.text}`);
  res.json({ reviews: reviews.filter(fresh).slice(0, 3) });
});

app.get('/api/members/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const row = await one(`SELECT ${USER_COLS}, ${RATING_COLS}, approval, visibility, society_id, society_status FROM users WHERE id = ? AND email <> ?`, id, SUPERADMIN_EMAIL);
  // Waiting for approval, or only for their society: hidden from everyone else
  const viewer = await viewerOf(req.session.userId, getMe);
  if (!row || !canSee(viewer, row)) fail(404, 'Member not found');
  const { visibility: vis, society_id: socId, society_status: socStatus, ...rest } = row;
  const u = shapeUser(rest);
  // Neighbours see which society they share
  if (socId && socStatus === 'approved' && (Number(viewer.societyId) === Number(socId) || viewer.isAdmin)) {
    u.society = await one('SELECT name, slug FROM societies WHERE id = ?', socId);
    u.society_only = vis === 'society';
  }
  u.skills = await all('SELECT id, category, title, description, price, duration, mode FROM skills WHERE user_id = ? AND active = 1 ORDER BY price', id);
  u.availability = await all('SELECT weekday, start_hour, end_hour FROM availability WHERE user_id = ? ORDER BY weekday, start_hour', id);
  u.reviews = await all(`
    SELECT r.rating, r.text, r.created_at, c.id AS client_id, c.name AS client_name, c.photo AS client_photo, s.title AS skill_title
    FROM reviews r JOIN users c ON c.id = r.client_id JOIN bookings b ON b.id = r.booking_id JOIN skills s ON s.id = b.skill_id
    WHERE r.provider_id = ? ORDER BY r.created_at DESC LIMIT 30`, id);
  u.sessions_done = (await one("SELECT COUNT(*) AS n FROM bookings WHERE provider_id = ? AND status = 'confirmed' AND date < ?", id, todayStr())).n;
  const vid = req.session.userId;
  // Points: shown to everyone if they allow it; always to themselves
  u.points = (u.show_points || vid === id) ? await pointsFor(id) : null;
  u.can_message = !!vid && vid !== id && await canMessage(vid, id);
  // Link to their local search page, e.g. "More yoga teachers in Bengaluru"
  if (u.skills.length) {
    const info = practiceInfo(u.skills[0].category, await listCategories());
    u.more = { label: `More ${info.plural.toLowerCase()}${u.city ? ` in ${u.city}` : ''}`, href: landingPath({ category: u.skills[0].category, city: u.city || null }) };
  }
  res.json({ member: u });
});

async function computeSlots(providerId, date, duration) {
  const today = todayStr();
  if (date < today || date > addDays(today, BOOKING_WINDOW_DAYS)) return [];
  const ranges = await all('SELECT start_hour, end_hour FROM availability WHERE user_id = ? AND weekday = ?', providerId, weekdayOf(date));
  const busy = [
    ...await all("SELECT start_min, end_min FROM bookings WHERE provider_id = ? AND date = ? AND status IN ('pending', 'confirmed')", providerId, date),
  ];
  const earliest = date === today ? nowMin() + MIN_NOTICE_MIN : -1;
  const seen = new Map();
  for (const r of ranges) {
    for (let s = r.start_hour * 60; s + duration <= r.end_hour * 60; s += 60) {
      if (s < earliest || seen.has(s)) continue;
      const e = s + duration;
      seen.set(s, { start: s, label: fmtMin(s), free: !busy.some((b) => s < b.end_min && e > b.start_min) });
    }
  }
  return [...seen.values()].sort((a, b) => a.start - b.start);
}

app.get('/api/members/:id/slots', async (req, res) => {
  const id = idParam(req.params.id);
  const date = String(req.query.date || '');
  if (!isValidDate(date)) fail(400, 'Invalid date');
  if (!canSee(await viewerOf(req.session.userId, getMe), await one('SELECT id, approval, visibility, society_id, society_status FROM users WHERE id = ?', id))) fail(404, 'Member not found');
  const skill = await one('SELECT duration FROM skills WHERE id = ? AND user_id = ? AND active = 1', Number(req.query.skillId), id);
  if (!skill) fail(404, 'Skill not found');
  res.json({ slots: await computeSlots(id, date, skill.duration) });
});

// ---------- points ----------
app.get('/api/me/points', auth, async (req, res) => {
  res.json({ ...(await pointsFor(req.uid, { history: 10 })), rule: { per30: POINTS_PER_30_MIN }, levels: LEVELS });
});

// ---------- my profile ----------
// The time zone they see times in ('' or Asia/Kolkata = India time). Chosen from the top bar.
app.put('/api/me/timezone', auth, async (req, res) => {
  const raw = String(req.body?.timezone ?? '').trim();
  const timezone = cleanTz(raw);
  if (raw && !timezone) fail(400, 'Unknown time zone');
  await run('UPDATE users SET timezone = ? WHERE id = ?', timezone, req.uid);
  res.json({ ok: true, timezone });
});

app.put('/api/me', auth, async (req, res) => {
  const b = req.body || {};
  const name = text(b.name, 60, { required: true, label: 'Name' });
  const tagline = text(b.tagline, 120, { label: 'Tagline' });
  const bio = text(b.bio, 1500, { label: 'About you' });
  const languages = text(b.languages, 100, { label: 'Languages' });
  const ids = await categoryIds();
  const interests = (Array.isArray(b.interests) ? b.interests : []).filter((i) => ids.includes(i));
  const hue = b.avatar_hue === undefined ? (await getUser(req.uid)).avatar_hue : int(b.avatar_hue, 0, 359, 'Avatar colour');
  await run(`UPDATE users SET name = ?, tagline = ?, bio = ?, languages = ?, interests = ?, avatar_hue = ?, is_provider = ? WHERE id = ?`,
    name, tagline, bio, languages, [...new Set(interests)].join(','), hue, b.is_provider ? 1 : 0, req.uid);
  if (typeof b.show_points === 'boolean') await run('UPDATE users SET show_points = ? WHERE id = ?', b.show_points ? 1 : 0, req.uid);
  if (typeof b.phone === 'string') {
    const phone = normalisePhone(b.phone);
    if (!phone) fail(400, b.phone.trim() ? PHONE_HELP : 'Please enter your mobile number');
    await phoneFree(phone, req.uid);
    await run('UPDATE users SET phone = ? WHERE id = ?', phone, req.uid).catch(dupPhone);
  }
  // Location only changes when they picked a new place (or cleared it)
  if ('place' in b) {
    const place = readPlace(b);
    await run('UPDATE users SET city = ?, locality = ?, lat = ?, lng = ? WHERE id = ?',
      place?.city || '', place?.locality || '', place?.lat ?? null, place?.lng ?? null, req.uid);
  }
  res.json({ user: await getMe(req.uid) });
});

// ---------- profile photo ----------
// The browser crops and re-encodes the photo to a square JPEG before upload,
// so the server only accepts JPEG and checks its signature bytes.
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

function removePhotoFile(url) {
  if (typeof url === 'string' && url.startsWith('/uploads/')) {
    fs.rm(path.join(uploadDir, path.basename(url)), { force: true }, () => {});
  }
}

/** Save a cropped JPEG (data URL) as someone's profile photo, replacing the old file. */
async function savePhoto(userId, image) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(String(image || ''));
  if (!m) fail(400, 'Please choose a JPG, PNG or WebP photo');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_PHOTO_BYTES) fail(413, 'That photo is too large. Please try a smaller one.');
  if (buf.length < 200 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) fail(400, "That doesn't look like a valid photo");

  const name = `u${userId}-${crypto.randomBytes(8).toString('hex')}.jpg`;
  fs.writeFileSync(path.join(uploadDir, name), buf);
  const old = (await one('SELECT photo FROM users WHERE id = ?', userId)).photo;
  await run('UPDATE users SET photo = ? WHERE id = ?', `/uploads/${name}`, userId);
  removePhotoFile(old);
}
async function clearPhoto(userId) {
  const old = (await one('SELECT photo FROM users WHERE id = ?', userId)).photo;
  await run("UPDATE users SET photo = '' WHERE id = ?", userId);
  removePhotoFile(old);
}

app.post(PHOTO_PATH, auth, express.json({ limit: '3mb' }), async (req, res) => {
  await savePhoto(req.uid, req.body?.image);
  res.json({ user: await getMe(req.uid) });
});

app.delete(PHOTO_PATH, auth, async (req, res) => {
  await clearPhoto(req.uid);
  res.json({ user: await getMe(req.uid) });
});

async function readSkill(b = {}, userId = null) {
  let category = String(b.category || '');
  // A practice that isn't listed yet: find it, or add it so everyone can use it from now on
  if (typeof b.newCategory === 'string' && b.newCategory.trim()) {
    try { category = (await getOrCreateCategory(b.newCategory, userId)).category.id; } catch (e) { fail(e.status || 400, e.message); }
  }
  if (!(await categoryIds()).includes(category)) fail(400, 'Please choose a practice');
  const mode = String(b.mode || '');
  if (!MODES.includes(mode)) fail(400, 'Please choose how you offer this session');
  const duration = Number(b.duration);
  if (!DURATIONS.includes(duration)) fail(400, 'Please choose a session length');
  return {
    category, mode, duration,
    title: text(b.title, 80, { required: true, label: 'Title' }),
    description: text(b.description, 600, { label: 'Description' }),
    price: int(b.price, 0, 100000, 'Price'),
  };
}

app.get('/api/me/skills', auth, async (req, res) => {
  res.json({ skills: await all('SELECT * FROM skills WHERE user_id = ? AND active = 1 ORDER BY id', req.uid) });
});

app.post('/api/me/skills', auth, async (req, res) => {
  const s = await readSkill(req.body, req.uid);
  if ((await one('SELECT COUNT(*) AS n FROM skills WHERE user_id = ? AND active = 1', req.uid)).n >= 12) fail(400, 'You can list up to 12 skills');
  const r = await run('INSERT INTO skills (user_id, category, title, description, price, duration, mode) VALUES (?, ?, ?, ?, ?, ?, ?)',
    req.uid, s.category, s.title, s.description, s.price, s.duration, s.mode);
  await run('UPDATE users SET is_provider = 1 WHERE id = ?', req.uid);
  res.status(201).json({ skill: await one('SELECT * FROM skills WHERE id = ?', r.insertId) });
});

app.put('/api/me/skills/:id', auth, async (req, res) => {
  const id = idParam(req.params.id);
  if (!await one('SELECT 1 FROM skills WHERE id = ? AND user_id = ? AND active = 1', id, req.uid)) fail(404, 'Skill not found');
  const s = await readSkill(req.body, req.uid);
  await run('UPDATE skills SET category = ?, title = ?, description = ?, price = ?, duration = ?, mode = ? WHERE id = ?',
    s.category, s.title, s.description, s.price, s.duration, s.mode, id);
  res.json({ skill: await one('SELECT * FROM skills WHERE id = ?', id) });
});

app.delete('/api/me/skills/:id', auth, async (req, res) => {
  const id = idParam(req.params.id);
  const r = await run('UPDATE skills SET active = 0 WHERE id = ? AND user_id = ?', id, req.uid);
  if (!r.changes) fail(404, 'Skill not found');
  res.json({ ok: true });
});

app.put('/api/me/availability', auth, async (req, res) => {
  const slots = Array.isArray(req.body?.slots) ? req.body.slots : fail(400, 'Invalid availability');
  if (slots.length > 28) fail(400, 'Too many time ranges');
  const clean = slots.map((s) => {
    const weekday = int(s.weekday, 0, 6, 'Day');
    const start = int(s.start_hour, 0, 23, 'Start hour');
    const end = int(s.end_hour, 1, 24, 'End hour');
    if (end <= start) fail(400, 'End time must be after start time');
    return [weekday, start, end];
  });
  await tx(async ({ run }) => {
    await run('DELETE FROM availability WHERE user_id = ?', req.uid);
    for (const [w, s, e] of clean) await run('INSERT INTO availability (user_id, weekday, start_hour, end_hour) VALUES (?, ?, ?, ?)', req.uid, w, s, e);
  });
  res.json({ availability: await all('SELECT weekday, start_hour, end_hour FROM availability WHERE user_id = ? ORDER BY weekday, start_hour', req.uid) });
});

// ---------- bookings ----------
const MODE_LABEL = { online: 'Online', in_person: 'In person' };

const shapeBooking = (b, viewerId) => {
  const { provider_email, client_email, provider_tz, client_tz, meet_event_id, ...rest } = b; // never send other people's email addresses or zones
  return { ...rest, past: isPast(b.date, b.end_min), cal: calLinks(b, viewerId, APP_URL) };
};

const BOOKING_EMAIL = {
  pending: {
    provider: (b) => [`New booking request: ${b.skill_title}`, `${b.client_name} would like to book you`, 'Please accept or decline it on BookMyHour. Until then it is pencilled into your calendar as a request.', 'Review the request'],
    client: (b) => [`Request sent: ${b.skill_title}`, `Your request to ${b.provider_name} is in`, "We've pencilled it into your calendar. You'll hear from us as soon as they accept.", 'See my bookings'],
  },
  confirmed: {
    provider: (b) => [`Confirmed: ${b.skill_title} with ${b.client_name}`, "It's booked", 'The session is confirmed and blocked in your calendar.', 'See my bookings'],
    client: (b) => [`Confirmed: ${b.skill_title} with ${b.provider_name}`, "You're booked!", `${b.provider_name} accepted. The session is now confirmed in your calendar.`, 'See my bookings'],
  },
  declined: {
    client: (b) => [`Not available: ${b.skill_title}`, 'That time did not work out', `${b.provider_name} couldn't take this booking, so we've removed it from your calendar. Pick another time that suits you.`, 'Find another time'],
  },
  cancelled: {
    provider: (b) => [`Cancelled: ${b.skill_title}`, 'A session was cancelled', 'This session was cancelled and removed from your calendar.', 'See my bookings'],
    client: (b) => [`Cancelled: ${b.skill_title}`, 'A session was cancelled', 'This session was cancelled and removed from your calendar.', 'See my bookings'],
  },
};

/**
 * After bookings are made or change: email both people once, with a calendar invite holding
 * every session (one or a whole recurring series), and refresh nothing else.
 */
function bookingChanged(idOrIds) {
  const ids = [].concat(idOrIds);
  (async () => {
    const list = (await Promise.all(ids.map((id) => bookingForCal(id)))).filter(Boolean);
    if (!list.length) return;
    const b = list[0];
    const invite = bookingInvite(b, APP_URL, fromAddress);
    if (list.length > 1) {
      // One invite with every session of the series
      invite.content = buildIcs(list, b.client_id, APP_URL, { method: invite.method, organizerEmail: fromAddress });
      invite.when = `${list.length} sessions, ${(REPEAT_LABEL[b.series_rule] || 'repeating').toLowerCase()}: ${list.map((x) => fmtDate(x.date)).join(', ')} at ${fmtMin(b.start_min)}`;
    }
    const templates = BOOKING_EMAIL[b.status] || {};
    for (const role of ['provider', 'client']) {
      const t = templates[role];
      if (!t) continue;
      const [subject, heading, intro, button] = t(b);
      sendMail({
        to: b[`${role}_email`], subject: list.length > 1 ? `${subject} (${list.length} sessions)` : subject, invite,
        ...layout({
          heading, button, url: `${APP_URL}/bookings`,
          intro: `${intro} ${b.skill_title}: ${invite.when} (India time), ${MODE_LABEL[b.mode].toLowerCase()}.${
            localWhen(b.date, b.start_min, b[`${role}_tz`]) ? ` In your time zone that's ${localWhen(b.date, b.start_min, b[`${role}_tz`])}${list.length > 1 ? ' for the first one' : ''}.` : ''}${
            b.meet_url && ['pending', 'confirmed'].includes(b.status) ? `\n\nJoin on Google Meet: ${b.meet_url}${list.length > 1 ? ' (first session; each session has its own link in Bookings and in the calendar invite)' : ''}` : ''}${
            role === 'provider' && b.status === 'pending' && aboutLines(b).length ? `\n\nFrom ${b.client_name}:\n${aboutLines(b).join('\n')}` : ''}`,
          outro: 'The calendar invite attached to this email keeps your calendar up to date.',
        }),
      }).catch(mailError);
    }
  })().catch((e) => console.error('Booking follow-up failed:', e.message));
}

// How often a booking repeats: one time, every week, or every 2 weeks (2 to 12 sessions)
const REPEAT_STEP = { weekly: 7, biweekly: 14 };
const REPEAT_LABEL = { weekly: 'Weekly', biweekly: 'Every 2 weeks' };
const MAX_SERIES = 12;

/** The dates of a series and whether each one is free at that time. */
async function seriesDates(providerId, firstDate, start, duration, repeat, count) {
  const step = REPEAT_STEP[repeat];
  const n = step ? Math.min(Math.max(Number(count) || 1, 2), MAX_SERIES) : 1;
  const out = [];
  for (let k = 0; k < n; k++) {
    const date = k ? addDays(firstDate, k * step) : firstDate;
    const slot = (await computeSlots(providerId, date, duration)).find((s) => s.start === start);
    out.push({
      date, label: fmtDate(date), free: !!slot?.free,
      reason: slot ? (slot.free ? '' : 'Already booked') : date > addDays(todayStr(), BOOKING_WINDOW_DAYS) ? 'Too far ahead' : 'Not working then',
    });
  }
  return out;
}

// Preview for the booking form: which dates of a repeating booking are free
app.get('/api/members/:id/series', async (req, res) => {
  const id = idParam(req.params.id);
  if (!canSee(await viewerOf(req.session.userId, getMe), await one('SELECT id, approval, visibility, society_id, society_status FROM users WHERE id = ?', id))) fail(404, 'Member not found');
  const skill = await one('SELECT duration FROM skills WHERE id = ? AND user_id = ? AND active = 1', Number(req.query.skillId), id);
  if (!skill) fail(404, 'Session not found');
  const date = String(req.query.date || '');
  if (!isValidDate(date)) fail(400, 'Invalid date');
  const repeat = REPEAT_STEP[req.query.repeat] ? String(req.query.repeat) : 'once';
  res.json({ dates: await seriesDates(id, date, Number(req.query.start), skill.duration, repeat, req.query.count) });
});

app.post('/api/bookings', auth, async (req, res) => {
  const b = req.body || {};
  const skill = await one('SELECT * FROM skills WHERE id = ? AND active = 1', Number(b.skillId));
  if (!skill) fail(404, 'This session is no longer available');
  if (skill.user_id === req.uid) fail(400, "You can't book your own session");
  if ((await one('SELECT approval FROM users WHERE id = ?', req.uid)).approval !== 'approved') fail(403, "Your account is waiting for approval. You can book sessions as soon as it's approved, usually within a day.");
  if (!canSee({ ...(await viewerOf(req.uid, getMe)), isAdmin: false }, await one('SELECT id, approval, visibility, society_id, society_status FROM users WHERE id = ?', skill.user_id))) fail(404, 'This session is no longer available');
  const date = String(b.date || '');
  if (!isValidDate(date)) fail(400, 'Please pick a date');
  const start = Number(b.start);
  let mode = skill.mode;
  if (mode === 'both') {
    mode = b.mode;
    if (mode !== 'online' && mode !== 'in_person') fail(400, 'Please choose online or in person');
  }
  const note = text(b.note, 500, { label: 'Note' });
  // For the host: what they'd like from it, a little about them, and (if they want) their LinkedIn
  const goal = text(b.goal, 300, { label: 'What you would like from the session' });
  const about = text(b.about, 300, { label: 'About you' });
  // Both are required, so the host knows who is coming and why
  if (goal.length < 5) fail(400, `Please tell ${(await one('SELECT name FROM users WHERE id = ?', skill.user_id))?.name.split(' ')[0] || 'them'} what you would like from this session`);
  if (about.length < 5) fail(400, 'Please write a line about yourself (your work, level or experience)');
  const linkedin = linkedinUrl(b.linkedin);
  const end = start + skill.duration;
  const repeat = REPEAT_STEP[b.repeat] ? String(b.repeat) : 'once';

  const dates = await seriesDates(skill.user_id, date, start, skill.duration, repeat, b.count);
  if (!dates[0].free) fail(dates[0].reason === 'Already booked' ? 409 : 400,
    dates[0].reason === 'Already booked' ? 'Someone just booked that slot. Please pick another time.' : 'That time is not available. Please pick another slot.');
  const wanted = dates.filter((d) => d.free).map((d) => d.date);
  const seriesId = repeat === 'once' ? null : crypto.randomBytes(6).toString('base64url');

  // Check again inside a transaction, so two people can't grab the same slot at the same moment.
  const { ids, skipped } = await tx(async (q) => {
    if (dialect === 'mysql') await q.one('SELECT id FROM users WHERE id = ? FOR UPDATE', skill.user_id); // one booking at a time per practitioner
    const made = [];
    const missed = [];
    for (const d of wanted) {
      const clash = await q.one(`SELECT id FROM bookings WHERE provider_id = ? AND date = ? AND status IN ('pending', 'confirmed')
                                AND start_min < ? AND end_min > ?`, skill.user_id, d, end, start);
      if (clash) {
        if (d === date) fail(409, 'Someone just booked that slot. Please pick another time.');
        missed.push(d);
        continue;
      }
      const r = await q.run(`INSERT INTO bookings (skill_id, provider_id, client_id, date, start_min, end_min, mode, price, note, series_id, series_rule, goal, about, linkedin)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        skill.id, skill.user_id, req.uid, d, start, end, mode, skill.price, note, seriesId, seriesId ? repeat : null, goal, about, linkedin);
      made.push(r.insertId);
    }
    return { ids: made, skipped: [...dates.filter((x) => !x.free).map((x) => x.date), ...missed] };
  });

  const meetUrl = mode === 'online' ? await addMeets(ids) : '';
  const howOften = seriesId
    ? `${REPEAT_LABEL[repeat]} × ${ids.length}, from ${fmtDate(date)} at ${fmtMin(start)}`
    : `${fmtDate(date)} at ${fmtMin(start)}`;
  await sendMessage(req.uid, skill.user_id,
    `Booking request: ${skill.title}\n${howOften} · ${skill.duration} min · ${MODE_LABEL[mode]} · ₹${skill.price.toLocaleString('en-IN')}${seriesId ? ' each' : ''}` +
    (meetUrl ? `\nGoogle Meet: ${meetUrl}${seriesId ? ' (first session; each has its own link in Bookings)' : ''}` : '') +
    aboutLines({ goal, about, linkedin, note }).map((l) => `\n${l}`).join(''), 'booking');
  io.to(`u${skill.user_id}`).emit('booking', { id: ids[0], type: 'new' });
  bookingChanged(ids); // one email (with every date in the calendar invite) for the whole series
  notifyBookingRequest({ ids, clientId: req.uid, skill, date, start, mode, note, howOften, goal, about, linkedin });

  const booking = await bookingForCal(ids[0]);
  res.status(201).json({
    booking: { ...shapeBooking(booking, req.uid) },
    series: seriesId ? { id: seriesId, repeat, count: ids.length, skipped: skipped.map((d) => ({ date: d, label: fmtDate(d) })) } : null,
  });
});

app.get('/api/bookings', auth, async (req, res) => {
  const rows = (await all(`
    SELECT b.*, s.title AS skill_title, s.category, s.duration,
           p.name AS provider_name, p.avatar_hue AS provider_hue, p.locality AS provider_locality, p.city AS provider_city,
           c.name AS client_name, c.avatar_hue AS client_hue,
           (SELECT rating FROM reviews r WHERE r.booking_id = b.id) AS my_rating
    FROM bookings b
    JOIN skills s ON s.id = b.skill_id
    JOIN users p ON p.id = b.provider_id
    JOIN users c ON c.id = b.client_id
    WHERE b.client_id = ? OR b.provider_id = ?
    ORDER BY b.date, b.start_min`, req.uid, req.uid))
    .map((b) => shapeBooking(b, req.uid));
  res.json({
    asClient: rows.filter((b) => b.client_id === req.uid),
    asProvider: rows.filter((b) => b.provider_id === req.uid),
  });
});

app.post('/api/bookings/:id/status', auth, async (req, res) => {
  const id = idParam(req.params.id);
  const status = String(req.body?.status || '');
  const bk = await one('SELECT b.*, s.title FROM bookings b JOIN skills s ON s.id = b.skill_id WHERE b.id = ?', id);
  if (!bk || (bk.provider_id !== req.uid && bk.client_id !== req.uid)) fail(404, 'Booking not found');
  const isProvider = bk.provider_id === req.uid;
  const canChange = (x) => !isPast(x.date, x.end_min) && (
    (isProvider && x.status === 'pending' && ['confirmed', 'declined'].includes(status)) ||
    (status === 'cancelled' && ['pending', 'confirmed'].includes(x.status)));
  if (!canChange(bk)) fail(400, 'This booking can no longer be changed');

  // "all": every upcoming session of the same recurring booking that can still be changed this way
  const targets = req.body?.all && bk.series_id
    ? (await all('SELECT * FROM bookings WHERE series_id = ? ORDER BY date, start_min', bk.series_id)).filter(canChange)
    : [bk];
  const changed = [];
  for (const t of targets) {
    // Only change it if nobody else changed it first (e.g. a cancel and an accept at the same moment)
    const upd = await run('UPDATE bookings SET status = ? WHERE id = ? AND status = ?', status, t.id, t.status);
    if (upd.changes) changed.push(t);
  }
  if (!changed.length) fail(409, 'This booking was just changed. Please refresh.');
  const other = isProvider ? bk.client_id : bk.provider_id;
  const first = changed[0];
  const when = changed.length > 1
    ? `${changed.length} sessions (${REPEAT_LABEL[bk.series_rule] || 'repeating'}) from ${fmtDate(first.date)} at ${fmtMin(first.start_min)}`
    : `${fmtDate(first.date)} at ${fmtMin(first.start_min)}`;
  const msg = {
    confirmed: `Booking confirmed: ${bk.title}, ${when}. See you then!${first.meet_url ? ` Join on Google Meet: ${first.meet_url}` : ''}`,
    declined: `Booking declined: ${bk.title}, ${when}. Feel free to pick another time.`,
    cancelled: `Booking cancelled: ${bk.title}, ${when}.`,
  }[status];
  await sendMessage(req.uid, other, msg, 'booking');
  for (const c of changed) io.to(`u${other}`).to(`u${req.uid}`).emit('booking', { id: c.id, type: status });
  bookingChanged(changed.map((c) => c.id));
  if (status !== 'confirmed') removeMeets(changed);
  res.json({ ok: true, changed: changed.length });
});

app.post('/api/bookings/:id/review', auth, async (req, res) => {
  const id = idParam(req.params.id);
  const bk = await one('SELECT * FROM bookings WHERE id = ? AND client_id = ?', id, req.uid);
  if (!bk) fail(404, 'Booking not found');
  if (bk.status !== 'confirmed' || !isPast(bk.date, bk.end_min)) fail(400, 'You can review a session after it has happened');
  if (await one('SELECT 1 FROM reviews WHERE booking_id = ?', id)) fail(409, 'You already reviewed this session');
  const rating = int(req.body?.rating, 1, 5, 'Rating');
  const reviewText = text(req.body?.text, 600, { label: 'Review' });
  await run('INSERT INTO reviews (booking_id, provider_id, client_id, rating, text) VALUES (?, ?, ?, ?, ?)', id, bk.provider_id, req.uid, rating, reviewText);
  res.status(201).json({ ok: true });
});

// ---------- "How was your session?" ----------
// About an hour after a confirmed session ends, email the member once, asking them to rate it.
// Each booking is claimed with an update first, so two copies of the app never both send it.
const REVIEW_ASK_AFTER_MIN = 60;
async function askForReviews() {
  const today = todayStr();
  const due = await all(`
    SELECT b.id, b.date, b.start_min, b.end_min, s.title, p.name AS provider_name, p.is_demo AS provider_demo,
           c.name AS client_name, c.email AS client_email, c.approval AS client_approval, c.email_opt_out AS client_opt_out
    FROM bookings b JOIN skills s ON s.id = b.skill_id JOIN users p ON p.id = b.provider_id JOIN users c ON c.id = b.client_id
    WHERE b.status = 'confirmed' AND b.review_asked = 0 AND b.date >= ? AND b.date <= ?
      AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = b.id)`, addDays(today, -3), today);
  for (const b of due) {
    if (!isPast(b.date, b.end_min + REVIEW_ASK_AFTER_MIN)) continue;
    if (!(await run('UPDATE bookings SET review_asked = 1 WHERE id = ? AND review_asked = 0', b.id)).changes) continue;
    if (Number(b.provider_demo) || b.client_approval !== 'approved' || Number(b.client_opt_out)) continue; // sample sessions, switched-off or unsubscribed members
    const first = b.provider_name.split(' ')[0];
    sendMail({
      to: b.client_email,
      subject: `How was your session with ${first}?`,
      ...layout({
        heading: `How was ${b.title}?`,
        intro: `Hi ${b.client_name.split(' ')[0]}, you had ${b.title} with ${b.provider_name} on ${fmtDate(b.date)} at ${fmtMin(b.start_min)}. A quick rating takes 10 seconds: it helps ${first}, and helps others choose.`,
        button: 'Rate it ★', url: `${APP_URL}/bookings?tab=mine&review=${b.id}`,
        outro: "Only you can rate this session, once. If it didn't happen, just ignore this email.",
      }),
    }).catch(mailError);
  }
}
setTimeout(() => askForReviews().catch((e) => console.error('Review emails:', e.message)), 60e3).unref();
setInterval(() => askForReviews().catch((e) => console.error('Review emails:', e.message)), 10 * 60e3).unref();

// ---------- calendar ----------
const feedUrls = (token) => {
  const https = `${APP_URL}/cal/${token}.ics`;
  return {
    feedUrl: https,
    webcalUrl: https.replace(/^https?:/, 'webcal:'),
    googleAddUrl: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(https.replace(/^https?:/, 'webcal:'))}`,
  };
};

app.get('/api/calendar', auth, async (req, res) => {
  const row = await calendarRow(req.uid);
  res.json({
    ...feedUrls(row.feed_token),
  });
});

app.post('/api/calendar/reset-feed', auth, async (req, res) => {
  await calendarRow(req.uid);
  await resetFeedToken(req.uid);
  res.json(feedUrls((await calendarRow(req.uid)).feed_token));
});

// One booking as an .ics file (Apple Calendar, Outlook, or any calendar app)
app.get('/api/bookings/:id/ics', auth, async (req, res) => {
  const b = await bookingForCal(idParam(req.params.id));
  if (!b || (b.provider_id !== req.uid && b.client_id !== req.uid)) fail(404, 'Booking not found');
  res.set('Content-Disposition', `attachment; filename="booking-${b.id}.ics"`)
    .type('text/calendar; charset=utf-8')
    .send(buildIcs([b], req.uid, APP_URL));
});

// Private subscribed feed: all of a member's bookings, kept up to date in their calendar app
app.get('/cal/:file', async (req, res) => {
  const token = String(req.params.file).replace(/.ics$/, '');
  if (limited(`feed:${req.ip}`, 120, 15 * 60e3)) return res.status(429).end();
  const owner = await userByFeedToken(token);
  if (!owner) return res.status(404).type('text/plain').send('Calendar not found. Get a new link from your BookMyHour profile.');
  const me = await one('SELECT name FROM users WHERE id = ?', owner.user_id);
  res.set({ 'Cache-Control': 'private, max-age=300', 'X-Robots-Tag': 'noindex' })
    .type('text/calendar; charset=utf-8')
    .send(buildIcs(await feedBookings(owner.user_id), owner.user_id, APP_URL, { name: `BookMyHour · ${me.name.split(' ')[0]}` }));
});

// ---------- messages ----------
// Members can message each other only once a booking between them has been accepted.
// (Booking updates such as "request sent" are still delivered as system messages.)
const canMessage = async (a, b) => !!(await one(
  `SELECT 1 AS ok FROM bookings WHERE status = 'confirmed'
     AND ((provider_id = ? AND client_id = ?) OR (provider_id = ? AND client_id = ?)) LIMIT 1`, a, b, b, a));

app.get('/api/conversations', auth, async (req, res) => {
  const rows = await all(`
    SELECT other_id, MAX(id) AS last_id FROM (
      SELECT id, CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other_id
      FROM messages WHERE from_id = ? OR to_id = ?
    ) AS t GROUP BY other_id ORDER BY last_id DESC`, req.uid, req.uid, req.uid);
  const conversations = (await Promise.all(rows.map(async (r) => {
    const u = await one('SELECT id, name, avatar_hue, photo, city, locality, tagline FROM users WHERE id = ?', r.other_id);
    if (!u) return null;
    return {
      user: u,
      last: await one('SELECT id, from_id, body, kind, created_at FROM messages WHERE id = ?', r.last_id),
      unread: (await one('SELECT COUNT(*) AS n FROM messages WHERE from_id = ? AND to_id = ? AND is_read = 0', r.other_id, req.uid)).n,
    };
  }))).filter(Boolean);
  res.json({ conversations });
});

app.get('/api/messages/:userId', auth, async (req, res) => {
  const other = idParam(req.params.userId);
  const user = await one('SELECT id, name, avatar_hue, photo, city, locality, tagline FROM users WHERE id = ?', other);
  if (!user) fail(404, 'Member not found');
  const messages = await all(`
    SELECT * FROM (
      SELECT * FROM messages
      WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)
      ORDER BY id DESC LIMIT 300
    ) AS t ORDER BY id`, req.uid, other, other, req.uid);
  await run('UPDATE messages SET is_read = 1 WHERE from_id = ? AND to_id = ? AND is_read = 0', other, req.uid);
  res.json({ user, messages, canMessage: await canMessage(req.uid, other) });
});

app.post('/api/messages/:userId/read', auth, async (req, res) => {
  const other = idParam(req.params.userId);
  await run('UPDATE messages SET is_read = 1 WHERE from_id = ? AND to_id = ? AND is_read = 0', other, req.uid);
  res.json({ ok: true });
});

app.post('/api/messages/:userId', auth, async (req, res) => {
  const other = idParam(req.params.userId);
  if (other === req.uid) fail(400, "You can't message yourself");
  if (!await one('SELECT 1 FROM users WHERE id = ?', other)) fail(404, 'Member not found');
  const body = text(req.body?.body, 2000, { required: true, label: 'Message' });
  if (!(await canMessage(req.uid, other))) fail(403, 'You can send messages once a booking between you has been accepted.');
  const message = await sendMessage(req.uid, other, body);
  notifyNewMessage(req.uid, other, body);
  res.status(201).json({ message });
});

// ---------- dev mailbox (local development only, localhost only) ----------
if (DEV_MAIL) {
  app.get('/dev/outbox', async (req, res) => {
    const ip = req.socket.remoteAddress || '';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) return res.status(404).end();
    const mails = readOutbox();
    const linkify = (t) => escHtml(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
    res.set('Cache-Control', 'no-store').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Dev mailbox · BookMyHour.in</title>
      <style>body{font:16px/1.5 Arial,sans-serif;margin:0;background:#f4f4f2;color:#0b0b0b}header{background:#0b0b0b;color:#fff;padding:16px 24px;border-bottom:4px solid #ff5a00}
      h1{margin:0;font-size:22px;text-transform:uppercase}main{max-width:760px;margin:0 auto;padding:20px}.m{background:#fff;border:1px solid #ddd;margin-bottom:14px;padding:16px}
      .m b{font-size:18px}.meta{color:#666;font-size:14px;margin:4px 0 10px}pre{white-space:pre-wrap;font:15px/1.5 Arial,sans-serif;margin:0}a{color:#c94400;word-break:break-all}</style>
      <header><h1>Dev mailbox</h1><div style="color:#aaa;font-size:14px">Emails the site would have sent. Only on this computer while SMTP isn't set up. Refresh to see new ones.</div></header>
      <main>${mails.length ? mails.map((m) => `<div class="m"><b>${escHtml(m.subject)}</b>
        <div class="meta">To ${escHtml(m.to)} · ${new Date(m.at).toLocaleString('en-IN')}${m.invite ? ' · 📅 calendar invite attached' : ''}</div><pre>${linkify(m.text)}</pre>${m.invite ? `<details><summary>invite.ics</summary><pre style="font:12px monospace">${escHtml(m.invite)}</pre></details>` : ''}</div>`).join('')
        : '<p>No emails yet. Try “Forgot password?” in the login box.</p>'}</main>`);
  });
}

// ---------- admin ----------
registerMeet(app, { fail, getMe, auth, APP_URL });
const engageHelpers = { fail, text, int, idParam, getMe, auth, sendMail, layout, APP_URL, mailError, SUPERADMIN_EMAIL, SECRET, alertEmails };
registerEngage(app, engageHelpers);
touchSeen = engageHelpers.touch;

registerSocieties(app, { fail, text, idParam, getMe, auth, sendMail, layout, APP_URL, mailError, limited, formatPhone, notifyCommitteeApproved, alertEmails, mailLog });

registerAdmin(app, {
  NO_PHONE, phoneFree, fail, text, int, idParam, getMe, sendResetEmail, endSessions, ADMIN_EMAILS, isAdminEmail, SUPERADMIN_EMAIL, mailError, io, bookingChanged, createToken, findToken, sendMail, layout, APP_URL, limited,
  mailStatus: () => ({ smtp: smtpEnabled, host: process.env.SMTP_HOST || '', port: Number(process.env.SMTP_PORT) || 587, user: process.env.SMTP_USER || '', from: fromAddress, adminEmails: alertEmails(), alertSource: ADMIN_EMAILS.length ? 'env' : savedAlertEmails.length ? 'saved' : 'none', savedAlertEmails, appUrl: APP_URL, approval: needsApproval(), startedAt: STARTED_AT.toISOString(), settings: settingNames() }), readMailLog, saveAlertEmails, parseEmails, savePhoto, clearPhoto, normalisePhone, PHONE_HELP });

// ---------- SEO: robots.txt, sitemap.xml and server-rendered page tags ----------
app.get('/robots.txt', async (req, res) => {
  res.type('text/plain').send(`User-agent: *
Allow: /
Disallow: /api/
Disallow: /auth/
Disallow: /cal/
Disallow: /admin
Disallow: /messages
Disallow: /bookings
Disallow: /profile
Disallow: /reset
Disallow: /verify

Sitemap: ${APP_URL}/sitemap.xml
`);
});

app.get('/sitemap.xml', async (req, res) => {
  const urls = [
    { loc: '/', priority: '1.0', freq: 'daily' },
    { loc: '/explore', priority: '0.9', freq: 'daily' },
    { loc: '/privacy', priority: '0.3', freq: 'monthly' },
    { loc: '/terms', priority: '0.3', freq: 'monthly' },
    // Local search pages (practice, practice + city, practice + city + area, city)
    ...(await allLandingPages()).map((pg) => ({ loc: pg.path, priority: pg.locality ? '0.6' : pg.city ? '0.8' : '0.7', freq: 'daily' })),
    ...(await all(`SELECT u.id, u.handle, u.photo, u.name, MAX(s.created_at) AS at FROM users u JOIN skills s ON s.user_id = u.id AND s.active = 1 WHERE u.${LIVE} AND u.visibility = 'public' GROUP BY u.id, u.handle, u.photo, u.name`))
      .map((u) => ({ loc: u.handle ? `/${u.handle}` : `/member/${u.id}`, image: u.photo, imageTitle: u.name, priority: '0.8', freq: 'weekly', lastmod: String(u.at || '').slice(0, 10) })),
  ];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => `  <url><loc>${escHtml(APP_URL + u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<changefreq>${u.freq}</changefreq><priority>${u.priority}</priority>${u.image && /^\/uploads\/[\w-]+\.jpg$/.test(u.image) ? `<image:image><image:loc>${escHtml(APP_URL + u.image)}</image:loc><image:title>${escHtml(u.imageTitle || '')}</image:title></image:image>` : ''}</url>`).join('\n')}
</urlset>
`);
});

const INDEX_HTML = fs.readFileSync(path.join(import.meta.dirname, 'public', 'index.html'), 'utf8');
// Search Console / Bing ownership tags, if set (an alternative to the DNS check)
const VERIFY_TAGS = [
  process.env.GOOGLE_SITE_VERIFICATION && `
  <meta name="google-site-verification" content="${escHtml(process.env.GOOGLE_SITE_VERIFICATION)}">`,
  process.env.BING_SITE_VERIFICATION && `
  <meta name="msvalidate.01" content="${escHtml(process.env.BING_SITE_VERIFICATION)}">`,
].filter(Boolean).join('');
const OG_IMAGE = fs.existsSync(path.join(import.meta.dirname, 'public', 'img', 'og-image.png')); // add a 1200x630 image here for link previews
const SITE_TITLE = 'BookMyHour.in · Book trainers, mentors, healers, readers and teachers';
const SITE_DESC = 'Find personal trainers, mentors, yoga teachers, tarot readers, sound healers and more near you. View profiles, book an hour and chat directly.';
const PAGE_ROUTES = [/^\/$/, /^\/admin$/, /^\/privacy$/, /^\/terms$/, /^\/explore$/, /^\/member\/\d+$/, /^\/messages(\/\d+)?$/, /^\/bookings$/, /^\/profile$/, /^\/reset$/, /^\/verify$/,
  /^\/[a-z0-9-]{3,40}(\/[a-z0-9-]+){1,3}$/, // local search pages: /yoga-classes/bengaluru, /practice/pottery/bengaluru/hennur
  /^\/[a-z0-9-]{3,30}$/]; // last: someone's page name or a practice page (an unknown name gives a 404)

/** Title, description, canonical address and readable fallback content for a page. */
// ---------- search-engine content for each page ----------
const abs = (u) => (String(u).startsWith('http') ? u : `${APP_URL}${u}`);
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const crumbsLd = (crumbs) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: abs(c.href) })),
});
const crumbsHtml = (crumbs) => `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map((c, i) => (i < crumbs.length - 1
  ? `<a href="${escHtml(c.href)}">${escHtml(c.name)}</a>` : `<span aria-current="page">${escHtml(c.name)}</span>`)).join(' › ')}</nav>`;
const faqLd = (faq) => ({
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
});

/** A member's profile: full text for search engines and structured data about their sessions. */
async function memberSeo(u) {
  const pageUrl = u.handle ? `/${u.handle}` : `/member/${u.id}`;
  const skills = await all('SELECT category, title, description, price, duration, mode FROM skills WHERE user_id = ? AND active = 1 ORDER BY price', u.id);
  const reviews = await all(`SELECT r.rating, r.text, r.created_at, c.name AS client_name FROM reviews r JOIN users c ON c.id = r.client_id
    WHERE r.provider_id = ? AND r.text <> '' ORDER BY r.created_at DESC LIMIT 5`, u.id);
  const stats = await one('SELECT ROUND(AVG(rating), 1) AS avg, COUNT(*) AS n FROM reviews WHERE provider_id = ?', u.id);
  const cats = await listCategories();
  const where = [u.locality, u.city].filter(Boolean).join(', ');
  const what = skills.slice(0, 2).map((s) => s.title).join(', ');
  const main = skills[0] ? practiceInfo(skills[0].category, cats) : null;
  const mode = { online: 'Online', in_person: 'In person', both: 'Online or in person' };
  const crumbs = [{ name: 'Home', href: '/' }];
  if (main) {
    crumbs.push({ name: main.plural, href: landingPath({ category: skills[0].category }) });
    if (u.city) crumbs.push({ name: `${main.plural} in ${u.city}`, href: landingPath({ category: skills[0].category, city: u.city }) });
  }
  crumbs.push({ name: u.name, href: pageUrl });
  const prices = skills.map((s) => s.price);
  const desc = skills.length
    ? `${u.name}${where ? `, ${where}` : ''}: ${skills.map((s) => s.title).slice(0, 3).join(', ')}. From ${rupees(Math.min(...prices))} a session.${Number(stats.n) ? ` Rated ${stats.avg}/5 from ${stats.n} review${Number(stats.n) === 1 ? '' : 's'}.` : ''} Book on BookMyHour.in.`
    : (u.tagline || `${u.name}${where ? ` from ${where}` : ''} on BookMyHour.in.`);
  const bodyHtml = `${crumbsHtml(crumbs)}
    ${u.tagline ? `<p class="lead">${escHtml(u.tagline)}</p>` : ''}
    <p>${[where && `📍 ${escHtml(where)}`, u.languages && `Speaks ${escHtml(u.languages)}`].filter(Boolean).join(' · ')}</p>
    ${u.bio ? `<h2>About ${escHtml(u.name.split(' ')[0])}</h2><p>${escHtml(u.bio)}</p>` : ''}
    ${skills.length ? `<h2>Sessions</h2><ul>${skills.map((s) => `<li><b>${escHtml(s.title)}</b> · ${s.duration} min · ${mode[s.mode] || ''} · ${rupees(s.price)}${s.description ? `<br>${escHtml(s.description)}` : ''}</li>`).join('')}</ul>` : ''}
    ${reviews.length ? `<h2>Reviews${Number(stats.n) ? ` (${stats.avg}/5 from ${stats.n})` : ''}</h2><ul>${reviews.map((r) => `<li>${'★'.repeat(r.rating)} “${escHtml(r.text)}” — ${escHtml(r.client_name.split(' ')[0])}</li>`).join('')}</ul>` : ''}
    ${main ? `<p>See more <a href="${landingPath({ category: skills[0].category, city: u.city })}">${escHtml(main.plural.toLowerCase())}${u.city ? ` in ${escHtml(u.city)}` : ''}</a>.</p>` : ''}`;
  const person = {
    '@context': 'https://schema.org', '@type': 'Person', name: u.name, url: abs(pageUrl),
    ...(u.tagline && { description: u.tagline }),
    ...(/^\/uploads\/[\w-]+\.jpg$/.test(u.photo || '') && { image: abs(u.photo) }),
    ...(u.city && { address: { '@type': 'PostalAddress', addressLocality: u.locality || u.city, addressRegion: u.city, addressCountry: 'IN' } }),
    ...(u.languages && { knowsLanguage: u.languages.split(',').map((x) => x.trim()).filter(Boolean) }),
    ...(skills.length && {
      knowsAbout: [...new Set(skills.map((s) => practiceInfo(s.category, cats).search))],
      makesOffer: skills.map((s) => ({
        '@type': 'Offer', price: s.price, priceCurrency: 'INR', availability: 'https://schema.org/InStock', url: abs(pageUrl),
        itemOffered: {
          '@type': 'Service', name: s.title, ...(s.description && { description: s.description }),
          serviceType: practiceInfo(s.category, cats).search, ...(u.city && { areaServed: { '@type': 'City', name: u.city } }),
        },
      })),
    }),
  };
  return {
    title: `${u.name}${what ? ` · ${what}` : ''}${u.city ? ` in ${u.city}` : ''} · BookMyHour.in`,
    desc: desc.replace(/\s+/g, ' ').slice(0, 158),
    canonical: pageUrl,
    h1: u.name,
    bodyHtml,
    bodyClass: 'legal seo-page',
    image: person.image,
    ogType: 'profile',
    noindex: !skills.length, // people who don't offer sessions are kept out of search results
    jsonLd: [person, crumbsLd(crumbs)],
  };
}

/** "Yoga teachers in Bengaluru": list, FAQ and links, for search engines. */
async function landingSeo(d) {
  const bodyHtml = `${crumbsHtml(d.crumbs)}
    <p class="lead">${escHtml(d.intro)}</p>
    ${d.members.length ? `<ol class="seo-list">${d.members.map((m) => `<li><a href="${escHtml(m.url)}"><b>${escHtml(m.name)}</b></a>${m.locality || m.city ? ` · ${escHtml([m.locality, m.city].filter(Boolean).join(', '))}` : ''} · ${escHtml(m.titles.slice(0, 2).join(', '))} · from ${rupees(m.from)}${m.review_count ? ` · ★ ${m.rating} (${m.review_count})` : ''}</li>`).join('')}</ol>` : ''}
    ${d.faq.length ? `<h2>Frequently asked questions</h2>${d.faq.map((f) => `<h3>${escHtml(f.q)}</h3><p>${escHtml(f.a)}</p>`).join('')}` : ''}
    ${d.related.length ? `<h2>Related searches</h2><ul>${d.related.map((r) => `<li><a href="${escHtml(r.href)}">${escHtml(r.label)}</a> (${r.count})</li>`).join('')}</ul>` : ''}`;
  const jsonLd = [crumbsLd(d.crumbs)];
  if (d.members.length) {
    jsonLd.push({
      '@context': 'https://schema.org', '@type': 'ItemList', name: d.h1,
      itemListElement: d.members.slice(0, 50).map((m, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(m.url), name: m.name })),
    });
  }
  if (d.faq.length) jsonLd.push(faqLd(d.faq));
  return { title: d.title, desc: d.desc, canonical: d.path, h1: d.h1, bodyHtml, bodyClass: 'legal seo-page', noindex: !d.count, jsonLd };
}

/** The home page: what the site is, popular searches, and the site's own structured data. */
async function homeSeo() {
  const pages = (await allLandingPages()).filter((pg) => pg.city && !pg.locality).slice(0, 24);
  const popular = pages.length ? `<h2>Popular searches</h2><ul class="seo-links">${pages.map((pg) => `<li><a href="${escHtml(pg.path)}">${escHtml(pg.label)}</a></li>`).join('')}</ul>` : '';
  return {
    title: SITE_TITLE, desc: SITE_DESC, canonical: '/',
    h1: 'BookMyHour.in: book an hour with trainers, mentors, healers, readers and teachers',
    bodyHtml: ABOUT_HTML + popular, bodyClass: 'about-app',
    jsonLd: [
      {
        '@context': 'https://schema.org', '@type': 'Organization', name: 'BookMyHour.in', url: `${APP_URL}/`,
        logo: `${APP_URL}/img/logo-mark.svg`, email: 'hello@bookmyhour.in', areaServed: 'IN',
        description: SITE_DESC,
      },
      {
        '@context': 'https://schema.org', '@type': 'WebSite', name: 'BookMyHour.in', url: `${APP_URL}/`, inLanguage: 'en-IN',
        potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${APP_URL}/explore?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
      },
    ],
  };
}

async function pageSeo(p, query) {
  // Local search pages first: /yoga-classes, /yoga-classes/bengaluru, /city/bengaluru, /practice/pottery/…
  const landing = parseLandingPath(p);
  if (landing) {
    const d = await landingData(landing);
    if (d) return landingSeo(d);
    if (landing.citySlug || landing.added) return null; // unknown place or practice: 404
  }
  const cat = (await listCategories()).find((c) => c.id === query.category);
  if (p === '/') return homeSeo();
  if (p === '/privacy') return { title: 'Privacy policy · BookMyHour.in', desc: 'How BookMyHour.in collects, uses and protects your information.', canonical: '/privacy', h1: 'Privacy policy', bodyHtml: PRIVACY_HTML };
  if (p === '/terms') return { title: 'Terms of use · BookMyHour.in', desc: 'The terms for using BookMyHour.in to list, find and book sessions.', canonical: '/terms', h1: 'Terms of use', bodyHtml: TERMS_HTML };
  if (p === '/explore') {
    const city = CITIES.includes(query.city) ? query.city : '';
    const what = cat ? cat.name : 'Trainers, mentors, healers, readers and teachers';
    const where = city ? ` in ${city}` : '';
    const qs = new URLSearchParams({ ...(cat && { category: cat.id }), ...(city && { city }) });
    // A practice (and city) filter is the same list as its search page, so point search engines there
    if (cat) return { ...(await landingSeo(await landingData({ category: cat.id, citySlug: null, localitySlug: null }))), canonical: landingPath({ category: cat.id, city: city || null }), bodyHtml: '' };
    return {
      title: `${what}${where} · BookMyHour.in`,
      desc: cat ? `${cat.blurb} Browse ${cat.name.toLowerCase()} practitioners${where} on BookMyHour.in, see prices and reviews, and book an hour.` : SITE_DESC,
      canonical: `/explore${qs.size ? `?${qs}` : ''}`,
      h1: `${what}${where}`,
    };
  }
  const mm = p.match(/^\/member\/(\d+)$/);
  // Custom page name, e.g. /priya-yoga (site pages like /admin are reserved words, so they skip this)
  const hm = !mm && !handleProblem(p.slice(1)) && p.match(/^\/([a-z0-9-]{3,30})$/);
  if (mm || hm) {
    const cols = 'id, name, tagline, bio, city, locality, languages, handle, photo, email';
    const u = mm
      ? await one(`SELECT ${cols} FROM users WHERE id = ? AND ${LIVE} AND visibility = 'public'`, Number(mm[1]))
      : await one(`SELECT ${cols} FROM users WHERE handle = ? AND ${LIVE} AND visibility = 'public'`, hm[1]);
    if (!u || String(u.email).toLowerCase() === SUPERADMIN_EMAIL) return null;
    return memberSeo(u);
  }
  // A society's page: its name only (who lives there is for its residents)
  const sm = p.match(/^\/society\/([a-z0-9-]+)$/);
  if (sm) {
    const s = await one("SELECT name, city, locality FROM societies WHERE slug = ? AND active = 1 AND status = 'live'", sm[1]);
    if (!s) return null;
    const where = [s.locality, s.city].filter(Boolean).join(', ');
    return { title: `${s.name} on BookMyHour.in`, desc: `Residents of ${s.name}${where ? `, ${where}` : ''} book sessions with their neighbours on BookMyHour.in.`, canonical: p, h1: s.name };
  }
  // Any other multi-part address that isn't a page of the site is "not found"
  if (/^\/[a-z0-9-]+\/[a-z0-9-]+/.test(p) && !/^\/(messages|member)\//.test(p)) return null;
  return { title: SITE_TITLE, desc: SITE_DESC, canonical: p, noindex: true }; // private pages
}

app.get(/^\/(?!api\/|auth\/|uploads\/|dev\/|socket\.io\/).*/, async (req, res, next) => {
  const p = req.path.length > 1 ? req.path.replace(/\/+$/, '') : '/';
  if (p !== req.path && PAGE_ROUTES.some((re) => re.test(p))) return res.redirect(301, p + (req.url.slice(req.path.length) || ''));
  const known = PAGE_ROUTES.some((re) => re.test(p));
  const seo = known ? await pageSeo(p, req.query) : null;
  const t = seo || { title: 'Page not found · BookMyHour.in', desc: SITE_DESC, canonical: p, noindex: true };
  const url = APP_URL + t.canonical;
  const head = `<title>${escHtml(t.title)}</title>
  <meta name="description" content="${escHtml(t.desc)}">
  <link rel="canonical" href="${escHtml(url)}">
  ${t.noindex ? '<meta name="robots" content="noindex">' : ''}
  <meta property="og:type" content="${t.ogType || 'website'}">
  <meta property="og:locale" content="en_IN">${VERIFY_TAGS}
  <meta property="og:site_name" content="BookMyHour.in">
  <meta property="og:title" content="${escHtml(t.title)}">
  <meta property="og:description" content="${escHtml(t.desc)}">
  <meta property="og:url" content="${escHtml(url)}">
  ${t.image ? `<meta property="og:image" content="${escHtml(t.image)}">` : OG_IMAGE ? `<meta property="og:image" content="${escHtml(APP_URL)}/img/og-image.png">` : ''}
  <meta name="twitter:card" content="${OG_IMAGE && !t.image ? 'summary_large_image' : 'summary'}">
  <meta name="twitter:title" content="${escHtml(t.title)}">
  <meta name="twitter:description" content="${escHtml(t.desc)}">${[].concat(t.jsonLd || []).map((ld) => `
  <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`).join('')}`;
  // Readable text for crawlers and visitors without JavaScript; legal pages get their full text.
  const fallback = t.bodyHtml
    ? `<div class="container" data-ssr><article class="${t.bodyClass || 'legal'}"><h1>${escHtml(t.h1)}</h1>${t.bodyHtml}</article></div>`
    : t.h1 ? `<noscript><div class="container"><h1>${escHtml(t.h1)}</h1>${(t.body || [t.desc]).map((x) => `<p>${escHtml(x)}</p>`).join('')}</div></noscript>` : '';
  const html = INDEX_HTML
    .replace(/<title>[\s\S]*?<\/title>\s*<meta name="description"[^>]*>/, head)
    .replace(/(<main[^>]*id="app"[^>]*>)/, `$1${fallback}`);
  res.status(seo ? 200 : 404).set('Cache-Control', 'no-cache').type('html').send(html);
});

// ---------- errors ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That is too large to upload' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

// ---------- realtime ----------
io.engine.use(sessionMw);
io.on('connection', (socket) => {
  const uid = socket.request.session?.userId;
  if (!uid) return socket.disconnect(true);
  socket.join(`u${uid}`);
});

server.listen(PORT, () => {
  console.log(`✨ BookMyHour.in is running at http://localhost:${PORT}`);
  if (DEV_MAIL) console.log(`📧 No SMTP set up: emails go to the dev mailbox at http://localhost:${PORT}/dev/outbox`);
});
