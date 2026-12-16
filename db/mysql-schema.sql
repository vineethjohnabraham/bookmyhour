-- BookMyHour.in : MySQL / MariaDB tables
-- The app runs this automatically on start when DB_HOST is set, so importing it
-- by hand (phpMyAdmin > Import) is optional. Safe to run more than once.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name           VARCHAR(120)  NOT NULL,
  email          VARCHAR(191)  NOT NULL,             -- case-insensitive via collation
  password_hash  VARCHAR(255)  NOT NULL,
  tagline        VARCHAR(255)  NOT NULL DEFAULT '',
  bio            VARCHAR(1500) NOT NULL DEFAULT '',
  city           VARCHAR(80)   NOT NULL DEFAULT '',
  locality       VARCHAR(120)  NOT NULL DEFAULT '',
  languages      VARCHAR(255)  NOT NULL DEFAULT '',
  interests      VARCHAR(255)  NOT NULL DEFAULT '',  -- comma-separated category ids
  avatar_hue     SMALLINT      NOT NULL DEFAULT 280,
  photo          VARCHAR(255)  NOT NULL DEFAULT '',  -- /uploads/<file>.jpg or ''
  email_verified TINYINT(1)    NOT NULL DEFAULT 0,
  google_sub     VARCHAR(64)   NULL,                 -- Google account id when linked
  is_provider    TINYINT(1)    NOT NULL DEFAULT 0,
  is_demo        TINYINT(1)    NOT NULL DEFAULT 0,   -- sample account created from the admin page
  show_points    TINYINT(1)    NOT NULL DEFAULT 1,
  phone          VARCHAR(20)   NULL,                 -- private: the member and admins only (+919876543210); one account per number
  timezone       VARCHAR(64)   NOT NULL DEFAULT '',
  society_id     INT UNSIGNED  NULL,                 -- the apartment society they live in
  society_role   VARCHAR(10)   NOT NULL DEFAULT '',  -- member | committee | admin
  society_status VARCHAR(10)   NOT NULL DEFAULT '',  -- pending | approved | rejected (by their committee)
  flat           VARCHAR(30)   NOT NULL DEFAULT '',  -- flat / house number: their committee and site admins only
  visibility     VARCHAR(10)   NOT NULL DEFAULT 'public', -- public | society (only approved neighbours see them)
  last_seen      BIGINT        NULL,                 -- last time they used the site (ms since 1970)
  nudged_at      BIGINT        NULL,                 -- last "we miss you" email (ms)
  email_opt_out  TINYINT(1)    NOT NULL DEFAULT 0,   -- unsubscribed from news and reminders
  approval       VARCHAR(10)   NOT NULL DEFAULT 'approved', -- pending | approved | rejected (new sign-ups start as pending)
  handle         VARCHAR(30)   NULL,                -- custom page name: bookmyhour.in/<handle>
  lat            DOUBLE        NULL,                -- map position of their area (from the location search)
  lng            DOUBLE        NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_google (google_sub),
  UNIQUE KEY uq_users_handle (handle),
  UNIQUE KEY uq_users_phone (phone),
  KEY idx_users_society (society_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS skills (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  category    VARCHAR(32)  NOT NULL,
  title       VARCHAR(120) NOT NULL,
  description VARCHAR(600) NOT NULL DEFAULT '',
  price       INT UNSIGNED NOT NULL DEFAULT 0,       -- rupees per session
  duration    SMALLINT UNSIGNED NOT NULL DEFAULT 60, -- minutes
  mode        VARCHAR(16)  NOT NULL DEFAULT 'both',  -- online | in_person | both
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_skills_user (user_id),
  CONSTRAINT fk_skills_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Weekly recurring hours. weekday: 0 = Sunday ... 6 = Saturday
CREATE TABLE IF NOT EXISTS availability (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  weekday    TINYINT UNSIGNED NOT NULL,
  start_hour TINYINT UNSIGNED NOT NULL,
  end_hour   TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_avail_user (user_id, weekday),
  CONSTRAINT fk_avail_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bookings (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  skill_id    INT UNSIGNED NOT NULL,
  provider_id INT UNSIGNED NOT NULL,
  client_id   INT UNSIGNED NOT NULL,
  date        DATE         NOT NULL,                 -- provider local date
  start_min   SMALLINT UNSIGNED NOT NULL,            -- minutes since midnight
  end_min     SMALLINT UNSIGNED NOT NULL,
  mode        VARCHAR(16)  NOT NULL,                 -- online | in_person
  price       INT UNSIGNED NOT NULL DEFAULT 0,
  note        VARCHAR(500) NOT NULL DEFAULT '',
  status      VARCHAR(16)  NOT NULL DEFAULT 'pending', -- pending | confirmed | declined | cancelled
  series_id   VARCHAR(16)  NULL,                    -- same value for every session of a recurring booking
  series_rule VARCHAR(12)  NULL,                    -- weekly | biweekly
  review_asked TINYINT(1)  NOT NULL DEFAULT 0,       -- the member was emailed to rate it
  goal        VARCHAR(300) NOT NULL DEFAULT '',      -- what the member would like from it (for the host)
  about       VARCHAR(300) NOT NULL DEFAULT '',      -- a little about the member (for the host)
  linkedin    VARCHAR(200) NOT NULL DEFAULT '',      -- their LinkedIn profile, if they shared it
  meet_url    VARCHAR(200) NOT NULL DEFAULT '',      -- Google Meet link (online sessions)
  meet_event_id VARCHAR(160) NOT NULL DEFAULT '',    -- its Google Calendar event, to remove it if cancelled
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bookings_prov (provider_id, date),
  KEY idx_bookings_client (client_id),
  KEY idx_bookings_skill (skill_id),
  KEY idx_bookings_series (series_id),
  CONSTRAINT fk_bookings_skill    FOREIGN KEY (skill_id)    REFERENCES skills(id),
  CONSTRAINT fk_bookings_provider FOREIGN KEY (provider_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_bookings_client   FOREIGN KEY (client_id)   REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reviews (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id  INT UNSIGNED NOT NULL,
  provider_id INT UNSIGNED NOT NULL,
  client_id   INT UNSIGNED NOT NULL,
  rating      TINYINT UNSIGNED NOT NULL,             -- 1 to 5
  text        VARCHAR(600) NOT NULL DEFAULT '',
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reviews_booking (booking_id),
  KEY idx_reviews_prov (provider_id),
  CONSTRAINT fk_reviews_booking  FOREIGN KEY (booking_id)  REFERENCES bookings(id) ON DELETE CASCADE,
  CONSTRAINT fk_reviews_provider FOREIGN KEY (provider_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_reviews_client   FOREIGN KEY (client_id)   REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS messages (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  from_id    INT UNSIGNED NOT NULL,
  to_id      INT UNSIGNED NOT NULL,
  body       TEXT         NOT NULL,
  kind       VARCHAR(16)  NOT NULL DEFAULT 'text',   -- text | booking
  is_read    TINYINT(1)   NOT NULL DEFAULT 0,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_messages_pair (from_id, to_id),
  KEY idx_messages_to (to_id, is_read),
  CONSTRAINT fk_messages_from FOREIGN KEY (from_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_to   FOREIGN KEY (to_id)   REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One-time tokens for email verification and password reset (only a SHA-256 hash is stored)
-- Apartment societies. Created by site admins; residents join and their committee approves them.
CREATE TABLE IF NOT EXISTS societies (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  name       VARCHAR(80)   NOT NULL,
  slug       VARCHAR(40)   NOT NULL,                 -- bookmyhour.in/society/<slug>
  city       VARCHAR(60)   NOT NULL DEFAULT '',
  locality   VARCHAR(80)   NOT NULL DEFAULT '',
  about      VARCHAR(500)  NOT NULL DEFAULT '',
  active     TINYINT(1)    NOT NULL DEFAULT 1,
  status     VARCHAR(10)   NOT NULL DEFAULT 'live',  -- live | pending (a member asked to add it) | rejected
  requested_by INT UNSIGNED NULL,                    -- the member who asked to add it
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_societies_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pictures of a society (shown on its page; the cover also on its card)
CREATE TABLE IF NOT EXISTS society_photos (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  society_id INT UNSIGNED  NOT NULL,
  path       VARCHAR(120)  NOT NULL,                 -- /uploads/s3-ab12cd.jpg
  caption    VARCHAR(140)  NOT NULL DEFAULT '',
  is_cover   TINYINT(1)    NOT NULL DEFAULT 0,
  added_by   INT UNSIGNED  NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_society_photos (society_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Emails sent a few at a time in the background (broadcasts, "we miss you"), so the host's hourly limit holds
CREATE TABLE IF NOT EXISTS broadcasts (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  kind       VARCHAR(12)   NOT NULL DEFAULT 'broadcast', -- broadcast | nudge
  subject    VARCHAR(160)  NOT NULL,
  heading    VARCHAR(160)  NOT NULL,
  body       TEXT          NOT NULL,
  button     VARCHAR(60)   NOT NULL DEFAULT '',
  url        VARCHAR(300)  NOT NULL DEFAULT '',
  audience   VARCHAR(60)   NOT NULL DEFAULT '',
  features   VARCHAR(600)  NOT NULL DEFAULT '',    -- ",societies,profile-posters," (from features.js) it announced
  created_by INT UNSIGNED  NULL,
  created_at BIGINT        NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mail_queue (
  id           INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  broadcast_id INT UNSIGNED  NOT NULL,
  user_id      INT UNSIGNED  NOT NULL,
  claimed_at   BIGINT        NULL,
  sent_at      BIGINT        NULL,
  error        VARCHAR(200)  NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_mail_queue_todo (sent_at, claimed_at),
  KEY idx_mail_queue_broadcast (broadcast_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Areas people pick as their location: city + locality ('' = the city itself)
CREATE TABLE IF NOT EXISTS areas (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  city       VARCHAR(60)   NOT NULL,
  locality   VARCHAR(80)   NOT NULL DEFAULT '',
  state      VARCHAR(60)   NOT NULL DEFAULT '',
  lat        DOUBLE        NULL,
  lng        DOUBLE        NULL,
  source     VARCHAR(10)   NOT NULL DEFAULT 'seed',  -- seed | map | member
  added_by   INT UNSIGNED  NULL,
  hidden     TINYINT(1)    NOT NULL DEFAULT 0,       -- removed by an admin
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_areas (city, locality),
  KEY idx_areas_locality (locality)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_settings (
  k          VARCHAR(40)   NOT NULL,                 -- e.g. alert_emails
  v          VARCHAR(1000) NOT NULL DEFAULT '',
  PRIMARY KEY (k)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tokens (
  hash       CHAR(64)     NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  kind       VARCHAR(16)  NOT NULL,                  -- verify | reset
  expires    BIGINT       NOT NULL,                  -- epoch milliseconds
  used       TINYINT(1)   NOT NULL DEFAULT 0,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (hash),
  KEY idx_tokens_user (user_id, kind),
  CONSTRAINT fk_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Login sessions (so logins survive server restarts)
CREATE TABLE IF NOT EXISTS sessions (
  sid     VARCHAR(128) NOT NULL,
  sess    MEDIUMTEXT   NOT NULL,
  expires BIGINT       NOT NULL,                     -- epoch milliseconds
  user_id INT UNSIGNED NULL,
  PRIMARY KEY (sid),
  KEY idx_sessions_expires (expires),
  KEY idx_sessions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Practices people can offer. Built-in ones plus any a member adds (then everyone can use them).
CREATE TABLE IF NOT EXISTS categories (
  id         VARCHAR(40)  NOT NULL,                 -- e.g. yoga, pottery
  name       VARCHAR(60)  NOT NULL,
  blurb      VARCHAR(160) NOT NULL DEFAULT '',
  builtin    TINYINT(1)   NOT NULL DEFAULT 0,
  sort       SMALLINT     NOT NULL DEFAULT 100,
  created_by INT UNSIGNED NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Calendar sync. A private feed link any calendar app can subscribe to,
-- and an optional Google Calendar connection (refresh token is encrypted).
CREATE TABLE IF NOT EXISTS calendars (
  user_id         INT UNSIGNED NOT NULL,
  feed_token      CHAR(43)     NOT NULL,
  google_refresh  TEXT         NULL,
  google_email    VARCHAR(191) NULL,
  block_busy      TINYINT(1)   NOT NULL DEFAULT 1,   -- hide slots that are busy in Google Calendar
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_calendars_feed (feed_token),
  CONSTRAINT fk_calendars_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Google Calendar event created for each person in a booking
CREATE TABLE IF NOT EXISTS calendar_events (
  booking_id INT UNSIGNED NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  event_id   VARCHAR(255) NOT NULL,
  PRIMARY KEY (booking_id, user_id),
  CONSTRAINT fk_calev_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  CONSTRAINT fk_calev_user    FOREIGN KEY (user_id)    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
