ALTER TABLE tickets ADD COLUMN priority_rank INTEGER NOT NULL DEFAULT 2;

UPDATE tickets
SET priority_rank = CASE priority
    WHEN 'high' THEN 1
    WHEN 'normal' THEN 2
    ELSE 3
END;

CREATE INDEX IF NOT EXISTS idx_tickets_rank ON tickets(app, status, priority_rank, id DESC);
