// Apartment societies. Site admins create them and name each one's admin; the society admin adds
// committee members. Residents join (at sign-up or from their profile) and pick who sees them:
// everyone (public), or only approved neighbours (society). A new resident is approved by their
// committee first, then by a site admin.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { one, all, run, uploadDir } from './db.js';

const MAX_SOCIETY_PHOTOS = 12;
const MAX_SOCIETY_PHOTO_BYTES = 3 * 1024 * 1024;
const COVER_SQL = '(SELECT p.path FROM society_photos p WHERE p.society_id = s.id ORDER BY p.is_cover DESC, p.id LIMIT 1)';

export const SOCIETY_ROLES = ['member', 'committee', 'admin'];
export const VISIBILITY = ['public', 'society'];

const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

/** Who a viewer is, for deciding what they can see: their society (if their committee approved them) and admin rights. */
export async function viewerOf(userId, getMe) {
  if (!userId) return { id: 0, societyId: null, isAdmin: false };
  const u = await one('SELECT id, society_id, society_status FROM users WHERE id = ?', userId);
  const me = await getMe(userId);
  return { id: userId, societyId: u?.society_status === 'approved' ? u.society_id : null, isAdmin: !!me?.is_admin };
}

/**
 * SQL (and its parameter) for "members this viewer may see": approved, and either public or in
 * the viewer's own society. `t` is the users table alias ('' or 'u.').
 */
export function visibleTo(viewer, t = '') {
  return [`${t}approval = 'approved' AND (${t}visibility = 'public' OR (${t}society_id = ? AND ${t}society_status = 'approved'))`, viewer.societyId ?? -1];
}

/** Can this viewer see this member's page and book them? */
export function canSee(viewer, u) {
  if (!u) return false;
  if (viewer.isAdmin || viewer.id === u.id) return true;
  if (u.approval !== 'approved') return false;
  if (u.visibility !== 'society') return true;
  return !!viewer.societyId && u.society_status === 'approved' && Number(u.society_id) === Number(viewer.societyId);
}

