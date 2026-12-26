DELETE FROM kinds
WHERE app_id IS NULL
  AND name IN ('waitlist_ios', 'waitlist_android')
  AND NOT EXISTS (SELECT 1 FROM tickets WHERE kind_id = kinds.id)
  AND NOT EXISTS (SELECT 1 FROM app_global_kinds WHERE kind_id = kinds.id);

INSERT OR IGNORE INTO kinds (app_id, name) VALUES
    (NULL, 'bug'),
    (NULL, 'feature'),
    (NULL, 'improvement'),
    (NULL, 'feedback'),
    (NULL, 'question'),
    (NULL, 'support'),
    (NULL, 'task'),
    (NULL, 'waitlist');
