use std::path::Path;

use sha2::{Digest, Sha256};

use crate::{MigrateError, MigrationFile};

/// Valid: `^\d{4}_[a-z0-9_]+\.sql$`. Returns (version, name).
fn parse_name(file: &str) -> Option<(u32, String)> {
    let stem = file.strip_suffix(".sql")?;
    let (ver, name) = stem.split_once('_')?;
    let ok = ver.len() == 4
        && ver.bytes().all(|b| b.is_ascii_digit())
        && !name.is_empty()
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    ok.then(|| (ver.parse().unwrap(), name.to_string()))
}

pub fn read_dir(dir: &Path) -> Result<Vec<MigrationFile>, MigrateError> {
    let mut out: Vec<MigrationFile> = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let fname = entry.file_name().to_string_lossy().into_owned();
        // The only allowed non-migration file is the directory's README.md.
        if fname == "README.md" {
            continue;
        }
        let (version, name) =
            parse_name(&fname).ok_or_else(|| MigrateError::BadFileName(fname.clone()))?;
        if out.iter().any(|f| f.version == version) {
            return Err(MigrateError::DuplicateVersion(version));
        }
        let bytes = std::fs::read(entry.path())?;
        let checksum = Sha256::digest(&bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let sql = String::from_utf8_lossy(&bytes).into_owned();
        out.push(MigrationFile {
            version,
            name,
            sql,
            checksum,
        });
    }
    out.sort_by_key(|f| f.version);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bad_name_is_rejected() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("1_x.sql"), "SELECT 1").unwrap();
        assert!(matches!(
            read_dir(d.path()),
            Err(MigrateError::BadFileName(_))
        ));
    }

    #[test]
    fn readme_is_allowed() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("README.md"), "docs").unwrap();
        std::fs::write(d.path().join("0001_a.sql"), "SELECT 1").unwrap();
        assert_eq!(read_dir(d.path()).unwrap().len(), 1);
    }

    #[test]
    fn typo_extension_is_rejected() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("0002_foo.sql.txt"), "SELECT 1").unwrap();
        assert!(matches!(
            read_dir(d.path()),
            Err(MigrateError::BadFileName(_))
        ));
    }

    #[test]
    fn duplicate_version_is_rejected() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("0001_a.sql"), "SELECT 1").unwrap();
        std::fs::write(d.path().join("0001_b.sql"), "SELECT 2").unwrap();
        assert!(matches!(
            read_dir(d.path()),
            Err(MigrateError::DuplicateVersion(1))
        ));
    }

    #[test]
    fn sorted_with_sha256_checksum() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("0002_b.sql"), "SELECT 2").unwrap();
        std::fs::write(d.path().join("0001_a.sql"), "abc").unwrap();
        let f = read_dir(d.path()).unwrap();
        assert_eq!(f[0].version, 1);
        assert_eq!(f[1].version, 2);
        assert_eq!(
            f[0].checksum,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
