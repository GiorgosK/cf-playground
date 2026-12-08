-- Fake hotel data for practice. Never put real personal data here.
CREATE TABLE guests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT,
  room TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
