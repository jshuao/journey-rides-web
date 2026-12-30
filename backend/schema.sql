-- ─────────────────────────────────────────────────────────────
-- Web-only tables. The bot owns the public schema; this repo
-- owns the web schema and never alters the bot's tables.
-- Idempotent: applied on every startup.
-- ─────────────────────────────────────────────────────────────
CREATE SCHEMA IF NOT EXISTS web;

CREATE TABLE IF NOT EXISTS web.admin_users (
    id            SERIAL PRIMARY KEY,
    -- stored lowercase; logins are case-insensitive
    username      TEXT NOT NULL UNIQUE,
    -- argon2id
    password_hash TEXT NOT NULL,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS web.sessions (
    -- SHA-256 of the cookie token; the token itself is never stored
    token_hash TEXT PRIMARY KEY,
    admin_id   INTEGER NOT NULL REFERENCES web.admin_users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_web_sessions_admin ON web.sessions (admin_id);

-- Accounts made or reset from the website start with a temporary password
-- that has to be replaced at first sign-in.
ALTER TABLE web.admin_users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE web.admin_users ADD COLUMN IF NOT EXISTS created_by TEXT;

-- Contact details: the name and phone used when an admin is picked as a
-- ride's on-site POC. Admins with a phone appear in the POC list.
ALTER TABLE web.admin_users ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE web.admin_users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE web.admin_users ADD COLUMN IF NOT EXISTS is_poc BOOLEAN NOT NULL DEFAULT TRUE;
