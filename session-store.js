// express-session store backed by the app's database (MySQL or SQLite), so logins
// survive server restarts. Expired sessions are swept every hour.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import session from 'express-session';
import { one, run, dialect, dataDir } from './db.js';

const DAY = 864e5;

const UPSERT = dialect === 'mysql'
  ? 'INSERT INTO sessions (sid, sess, expires, user_id) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE sess = VALUES(sess), expires = VALUES(expires), user_id = VALUES(user_id)'
  : 'INSERT INTO sessions (sid, sess, expires, user_id) VALUES (?, ?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires, user_id = excluded.user_id';

export class DbStore extends session.Store {
  constructor({ ttl = 30 * DAY, sweepEvery = 60 * 60 * 1000 } = {}) {
    super();
    this.ttl = ttl;
    this.sweep();
    setInterval(() => this.sweep(), sweepEvery).unref();
  }

  expiry(sess) {
    const e = sess?.cookie?.expires;
    const t = e ? new Date(e).getTime() : NaN;
    return Number.isFinite(t) ? t : Date.now() + this.ttl;
  }

  sweep() {
    run('DELETE FROM sessions WHERE expires <= ?', Date.now()).catch(() => {});
  }

  get(sid, cb) {
    one('SELECT sess FROM sessions WHERE sid = ? AND expires > ?', sid, Date.now())
      .then((row) => cb(null, row ? JSON.parse(row.sess) : null), cb);
  }

  set(sid, sess, cb) {
    run(UPSERT, sid, JSON.stringify(sess), this.expiry(sess), sess?.userId ?? null)
      .then(() => cb?.(null), (e) => cb?.(e));
  }

  touch(sid, sess, cb) {
    run('UPDATE sessions SET expires = ? WHERE sid = ?', this.expiry(sess), sid)
      .then(() => cb?.(null), (e) => cb?.(e));
  }

  destroy(sid, cb) {
    run('DELETE FROM sessions WHERE sid = ?', sid).then(() => cb?.(null), (e) => cb?.(e));
  }
}

/**
 * The secret that signs login cookies. Uses SESSION_SECRET if set; otherwise
 * generates one once and keeps it in data/session-secret so cookies stay valid
 * across restarts. Keep that file private (it is inside the git-ignored data/).
 */
export function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(dataDir, 'session-secret');
  try {
    const s = fs.readFileSync(file, 'utf8').trim();
    if (s.length >= 32) return s;
  } catch { /* not created yet */ }
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}
