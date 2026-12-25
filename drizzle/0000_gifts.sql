CREATE TABLE gifts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  market TEXT NOT NULL,
  url TEXT NOT NULL,
  photo TEXT NOT NULL,
  reserved_by TEXT,
  created_at INTEGER NOT NULL
);
