// Staying in touch with members: who's been active, "we miss you" emails to the quiet ones, and
// news broadcasts. Bulk emails go into a queue that a timer works through a few at a time, so the
// host's hourly email limit holds and a restart doesn't lose the rest. Every bulk email carries an
// unsubscribe link; transactional emails (bookings, messages) are not affected by it.
import crypto from 'node:crypto';
import express from 'express';
import { one, all, run } from './db.js';
import { FEATURES } from './features.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
const PER_HOUR = Math.max(10, Number(process.env.MAIL_PER_HOUR) || 200);   // the host's limit, with room for booking emails
const NUDGE_GAP = 14 * DAY;                                                 // at most one "we miss you" per fortnight each
const RANGES = { hour: HOUR, day: DAY, week: 7 * DAY, month: 30 * DAY };
const IDLE = { idle7: 7 * DAY, idle30: 30 * DAY, idle90: 90 * DAY };

export function registerEngage(app, h) {
  const { fail, text, int, idParam, getMe, auth, sendMail, layout, APP_URL, mailError, SUPERADMIN_EMAIL, SECRET, alertEmails } = h;

  // ---------- who was here, and when ----------
  const seenAt = new Map();
  /** Note that someone used the site (at most one write every 5 minutes each). */
  h.touch = (id) => {
    const now = Date.now();
    if (!id || now - (seenAt.get(id) || 0) < 5 * 60e3) return;
    seenAt.set(id, now);
    run('UPDATE users SET last_seen = ? WHERE id = ?', now, id).catch(() => {});
  };
  // When tracking started (members not seen since then show as "not seen yet")
  (async () => {
    if (!(await one("SELECT k FROM site_settings WHERE k = 'activity_since'"))) await run("INSERT INTO site_settings (k, v) VALUES ('activity_since', ?)", String(Date.now()));
  })().catch(() => {});

  async function siteAdmin(req) {
    const me = await getMe(req.uid);
    if (!me?.is_admin) fail(403, 'Admins only');
    return me;
  }
  // Real members we may email about news: approved, not samples, not unsubscribed, not the superadmin
  const REACHABLE = "u.approval = 'approved' AND u.is_demo = 0 AND u.email_opt_out = 0 AND LOWER(u.email) <> ?";

  app.get('/api/admin/activity', auth, async (req, res) => {
    await siteAdmin(req);
    const now = Date.now();
    const show = String(req.query.show || 'day');
    const base = "u.approval = 'approved' AND u.is_demo = 0 AND LOWER(u.email) <> ?";
    let where = '', arg = [];
    if (RANGES[show]) { where = 'u.last_seen >= ?'; arg = [now - RANGES[show]]; }
    else if (IDLE[show]) { where = '(u.last_seen IS NULL OR u.last_seen < ?)'; arg = [now - IDLE[show]]; }
    else if (show === 'never') { where = 'u.last_seen IS NULL'; }
    else fail(400, 'Unknown filter');
    const users = await all(`SELECT u.id, u.name, u.email, u.city, u.locality, u.is_provider, u.photo, u.avatar_hue, u.last_seen, u.nudged_at, u.email_opt_out, u.email_verified, u.created_at,
        (SELECT COUNT(*) FROM bookings b WHERE b.client_id = u.id OR b.provider_id = u.id) AS bookings
      FROM users u WHERE ${base} AND ${where} ORDER BY ${RANGES[show] ? 'u.last_seen DESC' : 'u.last_seen ASC, u.id'} LIMIT 500`, SUPERADMIN_EMAIL, ...arg);
    const count = async (w, ...a) => Number((await one(`SELECT COUNT(*) AS n FROM users u WHERE ${base} AND ${w}`, SUPERADMIN_EMAIL, ...a)).n);
    res.json({
      since: Number((await one("SELECT v FROM site_settings WHERE k = 'activity_since'"))?.v) || now,
      counts: {
        hour: await count('u.last_seen >= ?', now - HOUR), day: await count('u.last_seen >= ?', now - DAY),
        week: await count('u.last_seen >= ?', now - 7 * DAY), month: await count('u.last_seen >= ?', now - 30 * DAY),
        idle7: await count('(u.last_seen IS NULL OR u.last_seen < ?)', now - 7 * DAY), idle30: await count('(u.last_seen IS NULL OR u.last_seen < ?)', now - 30 * DAY),
        idle90: await count('(u.last_seen IS NULL OR u.last_seen < ?)', now - 90 * DAY), never: await count('u.last_seen IS NULL'),
        total: await count('1 = 1'), optedOut: await count('u.email_opt_out = 1'),
      },
      users: users.map((u) => ({ ...u, last_seen: u.last_seen == null ? null : Number(u.last_seen), nudged_at: u.nudged_at == null ? null : Number(u.nudged_at),
        bookings: Number(u.bookings), email_opt_out: !!Number(u.email_opt_out), recentlyNudged: !!u.nudged_at && now - Number(u.nudged_at) < NUDGE_GAP })),
    });
  });

  // ---------- emails ----------
  const unsubToken = (id) => crypto.createHmac('sha256', SECRET).update(`unsub:${id}`).digest('base64url').slice(0, 24);
  const unsubUrl = (id) => `${APP_URL}/unsubscribe?u=${id}&t=${unsubToken(id)}`;
  const fill = (s, u) => String(s || '').replace(/\{first\}/g, u.name.split(' ')[0]).replace(/\{name\}/g, u.name);
  /** The email itself, for one person. */
  const render = (b, u) => ({
    subject: fill(b.subject, u),
    ...layout({
      heading: fill(b.heading, u), intro: fill(b.body, u),
      button: b.button || 'Open BookMyHour', url: b.url || `${APP_URL}/`,
      outro: b.kind === 'nudge' ? 'You get this because you have an account on BookMyHour.in.' : 'You get this because you have an account on BookMyHour.in. We only write when there is something worth knowing.',
      unsubscribe: unsubUrl(u.id),
    }),
  });

  function readEmail(body) {
    const url = String(body?.url || '').trim();
    if (url && !/^https:\/\/|^http:\/\/localhost/.test(url) && !url.startsWith('/')) fail(400, 'The button link must start with https:// (or / for a page of this site)');
    return {
      subject: text(body?.subject, 160, { required: true, label: 'Subject' }),
      heading: text(body?.heading, 160, { required: true, label: 'Heading' }),
      body: text(body?.body, 4000, { required: true, label: 'Message' }),
      button: text(body?.button, 60, { label: 'Button text' }),
      url: url.startsWith('/') ? `${APP_URL}${url}` : url,
    };
  }

  /** Who an audience means: 'all', 'practitioners', 'learners', 'society:<id>', 'idle:<days>', or a list of ids. */
  async function audienceIds(audience, { ids, confirmedOnly = true, kind } = {}) {
    const extra = [];
    const args = [SUPERADMIN_EMAIL];
    if (confirmedOnly) extra.push('u.email_verified = 1');
    if (kind === 'nudge') { extra.push('(u.nudged_at IS NULL OR u.nudged_at < ?)'); args.push(Date.now() - NUDGE_GAP); }
    if (audience === 'practitioners') extra.push('(u.is_provider = 1 OR EXISTS (SELECT 1 FROM skills s WHERE s.user_id = u.id AND s.active = 1))');
    else if (audience === 'learners') extra.push('u.is_provider = 0 AND NOT EXISTS (SELECT 1 FROM skills s WHERE s.user_id = u.id AND s.active = 1)');
    else if (/^society:\d+$/.test(audience)) { extra.push("u.society_id = ? AND u.society_status = 'approved'"); args.push(Number(audience.split(':')[1])); }
    else if (/^idle:\d+$/.test(audience)) { extra.push('(u.last_seen IS NULL OR u.last_seen < ?)'); args.push(Date.now() - Number(audience.split(':')[1]) * DAY); }
    else if (audience === 'ids') {
      const list = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 2000);
      if (!list.length) return [];
      extra.push(`u.id IN (${list.join(',')})`);
    } else if (audience !== 'all') fail(400, 'Choose who to send it to');
    return (await all(`SELECT u.id FROM users u WHERE ${REACHABLE}${extra.map((e) => ` AND ${e}`).join('')}`, ...args)).map((r) => r.id);
  }

  // What's new: every feature, and when each was last emailed about
  app.get('/api/admin/features', auth, async (req, res) => {
    await siteAdmin(req);
    const sent = await all("SELECT features, created_at FROM broadcasts WHERE features <> '' ORDER BY created_at");
    const last = {};
    for (const s of sent) for (const id of s.features.split(',').filter(Boolean)) last[id] = Number(s.created_at);
    res.json({ features: FEATURES.map((f) => ({ ...f, announced: last[f.id] || null })) });
  });

  // How many people an audience reaches (before sending)
  app.post('/api/admin/emails/count', auth, async (req, res) => {
    await siteAdmin(req);
    const b = req.body || {};
    res.json({ count: (await audienceIds(String(b.audience || ''), { ids: b.ids, confirmedOnly: b.confirmedOnly !== false, kind: b.kind })).length });
  });

  // What the email looks like (for the admin's own name)
  app.post('/api/admin/emails/preview', auth, async (req, res) => {
    const me = await siteAdmin(req);
    const r = render({ ...readEmail(req.body), kind: req.body?.kind }, { id: me.id, name: me.name });
    res.json({ subject: r.subject, html: r.html });
  });

  // Send it to the admin only
  app.post('/api/admin/emails/test', auth, async (req, res) => {
    const me = await siteAdmin(req);
    const r = render({ ...readEmail(req.body), kind: req.body?.kind }, { id: me.id, name: me.name });
    // The superadmin account has no real mailbox: send its tests to the admin alert address
    const to = /\.local$/i.test(me.email) ? (alertEmails?.()[0] || me.email) : me.email;
    await sendMail({ to, subject: `[Test] ${r.subject}`, html: r.html, text: r.text });
    res.json({ to });
  });

  // Queue it for everyone in the audience
  app.post('/api/admin/emails/send', auth, async (req, res) => {
    const me = await siteAdmin(req);
    const b = req.body || {};
    const kind = b.kind === 'nudge' ? 'nudge' : 'broadcast';
    const email = readEmail(b);
    const audience = String(b.audience || '');
    const ids = await audienceIds(audience, { ids: b.ids, confirmedOnly: b.confirmedOnly !== false, kind });
    if (!ids.length) fail(400, 'Nobody to send it to (everyone in that group has unsubscribed, or was emailed recently).');
    const known = new Set(FEATURES.map((x) => x.id));
    const features = (Array.isArray(b.features) ? b.features : []).map(String).filter((id) => known.has(id));
    const r = await run('INSERT INTO broadcasts (kind, subject, heading, body, button, url, audience, features, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      kind, email.subject, email.heading, email.body, email.button, email.url, audience === 'ids' ? `${ids.length} chosen members` : audience,
      features.length ? `,${features.join(',')},` : '', me.id, Date.now());
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      await run(`INSERT INTO mail_queue (broadcast_id, user_id) VALUES ${chunk.map(() => '(?, ?)').join(', ')}`, ...chunk.flatMap((id) => [r.insertId, id]));
    }
    if (kind === 'nudge') await run(`UPDATE users SET nudged_at = ? WHERE id IN (${ids.join(',')})`, Date.now());
    setTimeout(work, 500);
    res.json({ id: r.insertId, total: ids.length, perHour: PER_HOUR });
  });

  // Past sends with their progress
  app.get('/api/admin/emails', auth, async (req, res) => {
    await siteAdmin(req);
    const rows = await all(`SELECT b.id, b.kind, b.subject, b.audience, b.features, b.created_at,
        (SELECT COUNT(*) FROM mail_queue q WHERE q.broadcast_id = b.id) AS total,
        (SELECT COUNT(*) FROM mail_queue q WHERE q.broadcast_id = b.id AND q.sent_at IS NOT NULL AND q.error = '') AS sent,
        (SELECT COUNT(*) FROM mail_queue q WHERE q.broadcast_id = b.id AND q.error <> '') AS failed
      FROM broadcasts b ORDER BY b.id DESC LIMIT 30`);
    res.json({ perHour: PER_HOUR, sends: rows.map((r) => ({ ...r, created_at: Number(r.created_at), total: Number(r.total), sent: Number(r.sent), failed: Number(r.failed) })) });
  });

  // ---------- the queue ----------
  let working = false;
  async function work() {
    if (working) return;
    working = true;
    try {
      const now = Date.now();
      await run('UPDATE mail_queue SET claimed_at = NULL WHERE sent_at IS NULL AND claimed_at < ?', now - 10 * 60e3); // stuck ones (app restarted mid-send)
      const sentLastHour = Number((await one('SELECT COUNT(*) AS n FROM mail_queue WHERE sent_at >= ?', now - HOUR)).n);
      const room = Math.min(PER_HOUR - sentLastHour, Math.ceil(PER_HOUR / 120)); // spread over the hour (this runs every 30 seconds)
      if (room <= 0) return;
      const todo = await all(`SELECT id, broadcast_id, user_id FROM mail_queue WHERE sent_at IS NULL AND claimed_at IS NULL ORDER BY id LIMIT ${room}`);
      const cache = new Map();
      for (const q of todo) {
        if (!(await run('UPDATE mail_queue SET claimed_at = ? WHERE id = ? AND claimed_at IS NULL', Date.now(), q.id)).changes) continue; // another copy took it
        let error = '';
        try {
          if (!cache.has(q.broadcast_id)) cache.set(q.broadcast_id, await one('SELECT * FROM broadcasts WHERE id = ?', q.broadcast_id));
          const b = cache.get(q.broadcast_id);
          const u = await one('SELECT id, name, email, approval, email_opt_out FROM users WHERE id = ?', q.user_id);
          if (!b || !u || u.approval !== 'approved' || Number(u.email_opt_out)) error = 'skipped';
          else {
            const m = render(b, u);
            await sendMail({ to: u.email, subject: m.subject, html: m.html, text: m.text });
          }
        } catch (e) { error = String(e.message || e).slice(0, 190) || 'failed'; mailError(e); }
        await run('UPDATE mail_queue SET sent_at = ?, error = ? WHERE id = ?', Date.now(), error, q.id);
      }
    } catch (e) {
      console.error('Email queue:', e.message);
    } finally { working = false; }
  }
  setInterval(work, 30e3).unref();
  setTimeout(work, 20e3).unref();

  // ---------- unsubscribe ----------
  const page = (title, inner) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title} · BookMyHour.in</title>
