CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  escortee TEXT NOT NULL,
  escortee_at TEXT NOT NULL,
  escorter TEXT,
  escorter_at TEXT,
  cancelled_at TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX one_pending ON transactions ((1))
  WHERE escorter IS NULL AND cancelled_at IS NULL;
