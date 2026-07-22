-- Per-IP hourly counters for the endpoints that spend Anthropic credits.
CREATE TABLE IF NOT EXISTS usage (
  key   TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  hour  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usage_hour ON usage (hour);