<style>body{margin:0;background:#1f5eff;font:16px/1.6 Helvetica,Arial,sans-serif;color:#0e0f12;display:grid;place-items:center;min-height:100vh;padding:16px}
.card{background:#fff;border-radius:24px;padding:32px;max-width:440px;width:100%}.logo{font:800 22px Helvetica,Arial,sans-serif;margin-bottom:18px}.logo b{color:#1a4fd6}
button,a.btn{background:#0e0f12;color:#fff;border:0;border-radius:999px;padding:12px 24px;font:700 15px Helvetica,Arial,sans-serif;cursor:pointer;text-decoration:none;display:inline-block}
.muted{color:#5d6478}</style></head>
<body><main class="card"><div class="logo">BookMy<b>Hour</b>.in</div>${inner}</main></body></html>`;
  const check = (q) => {
    const id = Number(q.u);
    const t = String(q.t || '');
    const want = Number.isInteger(id) && id > 0 ? unsubToken(id) : '';
    return want && t.length === want.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want)) ? id : 0;
  };
  // The link only shows a button (so email scanners following links don't unsubscribe anyone)
  app.get('/unsubscribe', async (req, res) => {
    const id = check(req.query);
    if (!id) return res.status(400).send(page('Link not valid', '<h1>This link isn\'t valid</h1><p class="muted">Please use the link from your most recent email.</p>'));
    res.send(page('Unsubscribe', `<h1>Unsubscribe?</h1><p class="muted">You'll stop getting news and reminder emails from BookMyHour. Booking and message emails still come, so you don't miss your sessions.</p>
      <form method="post"><input type="hidden" name="u" value="${id}"><input type="hidden" name="t" value="${String(req.query.t).replace(/[^\w-]/g, '')}"><button>Unsubscribe me</button></form>`));
  });
  app.post('/unsubscribe', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
    const id = check(req.body);
    if (!id) return res.status(400).send(page('Link not valid', '<h1>This link isn\'t valid</h1>'));
    const again = req.body.again === '1';
    await run('UPDATE users SET email_opt_out = ? WHERE id = ?', again ? 0 : 1, id);
    res.send(page(again ? 'Subscribed' : 'Unsubscribed', again
      ? `<h1>You're subscribed again</h1><p class="muted">Thanks! We'll keep you posted.</p><a class="btn" href="${APP_URL}/">Open BookMyHour</a>`
      : `<h1>You're unsubscribed</h1><p class="muted">No more news or reminder emails. Changed your mind?</p>
        <form method="post"><input type="hidden" name="u" value="${id}"><input type="hidden" name="t" value="${String(req.body.t).replace(/[^\w-]/g, '')}"><input type="hidden" name="again" value="1"><button>Subscribe again</button></form>`));
  });

  return { unsubUrl };
}
