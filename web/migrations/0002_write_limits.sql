CREATE TABLE IF NOT EXISTS write_limits (
  client TEXT PRIMARY KEY,
  writes INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
