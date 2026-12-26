-- Add dedicated ticket title and rename message -> description (optional).

ALTER TABLE tickets ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE tickets RENAME COLUMN message TO description;

-- Backfill existing tickets so every row has a title derived from its first line.
UPDATE tickets
SET title = CASE
    WHEN instr(description, char(10)) > 0
        THEN substr(trim(substr(description, 1, instr(description, char(10)) - 1)), 1, 160)
    ELSE substr(trim(description), 1, 160)
END
WHERE title = '' AND trim(description) != '';
