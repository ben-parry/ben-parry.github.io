-- Prayer app: accounts, sign-in codes, sessions, notes and prayer times
CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  name        TEXT,
  avatar      TEXT,              -- 'saint:<id>' or 'upload:<r2 key>'
  created_at  INTEGER NOT NULL
);
CREATE TABLE login_codes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX login_codes_email ON login_codes(email, created_at);
CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label       TEXT,
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE notes (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,     -- YYYY-MM-DD, the writer's local day
  text        TEXT NOT NULL DEFAULT '',
  updated_at  INTEGER NOT NULL,  -- client clock, decides which edit wins
  deleted     INTEGER NOT NULL DEFAULT 0,
  server_ts   INTEGER NOT NULL,  -- server clock, drives "what changed since"
  PRIMARY KEY (user_id, date)
);
CREATE INDEX notes_sync ON notes(user_id, server_ts);
CREATE TABLE prayer_sessions (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id          TEXT NOT NULL,
  start       TEXT NOT NULL,     -- local 'YYYY-MM-DDTHH:MM' (or date only)
  minutes     INTEGER NOT NULL,
  planned     INTEGER,
  bell        TEXT,
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  server_ts   INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX prayer_sessions_sync ON prayer_sessions(user_id, server_ts);
