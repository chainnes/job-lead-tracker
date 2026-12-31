CREATE TABLE IF NOT EXISTS job_alerts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  search TEXT NOT NULL,
  frequency TEXT NOT NULL,
  timezone TEXT NOT NULL,
  last_sent TEXT,
  confirmed INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS job_alerts_email ON job_alerts (email);
