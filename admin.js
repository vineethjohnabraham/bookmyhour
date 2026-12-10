// Admin API (/api/admin/*). Only the people whose email is in ADMIN_EMAIL, with that
// email confirmed, can use it. Everything here acts on real data, so each action is explicit.
import bcrypt from 'bcryptjs';
import express from 'express';
import { one, all, run, tx } from './db.js';
import { CATEGORY_IDS, CITIES } from './constants.js';
import { demoPractitioners } from './demo-data.js';
import { normaliseHandle, handleProblem } from './handles.js';
import { listCategories, clearCategoryCache, tidyName, NAME_RULES } from './categories.js';
import { todayStr } from './time.js';
import { tidyArea } from './areas.js';

export function registerAdmin(app, h) {
  const { fail, text, int, idParam, getMe, sendResetEmail, endSessions, isAdminEmail, SUPERADMIN_EMAIL, mailError, io } = h;
  const { createToken, findToken, sendMail, layout, APP_URL, limited, mailStatus, readMailLog, saveAlertEmails, parseEmails, savePhoto, clearPhoto, normalisePhone, PHONE_HELP, NO_PHONE, phoneFree } = h;

  const isAdminId = async (id) => {
    if (!id) return false;
    const u = await one('SELECT email, email_verified FROM users WHERE id = ?', id);
    return !!u && !!u.email_verified && isAdminEmail(u.email);
  };
  h.isAdminId = isAdminId;

  // The superadmin's account is managed only through its environment variables.
  const notSuper = async (id) => {
    const u = await one('SELECT email FROM users WHERE id = ?', id);
    if (u && String(u.email).toLowerCase() === SUPERADMIN_EMAIL) fail(403, 'The superadmin account is set in the server settings and cannot be changed here.');
  };

  // While "logged in as" someone, admin powers are off until they switch back.
  const admin = async (req, res, next) => {
    if (req.session.adminId || !(await isAdminId(req.session.userId))) return res.status(403).json({ error: 'Admins only' });
    req.uid = req.session.userId;
    next();
  };

  // ---------- overview ----------
  app.get('/api/admin/stats', admin, async (req, res) => {
    const n = async (sql, ...p) => Number((await one(sql, ...p)).n);
    const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 19) + 'Z';
    const today = todayStr();
    const byStatus = Object.fromEntries((await all('SELECT status, COUNT(*) AS n FROM bookings GROUP BY status')).map((r) => [r.status, Number(r.n)]));
    res.json({
      users: {
        total: await n('SELECT COUNT(*) AS n FROM users'),
        practitioners: await n('SELECT COUNT(DISTINCT user_id) AS n FROM skills WHERE active = 1'),
        verified: await n('SELECT COUNT(*) AS n FROM users WHERE email_verified = 1'),
        demo: await n('SELECT COUNT(*) AS n FROM users WHERE is_demo = 1'),
        demoOff: await n("SELECT COUNT(*) AS n FROM users WHERE is_demo = 1 AND approval = 'hidden'"),
        demoSwitchOff: await demoSwitchedOff(),
        newThisWeek: await n('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', weekAgo),
        pending: await n("SELECT COUNT(*) AS n FROM users WHERE approval = 'pending'"),
      },
      bookings: {
        total: Object.values(byStatus).reduce((a, b) => a + b, 0),
        pending: byStatus.pending || 0,
        confirmed: byStatus.confirmed || 0,
        declined: byStatus.declined || 0,
        cancelled: byStatus.cancelled || 0,
        upcoming: await n("SELECT COUNT(*) AS n FROM bookings WHERE status IN ('pending','confirmed') AND date >= ?", today),
        newThisWeek: await n('SELECT COUNT(*) AS n FROM bookings WHERE created_at >= ?', weekAgo),
      },
      sessions: await n('SELECT COUNT(*) AS n FROM skills WHERE active = 1'),
      messages: await n('SELECT COUNT(*) AS n FROM messages'),
      reviews: await n('SELECT COUNT(*) AS n FROM reviews'),
      latestRequests: await all(`
        SELECT b.id, b.date, b.start_min, b.status, b.created_at, b.series_id, s.title,
               c.id AS client_id, c.name AS client_name, p.id AS provider_id, p.name AS provider_name,
               (SELECT COUNT(*) FROM bookings x WHERE x.series_id = b.series_id) AS series_count
        FROM bookings b JOIN skills s ON s.id = b.skill_id JOIN users c ON c.id = b.client_id JOIN users p ON p.id = b.provider_id
        WHERE b.series_id IS NULL OR b.id = (SELECT MIN(y.id) FROM bookings y WHERE y.series_id = b.series_id)
        ORDER BY b.id DESC LIMIT 10`),
      topLocalities: await all("SELECT locality, COUNT(*) AS n FROM users WHERE locality <> '' GROUP BY locality ORDER BY n DESC LIMIT 8"),
      signupsByDay: await all('SELECT SUBSTR(created_at, 1, 10) AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY SUBSTR(created_at, 1, 10) ORDER BY day', new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 19) + 'Z'),
    });
  });

  // ---------- users ----------
  app.get('/api/admin/users', admin, async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
    const filter = String(req.query.filter || 'all');
    const where = [];
    const params = [];
    if (q) {
      where.push('(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.locality) LIKE ? OR LOWER(u.city) LIKE ? OR u.phone LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q.replace(/\D/g, '') || q}%`);
    }
    if (filter === 'demo') where.push('u.is_demo = 1');
    if (filter === 'real') where.push('u.is_demo = 0');
    if (filter === 'unverified') where.push('u.email_verified = 0');
    if (filter === 'pending') where.push("u.approval = 'pending'");
    if (filter === 'rejected') where.push("u.approval = 'rejected'");
    const users = await all(`
      SELECT u.id, u.name, u.email, u.phone, u.city, u.locality, u.is_provider, u.email_verified, u.is_demo, u.photo, u.avatar_hue, u.created_at, u.approval,
        (SELECT COUNT(*) FROM skills s WHERE s.user_id = u.id AND s.active = 1) AS skill_count,
        (SELECT COUNT(*) FROM bookings b WHERE b.provider_id = u.id OR b.client_id = u.id) AS booking_count
      FROM users u ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.id DESC LIMIT 500`, ...params);
    res.json({ users: users.map((u) => ({ ...u, is_admin: isAdminEmail(u.email) })) });
  });

  app.get('/api/admin/users/:id', admin, async (req, res) => {
    const id = idParam(req.params.id);
    const u = await one(`SELECT id, name, email, phone, tagline, bio, city, locality, languages, interests, is_provider, email_verified, is_demo, photo, avatar_hue, created_at
                         FROM users WHERE id = ?`, id);
    if (!u) fail(404, 'User not found');
    u.skills = await all('SELECT id, category, title, price, duration, mode FROM skills WHERE user_id = ? AND active = 1 ORDER BY id', id);
    u.bookings = await all(`
      SELECT b.id, b.date, b.start_min, b.status, s.title, p.name AS provider_name, c.name AS client_name, b.provider_id, b.client_id
      FROM bookings b JOIN skills s ON s.id = b.skill_id JOIN users p ON p.id = b.provider_id JOIN users c ON c.id = b.client_id
      WHERE b.provider_id = ? OR b.client_id = ? ORDER BY b.date DESC, b.start_min DESC LIMIT 50`, id, id);
    res.json({ user: u });
  });

  app.put('/api/admin/users/:id', admin, async (req, res) => {
    const id = idParam(req.params.id);
    await notSuper(id);
    const b = req.body || {};
    if (!(await one('SELECT id FROM users WHERE id = ?', id))) fail(404, 'User not found');
    const email = text(b.email, 120, { required: true, label: 'Email' }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Please enter a valid email address');
    if (await one('SELECT id FROM users WHERE email = ? AND id <> ?', email, id)) fail(409, 'Another account already uses that email');
    const city = text(b.city, 40, { label: 'City' });
    if (typeof b.phone === 'string') {
      const phone = b.phone.trim() ? normalisePhone(b.phone) : NO_PHONE;
      if (phone === null && b.phone.trim()) fail(400, PHONE_HELP);
      if (phone) await phoneFree(phone, id);
      await run('UPDATE users SET phone = ? WHERE id = ?', phone, id);
    }
    await run(`UPDATE users SET name = ?, email = ?, tagline = ?, bio = ?, city = ?, locality = ?, languages = ?, is_provider = ?, email_verified = ? WHERE id = ?`,
      text(b.name, 60, { required: true, label: 'Name' }), email, text(b.tagline, 120, { label: 'Tagline' }), text(b.bio, 1500, { label: 'About' }),
      city, text(b.locality, 60, { label: 'Locality' }), text(b.languages, 100, { label: 'Languages' }),
      b.is_provider ? 1 : 0, b.email_verified ? 1 : 0, id);
    res.json({ ok: true });
  });

  // Profile photo for any member (already cropped to a square JPEG in the browser).
  app.post('/api/admin/users/:id/photo', admin, express.json({ limit: '3mb' }), async (req, res) => {
    const id = idParam(req.params.id);
    await notSuper(id);
    if (!(await one('SELECT id FROM users WHERE id = ?', id))) fail(404, 'User not found');
    await savePhoto(id, req.body?.image);
    res.json({ photo: (await one('SELECT photo FROM users WHERE id = ?', id)).photo });
  });
  app.delete('/api/admin/users/:id/photo', admin, async (req, res) => {
    const id = idParam(req.params.id);
    await notSuper(id);
    if (!(await one('SELECT id FROM users WHERE id = ?', id))) fail(404, 'User not found');
    await clearPhoto(id);
    res.json({ photo: '' });
  });

  // Set a new password directly, or email the person a reset link.
  app.post('/api/admin/users/:id/password', admin, async (req, res) => {
    const id = idParam(req.params.id);
    await notSuper(id);
    const u = await one('SELECT id, name, email FROM users WHERE id = ?', id);
    if (!u) fail(404, 'User not found');
    if (req.body?.sendLink) {
      sendResetEmail(u).catch(mailError);
      return res.json({ ok: true, sent: true });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8) fail(400, 'Password must be at least 8 characters');
    if (password.length > 200) fail(400, 'Password is too long');
    await run('UPDATE users SET password_hash = ? WHERE id = ?', await bcrypt.hash(password, 10), id);
    if (id !== req.uid) await endSessions(id); // log them out everywhere
    res.json({ ok: true });
  });

  // See the site as this person (to answer their bookings and messages). "Back to admin" returns.
  app.post('/api/admin/users/:id/login-as', admin, async (req, res) => {
    const id = idParam(req.params.id);
    await notSuper(id);
    if (id === req.uid) fail(400, "That's you");
    if (!(await one('SELECT id FROM users WHERE id = ?', id))) fail(404, 'User not found');
    req.session.adminId = req.uid;
    req.session.userId = id;
    req.session.save(async (e) => (e ? res.status(500).json({ error: 'Could not switch' }) : res.json({ user: await getMe(id) })));
  });

  app.post('/api/admin/back', async (req, res) => {
    const adminId = req.session.adminId;
    if (!adminId || !(await isAdminId(adminId))) fail(403, 'Admins only');
    req.session.userId = adminId;
    delete req.session.adminId;
    req.session.save(async (e) => (e ? res.status(500).json({ error: 'Could not switch back' }) : res.json({ user: await getMe(adminId) })));
  });

  app.delete('/api/admin/users/:id', admin, async (req, res) => {
    const id = idParam(req.params.id);
    await notSuper(id);
    if (id === req.uid) fail(400, "You can't delete your own account here");
    if (!(await one('SELECT id FROM users WHERE id = ?', id))) fail(404, 'User not found');
    await deleteUsers([id]);
    io.in(`u${id}`).disconnectSockets(true);
    res.json({ ok: true });
  });

  // Removes people and everything that belongs to them, children first so it works on MySQL and SQLite.
  async function deleteUsers(ids) {
    if (!ids.length) return;
    const list = ids.map(() => '?').join(',');
    await tx(async (q) => {
      const bookingIds = (await q.all(`SELECT id FROM bookings WHERE provider_id IN (${list}) OR client_id IN (${list})`, ...ids, ...ids)).map((b) => b.id);
      if (bookingIds.length) {
        const bl = bookingIds.map(() => '?').join(',');
        await q.run(`DELETE FROM reviews WHERE booking_id IN (${bl})`, ...bookingIds);
        await q.run(`DELETE FROM calendar_events WHERE booking_id IN (${bl})`, ...bookingIds);
        await q.run(`DELETE FROM bookings WHERE id IN (${bl})`, ...bookingIds);
      }
      await q.run(`DELETE FROM reviews WHERE provider_id IN (${list}) OR client_id IN (${list})`, ...ids, ...ids);
      await q.run(`DELETE FROM messages WHERE from_id IN (${list}) OR to_id IN (${list})`, ...ids, ...ids);
      await q.run(`DELETE FROM calendar_events WHERE user_id IN (${list})`, ...ids);
      await q.run(`DELETE FROM calendars WHERE user_id IN (${list})`, ...ids);
      await q.run(`DELETE FROM tokens WHERE user_id IN (${list})`, ...ids);
      await q.run(`DELETE FROM sessions WHERE user_id IN (${list})`, ...ids);
      await q.run(`DELETE FROM availability WHERE user_id IN (${list})`, ...ids);
      await q.run(`DELETE FROM skills WHERE user_id IN (${list})`, ...ids);
      await q.run(`DELETE FROM users WHERE id IN (${list})`, ...ids);
    });
  }

  // ---------- email check ----------
  app.get('/api/admin/mail', admin, async (req, res) => {
    res.json({ ...mailStatus(), log: readMailLog(40) });
  });

  // Where admin alerts go, saved in the database (used when ADMIN_EMAIL isn't set on the server).
  app.put('/api/admin/mail/alerts', admin, async (req, res) => {
    const raw = text(req.body?.emails, 500, { label: 'Email' });
    const list = parseEmails(raw);
    if (raw.trim() && !list.length) fail(400, 'Please enter a valid email address, like name@gmail.com');
    await saveAlertEmails(list);
    res.json({ ...mailStatus(), log: readMailLog(40) });
  });

  // Sends a test email to the admin alert address(es) and reports the real result.
  app.post('/api/admin/mail/test', admin, async (req, res) => {
    if (limited(`mailtest:${req.uid}`, 6, 15 * 60e3)) fail(429, 'Please wait a few minutes before sending another test.');
    const s = mailStatus();
    if (!s.adminEmails.length) fail(400, 'There is no admin alert address yet. Type one in the box above and press Save.');
    try {
      await sendMail({
        to: s.adminEmails.join(', '),
        subject: 'Test email from BookMyHour.in',
        ...layout({
          heading: 'Your admin emails work',
          intro: `This test was sent from the admin page. New-member approval emails go to this same address (${s.adminEmails.join(', ')}).`,
          button: 'Open the admin page', url: `${APP_URL}/admin?tab=approvals`,
          outro: 'If this landed in Spam or Promotions, mark it "Not spam" so future approval emails arrive in your inbox.',
        }),
      });
    } catch (e) {
      fail(502, `The mail server refused it: ${e.message}`);
    }
    res.json({ ok: true, to: s.adminEmails, smtp: s.smtp });
  });

  // ---------- approvals ----------
  // New members start as 'pending': hidden from the site and unable to book until approved.
  async function setApproval(id, decision) {
    const u = await one('SELECT id, name, email, approval FROM users WHERE id = ?', id);
    if (!u) fail(404, 'User not found');
    if (String(u.email).toLowerCase() === SUPERADMIN_EMAIL) fail(403, 'The superadmin account cannot be changed here.');
    const status = decision === 'approve' ? 'approved' : 'rejected';
    if (u.approval === status) return { ...u, changed: false };
    await run('UPDATE users SET approval = ? WHERE id = ?', status, id);
    await run("UPDATE tokens SET used = 1 WHERE user_id = ? AND kind = 'approve'", id); // the emailed link is done with
    if (status === 'rejected') {
      await run("UPDATE bookings SET status = 'cancelled' WHERE (client_id = ? OR provider_id = ?) AND status IN ('pending', 'confirmed')", id, id);
      await endSessions(id);
    } else {
      io.to(`u${id}`).emit('approved');
      sendMail({
        to: u.email,
        subject: "You're in! Your BookMyHour.in account is approved",
        ...layout({
          heading: `You're approved, ${u.name.split(' ')[0]}`,
          intro: 'Your BookMyHour.in account is now active. People can find your page, and you can book sessions with anyone on the site.',
          button: 'Open BookMyHour.in', url: `${APP_URL}/profile`,
          outro: 'Thanks for joining. If you offer sessions, add your prices and weekly hours so people can book you.',
        }),
      }).catch(mailError);
    }
    return { ...u, approval: status, changed: true };
  }

  app.get('/api/admin/approvals', admin, async (req, res) => {
    const show = req.query.show === 'rejected' ? 'rejected' : 'pending';
    const users = await all(`
      SELECT u.id, u.name, u.email, u.phone, u.city, u.locality, u.tagline, u.interests, u.is_provider, u.email_verified, u.photo, u.avatar_hue, u.handle, u.created_at,
        (SELECT COUNT(*) FROM skills s WHERE s.user_id = u.id AND s.active = 1) AS skill_count,
        u.flat, u.society_status, (SELECT name FROM societies so WHERE so.id = u.society_id) AS society_name
      FROM users u WHERE u.approval = ? ORDER BY u.id ${show === 'pending' ? 'ASC' : 'DESC'} LIMIT 500`, show);
    res.json({ users });
  });

  app.post('/api/admin/users/:id/approval', admin, async (req, res) => {
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'reject') fail(400, 'Choose approve or reject');
    const u = await setApproval(idParam(req.params.id), decision);
    res.json({ ok: true, approval: u.approval });
  });

  // One-click approval from the admin email. Opening the link only shows the person;
  // the change happens when a button is pressed, so email link scanners can't approve anyone.
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const page = (title, inner) => `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · BookMyHour.in</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1f5eff;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0e0f12;padding:20px}
.card{background:#fff;border-radius:28px;padding:30px 28px;max-width:460px;width:100%}.logo{font-weight:800;font-size:20px;letter-spacing:-.04em;margin-bottom:18px}.logo b{color:#1a4fd6}
h1{font-size:26px;letter-spacing:-.03em;margin:0 0 10px}p{color:#4b5160;line-height:1.55;margin:0 0 14px}dl{margin:0 0 20px;display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:15px}dt{color:#6a7085}dd{margin:0;font-weight:600;word-break:break-word}
.row{display:flex;gap:10px;flex-wrap:wrap}button,a.btn{font:inherit;font-weight:700;font-size:16px;border:0;border-radius:999px;padding:13px 24px;cursor:pointer;text-decoration:none;display:inline-block}
.ok{background:#0e0f12;color:#fff}.no{background:#ffe2ea;color:#c42a55}.ghost{background:#eef2ff;color:#1a4fd6}.tag{display:inline-block;font-size:13px;font-weight:700;padding:4px 10px;border-radius:999px;background:#fff2c9;color:#8a5c00;margin-bottom:12px}
.tag.approved{background:#e6f7d9;color:#2f7d12}.tag.rejected{background:#ffe2ea;color:#c42a55}</style></head>
<body><main class="card"><div class="logo">BookMy<b>Hour</b>.in</div>${inner}</main></body></html>`;
  const adminLink = '<a class="btn ghost" href="/admin?tab=approvals">Open the Approvals tab</a>';
  const expired = () => page('Link expired', `<h1>This link has expired or was already used</h1>
    <p>Approval links work for 14 days, and only until the person is approved or rejected.</p><p>You can see everyone waiting on the admin page.</p>${adminLink}`);
  const details = async (id) => {
    const u = await one('SELECT id, name, email, phone, city, locality, is_provider, interests, approval, created_at FROM users WHERE id = ?', id);
    const practice = u.interests ? (await listCategories()).find((c) => c.id === u.interests.split(',')[0])?.name : '';
    const joined = new Date(String(u.created_at).replace(' ', 'T') + (/[zZ+]/.test(String(u.created_at)) ? '' : 'Z'));
    return { u, html: `<dl><dt>Name</dt><dd>${esc(u.name)}</dd><dt>Email</dt><dd>${esc(u.email)}</dd><dt>Phone</dt><dd>${u.phone ? `<a href="tel:${esc(u.phone)}">${esc(u.phone.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2'))}</a>` : 'Not given'}</dd>
      <dt>Location</dt><dd>${esc([u.locality, u.city].filter(Boolean).join(', ') || 'Not given')}</dd>
      <dt>Joined as</dt><dd>${u.is_provider ? `Practitioner${practice ? ` (${esc(practice)})` : ''}` : 'Member (to book)'}</dd>
      <dt>Joined</dt><dd>${esc(isNaN(joined) ? '' : joined.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }))}</dd></dl>` };
  };

  app.get('/admin/approve', async (req, res) => {
    res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
    const raw = String(req.query.token || '');
    const t = await findToken(raw, 'approve');
    if (!t) return res.status(410).type('html').send(expired());
    const { u, html } = await details(t.user_id);
    res.type('html').send(page(`Approve ${u.name}`, `<span class="tag">Waiting for approval</span><h1>Approve ${esc(u.name)}?</h1>
      <p>Once approved, they're visible on the site and can book sessions. We'll email them to say they're in.</p>${html}
      <form method="post" action="/admin/approve" class="row"><input type="hidden" name="token" value="${esc(raw)}">
        <button class="ok" name="decision" value="approve">✓ Approve</button>
        <button class="no" name="decision" value="reject">Reject</button></form>`));
  });

  app.post('/admin/approve', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (limited(`approve:${req.ip}`, 30, 15 * 60e3)) return res.status(429).type('html').send(page('Slow down', '<h1>Too many tries</h1><p>Please wait a few minutes.</p>'));
    const decision = req.body?.decision;
    const t = await findToken(String(req.body?.token || ''), 'approve');
    if (!t) return res.status(410).type('html').send(expired());
    if (decision !== 'approve' && decision !== 'reject') return res.status(400).type('html').send(page('Choose', '<h1>Please choose Approve or Reject</h1>'));
    const u = await setApproval(t.user_id, decision);
    const { html } = await details(t.user_id);
    res.type('html').send(page(decision === 'approve' ? 'Approved' : 'Rejected', decision === 'approve'
      ? `<span class="tag approved">Approved</span><h1>${esc(u.name)} is approved</h1><p>They're now visible on the site and can book. We've emailed them to let them know.</p>${html}${adminLink}`
      : `<span class="tag rejected">Rejected</span><h1>${esc(u.name)} was rejected</h1><p>They can't log in, and they were not emailed. You can still approve them later from the admin page.</p>${html}${adminLink}`));
  });

  // ---------- bookings ----------
  app.get('/api/admin/bookings', admin, async (req, res) => {
    const status = String(req.query.status || '');
    const ok = ['pending', 'confirmed', 'declined', 'cancelled'].includes(status);
    const bookings = await all(`
      SELECT b.id, b.date, b.start_min, b.end_min, b.mode, b.price, b.status, b.note, b.created_at, s.title, s.category,
             p.id AS provider_id, p.name AS provider_name, c.id AS client_id, c.name AS client_name, c.email AS client_email
      FROM bookings b JOIN skills s ON s.id = b.skill_id JOIN users p ON p.id = b.provider_id JOIN users c ON c.id = b.client_id
      ${ok ? 'WHERE b.status = ?' : ''} ORDER BY b.created_at DESC, b.id DESC LIMIT 300`, ...(ok ? [status] : []));
    res.json({ bookings });
  });

  app.post('/api/admin/bookings/:id/cancel', admin, async (req, res) => {
    const id = idParam(req.params.id);
    const r = await run("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status IN ('pending', 'confirmed')", id);
    if (!r.changes) fail(400, 'This booking is not open');
    h.bookingChanged?.(id);
    const b = await one('SELECT provider_id, client_id FROM bookings WHERE id = ?', id);
    io.to(`u${b.provider_id}`).to(`u${b.client_id}`).emit('booking', { id, type: 'cancelled' });
    res.json({ ok: true });
  });

  // ---------- practices ----------
  // Practices members added can be renamed (to fix spelling) or removed if nobody uses them.
  app.get('/api/admin/categories', admin, async (req, res) => {
    const used = Object.fromEntries((await all('SELECT category, COUNT(*) AS n FROM skills WHERE active = 1 GROUP BY category')).map((r) => [r.category, Number(r.n)]));
    const who = Object.fromEntries((await all("SELECT c.id, u.name FROM categories c JOIN users u ON u.id = c.created_by WHERE c.builtin = 0")).map((r) => [r.id, r.name]));
    res.json({ categories: (await listCategories()).map((c) => ({ ...c, sessions: used[c.id] || 0, addedBy: who[c.id] || null })) });
  });

  app.put('/api/admin/categories/:id', admin, async (req, res) => {
    const c = await one('SELECT id, builtin FROM categories WHERE id = ?', String(req.params.id));
    if (!c) fail(404, 'Practice not found');
    const name = tidyName(req.body?.name);
    if (name.length < 3 || name.length > 40) fail(400, NAME_RULES);
    if (await one('SELECT id FROM categories WHERE LOWER(name) = ? AND id <> ?', name.toLowerCase(), c.id)) fail(409, 'Another practice already has that name');
    await run('UPDATE categories SET name = ? WHERE id = ?', name, c.id);
    clearCategoryCache();
    res.json({ ok: true });
  });

  app.delete('/api/admin/categories/:id', admin, async (req, res) => {
    const c = await one('SELECT id, builtin FROM categories WHERE id = ?', String(req.params.id));
    if (!c) fail(404, 'Practice not found');
    if (c.builtin) fail(400, 'Built-in practices cannot be removed');
    const n = Number((await one('SELECT COUNT(*) AS n FROM skills WHERE category = ? AND active = 1', c.id)).n);
    if (n) fail(400, `${n} session${n === 1 ? '' : 's'} still use this practice. Rename it instead, or ask them to change their sessions first.`);
    await run('DELETE FROM categories WHERE id = ?', c.id);
    clearCategoryCache();
    res.json({ ok: true });
  });

  // ---------- areas ----------
  // Areas members added (or the map search found), newest first; ?q= searches the whole list.
  app.get('/api/admin/areas', admin, async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    const rows = q
      ? await all(`SELECT a.id, a.city, a.locality, a.state, a.source, a.hidden, a.created_at, u.name AS added_by_name
          FROM areas a LEFT JOIN users u ON u.id = a.added_by WHERE a.locality LIKE ? OR a.city LIKE ? ORDER BY a.city, a.locality LIMIT 200`, `%${q}%`, `%${q}%`)
      : await all(`SELECT a.id, a.city, a.locality, a.state, a.source, a.hidden, a.created_at, u.name AS added_by_name
          FROM areas a LEFT JOIN users u ON u.id = a.added_by WHERE a.source <> 'seed' ORDER BY a.id DESC LIMIT 200`);
    const used = new Map((await all("SELECT city, locality, COUNT(*) AS n FROM users WHERE city <> '' GROUP BY city, locality"))
      .map((r) => [`${r.city}|${r.locality}`.toLowerCase(), Number(r.n)]));
    const total = Number((await one('SELECT COUNT(*) AS n FROM areas WHERE hidden = 0')).n);
    res.json({ total, areas: rows.map((r) => ({ ...r, hidden: !!Number(r.hidden), members: used.get(`${r.city}|${r.locality}`.toLowerCase()) || 0 })) });
  });

  // Fix an area's spelling; members who picked it move with it.
  app.put('/api/admin/areas/:id', admin, async (req, res) => {
    const a = await one('SELECT id, city, locality FROM areas WHERE id = ?', idParam(req.params.id));
    if (!a) fail(404, 'Area not found');
    if (!a.locality) fail(400, 'Cities cannot be renamed here. Hide it instead and add the right spelling.');
    const name = tidyArea(req.body?.locality, 60);
    if (!name) fail(400, 'Please type the area name');
    if (await one('SELECT 1 FROM areas WHERE city = ? AND locality = ? AND id <> ?', a.city, name, a.id)) fail(409, `${name}, ${a.city} is already in the list`);
    await run('UPDATE areas SET locality = ? WHERE id = ?', name, a.id);
    await run('UPDATE users SET locality = ? WHERE city = ? AND locality = ?', name, a.city, a.locality);
    res.json({ ok: true });
  });

  // Hide or bring back an area (hidden ones aren't offered; members who already picked it keep it).
  app.post('/api/admin/areas/:id/hidden', admin, async (req, res) => {
    const a = await one('SELECT id FROM areas WHERE id = ?', idParam(req.params.id));
    if (!a) fail(404, 'Area not found');
    await run('UPDATE areas SET hidden = ? WHERE id = ?', req.body?.hidden ? 1 : 0, a.id);
    res.json({ ok: true });
  });

  // ---------- sample practitioners ----------
  app.post('/api/admin/demo', admin, async (req, res) => {
    const emailBase = text(req.body?.emailBase, 120, { required: true, label: 'Email' }).toLowerCase();
    if (!/^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(emailBase)) fail(400, 'Enter an email like dummy@bookmyhour.in');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8) fail(400, 'Password must be at least 8 characters');
    const count = int(req.body?.count ?? 100, 1, 200, 'Number of people');
    const people = demoPractitioners(emailBase, count);
    const existing = new Set((await all('SELECT email FROM users WHERE email LIKE ?', `${emailBase.split('@')[0]}+%@${emailBase.split('@')[1]}`)).map((r) => r.email));
    const hash = await bcrypt.hash(password, 10);
    const ago = (days) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 19) + 'Z';
    let created = 0;
    const startAs = (await demoSwitchedOff()) ? 'hidden' : 'approved'; // while sample accounts are off, new ones start off too
    const taken = new Set((await all('SELECT handle FROM users WHERE handle IS NOT NULL')).map((r) => r.handle));
    const freeHandle = (p) => {
      for (const h of [normaliseHandle(p.name), normaliseHandle(`${p.name} ${p.locality}`).slice(0, 30), ...[2, 3, 4, 5].map((n) => `${normaliseHandle(p.name).slice(0, 27)}${n}`)]) {
        if (!handleProblem(h) && !taken.has(h)) { taken.add(h); return h; }
      }
      return null;
    };
    await tx(async (q) => {
      for (const [i, p] of people.entries()) {
        if (existing.has(p.email)) continue;
        if (!CITIES.includes(p.city)) p.city = 'Bengaluru';
        const r = await q.run(
          `INSERT INTO users (name, email, password_hash, tagline, bio, city, locality, languages, interests, avatar_hue, is_provider, email_verified, is_demo, created_at, handle, approval)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, 1, 1, 1, ?, ?, ?)`,
          p.name, p.email, hash, p.tagline, p.bio, p.city, p.locality, p.languages, p.hue, ago(5 + (i % 120)), freeHandle(p), startAs);
        for (const s of p.skills) {
          if (!CATEGORY_IDS.includes(s.category)) continue;
          await q.run('INSERT INTO skills (user_id, category, title, description, price, duration, mode) VALUES (?, ?, ?, ?, ?, ?, ?)',
            r.insertId, s.category, s.title, s.description, s.price, s.duration, s.mode);
        }
        for (const [days, start, end] of p.hours) {
          for (const d of days) await q.run('INSERT INTO availability (user_id, weekday, start_hour, end_hour) VALUES (?, ?, ?, ?)', r.insertId, d, start, end);
        }
        created++;
      }
    });
    res.json({ created, skipped: people.length - created, first: people[0].email, last: people.at(-1).email });
  });

  // ---------- switch every sample account off (or back on) ----------
  // Off: hidden from the site and search, can't be booked, can't log in; upcoming bookings with them
  // are cancelled (and both sides emailed). Sample accounts created while it's off start off too.
  const demoSwitchedOff = async () => (await one("SELECT v FROM site_settings WHERE k = 'demo_off'"))?.v === '1';
  async function setDemoSwitch(off) {
    if (await one("SELECT k FROM site_settings WHERE k = 'demo_off'")) await run("UPDATE site_settings SET v = ? WHERE k = 'demo_off'", off ? '1' : '0');
    else await run("INSERT INTO site_settings (k, v) VALUES ('demo_off', ?)", off ? '1' : '0');
  }
  app.post('/api/admin/demo/switch', admin, async (req, res) => {
    const off = req.body?.active === false;
    let changed = 0, cancelled = 0;
    if (off) {
      const ids = (await all("SELECT id FROM users WHERE is_demo = 1 AND approval = 'approved'")).map((r) => r.id);
      if (ids.length) {
        const list = ids.join(',');
        const open = await all(`SELECT id FROM bookings WHERE (provider_id IN (${list}) OR client_id IN (${list})) AND status IN ('pending', 'confirmed') AND date >= ?`, todayStr());
        for (const b of open) await run("UPDATE bookings SET status = 'cancelled' WHERE id = ?", b.id);
        if (open.length) h.bookingChanged?.(open.map((b) => b.id));
        cancelled = open.length;
        changed = (await run(`UPDATE users SET approval = 'hidden' WHERE id IN (${list})`)).changes;
        for (const id of ids) await endSessions(id);
      }
    } else {
      changed = (await run("UPDATE users SET approval = 'approved' WHERE is_demo = 1 AND approval = 'hidden'")).changes;
    }
    await setDemoSwitch(off);
    res.json({ off, changed, cancelled });
  });

  app.delete('/api/admin/demo', admin, async (req, res) => {
    const ids = (await all('SELECT id FROM users WHERE is_demo = 1')).map((r) => r.id);
    await deleteUsers(ids);
    res.json({ deleted: ids.length });
  });

  return { isAdminId };
}

