use crate::{Applied, MigrateError, MigrationFile};

/// Returns the pending files in order. Rejects edited or deleted applied files.
pub fn plan(
    files: &[MigrationFile],
    applied: &[Applied],
) -> Result<Vec<MigrationFile>, MigrateError> {
    for a in applied {
        match files.iter().find(|f| f.version == a.version) {
            None => {
                return Err(MigrateError::MissingFile {
                    version: a.version,
                    name: a.name.clone(),
                });
            }
            Some(f) if f.checksum != a.checksum => {
                return Err(MigrateError::ChecksumMismatch {
                    version: a.version,
                    name: a.name.clone(),
                });
            }
            Some(_) => {}
        }
    }
    let mut pending: Vec<MigrationFile> = files
        .iter()
        .filter(|f| !applied.iter().any(|a| a.version == f.version))
        .cloned()
        .collect();
    pending.sort_by_key(|f| f.version);
    Ok(pending)
}

/// Splits on `;` at end of line or EOF, trims, and drops empty pieces.
pub fn split_statements(sql: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for line in sql.lines() {
        cur.push_str(line);
        if line.trim_end().ends_with(';') {
            push(&mut out, &cur);
            cur.clear();
        } else {
            cur.push('\n');
        }
    }
    push(&mut out, &cur);
    out
}

fn push(out: &mut Vec<String>, stmt: &str) {
    let s = stmt.trim().trim_end_matches(';').trim();
    if !s.is_empty() {
        out.push(s.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(v: u32, sum: &str) -> MigrationFile {
        MigrationFile {
            version: v,
            name: format!("m{v}"),
            sql: String::new(),
            checksum: sum.into(),
        }
    }
    fn a(v: u32, sum: &str) -> Applied {
        Applied {
            version: v,
            name: format!("m{v}"),
            checksum: sum.into(),
        }
    }

    #[test]
    fn pending_are_files_after_applied() {
        let files = [f(1, "a"), f(2, "b"), f(3, "c")];
        let p = plan(&files, &[a(1, "a")]).unwrap();
        assert_eq!(p.iter().map(|m| m.version).collect::<Vec<_>>(), vec![2, 3]);
    }

    #[test]
    fn edited_applied_file_is_rejected() {
        let files = [f(1, "bbb")];
        let applied = [a(1, "aaa")];
        assert!(matches!(
            plan(&files, &applied),
            Err(MigrateError::ChecksumMismatch { version: 1, .. })
        ));
    }

    #[test]
    fn applied_but_deleted_file_is_rejected() {
        let files = [f(1, "a")];
        let applied = [a(1, "a"), a(2, "b")];
        assert!(matches!(
            plan(&files, &applied),
            Err(MigrateError::MissingFile { version: 2, .. })
        ));
    }

    #[test]
    fn split_handles_multiple_statements() {
        let sql =
            "CREATE TABLE a (x UInt8) ENGINE=Memory;\n\nCREATE TABLE b (y UInt8) ENGINE=Memory;\n";
        assert_eq!(split_statements(sql).len(), 2);
    }

    #[test]
    fn split_keeps_multiline_and_final_without_semicolon() {
        let s = split_statements("CREATE TABLE a (\n x UInt8\n) ENGINE=Memory;\nSELECT 1");
        assert_eq!(s.len(), 2);
        assert!(s[0].contains("x UInt8"));
        assert_eq!(s[1], "SELECT 1");
    }
}
