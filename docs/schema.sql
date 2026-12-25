CREATE TABLE IF NOT EXISTS nhost_sessions (
 id text PRIMARY KEY, payload text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS nhost_session_expiry ON nhost_sessions(expires_at);
CREATE TABLE IF NOT EXISTS nhost_outbox (
 id text PRIMARY KEY, event jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','done','dead')),
 attempt integer NOT NULL DEFAULT 0, available bigint NOT NULL, lease uuid
);
CREATE INDEX IF NOT EXISTS nhost_ready ON nhost_outbox(available,id) WHERE status IN ('pending','running');
