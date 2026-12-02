-- Accounts signed in with xDev ID, their sessions, and their diagrams (bodies live in R2).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  -- The xDev ID subject; email and name are refreshed at each sign-in.
  sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  role TEXT,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  -- The last sign-in that found the account allowed (an xDev ID grant). xDev ID issues no refresh token, so access
  -- lasts GRANT_DAYS from here; every session and app token of the account stops after that until it signs in again.
  checked_at INTEGER NOT NULL
);

-- A signed-in browser (kind 'web', a cookie) or an installed app (kind 'app', a bearer token).
-- Only the SHA-256 of the token is kept.
CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('web', 'app')),
  label TEXT,
  created_at INTEGER NOT NULL,
  used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- A sign-in under way: the OIDC state and PKCE verifier, and where to go after it.
CREATE TABLE logins (
  state TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  return_to TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- One-time codes for an installed app (loopback sign-in with PKCE), kept as SHA-256.
CREATE TABLE codes (
  hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  label TEXT,
  expires_at INTEGER NOT NULL
);

CREATE TABLE docs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Bumped by every save; a save names the revision it started from, so two editors never overwrite each other.
  rev INTEGER NOT NULL,
  -- The R2 object holding this revision. Each save writes a new object and swaps it in only if `rev` still matches.
  blob TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX docs_user ON docs(user_id, updated_at DESC);

-- What follows the account besides diagrams (the personal node library).
CREATE TABLE prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
