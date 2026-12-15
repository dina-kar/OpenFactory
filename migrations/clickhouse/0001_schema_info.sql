CREATE TABLE IF NOT EXISTS schema_info (key String, value String, updated_at DateTime64(3) DEFAULT now64(3)) ENGINE = ReplacingMergeTree(updated_at) ORDER BY key;
