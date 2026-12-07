// Admin API (/api/admin/*). Only the people whose email is in ADMIN_EMAIL, with that
// email confirmed, can use it. Everything here acts on real data, so each action is explicit.
import bcrypt from 'bcryptjs';
import { one, all, run, tx } from './db.js';
import { CATEGORY_IDS, CITIES } from './constants.js';
import { demoPractitioners } from './demo-data.js';
import { normaliseHandle, handleProblem } from './handles.js';
import { listCategories, clearCategoryCache, tidyName, NAME_RULES } from './categories.js';
import { todayStr } from './time.js';

export function registerAdmin(app, h) {
  const { fail, text, int, idParam, getMe, sendResetEmail, endSessions, isAdminEmail, SUPERADMIN_EMAIL, mailError, io } = h;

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
        newThisWeek: await n('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', weekAgo),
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
      where.push('(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.locality) LIKE ? OR LOWER(u.city) LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (filter === 'demo') where.push('u.is_demo = 1');
    if (filter === 'real') where.push('u.is_demo = 0');
    if (filter === 'unverified') where.push('u.email_verified = 0');
    const users = await all(`
      SELECT u.id, u.name, u.email, u.city, u.locality, u.is_provider, u.email_verified, u.is_demo, u.photo, u.avatar_hue, u.created_at,
        (SELECT COUNT(*) FROM skills s WHERE s.user_id = u.id AND s.active = 1) AS skill_count,
        (SELECT COUNT(*) FROM bookings b WHERE b.provider_id = u.id OR b.client_id = u.id) AS booking_count
      FROM users u ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.id DESC LIMIT 500`, ...params);
    res.json({ users: users.map((u) => ({ ...u, is_admin: isAdminEmail(u.email) })) });
  });

  app.get('/api/admin/users/:id', admin, async (req, res) => {
    const id = idParam(req.params.id);
    const u = await one(`SELECT id, name, email, tagline, bio, city, locality, languages, interests, is_provider, email_verified, is_demo, created_at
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
    await run(`UPDATE users SET name = ?, email = ?, tagline = ?, bio = ?, city = ?, locality = ?, languages = ?, is_provider = ?, email_verified = ? WHERE id = ?`,
      text(b.name, 60, { required: true, label: 'Name' }), email, text(b.tagline, 120, { label: 'Tagline' }), text(b.bio, 1500, { label: 'About' }),
      city, text(b.locality, 60, { label: 'Locality' }), text(b.languages, 100, { label: 'Languages' }),
      b.is_provider ? 1 : 0, b.email_verified ? 1 : 0, id);
    res.json({ ok: true });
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
          `INSERT INTO users (name, email, password_hash, tagline, bio, city, locality, languages, interests, avatar_hue, is_provider, email_verified, is_demo, created_at, handle)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, 1, 1, 1, ?, ?)`,
          p.name, p.email, hash, p.tagline, p.bio, p.city, p.locality, p.languages, p.hue, ago(5 + (i % 120)), freeHandle(p));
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

  app.delete('/api/admin/demo', admin, async (req, res) => {
    const ids = (await all('SELECT id FROM users WHERE is_demo = 1')).map((r) => r.id);
    await deleteUsers(ids);
    res.json({ deleted: ids.length });
  });

  return { isAdminId };
}

