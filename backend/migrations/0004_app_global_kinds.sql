CREATE TABLE app_global_kinds (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE CASCADE,
    PRIMARY KEY (app_id, kind_id)
);

-- Preserve selection for any app previously marked inherit_global_kinds = 1.
INSERT OR IGNORE INTO app_global_kinds (app_id, kind_id)
SELECT a.id, k.id
FROM apps a
CROSS JOIN kinds k
WHERE a.inherit_global_kinds = 1
  AND k.app_id IS NULL;
