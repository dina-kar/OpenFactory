use std::path::Path;

use clickhouse::{Client, Row};
use serde::Deserialize;

use crate::{Applied, MigrateError, plan, read_dir, split_statements};

#[derive(Row, Deserialize)]
struct AppliedRow {
    version: u32,
    name: String,
    checksum: String,
}

/// Applies pending migrations; returns how many were applied.
///
/// ClickHouse DDL and the tracking insert are not atomic: a crash after the
/// statements but before the tracking row re-runs the file on the next call.
/// Migrations must therefore be idempotent (`IF NOT EXISTS` / `IF EXISTS`).
pub async fn migrate(client: &Client, database: &str, dir: &Path) -> Result<usize, MigrateError> {
    if database.is_empty()
        || !database
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Err(MigrateError::BadDatabaseName(database.to_string()));
    }
    let files = read_dir(dir)?;

    client
        .query(&format!("CREATE DATABASE IF NOT EXISTS {database}"))
        .execute()
        .await?;
    client
        .query(&format!(
            "CREATE TABLE IF NOT EXISTS {database}._of_migrations (\
             version UInt32, name String, checksum String, \
             applied_at DateTime64(3) DEFAULT now64(3)) \
             ENGINE = MergeTree ORDER BY version"
        ))
        .execute()
        .await?;

    let rows = client
        .query(&format!(
            "SELECT version, name, checksum FROM {database}._of_migrations ORDER BY version"
        ))
        .fetch_all::<AppliedRow>()
        .await?;
    let applied: Vec<Applied> = rows
        .into_iter()
        .map(|r| Applied {
            version: r.version,
            name: r.name,
            checksum: r.checksum,
        })
        .collect();

    let pending = plan(&files, &applied)?;
    let scoped = client.clone().with_database(database);
    for file in &pending {
        for stmt in split_statements(&file.sql) {
            // The crate treats `?` as a bind placeholder; `??` is a literal `?`.
            scoped.query(&stmt.replace('?', "??")).execute().await?;
        }
        // Record only after every statement succeeded.
        client
            .query(&format!(
                "INSERT INTO {database}._of_migrations (version, name, checksum) VALUES (?, ?, ?)"
            ))
            .bind(file.version)
            .bind(&file.name)
            .bind(&file.checksum)
            .execute()
            .await?;
    }
    Ok(pending.len())
}
