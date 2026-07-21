CREATE TABLE IF NOT EXISTS comparisons (
  id         TEXT PRIMARY KEY,
  slug       TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  depth      TEXT NOT NULL,
  title      TEXT,
  data       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comparisons_created_at ON comparisons (created_at DESC);
