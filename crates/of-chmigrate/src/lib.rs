//! Checksummed, forward-only ClickHouse migration runner.

mod apply;
mod files;
mod plan;

pub use apply::migrate;
pub use files::read_dir;
pub use plan::{plan, split_statements};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationFile {
    pub version: u32,
    pub name: String,
    pub sql: String,
    /// Lowercase hex SHA-256 of the file bytes.
    pub checksum: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Applied {
    pub version: u32,
    pub name: String,
    pub checksum: String,
}

#[derive(Debug, thiserror::Error)]
pub enum MigrateError {
    #[error("migration {version}_{name} was edited after being applied (checksum mismatch)")]
    ChecksumMismatch { version: u32, name: String },
    #[error("migration {version}_{name} is recorded as applied but its file is missing")]
    MissingFile { version: u32, name: String },
    #[error("duplicate migration version {0:04}")]
    DuplicateVersion(u32),
    #[error("bad migration file name: {0}")]
    BadFileName(String),
    #[error("invalid database name: {0}")]
    BadDatabaseName(String),
    #[error("clickhouse: {0}")]
    ClickHouse(#[from] clickhouse::error::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
}
