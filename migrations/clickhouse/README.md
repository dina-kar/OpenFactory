# ClickHouse migrations

Files are named `NNNN_name.sql` (`^\d{4}_[a-z0-9_]+\.sql$`) and are applied in
version order by `of-server migrate clickhouse`. Each file is checksummed
(SHA-256); an applied file must never be edited, and the runner refuses to
continue if one was.

Statements are separated by `;` at the end of a line.

**Migrations must be idempotent** (`CREATE TABLE IF NOT EXISTS`,
`DROP ... IF EXISTS`, `ADD COLUMN IF NOT EXISTS`). ClickHouse DDL and the
tracking-row insert are not atomic, so if the process dies after a file's
statements ran but before its row was recorded in `_of_migrations`, the file
runs again on the next migrate.
