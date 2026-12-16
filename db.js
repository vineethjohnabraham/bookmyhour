// Database layer with one async API for two engines:
// - MySQL / MariaDB when DB_HOST is set (the live site, e.g. cPanel)
// - SQLite (Node's built-in node:sqlite, file data/bookmyhour.db) otherwise, for local development
//
//   await one(sql, ...params)   -> first row or undefined
//   await all(sql, ...params)   -> array of rows
//   await run(sql, ...params)   -> { insertId, changes }
//   await tx(async (q) => { await q.run(...) })   -> runs in a transaction
//
// Queries use `?` placeholders and SQL that works on both engines.
// Times come back as ISO strings ("2026-12-07T10:30:00Z") and dates as "YYYY-MM-DD" on both.
import fs from 'node:fs';
import path from 'node:path';

export const dataDir = process.env.DATA_DIR || path.join(import.meta.dirname, 'data');
export const uploadDir = path.join(dataDir, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

export const dialect = process.env.DB_HOST ? 'mysql' : 'sqlite';

let impl;

// ---------------------------------------------------------------- MySQL
async function mysqlImpl() {
  const mysql = (await import('mysql2/promise')).default;
  const ISO_Z = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.\d+)?Z$/;
  // ISO timestamps from JS ("…T…Z") become MySQL DATETIME text in UTC.
  const fix = (params) => params.map((p) => (typeof p === 'string' && ISO_Z.test(p) ? p.replace(ISO_Z, '$1 $2') : p));
  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4',
    connectionLimit: Number(process.env.DB_POOL) || 8,
    waitForConnections: true,
    enableKeepAlive: true,
    dateStrings: true,
    typeCast(field, next) {
      if (field.type === 'TIMESTAMP' || field.type === 'DATETIME') {
        const v = field.string();
        return v ? `${v.replace(' ', 'T').slice(0, 19)}Z` : v;
      }
      if (field.type === 'NEWDECIMAL' || field.type === 'DECIMAL') {
        const v = field.string();
        return v === null ? null : Number(v);
      }
      return next();
    },
  });
  // Store and read every timestamp in UTC, whatever the server's own timezone is.
  pool.on('connection', (conn) => { conn.query("SET time_zone = '+00:00'"); });

  const make = (c) => ({
    one: async (sql, ...p) => (await c.query(sql, fix(p)))[0][0],
    all: async (sql, ...p) => (await c.query(sql, fix(p)))[0],
    run: async (sql, ...p) => {
      const [r] = await c.query(sql, fix(p));
      return { insertId: r.insertId, changes: r.affectedRows };
    },
  });

  return {
    ...make(pool),
    async tx(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const out = await fn(make(conn));
        await conn.commit();
        return out;
      } catch (e) {
        await conn.rollback().catch(() => {});
        throw e;
      } finally {
        conn.release();
      }
    },
    async init() {
      const schema = fs.readFileSync(path.join(import.meta.dirname, 'db', 'mysql-schema.sql'), 'utf8')
        .replace(/--[^\n]*/g, '')
        .split(/;\s*(?:\n|$)/).map((s) => s.trim()).filter(Boolean);
      for (const stmt of schema) await pool.query(stmt);

      // Upgrades for tables created from an earlier version of the schema
      const cols = await pool.query(
        'SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS d FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()');
      const has = new Map(cols[0].map((r) => [`${r.t}.${r.c}`, r.d]));
      if (!has.has('bookings.series_id')) {
        await pool.query('ALTER TABLE bookings ADD COLUMN series_id VARCHAR(16) NULL, ADD COLUMN series_rule VARCHAR(12) NULL, ADD KEY idx_bookings_series (series_id)');
      }
      if (!has.has('users.lat')) {
        await pool.query('ALTER TABLE users ADD COLUMN lat DOUBLE NULL, ADD COLUMN lng DOUBLE NULL');
      }
      if (!has.has('users.handle')) {
        await pool.query('ALTER TABLE users ADD COLUMN handle VARCHAR(30) NULL, ADD UNIQUE KEY uq_users_handle (handle)');
      }
      if (!has.has('users.is_demo')) {
        await pool.query('ALTER TABLE users ADD COLUMN is_demo TINYINT(1) NOT NULL DEFAULT 0');
      }
      // New members wait for an admin to approve them; everyone who joined before this is approved.
      if (!has.has('users.approval')) {
        await pool.query("ALTER TABLE users ADD COLUMN approval VARCHAR(10) NOT NULL DEFAULT 'approved'");
      }
      if (!has.has('users.phone')) {
        await pool.query("ALTER TABLE users ADD COLUMN phone VARCHAR(20) NOT NULL DEFAULT ''");
      }
      // One account per mobile number: blanks become NULL so they don't clash, then a unique key.
      const [[ph]] = await pool.query(
        "SELECT IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'phone'");
      if (ph && ph.n === 'NO') await pool.query('ALTER TABLE users MODIFY phone VARCHAR(20) NULL DEFAULT NULL');
      await pool.query("UPDATE users SET phone = NULL WHERE phone = ''");
      const [[idx]] = await pool.query(
        "SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'uq_users_phone'");
      if (!Number(idx.n)) await addPhoneKey(() => pool.query('ALTER TABLE users ADD UNIQUE KEY uq_users_phone (phone)'),
        async () => (await pool.query('SELECT phone, GROUP_CONCAT(id) AS ids FROM users WHERE phone IS NOT NULL GROUP BY phone HAVING COUNT(*) > 1'))[0]);
      if (has.has('societies.id') && !has.has('societies.status')) {
        await pool.query("ALTER TABLE societies ADD COLUMN status VARCHAR(10) NOT NULL DEFAULT 'live', ADD COLUMN requested_by INT UNSIGNED NULL");
      }
      if (has.has('broadcasts.id') && !has.has('broadcasts.features')) await pool.query("ALTER TABLE broadcasts ADD COLUMN features VARCHAR(600) NOT NULL DEFAULT ''");
      if (!has.has('users.last_seen')) {
        await pool.query('ALTER TABLE users ADD COLUMN last_seen BIGINT NULL, ADD COLUMN nudged_at BIGINT NULL, ADD COLUMN email_opt_out TINYINT(1) NOT NULL DEFAULT 0');
      }
      if (!has.has('bookings.meet_url')) await pool.query("ALTER TABLE bookings ADD COLUMN meet_url VARCHAR(200) NOT NULL DEFAULT '', ADD COLUMN meet_event_id VARCHAR(160) NOT NULL DEFAULT ''");
      if (!has.has('bookings.goal')) {
        await pool.query("ALTER TABLE bookings ADD COLUMN goal VARCHAR(300) NOT NULL DEFAULT '', ADD COLUMN about VARCHAR(300) NOT NULL DEFAULT '', ADD COLUMN linkedin VARCHAR(200) NOT NULL DEFAULT ''");
      }
      if (!has.has('bookings.review_asked')) await pool.query('ALTER TABLE bookings ADD COLUMN review_asked TINYINT(1) NOT NULL DEFAULT 0');
      if (!has.has('users.society_id')) {
        await pool.query(`ALTER TABLE users ADD COLUMN society_id INT UNSIGNED NULL, ADD COLUMN society_role VARCHAR(10) NOT NULL DEFAULT '',
          ADD COLUMN society_status VARCHAR(10) NOT NULL DEFAULT '', ADD COLUMN flat VARCHAR(30) NOT NULL DEFAULT '',
          ADD COLUMN visibility VARCHAR(10) NOT NULL DEFAULT 'public', ADD KEY idx_users_society (society_id)`);
      }
      if (!has.has('users.timezone')) {
        await pool.query("ALTER TABLE users ADD COLUMN timezone VARCHAR(64) NOT NULL DEFAULT ''");
      }
      if (!has.has('users.show_points')) {
        await pool.query('ALTER TABLE users ADD COLUMN show_points TINYINT(1) NOT NULL DEFAULT 1');
      }
      if (!has.has('sessions.user_id')) {
        await pool.query('ALTER TABLE sessions ADD COLUMN user_id INT UNSIGNED NULL, ADD KEY idx_sessions_user (user_id)');
      }
      const widen = [['users', 'bio', 1500], ['skills', 'description', 600], ['bookings', 'note', 500], ['reviews', 'text', 600]];
      for (const [t, c, n] of widen) {
        if (has.get(`${t}.${c}`) === 'text') await pool.query(`ALTER TABLE ${t} MODIFY ${c} VARCHAR(${n}) NOT NULL DEFAULT ''`);
      }
    },
    async reset() {
      await pool.query('DELETE FROM categories WHERE builtin = 0').catch(() => {});
      const tables = ['calendar_events', 'calendars', 'sessions', 'tokens', 'reviews', 'messages', 'bookings', 'availability', 'skills', 'users'];
      const conn = await pool.getConnection();
      try {
        for (const t of tables) await conn.query(`DELETE FROM ${t}`);
        for (const t of tables) await conn.query(`ALTER TABLE ${t} AUTO_INCREMENT = 1`).catch(() => {});
      } finally { conn.release(); }
    },
    close: () => pool.end(),
  };
}