export function registerSocieties(app, h) {
  const { fail, text, idParam, getMe, auth, sendMail, layout, APP_URL, mailError, limited, formatPhone, notifyCommitteeApproved, alertEmails, mailLog } = h;

  const society = async (id) => one('SELECT * FROM societies WHERE id = ?', id);
  const memberCount = async (id) => Number((await one("SELECT COUNT(*) AS n FROM users WHERE society_id = ? AND society_status = 'approved' AND approval = 'approved'", id)).n);
  const tidyFlat = (v) => text(v, 30, { label: 'Flat number' }).replace(/\s+/g, ' ');
  const visibilityOf = (v) => (v === 'society' ? 'society' : 'public');

  /** May this person run this society's approvals? Its committee and admin, and site admins. */
  async function manager(uid, sid) {
    const me = await getMe(uid);
    if (me?.is_admin) return { ...me, siteAdmin: true, societyAdmin: true };
    const u = await one('SELECT society_id, society_role, society_status FROM users WHERE id = ?', uid);
    if (u && Number(u.society_id) === Number(sid) && u.society_status === 'approved' && ['committee', 'admin'].includes(u.society_role)) {
      return { ...me, siteAdmin: false, societyAdmin: u.society_role === 'admin' };
    }
    return null;
  }

  /** Email a society's committee (and admin). */
  async function mailCommittee(sid, subject, heading, intro, button, url) {
    const s = await society(sid);
    const to = (await all("SELECT email FROM users WHERE society_id = ? AND society_status = 'approved' AND society_role IN ('committee', 'admin')", sid)).map((r) => r.email);
    if (!s || !to.length) return;
    await sendMail({ to: to.join(', '), subject, ...layout({ heading, intro, button, url, outro: `You get this email because you're on the committee of ${s.name} on bookmyhour.in.` }) });
  }

  /** Someone asked to join a society: tell its committee. */
  async function requestJoin(uid, sid, { flat, visibility }) {
    const s = await society(sid);
    if (!s || !s.active || s.status !== 'live') fail(404, 'Society not found');
    await run("UPDATE users SET society_id = ?, society_role = 'member', society_status = 'pending', flat = ?, visibility = ? WHERE id = ?",
      s.id, flat, visibility, uid);
    const u = await one('SELECT name, email, phone FROM users WHERE id = ?', uid);
    mailCommittee(s.id, `Join request for ${s.name}: ${u.name}`, `${u.name} wants to join ${s.name}`,
      [`Name: ${u.name}`, `Flat: ${flat || 'not given'}`, `Mobile: ${u.phone ? formatPhone(u.phone) : 'not given'}`, `Email: ${u.email}`, '',
        'Please check they live in your society, then approve or decline them on your society page.'].join('\n'),
      'Review the request', `${APP_URL}/society/${s.slug}?tab=manage`).catch(mailError);
  }

  // ---------- public ----------
  // Societies on the site, for the home page and the "Your society" pickers
  app.get('/api/societies', async (req, res) => {
    const rows = await all(`SELECT s.id, s.name, s.slug, s.city, s.locality, ${COVER_SQL} AS cover,
        (SELECT COUNT(*) FROM users u WHERE u.society_id = s.id AND u.society_status = 'approved' AND u.approval = 'approved') AS members
      FROM societies s WHERE s.active = 1 AND s.status = 'live' ORDER BY s.name`);
    res.set('Cache-Control', 'public, max-age=60').json({ societies: rows.map((r) => ({ ...r, members: Number(r.members) })) });
  });

  // One society's page. Residents (and site admins) also see who's in it; others see how to join.
  app.get('/api/societies/:slug', async (req, res) => {
    const s = await one("SELECT * FROM societies WHERE slug = ? AND active = 1 AND status = 'live'", String(req.params.slug).toLowerCase());
    if (!s) fail(404, 'Society not found');
    const uid = req.session.userId || 0;
    const me = uid ? await one('SELECT society_id, society_role, society_status, flat, visibility FROM users WHERE id = ?', uid) : null;
    const mine = me && Number(me.society_id) === s.id ? me : null;
    const mgr = uid ? await manager(uid, s.id) : null;
    const resident = mine?.society_status === 'approved' || !!mgr;
    res.json({
      society: { id: s.id, name: s.name, slug: s.slug, city: s.city, locality: s.locality, about: s.about, members: await memberCount(s.id),
        photos: await all('SELECT id, path, caption, is_cover FROM society_photos WHERE society_id = ? ORDER BY is_cover DESC, id', s.id) },
      me: { status: mine?.society_status || 'none', role: mine?.society_role || '', flat: mine?.flat || '', visibility: mine?.visibility || 'public',
        inOther: !!(me?.society_id && !mine && me.society_status !== 'rejected'), canManage: !!mgr, siteAdmin: !!mgr?.siteAdmin },
      committee: resident
        ? await all("SELECT id, name, society_role AS role FROM users WHERE society_id = ? AND society_status = 'approved' AND society_role IN ('committee', 'admin') ORDER BY society_role, name", s.id)
        : [],
    });
  });

  // Ask to join (from the society page or the profile)
  app.post('/api/societies/:id/join', auth, async (req, res) => {
    if (limited(`join:${req.uid}`, 10, 60 * 60e3)) fail(429, 'Too many requests. Please try again later.');
    const sid = idParam(req.params.id);
    const cur = await one('SELECT society_id, society_status, society_role FROM users WHERE id = ?', req.uid);
    if (Number(cur.society_id) === sid && cur.society_status === 'approved') fail(400, "You're already a member of this society");
    if (cur.society_role === 'admin' && cur.society_status === 'approved') fail(400, 'You run another society. Ask the site admin to move you.');
    await requestJoin(req.uid, sid, { flat: tidyFlat(req.body?.flat), visibility: visibilityOf(req.body?.visibility) });
    res.json({ user: await getMe(req.uid) });
  });

  // A member adds their apartment society. It goes live once a site admin checks it; they become its admin.
  app.post('/api/societies/request', auth, async (req, res) => {
    if (limited(`socreq:${req.uid}`, 3, 24 * 60 * 60e3)) fail(429, "You've asked to add a few societies today. Please try again tomorrow.");
    const b = req.body || {};
    const name = text(b.name, 80, { required: true, label: 'Society name' }).replace(/\s+/g, ' ');
    const city = text(b.city, 60, { required: true, label: 'City' });
    const locality = text(b.locality, 80, { label: 'Area' });
    const flat = tidyFlat(b.flat);
    if (!flat) fail(400, 'Please enter your flat or house number');
    if (name.length < 3) fail(400, 'Please enter the full name of your society');
    const me = await one('SELECT society_id, society_role, society_status FROM users WHERE id = ?', req.uid);
    if (me.society_role === 'admin' && me.society_status === 'approved') fail(400, 'You already run a society on bookmyhour');
    let slug = slugify(name);
    if (slug.length < 3) fail(400, 'Please enter the full name of your society');
    const same = await one('SELECT name, status, city FROM societies WHERE slug = ? OR (LOWER(name) = LOWER(?) AND LOWER(city) = LOWER(?))', slug, name, city);
    if (same?.status === 'live') fail(409, `${same.name} is already on bookmyhour. Choose it from the list to join.`);
    if (same?.status === 'pending') fail(409, `Someone has already asked to add ${same.name}. The bookmyhour team is checking it.`);
    for (let i = 2; await one('SELECT 1 FROM societies WHERE slug = ?', slug); i++) slug = `${slugify(name).slice(0, 36)}-${i}`;
    // One request at a time: an earlier one of theirs that's still waiting is withdrawn
    await run("UPDATE societies SET status = 'rejected', active = 0 WHERE status = 'pending' AND requested_by = ?", req.uid);
    const r = await run("INSERT INTO societies (name, slug, city, locality, about, active, status, requested_by) VALUES (?, ?, ?, ?, ?, 0, 'pending', ?)",
      name, slug, city, locality, text(b.about, 500, { label: 'About' }), req.uid);
    await run("UPDATE users SET society_id = ?, society_role = 'admin', society_status = 'pending', flat = ?, visibility = ? WHERE id = ?",
      r.insertId, flat, visibilityOf(b.visibility), req.uid);
    const u = await one('SELECT name, email, phone FROM users WHERE id = ?', req.uid);
    if (alertEmails().length) {
      sendMail({
        to: alertEmails().join(', '), subject: `New society to check: ${name}`,
        ...layout({
          heading: `${u.name} wants to add ${name}`,
          intro: [`Society: ${name}`, `Where: ${[locality, city].filter(Boolean).join(', ')}`, `Asked by: ${u.name} (${u.email}${u.phone ? `, ${formatPhone(u.phone)}` : ''}), flat ${flat}`, '',
            'Please check the apartment is real (and that they live there), then approve or decline it in the Societies tab. Once approved, they become its society admin and choose the committee.'].join('\n'),
          button: 'Review the society', url: `${APP_URL}/admin?tab=societies`,
          outro: 'You get this email because your address is set to receive admin alerts for the site.',
        }),
      }).catch(mailError);
    } else mailLog(`SKIPPED  new society request (${name}): no admin alert address set`);
    res.json({ user: await getMe(req.uid) });
  });

  // Their own flat number and who sees them
  app.put('/api/me/society', auth, async (req, res) => {
    const u = await one('SELECT society_id FROM users WHERE id = ?', req.uid);
    const visibility = visibilityOf(req.body?.visibility);
    if (visibility === 'society' && !u.society_id) fail(400, 'Join a society first to show yourself only to your society');
    await run('UPDATE users SET flat = ?, visibility = ? WHERE id = ?', tidyFlat(req.body?.flat), visibility, req.uid);
    res.json({ user: await getMe(req.uid) });
  });

  // Leave their society (they become public)
  app.post('/api/me/society/leave', auth, async (req, res) => {
    const u = await one('SELECT society_id, society_role, society_status FROM users WHERE id = ?', req.uid);
    if (u.society_role === 'admin' && u.society_status === 'approved') fail(400, "You're this society's admin. Ask the site admin to name a new admin first.");
    // Withdrawing a request to add a new society: drop the request too
    if (u.society_id) await run("UPDATE societies SET status = 'rejected', active = 0 WHERE id = ? AND status = 'pending' AND requested_by = ?", u.society_id, req.uid);
    await run("UPDATE users SET society_id = NULL, society_role = '', society_status = '', flat = '', visibility = 'public' WHERE id = ?", req.uid);
    res.json({ user: await getMe(req.uid) });
  });

  // ---------- committee ----------
  app.get('/api/societies/:id/manage', auth, async (req, res) => {
    const sid = idParam(req.params.id);
    const mgr = await manager(req.uid, sid);
    if (!mgr) fail(403, "Only this society's committee can see this");
    const cols = 'id, name, email, phone, flat, visibility, society_role AS role, society_status AS status, approval, photo, avatar_hue, created_at';
    res.json({
      pending: await all(`SELECT ${cols} FROM users WHERE society_id = ? AND society_status = 'pending' ORDER BY id`, sid),
      members: await all(`SELECT ${cols} FROM users WHERE society_id = ? AND society_status = 'approved' ORDER BY CASE society_role WHEN 'admin' THEN 0 WHEN 'committee' THEN 1 ELSE 2 END, name`, sid),
      you: { societyAdmin: mgr.societyAdmin, siteAdmin: mgr.siteAdmin },
    });
  });

  // Approve or decline a resident
  app.post('/api/societies/:id/members/:uid/decision', auth, async (req, res) => {
    const sid = idParam(req.params.id);
    const mgr = await manager(req.uid, sid);
    if (!mgr) fail(403, "Only this society's committee can do this");
    const u = await one('SELECT id, name, email, phone, city, locality, is_provider, approval, society_id, society_status FROM users WHERE id = ?', idParam(req.params.uid));
    if (!u || Number(u.society_id) !== sid || u.society_status !== 'pending') fail(404, 'No such request');
    const s = await society(sid);
    if (req.body?.decision === 'approve') {
      await run("UPDATE users SET society_status = 'approved' WHERE id = ?", u.id);
      if (u.approval === 'pending') notifyCommitteeApproved(u, s, mgr.name); // now it's the site admin's turn
      sendMail({ to: u.email, subject: `Welcome to ${s.name} on bookmyhour`, ...layout({
        heading: `${s.name} approved you`,
        intro: u.approval === 'pending'
          ? `Your committee confirmed you live in ${s.name}. The bookmyhour team will finish checking your account shortly.`
          : `Your committee confirmed you live in ${s.name}. You can now see and book your neighbours on the society page.`,
        button: 'Open your society page', url: `${APP_URL}/society/${s.slug}` }) }).catch(mailError);
    } else if (req.body?.decision === 'reject') {
      await run("UPDATE users SET society_status = 'rejected', society_role = '', visibility = 'public' WHERE id = ?", u.id);
      sendMail({ to: u.email, subject: `Your request to join ${s.name}`, ...layout({
        heading: `${s.name} couldn't confirm you`,
        intro: `The committee of ${s.name} couldn't confirm that you live there, so you haven't been added to the society. If this is a mistake, please speak to your committee and ask again from your profile.`,
        button: 'Open bookmyhour.in', url: `${APP_URL}/profile` }) }).catch(mailError);
    } else fail(400, 'Choose approve or reject');
    res.json({ ok: true });
  });

  // ---------- photos (committee and site admins) ----------
  // A JPEG (data URL, resized in the browser) and an optional caption. The first one becomes the cover.
  app.post('/api/societies/:id/photos', auth, express.json({ limit: '5mb' }), async (req, res) => {
    const sid = idParam(req.params.id);
    if (!(await manager(req.uid, sid))) fail(403, "Only this society's committee can add photos");
    if (limited(`socphoto:${req.uid}`, 40, 60 * 60e3)) fail(429, 'Too many photos at once. Please try again later.');
    const n = Number((await one('SELECT COUNT(*) AS n FROM society_photos WHERE society_id = ?', sid)).n);
    if (n >= MAX_SOCIETY_PHOTOS) fail(400, `A society can have up to ${MAX_SOCIETY_PHOTOS} photos. Remove one to add another.`);
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(String(req.body?.image || ''));
    if (!m) fail(400, 'Please choose a JPG, PNG or WebP photo');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > MAX_SOCIETY_PHOTO_BYTES) fail(413, 'That photo is too large. Please try a smaller one.');
    if (buf.length < 200 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) fail(400, "That doesn't look like a valid photo");
    const name = `s${sid}-${crypto.randomBytes(8).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(uploadDir, name), buf);
    await run('INSERT INTO society_photos (society_id, path, caption, is_cover, added_by) VALUES (?, ?, ?, ?, ?)',
      sid, `/uploads/${name}`, text(req.body?.caption, 140, { label: 'Caption' }), n === 0 ? 1 : 0, req.uid);
    res.json({ photos: await all('SELECT id, path, caption, is_cover FROM society_photos WHERE society_id = ? ORDER BY is_cover DESC, id', sid) });
  });

  // Change a caption, or make it the cover
  app.put('/api/societies/:id/photos/:pid', auth, async (req, res) => {
    const sid = idParam(req.params.id);
    if (!(await manager(req.uid, sid))) fail(403, "Only this society's committee can change photos");
    const p = await one('SELECT id FROM society_photos WHERE id = ? AND society_id = ?', idParam(req.params.pid), sid);
    if (!p) fail(404, 'Photo not found');
    if (typeof req.body?.caption === 'string') await run('UPDATE society_photos SET caption = ? WHERE id = ?', text(req.body.caption, 140, { label: 'Caption' }), p.id);
    if (req.body?.cover) {
      await run('UPDATE society_photos SET is_cover = 0 WHERE society_id = ?', sid);
      await run('UPDATE society_photos SET is_cover = 1 WHERE id = ?', p.id);
    }
    res.json({ photos: await all('SELECT id, path, caption, is_cover FROM society_photos WHERE society_id = ? ORDER BY is_cover DESC, id', sid) });
  });

  app.delete('/api/societies/:id/photos/:pid', auth, async (req, res) => {
    const sid = idParam(req.params.id);
    if (!(await manager(req.uid, sid))) fail(403, "Only this society's committee can remove photos");
    const p = await one('SELECT id, path, is_cover FROM society_photos WHERE id = ? AND society_id = ?', idParam(req.params.pid), sid);
    if (!p) fail(404, 'Photo not found');
    await run('DELETE FROM society_photos WHERE id = ?', p.id);
    if (String(p.path).startsWith('/uploads/')) fs.rm(path.join(uploadDir, path.basename(p.path)), { force: true }, () => {});
    // The cover went: the next photo takes over
    if (Number(p.is_cover)) {
      const next = await one('SELECT id FROM society_photos WHERE society_id = ? ORDER BY id LIMIT 1', sid);
      if (next) await run('UPDATE society_photos SET is_cover = 1 WHERE id = ?', next.id);
    }
    res.json({ photos: await all('SELECT id, path, caption, is_cover FROM society_photos WHERE society_id = ? ORDER BY is_cover DESC, id', sid) });
  });

  // Society admin: make someone committee, or back to member
  app.post('/api/societies/:id/members/:uid/role', auth, async (req, res) => {
    const sid = idParam(req.params.id);
    const mgr = await manager(req.uid, sid);
    if (!mgr?.societyAdmin) fail(403, "Only the society's admin can change the committee");
    const role = req.body?.role;
    if (!['committee', 'member', ...(mgr.siteAdmin ? ['admin'] : [])].includes(role)) fail(400, 'Choose committee or member');
    const u = await one('SELECT id, society_id, society_status, society_role FROM users WHERE id = ?', idParam(req.params.uid));
    if (!u || Number(u.society_id) !== sid || u.society_status !== 'approved') fail(404, 'Not a member of this society');
    if (u.society_role === 'admin' && !mgr.siteAdmin) fail(403, 'Only the site admin can change the society admin');
    await run('UPDATE users SET society_role = ? WHERE id = ?', role, u.id);
    res.json({ ok: true });
  });

  // Committee: remove someone from the society (they become public)
  app.post('/api/societies/:id/members/:uid/remove', auth, async (req, res) => {
    const sid = idParam(req.params.id);
    const mgr = await manager(req.uid, sid);
    if (!mgr) fail(403, "Only this society's committee can do this");
    const u = await one('SELECT id, society_id, society_role FROM users WHERE id = ?', idParam(req.params.uid));
    if (!u || Number(u.society_id) !== sid) fail(404, 'Not a member of this society');
    if (u.id === req.uid) fail(400, "You can't remove yourself here");
    if (['admin', 'committee'].includes(u.society_role) && !mgr.societyAdmin) fail(403, 'Only the society admin can remove committee members');
    if (u.society_role === 'admin' && !mgr.siteAdmin) fail(403, 'Only the site admin can remove the society admin');
    await run("UPDATE users SET society_id = NULL, society_role = '', society_status = '', flat = '', visibility = 'public' WHERE id = ?", u.id);
    res.json({ ok: true });
  });

  // ---------- site admins ----------
  async function siteAdmin(req) {
    const me = await getMe(req.uid);
    if (!me?.is_admin) fail(403, 'Admins only');
    return me;
  }
  /** Put this member in charge of a society (moves them into it, approved). */
  async function makeAdmin(sid, email) {
    const e = String(email || '').trim().toLowerCase();
    if (!e) return;
    const u = await one('SELECT id FROM users WHERE email = ?', e);
    if (!u) fail(404, `No member with the email ${e}. Ask them to join bookmyhour first.`);
    await run("UPDATE users SET society_id = ?, society_role = 'admin', society_status = 'approved' WHERE id = ?", sid, u.id);
  }

  app.get('/api/admin/societies', auth, async (req, res) => {
    await siteAdmin(req);
    const rows = await all(`SELECT s.*, ${COVER_SQL} AS cover,
        (SELECT COUNT(*) FROM users u WHERE u.society_id = s.id AND u.society_status = 'approved') AS members,
        (SELECT COUNT(*) FROM users u WHERE u.society_id = s.id AND u.society_status = 'pending') AS pending,
        r.name AS requested_by_name, r.email AS requested_by_email, r.phone AS requested_by_phone, r.flat AS requested_by_flat
      FROM societies s LEFT JOIN users r ON r.id = s.requested_by
      ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'live' THEN 1 ELSE 2 END, s.active DESC, s.name`);
    const admins = await all("SELECT society_id, name, email, society_role AS role FROM users WHERE society_id IS NOT NULL AND society_status = 'approved' AND society_role IN ('admin', 'committee') ORDER BY name");
    res.json({ societies: rows.map((s) => ({ ...s, active: !!Number(s.active), members: Number(s.members), pending: Number(s.pending),
      committee: admins.filter((a) => Number(a.society_id) === s.id).map(({ society_id, ...a }) => a) })) });
  });

  app.post('/api/admin/societies', auth, async (req, res) => {
    await siteAdmin(req);
    const b = req.body || {};
    const name = text(b.name, 80, { required: true, label: 'Society name' });
    let slug = slugify(b.slug || name);
    if (slug.length < 3) fail(400, 'Please give the society a longer name');
    for (let i = 2; await one('SELECT 1 FROM societies WHERE slug = ?', slug); i++) slug = `${slugify(b.slug || name).slice(0, 36)}-${i}`;
    if (b.adminEmail && !(await one('SELECT 1 FROM users WHERE email = ?', String(b.adminEmail).trim().toLowerCase()))) {
      fail(404, `No member with the email ${String(b.adminEmail).trim()}. Ask them to join bookmyhour first, or leave it empty for now.`);
    }
    const r = await run('INSERT INTO societies (name, slug, city, locality, about) VALUES (?, ?, ?, ?, ?)',
      name, slug, text(b.city, 60, { label: 'City' }), text(b.locality, 80, { label: 'Area' }), text(b.about, 500, { label: 'About' }));
    await makeAdmin(r.insertId, b.adminEmail);
    res.json({ society: await society(r.insertId) });
  });

  // Approve (it goes live, the member who asked runs it) or decline a member's request to add a society
  app.post('/api/admin/societies/:id/decision', auth, async (req, res) => {
    await siteAdmin(req);
    const s = await society(idParam(req.params.id));
    if (!s || s.status !== 'pending') fail(404, 'No such request');
    const asker = s.requested_by ? await one('SELECT id, name, email, society_id FROM users WHERE id = ?', s.requested_by) : null;
    const stillTheirs = asker && Number(asker.society_id) === s.id;
    if (req.body?.decision === 'approve') {
      await run("UPDATE societies SET status = 'live', active = 1 WHERE id = ?", s.id);
      if (stillTheirs) await run("UPDATE users SET society_role = 'admin', society_status = 'approved' WHERE id = ?", asker.id);
      if (asker) sendMail({ to: asker.email, subject: `${s.name} is now on bookmyhour`, ...layout({
        heading: `${s.name} is live`,
        intro: `Thanks for adding ${s.name}. You're its society admin: add committee members, and approve neighbours as they join. Share the society page with your residents.`,
        button: 'Open your society page', url: `${APP_URL}/society/${s.slug}?tab=manage` }) }).catch(mailError);
    } else if (req.body?.decision === 'reject') {
      await run("UPDATE societies SET status = 'rejected', active = 0 WHERE id = ?", s.id);
      if (stillTheirs) await run("UPDATE users SET society_id = NULL, society_role = '', society_status = '', flat = '', visibility = 'public' WHERE id = ?", asker.id);
      if (asker) sendMail({ to: asker.email, subject: `About ${s.name} on bookmyhour`, ...layout({
        heading: `We couldn't add ${s.name}`,
        intro: `We couldn't confirm ${s.name} as an apartment society, so it hasn't been added. If you think this is a mistake, reply to this email with a few details (address, number of homes, the association's contact) and we'll take another look.`,
        button: 'Open bookmyhour.in', url: `${APP_URL}/profile` }) }).catch(mailError);
    } else fail(400, 'Choose approve or reject');
    res.json({ ok: true });
  });

  app.put('/api/admin/societies/:id', auth, async (req, res) => {
    await siteAdmin(req);
    const s = await society(idParam(req.params.id));
    if (!s) fail(404, 'Society not found');
    const b = req.body || {};
    if (s.status !== 'live') fail(400, 'Approve or decline this society first');
    await run('UPDATE societies SET name = ?, city = ?, locality = ?, about = ?, active = ? WHERE id = ?',
      text(b.name, 80, { required: true, label: 'Society name' }), text(b.city, 60, { label: 'City' }), text(b.locality, 80, { label: 'Area' }),
      text(b.about, 500, { label: 'About' }), b.active === false ? 0 : 1, s.id);
    if (b.adminEmail) await makeAdmin(s.id, b.adminEmail);
    res.json({ society: await society(s.id) });
  });
}