// ---------------------------------------------------------------- SQLite
async function sqliteImpl() {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'bookmyhour.db'));

  const make = () => ({
    one: async (sql, ...p) => db.prepare(sql).get(...p),
    all: async (sql, ...p) => db.prepare(sql).all(...p),
    run: async (sql, ...p) => {
      const r = db.prepare(sql).run(...p);
      return { insertId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
  });
  // SQLite calls run synchronously, so a transaction can't interleave with other requests
  // as long as the callback only awaits these queries.
  let txChain = Promise.resolve();

  return {
    ...make(),
    tx(fn) {
      const job = txChain.then(async () => {
        db.exec('BEGIN');
        try {
          const out = await fn(make());
          db.exec('COMMIT');
          return out;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      });
      txChain = job.catch(() => {});
      return job;
    },
    async init() {
      db.exec(SQLITE_SCHEMA);
      const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      const userCols = cols('users');
      if (!userCols.includes('photo')) db.exec("ALTER TABLE users ADD COLUMN photo TEXT NOT NULL DEFAULT ''");
      if (!userCols.includes('email_verified')) {
        // Accounts created before verification existed are treated as verified.
        db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0; UPDATE users SET email_verified = 1;');
      }
      if (!userCols.includes('google_sub')) db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT');
      if (!userCols.includes('is_demo')) db.exec('ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');
      if (!userCols.includes('handle')) db.exec('ALTER TABLE users ADD COLUMN handle TEXT');
      if (!userCols.includes('phone')) db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
      await addPhoneKey(() => db.exec("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_phone ON users(phone) WHERE phone <> ''"),
        () => db.prepare("SELECT phone, GROUP_CONCAT(id) AS ids FROM users WHERE phone <> '' GROUP BY phone HAVING COUNT(*) > 1").all());
      if (!cols('societies').includes('status')) db.exec("ALTER TABLE societies ADD COLUMN status TEXT NOT NULL DEFAULT 'live'; ALTER TABLE societies ADD COLUMN requested_by INTEGER;");
      if (!userCols.includes('society_id')) {
        db.exec(`ALTER TABLE users ADD COLUMN society_id INTEGER; ALTER TABLE users ADD COLUMN society_role TEXT NOT NULL DEFAULT '';
          ALTER TABLE users ADD COLUMN society_status TEXT NOT NULL DEFAULT ''; ALTER TABLE users ADD COLUMN flat TEXT NOT NULL DEFAULT '';
          ALTER TABLE users ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public';`);
      }
      if (!userCols.includes('timezone')) db.exec("ALTER TABLE users ADD COLUMN timezone TEXT NOT NULL DEFAULT ''");
      if (!userCols.includes('show_points')) db.exec('ALTER TABLE users ADD COLUMN show_points INTEGER NOT NULL DEFAULT 1');
      if (!userCols.includes('approval')) db.exec("ALTER TABLE users ADD COLUMN approval TEXT NOT NULL DEFAULT 'approved'");
      if (!userCols.includes('lat')) db.exec('ALTER TABLE users ADD COLUMN lat REAL; ALTER TABLE users ADD COLUMN lng REAL;');
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_handle ON users(handle) WHERE handle IS NOT NULL');
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub) WHERE google_sub IS NOT NULL');
      if (!cols('sessions').includes('user_id')) db.exec('ALTER TABLE sessions ADD COLUMN user_id INTEGER');
      if (!cols('broadcasts').includes('features')) db.exec("ALTER TABLE broadcasts ADD COLUMN features TEXT NOT NULL DEFAULT ''");
      if (!userCols.includes('last_seen')) db.exec('ALTER TABLE users ADD COLUMN last_seen INTEGER; ALTER TABLE users ADD COLUMN nudged_at INTEGER; ALTER TABLE users ADD COLUMN email_opt_out INTEGER NOT NULL DEFAULT 0;');
      if (!cols('bookings').includes('meet_url')) db.exec("ALTER TABLE bookings ADD COLUMN meet_url TEXT NOT NULL DEFAULT ''; ALTER TABLE bookings ADD COLUMN meet_event_id TEXT NOT NULL DEFAULT '';");
      if (!cols('bookings').includes('goal')) db.exec("ALTER TABLE bookings ADD COLUMN goal TEXT NOT NULL DEFAULT ''; ALTER TABLE bookings ADD COLUMN about TEXT NOT NULL DEFAULT ''; ALTER TABLE bookings ADD COLUMN linkedin TEXT NOT NULL DEFAULT '';");
      if (!cols('bookings').includes('review_asked')) db.exec('ALTER TABLE bookings ADD COLUMN review_asked INTEGER NOT NULL DEFAULT 0');
      if (!cols('bookings').includes('series_id')) db.exec('ALTER TABLE bookings ADD COLUMN series_id TEXT; ALTER TABLE bookings ADD COLUMN series_rule TEXT;');
      db.exec('CREATE INDEX IF NOT EXISTS idx_bookings_series ON bookings(series_id)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');
      db.exec("UPDATE sessions SET user_id = json_extract(sess, '$.userId') WHERE user_id IS NULL");
    },
    async reset() {
      db.exec(`
        DELETE FROM calendar_events; DELETE FROM calendars; DELETE FROM categories WHERE builtin = 0;
        DELETE FROM sessions; DELETE FROM tokens; -- user ids are reused after a reset, so old logins must go
        DELETE FROM reviews; DELETE FROM messages; DELETE FROM bookings;
        DELETE FROM availability; DELETE FROM skills; DELETE FROM users;
        DELETE FROM sqlite_sequence;`);
    },
    close: async () => db.close(),
  };
}

const SQLITE_SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    tagline       TEXT NOT NULL DEFAULT '',
    bio           TEXT NOT NULL DEFAULT '',
    city          TEXT NOT NULL DEFAULT '',
    locality      TEXT NOT NULL DEFAULT '',
    languages     TEXT NOT NULL DEFAULT '',
    interests     TEXT NOT NULL DEFAULT '',
    avatar_hue    INTEGER NOT NULL DEFAULT 280,
    photo         TEXT NOT NULL DEFAULT '',
    email_verified INTEGER NOT NULL DEFAULT 0,
    google_sub    TEXT,
    is_provider   INTEGER NOT NULL DEFAULT 0,
    is_demo       INTEGER NOT NULL DEFAULT 0,
    approval      TEXT NOT NULL DEFAULT 'approved',
    show_points   INTEGER NOT NULL DEFAULT 1,
    phone         TEXT NOT NULL DEFAULT '',
    timezone      TEXT NOT NULL DEFAULT '',
    society_id    INTEGER,
    society_role  TEXT NOT NULL DEFAULT '',
    society_status TEXT NOT NULL DEFAULT '',
    flat          TEXT NOT NULL DEFAULT '',
    visibility    TEXT NOT NULL DEFAULT 'public',
    last_seen     INTEGER,
    nudged_at     INTEGER,
    email_opt_out INTEGER NOT NULL DEFAULT 0,
    handle        TEXT,
    lat           REAL,
    lng           REAL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS skills (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category    TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price       INTEGER NOT NULL DEFAULT 0,
    duration    INTEGER NOT NULL DEFAULT 60,
    mode        TEXT NOT NULL DEFAULT 'both',
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS availability (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    weekday    INTEGER NOT NULL,
    start_hour INTEGER NOT NULL,
    end_hour   INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    skill_id    INTEGER NOT NULL REFERENCES skills(id),
    provider_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date        TEXT NOT NULL,
    start_min   INTEGER NOT NULL,
    end_min     INTEGER NOT NULL,
    mode        TEXT NOT NULL,
    price       INTEGER NOT NULL DEFAULT 0,
    note        TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'pending',
    series_id   TEXT,
    series_rule TEXT,
    review_asked INTEGER NOT NULL DEFAULT 0,
    goal        TEXT NOT NULL DEFAULT '',
    about       TEXT NOT NULL DEFAULT '',
    linkedin    TEXT NOT NULL DEFAULT '',
    meet_url    TEXT NOT NULL DEFAULT '',
    meet_event_id TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS reviews (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id  INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
    provider_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating      INTEGER NOT NULL,
    text        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    from_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body       TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'text',
    is_read    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS societies (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    slug       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    city       TEXT NOT NULL DEFAULT '',
    locality   TEXT NOT NULL DEFAULT '',
    about      TEXT NOT NULL DEFAULT '',
    active     INTEGER NOT NULL DEFAULT 1,
    status     TEXT NOT NULL DEFAULT 'live',
    requested_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS broadcasts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind       TEXT NOT NULL DEFAULT 'broadcast',
    subject    TEXT NOT NULL,
    heading    TEXT NOT NULL,
    body       TEXT NOT NULL,
    button     TEXT NOT NULL DEFAULT '',
    url        TEXT NOT NULL DEFAULT '',
    audience   TEXT NOT NULL DEFAULT '',
    features   TEXT NOT NULL DEFAULT '',
    created_by INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS mail_queue (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    broadcast_id INTEGER NOT NULL,
    user_id      INTEGER NOT NULL,
    claimed_at   INTEGER,
    sent_at      INTEGER,
    error        TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_mail_queue_todo ON mail_queue(sent_at, claimed_at);
  CREATE INDEX IF NOT EXISTS idx_mail_queue_broadcast ON mail_queue(broadcast_id);
  CREATE TABLE IF NOT EXISTS society_photos (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    society_id INTEGER NOT NULL,
    path       TEXT NOT NULL,
    caption    TEXT NOT NULL DEFAULT '',
    is_cover   INTEGER NOT NULL DEFAULT 0,
    added_by   INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE INDEX IF NOT EXISTS idx_society_photos ON society_photos(society_id);
  CREATE TABLE IF NOT EXISTS areas (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    city       TEXT NOT NULL COLLATE NOCASE,
    locality   TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
    state      TEXT NOT NULL DEFAULT '',
    lat        REAL,
    lng        REAL,
    source     TEXT NOT NULL DEFAULT 'seed',
    added_by   INTEGER,
    hidden     INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    UNIQUE (city, locality)
  );
  CREATE TABLE IF NOT EXISTS site_settings (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS tokens (
    hash       TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    expires    INTEGER NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    sid     TEXT PRIMARY KEY,
    sess    TEXT NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS categories (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    blurb      TEXT NOT NULL DEFAULT '',
    builtin    INTEGER NOT NULL DEFAULT 0,
    sort       INTEGER NOT NULL DEFAULT 100,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS calendars (
    user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    feed_token     TEXT NOT NULL UNIQUE,
    google_refresh TEXT,
    google_email   TEXT,
    block_busy     INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS calendar_events (
    booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_id   TEXT NOT NULL,
    PRIMARY KEY (booking_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_tokens_user     ON tokens(user_id, kind);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);
  CREATE INDEX IF NOT EXISTS idx_skills_user     ON skills(user_id);
  CREATE INDEX IF NOT EXISTS idx_avail_user      ON availability(user_id, weekday);
  CREATE INDEX IF NOT EXISTS idx_bookings_prov   ON bookings(provider_id, date);
  CREATE INDEX IF NOT EXISTS idx_bookings_client ON bookings(client_id);
  CREATE INDEX IF NOT EXISTS idx_reviews_prov    ON reviews(provider_id);
  CREATE INDEX IF NOT EXISTS idx_messages_pair   ON messages(from_id, to_id);
  CREATE INDEX IF NOT EXISTS idx_messages_to     ON messages(to_id, is_read);
`;

// ---------------------------------------------------------------- public API
impl = dialect === 'mysql' ? await mysqlImpl() : await sqliteImpl();
await impl.init();

/**
 * Add the one-account-per-mobile-number key. If old accounts already share a number the key can't be
 * added yet: say which ones in the log (the sign-up and profile checks still stop new duplicates).
 */
async function addPhoneKey(create, duplicates) {
  try { await create(); } catch (e) {
    const dups = await duplicates();
    if (!dups.length) throw e;
    console.warn(`⚠️  Mobile numbers used by more than one account, so they can't be made unique yet. Fix these in the admin page: ${
      dups.map((d) => `${d.phone} (accounts ${d.ids})`).join('; ')}`);
  }
}

/** Stored value for "no mobile number": NULL in MySQL (so the unique key ignores it), '' in SQLite. */
export const NO_PHONE = dialect === 'mysql' ? null : '';

export const one = (sql, ...p) => impl.one(sql, ...p);
export const all = (sql, ...p) => impl.all(sql, ...p);
export const run = (sql, ...p) => impl.run(sql, ...p);
export const tx = (fn) => impl.tx(fn);
export const resetData = () => impl.reset();
export const closeDb = () => impl.close();
